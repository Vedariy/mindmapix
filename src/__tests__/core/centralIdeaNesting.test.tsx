import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { createEmptyMapDocument, createId } from '../../core/model/document';
import { createSubmapFromNode } from '../../core/model/submap';
import { createEditorStore } from '../../core/store/editorStore';
import { resetEntityVisualDefaults } from '../../core/store/entityVisualDefaultsStore';

describe('Перенос центральной идеи в другую центральную идею / узел (подкарта или ветка)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    resetEntityVisualDefaults();
    vi.restoreAllMocks();
  });

  it('replaceCentralIdeaWithSubmapPortal выносит центральную идею с поддеревом в подкарту, перепривязывает внешние связи и поддерживает Undo', () => {
    const doc = createEmptyMapDocument('Главная карта');
    const rootA = doc.rootIds[0]!;
    const editor = createEditorStore(doc);

    const branchA = editor.addChildNode(rootA, 'organic', {
      text: 'Секция A',
      position: { x: 240, y: -120 },
      startEdit: false,
    })!;
    const rootB = editor.addCentralIdea({ x: 640, y: 80 })!;
    editor.updateNodeText(rootB, 'Виджеты');
    const childB1 = editor.addChildNode(rootB, 'box', {
      text: 'Сборы',
      position: { x: 920, y: 20 },
      startEdit: false,
    })!;
    const childB2 = editor.addChildNode(rootB, 'box', {
      text: 'Донатофон',
      position: { x: 920, y: 150 },
      startEdit: false,
    })!;

    // Внутренняя связь внутри B (должна уйти в подкарту) и внешняя связь B <-> branchA (должна перепривязаться на портал)
    editor.addRelationship(childB1, childB2);
    editor.addRelationship(rootB, branchA);

    const portalId = createId({ entity: 'node', origin: 'submap', traits: ['box'] });
    const subBundle = createSubmapFromNode({
      sourceDoc: editor.store.state.doc,
      nodeId: rootB,
      parentNodeIdOverride: portalId,
    });

    expect(subBundle.document.meta.parentMapId).toBe(editor.store.state.doc.id);
    expect(subBundle.document.meta.parentNodeId).toBe(portalId);
    expect(Object.keys(subBundle.document.nodes)).toHaveLength(3);
    expect(subBundle.document.relationships).toHaveLength(1);

    const createdPortalId = editor.replaceCentralIdeaWithSubmapPortal(
      rootB,
      rootA,
      subBundle.document.id,
      subBundle.document.meta.title,
      { portalNodeId: portalId },
    );

    expect(createdPortalId).toBe(portalId);
    const afterDoc = editor.store.state.doc;
    expect(afterDoc.rootIds).toEqual([rootA]);
    expect(afterDoc.nodes[rootB]).toBeUndefined();
    expect(afterDoc.nodes[childB1]).toBeUndefined();
    expect(afterDoc.nodes[childB2]).toBeUndefined();

    const portal = afterDoc.nodes[portalId]!;
    expect(portal).toBeDefined();
    expect(portal.parentId).toBe(rootA);
    expect(portal.text).toBe('Виджеты');
    expect(portal.attachments.linkedMapId).toBe(subBundle.document.id);
    expect(portal.attachments.linkedMapTitle).toBe('Виджеты');
    expect(afterDoc.nodes[rootA]!.childrenIds).toContain(portalId);

    // Внешняя связь перепривязалась на portalId, внутренняя удалена из родителя
    expect(afterDoc.relationships).toHaveLength(1);
    expect(afterDoc.relationships![0]!.sourceNodeId).toBe(portalId);
    expect(afterDoc.relationships![0]!.targetNodeId).toBe(branchA);

    // Undo полностью восстанавливает исходную центральную идею B и её детей
    editor.undo();
    expect(editor.store.state.doc.rootIds).toContain(rootB);
    expect(editor.store.state.doc.nodes[childB1]).toBeDefined();
    expect(editor.store.state.doc.nodes[portalId]).toBeUndefined();
  });

  it('attachCentralIdeaToParent присоединяет центральную идею как обычную ветку со всеми детьми и защищает последний корень', () => {
    const doc = createEmptyMapDocument('Корень A');
    const rootA = doc.rootIds[0]!;
    const editor = createEditorStore(doc);

    // Нельзя присоединить единственную центральную идею
    const childA = editor.addChildNode(rootA, 'organic', { text: 'Ветка A', startEdit: false })!;
    expect(editor.attachCentralIdeaToParent(rootA, childA)).toBe(false);

    const rootB = editor.addCentralIdea({ x: 540, y: 60 })!;
    editor.updateNodeText(rootB, 'Модуль B');
    const childB = editor.addChildNode(rootB, 'box', {
      text: 'Деталь B',
      position: { x: 800, y: 60 },
      startEdit: false,
    })!;

    // Нельзя присоединить B внутрь собственного потомка
    expect(editor.attachCentralIdeaToParent(rootB, childB)).toBe(false);

    // Присоединяем B к корню A
    expect(editor.attachCentralIdeaToParent(rootB, rootA)).toBe(true);
    const afterDoc = editor.store.state.doc;
    expect(afterDoc.rootIds).toEqual([rootA]);
    expect(afterDoc.nodes[rootB]!.kind).toBe('box');
    expect(afterDoc.nodes[rootB]!.parentId).toBe(rootA);
    expect(afterDoc.nodes[rootA]!.childrenIds).toContain(rootB);
    expect(afterDoc.nodes[rootB]!.childrenIds).toEqual([childB]);
    expect(afterDoc.nodes[childB]!.parentId).toBe(rootB);

    // Undo возвращает B в самостоятельную центральную идею
    editor.undo();
    expect(editor.store.state.doc.rootIds).toContain(rootB);
    expect(editor.store.state.doc.nodes[rootB]!.kind).toBe('central');
    expect(editor.store.state.doc.nodes[rootB]!.parentId).toBeNull();
  });

  it('MindMapCanvas при перетаскивании одной центральной идеи на другую показывает ореол, открывает мини-выбор и выполняет оба сценария', async () => {
    const doc = createEmptyMapDocument('Карта A');
    const rootA = doc.rootIds[0]!;
    const editor = createEditorStore(doc);
    editor.setViewport({ x: 400, y: 300, zoom: 1 });

    const rootB = editor.addCentralIdea({ x: 420, y: 0 })!;
    editor.updateNodeText(rootB, 'Идея B');
    const childB = editor.addChildNode(rootB, 'box', {
      text: 'Лист B',
      position: { x: 660, y: 0 },
      startEdit: false,
    })!;
    editor.stopEditing();
    editor.selectNode(null);

    const origBX = editor.store.state.doc.nodes[rootB]!.geometry.x;
    const origBY = editor.store.state.doc.nodes[rootB]!.geometry.y;

    const onNestCentralAsSubmap = vi.fn(async (srcId: string, dstId: string) => {
      const portalId = createId({ entity: 'node', origin: 'submap', traits: ['box'] });
      const bundle = createSubmapFromNode({
        sourceDoc: editor.store.state.doc,
        nodeId: srcId,
        parentNodeIdOverride: portalId,
      });
      editor.replaceCentralIdeaWithSubmapPortal(
        srcId,
        dstId,
        bundle.document.id,
        bundle.document.meta.title,
        { portalNodeId: portalId },
      );
    });

    const host = document.createElement('div');
    host.style.width = '1200px';
    host.style.height = '800px';
    document.body.appendChild(host);
    const reactRoot = ReactDOM.createRoot(host);

    const dispatchPointer = (
      target: EventTarget,
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      clientX: number,
      clientY: number,
    ) => {
      const ev = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX,
        clientY,
      });
      Object.defineProperty(ev, 'pointerId', { value: 1 });
      target.dispatchEvent(ev);
    };

    try {
      act(() => {
        reactRoot.render(
          <MindMapCanvas
            editor={editor}
            spacePressed={false}
            onOpenInspectorTab={() => {}}
            onNestCentralAsSubmap={onNestCentralAsSubmap}
          />,
        );
      });

      const svgEl = host.querySelector('svg.canvas-stage') as SVGSVGElement;
      vi.spyOn(svgEl, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        width: 1200,
        height: 800,
        right: 1200,
        bottom: 800,
        x: 0,
        y: 0,
        toJSON: () => {},
      });

      // 1. Перетаскиваем rootB (экран 820, 300) на rootA (экран 400, 300)
      const rootBEl = host.querySelector(`[data-node-id="${rootB}"]`) as Element;
      expect(rootBEl).not.toBeNull();

      act(() => {
        dispatchPointer(rootBEl, 'pointerdown', 820, 300);
      });
      act(() => {
        dispatchPointer(window, 'pointermove', 400, 300);
      });

      // Во время наведения над rootA отображается бирюзовый портальный ореол
      expect(host.querySelector(`[data-central-drop-target="${rootA}"]`)).not.toBeNull();

      act(() => {
        dispatchPointer(window, 'pointerup', 400, 300);
      });

      // После отпускания открывается мини-выбор, а rootB возвращён на исходную позицию (без мутации)
      expect(host.querySelector('[data-testid="central-drop-choice-popover"]')).not.toBeNull();
      expect(editor.store.state.doc.nodes[rootB]!.geometry.x).toBe(origBX);
      expect(editor.store.state.doc.nodes[rootB]!.geometry.y).toBe(origBY);

      // Отмена по Escape чисто закрывает выбор без изменений
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(host.querySelector('[data-testid="central-drop-choice-popover"]')).toBeNull();
      expect(editor.store.state.doc.rootIds).toContain(rootB);

      // 2. Повторяем жест и выбираем «🗺️ Вложить как подкарту»
      act(() => {
        dispatchPointer(host.querySelector(`[data-node-id="${rootB}"]`)!, 'pointerdown', 820, 300);
      });
      act(() => {
        dispatchPointer(window, 'pointermove', 400, 300);
      });
      act(() => {
        dispatchPointer(window, 'pointerup', 400, 300);
      });

      const submapBtn = host.querySelector(
        '[data-testid="central-drop-as-submap-btn"]',
      ) as HTMLButtonElement;
      expect(submapBtn).not.toBeNull();
      await act(async () => {
        submapBtn.click();
      });

      expect(onNestCentralAsSubmap).toHaveBeenCalledWith(rootB, rootA);
      expect(host.querySelector('[data-testid="central-drop-choice-popover"]')).toBeNull();
      expect(editor.store.state.doc.rootIds).toEqual([rootA]);
      expect(editor.store.state.doc.nodes[childB]).toBeUndefined();
      expect(host.querySelector('[data-submap-portal]')).not.toBeNull();

      // 3. Создаём центральную идею C, перетаскиваем на rootA и выбираем «🌿 Присоединить как ветку»
      let rootC = '';
      act(() => {
        rootC = editor.addCentralIdea({ x: 420, y: 180 })!;
        editor.updateNodeText(rootC, 'Идея C');
        editor.stopEditing();
        editor.selectNode(null);
      });

      act(() => {
        dispatchPointer(host.querySelector(`[data-node-id="${rootC}"]`)!, 'pointerdown', 820, 480);
      });
      act(() => {
        dispatchPointer(window, 'pointermove', 400, 300);
      });
      act(() => {
        dispatchPointer(window, 'pointerup', 400, 300);
      });

      const branchBtn = host.querySelector(
        '[data-testid="central-drop-as-branch-btn"]',
      ) as HTMLButtonElement;
      expect(branchBtn).not.toBeNull();
      act(() => {
        branchBtn.click();
      });

      expect(host.querySelector('[data-testid="central-drop-choice-popover"]')).toBeNull();
      expect(editor.store.state.doc.rootIds).toEqual([rootA]);
      expect(editor.store.state.doc.nodes[rootC]!.parentId).toBe(rootA);
      expect(editor.store.state.doc.nodes[rootC]!.kind).toBe('box');
    } finally {
      act(() => {
        reactRoot.unmount();
      });
      host.remove();
    }
  });
});
