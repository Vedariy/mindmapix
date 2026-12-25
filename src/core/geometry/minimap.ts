// SPDX-License-Identifier: MIT

import { isNonTextContent } from '../model/content';
import { getNodeDepth, getVisibleNodeIds } from '../model/document';
import type { MapDocument, MindNode, Point } from '../model/types';
import { computeBranchCurve, evalCubic } from './bezier';
import {
  computeBoxDimensions,
  computeCentralDimensions,
  computeMapBoundingBox,
  computeSpeedPillMetrics,
} from './textLayout';

export type MinimapVisibilityMode = 'auto' | 'always' | 'hidden';
export type MinimapViewportState = MapDocument['viewport'];

export interface MinimapBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export interface MinimapViewportWorldRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export interface MinimapTransform {
  worldBounds: MinimapBounds;
  scale: number;
  offsetX: number;
  offsetY: number;
  canvasWidth: number;
  canvasHeight: number;
}

export interface MinimapEdgeItem {
  id: string;
  pathD: string;
  color: string;
  depth: number;
  selected: boolean;
}

export interface MinimapNodeItem {
  id: string;
  kind: MindNode['kind'];
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  isMedia: boolean;
  selected: boolean;
  hovered: boolean;
  depth: number;
  label: string;
}

export interface MinimapViewportBox {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Истинно, если текущая камера шире всей области миникарты (сильное отдаление). */
  coversAll: boolean;
}

export interface MinimapStaticGeometry {
  edges: MinimapEdgeItem[];
  nodes: MinimapNodeItem[];
}

export interface MinimapScene {
  transform: MinimapTransform;
  edges: MinimapEdgeItem[];
  nodes: MinimapNodeItem[];
  viewportBox: MinimapViewportBox;
}

/**
 * Проверяет, идентичны ли две аффинные проекции миникарты (чтобы при панорамировании
 * внутри границ карты не перестраивать все сотни кривых и узлов миникарты).
 */
export function areMinimapTransformsEqual(
  a: MinimapTransform | null | undefined,
  b: MinimapTransform | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.scale - b.scale) < 1e-6 &&
    Math.abs(a.offsetX - b.offsetX) < 1e-3 &&
    Math.abs(a.offsetY - b.offsetY) < 1e-3 &&
    a.canvasWidth === b.canvasWidth &&
    a.canvasHeight === b.canvasHeight &&
    Math.abs(a.worldBounds.minX - b.worldBounds.minX) < 1e-3 &&
    Math.abs(a.worldBounds.minY - b.worldBounds.minY) < 1e-3 &&
    Math.abs(a.worldBounds.width - b.worldBounds.width) < 1e-3 &&
    Math.abs(a.worldBounds.height - b.worldBounds.height) < 1e-3
  );
}

/**
 * Вычисляет видимый прямоугольник камеры в мировых координатах холста.
 */
export function computeViewportWorldRect(
  viewport: MinimapViewportState,
  paneWidth: number,
  paneHeight: number,
): MinimapViewportWorldRect {
  const safeZoom = Math.max(0.05, Number.isFinite(viewport.zoom) ? viewport.zoom : 1);
  const w = Math.max(1, paneWidth) / safeZoom;
  const h = Math.max(1, paneHeight) / safeZoom;
  const minX = -viewport.x / safeZoom;
  const minY = -viewport.y / safeZoom;
  return {
    minX,
    minY,
    maxX: minX + w,
    maxY: minY + h,
    width: w,
    height: h,
    centerX: minX + w / 2,
    centerY: minY + h / 2,
  };
}

/**
 * O(1)-проверка выхода заранее вычисленного bounding box карты за границы вьюпорта.
 */
