// SPDX-License-Identifier: MIT
import type { DiscoveryStar } from './discoveryLayout';

type Point = { x: number; y: number };

// Prim's tree uses the resting layout. Keep the same edges throughout the
// camera move, even when the tilted view briefly brings other stars closer.
export function copyTree(stars: DiscoveryStar[], selected: DiscoveryStar) {
  const copies = stars.filter((s) => s !== selected && s.file.hash === selected.file.hash);
  const edges: [DiscoveryStar, DiscoveryStar][] = [];
  let from = selected;
  const remaining = copies.map((star) => ({ star, parent: selected, distance: Infinity }));
  while (remaining.length) {
    let nearest = 0;
    for (const [i, item] of remaining.entries()) {
      const d = ((item.star.x - from.x) * 1.9) ** 2 + (item.star.y - from.y) ** 2;
      if (d < item.distance) {
        item.distance = d;
        item.parent = from;
      }
      if (item.distance < remaining[nearest].distance) nearest = i;
    }
    const [next] = remaining.splice(nearest, 1);
    edges.push([next.parent, next.star]);
    from = next.star;
  }
  return edges;
}

// Offset the convex hull by a constant pixel radius. Circular joins also
// cover the single-star and two-star cases without a rectangular fallback.
export function clusterOutline(points: Point[], radius: number) {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: Point[]) => {
    const chain: Point[] = [];
    for (const p of list) {
      while (chain.length > 1) {
        const a = chain[chain.length - 2],
          b = chain[chain.length - 1];
        if ((b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x)) break;
        chain.pop();
      }
      chain.push(p);
    }
    return chain.slice(0, -1);
  };
  if (!points.length) return '';
  const hull = [...half(sorted), ...half(sorted.reverse())];
  if (
    hull.length < 2 ||
    (hull.length === 2 && hull[0].x === hull[1].x && hull[0].y === hull[1].y)
  ) {
    const { x, y } = points[0];
    return `M${x - radius} ${y}a${radius} ${radius} 0 1 1 ${2 * radius} 0a${radius} ${radius} 0 1 1 ${-2 * radius} 0Z`;
  }
  const offsets = hull.map((p, i) => {
    const q = hull[(i + 1) % hull.length],
      dx = q.x - p.x,
      dy = q.y - p.y;
    const scale = radius / Math.hypot(dx, dy);
    return { x: dy * scale, y: -dx * scale };
  });
  return (
    hull
      .map((p, i) => {
        const before = offsets[(i + hull.length - 1) % hull.length],
          after = offsets[i];
        return `${i ? 'L' : 'M'}${p.x + before.x} ${p.y + before.y} A${radius} ${radius} 0 0 1 ${p.x + after.x} ${p.y + after.y}`;
      })
      .join('') + 'Z'
  );
}

export function selectionPainter(
  field: HTMLElement,
  stars: DiscoveryStar[],
  selected: DiscoveryStar,
) {
  const boundary = field.querySelector<SVGPathElement>('.cluster-outline')!;
  const links = field.querySelector<SVGPathElement>('.copy-links')!;
  const caption = field.querySelector<HTMLElement>('.found-caption')!;
  const buttons = field.querySelectorAll<HTMLElement>('.found-star');
  const nodes = new Map(stars.map((star, i) => [star, buttons[i]]));
  const folders = new Map<string, DiscoveryStar[]>();
  for (const star of stars) {
    if (!folders.has(star.folder)) folders.set(star.folder, []);
    folders.get(star.folder)!.push(star);
  }
  const contours = Array.from(field.querySelectorAll<SVGPathElement>('.folder-contour'),
    path => ({ path, stars: folders.get(path.dataset.folder!)! }));
  const members = stars.filter((s) => s.folder === selected.folder);
  const edges = copyTree(stars, selected);
  const pad =
    9 +
    members.reduce(
      (max, s) =>
        Math.max(max, parseFloat(nodes.get(s)!.style.getPropertyValue('--star-diameter'))),
      0,
    ) /
      2;
  return (width: number, height: number) => {
    const point = (star: DiscoveryStar) => {
      const node = nodes.get(star)!;
      const pinned = node.dataset.pinned === 'true';
      const x = parseFloat(pinned ? node.style.left : node.style.getPropertyValue('--orbit-x'));
      const y = parseFloat(pinned ? node.style.top : node.style.getPropertyValue('--orbit-y'));
      return { x: (x * width) / 100, y: (y * height) / 100 };
    };
    for (const group of contours)
      group.path.setAttribute('d', clusterOutline(group.stars.map(point), 10));
    const points = members.map(point);
    boundary.setAttribute('d', clusterOutline(points, pad));
    links.setAttribute(
      'd',
      edges
        .map(([a, b]) => {
          const p = point(a),
            q = point(b);
          return `M${p.x} ${p.y}L${q.x} ${q.y}`;
        })
        .join(''),
    );
    const anchor = point(selected);
    const upper = points.reduce((a, b) => (a.y < b.y ? a : b));
    const lower = points.reduce((a, b) => (a.y > b.y ? a : b));
    const above = upper.y > pad + 34 && (anchor.y < height / 2 || lower.y > height - pad - 34);
    const edge = above ? upper : lower;
    caption.style.left = Math.min(width * 0.79, Math.max(width * 0.21, edge.x)) + 'px';
    caption.style.top =
      Math.max(
        above ? 30 : 0,
        Math.min(height - (above ? 0 : 30), edge.y + (above ? -1 : 1) * (pad + 5)),
      ) + 'px';
    caption.dataset.above = String(above);
  };
}
