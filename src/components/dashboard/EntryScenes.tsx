// SPDX-License-Identifier: MIT
import { TrustArt, type TrustClock } from './TrustScene';
import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Plus, X } from 'lucide-react';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { entryChoices } from './EntryStudy';
import './entryScenes.css';

export function Seed() {
  const id = useId();
  return (
    <svg className="entry-art" viewBox="0 0 300 216" aria-hidden="true">
      <defs>
        <radialGradient id={id}>
          <stop stopColor="#caffeb" />
          <stop offset=".2" stopColor="#71ffd6" stopOpacity=".52" />
          <stop offset="1" stopColor="#00eebc" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id + '-night'}>
          <stop stopColor="#010610" stopOpacity=".94" />
          <stop offset="1" stopColor="#010610" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="150" cy="108" r="128" fill={`url(#${id}-night)`} />
      <circle cx="150" cy="108" r="30" fill={`url(#${id})`} opacity=".64" />
      <circle className="entry-seed" cx="150" cy="108" r="7" fill="#d2fff1" />
    </svg>
  );
}

const firstPairReady = 2.9;
const shakeStart = firstPairReady + 1;
const driftStart = shakeStart + 0.6;
const secondPairReady = driftStart + 4;
const linkStart = secondPairReady + 1;
const clusterDuration = linkStart + 1.6;
function phase(t: number, start: number, end: number) {
  const u = Math.min(1, Math.max(0, (t - start) / (end - start)));
  return u * u * (3 - 2 * u);
}

