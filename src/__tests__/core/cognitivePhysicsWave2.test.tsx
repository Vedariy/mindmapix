import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HorizonSurfaceSheet } from '../../components/horizon/HorizonSurfaceSheet';
import {
  computeAssumptionStressTestImpact,
  detectAssumptionsDeterministic,
  resolveEffectiveNodeGrounding,
} from '../../core/model/cognitiveGrounding';
import {
  FORK_COMPARE_PREVIEW_ID,
  getNodeForkMeta,
} from '../../core/model/decisionForks';
import {
  createEmptyMapDocument,
  getVisibleNodeIds,
} from '../../core/model/document';
import { createForkSproutMap, createSubmapFromNode } from '../../core/model/submap';
import {
  analyzeTensionFieldState,
  computePoleAnchorPositions,
  estimateTensionVectorsDeterministic,
  getTensionPolesDocMeta,
  initializeTensionBodies,
  stepTensionForceSimulation,
  suggestInitialPolesFromDocument,
} from '../../core/model/tensionPoles';
import { DEFAULT_WORKSPACE_ID, type FieldGhostProposal } from '../../core/model/types';
import { registerBuiltinPlugins } from '../../plugins';
import {
  detectLocalAssumptions,
  estimateLocalTensionVectors,
  type LocalCoThinkerConfig,
} from '../../plugins/local-cothinker/localLlmClient';
import { exportDocumentToMarkdown } from '../../plugins/markdown-export';
import { createEditorStore } from '../../core/store/editorStore';
import { exportDocumentToOpml } from '../../io/exporters/opmlExporter';
import { renderPreviewSvg, renderStandaloneSvg } from '../../io/exporters/svgExporter';

