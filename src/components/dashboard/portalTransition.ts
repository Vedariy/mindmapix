// SPDX-License-Identifier: MIT
// Keep a non-interactive copy over the router swap until the canvas has fitted
// its viewport. Only the stars and topics travel, never the user's controls.
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function center(el: Element) {
  const rect = el.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

async function unfold(layer: HTMLElement) {
  // The initial document viewport is at (0,0) until fitToViewport commits.
  for (let i = 0; i < 12 && layer.isConnected; i++) {
    if (document.querySelector('.canvas-stage [data-map-center]')) break;
    await frame();
  }
  if (!layer.isConnected) return;
  const canvas = document.querySelector('.editor-shell .canvas-stage');
  const target = canvas?.querySelector('[data-map-center]');
  const star = layer.querySelector<HTMLElement>('.thought-sprout');
  const field = layer.querySelector<HTMLElement>('.thought-field');
  if (!canvas || !target || !star || !field) {
    await layer.animate([{ opacity: 1 }, { opacity: 0 }], 260).finished;
    return;
  }
  const bounds = field.getBoundingClientRect();
  const scale = 600 / bounds.width;
  const start = center(star);
  const end = center(target);
  const topics = Array.from(canvas.querySelectorAll('[data-root-topic]'));
  const lines = Array.from(layer.querySelectorAll<SVGPathElement>('[data-incoming]'));
  const branches = Array.from(layer.querySelectorAll<HTMLElement>('[data-topic]')).flatMap(
    (point) => {
      const link = lines.find((path) => path.dataset.incoming === point.dataset.topic);
      const branch = topics.find(
        (el) => link && el.getAttribute('data-root-topic') === String(lines.indexOf(link)),
      );
      if (!link || !branch) {
        point.animate([{ opacity: getComputedStyle(point).opacity }, { opacity: 0 }], {
          duration: 240,
          fill: 'forwards',
        });
        return [];
      }
      return [{ point, link, from: center(point), to: center(branch) }];
    },
  );
  for (const el of layer.querySelectorAll(
    '.thought-header,.thought-footer,.thought-intro,.thought-example,.thought-threads,.uni-mini,[marker-mid]',
  )) {
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 360, fill: 'forwards' });
  }
  // The connector endpoints follow both moving nodes, even on narrow displays.
  const label = star.querySelector('span');
  const labelOffset = label ? start.y - center(label).y : 0;
  const began = performance.now();
  let t = 0;
  while (t < 1 && layer.isConnected) {
    t = Math.min(1, (performance.now() - began) / 900);
    const u = Math.min(1, t / 0.84);
    const p = u * u * (3 - 2 * u);
    const x = (end.x - start.x) * p;
    const y = (end.y - start.y) * p;
    star.style.translate = `${x}px ${y}px`;
    if (label) label.style.translate = `0 ${labelOffset * p}px`;
    star.style.setProperty('--star-opacity', String(1 - p * p));
    for (const { point, link, from, to } of branches) {
      const dx = (to.x - from.x) * p;
      const dy = (to.y - from.y) * p;
      point.style.translate = `${dx}px ${dy}px`;
      const a = (from.x + dx - bounds.left) * scale;
      const b = (from.y + dy - bounds.top) * scale;
      const c = 300 + x * scale;
      const d = 300 + y * scale;
      link.setAttribute(
        'd',
        `M${a} ${b} Q${(a + c) / 2 + (b - d) / 6} ${(b + d) / 2 - (a - c) / 6} ${c} ${d}`,
      );
    }
    layer.style.opacity = String(Math.min(1, (1 - t) / 0.48));
    await frame();
  }
}

export async function enterPortalMap(navigate: () => Promise<void>, mapId?: string) {
  const portal =
    document.querySelector<HTMLElement>(mapId ? '.universe' : '.thought-portal') ??
    document.querySelector<HTMLElement>('.thought-portal');
  if (!portal || !portal.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return navigate();
  }
  const layer = document.createElement('div');
  layer.className = 'thought-flight';
  layer.inert = true;
  layer.setAttribute('aria-hidden', 'true');
  const copy = portal.cloneNode(true) as HTMLElement;
  const { top, left, width, height } = portal.getBoundingClientRect();
  Object.assign(copy.style, {
    top: top + 'px',
    left: left + 'px',
    width: width + 'px',
    height: height + 'px',
  });
  layer.append(copy);
  document.body.append(layer);
  const timeout = window.setTimeout(() => layer.remove(), 3500);
  try {
    await navigate();
    await frame();
    if (!layer.isConnected) return;
    if (!mapId) return await unfold(layer);
    const source =
      copy.querySelector<HTMLElement>('.uni-new') ??
      Array.from(copy.querySelectorAll<HTMLElement>('[data-map-star]')).find(
        (el) => el.dataset.mapStar === mapId,
      );
    const target = document.querySelector('.canvas-stage [data-map-center]');
    if (source && target) {
      const start = center(source),
        end = center(target);
      source.animate(
        [
          { translate: '0 0' },
          { translate: `${end.x - start.x}px ${end.y - start.y}px`, scale: 1.5 },
        ],
        { duration: 480, easing: 'ease-in-out', fill: 'forwards' },
      );
    }
    await layer.animate([{ opacity: 1 }, { opacity: 0 }], 480).finished;
  } finally {
    window.clearTimeout(timeout);
    layer.remove();
  }
}
