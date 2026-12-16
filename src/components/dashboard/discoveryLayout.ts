// SPDX-License-Identifier: MIT
import type { FoundMap } from '../../io/storage/discovery';

type Point = { x: number; y: number };
export type DiscoveryStar = Point & { folder: string; hue: number; file: FoundMap };
export function starDiameter(n: number) {
  return Math.max(3, Math.min(20, 58 / Math.sqrt(n + 4)));
}
// Keep small maps visible even next to one very large document.
export function complexityDiameter(total: number, nodes: number | undefined, maximum: number) {
  const base = starDiameter(total);
  if (!maximum || nodes == null) return base;
  const weight = Math.log1p(Math.max(0, nodes)) / Math.log1p(maximum);
  return Math.min(32, 2 + (base * 1.65 + 1) * weight);
}
export const folderOf = (path: string) =>
  path.replaceAll('\\', '/').split('/').slice(0, -1).join('/');

// Equal-area spiral seeds avoid bands. Small, deterministic variations
// survive a rescan without requiring a continuously running simulation.
function disk(count: number) {
  const angle = Math.PI * (3 - Math.sqrt(5));
  const slots: Point[] = [];
  for (let i = 0; i < count; i++) {
    const radius = Math.sqrt(0.49 ** 2 + ((0.966 ** 2 - 0.49 ** 2) * (i + 0.5)) / count);
    const a = i * angle + (Math.sin(17.21 * i) * 0.48) / Math.sqrt(count);
    slots.push({ x: radius * Math.cos(a), y: radius * Math.sin(a) });
  }
  return slots;
}

// Attraction towards the local centre of mass is balanced by short-range
// repulsion. Grid buckets bound the work for large scans.
const aspect = 1.68;
function settle(stars: DiscoveryStar[]) {
  const gap = 1.84 / Math.sqrt(stars.length);
  const centers = new Map<string, { x: number; y: number; mass: number }>();
  for (const s of stars) {
    const center = centers.get(s.folder) ?? { x: 0, y: 0, mass: 0 };
    const mass = 1 + Math.log1p(s.file.nodes ?? 0) * 0.25;
    center.x += mass * s.x;
    center.y += mass * s.y;
    center.mass += mass;
    centers.set(s.folder, center);
  }
  for (let pass = 0; pass < 10; pass++) {
    const grid = new Map<number, Point[]>();
    for (const s of stars) {
      const center = centers.get(s.folder)!;
      const dx = center.x / center.mass - s.x,
        dy = center.y / center.mass - s.y;
      const pull = pass >= 6 ? 0 : Math.min(0.026, (gap * 0.055) / (Math.hypot(dx, dy) + 0.001));
      s.x += dx * pull;
      s.y += dy * pull;
      const x = Math.floor(s.x / gap),
        y = Math.floor(s.y / gap);
      for (let i = x - 1; i <= x + 1; i++)
        for (let j = y - 1; j <= y + 1; j++) {
          const bucket = grid.get(i + j * 65536);
          if (!bucket) continue;
          for (const q of bucket) {
            const u = s.x - q.x,
              v = s.y - q.y;
            const d = Math.hypot(u, v);
            if (d >= gap || !d) continue;
            const shift = ((gap - d) * 0.42) / d;
            s.x += shift * u;
            s.y += shift * v;
            q.x -= shift * u;
            q.y -= shift * v;
          }
        }
      const id = x + y * 65536;
      const bucket = grid.get(id) ?? [];
      bucket.push(s);
      grid.set(id, bucket);
    }
    for (const s of stars) {
      const r = Math.hypot(s.x / aspect, s.y);
      const scale = Math.max(0.483, Math.min(0.975, r)) / (r || 1);
      s.x *= scale;
      s.y *= scale;
    }
  }
}

// Recursively split the space between folder branches. Each leaf receives
// exactly as many slots as files, regardless of scan order.
function allocate(items: DiscoveryStar[], points: Point[]) {
  if (!items.length) return;
  if (items[0].folder === items[items.length - 1].folder) {
    const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
    const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
    points.sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
    items.forEach((star, i) => {
      const p = points[i];
      const k = items.length === 1 || Math.hypot(cx, cy) < 0.05 ? 1 : 0.78;
      const x = cx + (p.x - cx) * k,
        y = cy + (p.y - cy) * k;
      const scale = Math.max(1, 0.481 / Math.max(0.001, Math.hypot(x, y)));
      star.x = x * scale;
      star.y = y * scale;
    });
    return;
  }
  let cut = 1,
    best = Infinity;
  for (let i = 1; i < items.length; i++) {
    if (items[i - 1].folder === items[i].folder) continue;
    const a = items[i - 1].folder.split('/'),
      b = items[i].folder.split('/');
    let depth = 0;
    while (depth < a.length && a[depth] === b[depth]) depth++;
    const cost = Math.abs(i / items.length - 0.5) + depth * 0.19;
    if (cost < best) {
      cut = i;
      best = cost;
    }
  }
  const span = (key: keyof Point) =>
    points.reduce((m, p) => Math.max(m, p[key]), -1) -
    points.reduce((m, p) => Math.min(m, p[key]), 1);
  const axis = span('x') * 1.45 >= span('y') ? 'x' : 'y';
  points.sort((a, b) => a[axis] - b[axis]);
  allocate(items.slice(0, cut), points.slice(0, cut));
  allocate(items.slice(cut), points.slice(cut));
}

export function createDiscoveryLayout() {
  const colors = new Map<string, number>();
  return (files: FoundMap[]): DiscoveryStar[] => {
    const stars = files.map((file) => {
      const folder = folderOf(file.path);
      if (!colors.has(folder)) colors.set(folder, (190 + colors.size * 47) % 360);
      return { file, folder, hue: colors.get(folder)!, x: 0, y: 0 };
    });
    const ordered = [...stars].sort((a, b) =>
      a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0,
    );
    if (files.length <= 10 && colors.size > 1) {
      const groups = new Map<string, DiscoveryStar[]>();
      for (const star of ordered) {
        const members = groups.get(star.folder) ?? [];
        members.push(star);
        groups.set(star.folder, members);
      }
      const folders = [...groups.keys()];
      const gaps = folders.map((folder, i) => {
        const a = folder.split('/'),
          b = folders[(i + 1) % folders.length].split('/');
        let depth = 0;
        while (depth < a.length && a[depth] === b[depth]) depth++;
        return Math.min(6, a.length + b.length - 2 * depth);
      });
      const unit = (2 * Math.PI) / (files.length - groups.size + gaps.reduce((a, b) => a + b, 0));
      let cursor = 0;
      folders.forEach((folder, j) => {
        const members = groups.get(folder)!;
        members.forEach((p, i) => {
          const a = unit * (cursor + i);
          p.x = 0.73 * Math.cos(a);
          p.y = 0.73 * Math.sin(a);
        });
        cursor += members.length - 1 + gaps[j];
      });
    } else allocate(ordered, disk(files.length));

    const angle = 0.66 * Math.sqrt(files.length) + 0.23 * colors.size;
    for (const p of stars) {
      const r = Math.hypot(p.x, p.y),
        a = Math.atan2(p.y, p.x) + angle;
      // Compensate for the shorter vertical axis of the viewport.
      const t = a + 0.12 * Math.sin(2 * a);
      p.x = aspect * r * Math.cos(t);
      p.y = r * Math.sin(t);
    }
    if (stars.length > 10) settle(stars);
    return stars.map((p) => ({ ...p, x: 50 + (44 * p.x) / aspect, y: 50 + 41 * p.y }));
  };
}