describe('Wave II Cognitive Physics: Grounding, Decision Forks & Tension Poles', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('распознаёт два равноправных источника Опоры (DocumentSourceAnchor + authorGroundingNote) и проводит read-only стресс-тест «А если нет?» с реакцией на Горизонте', () => {
    const doc = createEmptyMapDocument('Проверка опор');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;

    const docPillarId = editor.addChildNode(rootId, 'organic', {
      text: 'Замер из PDF-отчёта',
      startEdit: false,
      pluginData: {
        sourceAnchor: {
          assetId: 'asset-pdf-1',
          fileName: 'Q4_Metrics.pdf',
          quoteExcerpt: 'Retention вырос на 18%',
        },
      },
    })!;
    const ownerPillarId = editor.addChildNode(rootId, 'organic', {
      text: 'SLA подтверждён договором',
      startEdit: false,
    })!;
    editor.setNodeGrounding(ownerPillarId, {
      status: 'pillar',
      sourceKind: 'author-guarantee',
      authorGroundingNote: 'Подписанный договор с провайдером №42',
    });

    const assumptionId = editor.addChildNode(rootId, 'organic', {
      text: 'Вероятно, пользователи примут новый онбординг без обучения',
      startEdit: false,
    })!;
    const dependentChildId = editor.addChildNode(assumptionId, 'organic', {
      text: 'Отмена поддержки 1-й линии',
      startEdit: false,
    })!;
    const causalConclusionId = editor.addChildNode(rootId, 'organic', {
      text: 'Экономия 30% бюджета саппорта',
      startEdit: false,
    })!;
    const relId = editor.addRelationship(assumptionId, causalConclusionId, '⇒ вывод');
    expect(relId).toBeTruthy();

    // Детектор допущений находит предположение, но не трогает обе Опоры
    const detected = detectAssumptionsDeterministic(editor.store.state.doc);
    expect(detected.some((c) => c.nodeId === assumptionId)).toBe(true);
    expect(detected.some((c) => c.nodeId === docPillarId)).toBe(false);
    expect(detected.some((c) => c.nodeId === ownerPillarId)).toBe(false);

    // Проверяем оба источника твёрдой Опоры
    expect(resolveEffectiveNodeGrounding(editor.store.state.doc.nodes[docPillarId])).toMatchObject({
      status: 'pillar',
      sourceKind: 'document-anchor',
    });
    expect(
      resolveEffectiveNodeGrounding(editor.store.state.doc.nodes[ownerPillarId]),
    ).toMatchObject({
      status: 'pillar',
      sourceKind: 'author-guarantee',
      authorGroundingNote: 'Подписанный договор с провайдером №42',
    });

    // Создаём Цель на Горизонте, опирающуюся на зависимый вывод
    const possibilityId = editor.addHorizonPossibility({
      contextSurface: 'Доход и экономика',
      title: 'Выйти на самоокупаемость в Q3',
      sourceNodeIds: [causalConclusionId],
    });
    editor.setFocusedHorizonPossibility(possibilityId);

    const historyBeforeStress = editor.store.state.past.length;
    editor.setAssumptionStressTestNodeId(assumptionId);
    // Стресс-тест строго read-only (0 Undo!)
    expect(editor.store.state.past.length).toBe(historyBeforeStress);
    expect(editor.store.state.groundingOpticActive).toBe(true);

    const impact = computeAssumptionStressTestImpact(editor.store.state.doc, assumptionId);
    expect(impact).not.toBeNull();
    expect(impact!.affectedNodeIds).toEqual(
      expect.arrayContaining([assumptionId, dependentChildId, causalConclusionId]),
    );
    expect(impact!.affectedPossibilityIds).toContain(possibilityId);
    expect(impact!.breaksFocusedGoal).toBe(true);
    expect(impact!.isKeystoneAssumption).toBe(true);

    // Проверяем UI реакцию в HorizonSurfaceSheet + Red Team «Найти скрытое допущение»
    const publishedProposals: FieldGhostProposal[] = [];
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);

    act(() => {
      root.render(
        <HorizonSurfaceSheet
          editor={editor}
          workspaces={[
            {
              id: DEFAULT_WORKSPACE_ID,
              name: 'Сад',
              color: '#0284c7',
              icon: '🌱',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ]}
          currentWorkspaceId={DEFAULT_WORKSPACE_ID}
          pickingRootNodes={false}
          pickedNodeIds={[]}
          onTogglePickingRootNodes={() => {}}
          onChangePickedNodeIds={() => {}}
          onSproutPossibility={() => {}}
          onOpenSpawnedMap={() => {}}
          onPublishFieldProposals={(ps) => publishedProposals.push(...ps)}
          onClose={() => {}}
        />,
      );
    });

    expect(container.querySelector('[data-testid="horizon-card-stress-warning"]')).not.toBeNull();
    const redTeamBtn = container.querySelector(
      '[data-testid="horizon-red-team-assumptions-btn"]',
    ) as HTMLButtonElement | null;
    expect(redTeamBtn).not.toBeNull();

    const nodeCountBeforeRedTeam = Object.keys(editor.store.state.doc.nodes).length;
    act(() => {
      redTeamBtn!.click();
    });

    // Red Team публикует soil-seed побег, не мутируя doc.nodes напрямую
    expect(publishedProposals.length).toBeGreaterThanOrEqual(1);
    expect(publishedProposals[0]!.morphology).toBe('soil-seed');
    expect(Object.keys(editor.store.state.doc.nodes).length).toBe(nodeCountBeforeRedTeam);

    act(() => {
      root.unmount();
    });
  });

  it('поддерживает развилку ⑂ [ А | Б | Сравнить ]: локальное превью (0 Undo), фильтрацию 2D-экспортов vs сохранность в MD/OPML, перемаппинг Sub-map, Sprout Space ✧ и авто-роспуск', () => {
    const doc = createEmptyMapDocument('Архитектура хранилища');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;
    const decisionId = editor.addChildNode(rootId, 'organic', {
      text: 'Выбор базы данных',
      startEdit: false,
    })!;
    const childAId = editor.addChildNode(decisionId, 'organic', {
      text: 'PostgreSQL кластер',
      startEdit: false,
    })!;

    const fork = editor.createDecisionFork(decisionId, {
      labelA: 'SQL',
      labelB: 'Local-First',
      seedTextB: 'SQLite + Yjs E2EE',
    });
    expect(fork).not.toBeNull();
    expect(fork!.variants).toHaveLength(2);
    const variantA = fork!.variants[0]!;
    const variantB = fork!.variants[1]!;
    const childBId = variantB.rootChildIds[0]!;
    expect(variantA.rootChildIds).toContain(childAId);
    expect(childBId).toBeTruthy();

    // По умолчанию активен Вариант А: childA видим, childB скрыт на холсте и в 2D-экспорте
    expect(getVisibleNodeIds(editor.store.state.doc)).toContain(childAId);
    expect(getVisibleNodeIds(editor.store.state.doc)).not.toContain(childBId);

    const svgA = renderStandaloneSvg(editor.store.state.doc);
    const previewA = renderPreviewSvg(editor.store.state.doc);
    expect(svgA).toContain('PostgreSQL кластер');
    expect(svgA).not.toContain('SQLite + Yjs E2EE');
    expect(previewA).not.toContain(childBId);

    // Текстовые структурные экспорты сохраняют ОБЕ грани с пометкой альтернативы
    const md = exportDocumentToMarkdown(editor.store.state.doc);
    const opml = exportDocumentToOpml(editor.store.state.doc);
    expect(md).toContain('PostgreSQL кластер');
    expect(md).toContain('SQLite + Yjs E2EE');
    expect(md).toContain('Альтернатива: Local-First');
    expect(opml).toContain('PostgreSQL кластер');
    expect(opml).toContain('[Альтернатива: Local-First] SQLite + Yjs E2EE');

    // Локальное переключение превью и режим Сравнить: 0 Undo!
    const historyCount = editor.store.state.past.length;
    editor.setLocalForkPreviewVariant(decisionId, variantB.id);
    expect(editor.store.state.past.length).toBe(historyCount);
    expect(
      getVisibleNodeIds(editor.store.state.doc, editor.store.state.localPreviewVariantByNodeId),
    ).toContain(childBId);
    expect(
      getVisibleNodeIds(editor.store.state.doc, editor.store.state.localPreviewVariantByNodeId),
    ).not.toContain(childAId);

    editor.setLocalForkPreviewVariant(decisionId, FORK_COMPARE_PREVIEW_ID);
    const compareVisible = getVisibleNodeIds(
      editor.store.state.doc,
      editor.store.state.localPreviewVariantByNodeId,
    );
    expect(compareVisible).toContain(childAId);
    expect(compareVisible).toContain(childBId);

    // Вынос поддерева с развилкой и grounding в Sub-map перемапливает ID граней
    editor.setNodeGrounding(decisionId, {
      status: 'pillar',
      sourceKind: 'author-guarantee',
      authorGroundingNote: 'Бенчмарк подтверждён',
    });
    const { document: subDoc } = createSubmapFromNode({
      sourceDoc: editor.store.state.doc,
      nodeId: decisionId,
    });
    const subRoot = subDoc.nodes[subDoc.rootIds[0]!]!;
    const subFork = getNodeForkMeta(subRoot);
    expect(subFork).not.toBeNull();
    expect(subFork!.variants.every((v) => v.rootChildIds.every((cid) => Boolean(subDoc.nodes[cid])))).toBe(true);
    expect(resolveEffectiveNodeGrounding(subRoot)?.authorGroundingNote).toBe('Бенчмарк подтверждён');

    // Высадка невыбранной грани в новое пространство (Sprout Space ✧)
    const { document: sproutedForkMap } = createForkSproutMap({
      sourceDoc: editor.store.state.doc,
      parentNodeId: decisionId,
      variantId: variantB.id,
    });
    expect(sproutedForkMap.meta.rootOrigins?.[0]?.sourceMapId).toBe(editor.store.state.doc.id);
    expect(
      Object.values(sproutedForkMap.nodes).some((n) => n.text.includes('SQLite + Yjs E2EE')),
    ).toBe(true);

    // Закрепление выбора (1 Undo) + откат
    editor.commitForkVariant(decisionId, variantB.id);
    expect(getNodeForkMeta(editor.store.state.doc.nodes[decisionId])?.committedVariantId).toBe(
      variantB.id,
    );
    expect(getVisibleNodeIds(editor.store.state.doc)).toContain(childBId);
    editor.undo();
    expect(getNodeForkMeta(editor.store.state.doc.nodes[decisionId])?.committedVariantId).toBe(
      variantA.id,
    );

    // Удаление детей предпоследней грани автоматически распускает развилку без «зомби-переключателя»
    editor.deleteNode(childBId);
    expect(getNodeForkMeta(editor.store.state.doc.nodes[decisionId])).toBeNull();
  });

  it('работает силовое поле ⚖ Полюса: локальное открытие без смены viewMode/Undo, опция Грани круга, солвер 60 FPS без порчи node.geometry и расщепление ТРИЗ', () => {
    registerBuiltinPlugins();
    const doc = createEmptyMapDocument('Компромиссы продукта');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;

    const speedId = editor.addChildNode(rootId, 'organic', { text: 'Мгновенный старт', startEdit: false })!;
    const privacyId = editor.addChildNode(rootId, 'organic', { text: 'Нулевой сбор данных', startEdit: false })!;
    const conflictNodeId = editor.addChildNode(rootId, 'organic', { text: 'Единый облачный аккаунт', startEdit: false })!;
    const ballastNodeId = editor.addChildNode(rootId, 'organic', { text: 'Цвет иконки в футере', startEdit: false })!;
    const tensionRelId = editor.addRelationship(speedId, privacyId, '⚡ но')!;

    // Записываем грани Круга для проверки явной опции «Взять грани круга как полюса»
    editor.upsertHorizonFacet({
      participantId: 'p-1',
      participantName: 'Анна',
      participantKind: 'human',
      color: '#0284c7',
      lensNote: 'Скорость входа за 3 секунды',
    });
    editor.upsertHorizonFacet({
      participantId: 'p-2',
      participantName: 'Иван',
      participantKind: 'human',
      color: '#d97706',
      lensNote: 'Абсолютная приватность данных',
    });
    const facetPoles = suggestInitialPolesFromDocument(editor.store.state.doc, {
      fromCircleFacets: true,
    });
    expect(facetPoles).toHaveLength(2);
    expect(facetPoles[0]!.sourceFacetParticipantId).toBe('p-1');

    // Сохраняем авторские координаты Безье перед открытием арены
    const origX = editor.store.state.doc.nodes[conflictNodeId]!.geometry.x;
    const origY = editor.store.state.doc.nodes[conflictNodeId]!.geometry.y;

    // Контекстный вход со связи `⚡ но`
    expect(editor.initializeTensionPolesFromRelationship(tensionRelId)).toBe(true);
    expect(editor.store.state.activeProjectionOpticId).toBe('tension-poles');
    // viewMode документа не ломается и остаётся 'organic' (по умолчанию undefined === 'organic')
    expect(editor.store.state.doc.settings.viewMode ?? 'organic').toBe('organic');

    // Локальное закрытие/открытие арены не создаёт записей в Undo
    const histBeforeToggle = editor.store.state.past.length;
    editor.setActiveProjectionOptic(null);
    editor.setActiveProjectionOptic('tension-poles');
    expect(editor.store.state.past.length).toBe(histBeforeToggle);

    const meta = getTensionPolesDocMeta(editor.store.state.doc)!;
    expect(meta.poles).toHaveLength(2);
    const poleA = meta.poles[0]!;
    const poleB = meta.poles[1]!;

    // Задаём сильное растяжение conflictNodeId противоположными полюсами
    editor.setNodeTensionVector(conflictNodeId, poleA.id, {
      polarity: 'attract',
      strength: 0.95,
      source: 'manual',
    });
    editor.setNodeTensionVector(conflictNodeId, poleB.id, {
      polarity: 'attract',
      strength: 0.95,
      source: 'manual',
    });
    editor.setNodeTensionVector(ballastNodeId, poleA.id, null);
    editor.setNodeTensionVector(ballastNodeId, poleB.id, null);

    const updatedMeta = getTensionPolesDocMeta(editor.store.state.doc)!;
    const anchors = computePoleAnchorPositions(updatedMeta.poles, 230);
    const arenaIds = [conflictNodeId, ballastNodeId];
    const bodies = initializeTensionBodies(arenaIds, 230);
    for (let i = 0; i < 30; i++) {
      stepTensionForceSimulation({
        nodeIds: arenaIds,
        anchors,
        vectorsByNodeId: updatedMeta.nodeVectors,
        bodies,
        arenaRadius: 230,
      });
    }
    const field = analyzeTensionFieldState({
      nodeIds: arenaIds,
      anchors,
      vectorsByNodeId: updatedMeta.nodeVectors,
      bodies,
      arenaRadius: 230,
    });
    expect(field.overstretchedNodeIds).toContain(conflictNodeId);
    expect(field.ballastNodeIds).toContain(ballastNodeId);

    // Авторские координаты Безье в документе абсолютно нетронуты
    expect(editor.store.state.doc.nodes[conflictNodeId]!.geometry.x).toBe(origX);
    expect(editor.store.state.doc.nodes[conflictNodeId]!.geometry.y).toBe(origY);

    // Ручное расщепление перетянутого узла (ТРИЗ) создаёт 2 ветви и снимает конфликт
    const pair = editor.splitOverstretchedNodeManually(conflictNodeId, poleA.id, poleB.id);
    expect(pair).not.toBeNull();
    const afterSplitMeta = getTensionPolesDocMeta(editor.store.state.doc)!;
    expect(afterSplitMeta.nodeVectors[pair![0]]?.[0]?.poleId).toBe(poleA.id);
    expect(afterSplitMeta.nodeVectors[pair![1]]?.[0]?.poleId).toBe(poleB.id);
  });

  it('маршрутизирует System 1 detectLocalAssumptions и estimateLocalTensionVectors через выделенную systemOneModel с Grounded Guard', async () => {
    const doc = createEmptyMapDocument('Тест System 1 Волна II');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;
    const n1 = editor.addChildNode(rootId, 'organic', { text: 'Сервер выдержит 10к RPS', startEdit: false })!;
    const poles = [
      { id: 'p-fast', label: 'Скорость', color: '#0284c7', weight: 1 },
      { id: 'p-safe', label: 'Надёжность', color: '#d97706', weight: 1 },
    ];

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
      const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string; messages?: Array<{ content?: string }> };
      if (body.model) usedModels.push(body.model);
      const isVectors = JSON.stringify(body.messages).includes('силового поля');
      const payload = isVectors
        ? {
            vectors: [
              { nodeId: n1, poleId: 'p-safe', polarity: 'attract', strength: 0.85 },
              { nodeId: 'hallucinated-id', poleId: 'p-fast', polarity: 'attract', strength: 0.9 },
            ],
          }
        : {
            assumptions: [
              { nodeId: n1, rationale: 'Не подтверждено нагрузочным тестом', confidence: 0.88 },
              { nodeId: 'hallucinated-id', rationale: 'Призрак', confidence: 0.9 },
            ],
          };
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const assumptions = await detectLocalAssumptions({ doc: editor.store.state.doc }, cfg, mockFetch);
    expect(assumptions).toHaveLength(1);
    expect(assumptions[0]!.nodeId).toBe(n1);

    const vectors = await estimateLocalTensionVectors(
      { doc: editor.store.state.doc, poles, nodeIds: [n1] },
      cfg,
      mockFetch,
    );
    expect(Object.keys(vectors)).toEqual([n1]);
    expect(vectors[n1]![0]).toMatchObject({
      poleId: 'p-safe',
      polarity: 'attract',
      source: 'system1-draft',
    });

    // Оба вызова пошли строго на качественно выделенную systemOneModel (не model)
    expect(usedModels).toEqual(['qwen2.5:3b', 'qwen2.5:3b']);

    // Детерминированный офлайн fallback также работает без сети
    const det = estimateTensionVectorsDeterministic(editor.store.state.doc, poles, [n1]);
    expect(det).toBeTypeOf('object');
  });
});
