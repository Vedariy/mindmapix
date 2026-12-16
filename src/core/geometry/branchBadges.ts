import type { Point } from '../model/types';
import { type CubicBezier, evalCubic, evalCubicNormal } from './bezier';
import { evalBranchWidthAt } from './taperedPolygon';

/** Walk from the tip towards the parent, on the side opposite the text.
 * Icons stay upright, so check their axis-aligned boxes even on steep curves.
 */
export function branchBadgePositions(
  curve: CubicBezier,
  widths: { startWidth: number; endWidth: number },
  reversedText: boolean,
  count: number,
  scale: number,
  tipInset: number,
  buttons: readonly (Point & { radius: number })[],
): Point[] {
  const result: Point[] = [];
  const samples = 40;
  const lengths = [0];
  let previous = curve.p3;
  for (let i = 1; i <= samples; i++) {
    const point = evalCubic(curve, 1 - i / samples);
    lengths.push(lengths[i - 1]! + Math.hypot(point.x - previous.x, point.y - previous.y));
    previous = point;
  }
  const length = lengths[samples]!;
  if (!Number.isFinite(length) || !(scale > 0)) return [];
  const start = Math.min(tipInset, length * 0.5);
  const end = Math.max(start, length - 14 * scale);
  // Short branches wrap onto another row instead of piling icons on the parent.
  for (let row = 0; result.length < count; row++) {
    let i = 1;
    for (let d = start; d <= end && result.length < count; d += 2 * scale) {
      while (i < samples && lengths[i]! < d) i++;
      const before = lengths[i - 1]!;
      const fraction = (d - before) / Math.max(1e-6, lengths[i]! - before);
      const t = 1 - (i - 1 + fraction) / samples;
      const point = evalCubic(curve, t);
      const normal = evalCubicNormal(curve, t);
      const halfWidth = evalBranchWidthAt(widths.startWidth, widths.endWidth, t) / 2;
      const padding = 10 * Math.abs(normal.x) + 9 * Math.abs(normal.y) + 3;
      const offset = (halfWidth + (padding + row * 23) * scale) * (reversedText ? -1 : 1);
      const x = point.x + normal.x * offset;
      const y = point.y + normal.y * offset;
      if (buttons.some(b => Math.hypot(x - b.x, y - b.y) < b.radius + 15 * scale)) continue;
      if (result.some(p => Math.abs(x - p.x) < 23 * scale && Math.abs(y - p.y) < 21 * scale)) continue;
      result.push({ x, y });
      d += 18 * scale;
    }
  }
  return result;
}
