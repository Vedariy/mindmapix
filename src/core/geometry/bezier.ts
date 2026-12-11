import { isFramelessPresentationNode } from '../model/document';
import type { ControlPointRel, MapDocument, MindNode, Point } from '../model/types';
import { getBoxAnchorInsetX } from './boxShapes';

export interface CubicBezier {
  p0: Point;
  c1: Point;
  c2: Point;
  p3: Point;
}

export function evalCubic(curve: CubicBezier, t: number): Point {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;

  return {
    x:
      uuu * curve.p0.x +
      3 * uu * t * curve.c1.x +
      3 * u * tt * curve.c2.x +
      ttt * curve.p3.x,
    y:
      uuu * curve.p0.y +
      3 * uu * t * curve.c1.y +
      3 * u * tt * curve.c2.y +
      ttt * curve.p3.y,
  };
}

export function evalCubicTangent(curve: CubicBezier, t: number): Point {
  const u = 1 - t;
  const dx =
    3 * u * u * (curve.c1.x - curve.p0.x) +
    6 * u * t * (curve.c2.x - curve.c1.x) +
    3 * t * t * (curve.p3.x - curve.c2.x);
  const dy =
    3 * u * u * (curve.c1.y - curve.p0.y) +
    6 * u * t * (curve.c2.y - curve.c1.y) +
    3 * t * t * (curve.p3.y - curve.c2.y);

  const len = Math.hypot(dx, dy);
  if (len < 1e-6) {
    const chordX = curve.p3.x - curve.p0.x;
    const chordY = curve.p3.y - curve.p0.y;
    const chordLen = Math.hypot(chordX, chordY);
    if (chordLen < 1e-6) {
      return { x: 1, y: 0 };
    }
    return { x: chordX / chordLen, y: chordY / chordLen };
  }
  return { x: dx / len, y: dy / len };
}

export function evalCubicNormal(curve: CubicBezier, t: number): Point {
  const tan = evalCubicTangent(curve, t);
  return { x: -tan.y, y: tan.x };
}

export function estimateCurveLength(curve: CubicBezier, steps = 24): number {
  let length = 0;
  let prev = curve.p0;
  for (let i = 1; i <= steps; i++) {
    const pt = evalCubic(curve, i / steps);
    length += Math.hypot(pt.x - prev.x, pt.y - prev.y);
    prev = pt;
  }
  return length;
}

export function relControlPointToAbs(p0: Point, p3: Point, rel: ControlPointRel): Point {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) {
    return { x: p0.x, y: p0.y + rel.offset };
  }
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  return {
    x: p0.x + rel.t * dx + rel.offset * nx,
    y: p0.y + rel.t * dy + rel.offset * ny,
  };
}

export function absControlPointToRel(p0: Point, p3: Point, abs: Point): ControlPointRel {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return { t: 0.5, offset: 0 };
  }
  const len = Math.sqrt(lenSq);
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const vx = abs.x - p0.x;
  const vy = abs.y - p0.y;

  const along = vx * ux + vy * uy;
  const perp = vx * nx + vy * ny;

  return {
    t: Math.max(-2.5, Math.min(3.5, along / len)),
    offset: perp,
  };
}

export function mirrorNodeOwnAttachmentsAndCurve(node: MindNode): void {
  if (node.geometry.controlPoints) {
    const [cp1, cp2] = node.geometry.controlPoints;
    node.geometry.controlPoints = [
      { t: cp1.t, offset: cp1.offset === 0 ? 0 : -cp1.offset },
      { t: cp2.t, offset: cp2.offset === 0 ? 0 : -cp2.offset },
    ];
  }
  if (node.geometry.rotation) {
    node.geometry.rotation = -node.geometry.rotation;
  }
  for (const img of node.attachments.branchImages) {
    if (img.offsetX !== 0) {
      img.offsetX = -img.offsetX;
    }
    if (img.rotation) {
      img.rotation = -img.rotation;
    }
  }
}

