// SPDX-License-Identifier: MIT
import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import { useLanguage } from '../../core/model/interfaceLanguage';

export const concepts = [
  { name: 'Взаимность', x: 220, y: 32, w: 154 },
  { name: 'Безопасность', x: 365, y: 140, w: 146 },
  { name: 'Предсказуемость', x: 220, y: 248, w: 194 },
  { name: 'Уязвимость', x: 75, y: 140, w: 140 },
];
const ease = (t: number, a: number, b: number) => {
  const f = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return f * f * (3 - 2 * f);
};
const mix = (a: number, b: number, u: number) => a + (b - a) * u;
const noise = (i: number) => {
  const v = Math.sin(i * 41.736 + 1) * 43758.54;
  return v - Math.floor(v);
};

const duration = 15;
const linksComplete = 14;
const reveal = 14.25;
const accumulation = 5;
const still = 7;
const insight = 9;
const crystallization = 10;

// A single directed search per neighbouring pair. Two searches break up
// locally before the surviving threads start moving towards the centre.
export function trustMaterial(seed: number) {
  return concepts.map((_, k) => {
    const order = (k + seed) % 4;
    const reverse = noise(seed + 31 * k) > 0.5;
    const a = reverse ? (k + 1) % 4 : k;
    const b = reverse ? k : (k + 1) % 4;
    const incomplete = order === 0 || order === 2;
    const start = order * 0.92 + noise(seed + k) * 0.18;
    const reach = incomplete ? 0.54 + 0.18 * noise(seed + k * 7) : 1;
    const release = incomplete
      ? start + 1.42
      : accumulation + 0.35 * noise(seed + 13 * k);
    const p = concepts[a],
      q = concepts[b];
    const sx = Math.sign(p.x - 220) * (145 - p.w / 2),
      sy = Math.sign(p.y - 140) * 87;
    const tx = Math.sign(q.x - 220) * (145 - q.w / 2),
      ty = Math.sign(q.y - 140) * 87;
    // Search direction varies, but the final spoke always belongs to concept k.
    const targetX = reverse ? tx : sx;
    const targetY = reverse ? ty : sy;
    const arc = 10 + noise(seed + 3 * k) * 13;
    const points = Array.from({ length: 160 }, (_, i) => {
      const n = k * 160 + i;
      const u = i / 159;
      // Each original grain has both a local resting place and a final target.
      const v = u * reach;
      const bow = Math.sin(v * Math.PI) * arc;
      const px = mix(sx, tx, v) + Math.sign(sx + tx) * bow;
      const py = mix(sy, ty, v) + Math.sign(sy + ty) * bow;
      const angle = n * 2.399963;
      const scatter = 5 + noise(n + 7) * 21;
      const r = 10 + noise(n + 12) * 57;
      const ring = i % 5 < 3;
      const theta =
        (2 * Math.PI * (k * 96 + Math.floor(i / 5) * 3 + (i % 5))) / 384;
      const end =
        46 +
        ((Math.floor(i / 5) * 2 + (i % 5) - 3) / 63) *
          (Math.hypot(targetX, targetY) - 46);
      return {
        u,
        px,
        py,
        dx: mix(px, (sx + tx) * 0.5, 0.36) + Math.cos(angle) * scatter,
        dy: mix(py, (sy + ty) * 0.5, 0.36) + Math.sin(angle) * scatter,
        hx: Math.cos(angle) * r + px * 0.24,
        hy: Math.sin(angle) * r + py * 0.24,
        fx: ring ? 46 * Math.cos(theta) : Math.sign(targetX) * end,
        fy: ring ? 46 * Math.sin(theta) : Math.sign(targetY) * end,
        delay: noise(n) * 0.24,
        ring,
      };
    });
    return {
      a,
      b,
      sx,
      sy,
      tx,
      ty,
      arc,
      start,
      release,
      incomplete,
      reach,
      points,
    };
  });
}

type Material = ReturnType<typeof trustMaterial>;
export function trustFrame(material: Material, t: number) {
  const paths = ['', '', ''];
  const collapse = ease(t, insight, 9.72);
  for (const {
    points,
    start,
    release,
    incomplete,
    sx,
    sy,
    tx,
    ty,
    arc,
    reach,
  } of material) {
    if (t <= start) continue;
    const progress = ease(t, start, start + (incomplete ? 1.23 : 1.83));
    for (const p of points) {
      const spread = incomplete
        ? ease(t, release + p.delay, release + 0.91)
        : 0;
      const drift = ease(
        t,
        (incomplete ? accumulation : release) + p.delay,
        still,
      );
      const crystal = ease(
        t,
        crystallization + p.delay * 3,
        p.ring ? 13.25 : linksComplete,
      );
      const v = p.u * reach * progress;
      const bow = Math.sin(v * Math.PI) * arc;
      const x0 =
        progress === 1 ? p.px : mix(sx, tx, v) + Math.sign(sx + tx) * bow;
      const y0 =
        progress === 1 ? p.py : mix(sy, ty, v) + Math.sign(sy + ty) * bow;
      const coordinate = (edge: number, dust: number, h: number, f: number) =>
        mix(
          mix(mix(edge, dust, spread), h, drift) * (1 - collapse),
          f,
          crystal,
        );
      const x = coordinate(x0, p.dx, p.hx, p.fx),
        y = coordinate(y0, p.dy, p.hy, p.fy);
      const pulse = Math.abs(p.u - (t - start - 0.86) * 0.87) < 0.04;
      const bucket =
        t >= crystallization
          ? p.ring
            ? 1
            : 0
          : spread > 0 || drift > 0
            ? p.delay < 0.055
              ? 2
              : 0
            : pulse
              ? 2
              : 0;
      paths[bucket] += 'M' + x.toFixed(2) + ' ' + y.toFixed(2) + 'h.01';
    }
  }
  return paths;
}

