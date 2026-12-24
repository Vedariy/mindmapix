import { isNonTextContent } from '../model/content';
import {
  getTreeVisibleNodeIds,
  getVisibleNodeIds,
  isFreeRootNode,
  isInFreeSubtree,
} from '../model/document';
import type { MapDocument, MindNode, Point } from '../model/types';
import { computeVisibleRelationshipCurve } from './annotations';
import { type CubicBezier, evalCubic } from './bezier';
import { getNodeContentTextStyle, measureNonTextContentUnit } from './fallbackVisuals';
import {
  computeBoxDimensions,
  computeCentralDimensions,
  computeDisplayBranchCurve,
  computeSpeedPillMetrics,
  estimateTextWidth,
  isLeftHemisphere,
} from './textLayout';

export interface WorldRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function normalizeWorldRect(a: Point, b: Point): WorldRect {
  return {
    minX: Math.min(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxX: Math.max(a.x, b.x),
    maxY: Math.max(a.y, b.y),
  };
}

export function rectsIntersect(a: WorldRect, b: WorldRect): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

export function pointInWorldRect(pt: Point, rect: WorldRect): boolean {
  return pt.x >= rect.minX && pt.x <= rect.maxX && pt.y >= rect.minY && pt.y <= rect.maxY;
}

/**
 * Точное пересечение отрезка [p0, p1] с ось-ориентированным прямоугольником `rect` (Liang-Barsky).
 */
export function segmentIntersectsRect(p0: Point, p1: Point, rect: WorldRect): boolean {
  if (pointInWorldRect(p0, rect) || pointInWorldRect(p1, rect)) {
    return true;
  }
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  let t0 = 0;
  let t1 = 1;

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-9) {
      return q >= 0;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  return (
    clip(-dx, p0.x - rect.minX) &&
    clip(dx, rect.maxX - p0.x) &&
    clip(-dy, p0.y - rect.minY) &&
    clip(dy, rect.maxY - p0.y)
  );
}

function curveIntersectsRect(
  curve: CubicBezier,
  rect: WorldRect,
  tStart: number,
  tEnd: number,
  segments = 10,
): boolean {
  let prev = evalCubic(curve, tStart);
  if (pointInWorldRect(prev, rect)) return true;
  for (let i = 1; i <= segments; i++) {
    const t = tStart + ((tEnd - tStart) * i) / segments;
    const cur = evalCubic(curve, t);
    if (segmentIntersectsRect(prev, cur, rect)) {
      return true;
    }
    prev = cur;
  }
  return false;
}

export const DEFAULT_NODE_DROP_CAPTURE_RADIUS = 44;

function distancePointToRect(
  px: number,
  py: number,
  cx: number,
  cy: number,
  w: number,
  h: number,
): number {
  const dx = Math.max(0, Math.abs(px - cx) - w / 2);
  const dy = Math.max(0, Math.abs(py - cy) - h / 2);
  return Math.hypot(dx, dy);
}

export function distancePointToRotatedRect(
  px: number,
  py: number,
  cx: number,
  cy: number,
  w: number,
  h: number,
  rotationDeg = 0,
): number {
  if (Math.abs(rotationDeg) < 0.05) {
    return distancePointToRect(px, py, cx, cy, w, h);
  }
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const vx = px - cx;
  const vy = py - cy;
  const lx = vx * cos + vy * sin;
  const ly = -vx * sin + vy * cos;
  const dx = Math.max(0, Math.abs(lx) - w / 2);
  const dy = Math.max(0, Math.abs(ly) - h / 2);
  return Math.hypot(dx, dy);
}

/**
 * Геометрическое расстояние от точки холста до тела узла или кривой его ветки.
 */
export function distancePointToCanvasNode(
  doc: MapDocument,
  node: MindNode,
  pt: Point,
  visibleSet: ReadonlySet<string>,
): number {
  if (node.kind === 'central') {
    const dims = computeCentralDimensions(node);
    return distancePointToRotatedRect(
      pt.x,
      pt.y,
      node.geometry.x,
      node.geometry.y,
      dims.width,
      dims.height,
      node.geometry.rotation ?? 0,
    );
  }

  let best = Number.POSITIVE_INFINITY;

  if (node.kind === 'box') {
    const dims = computeBoxDimensions(node, doc);
    best = Math.min(
      best,
      distancePointToRotatedRect(
        pt.x,
        pt.y,
        node.geometry.x,
        node.geometry.y,
        dims.width,
        dims.height,
        node.geometry.rotation ?? 0,
      ),
    );
  } else if (doc.settings.viewMode === 'speed') {
    const pill = computeSpeedPillMetrics(doc, node);
    best = Math.min(
      best,
      distancePointToRect(pt.x, pt.y, pill.centerX, node.geometry.y, pill.pillW, pill.pillH),
    );
  } else {
    const approxTextW = Math.min(
      210,
      Math.max(
        54,
        estimateTextWidth(
          node.text || ' ',
          node.style.fontSize,
          node.style.fontFamily,
          node.style.bold,
        ),
      ),
    );
    const dir =
      node.parentId &&
      doc.nodes[node.parentId] &&
      node.geometry.x < doc.nodes[node.parentId]!.geometry.x
        ? 1
        : -1;
    const labelCenterX = node.geometry.x + dir * (approxTextW * 0.42);
    const labelCenterY = node.geometry.y - node.style.fontSize * 0.55;
    best = Math.min(
      best,
      distancePointToRect(
        pt.x,
        pt.y,
        labelCenterX,
        labelCenterY,
        approxTextW,
        Math.max(24, node.style.fontSize * 1.45),
      ),
    );
  }

  if (node.parentId && visibleSet.has(node.parentId)) {
    const parent = doc.nodes[node.parentId];
    if (parent) {
      const curve = computeDisplayBranchCurve(doc, node, parent);
      // Сэмплируем вдоль кривой ветки (от t=0.18, чтобы не конкурировать с центром родителя)
      const samples = [0.18, 0.32, 0.46, 0.6, 0.74, 0.88, 1.0];
      for (const t of samples) {
        const p = evalCubic(curve, t);
        const d = Math.hypot(pt.x - p.x, pt.y - p.y);
        if (d < best) best = d;
      }
    }
  } else {
    best = Math.min(best, Math.hypot(pt.x - node.geometry.x, pt.y - node.geometry.y));
  }

  return best;
}

/**
 * Выбирает единый ближайший видимый узел ДЕРЕВА карты для точки или кластера точек
 * (свободные узлы никогда не привязываются проекционно сами к себе или к другим свободным узлам).
 */
export function findNearestTreeNodeId(
  doc: MapDocument,
  points: Point[],
  visibleTreeIdsInput?: string[],
): string {
  const visibleTreeIds = visibleTreeIdsInput ?? getTreeVisibleNodeIds(doc);
  const fallbackRoot = doc.rootIds[0] ?? Object.keys(doc.nodes)[0] ?? '';
  if (visibleTreeIds.length === 0 || points.length === 0) {
    return fallbackRoot;
  }

  const visibleSet = new Set(visibleTreeIds);
  const centroid: Point = {
    x: points.reduce((s, p) => s + p.x, 0) / points.length,
    y: points.reduce((s, p) => s + p.y, 0) / points.length,
  };

  let bestId = visibleTreeIds[0]!;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const id of visibleTreeIds) {
    const node = doc.nodes[id];
    if (!node) continue;
    const distCentroid = distancePointToCanvasNode(doc, node, centroid, visibleSet);
    let minMemberDist = distCentroid;
    if (points.length > 1) {
      for (const p of points) {
        const d = distancePointToCanvasNode(doc, node, p, visibleSet);
        if (d < minMemberDist) minMemberDist = d;
      }
    }
    const score = distCentroid * 0.65 + minMemberDist * 0.35;
    if (score < bestScore) {
      bestScore = score;
      bestId = id;
    }
  }

