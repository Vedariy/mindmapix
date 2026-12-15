import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { OutlineDrawer } from '../../components/outline/OutlineDrawer';
import { FastCaptureView } from '../../components/views/FastCaptureView';
import { createEmptyMapDocument } from '../../core/model/document';
import { createEditorStore } from '../../core/store/editorStore';
import { registerBuiltinPlugins } from '../../plugins';
import {
  AQAL_PRACTICE_CATALOG,
  applyPracticeToNode,
  buildContextualCentaurPrompt,
  computeAqalBalanceMetrics,
  createAqalWorkspaceTemplateBundle,
  getPracticeById,
  resolveNodeEffectiveQuadrant,
  spawnPolaritySynthesisNode,
  toggleAqalWorkspaceMode,
} from '../../plugins/aqal-methodology';
import { exportDocumentToMarkdown } from '../../plugins/markdown-export';
import {
  materializeMapDocumentFromYDoc,
  writeMapDocumentIntoYDoc,
} from '../../plugins/p2p-collab/yjsBridge';

describe('AQAL Workspace Mode (Compass, Balance Radar, 63 Practices, Polarity Synthesis & Collab)', () => {
  beforeEach(() => {
    registerBuiltinPlugins();
  });

  it('держит ветки строго в своих 4 квадрантах при SmartLayout и детектирует слепые пятна на радаре', () => {
    const { document: doc } = createAqalWorkspaceTemplateBundle();
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;
    const root = doc.nodes[rootId]!;

    const [urId, lrId, llId, ulId] = root.childrenIds;
    expect(resolveNodeEffectiveQuadrant(editor.store.state.doc, urId!)).toBe('ur');
    expect(resolveNodeEffectiveQuadrant(editor.store.state.doc, lrId!)).toBe('lr');
    expect(resolveNodeEffectiveQuadrant(editor.store.state.doc, llId!)).toBe('ll');
    expect(resolveNodeEffectiveQuadrant(editor.store.state.doc, ulId!)).toBe('ul');

    // Создаём сильный инженерный перекос: нагружаем UR и LR 10 подветками, оставляя UL и LL только с 1 якорем
    for (let i = 0; i < 5; i++) {
      editor.addChildNode(urId!, 'organic', { text: `Метрика ${i + 1}`, startEdit: false });
      editor.addChildNode(lrId!, 'organic', { text: `Сервис ${i + 1}`, startEdit: false });
    }

    editor.cleanUpLayout();
    const afterLayout = editor.store.state.doc;
    const cRoot = afterLayout.nodes[rootId]!;

    expect(afterLayout.nodes[urId!]!.geometry.x).toBeGreaterThan(cRoot.geometry.x);
    expect(afterLayout.nodes[urId!]!.geometry.y).toBeLessThan(cRoot.geometry.y);

    expect(afterLayout.nodes[lrId!]!.geometry.x).toBeGreaterThan(cRoot.geometry.x);
    expect(afterLayout.nodes[lrId!]!.geometry.y).toBeGreaterThan(cRoot.geometry.y);

    expect(afterLayout.nodes[llId!]!.geometry.x).toBeLessThan(cRoot.geometry.x);
    expect(afterLayout.nodes[llId!]!.geometry.y).toBeGreaterThan(cRoot.geometry.y);

    expect(afterLayout.nodes[ulId!]!.geometry.x).toBeLessThan(cRoot.geometry.x);
    expect(afterLayout.nodes[ulId!]!.geometry.y).toBeLessThan(cRoot.geometry.y);

    // Радар баланса обязан подсветить дефицит внимания в UL и LL (< 12% при 14 узлах)
    const report = computeAqalBalanceMetrics(afterLayout);
    expect(report.byQuadrant.ur.nodeCount).toBe(6);
    expect(report.byQuadrant.lr.nodeCount).toBe(6);
    expect(report.byQuadrant.ul.nodeCount).toBe(1);
    expect(report.byQuadrant.ll.nodeCount).toBe(1);
    expect(report.blindSpots).toContain('ul');
    expect(report.blindSpots).toContain('ll');
    expect(report.blindSpots).not.toContain('ur');
  });

  it('проверяет все 63 практики в реестре, атомарно разворачивает каркас Event Storming и собирает Кентавр-промпт', () => {
    expect(AQAL_PRACTICE_CATALOG).toHaveLength(63);
    for (const practice of AQAL_PRACTICE_CATALOG) {
      expect(practice.markdownContent.length).toBeGreaterThan(1500);
      expect(practice.scaffoldSteps.length).toBeGreaterThanOrEqual(2);
      expect(practice.rawPromptTemplate.length).toBeGreaterThan(30);
    }

    const { document: doc } = createAqalWorkspaceTemplateBundle();
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;
    const llId = doc.nodes[rootId]!.childrenIds[2]!;

    const historyBefore = editor.store.state.past.length;
    const { createdChildIds, attachedFile } = applyPracticeToNode({
      editor,
      nodeId: llId,
      practiceId: 'll-event-storming',
      createScaffold: true,
    });

    expect(createdChildIds).toHaveLength(5);
    expect(attachedFile?.name).toBe('03-event-storming.md');
    // Вся операция записана ровно 1 шагом Undo
    expect(editor.store.state.past.length).toBe(historyBefore + 1);

    // В развёрнутом каркасе Event Storming автоматически создан Hot Spot
    const reportWithHotSpot = computeAqalBalanceMetrics(editor.store.state.doc);
    expect(reportWithHotSpot.totalHotSpots).toBe(1);

    const esPractice = getPracticeById('ll-event-storming')!;
    const prompt = buildContextualCentaurPrompt(editor.store.state.doc, llId, esPractice);
    expect(prompt).toContain('Event Storming');
    expect(prompt).toContain('LL «МЫ»');
    expect(prompt).toContain('Hot Spot');

    // Один Undo полностью откатывает все 5 подветок и прикрепление файла
    editor.undo();
    expect(editor.store.state.doc.nodes[llId]!.childrenIds).toHaveLength(0);
    expect(editor.store.state.doc.nodes[llId]!.attachments.attachedFiles ?? []).toHaveLength(0);
  });

  it('рождает узел диалектического синтеза из связи-полярности, синхронизирует pluginData через Yjs и рендерит UI-оверлеи', async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

    // 1. На обычной карте AQAL-компас по умолчанию выключен
    const plainEditor = createEditorStore(createEmptyMapDocument('Обычная карта'));
    const container = document.createElement('div');
    document.body.appendChild(container);
    const reactRoot = ReactDOM.createRoot(container);

    await act(async () => {
      reactRoot.render(
        <MindMapCanvas editor={plainEditor} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });
    expect(container.querySelector('.aqal-compass-underlay')).toBeNull();
    expect(container.querySelector('.aqal-balance-radar-hud')).toBeNull();

    // Включаем AQAL-режим переключателем -> появляются компас и радар
    await act(async () => {
      toggleAqalWorkspaceMode(plainEditor, true);
    });
    expect(container.querySelector('.aqal-compass-underlay')).not.toBeNull();
    expect(container.querySelector('.aqal-balance-radar-hud')).not.toBeNull();

    // 2. Проверяем рождение узла синтеза между двумя полюсами
    const { document: aqalDoc } = createAqalWorkspaceTemplateBundle();
    const editor = createEditorStore(aqalDoc);
    const rootId = aqalDoc.rootIds[0]!;
    const [urId, lrId] = aqalDoc.nodes[rootId]!.childrenIds;

    const relId = editor.addRelationship(urId!, lrId!, '↔ Полярность: Скорость vs Надёжность')!;
    editor.setRelationshipsPluginData([relId], 'aqal', { semanticKind: 'polarity' });

    const pastBeforeSynth = editor.store.state.past.length;
    const synthId = spawnPolaritySynthesisNode({ editor, relId })!;
    expect(synthId).toBeTruthy();
    expect(editor.store.state.past.length).toBe(pastBeforeSynth + 1);
    const synthNode = editor.store.state.doc.nodes[synthId]!;
    expect(synthNode.text).toContain('Синтез:');
    expect(synthNode.style.boxShape).toBe('hexagon');
    expect(synthNode.attachments.attachedFiles?.length).toBe(2);

    // Помечаем узел как Hot Spot, проверяем Markdown-экспорт и чипы фильтров в OutlineDrawer + FastCapture
    editor.setNodesPluginData([urId!], 'aqal', { hotSpot: true });
    editor.toggleNodeIcon(urId!, '🔥');

    const exportedMd = exportDocumentToMarkdown(editor.store.state.doc);
    expect(exportedMd).toContain('Интегральный режим AQAL 2.0');
    expect(exportedMd).toContain('Горячие точки (1)');

    await act(async () => {
      reactRoot.render(<OutlineDrawer editor={editor} onClose={() => {}} />);
    });
    expect(container.querySelector('.outline-filter-chips')?.textContent).toContain('Hot Spots (1)');

    await act(async () => {
      reactRoot.render(<FastCaptureView editor={editor} />);
    });
    expect(container.querySelector('.aqal-fast-capture-quadrants')?.textContent).toContain('UL');
    expect(container.querySelector<HTMLElement>('.capture-tools-panel')?.hidden).toBe(true);
    await act(async () => {
      container.querySelector('.fast-capture-input')!.dispatchEvent(
        new KeyboardEvent('keydown', { code: 'Digit2', altKey: true, bubbles: true }),
      );
    });
    expect(editor.store.state.selectedNodeId).toBe(urId);

    // 3. Проверяем Yjs CRDT round-trip для pluginData документа, узлов, quadrantSlot и связей
    const ydocA = new Y.Doc();
    const ydocB = new Y.Doc();
    writeMapDocumentIntoYDoc(ydocA, editor.store.state.doc);
    Y.applyUpdate(ydocB, Y.encodeStateAsUpdate(ydocA));
    const materialized = materializeMapDocumentFromYDoc(ydocB, editor.store.state.doc.id)!;

    expect((materialized.pluginData?.aqal as { enabled?: boolean })?.enabled).toBe(true);
    expect(materialized.nodes[urId!]?.geometry.quadrantSlot).toBe('ne');
    expect(
      (materialized.nodes[urId!]?.pluginData?.aqal as { hotSpot?: boolean })?.hotSpot,
    ).toBe(true);
    const syncedRel = materialized.relationships?.find((r) => r.id === relId);
    expect((syncedRel?.pluginData?.aqal as { semanticKind?: string })?.semanticKind).toBe(
      'polarity',
    );

    await act(async () => {
      reactRoot.unmount();
    });
    container.remove();
  });
});
