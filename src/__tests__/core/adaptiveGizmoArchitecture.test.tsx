import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { resolveAdaptiveNodeGizmoModel } from '../../core/gizmo';
import {
  createChildNode,
  createEmptyMapDocument,
  getFreeRootIds,
} from '../../core/model/document';
import {
  registerPlugin,
  setPluginEnabled,
  unregisterPlugin,
} from '../../core/plugins/registry';
import type { MindMapixPlugin } from '../../core/plugins/types';
import { createEditorStore } from '../../core/store/editorStore';
import { registerBuiltinPlugins } from '../../plugins';

describe('Context-Adaptive 3-Layer Node Gizmo Architecture (Headless Intents -> Budget Solver -> Pluggable Renderer)', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;
  const tempPluginIds: string[] = [];

  beforeEach(() => {
    registerBuiltinPlugins();
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    container.style.width = '1280px';
    container.style.height = '800px';
    document.body.appendChild(container);
    root = ReactDOM.createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    while (tempPluginIds.length > 0) {
      const id = tempPluginIds.pop()!;
      setPluginEnabled(id, true);
      unregisterPlugin(id);
    }
  });

  it('защищает базовые сценарии ядра (reservedCore) от перезаписи плагинами, разводит сферы без коллизий и скрывает кнопки создания на заблокированном узле', () => {
    const doc = createEmptyMapDocument('Core Reservation Test');
    const centralId = doc.rootIds[0]!;
    const branch = createChildNode({
      doc,
      parentId: centralId,
      kind: 'organic',
      text: 'Main Branch',
      x: 240,
      y: 0,
    });
    doc.nodes[branch.id] = branch;
    doc.nodes[centralId]!.childrenIds.push(branch.id);

    const sub = createChildNode({
      doc,
      parentId: branch.id,
      kind: 'organic',
      text: 'Sub Branch',
      x: 400,
      y: 0,
    });
    doc.nodes[sub.id] = sub;
    branch.childrenIds.push(sub.id);

    const editor = createEditorStore(doc);

    // Плагин пытается захватить зарезервированный ID 'core:move' и слот 'hub' / 'outward-primary'
    const intrusiveContributions = [
      {
        id: 'core:move',
        priority: 9999,
        isApplicable: () => true,
        resolveIntent: () => ({
          label: 'Hijack Hub',
          tooltip: 'Hijack Hub',
          interactionKind: 'click' as const,
          preferredSlot: 'hub' as const,
          priority: 9999,
          tone: 'violet' as const,
        }),
      },
      {
        id: 'plugin-second-tool',
        priority: 50,
        isApplicable: () => true,
        resolveIntent: () => ({
          label: 'Hijack Outward',
          tooltip: 'Hijack Outward',
          interactionKind: 'click' as const,
          preferredSlot: 'outward-primary' as const,
          priority: 50,
          tone: 'emerald' as const,
        }),
      },
    ];

    const model = resolveAdaptiveNodeGizmoModel({
      doc: editor.store.state.doc,
      node: editor.store.state.doc.nodes[branch.id]!,
      editor,
      isDark: true,
      anchor: { x: 240, y: 0 },
      direction: 1,
      growthAngleRad: 0,
      zoom: 1,
      controlScale: 1.25,
      handlers: {
        popupOpen: false,
        hiddenCount: 0,
        onStartMoveNode: () => {},
        onStartCreateDrag: () => {},
        onTogglePopup: () => {},
        onToggleFold: () => {},
      },
      pluginContributions: intrusiveContributions,
      clientToWorld: (x, y) => ({ x, y }),
      closePopup: () => {},
    });

    expect(model.profile).toBe('classic-branch');
    expect(model.isClassicProfile).toBe(true);

    // Все 5 базовых сценариев MindMapix сохранили свои канонические слоты и ID
    const byId = new Map(model.visibleOrbs.map((o) => [o.intent.id, o]));
    expect(byId.get('core:move')?.resolvedSlot).toBe('hub');
    expect(byId.get('core:menu')?.resolvedSlot).toBe('flank-menu');
    expect(byId.get('core:fold')?.resolvedSlot).toBe('flank-fold');
    expect(byId.get('core:add-organic')?.resolvedSlot).toBe('outward-primary');
    expect(byId.get('core:add-box')?.resolvedSlot).toBe('outward-secondary');

    // Конфликтующие плагины безопасно перенаправлены в свободные адаптивные слоты inner-upper и inner-lower
    expect(byId.get('plugin:core:move')?.resolvedSlot).toBe('inner-upper');
    expect(byId.get('plugin-second-tool')?.resolvedSlot).toBe('inner-lower');

    // Проверяем отсутствие геометрических наложений между всеми 7 видимыми сферами пульта
    for (let i = 0; i < model.visibleOrbs.length; i++) {
      for (let j = i + 1; j < model.visibleOrbs.length; j++) {
        const a = model.visibleOrbs[i]!;
        const b = model.visibleOrbs[j]!;
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        expect(dist).toBeGreaterThanOrEqual(a.radius + b.radius + 0.8);
      }
    }

    // При блокировке ветки (locked = true) кнопки создания + Ветка и + Блок скрываются из модели
    editor.toggleLock(branch.id);
    const lockedModel = resolveAdaptiveNodeGizmoModel({
      doc: editor.store.state.doc,
      node: editor.store.state.doc.nodes[branch.id]!,
      editor,
      isDark: true,
      anchor: { x: 240, y: 0 },
      direction: 1,
      growthAngleRad: 0,
      zoom: 1,
      controlScale: 1.25,
      handlers: {
        popupOpen: false,
        hiddenCount: 0,
        onStartMoveNode: () => {},
        onStartCreateDrag: () => {},
        onTogglePopup: () => {},
        onToggleFold: () => {},
      },
      pluginContributions: [],
      clientToWorld: (x, y) => ({ x, y }),
      closePopup: () => {},
    });
    const lockedIds = lockedModel.visibleOrbs.map((o) => o.intent.id);
    expect(lockedIds).toContain('core:move');
    expect(lockedIds).toContain('core:menu');
    expect(lockedIds).toContain('core:fold');
    expect(lockedIds).not.toContain('core:add-organic');
    expect(lockedIds).not.toContain('core:add-box');
    expect(
      lockedModel.visibleOrbs.find((o) => o.intent.id === 'core:move')?.intent.disabled,
    ).toBe(true);
  });

  it('адаптирует состав пульта по профилю узла: на свободной заметке (free-note) показывает кнопку добавления соседней заметки в кластер', () => {
    const doc = createEmptyMapDocument('Adaptive Profiles');
    const editor = createEditorStore(doc);

    const noteId = editor.addFreeNode({
      position: { x: 320, y: 120 },
      text: 'Первая мысль кластера',
      presentation: 'sticky-note',
      startEdit: false,
    });

    act(() => {
      editor.selectNode(noteId);
      root.render(
        <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });

    const gizmoEl = container.querySelector('.branch-target-gizmo')!;
    expect(gizmoEl.getAttribute('data-gizmo-profile')).toBe('free-note');
    expect(container.querySelector('[data-gizmo-orb="branch-rotation-orb"]')).toBeNull();

    const spawnNoteOrb = container.querySelector<SVGGElement>(
      '[data-gizmo-orb="sticky-cluster-spawn-neighbor"]',
    );
    expect(spawnNoteOrb).not.toBeNull();
    expect(getFreeRootIds(editor.store.state.doc)).toHaveLength(1);

    // Клик по контекстной сфере пульта на заметке создаёт соседнюю заметку-листок в кластере
    act(() => {
      spawnNoteOrb!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(getFreeRootIds(editor.store.state.doc)).toHaveLength(2);
  });

  it('соблюдает бюджет внимания (≤2 плагинных сфер на пульте) и автоматически переносит остальные действия в полосу меню «•••»', () => {
    const executedIds: string[] = [];
    const overflowTestPlugin: MindMapixPlugin = {
      id: 'test-overflow-gizmos',
      name: 'Test Overflow Gizmos',
      version: '1.0.0',
      license: 'Apache-2.0',
      description: 'Tests gizmo attention budget and overflow routing',
      nodeGizmos: [
        {
          id: 'high-prio-tool',
          priority: 90,
          isApplicable: ({ profile }) => profile === 'classic-branch',
          resolveIntent: () => ({
            label: '⚡ Приоритет 1',
            tooltip: 'Приоритет 1',
            interactionKind: 'click',
            preferredSlot: 'inner-upper',
            priority: 90,
            tone: 'violet',
            onExecute: () => executedIds.push('high-prio-tool'),
          }),
        },
        {
          id: 'low-prio-overflow-a',
          priority: 10,
          isApplicable: ({ profile }) => profile === 'classic-branch',
          resolveIntent: () => ({
            label: '🧩 Экстра A',
            tooltip: 'Экстра действие A',
            interactionKind: 'click',
            preferredSlot: 'inner-upper',
            priority: 10,
            tone: 'emerald',
            onExecute: () => executedIds.push('low-prio-overflow-a'),
          }),
        },
        {
          id: 'low-prio-overflow-b',
          priority: 5,
          isApplicable: ({ profile }) => profile === 'classic-branch',
          resolveIntent: () => ({
            label: '🔬 Экстра B',
            tooltip: 'Экстра действие B',
            interactionKind: 'click',
            preferredSlot: 'inner-lower',
            priority: 5,
            tone: 'amber',
            onExecute: () => executedIds.push('low-prio-overflow-b'),
          }),
        },
      ],
    };
    tempPluginIds.push(overflowTestPlugin.id);
    registerPlugin(overflowTestPlugin);

    const doc = createEmptyMapDocument('Budget Test');
    const centralId = doc.rootIds[0]!;
    const branchId = createChildNode({
      doc,
      parentId: centralId,
      kind: 'organic',
      text: 'Parent Branch',
      x: 240,
      y: 0,
    });
    doc.nodes[branchId.id] = branchId;
    doc.nodes[centralId]!.childrenIds.push(branchId.id);

    const child = createChildNode({
      doc,
      parentId: branchId.id,
      kind: 'organic',
      text: 'Leaf',
      x: 400,
      y: 0,
    });
    doc.nodes[child.id] = child;
    branchId.childrenIds.push(child.id);

    const editor = createEditorStore(doc);
    act(() => {
      editor.selectNode(branchId.id);
      root.render(
        <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });

    // На самом пульте видны только топ-2 плагинных сферы (high-prio-tool с priority 90 и branch-rotation-orb с priority 40)
    expect(container.querySelector('[data-gizmo-orb="high-prio-tool"]')).not.toBeNull();
    expect(container.querySelector('[data-gizmo-orb="branch-rotation-orb"]')).not.toBeNull();
    expect(container.querySelector('[data-gizmo-orb="low-prio-overflow-a"]')).toBeNull();
    expect(container.querySelector('[data-gizmo-orb="low-prio-overflow-b"]')).toBeNull();

    // На кнопке меню «•••» появился счётчик переполнения +2
    const menuOrb = container.querySelector('.bt-orb-menu')!;
    expect(menuOrb.textContent).toContain('+2');

    // Открываем меню «•••» — вытесненные действия доступны и исполняются в один клик
    act(() => {
      menuOrb.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const overflowStrip = container.querySelector('[data-testid="gizmo-overflow-popup-strip"]');
    expect(overflowStrip).not.toBeNull();
    const overflowBtnA = container.querySelector<HTMLButtonElement>(
      '[data-gizmo-overflow-action="low-prio-overflow-a"]',
    );
    expect(overflowBtnA).not.toBeNull();

    act(() => {
      overflowBtnA!.click();
    });
    expect(executedIds).toEqual(['low-prio-overflow-a']);
  });

  it('позволяет отдельному плагину полностью заменить UI/UX-скин пульта через NodeGizmoRendererContribution без потери базовых и плагинных сценариев', () => {
    const customSkinPlugin: MindMapixPlugin = {
      id: 'test-radial-ring-gizmo-skin',
      name: 'Radial Ring Gizmo Skin',
      version: '1.0.0',
      license: 'Apache-2.0',
      description: 'Custom UI/UX renderer for node gizmo',
      nodeGizmoRenderers: [
        {
          id: 'radial-glass-ring',
          label: 'Радиальное кольцо',
          priority: 100,
          renderGizmo: ({ model }) =>
            React.createElement(
              'g',
              {
                className: 'branch-target-gizmo custom-radial-ring-skin',
                'data-gizmo-node-id': model.nodeId,
                'data-gizmo-renderer': 'radial-glass-ring',
              },
              model.visibleOrbs.map((orb) =>
                React.createElement(
                  'g',
                  {
                    key: orb.intent.id,
                    'data-skin-action': orb.intent.id,
                    onClick: () =>
                      orb.intent.onExecute?.(model.context, {
                        shiftKey: false,
                        altKey: false,
                        metaKey: false,
                        ctrlKey: false,
                      }),
                  },
                  React.createElement('title', null, orb.intent.label),
                ),
              ),
            ),
        },
      ],
    };
    tempPluginIds.push(customSkinPlugin.id);
    registerPlugin(customSkinPlugin);

    const doc = createEmptyMapDocument('Custom Skin Test');
    const centralId = doc.rootIds[0]!;
    const branch = createChildNode({
      doc,
      parentId: centralId,
      kind: 'organic',
      text: 'Branch',
      x: 220,
      y: 0,
    });
    doc.nodes[branch.id] = branch;
    doc.nodes[centralId]!.childrenIds.push(branch.id);
    const child = createChildNode({
      doc,
      parentId: branch.id,
      kind: 'organic',
      text: 'Child',
      x: 380,
      y: 0,
    });
    doc.nodes[child.id] = child;
    branch.childrenIds.push(child.id);

    const editor = createEditorStore(doc);
    act(() => {
      editor.selectNode(branch.id);
      root.render(
        <MindMapCanvas editor={editor} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });

    // Активен кастомный UI-рендерер, получивший все базовые сценарии ядра + вращение кроны
    const customGizmo = container.querySelector('[data-gizmo-renderer="radial-glass-ring"]');
    expect(customGizmo).not.toBeNull();
    expect(container.querySelector('[data-skin-action="core:move"]')).not.toBeNull();
    expect(container.querySelector('[data-skin-action="core:add-organic"]')).not.toBeNull();
    expect(container.querySelector('[data-skin-action="branch-rotation-orb"]')).not.toBeNull();

    // Клик по действию вращения внутри кастомного скина поворачивает крону на +45° без дублирования бизнес-логики
    act(() => {
      container
        .querySelector<SVGGElement>('[data-skin-action="branch-rotation-orb"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(editor.store.state.doc.nodes[branch.id]!.geometry.growthAngle).toBeCloseTo(
      Math.PI / 4,
      2,
    );

    // При отключении плагина-скина мгновенно возвращается классический фирменный пульт MindMapix
    act(() => {
      setPluginEnabled(customSkinPlugin.id, false);
    });
    expect(container.querySelector('[data-gizmo-renderer="classic-mindmapix"]')).not.toBeNull();
  });
});
