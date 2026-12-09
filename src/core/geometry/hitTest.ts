import { getVisibleNodeIds } from '../model/document';
import type { MapDocument, MindNode, Point } from '../model/types';
import { computeBranchCurve, evalCubic } from './bezier';
import { computeBoxDimensions, computeCentralDimensions, estimateTextWidth } from './textLayout';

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
    return distancePointToRect(
      pt.x,
      pt.y,
      node.geometry.x,
      node.geometry.y,
      dims.width,
      dims.height,
    );
  }

  let best = Number.POSITIVE_INFINITY;

  if (node.kind === 'box') {
    const dims = computeBoxDimensions(node);
    best = Math.min(
      best,
      distancePointToRect(pt.x, pt.y, node.geometry.x, node.geometry.y, dims.width, dims.height),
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
      const curve = computeBranchCurve(
        node,
        parent,
        doc.settings.organicness,
        doc.settings.branchSteepness,
      );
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
 * Находит ближайший видимый незаблокированный узел карты в радиусе захвата `captureRadius`,
 * исключая узлы из `excludedIds` (например, перетаскиваемую ветку и её собственное поддерево).
 */
export function findCanvasDropTargetNodeId(
  doc: MapDocument,
  dropPoint: Point,
  options?: {
    excludedIds?: ReadonlySet<string>;
    captureRadius?: number;
  },
): string | null {
  const visibleIds = getVisibleNodeIds(doc);
  if (visibleIds.length === 0) return null;
  const visibleSet = new Set(visibleIds);
  const excluded = options?.excludedIds;
  const captureRadius = options?.captureRadius ?? DEFAULT_NODE_DROP_CAPTURE_RADIUS;

  let winnerId: string | null = null;
  let winnerDist = captureRadius;

  for (const id of visibleIds) {
    if (excluded?.has(id)) continue;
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
