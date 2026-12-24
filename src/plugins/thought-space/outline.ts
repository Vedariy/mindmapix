// SPDX-License-Identifier: Apache-2.0
import { evalCubic } from '../../core/geometry/bezier';
import { getNodeContentTextStyle, measureNonTextContentUnit } from '../../core/geometry/fallbackVisuals';
import { isNonTextContent } from '../../core/model/content';
import { evalBranchWidthAt, getBranchWidths } from '../../core/geometry/taperedPolygon';
import {
  computeDisplayBranchCurve,
  computeOrganicTextGuide,
  computeSpeedPillMetrics,
  isLeftHemisphere,
  type OrganicTextGuide,
} from '../../core/geometry/textLayout';
import type { MapDocument, Point } from '../../core/model/types';
import {
  closedCatmullRomToSvgPath,
  resampleClosedLoop,
  sdRoundedBox,
  sdSegment,
  signedPolygonArea,
  traceContourLoops,
} from '../shared/contour';
export type Box = { minX: number; minY: number; maxX: number; maxY: number };

type Shape = Box & { distance: (x: number, y: number) => number };

function band(a: Point, b: Point, r: number): Shape {
  return {
    minX: Math.min(a.x, b.x) - r,
    maxX: Math.max(a.x, b.x) + r,
    minY: Math.min(a.y, b.y) - r,
    maxY: Math.max(a.y, b.y) + r,
    distance: (x, y) => sdSegment(x, y, a.x, a.y, b.x, b.y) - r,
  };
}
function card({ minX, minY, maxX, maxY }: Box, pad = 6): Shape {
  const w = (maxX - minX) / 2 + pad,
    h = (maxY - minY) / 2 + pad;
  const radius = Math.min(w, h, 18);
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
    distance: (x, y) => sdRoundedBox(x, y, (minX + maxX) / 2, (minY + maxY) / 2, w, h, radius),
  };
}

// Clip the reading path to the actual label. The spare tangent at the tip
// can be much longer than the word, especially on a left-facing branch.
function addLabel(
  shapes: Shape[],
  { points, textWidth, startOffsetPx }: OrganicTextGuide,
  font: number,
) {
  let from = startOffsetPx - textWidth / 2;
  let to = from + textWidth;
  for (let i = 1; i < points.length && to > 0; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const dx = b.x - a.x,
      dy = b.y - a.y,
      len = Math.hypot(dx, dy);
    if (len > 0 && from < len) {
      const at = (s: number) => ({
        x: a.x + (dx * s + dy * font * 0.35) / len,
        y: a.y + (dy * s - dx * font * 0.35) / len,
      });
      shapes.push(band(at(Math.max(0, from)), at(Math.min(len, to)), font * 0.62 + 10));
    }
    from -= len;
    to -= len;
  }
}

function memberShapes(doc: MapDocument, members: Map<string, Box>, steepness?: number) {
  const shapes: Shape[] = [];
  for (const [id, box] of members) {
    const n = doc.nodes[id];
    const parent = n?.parentId && doc.nodes[n.parentId];
    if (!parent || n.kind !== 'organic') {
      shapes.push(card(box));
      continue;
    }
    if (doc.settings.viewMode === 'speed') {
      const { pillX, pillY, pillW, pillH } = computeSpeedPillMetrics(doc, n);
      shapes.push(card({ minX: pillX, minY: pillY, maxX: pillX + pillW, maxY: pillY + pillH }, 12));
    } else {
      const curve = computeDisplayBranchCurve(doc, n, parent, steepness);
      const icons = n.attachments.icons;
      const label = (icons?.length ? icons.join('') + ' ' : '') + n.text;
      const thickness = doc.settings.branchThickness;
      const guide = computeOrganicTextGuide(n, parent, curve, thickness, label, doc.nodes);
      if (isNonTextContent(n.content)) {
        const { width, height } = measureNonTextContentUnit({
          doc,
          content: n.content!,
          explicitFallback: n.fallbackRepresentation,
          surface: 'node-organic',
          textStyle: getNodeContentTextStyle(n),
        });
        const minX = n.geometry.x + (isLeftHemisphere(curve) ? 6 : -width - 6);
        const maxY = n.geometry.y - 7;
        shapes.push(card({ minX, maxX: minX + width, minY: maxY - height, maxY }, 12));
      } else if (guide.textWidth) addLabel(shapes, guide, n.style.fontSize);
      const { startWidth, endWidth } = getBranchWidths(parent, thickness, doc.nodes);
      // Include a fork only when the parent belongs to the same contour.
      const start = members.has(parent.id) ? 0 : Math.max(guide.tStart, 0.32);
      let prev = evalCubic(curve, start);
      for (let i = 1; i <= 28; i++) {
        const t = start + ((1 - start) * i) / 28;
        const next = evalCubic(curve, t);
        shapes.push(band(prev, next, 13 + evalBranchWidthAt(startWidth, endWidth, t) / 2));
        prev = next;
      }
    }
    for (const image of n.attachments.branchImages) {
      const angle = ((image.rotation ?? 0) * Math.PI) / 180;
      const cos = Math.abs(Math.cos(angle)),
        sin = Math.abs(Math.sin(angle));
      const w = (image.width * cos + image.height * sin) / 2,
        h = (image.height * cos + image.width * sin) / 2;
      const x = n.geometry.x + image.offsetX,
        y = n.geometry.y + image.offsetY;
      shapes.push(card({ minX: x - w, minY: y - h, maxX: x + w, maxY: y + h }, 12));
    }
  }
  return shapes;
}

