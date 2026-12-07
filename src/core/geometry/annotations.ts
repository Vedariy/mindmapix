import { getVisibleNodeIds } from '../model/document';
import type { MapDocument, MindNode, Point } from '../model/types';
import { type CubicBezier, computeBranchCurve, evalCubic } from './bezier';
import { computeBoxDimensions, estimateTextWidth } from './textLayout';

export function computeSubtreeCloudPath(
  doc: MapDocument,
  targetNodeId: string,
): { pathD: string; minX: number; minY: number; maxX: number; maxY: number } | null {
  const rootNode = doc.nodes[targetNodeId];
  if (!rootNode) return null;

  const visibleSet = new Set(getVisibleNodeIds(doc));
  if (!visibleSet.has(targetNodeId)) return null;

  const subtreeIds: string[] = [];
  const collect = (id: string) => {
    if (!visibleSet.has(id)) return;
    const n = doc.nodes[id];
    if (!n) return;
    subtreeIds.push(id);
    if (n.collapsed) return;
    for (const cid of n.childrenIds) {
      collect(cid);
    }
  };
  collect(targetNodeId);

  if (subtreeIds.length === 0) return null;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const include = (x1: number, y1: number, x2: number, y2: number) => {
    minX = Math.min(minX, x1);
    minY = Math.min(minY, y1);
    maxX = Math.max(maxX, x2);
    maxY = Math.max(maxY, y2);
  };

  for (const id of subtreeIds) {
    const n = doc.nodes[id];
    if (!n) continue;

    if (n.kind === 'central') {
      const w = n.geometry.width ?? 220;
      const h = n.geometry.height ?? 124;
      include(n.geometry.x - w / 2, n.geometry.y - h / 2, n.geometry.x + w / 2, n.geometry.y + h / 2);
    } else if (n.kind === 'box') {
      const dims = computeBoxDimensions(n);
      include(
        n.geometry.x - dims.width / 2,
        n.geometry.y - dims.height / 2,
        n.geometry.x + dims.width / 2,
        n.geometry.y + dims.height / 2,
      );
    } else {
      const textW = estimateTextWidth(
        n.text,
        n.style.fontSize,
        n.style.fontFamily,
        n.style.bold,
        n.style.italic,
      );
      if (n.parentId && doc.nodes[n.parentId]) {
        const curve = computeBranchCurve(n, doc.nodes[n.parentId]!, doc.settings.organicness);
        const mid = evalCubic(curve, 0.5);
        include(
          Math.min(mid.x, n.geometry.x) - 12,
          Math.min(mid.y, n.geometry.y) - n.style.fontSize - 10,
          Math.max(mid.x, n.geometry.x) + 12,
          Math.max(mid.y, n.geometry.y) + 10,
        );
      } else {
        include(
          n.geometry.x - textW / 2 - 12,
          n.geometry.y - 22,
          n.geometry.x + textW / 2 + 12,
          n.geometry.y + 14,
        );
      }
    }

    for (const img of n.attachments.branchImages) {
      const rad = ((img.rotation ?? 0) * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad));
      const sin = Math.abs(Math.sin(rad));
      const halfW = (img.width * cos + img.height * sin) / 2;
      const halfH = (img.width * sin + img.height * cos) / 2;
      const cx = n.geometry.x + img.offsetX;
      const cy = n.geometry.y + img.offsetY;
      include(cx - halfW, cy - halfH, cx + halfW, cy + halfH);
    }
  }

  const padX = 26;
  const padY = 22;
  minX -= padX;
  minY -= padY;
  maxX += padX;
  maxY += padY;

  // Строим замкнутый волнистый «облачный» контур по периметру скруглённого прямоугольника
  const perimeterPoints = sampleRoundedRectPerimeter(minX, minY, maxX - minX, maxY - minY, 24, 34);
  if (perimeterPoints.length < 4) return null;

  const f = (v: number) => v.toFixed(1);
  const parts: string[] = [`M ${f(perimeterPoints[0]!.x)} ${f(perimeterPoints[0]!.y)}`];

  for (let i = 0; i < perimeterPoints.length; i++) {
    const curr = perimeterPoints[i]!;
    const next = perimeterPoints[(i + 1) % perimeterPoints.length]!;
    const dx = next.x - curr.x;
    const dy = next.y - curr.y;
    const segLen = Math.hypot(dx, dy);
    // Внешняя нормаль (по часовой стрелке обход в экранных координатах -> наружу (dy, -dx))
    const nx = segLen > 1e-4 ? dy / segLen : 0;
    const ny = segLen > 1e-4 ? -dx / segLen : -1;
    const puff = Math.min(15, segLen * 0.42);
    const ctrlX = (curr.x + next.x) * 0.5 + nx * puff;
    const ctrlY = (curr.y + next.y) * 0.5 + ny * puff;
    parts.push(`Q ${f(ctrlX)} ${f(ctrlY)} ${f(next.x)} ${f(next.y)}`);
  }
  parts.push('Z');

  return { pathD: parts.join(' '), minX, minY, maxX, maxY };
}

