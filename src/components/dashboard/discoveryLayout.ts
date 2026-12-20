// SPDX-License-Identifier: MIT
import type { FoundMap } from '../../io/storage/discovery';

type Point = { x: number; y: number };
export type DiscoveryStar = Point & {
  folder: string;
  glow: string;
  alpha: boolean;
  file: FoundMap;
};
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

const day = 86400000;
// A six-month time scale leaves room for recent work near the centre.
export function ageRadius(days: number) {
  return 0.29 + 0.55 * Math.min(1, Math.log1p(days / 180) / Math.log1p(7305 / 180));
}

// Stable scatter across rescans, independent of file timestamps and scan order.
function scatter(path: string) {
  let seed = 2166136261;
  for (let i = 0; i < path.length; i++) seed = Math.imul(seed ^ path.charCodeAt(i), 16777619);
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 2147483648 - 1;
  };
}

export function mapDates(file: FoundMap, now = Date.now()) {
  const valid = (time: number) => (time > 0 && time <= now ? time : undefined);
  const created = valid(Date.parse(file.createdAt ?? ''));
  const updated = valid(Date.parse(file.updatedAt ?? '')) ?? valid(file.modified);
  const birth = valid(file.birthtime ?? 0);
  // A copied file can be younger than the content it contains.
  const useBirth = birth && (!updated || birth <= updated);
  return {
    created: created ?? (useBirth ? birth : updated),
    source: created ? 'document' : useBirth ? 'file' : updated ? 'estimate' : 'unknown',
    updated: created && updated && updated < created ? undefined : updated,
  };
}

const spectrum = [
  [70, 164, 255],
  [124, 226, 255],
  [244, 248, 255],
  [255, 212, 110],
  [255, 133, 65],
  [255, 63, 91],
];
function temperature(days: number, nodes = 0) {
  // Mass slows cooling slightly, without making a dormant giant look new.
  const mass = Math.min(1, Math.log1p(Math.max(0, nodes)) / Math.log1p(1000));
  const t = Math.min(1, Math.log1p(days / (1 + mass)) / Math.log1p(1825)) * 5;
  const i = Math.min(4, Math.floor(t));
  const rgb = spectrum[i].map((v, j) => Math.round(v + (spectrum[i + 1][j] - v) * (t - i)));
  return 'rgb(' + rgb.join(',') + ')';
}

function folderGap(a: string, b: string) {
  if (a === b) return 0;
  const left = a.split('/'),
    right = b.split('/');
  let common = 0;
  while (common < left.length && left[common] === right[common]) common++;
  return Math.min(5, left.length + right.length - 2 * common);
}

// Keep one time reference across all batches of a scan.
export function createDiscoveryLayout(now = Date.now()) {
  return (files: FoundMap[]): DiscoveryStar[] => {
    const stars = files.map((file) => {
      const dates = mapDates(file, now);
      const radius = dates.created ? ageRadius((now - dates.created) / day) : 0.56;
      const glow = dates.updated ? temperature((now - dates.updated) / day, file.nodes) : '#aab7ca';
      return {
        file,
        folder: folderOf(file.path),
        glow,
        radius,
        updated: dates.updated ?? 0,
        alpha: false,
        x: 0,
        y: 0,
      };
    });
    const ordered = [...stars].sort((a, b) =>
      a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : a.file.path.localeCompare(b.file.path),
    );
    const gaps = ordered.map(
      (s, i) => 1 + folderGap(s.folder, ordered[(i + 1) % ordered.length].folder),
    );
    const unit = (2 * Math.PI) / gaps.reduce((sum, gap) => sum + gap, 0);
    // One alpha per multi-map folder. Path order resolves exact ties.
    for (let start = 0; start < ordered.length; ) {
      let end = start + 1;
      let leader = ordered[start];
      while (end < ordered.length && ordered[end].folder === leader.folder) {
        const next = ordered[end++];
        const mass = (next.file.nodes ?? 0) - (leader.file.nodes ?? 0);
        if (mass > 0 || (mass === 0 && next.updated > leader.updated)) leader = next;
      }
      leader.alpha = end > start + 1;
      start = end;
    }

    let cursor = 0;
    ordered.forEach((star, i) => {
      const angle = (cursor + 0.5) * unit;
      cursor += gaps[i];
      const random = scatter(star.file.path);
      const spread = Math.min(0.13, star.radius * 0.33);
      // Keep each star in its angular slot. Try nearby positions until the
      // projected disc clears its neighbours, including across the seam.
      const clearance = Math.min(46, 340 / Math.sqrt(ordered.length));
      const neighbours = Math.min(i, i + 12 >= ordered.length ? 24 : 12);
      let best = -1;
      for (let attempt = 0; attempt < 16; attempt++) {
        const theta = angle + random() * Math.min(0.12, unit * 0.4);
        const a = theta + 0.12 * Math.sin(2 * theta);
        const radius = star.radius + random() * spread;
        const x = 50 + 44 * radius * Math.cos(a);
        const y = 50 + 41 * radius * Math.sin(a);
        let distance = Infinity;
        for (let j = 0; j < neighbours; j++) {
          // The previous twelve slots and the first twelve around the seam.
          const index = j < 12 ? i - j - 1 : j - 12;
          const other = ordered[index];
          distance = Math.min(distance, ((x - other.x) * 10) ** 2 + ((y - other.y) * 6.4) ** 2);
        }
        if (distance > best) {
          star.x = x;
          star.y = y;
          best = distance;
        }
        if (best >= clearance ** 2) break;
      }
    });
    return stars;
  };
}