function union(a: Box, b: Box): Box {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

// Morphological closing joins nearby members and rounds the inside of forks.
// Offset outwards, then roll the same radius back along that outer boundary.
const joinRadius = 48;

// Split distant groups before sampling so empty space cannot swallow a small member.
function outlinePaths(shapes: Shape[]): string {
  const bounds = shapes.reduce<Box>(union, shapes[0]!);
  const w = bounds.maxX - bounds.minX,
    h = bounds.maxY - bounds.minY;
  if (Math.max(w, h) > 1800) {
    const low = w >= h ? 'minX' : 'minY',
      high = w >= h ? 'maxX' : 'maxY';
    shapes.sort((a, b) => a[low] - b[low]);
    let end = shapes[0]![high],
      split = 0,
      gap = 2 * joinRadius;
    for (let i = 1; i < shapes.length; i++) {
      const item = shapes[i]!;
      if (item[low] - end > gap) {
        gap = item[low] - end;
        split = i;
      }
      end = Math.max(end, item[high]);
    }
    if (split)
      return outlinePaths(shapes.slice(0, split)) + ' ' + outlinePaths(shapes.slice(split));
  }
  const step = Math.max(5, Math.max(w, h) / 512);
  const margin = joinRadius + 2 * step;
  const minX = bounds.minX - margin,
    minY = bounds.minY - margin;
  const cols = Math.ceil((w + margin * 2) / step) + 1,
    rows = Math.ceil((h + margin * 2) / step) + 1;
  const grid = new Float64Array(cols * rows).fill(step * 2);
  for (const shape of shapes) {
    const endX = Math.ceil((shape.maxX + joinRadius - minX) / step),
      endY = Math.ceil((shape.maxY + joinRadius - minY) / step);
    for (let y = Math.floor((shape.minY - joinRadius - minY) / step); y <= endY; y++) {
      for (let x = Math.floor((shape.minX - joinRadius - minX) / step); x <= endX; x++) {
        const index = y * cols + x;
        // Samples deeper than one cell diagonal cannot contribute to the boundary.
        if (grid[index]! > -1.5 * step)
          grid[index] = Math.min(
            grid[index]!,
            shape.distance(minX + x * step, minY + y * step) - joinRadius,
          );
      }
    }
  }
  const outer = traceContourLoops(grid, cols, rows, minX, minY, step);
  const radiusSquared = joinRadius * joinRadius;
  for (let i = 0; i < grid.length; i++) grid[i] = grid[i]! < 0 ? -radiusSquared : radiusSquared;
  for (const loop of outer) {
    for (const point of loop) {
      const cx = point.x - minX,
        cy = point.y - minY;
      const endX = Math.min(cols - 1, Math.ceil((cx + joinRadius) / step));
      const endY = Math.min(rows - 1, Math.ceil((cy + joinRadius) / step));
      for (let y = Math.max(0, Math.floor((cy - joinRadius) / step)); y <= endY; y++) {
        const dy = y * step - cy;
        for (let x = Math.max(0, Math.floor((cx - joinRadius) / step)); x <= endX; x++) {
          const dx = x * step - cx;
          const index = y * cols + x;
          grid[index] = Math.max(grid[index]!, radiusSquared - dx * dx - dy * dy);
        }
      }
    }
  }
  return traceContourLoops(grid, cols, rows, minX, minY, step)
    .filter((loop) => signedPolygonArea(loop) > 0)
    .map((loop) => closedCatmullRomToSvgPath(resampleClosedLoop(loop, Math.max(14, step))))
    .join(' ');
}

export function outline(doc: MapDocument, members: Map<string, Box>, steepness?: number) {
  const shapes = memberShapes(doc, members, steepness);
  const top = shapes.reduce((a, b) => (a.minY < b.minY ? a : b));
  return {
    pathD: outlinePaths(shapes),
    bounds: shapes.reduce<Box>(union, top),
    at: { x: (top.minX + top.maxX) / 2, y: top.minY - 23 },
  };
}