export function doesMapBoundsOverflowViewport(
  mapBounds: MinimapBounds | null,
  viewport: MinimapViewportState,
  paneWidth: number,
  paneHeight: number,
  marginRatio = 0.03,
): boolean {
  if (!mapBounds) return false;
  const vpRect = computeViewportWorldRect(viewport, paneWidth, paneHeight);
  const tolX = vpRect.width * marginRatio;
  const tolY = vpRect.height * marginRatio;
  return (
    mapBounds.minX < vpRect.minX - tolX ||
    mapBounds.maxX > vpRect.maxX + tolX ||
    mapBounds.minY < vpRect.minY - tolY ||
    mapBounds.maxY > vpRect.maxY + tolY
  );
}

/**
 * Вычисляет мировые границы карты для миникарты (не зависит от положения камеры `viewport`).
 */
export function computeMinimapMapBounds(
  doc: MapDocument,
  padding = 32,
): MinimapBounds | null {
  const visibleIds = getVisibleNodeIds(doc);
  if (visibleIds.length === 0) return null;
  return computeMapBoundingBox(doc, padding);
}

/**
 * Проверяет, выходит ли содержимое карты за текущие границы экрана (с мягким допуском).
 * В режиме `auto` миникарта появляется автоматически, когда часть карты скрыта за пределами вьюпорта.
 */
export function doesMapOverflowViewport(
  doc: MapDocument,
  paneWidth: number,
  paneHeight: number,
  marginRatio = 0.03,
): boolean {
  const mapBounds = computeMinimapMapBounds(doc, 28);
  return doesMapBoundsOverflowViewport(mapBounds, doc.viewport, paneWidth, paneHeight, marginRatio);
}

/**
 * Итоговая видимость миникарты с учётом пользовательского режима (`auto` / `always` / `hidden`).
 */
export function shouldShowMinimap(
  mode: MinimapVisibilityMode,
  doc: MapDocument,
  paneWidth: number,
  paneHeight: number,
): boolean {
  if (mode === 'hidden') return false;
  if (mode === 'always') return true;
  return doesMapOverflowViewport(doc, paneWidth, paneHeight);
}

/**
 * Следующий режим при клике на кнопку миникарты в капсуле зума:
 * - если миникарта сейчас видна → скрыть (`hidden`);
 * - если скрыта → вернуть `auto` (когда карта выходит за экран) или `always` (если карта сейчас помещается целиком, чтобы клик сразу дал видимый отклик).
 */
export function resolveNextMinimapModeOnToggle(
  currentMode: MinimapVisibilityMode,
  isCurrentlyVisible: boolean,
  isOverflowing: boolean,
): MinimapVisibilityMode {
  if (isCurrentlyVisible) {
    return 'hidden';
  }
  if (currentMode === 'hidden' && isOverflowing) {
    return 'auto';
  }
  return 'always';
}

/**
 * Строит стабильное аффинное преобразование «мир → координаты миникарты».
 * Пока центр камеры находится внутри карты, масштаб миникарты не «дышит» при паннинге;
 * если пользователь уехал далеко в пустое поле, область мягко расширяется к центру камеры,
 * чтобы карта и рамка вьюпорта одновременно оставались в поле зрения.
 */