function Constellation({ playing }: { playing: boolean }) {
  const [time, setTime] = useState(0);
  useEffect(() => {
    if (!playing) {
      const reset = setTimeout(() => setTime(0), 300);
      return () => clearTimeout(reset);
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setTime(clusterDuration);
      return;
    }
    const start = performance.now();
    let frame = 0;
    function advance() {
      const t = Math.min(clusterDuration, (performance.now() - start) / 1000);
      setTime(t);
      if (t < clusterDuration) frame = requestAnimationFrame(advance);
    }
    advance();
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const approach = phase(time, 0, 2.5);
  // A short, damped sideways shake moves the whole pair together.
  const beat = Math.max(
    0,
    Math.min(1, (time - shakeStart) / (driftStart - shakeStart)),
  );
  const shake = 5 * Math.sin(beat * 4 * Math.PI) * (1 - beat) ** 2;
  const drift = phase(time, driftStart, driftStart + 3.5);
  const x = 148 + 56 * approach - 94 * drift + shake;
  const y = 157 - 28 * approach + 2 * drift + 25 * Math.sin(Math.PI * drift);
  const cityX = 231 + shake;
  const city =
    phase(time, 1.6, firstPairReady) *
    (1 - phase(time, driftStart, driftStart + 1.05));
  const melody = phase(time, secondPairReady - 1.5, secondPairReady);
  const glow =
    phase(time, secondPairReady, secondPairReady + 0.22) *
    (1 - phase(time, secondPairReady + 0.45, linkStart));
  const link = phase(time, linkStart, clusterDuration);

  // Fit the envelope to the moving pair along its shared axis.
  function cluster(
    ax: number,
    ay: number,
    color: string,
    amount: number,
    light = 0,
  ) {
    const angle = (Math.atan2(y - ay, x - ax) * 180) / Math.PI;
    return (
      <ellipse
        transform={`translate(${(ax + x) / 2} ${(ay + y) / 2}) rotate(${angle})`}
        rx={Math.hypot(x - ax, y - ay) / 2 + 34}
        ry={40}
        stroke={color}
        strokeOpacity={0.72 + 0.28 * light}
        style={{
          filter: light ? `drop-shadow(0 0 ${7 * light}px #b6a3ff)` : undefined,
        }}
        fill={color}
        fillOpacity={0.08 + 0.22 * light}
        opacity={amount}
        strokeWidth={1.3 + 1.1 * light}
      />
    );
  }
  return (
    <svg
      className="entry-art"
      viewBox="0 0 300 216"
      aria-hidden="true"
      data-complete={playing && link === 1}
    >
      <g className="entry-clusters">
        {cluster(cityX, 74, '#86dfff', city)}
        {cluster(83, 65, '#beb4ff', melody, glow)}
        <path
          d="M209 74 C169 74 151 46 105 65"
          stroke="#acbcff"
          strokeWidth="1.5"
          fill="none"
          pathLength="1"
          strokeDasharray="1"
          strokeDashoffset={1 - link}
          opacity={link > 0 ? 1 : 0}
        />
      </g>
      {[
        {
          cx: 83,
          cy: 65,
          color: '#b5a7ff',
          icon: 'M-4 6V-8L9-11V3 M-4-3L9-6 M-4 6a4 3 0 1 1-8 0a4 3 0 1 1 8 0 M9 3a4 3 0 1 1-8 0a4 3 0 1 1 8 0',
        },
        {
          cx: cityX,
          restX: 231,
          cy: 74,
          color: '#86dfff',
          icon: 'M-12 10H12 M-10 10V-3H-3 M-3 10V-11H5V10 M5-5H10V10 M1-7v1 M1-2v1 M1 3v1 M-7 1v1 M-7 6v1',
        },
        {
          cx: x,
          cy: y,
          restX: 148,
          restY: 157,
          color: '#7defdf',
          icon: 'M-11-5q3-4 7 0t8 0t7 0 M-11 1q3-4 7 0t8 0t7 0 M-11 7q3-4 7 0t8 0t7 0',
        },
      ].map(({ cx, cy, color, icon, restX = cx, restY = cy }) => (
        <g
          key={color}
          className="entry-orb"
          style={{
            transform: `translate(${playing ? cx : restX}px, ${playing ? cy : restY}px)`,
          }}
          stroke={color}
        >
          <circle r="22" fill={color} fillOpacity=".12" strokeOpacity=".82" />
          <path
            d={icon}
            fill="none"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ))}
    </svg>
  );
}

export function EntryScenes({
  begin,
}: {
  begin: (index: number, clock?: TrustClock) => void;
}) {
  const { t } = useLanguage();
  const [hover, setHover] = useState(-1);
  const [focus, setFocus] = useState(-1);
  const active = hover < 0 ? focus : hover;
  const [clock, setClock] = useState<TrustClock | null>(null);
  useEffect(() => {
    setClock(
      active === 2
        ? { start: performance.now(), seed: Math.floor(Math.random() * 1000) }
        : null,
    );
  }, [active]);
  return (
    <div className="entry-scenes">
      {[entryChoices.seed, entryChoices.objects, entryChoices.pause].map((label, i) => (
        <button
          type="button"
          key={label}
          className="entry-scene"
          data-playing={active === i}
          aria-label={t(label)}
          onPointerEnter={(e) => {
            if (e.pointerType !== 'touch') setHover(i);
          }}
          onPointerLeave={() => setHover(-1)}
          onFocus={(e) => {
            if (e.currentTarget.matches(':focus-visible')) setFocus(i);
          }}
          onBlur={() => setFocus(-1)}
          onClick={(event) => {
            if (
              event.detail &&
              window.matchMedia?.('(hover: none)').matches &&
              focus !== i
            ) {
              setFocus(i);
              return;
            }
            begin(i, clock ?? undefined);
          }}
        >
          {i === 0 ? (
            <Seed />
          ) : i === 1 ? (
            <Constellation playing={active === 1} />
          ) : (
            <TrustArt clock={clock} />
          )}
          <span className="entry-title">{t(label)}</span>
          <span className="entry-begin">
            <ArrowRight aria-hidden="true" />
          </span>
        </button>
      ))}
    </div>
  );
}

type Branch = {
  side?: 'left' | 'right';
  name: string;
  color: string;
  caption: string;
  observation: string;
};
export function SeedSpace({
  active,
  exit,
  grow,
  record,
}: {
  active: boolean;
  exit: () => void;
  grow: (
    title: string,
    branches: Branch[],
    projection: string,
  ) => Promise<void>;
  record: (kind: 'content' | 'act' | 'created') => void;
}) {
  const { t } = useLanguage();
  const [title, setTitle] = useState('');
  const [left, setLeft] = useState<boolean | null>(null);
  const [branch, setBranch] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const leaf = useRef<HTMLInputElement>(null);
  const start = useRef<number | null>(null);
  const [delta, setDelta] = useState(0);
  const add = (side: boolean) => {
    setLeft(side);
    record('act');
    requestAnimationFrame(() => leaf.current?.focus());
  };
  const edit = (value: string, child = false) => {
    if (value.trim()) record('content');
    (child ? setBranch : setTitle)(value);
  };
  if (!active) return null;
  return (
    <form
      className="seed-space"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing && !saving) {
          e.stopPropagation();
          exit();
        }
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (saving) return;
        if (!title.trim()) {
          field.current?.focus();
          return;
        }
        setSaving(true);
        setFailed(false);
        record('act');
        try {
          await grow(
            title.trim(),
            branch.trim()
              ? [
                  {
                    side: left ? 'left' : 'right',
                    name: branch.trim(),
                    caption: '',
                    observation: '',
                    color: '#1eb9a1',
                  },
                ]
              : [],
            '',
          );
          record('created');
        } catch {
          setFailed(true);
        } finally {
          setSaving(false);
        }
      }}
    >
      <button
        className="seed-exit"
        disabled={saving}
        type="button"
        onClick={exit}
      >
        <ArrowLeft />{t('К началу')}
      </button>
      <div className="seed-orbit" data-left={left ?? undefined}>
        <div className="seed-center">
          <button
            type="button"
            aria-label={t('Потянуть ветку или назвать зерно')}
            autoFocus
            className="seed-handle"
            onPointerDown={(e) => {
              start.current = e.clientX;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (start.current !== null)
                setDelta(
                  Math.max(-140, Math.min(140, e.clientX - start.current)),
                );
            }}
            onPointerCancel={() => {
              start.current = null;
              setDelta(0);
            }}
            onPointerUp={(e) => {
              const x = e.clientX - (start.current ?? e.clientX);
              start.current = null;
              setDelta(0);
              if (Math.abs(x) > 28) add(x < 0);
              else {
                record('act');
                field.current?.focus();
              }
            }}
            onClick={(e) => {
              if (!e.detail) {
                record('act');
                field.current?.focus();
              }
            }}
          >
            <Seed />
            {delta !== 0 && (
              <i
                style={{
                  width: Math.abs(delta),
                  transform: delta < 0 ? 'rotate(180deg)' : '',
                }}
              />
            )}
          </button>
          <input
            ref={field}
            aria-label={t('Зерно')}
            placeholder={t('Слово или фраза…')}
            value={title}
            maxLength={160}
            onChange={(e) => edit(e.target.value)}
          />
        </div>
        {left !== null && (
          <div className="seed-child">
            <input
              ref={leaf}
              aria-label={t('Ветка')}
              placeholder={t('Ветка…')}
              value={branch}
              maxLength={160}
              onChange={(e) => edit(e.target.value, true)}
            />
            <button
              type="button"
              aria-label={t('Убрать ветку')}
              onClick={() => {
                setLeft(null);
                setBranch('');
                field.current?.focus();
              }}
            >
              <X />
            </button>
          </div>
        )}
      </div>
      <div className="seed-bottom">
        {left === null && (
          <button type="button" onClick={() => add(false)}>
            <Plus />
            {t('Ветка')}
          </button>
        )}
        {title.trim() && (
          <button className="seed-save" disabled={saving}>
            {t('На карту')} <ArrowRight />
          </button>
        )}
      </div>
      {failed && (
        <p role="alert">{t('Не удалось сохранить карту. Текст остался здесь.')}</p>
      )}
    </form>
  );
}
