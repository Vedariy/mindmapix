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

function cubicDerivative(curve: CubicBezier, t: number): Point {
  const u = 1 - t;
  const dx =
    3 * u * u * (curve.c1.x - curve.p0.x) +
    6 * u * t * (curve.c2.x - curve.c1.x) +
    3 * t * t * (curve.p3.x - curve.c2.x);
  const dy =
    3 * u * u * (curve.c1.y - curve.p0.y) +
    6 * u * t * (curve.c2.y - curve.c1.y) +
    3 * t * t * (curve.p3.y - curve.c2.y);

  return { x: dx, y: dy };
}

/** Точный участок исходной кривой с сохранением касательных на обоих концах. */
export function sliceCubic(curve: CubicBezier, from: number, to: number): CubicBezier {
  const p0 = evalCubic(curve, from);
  const p3 = evalCubic(curve, to);
  const start = cubicDerivative(curve, from);
  const end = cubicDerivative(curve, to);
  const scale = (to - from) / 3;
  return {
    p0,
    c1: { x: p0.x + scale * start.x, y: p0.y + scale * start.y },
    c2: { x: p3.x - scale * end.x, y: p3.y - scale * end.y },
    p3,
  };
}

export function evalCubicTangent(curve: CubicBezier, t: number): Point {
  const { x: dx, y: dy } = cubicDerivative(curve, t);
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

export function normalizeAngleRad(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  let a = (rad + Math.PI) % (2 * Math.PI);
  if (a <= 0) a += 2 * Math.PI;
  return a - Math.PI;
}

/**
 * Округляет угол `growthAngle` для хранения в документе без перескока `+π (3.14159265)` в `3.1416 -> -π`.
 */
export function quantizeGrowthAngleRad(rad: number): number {
  const norm = normalizeAngleRad(rad);
  if (Math.abs(Math.abs(norm) - Math.PI) < 2e-4) {
    return 3.14159;
  }
  return Math.round(norm * 10000) / 10000;
}

export function hasExplicitGrowthAngle(rad?: number): rad is number {
  return typeof rad === 'number' && Number.isFinite(rad);
}

export function isNonHorizontalGrowthAngle(rad?: number): boolean {
  return hasExplicitGrowthAngle(rad) && Math.abs(Math.sin(rad)) > 0.02;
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
  if (hasExplicitGrowthAngle(node.geometry.growthAngle)) {
    node.geometry.growthAngle = normalizeAngleRad(Math.PI - node.geometry.growthAngle);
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

function resolveRotatedBoxAnchorByDir(node: MindNode, dirX: number, dirY: number): Point {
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
    if (Math.abs(dirY) > Math.abs(dirX)) {
      const signY: 1 | -1 = dirY >= 0 ? 1 : -1;
      return {
        x: node.geometry.x,
        y: node.geometry.y + localCenterY + signY * halfH,
      };
    }
    const signX: 1 | -1 = dirX >= 0 ? 1 : -1;
    return {
      x: node.geometry.x + signX * halfW,
      y: node.geometry.y + localCenterY,
    };
  }

  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const candidates: Array<{ lx: number; ly: number; nx: number; ny: number }> = [
    { lx: -halfW, ly: localCenterY, nx: -cos, ny: -sin },
    { lx: halfW, ly: localCenterY, nx: cos, ny: sin },
    { lx: 0, ly: localCenterY - halfH, nx: sin, ny: -cos },
    { lx: 0, ly: localCenterY + halfH, nx: -sin, ny: cos },
  ];

  let best = candidates[dirX >= 0 ? 1 : 0]!;
  let bestScore = best.nx * dirX + best.ny * dirY;
  for (const cand of candidates) {
    const score = cand.nx * dirX + cand.ny * dirY;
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
    if (hasExplicitGrowthAngle(parent.geometry.growthAngle)) {
      const a = parent.geometry.growthAngle;
      return resolveRotatedBoxAnchorByDir(parent, Math.cos(a), Math.sin(a));
    }
    const sign: 1 | -1 = targetPos.x >= parent.geometry.x ? 1 : -1;
    return resolveRotatedBoxAnchorByDir(parent, sign, 0);
  }
  return { x: parent.geometry.x, y: parent.geometry.y };
}

export function getTargetAnchorPoint(
  node: MindNode,
  sourcePos: Point,
  parentGrowthAngle?: number,
  ignoreNodeGrowthAngle = false,
): Point {
  if (node.kind === 'box') {
    if (
      !ignoreNodeGrowthAngle &&
      node.childrenIds.length > 0 &&
      hasExplicitGrowthAngle(node.geometry.growthAngle)
    ) {
      // Вход родительской ветки в блок с повёрнутой кроной располагается строго напротив выходной грани кроны
      const a = node.geometry.growthAngle;
      return resolveRotatedBoxAnchorByDir(node, -Math.cos(a), -Math.sin(a));
    }
    if (
      hasExplicitGrowthAngle(parentGrowthAngle) &&
      Math.abs(Math.sin(parentGrowthAngle)) > Math.abs(Math.cos(parentGrowthAngle))
    ) {
      const signY: 1 | -1 = sourcePos.y <= node.geometry.y ? -1 : 1;
      return resolveRotatedBoxAnchorByDir(node, 0, signY);
    }
    // Подводящая ветка входит в ближнюю к родителю боковую грань блока
    const sign: 1 | -1 = sourcePos.x <= node.geometry.x ? -1 : 1;
    return resolveRotatedBoxAnchorByDir(node, sign, 0);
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
    if (hasExplicitGrowthAngle(node.geometry.growthAngle)) {
      const a = node.geometry.growthAngle;
      return resolveRotatedBoxAnchorByDir(node, Math.cos(a), Math.sin(a));
    }
    const sign: 1 | -1 = direction ?? (!parent || node.geometry.x >= parent.geometry.x ? 1 : -1);
    return resolveRotatedBoxAnchorByDir(node, sign, 0);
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

    if (parent.kind !== 'central' && hasExplicitGrowthAngle(parent.geometry.growthAngle)) {
      const cosA = Math.cos(parent.geometry.growthAngle);
      if (Math.abs(cosA) >= 0.35) {
        return cosA > 0 ? 1 : -1;
      }
      // Для вертикально ориентированных родительских веток (±90°) наследуем естественное полушарие предка
      cur = parent;
      continue;
    }

    if (cur.kind === 'box' && !cur.geometry.controlPoints) {
      const dxCenter = cur.geometry.x - parent.geometry.x;
      if (Math.abs(dxCenter) > TANGENT_EPS) {
        return dxCenter > 0 ? 1 : -1;
      }
    } else {
      const curve = computeBaseBranchCurve(
        cur,
        parent,
        doc.settings.organicness,
        doc.settings.branchSteepness,
        undefined,
        true,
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

export function getNaturalNodeGrowthAngle(
  doc: Pick<MapDocument, 'nodes' | 'settings'>,
  nodeId: string,
): number {
  return getNodeExitDirection(doc, nodeId) === 1 ? 0 : Math.PI;
}

export function getEffectiveNodeGrowthAngle(
  doc: Pick<MapDocument, 'nodes' | 'settings'>,
  nodeId: string,
): number {
  const node = doc.nodes[nodeId];
  if (node && node.kind !== 'central' && hasExplicitGrowthAngle(node.geometry.growthAngle)) {
    return normalizeAngleRad(node.geometry.growthAngle);
  }
  return getNaturalNodeGrowthAngle(doc, nodeId);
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

function computeBoundedSubBranchElbow(
  dAlong: number,
  dPerp: number,
  steep: number,
): { c1Along: number; c1Perp: number; c2Along: number } {
  // Плавное S-колено под-ветки: steep = 0 (пологий выход) .. 0.45 (баланс) .. 1.0 (крутое классическое колено)
  const c1FactorX = 0.36 - 0.19 * steep;
  const c1FactorY = 0.58 + 0.29 * steep;
  const c2FactorX = 0.64 - 0.20 * steep;

  const absAlong = Math.abs(dAlong);
  const absPerp = Math.abs(dPerp);
  const signAlong = dAlong >= 0 ? 1 : -1;

  // Ограничиваем ширину колена на крутых и длинных ветвях, чтобы стартовый угол
  // оставался монотонным по |dPerp| (без перекрестий коротких и длинных соседей),
  // а избыток длины образовывал ровную горизонтальную полку под текст.
  const elbowRef = 282 - 150 * steep;
  const perpT = Math.max(0, Math.min(1, (absPerp - 28) / 84));
  const perpWeight = perpT * perpT * (3 - 2 * perpT);

  let effAlong = absAlong;
  if (absAlong > elbowRef && perpWeight > 0) {
    const excess = absAlong - elbowRef;
    const capped = elbowRef + 24 * Math.tanh(excess / 160);
    effAlong = absAlong + perpWeight * (capped - absAlong);
  }

  const c1Along = signAlong * c1FactorX * effAlong;
  const c2Base = c2FactorX * effAlong;
  const c2Trail = Math.max(0, absAlong - elbowRef) * 0.14 * perpWeight;
  const c2Along = signAlong * Math.min(absAlong * 0.82, c2Base + c2Trail);

  return {
    c1Along,
    c1Perp: c1FactorY * dPerp,
    c2Along,
  };
}

export function computeSubBranchBezierFromAnchors(
  p0: Point,
  p3: Point,
  parentGrowthAngle?: number,
  organicness = 0,
  branchSteepness?: number,
): CubicBezier {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const orgShift = organicness * 8;
  const steep = resolveBranchSteepness(branchSteepness);

  if (isNonHorizontalGrowthAngle(parentGrowthAngle)) {
    const ux = Math.cos(parentGrowthAngle!);
    const uy = Math.sin(parentGrowthAngle!);
    const dAlong = dx * ux + dy * uy;
    const dPerp = -dx * uy + dy * ux;
    const { c1Along, c1Perp, c2Along } = computeBoundedSubBranchElbow(dAlong, dPerp, steep);

    return {
      p0,
      c1: {
        x: p0.x + c1Along * ux - c1Perp * uy,
        y: p0.y + c1Along * uy + c1Perp * ux - orgShift * 0.5,
      },
      c2: {
        x: p0.x + c2Along * ux - dPerp * uy,
        y: p0.y + c2Along * uy + dPerp * ux,
      },
      p3,
    };
  }

  const { c1Along, c1Perp, c2Along } = computeBoundedSubBranchElbow(dx, dy, steep);

  return {
    p0,
    c1: {
      x: p0.x + c1Along,
      y: p0.y + c1Perp - orgShift * 0.5,
    },
    c2: {
      x: p0.x + c2Along,
      y: p3.y,
    },
    p3,
  };
}

export interface SpeedCapsuleTargetAnchor {
  width: number;
  exitDir: 1 | -1;
}

/**
 * Угол доворота подводящей родительской ветки при входе в узел с повёрнутой кроной
 * относительно её базового (неповёрнутого) входа.
 * Для внутренних ветвей уже повёрнутой кроны (где growthAngle узла совпадает с growthAngle родителя) равен 0.
 */
export function getTargetCanopyArrivalTurnAngle(node: MindNode, parent: MindNode): number {
  if (
    node.geometry.controlPoints ||
    node.childrenIds.length === 0 ||
    !hasExplicitGrowthAngle(node.geometry.growthAngle)
  ) {
    return 0;
  }
  const parentAngle = parent.kind !== 'central' ? parent.geometry.growthAngle : undefined;
  let baselineAngle: number;
  if (isNonHorizontalGrowthAngle(parentAngle)) {
    const ux = Math.cos(parentAngle!);
    const uy = Math.sin(parentAngle!);
    const dAlong =
      (node.geometry.x - parent.geometry.x) * ux + (node.geometry.y - parent.geometry.y) * uy;
    baselineAngle =
      dAlong >= -1 ? normalizeAngleRad(parentAngle!) : normalizeAngleRad(parentAngle! + Math.PI);
  } else {
    baselineAngle = node.geometry.x >= parent.geometry.x ? 0 : Math.PI;
  }
  return Math.abs(normalizeAngleRad(node.geometry.growthAngle - baselineAngle));
}

/**
 * Изгибает родительскую ветку при подходе к узлу с повёрнутой дочерней кроной так,
 * чтобы конечная касательная B'(1) была строго коллинеарна вектору роста кроны u_node
 * (т.е. перпендикулярна поперечному раскрытию веера кроны), а ствол плавно обходил крону с тыльной стороны.
 */
function applyTargetCanopyArrivalBend(baseCurve: CubicBezier, node: MindNode): CubicBezier {
  if (
    node.geometry.controlPoints ||
    node.childrenIds.length === 0 ||
    !hasExplicitGrowthAngle(node.geometry.growthAngle)
  ) {
    return baseCurve;
  }

  const { p0, p3 } = baseCurve;
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 12) {
    return baseCurve;
  }

  const targetAngle = normalizeAngleRad(node.geometry.growthAngle);
  const ux = Math.cos(targetAngle);
  const uy = Math.sin(targetAngle);

  const vBaseX = p3.x - baseCurve.c2.x;
  const vBaseY = p3.y - baseCurve.c2.y;
  const baseL2 = Math.hypot(vBaseX, vBaseY);
  const baseArrivalAngle =
    baseL2 > 1e-3 ? Math.atan2(vBaseY, vBaseX) : Math.atan2(dy, dx);

  const delta = Math.abs(normalizeAngleRad(targetAngle - baseArrivalAngle));
  if (delta < 0.015) {
    return baseCurve;
  }

  const s = Math.min(1, delta / 0.65);
  const w = s * s * (3 - 2 * s);

  const ex = dx / dist;
  const ey = dy / dist;
  const nx = -ey;
  const ny = ex;
  const cosAlpha = ex * ux + ey * uy;

  const turnL2 = Math.min(260, dist * (0.27 + 0.13 * ((1 - cosAlpha) * 0.5)));
  const finalL2 = (1 - w) * baseL2 + w * Math.max(Math.min(260, 0.85 * baseL2), turnL2);
  const c2: Point = {
    x: p3.x - finalL2 * ux,
    y: p3.y - finalL2 * uy,
  };

  const baseC1Dx = baseCurve.c1.x - p0.x;
  const baseC1Dy = baseCurve.c1.y - p0.y;
  let c1Parallel = baseC1Dx * ex + baseC1Dy * ey;
  let c1Perp = baseC1Dx * nx + baseC1Dy * ny;

  const sPerp = -ux * nx - uy * ny;
  if (c1Perp * sPerp < 0) {
    const damp = w * Math.abs(sPerp);
    c1Perp *= 1 - 0.65 * damp;
    const clampedParallel = Math.min(c1Parallel, 0.55 * dist);
    c1Parallel = c1Parallel + damp * (clampedParallel - c1Parallel);
  }

  if (cosAlpha < -0.05) {
    const backT = Math.min(1, (-cosAlpha - 0.05) / 0.95);
    const backFactor = backT * backT * (3 - 2 * backT);
    const detourSign =
      Math.abs(sPerp) >= 0.02 ? (sPerp > 0 ? 1 : -1) : c1Perp >= 0 ? 1 : -1;
    const detourAmp = Math.min(300, Math.max(104, 0.7 * dist));
    c1Perp += w * backFactor * detourSign * detourAmp;
    const forwardParallel = Math.max(c1Parallel, 0.8 * dist);
    c1Parallel = c1Parallel + w * backFactor * (forwardParallel - c1Parallel);
  }

  const c1: Point = {
    x: p0.x + c1Parallel * ex + c1Perp * nx,
    y: p0.y + c1Parallel * ey + c1Perp * ny,
  };

  return {
    p0,
    c1,
    c2,
    p3,
  };
}

function computeBaseBranchCurve(
  node: MindNode,
  parent: MindNode,
  organicness = 0,
  branchSteepness?: number,
  speedCapsule?: SpeedCapsuleTargetAnchor,
  ignoreNodeGrowthAngle = false,
): CubicBezier {
  const approxTarget = { x: node.geometry.x, y: node.geometry.y };
  const p0 = getSourceAnchorPoint(parent, approxTarget);
  const parentGrowthAngle = parent.kind !== 'central' ? parent.geometry.growthAngle : undefined;
  let p3: Point;
  if (
    speedCapsule &&
    node.kind === 'organic' &&
    !isNonHorizontalGrowthAngle(parentGrowthAngle)
  ) {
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
    p3 = getTargetAnchorPoint(node, p0, parentGrowthAngle, ignoreNodeGrowthAngle);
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

  if (parent.kind === 'central') {
    const dx = p3.x - p0.x;
    const dy = p3.y - p0.y;
    const orgShift = organicness * 8;
    const steep = resolveBranchSteepness(branchSteepness);
    const c1x = 0.40 - 0.09 * steep;
    const c1y = 0.46 + 0.18 * steep;
    const c2x = 0.68 - 0.06 * steep;

    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);
    const signX = dx >= 0 ? 1 : -1;
    const centralElbowRef = 380 - 110 * steep;
    const perpT = Math.max(0, Math.min(1, (absDy - 75) / 115));
    const perpWeight = perpT * perpT * (3 - 2 * perpT);

    let effDx = absDx;
    if (absDx > centralElbowRef && perpWeight > 0) {
      const excess = absDx - centralElbowRef;
      const capped = centralElbowRef + 34 * Math.tanh(excess / 190);
      effDx = absDx + perpWeight * (capped - absDx);
    }

    const c1OffX = signX * c1x * effDx;
    const c2Base = c2x * effDx;
    const c2Trail = Math.max(0, absDx - centralElbowRef) * 0.18 * perpWeight;
    const c2OffX = signX * Math.min(absDx * 0.84, c2Base + c2Trail);

    return {
      p0,
      c1: {
        x: p0.x + c1OffX,
        y: p0.y + c1y * dy - orgShift,
      },
      c2: {
        x: p0.x + c2OffX,
        y: p3.y + orgShift * 0.4,
      },
      p3,
    };
  }

  return computeSubBranchBezierFromAnchors(
    p0,
    p3,
    parentGrowthAngle,
    organicness,
    branchSteepness,
  );
}

export function computeBranchCurve(
  node: MindNode,
  parent: MindNode,
  organicness = 0,
  branchSteepness?: number,
  speedCapsule?: SpeedCapsuleTargetAnchor,
): CubicBezier {
  const baseCurve = computeBaseBranchCurve(
    node,
    parent,
    organicness,
    branchSteepness,
    speedCapsule,
    false,
  );
  return applyTargetCanopyArrivalBend(baseCurve, node);
}

export function cubicToSvgPath(curve: CubicBezier): string {
  const f = (n: number) => n.toFixed(2);
  return `M ${f(curve.p0.x)} ${f(curve.p0.y)} C ${f(curve.c1.x)} ${f(curve.c1.y)}, ${f(curve.c2.x)} ${f(curve.c2.y)}, ${f(curve.p3.x)} ${f(curve.p3.y)}`;
}