export function computeMinimapTransform(
  mapBounds: MinimapBounds,
  viewportRect: MinimapViewportWorldRect,
  canvasWidth: number,
  canvasHeight: number,
  innerPad = 10,
): MinimapTransform {
  const padX = Math.max(70, mapBounds.width * 0.08);
  const padY = Math.max(70, mapBounds.height * 0.08);

  let minX = mapBounds.minX - padX;
  let maxX = mapBounds.maxX + padX;
  let minY = mapBounds.minY - padY;
  let maxY = mapBounds.maxY + padY;

  // Если центр камеры вышел за границы карты — расширяем обзор к центру камеры,
  // чтобы рамка камеры оставалась видимой и можно было легко кликнуть обратно в карту.
  const camMarginX = Math.min(viewportRect.width * 0.35, Math.max(140, mapBounds.width * 0.3));
  const camMarginY = Math.min(viewportRect.height * 0.35, Math.max(140, mapBounds.height * 0.3));
  if (viewportRect.centerX < minX) minX = viewportRect.centerX - camMarginX;
  if (viewportRect.centerX > maxX) maxX = viewportRect.centerX + camMarginX;
  if (viewportRect.centerY < minY) minY = viewportRect.centerY - camMarginY;
  if (viewportRect.centerY > maxY) maxY = viewportRect.centerY + camMarginY;

  const worldW = Math.max(240, maxX - minX);
  const worldH = Math.max(180, maxY - minY);
  const worldBounds: MinimapBounds = {
    minX,
    minY,
    maxX: minX + worldW,
    maxY: minY + worldH,
    width: worldW,
    height: worldH,
    centerX: minX + worldW / 2,
    centerY: minY + worldH / 2,
  };

  const usableW = Math.max(24, canvasWidth - innerPad * 2);
  const usableH = Math.max(24, canvasHeight - innerPad * 2);
  const scale = Math.min(usableW / worldW, usableH / worldH);
  const drawnW = worldW * scale;
  const drawnH = worldH * scale;
  const offsetX = innerPad + (usableW - drawnW) / 2;
  const offsetY = innerPad + (usableH - drawnH) / 2;

  return {
    worldBounds,
    scale,
    offsetX,
    offsetY,
    canvasWidth,
    canvasHeight,
  };
}

export function worldToMinimap(pt: Point, transform: MinimapTransform): Point {
  return {
    x: transform.offsetX + (pt.x - transform.worldBounds.minX) * transform.scale,
    y: transform.offsetY + (pt.y - transform.worldBounds.minY) * transform.scale,
  };
}

export function minimapToWorld(mx: number, my: number, transform: MinimapTransform): Point {
  const safeScale = Math.max(1e-6, transform.scale);
  return {
    x: transform.worldBounds.minX + (mx - transform.offsetX) / safeScale,
    y: transform.worldBounds.minY + (my - transform.offsetY) / safeScale,
  };
}

/**
 * Рассчитывает новое положение камеры при перетаскивании рамки вьюпорта по миникарте.
 */
export function computeViewportFromMinimapDrag(
  startViewport: MinimapViewportState,
  deltaMinimapX: number,
  deltaMinimapY: number,
  transform: MinimapTransform,
): MinimapViewportState {
  const safeScale = Math.max(1e-6, transform.scale);
  const zoom = Math.max(0.05, startViewport.zoom || 1);
  const worldDx = deltaMinimapX / safeScale;
  const worldDy = deltaMinimapY / safeScale;
  return {
    x: startViewport.x - worldDx * zoom,
    y: startViewport.y - worldDy * zoom,
    zoom,
  };
}

/**
 * Рассчитывает положение камеры для немедленного центрирования указанной мировой точки в панели.
 */
export function computeViewportCenteredOnWorldPoint(
  worldPoint: Point,
  zoom: number,
  paneWidth: number,
  paneHeight: number,
): MinimapViewportState {
  const safeZoom = Math.max(0.05, zoom || 1);
  return {
    x: paneWidth / 2 - worldPoint.x * safeZoom,
    y: paneHeight / 2 - worldPoint.y * safeZoom,
    zoom: safeZoom,
  };
}

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function resolveMinimapNodeLabel(node: MindNode): string {
  const text = (node.text ?? '').replace(/\s+/g, ' ').trim();
  if (text) return text;
  if (node.fallbackRepresentation?.text?.trim()) {
    return node.fallbackRepresentation.text.trim();
  }
  return '';
}

/**
 * O(1)-вычисление рамки текущего вьюпорта на миникарте без перестроения ветвей и узлов.
 */
