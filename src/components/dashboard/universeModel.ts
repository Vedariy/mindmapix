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
export const capacity = slots.length;
export const returnKey = 'mindmapix-universe-return-v1';
// Pointer placement uses the actual field dimensions. The sparse automatic
// layout below is only for maps that have never had a position.
export function nearestSpot(
  places: Layout['places'],
  point: Place,
  box: { width: number; height: number },
  except?: string,
  exclusion?: ReturnType<typeof horizonZone>,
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
    others.every(([cx, cy]) => Math.hypot(a - cx, b - cy) >= 62);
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

function available(places: Layout['places'], point: Place, except?: string) {
  return Object.entries(places).every(
    ([id, p]) =>
      id === except ||
      p.sector !== point.sector ||
      Math.abs(p.x - point.x) >= 26 ||
      Math.abs(p.y - point.y) >= 21,
  );
}

// Stable placement is independent of edits, library sorting, filters and search.
export function reconcileLayout(state: Layout, maps: MapSummary[]): Layout {
  const ids = new Set(maps.map((m) => m.id));
  const places = Object.fromEntries(Object.entries(state.places).filter(([id]) => ids.has(id)));
  const candidates = slots.map(([x, y]) => ({ x, y, sector: 0 }));
  let sector = 0;
  let index = 0;
  for (const map of [...maps].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  )) {
    if (Object.hasOwn(places, map.id)) continue;
    for (;;) {
      const point = { ...candidates[index], sector };
      if (++index === capacity) {
        index = 0;
        sector++;
      }
      if (available(places, point)) {
        places[map.id] = point;
        break;
      }
    }
  }
  return { places, links: state.links.filter(([a, b]) => a !== b && ids.has(a) && ids.has(b)) };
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

// Keep a folder together in the normal six-map Home sectors. Existing
// positions and links, including hand-placed stars, are left untouched.
export function placeDiscoveries(layout: Layout, added: Map<string, string>) {
  const places = { ...layout.places };
  for (const id of added.keys()) delete places[id];
  const first = Object.values(places).reduce((n, p) => Math.max(n, p.sector + 1), 0);
  let sector = first,
    slot = 0,
    folder = '';
  for (const [id, path] of [...added].sort((a, b) => a[1].localeCompare(b[1]))) {
    if (slot && (slot === capacity || path !== folder)) {
      sector++;
      slot = 0;
    }
    folder = path;
    const [x, y] = slots[slot++];
    places[id] = { x, y, sector };
  }
  return { layout: { ...layout, places }, first };
}