function resolveRotatedBoxSideAnchor(node: MindNode, sign: 1 | -1): Point {
  const frameless = isFramelessPresentationNode(node);
  const w = node.geometry.width ?? (frameless ? 68 : 164);
  const h = node.geometry.height ?? (frameless ? 68 : 48);

  let halfW: number;
  let halfH: number;
  let localCenterY = 0;

  if (node.presentation === 'glyph') {
    const hasLabel = Boolean((node.fallbackRepresentation?.text ?? node.text)?.trim());
    const scaleY = node.geometry.userSized ? Math.max(0.75, h / (hasLabel ? 74 : 56)) : 1;
    const badgeSize = (hasLabel ? 46 : 52) * scaleY;
    halfW = Math.max(16, Math.min(w / 2, badgeSize / 2 + 2));
    halfH = Math.max(16, badgeSize / 2 + 2);
    localCenterY = hasLabel ? -h / 2 + badgeSize / 2 + 2 : 0;
  } else if (node.presentation === 'frameless-media') {
    const hasCaption = Boolean((node.fallbackRepresentation?.text ?? node.text)?.trim());
    const mediaH = hasCaption ? Math.max(32, h - 20) : h;
    halfW = Math.max(18, w / 2);
    halfH = Math.max(16, mediaH / 2);
    localCenterY = hasCaption ? -h / 2 + mediaH / 2 : 0;
  } else {
    const insetX = getBoxAnchorInsetX(node.style.boxShape, w, h);
    halfW = Math.max(20, w / 2 - insetX);
    halfH = Math.max(16, h / 2);
  }

  const rotDeg = node.geometry.rotation ?? 0;
  if (Math.abs(rotDeg) < 0.05) {
    return {
      x: node.geometry.x + sign * halfW,
      y: node.geometry.y + localCenterY,
    };
  }

  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const candidates: Array<{ lx: number; ly: number; nx: number }> = [
    { lx: -halfW, ly: localCenterY, nx: -cos },
    { lx: halfW, ly: localCenterY, nx: cos },
    { lx: 0, ly: localCenterY - halfH, nx: sin },
    { lx: 0, ly: localCenterY + halfH, nx: -sin },
  ];

  let best = candidates[sign === 1 ? 1 : 0]!;
  let bestScore = best.nx * sign;
  for (const cand of candidates) {
    const score = cand.nx * sign;
    if (score > bestScore + 1e-6) {
      bestScore = score;
      best = cand;
    }
  }

  return {
    x: node.geometry.x + best.lx * cos - best.ly * sin,
    y: node.geometry.y + best.lx * sin + best.ly * cos,
  };
}

export function getSourceAnchorPoint(parent: MindNode, targetPos: Point): Point {
  if (parent.kind === 'central') {
    return { x: parent.geometry.x, y: parent.geometry.y };
  }
  if (parent.kind === 'box') {
    const sign: 1 | -1 = targetPos.x >= parent.geometry.x ? 1 : -1;
    return resolveRotatedBoxSideAnchor(parent, sign);
  }
  return { x: parent.geometry.x, y: parent.geometry.y };
}

export function getTargetAnchorPoint(node: MindNode, sourcePos: Point): Point {
  if (node.kind === 'box') {
    // Подводящая ветка входит в ближнюю к родителю боковую грань блока
    const sign: 1 | -1 = sourcePos.x <= node.geometry.x ? -1 : 1;
    return resolveRotatedBoxSideAnchor(node, sign);
  }
  return { x: node.geometry.x, y: node.geometry.y };
}

export function getOutwardGizmoAnchor(
  node: MindNode,
  parent: MindNode | undefined,
  direction?: 1 | -1,
): Point {
  if (node.kind === 'central') {
    const halfW = (node.geometry.width ?? 220) / 2;
    return { x: node.geometry.x + halfW, y: node.geometry.y };
  }
  if (node.kind === 'box') {
    const sign: 1 | -1 = direction ?? (!parent || node.geometry.x >= parent.geometry.x ? 1 : -1);
    return resolveRotatedBoxSideAnchor(node, sign);
  }
  return { x: node.geometry.x, y: node.geometry.y };
}

const TANGENT_EPS = 0.5;
const UTURN_MIN_OVERSHOOT_X = 28;
const UTURN_MIN_HORIZ_SLOPE = 0.42;

/**
 * Горизонтальное направление конечной касательной кривой Безье при входе в кончик P3 (t -> 1-).
 * Определяется вектором C2 -> P3, а при вырождении (C2.x ≈ P3.x) — старшими производными C1 -> P3 и P0 -> P3.
 * Крутые почти вертикальные дуги C2 (с небольшим обратным отклонением по X против общей хорды P0 -> P3)
 * не инвертируют направление ветки случайно; разворот на 180° срабатывает только при явном горизонтальном «крюке».
 */
