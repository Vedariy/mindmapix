// SPDX-License-Identifier: MIT

import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { BranchRenderGeometryCache } from '../../core/geometry/canvasRenderCache';
import {
  areMinimapTransformsEqual,
  computeMinimapMapBounds,
  computeMinimapTransform,
  computeMinimapViewportBox,
  computeViewportWorldRect,
} from '../../core/geometry/minimap';
import { createEmptyMapDocument, getVisibleNodeIds } from '../../core/model/document';
import { createEditorStore } from '../../core/store/editorStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function buildLargeTestEditor(topBranches = 12, childrenPerBranch = 8) {
  const doc = createEmptyMapDocument('StreamDonation · Perf Test');
  const editor = createEditorStore(doc);
  const rootId = doc.rootIds[0]!;
  const topIds: string[] = [];
  const leafIds: string[] = [];

  for (let i = 0; i < topBranches; i += 1) {
    const topId = editor.addChildNode(rootId, 'organic', {
      text: `Домен ${i + 1}`,
      startEdit: false,
    })!;
    topIds.push(topId);
    for (let j = 0; j < childrenPerBranch; j += 1) {
      const leafId = editor.addChildNode(topId, 'organic', {
        text: `Сервис ${i + 1}.${j + 1}`,
        startEdit: false,
      })!;
      leafIds.push(leafId);
    }
  }
  return { editor, rootId, topIds, leafIds };
}

