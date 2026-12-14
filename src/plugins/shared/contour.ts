// SPDX-License-Identifier: Apache-2.0
import type { Point } from '../../core/model/types';

export function sdRoundedBox(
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

export function sdSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay;
  const h = denom > 1e-5 ? Math.max(0, Math.min(1, (pax * bax + pay * bay) / denom)) : 0;
  return Math.hypot(pax - bax * h, pay - bay * h);
}

export function signedPolygonArea(pts: Point[]): number {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

export function resampleClosedLoop(pts: Point[], targetStep: number): Point[] {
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

export function closedCatmullRomToSvgPath(pts: Point[], tension = 1 / 6): string {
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

/** Marching squares. The grid must have a positive border. Outer loops have positive signed area. */
export function traceContourLoops(
  grid: Float64Array,
  cols: number,
  rows: number,
  minX: number,
  minY: number,
  step: number,
): Point[][] {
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

      const mask = (v00 < 0 ? 1 : 0) | (v10 < 0 ? 2 : 0) | (v11 < 0 ? 4 : 0) | (v01 < 0 ? 8 : 0);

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
  const loops: Point[][] = [];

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
    if (loop.length >= 4) loops.push(loop);
  }
  return loops;
}
