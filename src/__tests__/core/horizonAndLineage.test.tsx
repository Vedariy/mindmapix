import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { HorizonSurfaceSheet } from '../../components/horizon/HorizonSurfaceSheet';
import {
  type ReferenceMapSplitRequest,
  RootsPopover,
} from '../../components/horizon/RootsPopover';
import { EditorToolbars } from '../../components/toolbar/EditorToolbars';
import { ReferenceMapSplitPane } from '../../components/viewer/ReferenceMapSplitPane';
import { createEmptyMapDocument, getFreeRootIds } from '../../core/model/document';
import {
  buildRootOriginLink,
  computeRootLineageHighlightSet,
  resolveActiveMapFocus,
  sproutProjectedMap,
} from '../../core/model/horizon';
import {
  getRegisteredHorizonProjectors,
  horizonSpotlightStore,
  registerPlugin,
  setHorizonSpotlightNodeIds,
  unregisterPlugin,
  useResolvedCanvasAttentionMask,
} from '../../core/plugins/registry';
import type { MindMapixPlugin } from '../../core/plugins/types';
import { resetAppSettings } from '../../core/store/appSettingsStore';
import { createEditorStore } from '../../core/store/editorStore';
import {
  buildWorkspaceBackupArchive,
  restoreWorkspaceBackupToRepository,
} from '../../io/omx/workspaceBackupCodec';
import { buildMapSummary, mapRepository } from '../../io/storage/mapRepository';
import { exportDocumentToMarkdown } from '../../plugins/markdown-export';
import { registerBuiltinPlugins } from '../../plugins';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Horizon, Contextual Projection & Root Lineage Architecture', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    registerBuiltinPlugins();
    resetAppSettings();
    setHorizonSpotlightNodeIds(null);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    setHorizonSpotlightNodeIds(null);
    unregisterPlugin('test-horizon-projector');
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('поддерживает Намерение, карточки возможностей Горизонта, переключение Цели и Undo/Redo', () => {
    const editor = createEditorStore(createEmptyMapDocument('Устройство блокчейна'));
    const centralId = editor.store.state.doc.rootIds[0]!;
    const consensusId = editor.addChildNode(centralId, 'organic', {
      text: 'Консенсус',
      startEdit: false,
    })!;
    const tokenomicsId = editor.addChildNode(centralId, 'organic', {
      text: 'Токеномика',
      startEdit: false,
    })!;

    editor.setMapIntention('Разобраться, как работают блокчейн и криптовалюты');
    expect(resolveActiveMapFocus(editor.store.state.doc)).toEqual({
      kind: 'intention',
      label: 'Разобраться, как работают блокчейн и криптовалюты',
    });

    const p1 = editor.addHorizonPossibility({
      contextSurface: 'Повседневность',
      title: 'Оплата зарубежных сервисов',
      sourceNodeIds: [tokenomicsId],
    })!;
    const p2 = editor.addHorizonPossibility({
      contextSurface: 'Садовое сообщество',
      title: 'Прозрачный взаимообмен урожаем без посредника',
      summary: 'Взаимный учёт вкладов участников',
      sourceNodeIds: [consensusId, tokenomicsId],
      suggestedSeeds: ['Как учитывать сезонный урожай?'],
    })!;

    expect(editor.store.state.doc.meta.horizon?.possibilities).toHaveLength(2);

    editor.setFocusedHorizonPossibility(p2);
    const focus = resolveActiveMapFocus(editor.store.state.doc);
    expect(focus?.kind).toBe('goal');
    expect(focus?.label).toBe('Прозрачный взаимообмен урожаем без посредника');

    const summary = buildMapSummary(editor.store.state.doc);
    expect(summary.activeFocusLabel).toBe('Прозрачный взаимообмен урожаем без посредника');
    expect(summary.horizonCount).toBe(2);

    // Undo снимает фокус с p2, Redo возвращает обратно
    editor.undo();
    expect(editor.store.state.doc.meta.horizon?.focusedPossibilityId).toBeUndefined();
    editor.redo();
    expect(editor.store.state.doc.meta.horizon?.focusedPossibilityId).toBe(p2);

    // Переключение фокуса на p1 автоматически переводит p2 обратно в latent
    editor.setFocusedHorizonPossibility(p1);
    const states = Object.fromEntries(
      editor.store.state.doc.meta.horizon!.possibilities.map((p) => [p.id, p.state]),
    );
    expect(states[p1]).toBe('focused');
    expect(states[p2]).toBe('latent');
  });

  it('проращивает возможность в новое пространство в 3 режимах без мутации исходной карты и поддерживает микоризу M <-> N и Markdown-экспорт', () => {
    const blockchainEditor = createEditorStore(createEmptyMapDocument('Устройство блокчейна'));
    const rootA = blockchainEditor.store.state.doc.rootIds[0]!;
    const consensusId = blockchainEditor.addChildNode(rootA, 'organic', {
      text: 'Децентрализованный консенсус',
      startEdit: false,
    })!;
    const smartId = blockchainEditor.addChildNode(rootA, 'organic', {
      text: 'Смарт-контракты',
      startEdit: false,
    })!;

    const posId = blockchainEditor.addHorizonPossibility({
      contextSurface: 'Садовое сообщество',
      title: 'Обмен продукцией сада',
      summary: 'Прозрачный учёт без единого центра',
      sourceNodeIds: [consensusId, smartId],
      suggestedSeeds: ['Единица взаимного учёта'],
    })!;

    const sourceSnapshotBefore = structuredClone(blockchainEditor.store.state.doc);
    const possibility = blockchainEditor.store.state.doc.meta.horizon!.possibilities.find(
      (p) => p.id === posId,
    )!;

    // 1. Режим по умолчанию: посев свободными листками-семенами в почву холста ('soil-leaflets')
    const sproutedSoil = sproutProjectedMap({
      sourceDoc: blockchainEditor.store.state.doc,
      possibility,
      targetWorkspaceId: 'ws-garden',
      plantingMode: 'soil-leaflets',
    });

    // Исходная карта осталась на 100% нетронутой
    expect(blockchainEditor.store.state.doc.nodes).toEqual(sourceSnapshotBefore.nodes);
    expect(sproutedSoil.document.meta.workspaceId).toBe('ws-garden');
    expect(sproutedSoil.document.meta.rootOrigins).toHaveLength(1);
    expect(sproutedSoil.document.meta.rootOrigins![0]!.sourceMapId).toBe(sourceSnapshotBefore.id);
    expect(sproutedSoil.document.meta.rootOrigins![0]!.rootNodes.map((r) => r.snapshotText)).toEqual(
      ['Децентрализованный консенсус', 'Смарт-контракты'],
    );

    const freeLeaflets = getFreeRootIds(sproutedSoil.document);
    expect(freeLeaflets).toHaveLength(3); // 2 корня + 1 suggestedSeed
    for (const fid of freeLeaflets) {
      expect(sproutedSoil.document.nodes[fid]!.presentation).toBe('sticky-note');
    }

    // 2. Режим стартовых органических ветвей ('initial-branches')
    const sproutedBranches = sproutProjectedMap({
      sourceDoc: blockchainEditor.store.state.doc,
      possibility,
      plantingMode: 'initial-branches',
    });
    const branchCentralId = sproutedBranches.document.rootIds[0]!;
    expect(sproutedBranches.document.nodes[branchCentralId]!.childrenIds).toHaveLength(3);

    // 3. Режим чистого холста с корневым мостом ('roots-only')
    const sproutedClean = sproutProjectedMap({
      sourceDoc: blockchainEditor.store.state.doc,
      possibility,
      plantingMode: 'roots-only',
    });
    expect(Object.keys(sproutedClean.document.nodes)).toHaveLength(1);
    expect(sproutedClean.document.meta.rootOrigins).toHaveLength(1);

    // 4. Прививка второго корня из другой карты («Пермакультура») -> микориза M <-> N + экспорт в Markdown
    const permacultureEditor = createEditorStore(createEmptyMapDocument('Пермакультура'));
    const permRoot = permacultureEditor.store.state.doc.rootIds[0]!;
    const guildId = permacultureEditor.addChildNode(permRoot, 'organic', {
      text: 'Симбиоз культур',
      startEdit: false,
    })!;

    const gardenEditor = createEditorStore(sproutedSoil.document);
    gardenEditor.upsertRootOriginLink(
      buildRootOriginLink({
        sourceDoc: permacultureEditor.store.state.doc,
        sourceNodeIds: [guildId],
        contextSurface: 'Экосистема участка',
      }),
    );

    expect(gardenEditor.store.state.doc.meta.rootOrigins).toHaveLength(2);
    const md = exportDocumentToMarkdown(gardenEditor.store.state.doc);
    expect(md).toContain('> **Намерение:**');
    expect(md).toContain('> ✧ **Цель:** Обмен продукцией сада');
    expect(md).toContain(
      '> 🌱 **Корни пространства:** Устройство блокчейна (Децентрализованный консенсус, Смарт-контракты) · Пермакультура (Симбиоз культур)',
    );
  });

  it('сохраняет целостность spawnedMapId и sourceMapId при восстановлении бэкапа .mindmapix.zip с коллизией ID', async () => {
    const srcEditor = createEditorStore(createEmptyMapDocument('Криптография'));
    const srcRoot = srcEditor.store.state.doc.rootIds[0]!;
    const zkId = srcEditor.addChildNode(srcRoot, 'organic', {
      text: 'Zero-Knowledge Proofs',
      startEdit: false,
    })!;
    const pid = srcEditor.addHorizonPossibility({
      contextSurface: 'Приватность',
      title: 'Приватное голосование кооператива',
      sourceNodeIds: [zkId],
    })!;

    const possibility = srcEditor.store.state.doc.meta.horizon!.possibilities[0]!;
    const { document: childDoc } = sproutProjectedMap({
      sourceDoc: srcEditor.store.state.doc,
      possibility,
    });
    srcEditor.markHorizonPossibilitySprouted(pid, childDoc.id, childDoc.meta.title);

    const origSrcId = srcEditor.store.state.doc.id;
    const origChildId = childDoc.id;

    await mapRepository.saveMap(srcEditor.store.state.doc);
    await mapRepository.saveMap(childDoc);

    const backup = await buildWorkspaceBackupArchive({});
    // Восстанавливаем поверх уже существующих карт -> сработает коллизия ID и перелинковка mapIdRemap!
    const restored = await restoreWorkspaceBackupToRepository(backup.bytes, 'copy');
    expect(restored.restoredMaps).toBeGreaterThanOrEqual(2);

    const summaries = await mapRepository.listSummaries();
    const clonedSrcSummary = summaries.find(
      (s) => s.title === 'Криптография' && s.id !== origSrcId,
    )!;
    expect(clonedSrcSummary).toBeDefined();

    const clonedSrcLoaded = await mapRepository.loadMapWithAssets(clonedSrcSummary.id);
    const remappedSpawnedId =
      clonedSrcLoaded!.document.meta.horizon!.possibilities[0]!.spawnedMapId!;
    expect(remappedSpawnedId).not.toBe(origChildId);

    const clonedChildLoaded = await mapRepository.loadMapWithAssets(remappedSpawnedId);
    expect(clonedChildLoaded).not.toBeNull();
    expect(clonedChildLoaded!.document.meta.rootOrigins![0]!.sourceMapId).toBe(
      clonedSrcSummary.id,
    );
  });

  it('регистрирует вендор-нейтральный порт HorizonProjectorContribution и активирует маску подсветки корней на холсте', async () => {
    const mockPlugin: MindMapixPlugin = {
      id: 'test-horizon-projector',
      name: 'Test Context Projector',
      version: '1.0.0',
      license: 'Apache-2.0',
      description: 'Test projector plugin',
      horizonProjectors: [
        {
          id: 'mock-projector',
          label: 'Тестовый проектор',
          projectKnowledgeToContext: async ({ targetContext, focusNodeIds }) => [
            {
              contextSurface: targetContext,
              title: `Синтез для ${targetContext}`,
              sourceNodeIds: focusNodeIds ?? [],
              suggestedSeeds: ['Вопрос-семя 1'],
            },
          ],
        },
      ],
    };
    registerPlugin(mockPlugin);
    expect(getRegisteredHorizonProjectors().map((p) => p.id)).toContain('mock-projector');

    const editor = createEditorStore(createEmptyMapDocument('Центр'));
    const rootId = editor.store.state.doc.rootIds[0]!;
    const lvl1 = editor.addChildNode(rootId, 'organic', { text: 'Ветвь 1', startEdit: false })!;
    const lvl2 = editor.addChildNode(lvl1, 'organic', { text: 'Глубокий лист', startEdit: false })!;
    const other = editor.addChildNode(rootId, 'organic', { text: 'Соседняя ветвь', startEdit: false })!;

    const { anchorSet, lineageSet } = computeRootLineageHighlightSet(editor.store.state.doc, [lvl2]);
    expect(anchorSet.has(lvl2)).toBe(true);
    expect(lineageSet.has(lvl1)).toBe(true);
    expect(lineageSet.has(rootId)).toBe(true);
    expect(lineageSet.has(other)).toBe(false);

    let latestMask: ReturnType<typeof useResolvedCanvasAttentionMask> = null;
    const Probe: React.FC = () => {
      latestMask = useResolvedCanvasAttentionMask({
        doc: editor.store.state.doc,
        selectedNodeIds: [],
        viewMode: 'organic',
      });
      return null;
    };

    await act(async () => {
      root.render(<Probe />);
    });
    expect(latestMask).toBeNull();

    await act(async () => {
      setHorizonSpotlightNodeIds([lvl2]);
    });
    expect(latestMask).not.toBeNull();
    expect(latestMask!.profileId).toBe('horizon-root-spotlight');
    expect(latestMask!.getNodeOpacity(lvl2)).toBe(1);
    expect(latestMask!.getNodeOpacity(lvl1)).toBeGreaterThan(0.8);
    expect(latestMask!.getNodeOpacity(other)).toBeLessThan(0.3);
  });

  it('проверяет полный UI-путь: Компас Горизонта -> строка-ориентир Цели -> подсветка корней -> Split-Screen справочник и высадка семени', async () => {
    const sourceEditor = createEditorStore(createEmptyMapDocument('Блокчейн'));
    const srcRootId = sourceEditor.store.state.doc.rootIds[0]!;
    const srcBranchId = sourceEditor.addChildNode(srcRootId, 'organic', {
      text: 'Механизм консенсуса',
      startEdit: false,
    })!;
    await mapRepository.saveMap(sourceEditor.store.state.doc);

    const posId = sourceEditor.addHorizonPossibility({
      contextSurface: 'Сад',
      title: 'Кооперативный обмен урожаем',
      sourceNodeIds: [srcBranchId],
    })!;
    const { document: childDoc } = sproutProjectedMap({
      sourceDoc: sourceEditor.store.state.doc,
      possibility: sourceEditor.store.state.doc.meta.horizon!.possibilities.find(
        (p) => p.id === posId,
      )!,
      plantingMode: 'roots-only',
    });
    await mapRepository.saveMap(childDoc);
    const allSummaries = await mapRepository.listSummaries();

    const activeEditor = createEditorStore(childDoc);

    const Harness: React.FC = () => {
      const [horizonOpen, setHorizonOpen] = React.useState(false);
      const [rootsOpen, setRootsOpen] = React.useState(false);
      const [picking, setPicking] = React.useState(false);
      const [pickedIds, setPickedIds] = React.useState<string[]>([]);
      const [refSplit, setRefSplit] = React.useState<ReferenceMapSplitRequest | null>(null);

      return (
        <div className="editor-split-layout">
          <div className="editor-map-pane">
            <EditorToolbars
              editor={activeEditor}
              horizonOpen={horizonOpen}
              rootsPopoverOpen={rootsOpen}
              onToggleHorizon={() => setHorizonOpen((v) => !v)}
              onToggleRootsPopover={() => setRootsOpen((v) => !v)}
              inspectorOpen={false}
              outlineOpen={false}
              onToggleInspector={() => {}}
              onToggleOutline={() => {}}
              onStartPresentation={() => {}}
              onNavigateDashboard={() => {}}
              onCreateNewMap={() => {}}
              onOpenFileDialog={() => {}}
              onSaveOmx={() => {}}
              onExportSvg={() => {}}
              onExportPng={() => {}}
              onExportOpml={() => {}}
              onFitScreen={() => {}}
            />
            {horizonOpen && (
              <HorizonSurfaceSheet
                editor={activeEditor}
                workspaces={[
                  {
                    id: 'default',
                    name: 'Основное',
                    color: '#0284c7',
                    icon: '🌱',
                    createdAt: '',
                    updatedAt: '',
                  },
                ]}
                currentWorkspaceId="default"
                pickingRootNodes={picking}
                pickedNodeIds={pickedIds}
                onTogglePickingRootNodes={() => setPicking((v) => !v)}
                onChangePickedNodeIds={setPickedIds}
                onSproutPossibility={() => {}}
                onOpenSpawnedMap={() => {}}
                onClose={() => setHorizonOpen(false)}
              />
            )}
            {rootsOpen && (
              <RootsPopover
                editor={activeEditor}
                availableMaps={allSummaries}
                onNavigateToRootMap={() => {}}
                onOpenReferenceSplit={(req) => setRefSplit(req)}
                onClose={() => setRootsOpen(false)}
              />
            )}
            <MindMapCanvas
              editor={activeEditor}
              spacePressed={false}
              onOpenInspectorTab={() => {}}
            />
          </div>
          {refSplit && (
            <ReferenceMapSplitPane
              request={refSplit}
              widthPercent={45}
              onPlantNodeAsSeed={(seed) => {
                activeEditor.plantExternalSeedNode({ text: seed.text, notesHtml: seed.notesHtml });
              }}
              onOpenFullMap={() => {}}
              onClose={() => setRefSplit(null)}
            />
          )}
        </div>
      );
    };

    await act(async () => {
      root.render(<Harness />);
    });

    // 1. В режиме InStream активная Цель встроена прямо в левый позвоночник шапки (без второй висячей строки) и сворачивается кликом по «×»
    const inlineGoalPill = container.querySelector('.instream-inline-horizon-pill') as HTMLElement;
    expect(inlineGoalPill).not.toBeNull();
    expect(inlineGoalPill.textContent).toContain('Кооперативный обмен урожаем');
    expect(container.querySelector('.horizon-focus-strip')).toBeNull();

    const collapseBtn = container.querySelector(
      '.horizon-focus-collapse-btn',
    ) as HTMLButtonElement;
    await act(async () => {
      collapseBtn.click();
    });
    expect(container.querySelector('.instream-inline-horizon-pill')).toBeNull();

    // 2. Клик по компасу Горизонта разворачивает строку обратно и открывает HorizonSurfaceSheet
    const compassBtn = container.querySelector('.horizon-compass-trigger') as HTMLButtonElement;
    expect(compassBtn).not.toBeNull();
    await act(async () => {
      compassBtn.click();
    });
    expect(container.querySelector('.horizon-surface-sheet')).not.toBeNull();

    // Добавляем карточку возможности с привязкой к корню и проверяем spotlight при наведении
    const localChildId = activeEditor.addChildNode(activeEditor.store.state.doc.rootIds[0]!, 'organic', {
      text: 'Сезонный баланс',
      startEdit: false,
    })!;
    let cardId = '';
    await act(async () => {
      cardId = activeEditor.addHorizonPossibility({
        contextSurface: 'Логистика',
        title: 'Совместный пункт выдачи',
        sourceNodeIds: [localChildId],
      })!;
    });

    const cardEl = container.querySelector(`[data-horizon-card-id="${cardId}"]`) as HTMLElement;
    expect(cardEl).not.toBeNull();
    await act(async () => {
      cardEl.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(horizonSpotlightStore.state.nodeIds).toEqual([localChildId]);

    // 3. Открываем бейдж «Корни (1)» -> открываем исходную карту «Блокчейн» справа в Split-Screen и высаживаем семя
    const rootsBtn = container.querySelector('.roots-lineage-pill') as HTMLButtonElement;
    expect(rootsBtn).not.toBeNull();
    expect(rootsBtn.textContent?.trim()).toBe('1');
    expect(rootsBtn.title).toContain('Питающие корни пространства (1)');

    await act(async () => {
      rootsBtn.click();
    });
    const splitBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.horizon-roots-popover button'),
    ).find((b) => b.textContent?.includes('Справа в Split-Screen'))!;
    expect(splitBtn).toBeDefined();

    await act(async () => {
      splitBtn.click();
    });

    // Ждём асинхронной загрузки карты-источника в ReferenceMapSplitPane
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    const plantBtn = container.querySelector(
      '[data-testid="plant-reference-seed-btn"]',
    ) as HTMLButtonElement;
    expect(plantBtn).not.toBeNull();

    const freeBefore = getFreeRootIds(activeEditor.store.state.doc).length;
    await act(async () => {
      plantBtn.click();
    });
    const freeAfterIds = getFreeRootIds(activeEditor.store.state.doc);
    expect(freeAfterIds).toHaveLength(freeBefore + 1);
    expect(activeEditor.store.state.doc.nodes[freeAfterIds[0]!]!.text).toBe(
      'Механизм консенсуса',
    );
  });
});
