// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import { Pin, PinOff, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { subscribeLiveCameraPreview } from '../../core/geometry/canvasRenderCache';
import {
  areMinimapTransformsEqual,
  buildMinimapStaticGeometry,
  computeMinimapMapBounds,
  computeMinimapTransform,
  computeMinimapViewportBox,
  computeViewportCenteredOnWorldPoint,
  computeViewportFromMinimapDrag,
  computeViewportWorldRect,
  doesMapBoundsOverflowViewport,
  findHoveredMinimapNode,
  minimapToWorld,
  type MinimapEdgeItem,
  type MinimapNodeItem,
  type MinimapScene,
  type MinimapTransform,
  type MinimapViewportState,
} from '../../core/geometry/minimap';
import {
  adaptBranchColorForDark,
  isDarkBackgroundColor,
  isDarkThemeId,
  resolveCanvasBackground,
} from '../../core/model/palettes';
import {
  updateAppSettings,
  useAppSettings,
  useResolvedUiDark,
} from '../../core/store/appSettingsStore';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { getVisibleMapPaneSize, type EditorController } from '../../core/store/editorStore';

const MINIMAP_WIDTH = 220;
const MINIMAP_HEIGHT = 136;

interface CanvasMinimapProps {
  editor: EditorController;
  inspectorOpen: boolean;
  onFitScreen: () => void;
}

type MinimapDragState =
  | {
      mode: 'drag-viewport';
      pointerId: number;
      startClientX: number;
      startClientY: number;
      startViewport: MinimapViewportState;
      transform: MinimapTransform;
      moved: boolean;
    }
  | {
      mode: 'scrub-world';
      pointerId: number;
      startClientX: number;
      startClientY: number;
      startLocalX: number;
      startLocalY: number;
      transform: MinimapTransform;
      moved: boolean;
    };

interface MinimapStaticSvgLayersProps {
  edges: readonly MinimapEdgeItem[];
  nodes: readonly MinimapNodeItem[];
  isDarkCanvas: boolean;
  vpStroke: string;
}

const MinimapStaticSvgLayers = React.memo<MinimapStaticSvgLayersProps>(
  ({ edges, nodes, isDarkCanvas, vpStroke }) => (
    <>
      {/* Слой ветвей */}
      <g className="canvas-minimap-edges" pointerEvents="none">
        {edges.map((edge) => {
          const stroke = adaptBranchColorForDark(edge.color, isDarkCanvas);
          return (
            <path
              key={`mm-e-${edge.id}`}
              d={edge.pathD}
              fill="none"
              stroke={edge.selected ? vpStroke : stroke}
              strokeWidth={edge.selected ? 1.85 : edge.depth <= 1 ? 1.5 : 1.05}
              strokeLinecap="round"
              opacity={edge.selected ? 0.98 : edge.depth <= 1 ? 0.88 : 0.68}
            />
          );
        })}
      </g>

      {/* Слой узлов и векторных медиа-карточек */}
      <g className="canvas-minimap-nodes" pointerEvents="none">
        {nodes.map((item) => {
          const accent = adaptBranchColorForDark(item.color, isDarkCanvas);
          if (item.kind === 'central') {
            return (
              <g key={`mm-n-${item.id}`} data-minimap-node-id={item.id}>
                <rect
                  x={item.x - item.width / 2}
                  y={item.y - item.height / 2}
                  width={item.width}
                  height={item.height}
                  rx={Math.min(item.height / 2, 5)}
                  fill={accent}
                  stroke={item.selected ? vpStroke : isDarkCanvas ? '#f8fafc' : '#ffffff'}
                  strokeWidth={item.selected ? 1.5 : 1}
                />
              </g>
            );
          }

          if (item.kind === 'box') {
            const x = item.x - item.width / 2;
            const y = item.y - item.height / 2;
            return (
              <g
                key={`mm-n-${item.id}`}
                data-minimap-node-id={item.id}
                data-minimap-media={item.isMedia ? 'true' : undefined}
              >
                <rect
                  x={x}
                  y={y}
                  width={item.width}
                  height={item.height}
                  rx={1.5}
                  fill={
                    item.isMedia
                      ? isDarkCanvas
                        ? 'rgba(30, 41, 59, 0.92)'
                        : 'rgba(255, 255, 255, 0.94)'
                      : accent
                  }
                  fillOpacity={item.isMedia ? 1 : item.selected ? 0.95 : 0.72}
                  stroke={item.selected ? vpStroke : accent}
                  strokeWidth={item.selected ? 1.4 : item.isMedia ? 1.15 : 0.8}
                />
                {item.isMedia && item.width >= 7 && item.height >= 5 && (
                  <rect
                    x={x + 1.4}
                    y={y + 1.4}
                    width={Math.max(2, item.width - 2.8)}
                    height={Math.max(1.6, item.height - 2.8)}
                    rx={0.8}
                    fill={accent}
                    fillOpacity={0.28}
                  />
                )}
              </g>
            );
          }

          return (
            <circle
              key={`mm-n-${item.id}`}
              data-minimap-node-id={item.id}
              cx={item.x}
              cy={item.y}
              r={Math.max(1.1, item.width / 2)}
              fill={item.selected ? vpStroke : accent}
              opacity={item.selected || item.hovered ? 1 : item.depth <= 1 ? 0.9 : 0.65}
            />
          );
        })}
      </g>
    </>
  ),
);

