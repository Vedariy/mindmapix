// SPDX-License-Identifier: Apache-2.0

import type { Point } from '../../core/model/types';
import type { ComputedStickyCluster, ResolvedLeaflet } from './stickyModel';

export interface OrganicClusterContour {
  pathD: string;
  /** Точка на верхней дуге контура для размещения пилюли заголовка/действий кластера */
  headerAnchor: Point;
  /** Точка контура, ближайшая к якорному узлу карты (для тонкой нити привязки) */
  nearestToAnchorPoint: Point;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function sdRoundedBox(
  px: number,
  py: number,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  r: number,
): number {
  const qx = Math.abs(px - cx) - (halfW - r);
  const qy = Math.abs(py - cy) - (halfH - r);
  const outX = Math.max(qx, 0);
  const outY = Math.max(qy, 0);
  return Math.hypot(outX, outY) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay;
  const h = denom > 1e-5 ? Math.max(0, Math.min(1, (pax * bax + pay * bay) / denom)) : 0;
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function clampPointToLeafletBox(target: Point, box: ResolvedLeaflet): Point {
  const hw = Math.max(8, box.width / 2 - 8);
  const hh = Math.max(8, box.height / 2 - 8);
  return {
    x: Math.max(box.x - hw, Math.min(box.x + hw, target.x)),
    y: Math.max(box.y - hh, Math.min(box.y + hh, target.y)),
  };
}

interface BridgeSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

/**
 * Выделяет минимальное остовное дерево + короткие естественные рёбра кластера,
 * чтобы мембрана кластера всегда была единым связным контуром без лишней «паутины».
 */
function buildClusterBridges(members: ResolvedLeaflet[], edges: Array<[number, number]>): BridgeSegment[] {
  const n = members.length;
  if (n < 2) return [];

  // Алгоритм Прима по центрам карточек для гарантированной связности
  const inTree = new Uint8Array(n);
  const minDist = new Float64Array(n).fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(n).fill(-1);
  minDist[0] = 0;

  const chosenPairs = new Set<string>();
  const addPair = (u: number, v: number) => {
    const a = Math.min(u, v);
    const b = Math.max(u, v);
    chosenPairs.add(`${a}:${b}`);
  };

  for (let step = 0; step < n; step++) {
    let u = -1;
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < n; i++) {
      if (!inTree[i] && minDist[i]! < best) {
        best = minDist[i]!;
        u = i;
      }
    }
    if (u === -1) break;
    inTree[u] = 1;
    if (parent[u]! >= 0) {
      addPair(parent[u]!, u);
    }
    const mu = members[u]!;
    for (let v = 0; v < n; v++) {
      if (inTree[v]) continue;
      const mv = members[v]!;
      const dx = Math.max(0, Math.abs(mu.x - mv.x) - (mu.width + mv.width) / 2);
      const dy = Math.max(0, Math.abs(mu.y - mv.y) - (mu.height + mv.height) / 2);
      const d = Math.hypot(dx, dy) * 1000 + Math.hypot(mu.x - mv.x, mu.y - mv.y) * 0.01;
      if (d < minDist[v]!) {
        minDist[v] = d;
        parent[v] = u;
      }
    }
  }

  // Также сохраняем очень близкие соседние пары, чтобы форма естественным образом сливалась
  for (const [u, v] of edges) {
    const mu = members[u];
    const mv = members[v];
    if (!mu || !mv) continue;
    const dx = Math.max(0, Math.abs(mu.x - mv.x) - (mu.width + mv.width) / 2);
    const dy = Math.max(0, Math.abs(mu.y - mv.y) - (mu.height + mv.height) / 2);
    if (Math.hypot(dx, dy) <= 52) {
      addPair(u, v);
    }
  }

  const bridges: BridgeSegment[] = [];
  for (const key of chosenPairs) {
    const [uStr, vStr] = key.split(':');
    const mu = members[Number(uStr)]!;
    const mv = members[Number(vStr)]!;
    const pA = clampPointToLeafletBox({ x: mv.x, y: mv.y }, mu);
    const pB = clampPointToLeafletBox({ x: mu.x, y: mu.y }, mv);
    bridges.push({ ax: pA.x, ay: pA.y, bx: pB.x, by: pB.y });
  }
  return bridges;
}

function signedPolygonArea(pts: Point[]): number {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

function resampleClosedLoop(pts: Point[], targetStep: number): Point[] {
  if (pts.length < 4) return pts;
  const n = pts.length;
  const segLens = new Float64Array(n);
  let totalLen = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    segLens[i] = len;
    totalLen += len;
  }
  if (totalLen < 1e-3) return pts;

  const count = Math.max(10, Math.round(totalLen / targetStep));
  const stepLen = totalLen / count;
  const out: Point[] = [];

  let segIdx = 0;
  let segAccum = 0;

  for (let k = 0; k < count; k++) {
    const targetDist = k * stepLen;
    while (segIdx < n - 1 && segAccum + segLens[segIdx]! < targetDist) {
      segAccum += segLens[segIdx]!;
      segIdx += 1;
    }
    const a = pts[segIdx]!;
    const b = pts[(segIdx + 1) % n]!;
    const sLen = segLens[segIdx]!;
    const t = sLen > 1e-5 ? Math.max(0, Math.min(1, (targetDist - segAccum) / sLen)) : 0;
    out.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
  }

  // Мягкое сглаживание Лапласа без сильной усадки (Taubin-подобная пара шагов)
  const smoothPass = (input: Point[], weight: number): Point[] => {
    const m = input.length;
    return input.map((curr, i) => {
      const prev = input[(i - 1 + m) % m]!;
      const next = input[(i + 1) % m]!;
      const avgX = (prev.x + next.x) * 0.5;
      const avgY = (prev.y + next.y) * 0.5;
      return {
        x: curr.x + (avgX - curr.x) * weight,
        y: curr.y + (avgY - curr.y) * weight,
      };
    });
  };

  const pass1 = smoothPass(out, 0.42);
  return smoothPass(pass1, -0.2);
}

function closedCatmullRomToSvgPath(pts: Point[], tension = 1 / 6): string {
  const n = pts.length;
  if (n < 3) return '';
  const f = (v: number) => v.toFixed(1);
  const parts: string[] = [`M ${f(pts[0]!.x)} ${f(pts[0]!.y)}`];

  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % n]!;
    const p3 = pts[(i + 2) % n]!;