  return bestId;
}

/**
 * Находит ближайший видимый незаблокированный узел карты в радиусе захвата `captureRadius`,
 * исключая узлы из `excludedIds` (например, перетаскиваемую ветку и её собственное поддерево).
 */
export function findCanvasDropTargetNodeId(
  doc: MapDocument,
  dropPoint: Point,
  options?: {
    excludedIds?: ReadonlySet<string>;
    captureRadius?: number;
    onlyTreeNodes?: boolean;
    onlyFreeRootNodes?: boolean;
  },
): string | null {
  const visibleIds = getVisibleNodeIds(doc);
  if (visibleIds.length === 0) return null;
  const visibleSet = new Set(visibleIds);
  const excluded = options?.excludedIds;
  const captureRadius = options?.captureRadius ?? DEFAULT_NODE_DROP_CAPTURE_RADIUS;
  const onlyTree = Boolean(options?.onlyTreeNodes);
  const onlyFreeRoot = Boolean(options?.onlyFreeRootNodes);

  let winnerId: string | null = null;
  let winnerDist = captureRadius;

  for (const id of visibleIds) {
    if (excluded?.has(id)) continue;
    if (onlyTree && isInFreeSubtree(doc, id)) continue;
    if (onlyFreeRoot && !isFreeRootNode(doc, id)) continue;
    const node = doc.nodes[id];
    if (!node || node.locked) continue;
    const dist = distancePointToCanvasNode(doc, node, dropPoint, visibleSet);
    if (dist <= winnerDist) {
      if (
        dist < winnerDist ||
        (dist === 0 && (node.kind === 'central' || node.kind === 'box'))
      ) {
        winnerDist = dist;
        winnerId = id;
      }
    }
  }

  return winnerId;
}