export type TrustClock = { start: number; seed: number };
export function TrustArt({
  clock,
  expanded = false,
}: {
  clock: TrustClock | null;
  expanded?: boolean;
}) {
  const { t: tr } = useLanguage();
  const id = useId();
  const [time, setTime] = useState(0);
  const grains = useRef<SVGGElement>(null);
  useEffect(() => {
    if (!clock) {
      setTime(0);
      return;
    }
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const material = trustMaterial(clock.seed);
    let frame = 0;
    function draw() {
      const t = motion?.matches
        ? duration
        : Math.min(duration, (performance.now() - clock!.start) / 1000);
      trustFrame(material, t).forEach((d, i) =>
        grains.current?.children[i].setAttribute('d', d),
      );
      setTime(t);
      if (t < duration) frame = requestAnimationFrame(draw);
    }
    draw();
    return () => cancelAnimationFrame(frame);
  }, [clock]);
  const t = clock ? time : 0;
  const flash = ease(t, 9.57, 9.76) * (1 - ease(t, 9.76, 10.56));
  const wave = ease(t, 9.72, 10.95);
  return (
    <svg
      className="entry-art trust-art"
      data-complete={t === duration}
      viewBox="0 0 440 280"
      aria-hidden={!expanded}
      role="img"
      aria-label={
        concepts.map((c) => tr(c.name)).join(', ') +
        (t >= reveal ? ` — ${tr('Доверие')}` : '')
      }
    >
      <defs>
        <radialGradient id={id}>
          <stop stopColor="#fff" />
          <stop offset=".22" stopColor="#ddc7ff" stopOpacity=".85" />
          <stop offset=".63" stopColor="#9253ff" stopOpacity=".35" />
          <stop offset="1" stopColor="#7944ff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g transform="translate(220 140)">
        {clock && (
          <g ref={grains} fill="none" strokeLinecap="round">
            <path
              stroke="#c6b6ff"
              strokeWidth={
                1.45 + 0.48 * ease(t, crystallization, linksComplete)
              }
              opacity={
                0.74 -
                0.31 * ease(t, accumulation, still) +
                0.39 * ease(t, crystallization, linksComplete)
              }
            />
            <path stroke="#af7aff" strokeWidth="3.2" />
            <path
              stroke="#fffaff"
              strokeWidth="2.3"
              style={{ filter: 'drop-shadow(0 0 3px #c490ff)' }}
            />
          </g>
        )}
        {t > 9.57 && (
          <>
            <circle r={92 + wave * 28} fill={`url(#${id})`} opacity={flash} />
            <circle
              r={wave * 130}
              stroke="#dfccff"
              strokeWidth="1.3"
              fill="none"
              opacity={(1 - wave) * 0.75}
            />
            <circle
              r={45 * ease(t, crystallization, 13.25)}
              fill="#934aff"
              opacity=".18"
            />
            {t >= reveal && (
              <text
                y="5"
                fontSize="15"
                fontWeight="650"
                textAnchor="middle"
                fill="#fff"
                opacity={ease(t, reveal, duration)}
              >
                {tr('ДОВЕРИЕ')}
              </text>
            )}
          </>
        )}
      </g>
      <g
        opacity={
          1 -
          0.56 * ease(t, accumulation, still) +
          0.38 * ease(t, 11, linksComplete)
        }
      >
        {concepts.map(({ x, y, w, name }, i) => (
          <g key={name} transform={`translate(${x} ${y})`}>
            <g
              className={clock ? '' : 'trust-idle'}
              style={{ animationDelay: -i * 1.5 + 's' }}
            >
              <rect
                x={-w / 2}
                y="-21"
                width={w}
                height="42"
                rx="16"
                fill="#10192b"
                stroke="#bfafff"
                strokeOpacity=".55"
              />
              <text
                fill="#f4efff"
                textAnchor="middle"
                fontSize="16"
                fontWeight="500"
                y="5"
              >
                {tr(name)}
              </text>
            </g>
          </g>
        ))}
      </g>
    </svg>
  );
}

export function TrustSpace({
  initial,
  exit,
  grow,
  replay,
}: {
  initial: TrustClock;
  exit: () => void;
  grow: () => Promise<void>;
  replay: () => void;
}) {
  const { t } = useLanguage();
  const [clock, setClock] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const delay = window.matchMedia?.('(prefers-reduced-motion: reduce)')
      .matches
      ? 0
      : Math.max(0, clock.start + duration * 1000 - performance.now());
    const timer = setTimeout(() => setReady(true), delay);
    return () => clearTimeout(timer);
  }, [clock]);
  return (
    <div className="trust-space">
      <button autoFocus onClick={exit}>
        <ArrowLeft />{t('К началу')}
      </button>
      <TrustArt clock={clock} expanded />
      <div className="trust-tools">
        <button
          disabled={saving}
          onClick={() => {
            replay();
            setReady(false);
            setClock({ start: performance.now(), seed: clock.seed + 1 });
          }}
        >
          <RotateCcw />
          {t('Ещё раз')}
        </button>
        {ready && (
          <button
            className="seed-save"
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              setError(false);
              try {
                await grow();
              } catch {
                setError(true);
                setSaving(false);
              }
            }}
          >
            {t('На карту')} <ArrowRight />
          </button>
        )}
      </div>
      {error && (
        <p role="alert">{t('Не удалось создать карту. Попробуйте ещё раз.')}</p>
      )}
    </div>
  );
}
