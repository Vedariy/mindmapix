import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { PresentationOverlay } from '../../components/presentation/PresentationOverlay';
import { NarrativeThreadSplitPane } from '../../components/viewer/NarrativeThreadSplitPane';
import { getNodeExitDirection, getOutwardGizmoAnchor } from '../../core/geometry/bezier';
import { findCanvasObjectsInRect } from '../../core/geometry/hitTest';
import { createEmptyMapDocument } from '../../core/model/document';
import {
  computeGardenPulseTree,
  computeSubtreeDigest,
  estimateCanopyCapsuleTextPx,
  resolveSemanticLodState,
  rollupSubmapPulse,
} from '../../core/model/gardenPulseAndLod';
import {
  compileNarrativeThreadBlocks,
  getValidNarrativeThreads,
  renderNarrativeThreadToMarkdown,
} from '../../core/model/narrativeThreads';
import type { MapSummary } from '../../core/model/types';
import { getHorizonSpotlightNodeIds } from '../../core/plugins/registry';
import { createEditorStore } from '../../core/store/editorStore';
import { buildMapSummary } from '../../io/storage/mapRepository';
import { GardenPulseAndNarrativeWorldOverlay } from '../../plugins/cognitive-physics/ui/GardenPulseAndNarrativeOverlays';
import {
  glueLocalNarrativeThread,
  summarizeLocalCanopiesAndDrift,
  type LocalCoThinkerConfig,
} from '../../plugins/local-cothinker/localLlmClient';
import {
  SCENARIO_GUIDE_SPECS,
  buildScenarioGuideBundle,
} from '../../plugins/scenario-guides/scenarioCatalog';
import {
  materializeMapDocumentFromYDoc,
  writeMapDocumentIntoYDoc,
} from '../../plugins/p2p-collab/yjsBridge';