describe('Производительность рендера холста при зуме, панорамировании и перетаскивании', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = ReactDOM.createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
  });

  it('BranchRenderGeometryCache пересчитывает только затронутые узлы при перетаскивании и 0 узлов при панорамировании', () => {
    const { editor, topIds, leafIds } = buildLargeTestEditor(12, 8);
    const cache = new BranchRenderGeometryCache();

    const runPass = () => {
      const doc = editor.store.state.doc;
      const visibleIds = getVisibleNodeIds(doc);
      const visibleSet = new Set(visibleIds);
      const curves = cache.resolveCurves(doc, visibleIds, visibleSet, 0.45);
      const guides = cache.resolveOrganicTextGuides(
        doc.nodes,
        doc.settings.branchThickness,
        doc.settings.viewMode,
        visibleIds,
        curves,
      );
      const paths = cache.resolveBranchPaths(
        doc.nodes,
        doc.settings.branchThickness,
        visibleIds,
        curves,
        {
          zoom: 1,
          isGentleZoom: false,
          uiControlScale: 1,
          isSpeedMode: false,
        },
      );
      return { curves, guides, paths };
    };

    // Первый проход заполняет кэш (12 + 12*8 = 108 ветвей)
    const first = runPass();
    expect(first.curves.size).toBe(108);
    expect(cache.stats.curveMisses).toBe(108);
    expect(cache.stats.guideMisses).toBe(108);
    expect(cache.stats.pathMisses).toBe(108);

    // 1. Панорамирование камеры не должно сбрасывать ни одной ветки
    cache.resetStats();
    editor.panBy(180, -95);
    runPass();
    expect(cache.stats.curveMisses).toBe(0);
    expect(cache.stats.guideMisses).toBe(0);
    expect(cache.stats.pathMisses).toBe(0);
    expect(cache.stats.curveHits).toBe(108);
    expect(cache.stats.pathHits).toBe(108);

    // 2. Перетаскивание одного листа на карте из 108 ветвей пересчитывает ровно 1 ветку!
    const movedLeafId = leafIds[0]!;
    const prevLeafPath = first.paths.get(movedLeafId)!.polyD;
    cache.resetStats();
    editor.moveNodeBy(movedLeafId, 42, -26, false);
    const afterLeafMove = runPass();
    expect(cache.stats.curveMisses).toBe(1);
    expect(cache.stats.guideMisses).toBe(1);
    expect(cache.stats.pathMisses).toBe(1);
    expect(cache.stats.curveHits).toBe(107);
    expect(afterLeafMove.paths.get(movedLeafId)!.polyD).not.toBe(prevLeafPath);

    // 3. Перетаскивание ветки 1-го уровня с 8 детьми: её дети + верхний веер пересчитываются,
    // а все 88 дочерних веток остальных 11 доменов берутся из кэша (0 пересчётов)
    const movedTopId = topIds[3]!;
    cache.resetStats();
    editor.moveNodeBy(movedTopId, 25, 35, false);
    runPass();
    expect(cache.stats.curveMisses).toBeLessThanOrEqual(20);
    expect(cache.stats.curveHits).toBeGreaterThanOrEqual(88);
  });

  it('Миникарта сохраняет стабильную проекцию (transform) при панорамировании и зуме внутри карты, обновляя лишь viewportBox', () => {
    const { editor } = buildLargeTestEditor(6, 4);
    const doc = editor.store.state.doc;
    const mapBounds = computeMinimapMapBounds(doc, 32)!;
    expect(mapBounds).not.toBeNull();

    const vp1 = computeViewportWorldRect({ x: 400, y: 300, zoom: 1 }, 1280, 800);
    const t1 = computeMinimapTransform(mapBounds, vp1, 220, 136, 10);
    const box1 = computeMinimapViewportBox(vp1, t1, 220, 136);

    const vp2 = computeViewportWorldRect({ x: 340, y: 260, zoom: 1.45 }, 1280, 800);
    const t2 = computeMinimapTransform(mapBounds, vp2, 220, 136, 10);
    const box2 = computeMinimapViewportBox(vp2, t2, 220, 136);

    expect(areMinimapTransformsEqual(t1, t2)).toBe(true);
    expect(box2.width).toBeLessThan(box1.width);
    expect(box2.x).not.toBe(box1.x);
  });

  it('MindMapCanvas сохраняет корректную трансформацию мира при панорамировании и серии зум-тиков колеса', async () => {
    vi.useFakeTimers();
    const { editor } = buildLargeTestEditor(4, 3);

    await act(async () => {
      root.render(
        <MindMapCanvas
          editor={editor}
          spacePressed={false}
          onOpenInspectorTab={() => {}}
        />,
      );
    });

    const svg = container.querySelector('svg.canvas-stage')!;
    expect(svg).not.toBeNull();

    // Серия быстрых событий wheel (имитация трекпада):
    // 1-й тик коммитится сразу, последующие летят прямым DOM-глайдом на rAF без лишних ререндеров React,
    // а через ~150 мс после остановки жеста итоговая камера один раз коммитится в стор.
    const initialZoom = editor.store.state.doc.viewport.zoom;
    let storeUpdatesDuringBurst = 0;
    const unsub = editor.store.subscribe(() => {
      storeUpdatesDuringBurst += 1;
    });

    await act(async () => {
      svg.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -40, clientX: 300, clientY: 200 }),
      );
      svg.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -40, clientX: 300, clientY: 200 }),
      );
      svg.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -40, clientX: 300, clientY: 200 }),
      );
      svg.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -40, clientX: 300, clientY: 200 }),
      );
      vi.advanceTimersByTime(24);
    });

    // За серию из 4 тиков стор обновился ровно 1 раз (на стартовом тике), а <g transform> уже плавно смасштабирован в DOM!
    expect(storeUpdatesDuringBurst).toBe(1);
    const worldGroup = svg.querySelector<SVGGElement>('g[transform^="translate("]')!;
    const liveMatch = worldGroup.getAttribute('transform')?.match(/scale\(([0-9.]+)\)/);
    expect(liveMatch).not.toBeNull();
    const liveDomZoom = Number(liveMatch![1]);
    expect(liveDomZoom).toBeGreaterThan(editor.store.state.doc.viewport.zoom);
    expect(liveDomZoom).toBeGreaterThan(initialZoom);

    // После остановки жеста (>150ms) итоговый зум один раз коммитится в стор и совпадает с DOM
    await act(async () => {
      vi.advanceTimersByTime(180);
    });
    unsub();
    expect(editor.store.state.doc.viewport.zoom).toBeCloseTo(liveDomZoom, 4);
    expect(svg.querySelectorAll('[data-branch-node-id]').length).toBe(16);
  });

  it('перетаскивание ветки через несколько кадров rAF перемещает её точно на дельту курсора без улёта за экран', async () => {
    vi.useFakeTimers();
    const doc = createEmptyMapDocument('Drag Accuracy Test');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;
    const branchId = editor.addChildNode(rootId, 'organic', {
      text: 'Тестовая ветвь',
      startEdit: false,
    })!;

    await act(async () => {
      root.render(
        <MindMapCanvas
          editor={editor}
          spacePressed={false}
          onOpenInspectorTab={() => {}}
        />,
      );
    });

    const branchGroup = container.querySelector<SVGGElement>(
      `[data-branch-node-id="${branchId}"]`,
    )!;
    expect(branchGroup).not.toBeNull();
    const branchPath = branchGroup.querySelector('path[stroke="transparent"]')!;
    expect(branchPath).not.toBeNull();

    const startNode = editor.store.state.doc.nodes[branchId]!;
    const startX = startNode.geometry.x;
    const startY = startNode.geometry.y;
    const zoom = editor.store.state.doc.viewport.zoom;

    // 1. pointerdown на ветке
    await act(async () => {
      branchPath.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 300,
          clientY: 200,
        }),
      );
    });

    // 2. Серия из 5 кадров перетаскивания (по 10px вправо и 6px вниз за кадр -> итого +50px, +30px)
    // После каждого кадра срабатывает rAF -> editor.moveNodesBy -> ререндер MindMapCanvas.
    // Регрессия: ранее dragStateRef.current сбрасывался на устаревший dragState при ререндере,
    // и каждый кадр повторно прибавлял смещение от 1-го шага, унося ветвь за пределы экрана.
    const steps = [
      { x: 310, y: 206 },
      { x: 320, y: 212 },
      { x: 330, y: 218 },
      { x: 340, y: 224 },
      { x: 350, y: 230 },
    ];
    for (const pt of steps) {
      await act(async () => {
        window.dispatchEvent(
          new MouseEvent('pointermove', {
            bubbles: true,
            cancelable: true,
            clientX: pt.x,
            clientY: pt.y,
          }),
        );
        vi.advanceTimersByTime(20);
      });
    }

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          clientX: 350,
          clientY: 230,
        }),
      );
    });

    const endNode = editor.store.state.doc.nodes[branchId]!;
    expect(endNode.geometry.x - startX).toBeCloseTo(50 / zoom, 3);
    expect(endNode.geometry.y - startY).toBeCloseTo(30 / zoom, 3);
  });

  it('панорамирование фона (bgPan) не прыгает при постороннем ререндере в середине жеста', async () => {
    vi.useFakeTimers();
    const { editor, topIds } = buildLargeTestEditor(2, 1);

    await act(async () => {
      root.render(
        <MindMapCanvas
          editor={editor}
          spacePressed={false}
          onOpenInspectorTab={() => {}}
        />,
      );
    });

    const svg = container.querySelector('svg.canvas-stage')!;
    const vp0 = { ...editor.store.state.doc.viewport };

    await act(async () => {
      svg.dispatchEvent(
        new MouseEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: 100,
          clientY: 100,
        }),
      );
    });

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointermove', { bubbles: true, clientX: 120, clientY: 110 }),
      );
      window.dispatchEvent(
        new MouseEvent('pointermove', { bubbles: true, clientX: 150, clientY: 125 }),
      );
      // Провоцируем ререндер MindMapCanvas в середине bgPan
      editor.setHoveredNode(topIds[0]!);
      vi.advanceTimersByTime(20);
    });

    await act(async () => {
      window.dispatchEvent(
        new MouseEvent('pointermove', { bubbles: true, clientX: 170, clientY: 135 }),
      );
      window.dispatchEvent(
        new MouseEvent('pointerup', { bubbles: true, clientX: 170, clientY: 135 }),
      );
    });

    const vp1 = editor.store.state.doc.viewport;
    expect(vp1.x - vp0.x).toBeCloseTo(70, 3);
    expect(vp1.y - vp0.y).toBeCloseTo(35, 3);
  });
});