function sampleRoundedRectPerimeter(
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  targetStep: number,
): Point[] {
  const r = Math.min(radius, w / 2, h / 2);
  const raw: Point[] = [];

  const pushLine = (x1: number, y1: number, x2: number, y2: number) => {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(1, Math.round(dist / targetStep));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      raw.push({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t });
    }
  };

  const pushCorner = (cx: number, cy: number, startAngle: number, endAngle: number) => {
    const arcLen = Math.abs(endAngle - startAngle) * r;
    const steps = Math.max(2, Math.round(arcLen / (targetStep * 0.85)));
    for (let i = 0; i < steps; i++) {
      const a = startAngle + ((endAngle - startAngle) * i) / steps;
      raw.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
  };

  // По часовой стрелке: верх -> правый верх -> право -> правый низ -> низ -> левый низ -> лево -> левый верх
  pushLine(x + r, y, x + w - r, y);
  pushCorner(x + w - r, y + r, -Math.PI / 2, 0);
  pushLine(x + w, y + r, x + w, y + h - r);
  pushCorner(x + w - r, y + h - r, 0, Math.PI / 2);
  pushLine(x + w - r, y + h, x + r, y + h);
  pushCorner(x + r, y + h - r, Math.PI / 2, Math.PI);
  pushLine(x, y + h - r, x, y + r);
  pushCorner(x + r, y + r, Math.PI, (3 * Math.PI) / 2);

  return raw;
}

export function computeRelationshipCurve(
  source: MindNode,
  target: Point | MindNode,
  curvatureOffset = -55,
): { curve: CubicBezier; midPoint: Point } {
  const p0: Point = { x: source.geometry.x, y: source.geometry.y };
  const p3: Point =
    'geometry' in target
      ? { x: target.geometry.x, y: target.geometry.y }
      : { x: target.x, y: target.y };

  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const dist = Math.hypot(dx, dy);
  const nx = dist > 1e-4 ? -dy / dist : 0;
  const ny = dist > 1e-4 ? dx / dist : -1;
  const maxBend = Math.max(380, dist * 1.4);
  const bend =
    curvatureOffset === 0
      ? 0
      : Math.sign(curvatureOffset) * Math.min(Math.abs(curvatureOffset), maxBend);

  const c1: Point = {
    x: p0.x + dx * 0.28 + nx * bend,
    y: p0.y + dy * 0.28 + ny * bend,
  };
  const c2: Point = {
    x: p0.x + dx * 0.72 + nx * bend,
    y: p0.y + dy * 0.72 + ny * bend,
  };

  const curve: CubicBezier = { p0, c1, c2, p3 };
  const midPoint = evalCubic(curve, 0.5);
  return { curve, midPoint };
}

/**
 * Переводит мировые координаты перетаскиваемой центральной ручки дуги в параметр curvatureOffset.
 * На кубической кривой с симметричным изгибом B(0.5) смещена от середины хорды на 0.75 * bend.
 */
export function projectPointToRelationshipCurvature(
  source: MindNode,
  target: MindNode,
  handleWorldPos: Point,
): number {
  const p0x = source.geometry.x;
  const p0y = source.geometry.y;
  const p3x = target.geometry.x;
  const p3y = target.geometry.y;
  const dx = p3x - p0x;
  const dy = p3y - p0y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-3) return 0;

  const nx = -dy / dist;
  const ny = dx / dist;
  const chordMidX = (p0x + p3x) * 0.5;
  const chordMidY = (p0y + p3y) * 0.5;

  const perpAtMid = (handleWorldPos.x - chordMidX) * nx + (handleWorldPos.y - chordMidY) * ny;
  // B(0.5) отклоняется от середины хорды на 0.75 * bend => bend = perpAtMid / 0.75
  const rawBend = perpAtMid / 0.75;
  return Math.round(rawBend * 10) / 10;
}
