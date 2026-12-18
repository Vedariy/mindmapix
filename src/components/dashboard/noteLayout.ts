// SPDX-License-Identifier: MIT
import { getEnabledPlugins } from '../../core/plugins/registry';
import type { NoteBox } from '../../core/plugins/types';

function rectGapBetweenLeaflets(a: NoteBox, b: NoteBox) {
  return Math.hypot(
    Math.max(0, Math.abs(a.x - b.x) - (a.width + b.width) / 2),
    Math.max(0, Math.abs(a.y - b.y) - (a.height + b.height) / 2),
  );
}

export type Point = { x: number; y: number };
export type Pebble = Point & { width: number; height: number; id: string };
const gap = 44;
const edge = 26;

export function placeNotes(
  ids: string[],
  width: number,
  height: number,
  pinned: Record<string, Point>,
) {
  const w = Math.min(212, Math.max(106, width - edge * 2));
  const h = 124;
  const left = w / 2 + edge;
  const top = h / 2 + edge;
  const cols = Math.max(1, Math.floor((width - 2 * edge + 70) / (w + 70)));
  const rows = Math.max(1, Math.floor((height - 2 * edge + 64) / (h + 64)));
  const dx = Math.min(336, (width - 2 * left) / Math.max(cols - 1, 1));
  const dy = Math.min(228, (height - 2 * top) / Math.max(rows - 1, 1));
  // Start with a balanced composition even when the viewport fits an even number of columns.
  const cx = width / 2,
    cy = height / 2;
  const spots: Point[] = [];
  const automatic = !ids.some((id) => pinned[id]);
  if (automatic && ids.length === 1) spots.push({ x: cx, y: cy });
  if (automatic && ids.length === 2 && cols >= 2) {
    spots.push({ x: cx - dx / 2, y: cy - 18 }, { x: cx + dx / 2, y: cy + 18 });
  }
  if (automatic && ids.length === 3 && cols >= 2 && rows >= 2) {
    spots.push(
      { x: cx - dx / 2, y: cy - dy / 2 },
      { x: cx + dx / 2, y: cy - dy / 2 + 5 },
      { x: cx, y: cy + dy / 2 },
    );
  }
  const box = (id: string, p: Point): Pebble => ({ id, ...p, width: w, height: h });
  const placed = new Map<string, Pebble>();
  for (const id of ids) {
    const p = pinned[id];
    if (p)
      placed.set(
        id,
        box(id, {
          x: left + p.x * Math.max(0, width - left * 2),
          y: top + p.y * Math.max(1, height - top * 2),
        }),
      );
  }
  // If a resize would stack pinned notes, lay them out again for this viewport.
  const manual = [...placed.values()];
  if (
    manual.some((n, i) => manual.slice(0, i).some((other) => rectGapBetweenLeaflets(n, other) < 2))
  )
    placed.clear();
  if (!spots.length) {
    const count = Math.min(ids.length, cols * rows);
    const lines = placed.size
      ? rows
      : Math.min(rows, Math.max(Math.ceil(count / cols), Math.round(Math.sqrt(count))));
    let remaining = count;
    for (let j = 0; j < lines; j++) {
      const across = placed.size ? cols : Math.ceil(remaining / (lines - j));
      for (let i = 0; i < across; i++) {
        spots.push({
          x: cx + (i - (across - 1) / 2) * dx,
          y: cy + (j - (lines - 1) / 2) * dy,
        });
      }
      remaining -= across;
    }
  }
  let extra = 0;
  for (const id of ids) {
    if (placed.has(id)) continue;
    let p = spots.shift();
    while (
      p &&
      [...placed.values()].some((other) => rectGapBetweenLeaflets(other, box(id, p!)) < gap + 9)
    )
      p = spots.shift();
    if (!p) {
      const y = Math.max(height + top, ...[...placed.values()].map((other) => other.y + h + 70));
      for (let i = 0; i < cols; i++) spots.push({ x: width / 2 + (i - (cols - 1) / 2) * dx, y });
      p = spots.shift()!;
    }
    const phase = ++extra * 2.4;
    placed.set(
      id,
      box(id, {
        x: Math.max(left, Math.min(width - left, p.x + 7 * Math.sin(phase))),
        y: Math.max(top, p.y + 4 * Math.cos(phase)),
      }),
    );
  }
  return ids.map((id) => placed.get(id)!);
}