export const CanvasMinimap: React.FC<CanvasMinimapProps> = ({
  editor,
  inspectorOpen,
  onFitScreen,
}) => {
  const { t } = useLanguage();
  const docNodes = useStore(editor.store, (s) => s.doc.nodes);
  const docRootIds = useStore(editor.store, (s) => s.doc.rootIds);
  const docSettings = useStore(editor.store, (s) => s.doc.settings);
  const viewport = useStore(editor.store, (s) => s.doc.viewport);
  const isDraggingTransaction = useStore(editor.store, (s) => s.activeTransaction !== null);
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const hoveredNodeId = useStore(editor.store, (s) => s.hoveredNodeId);
  const appSettings = useAppSettings();
  const uiIsDark = useResolvedUiDark();

  const [paneSize, setPaneSize] = useState<{ width: number; height: number }>(() =>
    getVisibleMapPaneSize(),
  );
  const [hoverLabel, setHoverLabel] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const viewportRectRef = useRef<SVGRectElement | null>(null);
  const dragRef = useRef<MinimapDragState | null>(null);
  const paneSizeRef = useRef(paneSize);
  paneSizeRef.current = paneSize;
  const zoomSensitivityRef = useRef(appSettings.zoomSensitivity);
  zoomSensitivityRef.current = appSettings.zoomSensitivity;

  useEffect(() => {
    const syncSize = () => {
      const next = getVisibleMapPaneSize();
      setPaneSize((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next,
      );
    };
    syncSize();

    if (typeof window === 'undefined') return;
    window.addEventListener('resize', syncSize);

    const paneEl =
      typeof document !== 'undefined' ? document.querySelector('.editor-map-pane') : null;
    let observer: ResizeObserver | null = null;
    if (paneEl && typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(syncSize);
      observer.observe(paneEl);
    }

    return () => {
      window.removeEventListener('resize', syncSize);
      observer?.disconnect();
    };
  }, []);

  // Мировые границы карты НЕ зависят от камеры; во время перетаскивания узла не перестраиваем их на каждый кадр
  const lastOverflowBoundsRef = useRef<ReturnType<typeof computeMinimapMapBounds>>(null);
  const overflowBounds = useMemo(() => {
    if (appSettings.minimapMode === 'hidden') return null;
    if (isDraggingTransaction && lastOverflowBoundsRef.current) {
      return lastOverflowBoundsRef.current;
    }
    const next = computeMinimapMapBounds(editor.store.state.doc, 28);
    lastOverflowBoundsRef.current = next;
    return next;
  }, [appSettings.minimapMode, isDraggingTransaction, docNodes, docRootIds, docSettings, editor]);

  const isVisible = useMemo(() => {
    if (appSettings.minimapMode === 'hidden') return false;
    if (appSettings.minimapMode === 'always') return true;
    return doesMapBoundsOverflowViewport(
      overflowBounds,
      viewport,
      paneSize.width,
      paneSize.height,
    );
  }, [appSettings.minimapMode, overflowBounds, viewport, paneSize.width, paneSize.height]);

  useEffect(() => {
    if (!isVisible) return;
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.stopPropagation();
      e.preventDefault();
      const sens = zoomSensitivityRef.current || 1;
      const clampedDelta = Math.max(-120, Math.min(120, e.deltaY));
      const factor = Math.exp(-clampedDelta * 0.0022 * sens);
      editor.zoomAtScreenPoint(
        factor,
        paneSizeRef.current.width / 2,
        paneSizeRef.current.height / 2,
      );
    };
    svgEl.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => {
      svgEl.removeEventListener('wheel', onNativeWheel);
    };
  }, [isVisible, editor]);

  const effectiveCanvasBg = useMemo(
    () => resolveCanvasBackground(docSettings.backgroundColor, docSettings.themeId, uiIsDark),
    [docSettings.backgroundColor, docSettings.themeId, uiIsDark],
  );
  const isDarkCanvas = useMemo(
    () => isDarkThemeId(docSettings.themeId) || isDarkBackgroundColor(effectiveCanvasBg),
    [docSettings.themeId, effectiveCanvasBg],
  );

  const lastSceneBoundsRef = useRef<ReturnType<typeof computeMinimapMapBounds>>(null);
  const sceneBounds = useMemo(() => {
    if (!isVisible) return null;
    if (isDraggingTransaction && lastSceneBoundsRef.current) {
      return lastSceneBoundsRef.current;
    }
    const next = computeMinimapMapBounds(editor.store.state.doc, 32);
    lastSceneBoundsRef.current = next;
    return next;
  }, [isVisible, isDraggingTransaction, docNodes, docRootIds, docSettings, editor]);

  const vpWorld = useMemo(
    () => (isVisible ? computeViewportWorldRect(viewport, paneSize.width, paneSize.height) : null),
    [isVisible, viewport, paneSize.width, paneSize.height],
  );

  const stableTransformRef = useRef<MinimapTransform | null>(null);
  const stableTransform = useMemo(() => {
    if (!isVisible || !sceneBounds || !vpWorld) return null;
    const next = computeMinimapTransform(
      sceneBounds,
      vpWorld,
      MINIMAP_WIDTH,
      MINIMAP_HEIGHT,
      10,
    );
    if (areMinimapTransformsEqual(stableTransformRef.current, next)) {
      return stableTransformRef.current!;
    }
    stableTransformRef.current = next;
    return next;
  }, [isVisible, sceneBounds, vpWorld]);

  // Тяжёлый слой всех ветвей и узлов пересобирается ТОЛЬКО вне активного драга и при смене геометрии/проекции
  const lastStaticGeometryRef = useRef<ReturnType<typeof buildMinimapStaticGeometry> | null>(null);
  const staticGeometry = useMemo(() => {
    if (!isVisible || !stableTransform) return null;
    if (isDraggingTransaction && lastStaticGeometryRef.current) {
      return lastStaticGeometryRef.current;
    }
    const next = buildMinimapStaticGeometry(editor.store.state.doc, stableTransform, {
      selectedNodeIds,
      hoveredNodeId,
      branchSteepness: appSettings.branchSteepness,
    });
    lastStaticGeometryRef.current = next;
    return next;
  }, [
    isVisible,
    isDraggingTransaction,
    stableTransform,
    docNodes,
    docRootIds,
    docSettings,
    selectedNodeIds,
    hoveredNodeId,
    appSettings.branchSteepness,
    editor,
  ]);

  // Во время прямого DOM-глайда камеры обновляем только 1 <rect> рамки вьюпорта без ререндера React
  useEffect(() => {
    if (!isVisible) return;
    return subscribeLiveCameraPreview(editor, (liveVp) => {
      const rectEl = viewportRectRef.current;
      const transform = stableTransformRef.current;
      if (!rectEl || !transform) return;
      const liveWorld = computeViewportWorldRect(
        liveVp,
        paneSizeRef.current.width,
        paneSizeRef.current.height,
      );
      const box = computeMinimapViewportBox(liveWorld, transform, MINIMAP_WIDTH, MINIMAP_HEIGHT);
      rectEl.setAttribute('x', String(box.x));
      rectEl.setAttribute('y', String(box.y));
      rectEl.setAttribute('width', String(box.width));
      rectEl.setAttribute('height', String(box.height));
      if (box.coversAll) {
        rectEl.setAttribute('stroke-dasharray', '4 3');
      } else {
        rectEl.removeAttribute('stroke-dasharray');
      }
    });
  }, [isVisible, editor]);

  const scene = useMemo((): MinimapScene | null => {
    if (!isVisible || !stableTransform || !staticGeometry || !vpWorld) return null;
    return {
      transform: stableTransform,
      edges: staticGeometry.edges,
      nodes: staticGeometry.nodes,
      viewportBox: computeMinimapViewportBox(
        vpWorld,
        stableTransform,
        MINIMAP_WIDTH,
        MINIMAP_HEIGHT,
      ),
    };
  }, [isVisible, stableTransform, staticGeometry, vpWorld]);

  if (!isVisible || !scene) return null;

  const getLocalCoords = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return { x: clientX, y: clientY };
    }
    return {
      x: ((clientX - rect.left) / rect.width) * MINIMAP_WIDTH,
      y: ((clientY - rect.top) / rect.height) * MINIMAP_HEIGHT,
    };
  };

  const isInsideViewportBox = (lx: number, ly: number): boolean => {
    const vb = scene.viewportBox;
    if (vb.coversAll) return false;
    return lx >= vb.x && lx <= vb.x + vb.width && ly >= vb.y && ly <= vb.y + vb.height;
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();

    const local = getLocalCoords(e.clientX, e.clientY);
    const vp = editor.store.state.doc.viewport;

    if (isInsideViewportBox(local.x, local.y)) {
      dragRef.current = {
        mode: 'drag-viewport',
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startViewport: { ...vp },
        transform: scene.transform,
        moved: false,
      };
    } else {
      dragRef.current = {
        mode: 'scrub-world',
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startLocalX: local.x,
        startLocalY: local.y,
        transform: scene.transform,
        moved: false,
      };
    }

    setDragging(true);
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // jsdom / synthetic pointer events без активного захвата
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (drag) {
      e.stopPropagation();
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      if (!drag.moved && Math.hypot(dx, dy) > 2.5) {
        drag.moved = true;
      }

      if (drag.mode === 'drag-viewport') {
        const rect = svgRef.current?.getBoundingClientRect();
        const scaleX = rect && rect.width > 0 ? MINIMAP_WIDTH / rect.width : 1;
        const scaleY = rect && rect.height > 0 ? MINIMAP_HEIGHT / rect.height : 1;
        const nextVp = computeViewportFromMinimapDrag(
          drag.startViewport,
          dx * scaleX,
          dy * scaleY,
          drag.transform,
        );
        editor.setViewport(nextVp);
      } else if (drag.moved) {
        const local = getLocalCoords(e.clientX, e.clientY);
        const worldPt = minimapToWorld(local.x, local.y, drag.transform);
        const zoom = editor.store.state.doc.viewport.zoom;
        editor.setViewport(
          computeViewportCenteredOnWorldPoint(worldPt, zoom, paneSize.width, paneSize.height),
        );
      }
      return;
    }

    const local = getLocalCoords(e.clientX, e.clientY);
    const hit = findHoveredMinimapNode(scene, local.x, local.y, 12);
    setHoverLabel(hit?.label ?? null);
  };

  const finishDrag = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setDragging(false);

    try {
      if (e.currentTarget.hasPointerCapture?.(drag.pointerId)) {
        e.currentTarget.releasePointerCapture?.(drag.pointerId);
      }
    } catch {
      // ignore
    }

    if (drag.mode === 'scrub-world' && !drag.moved) {
      const worldPt = minimapToWorld(drag.startLocalX, drag.startLocalY, drag.transform);
      editor.centerOnWorldPoint(worldPt, {
        animate: true,
        localCenter: { x: paneSize.width / 2, y: paneSize.height / 2 },
      });
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    e.stopPropagation();
    e.preventDefault();
    onFitScreen();
  };

  const isPinnedAlways = appSettings.minimapMode === 'always';
  const vpStroke = isDarkCanvas ? '#38bdf8' : '#0284c7';
  const vpFill = isDarkCanvas ? 'rgba(56, 189, 248, 0.14)' : 'rgba(2, 132, 199, 0.11)';

  return (
    <div
      className={`floating-panel canvas-minimap ${inspectorOpen ? 'is-inspector-open' : ''} ${dragging ? 'is-dragging' : ''} ${isDarkCanvas ? 'is-dark-surface' : ''}`}
      data-testid="canvas-minimap"
      data-minimap-mode={appSettings.minimapMode}
      role="region"
      aria-label={t('Миникарта навигации')}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <svg
        ref={svgRef}
        className="canvas-minimap-svg"
        data-testid="canvas-minimap-svg"
        width={MINIMAP_WIDTH}
        height={MINIMAP_HEIGHT}
        viewBox={`0 0 ${MINIMAP_WIDTH} ${MINIMAP_HEIGHT}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onPointerLeave={() => {
          if (!dragRef.current) setHoverLabel(null);
        }}
        onDoubleClick={handleDoubleClick}
      >
        <rect
          x={0}
          y={0}
          width={MINIMAP_WIDTH}
          height={MINIMAP_HEIGHT}
          fill={isDarkCanvas ? 'rgba(11, 17, 32, 0.72)' : 'rgba(248, 250, 252, 0.76)'}
        />

        <MinimapStaticSvgLayers
          edges={scene.edges}
          nodes={scene.nodes}
          isDarkCanvas={isDarkCanvas}
          vpStroke={vpStroke}
        />

        {/* Рамка текущей области видимости камеры */}
        <rect
          ref={viewportRectRef}
          className="canvas-minimap-viewport"
          data-testid="minimap-viewport-rect"
          x={scene.viewportBox.x}
          y={scene.viewportBox.y}
          width={scene.viewportBox.width}
          height={scene.viewportBox.height}
          rx={4}
          fill={vpFill}
          stroke={vpStroke}
          strokeWidth={1.5}
          strokeDasharray={scene.viewportBox.coversAll ? '4 3' : undefined}
          pointerEvents="none"
        />
      </svg>

      {/* Тихие мини-кнопки управления в углу при наведении */}
      <div className="canvas-minimap-actions">
        <button
          type="button"
          className={`canvas-minimap-action-btn ${isPinnedAlways ? 'active' : ''}`}
          data-testid="minimap-pin-mode-btn"
          title={
            isPinnedAlways
              ? t('Закреплена всегда (нажмите для автопоказа при выходе за экран)')
              : t('Автопоказ (нажмите, чтобы закрепить всегда)')
          }
          aria-label={
            isPinnedAlways
              ? t('Переключить миникарту в авторежим')
              : t('Закрепить миникарту')
          }
          onClick={() =>
            updateAppSettings({ minimapMode: isPinnedAlways ? 'auto' : 'always' })
          }
        >
          {isPinnedAlways ? <Pin size={11} /> : <PinOff size={11} />}
        </button>
        <button
          type="button"
          className="canvas-minimap-action-btn"
          data-testid="minimap-close-btn"
          title={t('Скрыть миникарту (⇧M)')}
          aria-label={t('Скрыть миникарту')}
          onClick={() => updateAppSettings({ minimapMode: 'hidden' })}
        >
          <X size={11} />
        </button>
      </div>

      {/* Подпись ветви/узла при наведении */}
      {hoverLabel && !dragging && (
        <div className="canvas-minimap-hover-label" data-testid="minimap-hover-label">
          {hoverLabel}
        </div>
      )}
    </div>
  );
};
