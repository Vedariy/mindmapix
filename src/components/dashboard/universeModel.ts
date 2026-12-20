// SPDX-License-Identifier: MIT
import { horizonZone } from './horizonZone';
export { horizonZone } from './horizonZone';
import type { MapSummary } from '../../core/model/types';

import type { Layout, Place } from '../../io/storage/universeLayout';
export { type Layout, type Place, layoutKey, readLayout } from '../../io/storage/universeLayout';
export type Edge = { a: string; b: string; kind: 'Подкарта' | 'Горизонт' | 'Связано вручную' };
const slots = [
  [33, 25],
  [76, 43],
  [43, 75],
  [71, 81],
  [15, 54],
  [61, 14],
];
export const returnKey = 'mindmapix-universe-return-v1';
// Pointer placement uses the actual field dimensions. The sparse automatic
// layout below is only for maps that have never had a position.
export function nearestSpot(
  places: Layout['places'],
  point: Place,
  box: { width: number; height: number },
  except?: string,
  exclusion?: ReturnType<typeof horizonZone>,
  spacing = 62,
): Place | null {
  const w = box.width || 800,
    h = box.height || 500;
  const zone = exclusion ?? horizonZone(w, h);
  const others = Object.entries(places)
    .filter(([id, p]) => id !== except && p.sector === point.sector)
    .map(([, p]) => [(p.x * w) / 100, (p.y * h) / 100]);
  const x = Math.min(w - 26, Math.max(26, (point.x * w) / 100)),
    y = Math.min(h - 26, Math.max(26, (point.y * h) / 100));
  // A radial step can skip the narrow gap between the circle and a field edge.
  // Check the exact intersections before falling back to the collision search.
  const clear = (a: number, b: number) =>
    a >= 26 && a <= w - 26 && b >= 26 && b <= h - 26 &&
    others.every(([cx, cy]) => Math.hypot(a - cx, b - cy) >= spacing);
  const distance = Math.hypot(x - zone.x, y - zone.y);
  if (distance < zone.radius) {
    const r = zone.radius + 0.01;
    const angle = Math.atan2(y - zone.y, x - zone.x);
    const candidates = [[zone.x + r * Math.cos(angle), zone.y + r * Math.sin(angle)]];
    for (const sign of [-1, 1]) {
      for (const a of [26, w - 26]) {
        candidates.push([a, zone.y + sign * Math.sqrt(r ** 2 - (a - zone.x) ** 2)]);
      }
      for (const b of [26, h - 26]) {
        candidates.push([zone.x + sign * Math.sqrt(r ** 2 - (b - zone.y) ** 2), b]);
      }
    }
    const closest = candidates.filter(([a, b]) => clear(a, b))
      .sort(([a,b], [c,d]) => Math.hypot(a-x,b-y) - Math.hypot(c-x,d-y))[0];
    if (closest) return { x: closest[0] * 100 / w, y: closest[1] * 100 / h, sector: point.sector };
  }
  // Search outwards only for a collision. Keep a clear hit target for each star.
  for (let r = 0; r <= Math.hypot(w, h); r += 8) {
    const steps = Math.max(1, Math.ceil((r * Math.PI) / 6));
    for (let i = 0; i < steps; i++) {
      const angle = (2 * Math.PI * i) / steps;
      const a = x + r * Math.cos(angle),
        b = y + r * Math.sin(angle);
      if (Math.hypot(a - zone.x, b - zone.y) < zone.radius) continue;
      if (clear(a, b))
        return { x: (a * 100) / w, y: (b * 100) / h, sector: point.sector };
    }
  }
  return null;
}

