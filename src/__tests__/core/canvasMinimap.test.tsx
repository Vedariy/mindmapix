import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CanvasMinimap } from '../../components/canvas/CanvasMinimap';
import { EditorToolbars } from '../../components/toolbar/EditorToolbars';
import {
  buildMinimapScene,
  computeViewportFromMinimapDrag,
  computeViewportWorldRect,
  doesMapOverflowViewport,
  findHoveredMinimapNode,
  minimapToWorld,
  resolveNextMinimapModeOnToggle,
  shouldShowMinimap,
  worldToMinimap,
} from '../../core/geometry/minimap';
import { createEmptyMapDocument } from '../../core/model/document';
import { resetAppSettings, updateAppSettings } from '../../core/store/appSettingsStore';
import { createEditorStore } from '../../core/store/editorStore';
import { resetEntityVisualDefaults } from '../../core/store/entityVisualDefaultsStore';

describe('CanvasMinimap: геометрия, авто-видимость и интерактивная навигация', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    resetAppSettings();
    resetEntityVisualDefaults();
    vi.restoreAllMocks();
  });

  it('корректно вычисляет авто-показ при выходе карты за экран, round-trip координат и силуэт всех веток без LOD-схлопывания', () => {
    const doc = createEmptyMapDocument('Центр');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);
    editor.setViewport({ x: 600, y: 400, zoom: 1 });

    // Небольшая карта целиком помещается в 1200×800 → auto скрыт, always виден, hidden скрыт
    expect(doesMapOverflowViewport(editor.store.state.doc, 1200, 800)).toBe(false);
    expect(shouldShowMinimap('auto', editor.store.state.doc, 1200, 800)).toBe(false);
    expect(shouldShowMinimap('always', editor.store.state.doc, 1200, 800)).toBe(true);
    expect(shouldShowMinimap('hidden', editor.store.state.doc, 1200, 800)).toBe(false);

    // Логика тумблера при клике
    expect(resolveNextMinimapModeOnToggle('auto', false, false)).toBe('always');
    expect(resolveNextMinimapModeOnToggle('always', true, false)).toBe('hidden');
    expect(resolveNextMinimapModeOnToggle('auto', true, true)).toBe('hidden');
    expect(resolveNextMinimapModeOnToggle('hidden', false, true)).toBe('auto');
    expect(resolveNextMinimapModeOnToggle('hidden', false, false)).toBe('always');

    // Добавляем глубокую ветку, выходящую далеко за пределы экрана, плюс медиа-карточку и вручную свёрнутую ветку
    const trunk = editor.addChildNode(rootId, 'organic', {
      text: 'Большая ветка',
      position: { x: 420, y: -120 },
      startEdit: false,
    })!;
    const mediaBox = editor.addChildNode(trunk, 'box', {
      text: 'Скриншот экрана',
      position: { x: 980, y: -140 },
      startEdit: false,
    })!;
    editor.setNodeContent(mediaBox, {
      type: 'image',
      assetId: 'asset-mini-1',
      width: 280,
      height: 180,
    });
    editor.updateNodeText(mediaBox, 'Скриншот экрана');
    const deepLeaf = editor.addChildNode(mediaBox, 'box', {
      text: 'Глубокий лист',
      position: { x: 1420, y: -160 },
      startEdit: false,
    })!;

    const collapsedParent = editor.addChildNode(rootId, 'organic', {
      text: 'Свёрнутая',
      position: { x: -260, y: 120 },
      startEdit: false,
    })!;
    const hiddenChild = editor.addChildNode(collapsedParent, 'box', {
      text: 'Скрытый потомок',
      position: { x: -520, y: 140 },
      startEdit: false,
    })!;
    editor.toggleCollapse(collapsedParent);

    const curDoc = editor.store.state.doc;
    expect(doesMapOverflowViewport(curDoc, 1200, 800)).toBe(true);
    expect(shouldShowMinimap('auto', curDoc, 1200, 800)).toBe(true);

    // Строим сцену на спутниковом зуме (0.28): Semantic LOD скрыл бы deepLeaf,
    // но миникарта показывает полный силуэт (deepLeaf есть, а вручную свёрнутый hiddenChild отсутствует)
    editor.setViewport({ x: 600, y: 400, zoom: 0.28 });
    const scene = buildMinimapScene(editor.store.state.doc, {
      canvasWidth: 220,
      canvasHeight: 136,
      paneWidth: 1200,
      paneHeight: 800,
      selectedNodeIds: [mediaBox],
    });
    const nodeIds = scene.nodes.map((n) => n.id);
    expect(nodeIds).toContain(rootId);
    expect(nodeIds).toContain(trunk);
    expect(nodeIds).toContain(mediaBox);
    expect(nodeIds).toContain(deepLeaf);
    expect(nodeIds).not.toContain(hiddenChild);

    const mediaItem = scene.nodes.find((n) => n.id === mediaBox)!;
    expect(mediaItem.isMedia).toBe(true);
    expect(mediaItem.selected).toBe(true);

    // Точный round-trip world <-> minimap
    const samplePt = { x: 840, y: -210 };
    const mmPt = worldToMinimap(samplePt, scene.transform);
    const backPt = minimapToWorld(mmPt.x, mmPt.y, scene.transform);
    expect(backPt.x).toBeCloseTo(samplePt.x, 4);
    expect(backPt.y).toBeCloseTo(samplePt.y, 4);

    // Перетаскивание рамки камеры на +25px вправо сдвигает мировой minX ровно на +25 / scale
    const startVp = { x: 600, y: 400, zoom: 1 };
    const beforeRect = computeViewportWorldRect(startVp, 1200, 800);
    const nextVp = computeViewportFromMinimapDrag(startVp, 25, -12, scene.transform);
    const afterRect = computeViewportWorldRect(nextVp, 1200, 800);
    expect(afterRect.minX - beforeRect.minX).toBeCloseTo(25 / scene.transform.scale, 4);
    expect(afterRect.minY - beforeRect.minY).toBeCloseTo(-12 / scene.transform.scale, 4);

    // Ховер по координате медиа-узла находит его заголовок
    const hovered = findHoveredMinimapNode(scene, mediaItem.x, mediaItem.y, 12);
    expect(hovered?.label).toBe('Скриншот экрана');
  });

  it('рендерит интерактивную миникарту, сдвигается при открытом инспекторе, реагирует на клик/драг/колесо/даблклик и кнопку в zoom-bar', () => {
    const doc = createEmptyMapDocument('Карта навигации');
    const rootId = doc.rootIds[0]!;
    const editor = createEditorStore(doc);
    const farNode = editor.addChildNode(rootId, 'box', {
      text: 'Дальний блок',
      position: { x: 1400, y: 650 },
      startEdit: false,
    })!;
    editor.setViewport({ x: 600, y: 400, zoom: 1 });

    const pane = document.createElement('div');
    pane.className = 'editor-map-pane';
    Object.defineProperty(pane, 'clientWidth', { value: 1200, configurable: true });
    Object.defineProperty(pane, 'clientHeight', { value: 800, configurable: true });
    document.body.appendChild(pane);

    const onFitScreen = vi.fn();
    const reactRoot = ReactDOM.createRoot(pane);

    const renderAll = (inspectorOpen: boolean) => {
      act(() => {
        reactRoot.render(
          <>
            <EditorToolbars
              editor={editor}
              inspectorOpen={inspectorOpen}
              outlineOpen={false}
              historyOpen={false}
              onToggleInspector={() => {}}
              onToggleOutline={() => {}}
              onToggleHistory={() => {}}
              onCreateNewMap={() => {}}
              onOpenFileDialog={() => {}}
              onSaveOmx={() => {}}
              onSaveOmxAs={() => {}}
              onExportPdf={() => {}}
              onExportSvg={() => {}}
              onExportPng={() => {}}
              onExportOpml={() => {}}
              onFitScreen={onFitScreen}
              onOpenSettings={() => {}}
              onStartPresentation={() => {}}
              onNavigateDashboard={() => {}}
            />
            <CanvasMinimap
              editor={editor}
              inspectorOpen={inspectorOpen}
              onFitScreen={onFitScreen}
            />
          </>,
        );
      });
    };

    try {
      renderAll(false);

      // В режиме auto карта выходит за границы → миникарта видна сразу
      const minimapEl = pane.querySelector('[data-testid="canvas-minimap"]') as HTMLElement | null;
      expect(minimapEl).not.toBeNull();
      expect(minimapEl!.classList.contains('is-inspector-open')).toBe(false);
      expect(pane.querySelector(`[data-minimap-node-id="${farNode}"]`)).not.toBeNull();

      // При открытии инспектора добавляется класс плавного сдвига влево
      renderAll(true);
      expect(
        pane.querySelector('[data-testid="canvas-minimap"]')!.classList.contains('is-inspector-open'),
      ).toBe(true);

      const svgEl = pane.querySelector('[data-testid="canvas-minimap-svg"]') as SVGSVGElement;
      vi.spyOn(svgEl, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        width: 220,
        height: 136,
        right: 220,
        bottom: 136,
        x: 0,
        y: 0,
        toJSON: () => {},
      });

      const firePointer = (
        target: Element,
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

      // Клик в правую нижнюю область миникарты (вне текущей рамки) переносит камеру туда
      const startVpX = editor.store.state.doc.viewport.x;
      act(() => {
        firePointer(svgEl, 'pointerdown', 195, 118);
        firePointer(svgEl, 'pointerup', 195, 118);
      });
      expect(editor.store.state.doc.viewport.x).toBeLessThan(startVpX - 200);

      // Перетаскивание внутри рамки вьюпорта двигает камеру в реальном времени
      const vpRectEl = pane.querySelector('[data-testid="minimap-viewport-rect"]') as SVGRectElement;
      const vpCenterX = Number(vpRectEl.getAttribute('x')) + Number(vpRectEl.getAttribute('width')) / 2;
      const vpCenterY = Number(vpRectEl.getAttribute('y')) + Number(vpRectEl.getAttribute('height')) / 2;
      const vpBeforeDragX = editor.store.state.doc.viewport.x;
      act(() => {
        firePointer(svgEl, 'pointerdown', vpCenterX, vpCenterY);
        firePointer(svgEl, 'pointermove', vpCenterX - 30, vpCenterY);
        firePointer(svgEl, 'pointerup', vpCenterX - 30, vpCenterY);
      });
      expect(editor.store.state.doc.viewport.x).toBeGreaterThan(vpBeforeDragX + 50);

      // Колесо мыши над миникартой масштабирует камеру
      const zoomBeforeWheel = editor.store.state.doc.viewport.zoom;
      act(() => {
        svgEl.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -80 }));
      });
      expect(editor.store.state.doc.viewport.zoom).toBeGreaterThan(zoomBeforeWheel);

      // Двойной клик вызывает onFitScreen
      act(() => {
        svgEl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });
      expect(onFitScreen).toHaveBeenCalledTimes(1);

      // Кнопка «Закрепить» внутри миникарты переключает auto → always
      const pinBtn = pane.querySelector('[data-testid="minimap-pin-mode-btn"]') as HTMLButtonElement;
      act(() => {
        pinBtn.click();
      });
      expect(
        pane.querySelector('[data-testid="canvas-minimap"]')?.getAttribute('data-minimap-mode'),
      ).toBe('always');

      // Кнопка в zoom-bar скрывает миникарту, а повторный клик возвращает её
      const toggleBtn = pane.querySelector('[data-testid="toggle-minimap-btn"]') as HTMLButtonElement;
      expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
      act(() => {
        toggleBtn.click();
      });
      expect(pane.querySelector('[data-testid="canvas-minimap"]')).toBeNull();
      expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');

      act(() => {
        toggleBtn.click();
      });
      expect(pane.querySelector('[data-testid="canvas-minimap"]')).not.toBeNull();

      // Кнопка закрытия × внутри самой миникарты также скрывает её
      const closeBtn = pane.querySelector('[data-testid="minimap-close-btn"]') as HTMLButtonElement;
      act(() => {
        closeBtn.click();
      });
      expect(pane.querySelector('[data-testid="canvas-minimap"]')).toBeNull();

      // Явный updateAppSettings({ minimapMode: 'always' }) снова показывает миникарту
      act(() => {
        updateAppSettings({ minimapMode: 'always' });
      });
      expect(pane.querySelector('[data-testid="canvas-minimap"]')).not.toBeNull();
    } finally {
      act(() => {
        reactRoot.unmount();
      });
      pane.remove();
    }
  });
});