function centeredBoxToRect(cx: number, cy: number, w: number, h: number): WorldRect {
  return {
    minX: cx - w / 2,
    minY: cy - h / 2,
    maxX: cx + w / 2,
    maxY: cy + h / 2,
  };
}

function rotatedBoxIntersectsRect(
  cx: number,
  cy: number,
  w: number,
  h: number,
  rotationDeg: number,
  rect: WorldRect,
): boolean {
  if (Math.abs(rotationDeg) < 0.05) {
    return rectsIntersect(centeredBoxToRect(cx, cy, w, h), rect);
  }
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rotW = w * Math.abs(cos) + h * Math.abs(sin);
  const rotH = w * Math.abs(sin) + h * Math.abs(cos);
  if (!rectsIntersect(centeredBoxToRect(cx, cy, rotW, rotH), rect)) {
    return false;
  }
  const hw = w / 2;
  const hh = h / 2;
  const corners: [Point, Point, Point, Point] = [
    { x: cx + (-hw * cos - -hh * sin), y: cy + (-hw * sin + -hh * cos) },
    { x: cx + (hw * cos - -hh * sin), y: cy + (hw * sin + -hh * cos) },
    { x: cx + (hw * cos - hh * sin), y: cy + (hw * sin + hh * cos) },
    { x: cx + (-hw * cos - hh * sin), y: cy + (-hw * sin + hh * cos) },
  ];
  for (let i = 0; i < 4; i++) {
    if (segmentIntersectsRect(corners[i]!, corners[(i + 1) % 4]!, rect)) {
      return true;
    }
  }
  const rectCenterX = (rect.minX + rect.maxX) * 0.5;
  const rectCenterY = (rect.minY + rect.maxY) * 0.5;
  return distancePointToRotatedRect(rectCenterX, rectCenterY, cx, cy, w, h, rotationDeg) === 0;
}