export function computeMinimapViewportBox(
  vpWorld: MinimapViewportWorldRect,
  transform: MinimapTransform,
  canvasWidth: number,
  canvasHeight: number,
): MinimapViewportBox {
  const vpTopLeft = worldToMinimap({ x: vpWorld.minX, y: vpWorld.minY }, transform);
  const vpBottomRight = worldToMinimap({ x: vpWorld.maxX, y: vpWorld.maxY }, transform);
  const rawW = vpBottomRight.x - vpTopLeft.x;
  const rawH = vpBottomRight.y - vpTopLeft.y;
  const coversAll =
    vpTopLeft.x <= 2 &&
    vpTopLeft.y <= 2 &&
    vpBottomRight.x >= canvasWidth - 2 &&
    vpBottomRight.y >= canvasHeight - 2;

  const clampedX1 = clampNum(vpTopLeft.x, 1.5, canvasWidth - 11.5);
  const clampedY1 = clampNum(vpTopLeft.y, 1.5, canvasHeight - 9.5);
  const clampedX2 = clampNum(vpBottomRight.x, clampedX1 + 10, canvasWidth - 1.5);
  const clampedY2 = clampNum(vpBottomRight.y, clampedY1 + 8, canvasHeight - 1.5);

  return {
    x: clampedX1,
    y: clampedY1,
    width: Math.max(10, Math.min(canvasWidth - 3, rawW < 10 ? 10 : clampedX2 - clampedX1)),
    height: Math.max(8, Math.min(canvasHeight - 3, rawH < 8 ? 8 : clampedY2 - clampedY1)),
    coversAll,
  };
}

/**
 * Строит статический слой ветвей и узлов миникарты для заданной проекции `transform`.
 * Не зависит от `viewport` — пока `transform` и узлы не меняются, слой можно полностью переиспользовать.
 */
export function buildMinimapStaticGeometry(
  doc: MapDocument,
  transform: MinimapTransform,
  options: {
    selectedNodeIds?: readonly string[];
    hoveredNodeId?: string | null;
    branchSteepness?: number;
  } = {},
): MinimapStaticGeometry {
  const visibleIds = getVisibleNodeIds(doc);
  const visibleSet = new Set(visibleIds);
  const selectedSet = new Set(options.selectedNodeIds ?? []);

  const steepness = doc.settings.branchSteepness ?? options.branchSteepness;
  const edges: MinimapEdgeItem[] = [];
  const nodes: MinimapNodeItem[] = [];

  for (const id of visibleIds) {
    const node = doc.nodes[id];
    if (!node) continue;
    const depth = getNodeDepth(doc, id);
    const isSelected = selectedSet.has(id);
    const isHovered = options.hoveredNodeId === id;

    if (node.parentId && visibleSet.has(node.parentId)) {
      const parent = doc.nodes[node.parentId];
      if (parent) {
        const curve = computeBranchCurve(node, parent, doc.settings.organicness, steepness);
        const p0 = worldToMinimap(curve.p0, transform);
        const c1 = worldToMinimap(curve.c1, transform);
        const c2 = worldToMinimap(curve.c2, transform);
        const p3 = worldToMinimap(curve.p3, transform);
        edges.push({
          id,
          pathD: `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${c1.x.toFixed(1)} ${c1.y.toFixed(1)}, ${c2.x.toFixed(1)} ${c2.y.toFixed(1)}, ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`,
          color: node.style.branchColor,
          depth,
          selected: isSelected,
        });

        // Для органической ветки ставим точку опоры на внешнем кончике (удобно для ховера и ориентира)
        if (node.kind === 'organic') {
          const anchor = evalCubic(curve, 0.92);
          const pos = worldToMinimap(anchor, transform);
          const dotSize = isSelected ? 4.4 : depth === 1 ? 3.2 : 2.1;
          nodes.push({
            id,
            kind: 'organic',
            x: pos.x,
            y: pos.y,
            width: dotSize,
            height: dotSize,
            color: node.style.branchColor,
            isMedia: isNonTextContent(node.content),
            selected: isSelected,
            hovered: isHovered,
            depth,
            label: resolveMinimapNodeLabel(node),
          });
          continue;
        }
      }
    }

    if (node.kind === 'central') {
      const dims = computeCentralDimensions(node);
      const pos = worldToMinimap({ x: node.geometry.x, y: node.geometry.y }, transform);
      nodes.push({
        id,
        kind: 'central',
        x: pos.x,
        y: pos.y,
        width: Math.max(10, dims.width * transform.scale),
        height: Math.max(6, dims.height * transform.scale),
        color: node.style.branchColor,
        isMedia: isNonTextContent(node.content),
        selected: isSelected,
        hovered: isHovered,
        depth: 0,
        label: resolveMinimapNodeLabel(node),
      });
    } else if (node.kind === 'box') {
      const dims = computeBoxDimensions(node, doc);
      const pos = worldToMinimap({ x: node.geometry.x, y: node.geometry.y }, transform);
      nodes.push({
        id,
        kind: 'box',
        x: pos.x,
        y: pos.y,
        width: Math.max(5.5, dims.width * transform.scale),
        height: Math.max(3.6, dims.height * transform.scale),
        color: node.style.branchColor,
        isMedia: isNonTextContent(node.content),
        selected: isSelected,
        hovered: isHovered,
        depth,
        label: resolveMinimapNodeLabel(node),
      });
    } else {
      const pos = worldToMinimap({ x: node.geometry.x, y: node.geometry.y }, transform);
      const pill =
        doc.settings.viewMode === 'speed' ? computeSpeedPillMetrics(doc, node) : null;
      nodes.push({
        id,
        kind: node.kind,
        x: pos.x,
        y: pos.y,
        width: pill ? Math.max(5, pill.pillW * transform.scale) : 3.2,
        height: pill ? Math.max(3, pill.pillH * transform.scale) : 3.2,
        color: node.style.branchColor,
        isMedia: isNonTextContent(node.content),
        selected: isSelected,
        hovered: isHovered,
        depth,
        label: resolveMinimapNodeLabel(node),
      });
    }
  }

  return { edges, nodes };
}