// Dragging into the centre of another note should leave both texts readable.
export function moveNote(notes: Pebble[], id: string, point: Point, width: number, height: number) {
  const note = notes.find((n) => n.id === id)!;
  const left = note.width / 2 + edge,
    top = note.height / 2 + edge;
  const clamp = (p: Point) => ({
    x: Math.max(left, Math.min(width - left, p.x)),
    y: Math.max(top, Math.min(height - top, p.y)),
  });
  const target = clamp(point);
  const others = notes.filter((n) => n !== note);
  const fits = (p: Point) => others.every((n) => rectGapBetweenLeaflets(n, { ...note, ...p }) >= 8);
  if (fits(target)) return target;
  const candidates = others
    .flatMap((n) => [
      { x: n.x - note.width - 14, y: n.y },
      { x: n.x + note.width + 14, y: n.y },
      { x: n.x, y: n.y - note.height - 14 },
      { x: n.x, y: n.y + note.height + 14 },
    ])
    .map(clamp)
    .filter(fits);
  const distance = (p: Point) => Math.hypot(p.x - target.x, p.y - target.y);
  return candidates.sort((a, b) => distance(a) - distance(b))[0] ?? note;
}

export function pinNote(n: Pebble, width: number, height: number) {
  const left = n.width / 2 + edge,
    top = n.height / 2 + edge;
  return {
    x: (n.x - left) / Math.max(1, width - 2 * left),
    y: (n.y - top) / Math.max(1, height - 2 * top),
  };
}

