// SPDX-License-Identifier: MIT
import { libraryChanged } from './libraryChanges';
export type Place = { x: number; y: number; sector: number };
export type Layout = { places: Record<string, Place>; links: [string, string][] };
export const layoutKey = 'mindmapix-universe-v1';
export function readLayout(): Layout {
  try {
    return parseLayout(JSON.parse(localStorage.getItem(layoutKey) || 'null'));
  } catch {
    return { places: {}, links: [] };
  }
}

export function parseLayout(state: Layout | undefined): Layout {
  if (state?.places && Array.isArray(state.links)) {
    const places: Layout['places'] = Object.create(null);
    for (const [id, p] of Object.entries<Place>(state.places)) {
      if (
        p &&
        Number.isFinite(p.x) &&
        p.x >= 0 &&
        p.x <= 100 &&
        Number.isFinite(p.y) &&
        p.y >= 0 &&
        p.y <= 100 &&
        Number.isSafeInteger(p.sector) &&
        p.sector >= 0
      )
        places[id] = p;
    }
    return {
      places,
      links: state.links.filter(
        (pair: unknown) =>
          Array.isArray(pair) && pair.length === 2 && pair.every((v) => typeof v === 'string'),
      ),
    };
  }

  return { places: {}, links: [] };
}

// Only include the part of the sky owned by this archive.
export function subsetLayout(ids: Set<string>): Layout {
  const { places, links } = readLayout();
  return {
    places: Object.fromEntries(Object.entries(places).filter(([id]) => ids.has(id))),
    links: links.filter(([a, b]) => ids.has(a) && ids.has(b)),
  };
}

// Keep the relative placement of imported stars without covering existing ones.
export function mergeLayout(incoming: Layout, ids: Map<string, string>, keep: ReadonlySet<string> = new Set()): boolean {
  const current = readLayout();
  const offset = Object.values(current.places).reduce((n, p) => Math.max(n, p.sector + 1), 0);
  for (const [id, p] of Object.entries(incoming.places)) {
    const next = ids.get(id);
    if (next && !keep.has(id)) current.places[next] = { x: p.x, y: p.y, sector: p.sector + offset };
  }
  for (const [a, b] of incoming.links) {
    const left = ids.get(a),
      right = ids.get(b);
    if (left && right && left !== right && !(keep.has(a) && keep.has(b)) &&
        !current.links.some(([x, y]) => (x === left && y === right) || (x === right && y === left))) {
      current.links.push([left, right]);
    }
  }
  try {
    localStorage.setItem(layoutKey, JSON.stringify(current));
    libraryChanged();
    return true;
  } catch {
    return false;
  }
}