describe('Wave III Cognitive Physics: Semantic LOD, Garden Pulse & Narrative Threads', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('выполняет локальный Semantic LOD камеры (≠ node.collapsed), масштабирует порог в Comfort Mode 1.35x, устраняет перекрытия капсул и защищает скрытую листву от Marquee', () => {
    const doc = createEmptyMapDocument('Спутниковая оптика');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;

    const trunkA = editor.addChildNode(rootId, 'organic', {
      text: 'Архитектура ядра',
      position: { x: 240, y: 0 },
      startEdit: false,
    })!;
    // Намеренно ставим второй ствол очень близко по экранным координатам для проверки declutter
    const trunkB = editor.addChildNode(rootId, 'organic', {
      text: 'Соседний ствол рядом',
      position: { x: 246, y: 8 },
      startEdit: false,
    })!;
    const midBranch = editor.addChildNode(trunkA, 'organic', {
      text: 'Хранилище IndexedDB',
      position: { x: 430, y: 0 },
      startEdit: false,
    })!;
    const deepLeaf = editor.addChildNode(midBranch, 'organic', {
      text: 'Мелкая деталь транзакции',
      position: { x: 610, y: 0 },
      startEdit: false,
    })!;
    editor.addChildNode(trunkB, 'organic', {
      text: 'Подветка соседа',
      position: { x: 430, y: 12 },
      startEdit: false,
    });

    // 1. На спутниковой высоте (zoom = 0.25) мелкая листва втягивается в мембрану БЕЗ мутации node.collapsed
    const curDoc = editor.store.state.doc;
    const lodSatellite = resolveSemanticLodState(curDoc, { zoom: 0.25, uiControlScale: 1 });
    expect(lodSatellite.isLodActive).toBe(true);
    expect(lodSatellite.isSatelliteCanopyZoom).toBe(true);
    expect(lodSatellite.lodVisibleNodeIds).toContain(trunkA);
    expect(lodSatellite.lodVisibleNodeIds).not.toContain(midBranch);
    expect(lodSatellite.lodVisibleNodeIds).not.toContain(deepLeaf);
    expect(lodSatellite.retractedCountByHostId[trunkA]).toBe(2);
    expect(curDoc.nodes[trunkA]!.collapsed).toBe(false);
    expect(curDoc.nodes[midBranch]!.collapsed).toBe(false);

    // Экранный anti-overlap declutter оставляет только 1 из двух перекрывающихся капсул стволов
    expect(lodSatellite.canopyCapsules).toHaveLength(1);
    expect(lodSatellite.canopyCapsules[0]!.trunkNodeId).toBe(trunkA);

    // 2. Рамочное выделение Marquee по огромному прямоугольнику НЕ захватывает оптически скрытую листву!
    const marqueeHits = findCanvasObjectsInRect(
      curDoc,
      { minX: -2000, minY: -2000, maxX: 2000, maxY: 2000 },
      lodSatellite.lodVisibleNodeIds,
    );
    expect(marqueeHits.nodeIds).toContain(trunkA);
    expect(marqueeHits.nodeIds).not.toContain(midBranch);
    expect(marqueeHits.nodeIds).not.toContain(deepLeaf);

    // 3. Comfort Mode (1.35x) поднимает порог экранного кегля с 13px до ~17.6px и раньше включает капсулы крон
    const lodNormalAt048 = resolveSemanticLodState(curDoc, { zoom: 0.48, uiControlScale: 1.0 });
    const lodComfortAt048 = resolveSemanticLodState(curDoc, { zoom: 0.48, uiControlScale: 1.35 });
    expect(lodNormalAt048.minReadableScreenPx).toBe(13);
    expect(lodComfortAt048.minReadableScreenPx).toBe(17.6);
    expect(lodNormalAt048.isSatelliteCanopyZoom).toBe(false);
    expect(lodComfortAt048.isSatelliteCanopyZoom).toBe(true);
  });

  it('поднимает восходящий Пульс сада сквозь многоуровневые порталы Sub-maps 🗺️ (с защитой от циклов) и детектирует Трещину тезиса', () => {
    // Карта C (глубина 2): содержит вопрос и циклическую ссылку обратно на A
    const docC = createEmptyMapDocument('Глубокая подкарта C');
    const edC = createEditorStore(docC);
    const qNodeC = edC.addChildNode(docC.rootIds[0]!, 'organic', {
      text: 'Кто оплатит TURN-сервер?',
      startEdit: false,
    })!;

    // Карта B (глубина 1): содержит напряжение ⚡ но и портал в C
    const docB = createEmptyMapDocument('Подкарта B');
    const edB = createEditorStore(docB);
    const b1 = edB.addChildNode(docB.rootIds[0]!, 'organic', { text: 'Быстрый P2P', startEdit: false })!;
    const b2 = edB.addChildNode(docB.rootIds[0]!, 'organic', { text: 'Строгий корпоративный NAT', startEdit: false })!;
    edB.addRelationship(b1, b2, '⚡ но');
    edB.linkNodeToSubmap(b2, edC.store.state.doc.id, 'Глубокая подкарта C');

    // Карта A (верхний сад): портал в B + ветвь с «Трещиной тезиса»
    const docA = createEmptyMapDocument('Главный сад A');
    const edA = createEditorStore(docA);
    const rootA = docA.rootIds[0]!;
    const portalBranch = edA.addChildNode(rootA, 'organic', { text: 'Сетевой слой', startEdit: false })!;
    edA.linkNodeToSubmap(portalBranch, edB.store.state.doc.id, 'Подкарта B');

    // Добавим циклическую обратную ссылку C -> A для проверки visited Set
    edC.linkNodeToSubmap(qNodeC, edA.store.state.doc.id, 'Главный сад A');

    const driftParent = edA.addChildNode(rootA, 'organic', {
      text: 'Только облачный вход',
      startEdit: false,
    })!;
    const driftChild1 = edA.addChildNode(driftParent, 'organic', {
      text: 'Офлайн старт обязателен в самолёте',
      startEdit: false,
    })!;
    edA.addChildNode(driftParent, 'organic', {
      text: 'Локальное хранение без регистрации',
      startEdit: false,
    });
    edA.addRelationship(driftParent, driftChild1, '⚡ но');

    const sumA = buildMapSummary(edA.store.state.doc);
    const sumB = buildMapSummary(edB.store.state.doc);
    const sumC = buildMapSummary(edC.store.state.doc);
    expect(sumB.tensionCount).toBe(1);
    expect(sumC.openQuestionCount).toBe(1);

    const summariesById = new Map<string, MapSummary>([
      [sumA.id, sumA],
      [sumB.id, sumB],
      [sumC.id, sumC],
    ]);

    // Рекурсивный rollup не зависает на цикле C -> A и поднимает сигналы с обеих глубин
    const rolled = rollupSubmapPulse(sumB.id, summariesById, new Set([sumA.id]));
    expect(rolled.tensionCount).toBe(1);
    expect(rolled.openQuestionCount).toBe(1);

    const pulseTree = computeGardenPulseTree(edA.store.state.doc, { summariesById });
    expect(pulseTree[portalBranch]!.subtreeTensions).toBe(1);
    expect(pulseTree[portalBranch]!.subtreeQuestions).toBe(1);
    // И корень карты A аккумулирует тепло от вложенных подкарт и локальной трещины тезиса!
    expect(pulseTree[rootA]!.subtreeTensions).toBeGreaterThanOrEqual(2);
    expect(pulseTree[rootA]!.subtreeQuestions).toBe(1);

    // Трещина тезиса обнаружена и обновляется в 1 клик (1 Undo)
    const drift = pulseTree[driftParent]!.thesisDrift;
    expect(drift).toBeTruthy();
    edA.applyThesisDriftTitle(driftParent, drift!.suggestedTitle);
    expect(edA.store.state.doc.nodes[driftParent]!.text).toBe(drift!.suggestedTitle);
  });

  it('прошивает Маршрут рассказа: хроно-сборка, двусторонний Анти-Word Split-Screen, перепривязка при выносе в Sub-map, гранулярный Yjs CRDT и облёт F5 + Spotlight', () => {
    const doc = createEmptyMapDocument('Питч архитектуры');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;

    const nStep2 = editor.addChildNode(rootId, 'organic', {
      text: 'Отказ от обязательного логина',
      startEdit: false,
      pluginData: {
        streamOrigin: {
          excerpt: 'Люди уходят на логине, поэтому убираем регистрацию на входе.',
          seq: 2,
          mass: 2,
          tier: 'core',
          facets: [],
        },
        grounding: {
          status: 'pillar',
          sourceKind: 'author-guarantee',
          authorGroundingNote: 'A/B тест конверсии +41%',
        },
      },
    })!;
    const nStep1 = editor.addChildNode(rootId, 'organic', {
      text: 'Потеря 60% новичков в первую минуту',
      startEdit: false,
      pluginData: {
        streamOrigin: {
          excerpt: 'На первой минуте теряем 60% людей.',
          seq: 1,
          mass: 1,
          tier: 'core',
          facets: [],
        },
      },
    })!;
    const nSubChild = editor.addChildNode(nStep2, 'organic', {
      text: 'Детали локального IndexedDB кэша',
      startEdit: false,
      pluginData: {
        streamOrigin: {
          excerpt: 'Храним всё сразу в IndexedDB.',
          seq: 3,
          mass: 1,
          tier: 'core',
          facets: [],
        },
      },
    })!;
    editor.addRelationship(nStep1, nStep2, '⇒ вывод');
    editor.createDecisionFork(nStep1, {
      labelA: 'Без логина',
      labelB: 'Жёсткий SSO',
      seedTextB: 'Требовать корпоративный SSO с первого экрана',
    });

    // 1. Авто-сборка по хронологии streamOrigin.seq (seq 1 -> seq 2 -> seq 3)
    const thread = editor.createChronologicalNarrativeThread('Питч на 4 шага');
    expect(thread.stationNodeIds).toEqual([rootId, nStep1, nStep2, nSubChild]);

    // 2. Блоки рассказа вбирают связки `⇒ вывод`, отвергнутые альтернативы `⑂` и сноску `Опоры`
    const blocks = compileNarrativeThreadBlocks(editor.store.state.doc, thread);
    const step1Block = blocks.find((b) => b.nodeId === nStep1)!;
    const step2Block = blocks.find((b) => b.nodeId === nStep2)!;
    expect(step1Block.rejectedAlternatives[0]?.variantLabel).toBe('Жёсткий SSO');
    expect(step2Block.incomingConnector).toContain('вывод');
    expect(step2Block.grounding?.status).toBe('pillar');

    const md = renderNarrativeThreadToMarkdown(editor.store.state.doc, thread);
    expect(md).toContain('Отвергнутая альтернатива (Жёсткий SSO)');
    expect(md).toContain('A/B тест конверсии +41%');

    // 3. Двусторонний Split-Screen («Анти-Word»): правка текста и перестановка блоков мгновенно меняют Сад!
    const splitContainer = document.createElement('div');
    document.body.appendChild(splitContainer);
    const splitRoot = ReactDOM.createRoot(splitContainer);
    act(() => {
      splitRoot.render(
        <NarrativeThreadSplitPane
          editor={editor}
          widthPercent={40}
          isDark={false}
          onStartPresentation={() => {}}
          onClose={() => {}}
        />,
      );
    });

    const inputStep2 = splitContainer.querySelector(
      `[data-testid="narrative-station-input-${nStep2}"]`,
    ) as HTMLInputElement;
    expect(inputStep2).not.toBeNull();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(inputStep2, 'Мгновенный вход за 0 секунд без логина');
      inputStep2.dispatchEvent(new Event('input', { bubbles: true }));
      inputStep2.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(editor.store.state.doc.nodes[nStep2]!.text).toBe('Мгновенный вход за 0 секунд без логина');

    const moveUpBtn = splitContainer.querySelector(
      `[data-testid="narrative-move-up-${nStep2}"]`,
    ) as HTMLButtonElement;
    act(() => {
      moveUpBtn.click();
    });
    expect(getValidNarrativeThreads(editor.store.state.doc)[0]!.stationNodeIds[1]).toBe(nStep2);

    act(() => {
      splitRoot.unmount();
    });

    // 4. Вынос nStep2 с очисткой детей в Sub-map перепривязывает nSubChild к порталу nStep2 без потери главы!
    editor.linkNodeToSubmap(nStep2, 'submap-idb-1', 'Глава IndexedDB', { clearChildren: true });
    const afterSubmapStations = getValidNarrativeThreads(editor.store.state.doc)[0]!.stationNodeIds;
    expect(afterSubmapStations).not.toContain(nSubChild);
    expect(afterSubmapStations).toContain(nStep2);
    expect(afterSubmapStations.filter((id) => id === nStep2)).toHaveLength(1);

    // 5. Гранулярная CRDT-синхронизация двух маршрутов между двумя Y.Doc без конфликта перезаписи
    const ydoc1 = new Y.Doc();
    const ydoc2 = new Y.Doc();
    writeMapDocumentIntoYDoc(ydoc1, editor.store.state.doc);
    Y.applyUpdate(ydoc2, Y.encodeStateAsUpdate(ydoc1));

    const peer1Doc = materializeMapDocumentFromYDoc(ydoc1, doc.id)!;
    const peer2Doc = materializeMapDocumentFromYDoc(ydoc2, doc.id)!;
    const edPeer1 = createEditorStore(peer1Doc);
    const edPeer2 = createEditorStore(peer2Doc);

    // Соавтор 1 переименовывает существующую нить, а Соавтор 2 одновременно создаёт вторую нить
    edPeer1.renameNarrativeThread(thread.id, 'Питч для инвесторов');
    const secondThread = edPeer2.createNarrativeThread({
      title: 'Инженерный ADR',
      stationNodeIds: [rootId, nStep1],
    });

    writeMapDocumentIntoYDoc(ydoc1, edPeer1.store.state.doc);
    writeMapDocumentIntoYDoc(ydoc2, edPeer2.store.state.doc);
    const u1 = Y.encodeStateAsUpdate(ydoc1);
    const u2 = Y.encodeStateAsUpdate(ydoc2);
    Y.applyUpdate(ydoc1, u2);
    Y.applyUpdate(ydoc2, u1);

    const mergedDoc = materializeMapDocumentFromYDoc(ydoc1, doc.id)!;
    expect(mergedDoc.meta.narrativeThreads).toHaveLength(2);
    expect(mergedDoc.meta.narrativeThreads!.map((t) => t.title)).toEqual(
      expect.arrayContaining(['Питч для инвесторов', 'Инженерный ADR']),
    );
    expect(mergedDoc.meta.narrativeThreads!.some((t) => t.id === secondThread.id)).toBe(true);

    // 6. Режиссёрский облёт F5 по умолчанию стартует в режиме 'narrative' со Spotlight на станции!
    const presContainer = document.createElement('div');
    document.body.appendChild(presContainer);
    const presRoot = ReactDOM.createRoot(presContainer);
    act(() => {
      presRoot.render(<PresentationOverlay editor={editor} onExit={() => {}} />);
    });
    const hud = presContainer.querySelector('[data-testid="presentation-overlay-hud"]');
    expect(hud?.getAttribute('data-presentation-mode')).toBe('narrative');
    expect(getHorizonSpotlightNodeIds()).toEqual([rootId]);

    act(() => {
      presRoot.unmount();
    });
    expect(getHorizonSpotlightNodeIds()).toEqual([]);
  });

  it('маршрутизирует System 1 summarizeLocalCanopiesAndDrift и glueLocalNarrativeThread через выделенную systemOneModel', async () => {
    const doc = createEmptyMapDocument('System 1 Волна III');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;
    const trunkId = editor.addChildNode(rootId, 'organic', { text: 'Старый заголовок', startEdit: false })!;
    const childId = editor.addChildNode(trunkId, 'organic', { text: 'Новая реальность ветки', startEdit: false })!;
    const digest = computeSubtreeDigest(editor.store.state.doc, trunkId);

    const cfg: LocalCoThinkerConfig = {
      enabled: true,
      preset: 'ollama',
      baseUrl: 'http://localhost:11434',
      model: 'qwen2.5:14b',
      systemOneModel: 'qwen2.5:3b',
      embeddingModel: 'nomic-embed-text',
    };

    const usedModels: string[] = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        model?: string;
        messages?: Array<{ content?: string }>;
      };
      if (body.model) usedModels.push(body.model);
      const isCanopy = JSON.stringify(body.messages).includes('компрессор System 1');
      const payload = isCanopy
        ? {
            items: [
              {
                trunkNodeId: trunkId,
                canopySummary: 'Сводка кроны в 1 фразу',
                driftedSuggestedTitle: 'Обновлённый тезис ветки',
                driftRationale: 'Дети ушли дальше старого названия',
              },
              {
                trunkNodeId: 'ghost-trunk',
                canopySummary: 'Галлюцинация',
              },
            ],
          }
        : {
            transitions: [
              { nodeId: childId, phrase: 'Развивая эту опору дальше:' },
              { nodeId: 'ghost-station', phrase: 'Игнорируется' },
            ],
          };
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const canopyItems = await summarizeLocalCanopiesAndDrift(
      {
        doc: editor.store.state.doc,
        trunks: [
          {
            trunkNodeId: trunkId,
            trunkTitle: 'Старый заголовок',
            digest,
            childTexts: ['Новая реальность ветки'],
          },
        ],
      },
      cfg,
      mockFetch,
    );
    expect(canopyItems).toHaveLength(1);
    expect(canopyItems[0]).toMatchObject({
      trunkNodeId: trunkId,
      digest,
      canopySummary: 'Сводка кроны в 1 фразу',
      driftedSuggestedTitle: 'Обновлённый тезис ветки',
    });

    const glued = await glueLocalNarrativeThread(
      {
        doc: editor.store.state.doc,
        threadTitle: 'Маршрут',
        stations: [
          { nodeId: trunkId, headline: 'Старый заголовок' },
          { nodeId: childId, headline: 'Новая реальность ветки' },
        ],
      },
      cfg,
      mockFetch,
    );
    expect(glued).toEqual({ [childId]: 'Развивая эту опору дальше:' });
    expect(usedModels).toEqual(['qwen2.5:3b', 'qwen2.5:3b']);
  });

  it('разводит 4 капсулы крон без переполнения и перекрытий с центром, а пилюли ·N выносит наружу по направлению ветки и фокусирует по ширине .editor-map-pane', () => {
    const spec = SCENARIO_GUIDE_SPECS.find((s) => s.id === 'guide-document-deep-reading')!;
    const { document: guideDoc } = buildScenarioGuideBundle(spec, '');
    const zoom = 0.36;
    const uiControlScale = 1.15;
    const lod = resolveSemanticLodState(guideDoc, { zoom, uiControlScale });

    expect(lod.isLodActive).toBe(true);
    expect(lod.isSatelliteCanopyZoom).toBe(true);
    expect(lod.canopyCapsules).toHaveLength(4);

    const root = guideDoc.nodes[guideDoc.rootIds[0]!]!;
    const rootHalfW = (Math.max(root.geometry.width ?? 250, 260) * zoom) / 2;
    const rootHalfH = (Math.max(root.geometry.height ?? 124, 180) * zoom) / 2;
    const rootBox = {
      minX: root.geometry.x * zoom - rootHalfW,
      maxX: root.geometry.x * zoom + rootHalfW,
      minY: root.geometry.y * zoom - rootHalfH,
      maxY: root.geometry.y * zoom + rootHalfH,
    };

    const capsuleBoxes = lod.canopyCapsules.map((cap) => {
      const textPx = estimateCanopyCapsuleTextPx(cap.displayText, 11.5 * uiControlScale);
      expect(textPx).toBeLessThanOrEqual(cap.screenWidth - 20);
      const cx = cap.worldX * zoom + cap.screenOffsetX;
      const cy = cap.worldY * zoom + cap.screenOffsetY;
      return {
        id: cap.trunkNodeId,
        minX: cx - cap.screenWidth / 2,
        maxX: cx + cap.screenWidth / 2,
        minY: cy - cap.screenHeight / 2,
        maxY: cy + cap.screenHeight / 2,
      };
    });

    const overlaps = (
      a: { minX: number; maxX: number; minY: number; maxY: number },
      b: { minX: number; maxX: number; minY: number; maxY: number },
    ) => a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

    for (let i = 0; i < capsuleBoxes.length; i += 1) {
      expect(overlaps(capsuleBoxes[i]!, rootBox)).toBe(false);
      for (let j = i + 1; j < capsuleBoxes.length; j += 1) {
        expect(overlaps(capsuleBoxes[i]!, capsuleBoxes[j]!)).toBe(false);
      }
    }

    // Проверяем SVG-позиции пилюль ·N и клик в пределах узкой панели Split-Screen
    guideDoc.viewport = { x: 340, y: 400, zoom };
    const editor = createEditorStore(guideDoc);
    editor.selectNode(null);

    const pane = document.createElement('div');
    pane.className = 'editor-map-pane';
    Object.defineProperty(pane, 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 680, height: 800, right: 680, bottom: 800 }),
    });
    const svgHost = document.createElement('div');
    pane.appendChild(svgHost);
    document.body.appendChild(pane);

    const focusSpy = vi.spyOn(editor, 'focusNodeInViewport');
    const reactRoot = ReactDOM.createRoot(svgHost);
    try {
      act(() => {
        reactRoot.render(
          <svg className="canvas-stage">
            <GardenPulseAndNarrativeWorldOverlay
              doc={editor.store.state.doc}
              editor={editor}
              isDark={true}
              zoom={zoom}
              availableMaps={[]}
            />
          </svg>,
        );
      });

      const leftBoxTrunkId = root.childrenIds.find(
        (id) => editor.store.state.doc.nodes[id]?.kind === 'box',
      )!;
      const rightOrgTrunkId = root.childrenIds.find(
        (id) => editor.store.state.doc.nodes[id]?.kind === 'organic',
      )!;

      const leftEl = svgHost.querySelector(
        `[data-testid="semantic-lod-membrane-${leftBoxTrunkId}"]`,
      ) as SVGGElement | null;
      const rightEl = svgHost.querySelector(
        `[data-testid="semantic-lod-membrane-${rightOrgTrunkId}"]`,
      ) as SVGGElement | null;
      expect(leftEl).not.toBeNull();
      expect(rightEl).not.toBeNull();

      const parseTranslate = (el: Element) => {
        const m = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(el.getAttribute('transform') ?? '');
        return { x: Number(m?.[1]), y: Number(m?.[2]) };
      };

      const leftNode = editor.store.state.doc.nodes[leftBoxTrunkId]!;
      const leftAnchor = getOutwardGizmoAnchor(
        leftNode,
        root,
        getNodeExitDirection(editor.store.state.doc, leftBoxTrunkId),
      );
      const rightNode = editor.store.state.doc.nodes[rightOrgTrunkId]!;
      const rightAnchor = getOutwardGizmoAnchor(
        rightNode,
        root,
        getNodeExitDirection(editor.store.state.doc, rightOrgTrunkId),
      );

      // Для левого блока пилюля ·2 вынесена СТРОГО влево за внешний край блока, а не внутрь блока
      expect(parseTranslate(leftEl!).x).toBeLessThan(leftAnchor.x);
      // Для правой органической ветки — СТРОГО вправо за её кончик
      expect(parseTranslate(rightEl!).x).toBeGreaterThan(rightAnchor.x);

      // Каждая капсула имеет страхующий clipPath
      const firstCap = svgHost.querySelector(
        `[data-testid="semantic-canopy-capsule-${lod.canopyCapsules[0]!.trunkNodeId}"]`,
      );
      expect(firstCap?.querySelector('clipPath')).not.toBeNull();

      // Клик по пилюле ·2 фокусирует ветку по ширине .editor-map-pane (680), а не window.innerWidth
      act(() => {
        leftEl!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(focusSpy).toHaveBeenCalledWith(leftBoxTrunkId, 680, 800, 0.88);
    } finally {
      act(() => {
        reactRoot.unmount();
      });
      pane.remove();
    }
  });
});