export function clusters(notes: Pebble[]) {
  const remaining = new Set(notes);
  const groups = [];
  for (const first of remaining) {
    remaining.delete(first);
    const members = [first];
    const edges: [number, number][] = [];
    for (const [i, current] of members.entries()) {
      for (const next of remaining) {
        if (rectGapBetweenLeaflets(current, next) > gap) continue;
        remaining.delete(next);
        edges.push([i, members.length]);
        members.push(next);
      }
    }
    if (members.length === 1) continue;
    const bounds = {
      minX: Math.min(...members.map((n) => n.x - n.width / 2)),
      maxX: Math.max(...members.map((n) => n.x + n.width / 2)),
      minY: Math.min(...members.map((n) => n.y - n.height / 2)),
      maxY: Math.max(...members.map((n) => n.y + n.height / 2)),
    };
    const centroid = { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
    const render = getEnabledPlugins().find((plugin) => plugin.noteContour)?.noteContour;
    const outline = render?.({ members, edges, centroid, bounds });
    const { minX: x, minY: y, maxX: r, maxY: b } = bounds;
    groups.push({
      id: first.id,
      path:
        outline ??
        `M${x} ${y - 12} H${r} q12 0 12 12 V${b} q0 12 -12 12 H${x} q-12 0 -12 -12 V${y} q0 -12 12 -12Z`,
    });
  }
  return groups;
}

// Keep a note's outline when it changes position, size or session.
export function noteShape(id: string) {
  let hash = 0;
  for (const c of id) hash = Math.imul(hash, 31) + c.charCodeAt(0);
  return pebble(hash * 0.001);
}

export function nearShore(x: number, y: number, width: number, height: number) {
  const side = width >= 780 ? Math.min(155, width * 0.13) : 22;
  return Math.min(x, width - x) < side || Math.min(y, height - y) < Math.min(76, height * 0.18);
}

// A closed quadratic spline through the midpoints keeps every edge rounded.
export function pebble(phase: number) {
  const points = Array.from({ length: 10 }, (_, i) => {
    const t = (i * Math.PI) / 5;
    const r = 1 + 0.068 * Math.sin(3 * t + phase) + 0.032 * Math.cos(2 * t - phase);
    return [106 + 103 * Math.cos(t) * r, 62 + 60 * Math.sin(t) * r];
  });
  const mid = (i: number) => points[i].map((v, k) => (v + points[(i + 1) % 10][k]) / 2).join(' ');
  return 'M' + mid(9) + points.map((p, i) => 'Q' + p.join(' ') + ' ' + mid(i)).join('') + 'Z';
}

// Sample a rounded perimeter. Leave the lower right corner free for the drop target.
export function peripheralNotes(count: number, width: number, height: number) {
  const w = Math.min(144, Math.max(94, width * 0.112));
  const h = width < 600 ? 48 : 60;
  const rx = (width - w) / 2 - 5;
  const ry = (height - h) / 2 - 6;
  const curve = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.61);
  const candidates = Array.from({ length: 120 }, (_, i) => {
    const angle = -Math.PI / 2 - (i * Math.PI) / 60;
    return {
      left: width / 2 + rx * curve(Math.cos(angle)),
      top: height / 2 + ry * curve(Math.sin(angle)),
      width: w,
      height: h,
    };
  }).filter((p) => {
    const edge = Math.min(p.left, width - p.left);
    const vertical = Math.min(p.top, height - p.top);
    return (
      (vertical < h / 2 + 16 || (width >= 780 && edge < w / 2 + 32 && p.top < height - 170)) &&
      !(p.left + w / 2 > width - 80 && p.top + h / 2 > height - 84)
    );
  });
  // Place the next memory in the largest gap, keeping the same slots on insertion.
  const slots: typeof candidates = [];
  while (slots.length < Math.min(count, 16) && candidates.length) {
    let distance = 1;
    let pick = -1;
    for (const [i, p] of candidates.entries()) {
      const nearest = Math.min(
        ...slots.map((q) =>
          Math.max(Math.abs(q.left - p.left) / (w + 12), Math.abs(q.top - p.top) / (h + 10)),
        ),
      );
      if (nearest > distance) {
        distance = nearest;
        pick = i;
      }
    }
    if (pick < 0) break;
    slots.push(candidates.splice(pick, 1)[0]);
  }
  return slots;
}

// The pointer commits the drop. Attraction only moves the preview.
export function horizonField(pointer: Point, center: Point, radius: number) {
  const distance = Math.hypot(pointer.x - center.x, pointer.y - center.y);
  const t = Math.max(0, Math.min(1, 1 - (distance - radius) / 150));
  const light = t * t * (3 - 2 * t);
  const pull = 0.24 * light;
  return {
    over: distance <= radius,
    light,
    x: pointer.x + (center.x - pointer.x) * pull,
    y: pointer.y + (center.y - pointer.y) * pull,
  };
}

// Keep a near miss by the visible preview instead of snapping to a distant perimeter slot.
export function horizonLanding(
  size: { width: number; height: number },
  bounds: { width: number; height: number },
  point: Point,
) {
  const { width, height } = size;
  const left = Math.max(width / 2, Math.min(bounds.width - width / 2, point.x * bounds.width));
  const bottom = left + width / 2 > bounds.width - 120 ? 88 : 6;
  const top = Math.max(
    height / 2,
    Math.min(bounds.height - height / 2 - bottom, point.y * bounds.height),
  );
  return { left, top, width, height };
}

// Use saved activity only. Reading a note leaves the shore unchanged.
export function noteTime(note: { updatedAt?: string; createdAt?: string }) {
  return Date.parse(note.updatedAt ?? '') || Date.parse(note.createdAt ?? '') || 0;
}

export function shoreAppearance(time: number, now: number) {
  const days = Math.max(0, now - time) / 86400000;
  // Contrast settles quickly. The silhouette retains a slower trace of recency.
  return {
    opacity: 0.37 + 0.39 / (1 + days / 2),
    scale: 0.86 + 0.14 / (1 + days / 10),
  };
}