// Older backups use independent sector coordinates. Keep existing positions
// first, then distribute overlapping and new stars over the same plane.
function singlePlane(state: Layout, ids: string[]): Layout {
  const keep = new Set(ids);
  const places: Layout['places'] = Object.create(null);
  const occupied: Place[] = [];
  const distance = (a: Place, b: Place) => (1.6 * (a.x - b.x)) ** 2 + (a.y - b.y) ** 2;
  const gap = Math.min(15, 65 / Math.sqrt(Math.max(1, ids.length)));
  const saved = Object.entries(state.places).filter(([id]) => keep.has(id))
    .sort(([, a], [, b]) => a.sector - b.sector);
  for (const [id, p] of saved) {
    if (p.sector && occupied.some(other => distance(p, other) < gap ** 2)) continue;
    places[id] = { ...p, sector: 0 };
    occupied.push(places[id]);
  }
  let index = 0;
  for (const id of ids) {
    if (places[id]) continue;
    let best: Place | undefined;
    let score = -1;
    // Sample the spiral in batches. Prefer a free initial anchor, then the
    // candidate with the largest clearance from its nearest neighbour.
    for (let trial = 0; trial < 32; trial++, index++) {
      const angle = index * 2.39996323;
      const r = Math.sqrt((index * 0.41421356) % 1);
      const [x, y] = slots[index] ?? [50 + 43*r*Math.cos(angle), 50 + 39*r*Math.sin(angle)];
      const p = { x, y, sector: 0 };
      let clearance = Infinity;
      for (const other of occupied) clearance = Math.min(clearance, distance(p, other));
      if (clearance > score) { best = p; score = clearance; }
      if (index < slots.length && clearance >= gap ** 2) { index++; break; }
    }
    places[id] = best!;
    occupied.push(best!);
  }
  return { places, links: state.links.filter(([a, b]) => a !== b && keep.has(a) && keep.has(b)) };
}

export function reconcileLayout(state: Layout, maps: MapSummary[]): Layout {
  const sorted = [...maps].sort((a,b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return singlePlane(state, sorted.map(m => m.id));
}
export function edgesFor(maps: MapSummary[], state: Layout) {
  const ids = new Set(maps.map((m) => m.id));
  const edges = new Map<string, Edge>();
  const add = (a: string, b: string, kind: Edge['kind']) => {
    if (a === b || !ids.has(a) || !ids.has(b)) return;
    const key = JSON.stringify([a, b].sort());
    if (!edges.has(key)) edges.set(key, { a, b, kind });
  };
  for (const map of maps) {
    if (map.parentMapId) add(map.parentMapId, map.id, 'Подкарта');
    map.linkedSubmapIds?.forEach((id) => add(map.id, id, 'Подкарта'));
    map.rootSourceMapIds?.forEach((id) => add(id, map.id, 'Горизонт'));
    map.sproutedMapIds?.forEach((id) => add(map.id, id, 'Горизонт'));
  }
  state.links.forEach(([a, b]) => add(a, b, 'Связано вручную'));
  return [...edges.values()];
}
export type ReturnView = { id: string; expanded: boolean; origin?: { x: number; y: number } };
export function remember(view: ReturnView) {
  try {
    sessionStorage.setItem(returnKey, JSON.stringify(view));
  } catch {
    /* optional */
  }
}
export function returning(): ReturnView | null {
  try {
    return JSON.parse(sessionStorage.getItem(returnKey) || 'null');
  } catch {
    return null;
  }
}

// Folder boundaries belong to disk discovery only.
export function placeDiscoveries(layout: Layout, added: Map<string, string>) {
  const ids = new Set([...Object.keys(layout.places), ...added.keys()]);
  return { layout: singlePlane(layout, [...ids]) };
}

// Prefer the less crowded side of the selected star. On narrow displays
// the panel can also sit above or below it, clear of its label.
export function starPanelPosition(
  field: { width: number; height: number },
  panel: { width: number; height: number },
  star: Place,
  neighbours: Place[],
) {
  const x = field.width * star.x / 100;
  const y = field.height * star.y / 100;
  const { width, height } = panel;
  const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max));
  const options = [
    [x + 52, y - height / 2],
    [x - 52 - width, y - height / 2],
    [x - width / 2, y - height - (star.y > 81 ? 108 : 44)],
    [x - width / 2, y + (star.y > 81 ? 44 : 108)],
  ];
  return options.map(([a,b]) => {
    const left = clamp(a, field.width - width);
    const top = clamp(b, field.height - height);
    const covers = (px: number, py: number) =>
      px > left - 28 && px < left + width + 28 && py > top - 28 && py < top + height + 28;
    const blocked = neighbours.filter(p => covers(field.width * p.x / 100, field.height * p.y / 100)).length;
    const score = (covers(x,y) ? neighbours.length + 1 : 0) + blocked + Math.hypot(left-a,top-b) / 1000;
    return { left, top, score };
  }).sort((a,b) => a.score - b.score)[0];
}