    const c1x = p1.x + (p2.x - p0.x) * tension;
    const c1y = p1.y + (p2.y - p0.y) * tension;
    const c2x = p2.x - (p3.x - p1.x) * tension;
    const c2y = p2.y - (p3.y - p1.y) * tension;

    parts.push(`C ${f(c1x)} ${f(c1y)}, ${f(c2x)} ${f(c2y)}, ${f(p2.x)} ${f(p2.y)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * Вычисляет органическую контурную оболочку («живую мембрану») вокруг кластера заметок-листков
 * методом гладкого поля расстояний (Smooth SDF + Marching Squares + замкнутый кубический сплайн).
 */
export function computeOrganicClusterContour(
  cluster: ComputedStickyCluster,
  anchorWorldPos?: Point,
): OrganicClusterContour | null {
  if (cluster.members.length < 2) return null;

  const pad = 21;
  const blendK = 36;
  const bridgeRadius = 9;
  const margin = pad + blendK + 22;

  const minX = cluster.bounds.minX - margin;
  const minY = cluster.bounds.minY - margin;
  const maxX = cluster.bounds.maxX + margin;
  const maxY = cluster.bounds.maxY + margin;

  const spanW = maxX - minX;
  const spanH = maxY - minY;
  const step = Math.max(14, Math.ceil(Math.max(spanW, spanH) / 68));

  const cols = Math.max(6, Math.ceil(spanW / step) + 1);
  const rows = Math.max(6, Math.ceil(spanH / step) + 1);

  const bridges = buildClusterBridges(cluster.members, cluster.edges);

  const evalField = (px: number, py: number): number => {
    let d = Number.POSITIVE_INFINITY;
    for (let i = 0; i < cluster.members.length; i++) {
      const m = cluster.members[i]!;
      const boxD = sdRoundedBox(px, py, m.x, m.y, m.width / 2, m.height / 2, 11) - pad;
      d = i === 0 ? boxD : smin(d, boxD, blendK);
    }
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i]!;
      const segD = sdSegment(px, py, br.ax, br.ay, br.bx, br.by) - bridgeRadius;
      d = smin(d, segD, blendK * 0.85);
    }
    return Math.abs(d) < 1e-6 ? 1e-6 : d;
  };

  const grid = new Float64Array(rows * cols);
  for (let r = 0; r < rows; r++) {
    const py = r === 0 || r === rows - 1 ? minY + r * step : minY + r * step;
    for (let c = 0; c < cols; c++) {
      if (r === 0 || r === rows - 1 || c === 0 || c === cols - 1) {
        grid[r * cols + c] = 24;
      } else {
        grid[r * cols + c] = evalField(minX + c * step, py);
      }
    }
  }

  const edgeCoords = new Map<number, Point>();
  const nextEdge = new Map<number, number>();

  const hKey = (r: number, c: number) => r * (cols * 2) + c * 2;
  const vKey = (r: number, c: number) => r * (cols * 2) + c * 2 + 1;

  const ensureHPoint = (r: number, c: number, va: number, vb: number): number => {
    const key = hKey(r, c);
    if (!edgeCoords.has(key)) {
      const t = va / (va - vb);
      edgeCoords.set(key, {
        x: minX + (c + t) * step,
        y: minY + r * step,
      });
    }
    return key;
  };

  const ensureVPoint = (r: number, c: number, va: number, vb: number): number => {
    const key = vKey(r, c);
    if (!edgeCoords.has(key)) {
      const t = va / (va - vb);
      edgeCoords.set(key, {
        x: minX + c * step,
        y: minY + (r + t) * step,
      });
    }
    return key;
  };

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const v00 = grid[r * cols + c]!;
      const v10 = grid[r * cols + c + 1]!;
      const v11 = grid[(r + 1) * cols + c + 1]!;
      const v01 = grid[(r + 1) * cols + c]!;

      const mask =
        (v00 < 0 ? 1 : 0) |
        (v10 < 0 ? 2 : 0) |
        (v11 < 0 ? 4 : 0) |
        (v01 < 0 ? 8 : 0);

      if (mask === 0 || mask === 15) continue;

      const top = () => ensureHPoint(r, c, v00, v10);
      const right = () => ensureVPoint(r, c + 1, v10, v11);
      const bottom = () => ensureHPoint(r + 1, c, v01, v11);
      const left = () => ensureVPoint(r, c, v00, v01);

      switch (mask) {
        case 1:
          nextEdge.set(top(), left());
          break;
        case 2:
          nextEdge.set(right(), top());
          break;
        case 3:
          nextEdge.set(right(), left());
          break;
        case 4:
          nextEdge.set(bottom(), right());
          break;
        case 6:
          nextEdge.set(bottom(), top());
          break;
        case 7:
          nextEdge.set(bottom(), left());
          break;
        case 8:
          nextEdge.set(left(), bottom());
          break;
        case 9:
          nextEdge.set(top(), bottom());
          break;
        case 11:
          nextEdge.set(right(), bottom());
          break;
        case 12:
          nextEdge.set(left(), right());
          break;
        case 13:
          nextEdge.set(top(), right());
          break;
        case 14:
          nextEdge.set(left(), top());
          break;
        case 5: {
          const vc = (v00 + v10 + v11 + v01) * 0.25;
          if (vc < 0) {
            nextEdge.set(top(), right());
            nextEdge.set(bottom(), left());
          } else {
            nextEdge.set(top(), left());
            nextEdge.set(bottom(), right());
          }
          break;
        }
        case 10: {
          const vc = (v00 + v10 + v11 + v01) * 0.25;
          if (vc < 0) {
            nextEdge.set(left(), top());
            nextEdge.set(right(), bottom());
          } else {
            nextEdge.set(right(), top());
            nextEdge.set(left(), bottom());
          }
          break;
        }
      }
    }
  }

  const visitedEdges = new Set<number>();
  let bestLoop: Point[] | null = null;
  let bestArea = -1;

  for (const startKey of nextEdge.keys()) {
    if (visitedEdges.has(startKey)) continue;
    const loop: Point[] = [];
    let cur: number | undefined = startKey;
    while (cur !== undefined && !visitedEdges.has(cur)) {
      visitedEdges.add(cur);
      const pt = edgeCoords.get(cur);
      if (pt) loop.push(pt);
      cur = nextEdge.get(cur);
    }
    if (loop.length >= 4) {
      const area = signedPolygonArea(loop);
      if (area > bestArea) {
        bestArea = area;
        bestLoop = loop;
      }
    }
  }

  if (!bestLoop || bestLoop.length < 4) {
    return null;
  }

  const smoothPts = resampleClosedLoop(bestLoop, 24);
  const pathD = closedCatmullRomToSvgPath(smoothPts);

  let cMinX = Number.POSITIVE_INFINITY;
  let cMinY = Number.POSITIVE_INFINITY;
  let cMaxX = Number.NEGATIVE_INFINITY;
  let cMaxY = Number.NEGATIVE_INFINITY;

  let headerAnchor = smoothPts[0]!;
  let bestTopScore = Number.POSITIVE_INFINITY;

  let nearestToAnchorPoint = smoothPts[0]!;
  let bestAnchorDist = Number.POSITIVE_INFINITY;

  for (const pt of smoothPts) {
    if (pt.x < cMinX) cMinX = pt.x;
    if (pt.y < cMinY) cMinY = pt.y;
    if (pt.x > cMaxX) cMaxX = pt.x;
    if (pt.y > cMaxY) cMaxY = pt.y;

    // Выбираем верхнюю точку ближе к горизонтальному центру кластера для бейджа
    const topScore = pt.y + Math.abs(pt.x - cluster.centroid.x) * 0.18;
    if (topScore < bestTopScore) {
      bestTopScore = topScore;
      headerAnchor = pt;
    }

    if (anchorWorldPos) {
      const d = Math.hypot(pt.x - anchorWorldPos.x, pt.y - anchorWorldPos.y);
      if (d < bestAnchorDist) {
        bestAnchorDist = d;
        nearestToAnchorPoint = pt;
      }
    }
  }

  return {
    pathD,
    headerAnchor,
    nearestToAnchorPoint,
    bounds: { minX: cMinX, minY: cMinY, maxX: cMaxX, maxY: cMaxY },
  };
}

/**
 * Строит деликатную изогнутую нить привязки от границы кластера к его якорной ветке/узлу.
 */
export function computeAnchorTetherSvgPath(from: Point, to: Point): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 8) return '';
  const nx = -dy / dist;
  const ny = dx / dist;
  const bend = Math.min(34, dist * 0.16);
  const cx = (from.x + to.x) * 0.5 + nx * bend;
  const cy = (from.y + to.y) * 0.5 + ny * bend;
  return `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`;
}