function doesNodeIntersectMarquee(
  doc: MapDocument,
  node: MindNode,
  rect: WorldRect,
  visibleSet: ReadonlySet<string>,
): boolean {
  if (node.kind === 'central') {
    const dims = computeCentralDimensions(node);
    if (
      rotatedBoxIntersectsRect(
        node.geometry.x,
        node.geometry.y,
        dims.width,
        dims.height,
        node.geometry.rotation ?? 0,
        rect,
      )
    ) {
      return true;
    }
  } else if (node.kind === 'box') {
    const dims = computeBoxDimensions(node, doc);
    if (
      rotatedBoxIntersectsRect(
        node.geometry.x,
        node.geometry.y,
        dims.width,
        dims.height,
        node.geometry.rotation ?? 0,
        rect,
      )
    ) {
      return true;
    }
    if (node.parentId && visibleSet.has(node.parentId)) {
      const parent = doc.nodes[node.parentId];
      if (parent) {
        const curve = computeDisplayBranchCurve(doc, node, parent);
        const tStart = parent.kind === 'central' ? 0.28 : 0.18;
        if (curveIntersectsRect(curve, rect, tStart, 1, 8)) {
          return true;
        }
      }
    }
  } else if (doc.settings.viewMode === 'speed') {
    const pill = computeSpeedPillMetrics(doc, node);
    const pillRect: WorldRect = {
      minX: pill.pillX,
      minY: pill.pillY,
      maxX: pill.pillX + pill.pillW,
      maxY: pill.pillY + pill.pillH,
    };
    if (rectsIntersect(pillRect, rect)) {
      return true;
    }
    if (node.parentId && visibleSet.has(node.parentId)) {
      const parent = doc.nodes[node.parentId];
      if (parent) {
        const curve = computeDisplayBranchCurve(doc, node, parent);
        const tStart = parent.kind === 'central' ? 0.28 : 0.18;
        if (curveIntersectsRect(curve, rect, tStart, 1, 8)) {
          return true;
        }
      }
    }
  } else {
    // Organic-ветка: проверяем кончик, текстовую подпись / медиа-капсулу и видимую дугу ветки
    if (pointInWorldRect({ x: node.geometry.x, y: node.geometry.y }, rect)) {
      return true;
    }
    const parent =
      node.parentId && visibleSet.has(node.parentId) ? doc.nodes[node.parentId] : undefined;
    const curve = parent ? computeDisplayBranchCurve(doc, node, parent) : null;

    if (isNonTextContent(node.content) && curve) {
      const unitDims = measureNonTextContentUnit({
        doc,
        content: node.content!,
        explicitFallback: node.fallbackRepresentation,
        surface: 'node-organic',
        textStyle: getNodeContentTextStyle(node),
      });
      const leftSide = isLeftHemisphere(curve);
      const cx = leftSide
        ? node.geometry.x + unitDims.width / 2 + 6
        : node.geometry.x - unitDims.width / 2 - 6;
      const cy = node.geometry.y - unitDims.height / 2 - 7;
      if (rectsIntersect(centeredBoxToRect(cx, cy, unitDims.width, unitDims.height), rect)) {
        return true;
      }
    } else {
      const approxTextW = Math.min(
        220,
        Math.max(
          50,
          estimateTextWidth(
            node.text || ' ',
            node.style.fontSize,
            node.style.fontFamily,
            node.style.bold,
          ),
        ),
      );
      const dir = parent && node.geometry.x < parent.geometry.x ? 1 : -1;
      const labelCenterX = node.geometry.x + dir * (approxTextW * 0.42);
      const labelCenterY = node.geometry.y - node.style.fontSize * 0.55;
      const labelH = Math.max(22, node.style.fontSize * 1.4);
      if (
        rectsIntersect(centeredBoxToRect(labelCenterX, labelCenterY, approxTextW, labelH), rect)
      ) {
        return true;
      }
    }

    if (parent && curve) {
      const tStart = parent.kind === 'central' ? 0.28 : 0.18;
      if (curveIntersectsRect(curve, rect, tStart, 1, 10)) {
        return true;
      }
    }
  }

  for (const img of node.attachments.branchImages) {
    const rad = ((img.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const rotW = img.width * cos + img.height * sin;
    const rotH = img.width * sin + img.height * cos;
    if (
      rectsIntersect(
        centeredBoxToRect(
          node.geometry.x + img.offsetX,
          node.geometry.y + img.offsetY,
          rotW,
          rotH,
        ),
        rect,
      )
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Находит все видимые узлы/ветви и соединительные линии карты, попавшие в прямоугольник выделения `rect`.
 */
export function findCanvasObjectsInRect(
  doc: MapDocument,
  rect: WorldRect,
  allowedVisibleIds?: readonly string[],
): { nodeIds: string[]; relIds: string[] } {
  const visibleIds = allowedVisibleIds ? Array.from(allowedVisibleIds) : getVisibleNodeIds(doc);
  const visibleSet = new Set(visibleIds);
  const nodeIds: string[] = [];
  const relIds: string[] = [];

  for (const id of visibleIds) {
    const node = doc.nodes[id];
    if (!node) continue;
    if (doesNodeIntersectMarquee(doc, node, rect, visibleSet)) {
      nodeIds.push(id);
    }
  }

  for (const rel of doc.relationships ?? []) {
    if (!visibleSet.has(rel.sourceNodeId) || !visibleSet.has(rel.targetNodeId)) continue;
    const src = doc.nodes[rel.sourceNodeId];
    const tgt = doc.nodes[rel.targetNodeId];
    if (!src || !tgt) continue;
    const { curve, midPoint } = computeVisibleRelationshipCurve(doc, src, tgt, rel.curvatureOffset ?? -60);
    if (curveIntersectsRect(curve, rect, 0.08, 0.92, 12)) {
      relIds.push(rel.id);
      continue;
    }
    if (rel.label?.trim()) {
      const labelW = Math.min(240, Math.max(48, estimateTextWidth(rel.label, 13) + 20));
      if (rectsIntersect(centeredBoxToRect(midPoint.x, midPoint.y, labelW, 24), rect)) {
        relIds.push(rel.id);
      }
    }
  }

  return { nodeIds, relIds };
}