/**
 * Собирает полную векторную сцену миникарты (силуэт всех не свёрнутых вручную ветвей + рамку камеры).
 * Оптическое схлопывание Semantic LOD намеренно игнорируется, чтобы миникарта всегда показывала
 * полную географию карты и контекст вокруг текущей зоны внимания.
 */
export function buildMinimapScene(
  doc: MapDocument,
  options: {
    canvasWidth: number;
    canvasHeight: number;
    paneWidth: number;
    paneHeight: number;
    selectedNodeIds?: readonly string[];
    hoveredNodeId?: string | null;
    branchSteepness?: number;
  },
): MinimapScene {
  const mapBounds = computeMapBoundingBox(doc, 32);
  const vpWorld = computeViewportWorldRect(doc.viewport, options.paneWidth, options.paneHeight);
  const transform = computeMinimapTransform(
    mapBounds,
    vpWorld,
    options.canvasWidth,
    options.canvasHeight,
    10,
  );
  const { edges, nodes } = buildMinimapStaticGeometry(doc, transform, options);
  const viewportBox = computeMinimapViewportBox(
    vpWorld,
    transform,
    options.canvasWidth,
    options.canvasHeight,
  );

  return {
    transform,
    edges,
    nodes,
    viewportBox,
  };
}

/**
 * Находит ближайший подписанный узел под курсором на миникарте для мягкой мини-подсказки.
 */
export function findHoveredMinimapNode(
  scene: MinimapScene,
  localX: number,
  localY: number,
  maxRadiusPx = 12,
): MinimapNodeItem | null {
  let best: MinimapNodeItem | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const item of scene.nodes) {
    if (!item.label) continue;
    const dx = Math.max(0, Math.abs(localX - item.x) - item.width / 2);
    const dy = Math.max(0, Math.abs(localY - item.y) - item.height / 2);
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadiusPx) continue;
    // При равенстве дистанции отдаём приоритет более верхнему уровню (стволы/блоки)
    const score = dist + item.depth * 1.1;
    if (score < bestScore) {
      bestScore = score;
      best = item;
    }
  }

  return best;
}