export function getCurveExitDirection(curve: CubicBezier): 1 | -1 | 0 {
  const dx2 = curve.p3.x - curve.c2.x;
  const dy2 = curve.p3.y - curve.c2.y;
  const dx0 = curve.p3.x - curve.p0.x;

  if (Math.abs(dx2) > TANGENT_EPS) {
    if (Math.abs(dx0) > TANGENT_EPS && dx2 * dx0 < 0) {
      const isIntentionalHorizontalHook =
        Math.abs(dx2) >= UTURN_MIN_OVERSHOOT_X &&
        Math.abs(dx2) >= Math.abs(dy2) * UTURN_MIN_HORIZ_SLOPE;
      if (!isIntentionalHorizontalHook) {
        return dx0 > 0 ? 1 : -1;
      }
    }
    return dx2 > 0 ? 1 : -1;
  }
  const dx1 = curve.p3.x - curve.c1.x;
  if (Math.abs(dx1) > TANGENT_EPS) {
    if (Math.abs(dx0) > TANGENT_EPS && dx1 * dx0 < 0) {
      const dy1 = curve.p3.y - curve.c1.y;
      const isIntentionalHook =
        Math.abs(dx1) >= UTURN_MIN_OVERSHOOT_X &&
        Math.abs(dx1) >= Math.abs(dy1) * UTURN_MIN_HORIZ_SLOPE;
      if (!isIntentionalHook) {
        return dx0 > 0 ? 1 : -1;
      }
    }
    return dx1 > 0 ? 1 : -1;
  }
  if (Math.abs(dx0) > TANGENT_EPS) {
    return dx0 > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * Определяет направление развёртывания дочернего поддерева (+1 вправо, -1 влево)
 * по знаку X конечного участка кривой (C2 -> P3), входящей в данный узел.
 */
export function getNodeExitDirection(
  doc: Pick<MapDocument, 'nodes' | 'settings'>,
  nodeId: string,
): 1 | -1 {
  let cur = doc.nodes[nodeId];
  const visited = new Set<string>();

  while (cur && cur.parentId && !visited.has(cur.id)) {
    visited.add(cur.id);
    const parent = doc.nodes[cur.parentId];
    if (!parent) break;

    if (cur.kind === 'box' && !cur.geometry.controlPoints) {
      const dxCenter = cur.geometry.x - parent.geometry.x;
      if (Math.abs(dxCenter) > TANGENT_EPS) {
        return dxCenter > 0 ? 1 : -1;
      }
    } else {
      const curve = computeBranchCurve(
        cur,
        parent,
        doc.settings.organicness,
        doc.settings.branchSteepness,
      );
      const curveDir = getCurveExitDirection(curve);
      if (curveDir !== 0) {
        return curveDir;
      }
    }

    cur = parent;
  }

  return 1;
}

export const DEFAULT_BRANCH_STEEPNESS = 0.45;

export function resolveBranchSteepness(
  docSteepness?: number,
  fallbackSteepness = DEFAULT_BRANCH_STEEPNESS,
): number {
  const raw = typeof docSteepness === 'number' && Number.isFinite(docSteepness)
    ? docSteepness
    : fallbackSteepness;
  return Math.max(0, Math.min(1, raw));
}

export interface SpeedCapsuleTargetAnchor {
  width: number;
  exitDir: 1 | -1;
}

export function computeBranchCurve(
  node: MindNode,
  parent: MindNode,
  organicness = 0,
  branchSteepness?: number,
  speedCapsule?: SpeedCapsuleTargetAnchor,
): CubicBezier {
  const approxTarget = { x: node.geometry.x, y: node.geometry.y };
  const p0 = getSourceAnchorPoint(parent, approxTarget);
  let p3: Point;
  if (speedCapsule && node.kind === 'organic') {
    const outerX = node.geometry.x;
    const rawInnerX = outerX - speedCapsule.exitDir * speedCapsule.width;
    if (
      !node.geometry.controlPoints &&
      (outerX - p0.x) * speedCapsule.exitDir > 0 &&
      (rawInnerX - p0.x) * speedCapsule.exitDir < 12
    ) {
      p3 = {
        x: p0.x + speedCapsule.exitDir * Math.min(12, Math.abs(outerX - p0.x) * 0.5),
        y: node.geometry.y,
      };
    } else {
      p3 = { x: rawInnerX, y: node.geometry.y };
    }
  } else {
    p3 = getTargetAnchorPoint(node, p0);
  }

  if (node.geometry.controlPoints) {
    const [cp1, cp2] = node.geometry.controlPoints;
    return {
      p0,
      c1: relControlPointToAbs(p0, p3, cp1),
      c2: relControlPointToAbs(p0, p3, cp2),
      p3,
    };
  }

  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const orgShift = organicness * 8;
  const steep = resolveBranchSteepness(branchSteepness);

  if (parent.kind === 'central') {
    const c1x = 0.40 - 0.09 * steep;
    const c1y = 0.46 + 0.18 * steep;
    const c2x = 0.68 - 0.06 * steep;
    return {
      p0,
      c1: {
        x: p0.x + c1x * dx,
        y: p0.y + c1y * dy - orgShift,
      },
      c2: {
        x: p0.x + c2x * dx,
        y: p3.y + orgShift * 0.4,
      },
      p3,
    };
  }

  // Плавное S-колено под-ветки: steep = 0 (пологий выход) .. 0.45 (баланс) .. 1.0 (крутое классическое колено)
  const c1FactorX = 0.36 - 0.19 * steep;
  const c1FactorY = 0.58 + 0.29 * steep;
  const c2FactorX = 0.64 - 0.20 * steep;

  return {
    p0,
    c1: {
      x: p0.x + c1FactorX * dx,
      y: p0.y + c1FactorY * dy - orgShift * 0.5,
    },
    c2: {
      x: p0.x + c2FactorX * dx,
      y: p3.y,
    },
    p3,
  };
}

export function cubicToSvgPath(curve: CubicBezier): string {
  const f = (n: number) => n.toFixed(2);
  return `M ${f(curve.p0.x)} ${f(curve.p0.y)} C ${f(curve.c1.x)} ${f(curve.c1.y)}, ${f(curve.c2.x)} ${f(curve.c2.y)}, ${f(curve.p3.x)} ${f(curve.p3.y)}`;
}
