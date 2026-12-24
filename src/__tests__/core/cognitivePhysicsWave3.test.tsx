import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { PresentationOverlay } from '../../components/presentation/PresentationOverlay';
import { NarrativeThreadSplitPane } from '../../components/viewer/NarrativeThreadSplitPane';
import {
  computeBranchCurve,
  getNodeExitDirection,
  getOutwardGizmoAnchor,
  type CubicBezier,
} from '../../core/geometry/bezier';
import {
  computeGentleTextOpacity,
  computeGentleZoomLandmarks,
  computeOpticalBranchWidths,
  computeOpticalStrokeWidth,
  shouldHideGentleMicroDetails,
} from '../../core/geometry/gentleZoomOptics';
import { computeBoxDimensions } from '../../core/geometry/textLayout';
import { findCanvasObjectsInRect } from '../../core/geometry/hitTest';
import {
  buildAdaptiveZoomLayoutDoc,
  computeAdaptiveZoomLayoutCoords,
  interpolateAdaptiveCoords,
  resolveProgressiveLodFocusWithAdaptiveLayout,
} from '../../core/layout/adaptiveZoomLayout';
import { createEmptyMapDocument } from '../../core/model/document';
import {
  computeGardenPulseTree,
  computeProgressiveLodFocusTarget,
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
import { resetEntityVisualDefaults } from '../../core/store/entityVisualDefaultsStore';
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

    // 4. Связность дерева при масштабировании: если глубокий потомок читаем за счёт крупного шрифта,
    // его промежуточный родитель с мелким шрифтом не втягивается отдельно и не «отрывает» ветку
    const donatofon = editor.addChildNode(midBranch, 'organic', {
      text: 'Донатофон',
      startEdit: false,
    })!;
    const smallIntermediate = editor.addChildNode(donatofon, 'organic', {
      text: 'Подгруппа',
      startEdit: false,
    })!;
    const bigGrandChild = editor.addChildNode(smallIntermediate, 'box', {
      text: 'Эффекты',
      startEdit: false,
    })!;
    editor.updateNodeStyle(donatofon, { fontSize: 28 });
    editor.updateNodeStyle(smallIntermediate, { fontSize: 12 });
    editor.updateNodeStyle(bigGrandChild, { fontSize: 28 });

    const lodMedium = resolveSemanticLodState(editor.store.state.doc, {
      zoom: 0.5,
      uiControlScale: 1,
    });
    const visibleSet = new Set(lodMedium.lodVisibleNodeIds);
    // bigGrandChild читаем (28 * 0.5 = 14 >= 13) -> вся цепочка предков до корня обязана быть видимой
    expect(visibleSet.has(bigGrandChild)).toBe(true);
    expect(visibleSet.has(smallIntermediate)).toBe(true);
    expect(visibleSet.has(donatofon)).toBe(true);
    expect(lodMedium.retractedCountByHostId[donatofon]).toBeUndefined();
    for (const id of lodMedium.lodVisibleNodeIds) {
      const n = editor.store.state.doc.nodes[id]!;
      if (n.parentId !== null) {
        expect(visibleSet.has(n.parentId)).toBe(true);
      }
    }

    // При дальнейшем отдалении (zoom = 0.25) все глубокие узлы втягиваются целиком без «оторванных» островов
    const lodFar = resolveSemanticLodState(editor.store.state.doc, {
      zoom: 0.25,
      uiControlScale: 1,
    });
    const farSet = new Set(lodFar.lodVisibleNodeIds);
    expect(farSet.has(bigGrandChild)).toBe(false);
    expect(farSet.has(smallIntermediate)).toBe(false);
    for (const id of lodFar.lodVisibleNodeIds) {
      const n = editor.store.state.doc.nodes[id]!;
      if (n.parentId !== null) {
        expect(farSet.has(n.parentId)).toBe(true);
      }
    }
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

      // Клик по пилюле ·N фокусирует ветку по ширине .editor-map-pane (680), а не window.innerWidth,
      // используя плавный прогрессивный шаг зума
      act(() => {
        leftEl!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(focusSpy).toHaveBeenCalledWith(
        leftBoxTrunkId,
        680,
        800,
        expect.any(Number),
        expect.objectContaining({
          focusPoint: expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }),
          durationMs: expect.any(Number),
        }),
      );
      const calledZoom = focusSpy.mock.calls[0]![3]!;
      expect(calledZoom).toBeGreaterThan(zoom);
      expect(calledZoom).toBeLessThanOrEqual(0.88);
    } finally {
      act(() => {
        reactRoot.unmount();
      });
      pane.remove();
    }
  });

  it('раскрывает большую многоуровневую ветку поэтапно (уровень 1 → 2 → 3 → детали) вместо резкого прыжка на 95%', () => {
    resetEntityVisualDefaults();
    const doc = createEmptyMapDocument('Большая ветвь');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);

    const trunk = editor.addChildNode(rootId, 'organic', { text: 'Виджеты', startEdit: false })!;
    const lvl2A = editor.addChildNode(trunk, 'box', { text: 'ВСЕ ВИДЖЕТЫ', startEdit: false })!;
    const lvl2B = editor.addChildNode(trunk, 'box', { text: 'Сборы', startEdit: false })!;
    const lvl3 = editor.addChildNode(lvl2A, 'organic', { text: 'Донатофон', startEdit: false })!;
    const lvl4 = editor.addChildNode(lvl3, 'organic', { text: 'Настройки', startEdit: false })!;
    const lvl5 = editor.addChildNode(lvl4, 'box', { text: 'Оформление', startEdit: false })!;
    editor.addChildNode(lvl2B, 'box', { text: 'Прогресс-бар', startEdit: false });

    const curDoc = editor.store.state.doc;

    // Этап 1 (клик на ·N ствола со спутникового зума 0.30): открывает только уровень 2, оставляя уровень 3+ в своих ·N
    const step1 = computeProgressiveLodFocusTarget(curDoc, trunk, {
      currentZoom: 0.3,
      uiControlScale: 1,
      paneWidth: 1200,
      paneHeight: 800,
    })!;
    expect(step1.hasMoreStages).toBe(true);
    expect(step1.targetZoom).toBeGreaterThanOrEqual(0.42);
    expect(step1.targetZoom).toBeLessThan(0.54);
    expect(step1.durationMs).toBeGreaterThanOrEqual(460);

    const lodAfterStep1 = resolveSemanticLodState(curDoc, { zoom: step1.targetZoom, uiControlScale: 1 });
    expect(lodAfterStep1.isSatelliteCanopyZoom).toBe(false);
    expect(lodAfterStep1.lodVisibleNodeIds).toContain(lvl2A);
    expect(lodAfterStep1.lodVisibleNodeIds).toContain(lvl2B);
    expect(lodAfterStep1.lodVisibleNodeIds).not.toContain(lvl3);
    expect(lodAfterStep1.retractedCountByHostId[lvl2A]).toBe(3);

    // Этап 2 (клик на ·N ветки уровня 2): открывает уровень 3, оставляя уровень 4+ в ·N
    const step2 = computeProgressiveLodFocusTarget(curDoc, lvl2A, {
      currentZoom: step1.targetZoom,
      uiControlScale: 1,
      paneWidth: 1200,
      paneHeight: 800,
    })!;
    expect(step2.hasMoreStages).toBe(true);
    expect(step2.targetZoom).toBeGreaterThanOrEqual(0.56);
    expect(step2.targetZoom).toBeLessThan(0.68);

    const lodAfterStep2 = resolveSemanticLodState(curDoc, { zoom: step2.targetZoom, uiControlScale: 1 });
    expect(lodAfterStep2.lodVisibleNodeIds).toContain(lvl3);
    expect(lodAfterStep2.lodVisibleNodeIds).not.toContain(lvl4);
    expect(lodAfterStep2.retractedCountByHostId[lvl3]).toBe(2);

    // Этап 3 (клик на ·N ветки уровня 3): плавно открывает финальные детали без прыжка на 95%+
    const step3 = computeProgressiveLodFocusTarget(curDoc, lvl3, {
      currentZoom: step2.targetZoom,
      uiControlScale: 1,
      paneWidth: 1200,
      paneHeight: 800,
    })!;
    expect(step3.hasMoreStages).toBe(false);
    expect(step3.targetZoom).toBeGreaterThanOrEqual(0.72);
    expect(step3.targetZoom).toBeLessThanOrEqual(0.88);

    const lodAfterStep3 = resolveSemanticLodState(curDoc, { zoom: step3.targetZoom, uiControlScale: 1 });
    expect(lodAfterStep3.isLodActive).toBe(false);
    expect(lodAfterStep3.lodVisibleNodeIds).toContain(lvl4);
    expect(lodAfterStep3.lodVisibleNodeIds).toContain(lvl5);
  });

  it('динамически подтягивает далёкие ветви на спутниковом зуме через неразрушающую проекцию и возвращает точные координаты на полном масштабе', () => {
    resetEntityVisualDefaults();
    const doc = createEmptyMapDocument('Всплеск');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);

    const topTrunk = editor.addChildNode(rootId, 'organic', {
      text: 'Последние сообщения',
      position: { x: 240, y: -60 },
      startEdit: false,
    })!;
    const hugeTrunk = editor.addChildNode(rootId, 'organic', {
      text: 'Виджеты',
      position: { x: 240, y: 1450 },
      startEdit: false,
    })!;
    // Навешиваем много глубоких карточек, из-за которых в раскрытом виде ветка ушла далеко вниз
    for (let i = 0; i < 6; i++) {
      const c = editor.addChildNode(hugeTrunk, 'box', {
        text: `Виджет ${i + 1}`,
        position: { x: 480, y: 1100 + i * 140 },
        startEdit: false,
      })!;
      editor.addChildNode(c, 'box', {
        text: `Настройки ${i + 1}`,
        position: { x: 740, y: 1100 + i * 140 },
        startEdit: false,
      });
    }
    const rawDoc = editor.store.state.doc;
    const rawY = rawDoc.nodes[hugeTrunk]!.geometry.y;
    expect(rawY).toBeGreaterThan(900);

    // 1. На спутниковом зуме (0.30) адаптивная проекция компактно подтягивает ствол ближе к центру, НЕ мутируя rawDoc
    const satLod = resolveSemanticLodState(rawDoc, { zoom: 0.3, uiControlScale: 1 });
    const satOverrides = computeAdaptiveZoomLayoutCoords(rawDoc, satLod);
    expect(satOverrides).not.toBeNull();
    const compactDoc = buildAdaptiveZoomLayoutDoc(rawDoc, satLod, true);
    expect(Math.abs(compactDoc.nodes[hugeTrunk]!.geometry.y)).toBeLessThan(Math.abs(rawY) * 0.4);
    expect(compactDoc.nodes[topTrunk]!.childrenIds).toEqual(rawDoc.nodes[topTrunk]!.childrenIds);
    expect(compactDoc.nodes[hugeTrunk]!.childrenIds).toEqual(rawDoc.nodes[hugeTrunk]!.childrenIds);
    // Исходный документ и история Undo абсолютно не тронуты
    expect(rawDoc.nodes[hugeTrunk]!.geometry.y).toBe(rawY);
    expect(editor.store.state.adaptiveZoomLayoutEnabled).toBe(true);

    // 2. При выключении тумблера возвращается исходный rawDoc без проекции
    editor.setAdaptiveZoomLayoutEnabled(false);
    expect(editor.store.state.adaptiveZoomLayoutEnabled).toBe(false);
    expect(buildAdaptiveZoomLayoutDoc(rawDoc, satLod, false)).toBe(rawDoc);

    // 3. На полном масштабе (>= 0.68) проекция не активна и возвращает точно исходный rawDoc
    const fullLod = resolveSemanticLodState(rawDoc, { zoom: 0.8, uiControlScale: 1 });
    expect(computeAdaptiveZoomLayoutCoords(rawDoc, fullLod)).toBeNull();
    expect(buildAdaptiveZoomLayoutDoc(rawDoc, fullLod, true)).toBe(rawDoc);

    // 4. Интерполяция плавно переносит новораскрытого потомка от позиции родителя к целевой позиции
    const startPositions = new Map<string, { x: number; y: number }>([
      [rootId, { x: 0, y: 0 }],
      [hugeTrunk, { x: compactDoc.nodes[hugeTrunk]!.geometry.x, y: compactDoc.nodes[hugeTrunk]!.geometry.y }],
    ]);
    const mid = interpolateAdaptiveCoords(
      rawDoc,
      fullLod.lodVisibleNodeIds,
      startPositions,
      null,
      0.5,
    );
    expect(mid.get(hugeTrunk)!.y).toBeGreaterThan(compactDoc.nodes[hugeTrunk]!.geometry.y);
    expect(mid.get(hugeTrunk)!.y).toBeLessThan(rawY);

    // 5. Целевая точка фокуса при клике по ·N учитывает переложенные координаты следующего слоя
    const adaptiveStep = resolveProgressiveLodFocusWithAdaptiveLayout(rawDoc, hugeTrunk, {
      currentZoom: 0.3,
      uiControlScale: 1,
      paneWidth: 1200,
      paneHeight: 800,
      adaptiveZoomLayoutEnabled: true,
    })!;
    expect(Math.abs(adaptiveStep.focusPoint.y)).toBeLessThan(Math.abs(rawY) * 0.7);
  });

  it('оптика режима «Аккуратный» (gentle): компенсирует толщину линий, гасит микротекст, строит неперекрывающиеся маяки и не перекрывает картинки', () => {
    resetEntityVisualDefaults();
    const doc = createEmptyMapDocument('Центр карты');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);

    const trunkA = editor.addChildNode(rootId, 'organic', {
      text: 'Виджеты и сценарии',
      position: { x: 260, y: -120 },
      startEdit: false,
    })!;
    const imgBox = editor.addChildNode(trunkA, 'box', {
      text: 'Оформление страницы доната',
      position: { x: 560, y: -140 },
      startEdit: false,
    })!;
    editor.setNodeContent(imgBox, {
      type: 'image',
      assetId: 'asset-demo-img',
      width: 280,
      height: 180,
    });
    editor.updateNodeText(imgBox, 'Оформление страницы доната');
    editor.addChildNode(imgBox, 'box', { text: 'Фон', position: { x: 840, y: -200 }, startEdit: false });
    editor.addChildNode(imgBox, 'box', { text: 'Кнопки', position: { x: 840, y: -80 }, startEdit: false });

    const curDoc = editor.store.state.doc;

    // 1. Anti-hairline ветвей и обводок работает только в gentle на дальнем зуме (< 0.72)
    const farWidths = computeOpticalBranchWidths(6, 1.5, 0.25, true, 1);
    expect(farWidths.endWidth * 0.25).toBeGreaterThanOrEqual(1.0);
    expect(farWidths.startWidth).toBeGreaterThan(farWidths.endWidth);
    expect(computeOpticalBranchWidths(6, 1.5, 0.25, false, 1)).toEqual({ startWidth: 6, endWidth: 1.5 });
    expect(computeOpticalBranchWidths(6, 1.5, 0.85, true, 1)).toEqual({ startWidth: 6, endWidth: 1.5 });

    expect(computeOpticalStrokeWidth(2, 0.25, true, 1)).toBeGreaterThan(2);
    expect(computeOpticalStrokeWidth(2, 0.25, false, 1)).toBe(2);
    expect(computeOpticalStrokeWidth(2, 0.8, true, 1)).toBe(2);

    // 2. Плавное приглушение микротекста (100% на активном узле или при читаемом кегле, 0.12 для шума/маяка)
    expect(computeGentleTextOpacity(14, 0.28, { isGentleZoom: false })).toBe(1);
    expect(computeGentleTextOpacity(14, 0.28, { isGentleZoom: true, isProminent: true })).toBe(1);
    expect(computeGentleTextOpacity(14, 0.9, { isGentleZoom: true })).toBe(1);
    expect(computeGentleTextOpacity(14, 0.28, { isGentleZoom: true })).toBe(0.12);
    const midOpacity = computeGentleTextOpacity(16, 0.5, { isGentleZoom: true });
    expect(midOpacity).toBeGreaterThan(0.12);
    expect(midOpacity).toBeLessThan(1);
    expect(computeGentleTextOpacity(20, 0.45, { isGentleZoom: true, hasLandmark: true })).toBe(0.12);

    // 3. Микро-шум (4 точки развилки, бейджи) скрывается только на дальнем зуме у пассивных узлов
    expect(shouldHideGentleMicroDetails(0.35, true, false)).toBe(true);
    expect(shouldHideGentleMicroDetails(0.35, true, true)).toBe(false);
    expect(shouldHideGentleMicroDetails(0.6, true, false)).toBe(false);
    expect(shouldHideGentleMicroDetails(0.35, false, false)).toBe(false);

    // 4. Ориентиры-маяки верхних уровней не перекрываются и не ложатся поверх картинки
    const visibleIds = Object.keys(curDoc.nodes);
    const curves = new Map<string, CubicBezier>();
    for (const id of visibleIds) {
      const node = curDoc.nodes[id]!;
      if (!node.parentId) continue;
      const parent = curDoc.nodes[node.parentId];
      if (!parent) continue;
      curves.set(id, computeBranchCurve(node, parent));
    }

    expect(computeGentleZoomLandmarks(curDoc, visibleIds, curves, { zoom: 0.7 })).toEqual([]);
    const landmarks = computeGentleZoomLandmarks(curDoc, visibleIds, curves, { zoom: 0.28 });
    expect(landmarks.length).toBeGreaterThanOrEqual(2);
    const imgLandmark = landmarks.find((l) => l.nodeId === imgBox);
    expect(imgLandmark).toBeDefined();
    expect(imgLandmark!.label).toContain('Оформление');
    const imgNode = curDoc.nodes[imgBox]!;
    const dims = computeBoxDimensions(imgNode, curDoc);
    // Маяк карточки с изображением стоит строго под её нижней границей, не закрывая миниатюру
    expect(imgLandmark!.worldY).toBeGreaterThan(imgNode.geometry.y + dims.height / 2);

    // 5. Синхронизация zoomOpticsMode с semanticLodEnabled / adaptiveZoomLayoutEnabled
    expect(editor.store.state.zoomOpticsMode).toBe('staged');
    expect(editor.store.state.semanticLodEnabled).toBe(true);
    expect(editor.store.state.adaptiveZoomLayoutEnabled).toBe(true);

    editor.setZoomOpticsMode('gentle');
    expect(editor.store.state.zoomOpticsMode).toBe('gentle');
    expect(editor.store.state.semanticLodEnabled).toBe(false);
    expect(editor.store.state.adaptiveZoomLayoutEnabled).toBe(false);

    editor.setZoomOpticsMode('classic');
    expect(editor.store.state.zoomOpticsMode).toBe('classic');
    expect(editor.store.state.semanticLodEnabled).toBe(false);
    expect(editor.store.state.adaptiveZoomLayoutEnabled).toBe(false);

    editor.setSemanticLodEnabled(true);
    expect(editor.store.state.zoomOpticsMode).toBe('staged');
    expect(editor.store.state.semanticLodEnabled).toBe(true);

    editor.setSemanticLodEnabled(false);
    expect(editor.store.state.zoomOpticsMode).toBe('classic');
  });

  it('MindMapCanvas в режиме «Аккуратный» держит все дочерние узлы видимыми без схлопывания, прячет микро-точки развилок и рисует маяки', () => {
    resetEntityVisualDefaults();
    const doc = createEmptyMapDocument('Корень карты');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);

    const trunk = editor.addChildNode(rootId, 'organic', {
      text: 'Главная ветка',
      position: { x: 260, y: 0 },
      startEdit: false,
    })!;
    const child = editor.addChildNode(trunk, 'box', {
      text: 'Подветка',
      position: { x: 560, y: -80 },
      startEdit: false,
    })!;
    const leaf = editor.addChildNode(child, 'box', {
      text: 'Глубокий лист',
      position: { x: 860, y: -80 },
      startEdit: false,
    })!;
    editor.setViewport({ x: 400, y: 300, zoom: 0.28 });
    editor.selectNode(null);
    editor.setZoomOpticsMode('gentle');

    const rawLeafX = editor.store.state.doc.nodes[leaf]!.geometry.x;
    const rawLeafY = editor.store.state.doc.nodes[leaf]!.geometry.y;

    const host = document.createElement('div');
    host.style.width = '1200px';
    host.style.height = '800px';
    document.body.appendChild(host);
    const reactRoot = ReactDOM.createRoot(host);

    try {
      act(() => {
        reactRoot.render(
          <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
        );
      });

      // Все узлы (включая глубокий лист) присутствуют в DOM и не схлопнуты
      expect(host.querySelector(`[data-branch-node-id="${trunk}"]`)).not.toBeNull();
      expect(host.querySelector(`[data-node-id="${child}"]`)).not.toBeNull();
      expect(host.querySelector(`[data-node-id="${leaf}"]`)).not.toBeNull();
      expect(host.querySelector('[data-testid^="semantic-lod-membrane-"]')).toBeNull();

      // Слой ориентиров-маяков верхнего уровня отрендерен
      const landmarkLayer = host.querySelector('[data-testid="gentle-zoom-landmarks"]');
      expect(landmarkLayer).not.toBeNull();
      expect(
        landmarkLayer!.querySelectorAll('[data-testid^="gentle-zoom-landmark-"]').length,
      ).toBeGreaterThanOrEqual(1);

      // Пассивные 4-точечные развилки скрыты на дальнем масштабе в gentle
      expect(host.querySelectorAll('[data-junction-mode="gizmo"]').length).toBe(0);

      // Переключение в «1:1» убирает маяки и возвращает обычные 4-точечные развилки
      act(() => {
        editor.setZoomOpticsMode('classic');
      });
      expect(host.querySelector('[data-testid="gentle-zoom-landmarks"]')).toBeNull();
      expect(host.querySelectorAll('[data-junction-mode="gizmo"]').length).toBeGreaterThanOrEqual(1);

      // Переключение в «Поэтапный» снова скрывает глубокий лист под Semantic LOD без мутации исходных координат
      act(() => {
        editor.setZoomOpticsMode('staged');
      });
      expect(host.querySelector(`[data-node-id="${leaf}"]`)).toBeNull();
      expect(editor.store.state.doc.nodes[leaf]!.geometry.x).toBe(rawLeafX);
      expect(editor.store.state.doc.nodes[leaf]!.geometry.y).toBe(rawLeafY);
    } finally {
      act(() => {
        reactRoot.unmount();
      });
      host.remove();
    }
  });
});
