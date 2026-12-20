// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef } from 'react';
import { selectionPainter } from './discoverySelection';
import type { DiscoveryStar } from './discoveryLayout';

type Orbit = { angle: number; radius: number };
const turn = Math.PI * 2;
export function useDiscoveryMotion(
  stars: DiscoveryStar[],
  busy: boolean,
  chosen: DiscoveryStar | undefined,
  pin: unknown,
) {
  const field = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, Orbit>());
  const incline = useRef(0);
  const paint = useRef<ReturnType<typeof selectionPainter> | undefined>(undefined);
  useLayoutEffect(() => {
    const el = field.current!;
    paint.current = chosen ? selectionPainter(el, stars, chosen) : undefined;
    const refresh = () => paint.current?.(el.clientWidth, el.clientHeight);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(refresh) : undefined;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [chosen, stars, busy]);
  useLayoutEffect(() => {
    const el = field.current!;
    const reduced =
      typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const buttons = el.querySelectorAll<HTMLElement>('.found-star');
    const previous = positions.current;
    const current = new Map<string, Orbit>();
    positions.current = current;
    const tracks = stars.map(({ file, x, y }, i) => {
      const dx = (x - 50) / 44,
        dy = (y - 50) / 41;
      const angle = Math.atan2(dy, dx),
        radius = Math.hypot(dx, dy);
      const start = previous.get(file.path) ?? { angle: angle - 2.1, radius: 0 };
      const delta = angle - start.angle;
      const arc = delta - turn * Math.round(delta / turn);
      const pose = { ...start };
      current.set(file.path, pose);
      return { start, pose, arc, radius, node: buttons[i] };
    });
    const initial = busy ? 1 : incline.current,
      goal = busy ? 1 : 0;
    let frame = 0;
    const begin = performance.now();
    const draw = (time: number) => {
      const t = reduced ? 1 : Math.min(1, (time - begin) / (busy ? 900 : 1150));
      const ease = 1 - (1 - t) ** 3;
      const tilt = (incline.current = initial + (goal - initial) * t * t * (3 - 2 * t));
      const angle = ((-16 * Math.PI) / 180) * tilt;
      const c = Math.cos(angle),
        s = Math.sin(angle);
      const width = el.clientWidth,
        height = el.clientHeight;
      const aspect = width / (height || 1) || 1;
      const rx = Math.min(44, 44 / Math.max(1, Math.hypot(aspect * s, 0.52 * tilt)));
      const ry = 41 * (1 - tilt) + rx * aspect * 0.245 * tilt;

      for (const { start, pose, arc, radius, node } of tracks) {
        pose.angle = start.angle + arc * ease;
        // Reserve the core during the scan, then open the inner orbits as it fades.
        const target = radius + tilt * Math.max(0, 0.49 - radius);
        pose.radius = start.radius + (target - start.radius) * ease;

        const u = rx * pose.radius * Math.cos(pose.angle),
          v = ry * pose.radius * Math.sin(pose.angle);
        const x = 50 + u * c - (v * s) / aspect,
          y = 50 + u * s * aspect + v * c;
        node.style.setProperty('--orbit-x', x + '%');
        node.style.setProperty('--orbit-y', y + '%');
      }
      paint.current?.(width, height);
      if (t < 1) frame = requestAnimationFrame(draw);
    };
    draw(begin);
    return () => {
      if (frame) cancelAnimationFrame(frame);
    };
  }, [stars, busy]);
  useLayoutEffect(() => {
    const el = field.current!;
    paint.current?.(el.clientWidth, el.clientHeight);
  }, [chosen, pin]);
  return field;
}
