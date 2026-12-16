// SPDX-License-Identifier: MIT
import { TrustArt, type TrustClock } from './TrustScene';
import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Plus, X } from 'lucide-react';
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
      </defs>
      <g className="entry-seed">
        <circle cx="150" cy="108" r="86" fill={`url(#${id})`} opacity=".25" />
        {Array.from({ length: 12 }, (_, i) => (
          <ellipse
            key={i}
            cx="150"
            cy="103"
            rx={32 + i * 1.6}
            ry={62 + i * 1.4}
            transform={`rotate(${i * 15 - 46} 150 108)`}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.12 + i * 0.012}
            strokeWidth=".6"
          />
        ))}
        <circle cx="150" cy="108" r="26" fill={`url(#${id})`} />
        <circle cx="150" cy="108" r="8" fill="#d2fff1" />
      </g>
    </svg>
  );
}

function Constellation({ playing }: { playing: boolean }) {
  const state = useRef({ x: 0, v: 0 });
  const [position, setPosition] = useState(0);
  useEffect(() => {
    const target = playing ? 1 : 0;
    const body = state.current;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      body.x = target;
      body.v = 0;
      setPosition(target);
      return;
    }
    let last = performance.now(),
      frame = 0;
    // Damped spring. Preserve velocity on a quick change of direction.
    function advance(now: number) {
      let dt = Math.min(0.06, (now - last) / 1000);
      last = now;
      while (dt > 0) {
        const h = Math.min(0.008, dt);
        body.v += ((target - body.x) * 6.4 - 3.65 * body.v) * h;
        body.x += body.v * h;
        dt -= h;
      }
      if (Math.abs(body.x - target) + Math.abs(body.v) < 0.001) {
        body.x = target;
        body.v = 0;
      } else frame = requestAnimationFrame(advance);
      setPosition(body.x);
    }
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  const d = 1 - position;
  const xs = [100 - 30 * d, 145 + 5 * d, 227 + 12 * d],
    ys = [74 - 10 * d, 118 + 33 * d, 83 - 6 * d];
  return (
    <svg className="entry-art" viewBox="0 0 300 216" aria-hidden="true">
      <path
        className="entry-contour"
        d="M48 84 C43 17 146 8 179 77 S188 191 120 172 Q54 149 48 84Z"
        fill="#907dff18"
        stroke="#beb4ff"
      />
      <path
        className="entry-threads"
        d={`M${xs[0]} ${ys[0]} Q138 ${77 + 30 * d} ${xs[1]} ${ys[1]} Q188 ${117 + 28 * d} ${xs[2]} ${ys[2]} Q160 ${25 - 20 * d} ${xs[0]} ${ys[0]}`}
        stroke="#b5a6ff"
        fill="none"
        pathLength="1"
      />
      {[
        [100, 74, 24, '#b5a7ff', 'Музыка'],
        [145, 118, 17, '#7defdf', 'Море'],
        [227, 83, 11, '#86dfff', 'Город'],
      ].map(([x, y, r, c, name], i) => (
        <g
          key={name}
          className="entry-orb"
          transform={`translate(${xs[i] - Number(x)} ${ys[i] - Number(y)})`}
          style={{ color: String(c) }}
        >
          <circle cx={x} cy={y} r={r} fill="currentColor" opacity=".13" />
          <circle
            cx={x}
            cy={y}
            r={r}
            fill="none"
            stroke="currentColor"
            opacity=".8"
          />
          <circle cx={x} cy={y} r="4" fill="currentColor" />
          <text
            x={x}
            y={Number(y) + Number(r) + 18}
            textAnchor="middle"
            fill="currentColor"
            fontSize="13"
          >
            {name}
          </text>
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
      {['Зерно', 'Связи', 'Парадокс'].map((label, i) => (
        <button
          type="button"
          key={String(label)}
          className="entry-scene"
          aria-label={'Начать · ' + label}
          onPointerEnter={(e) => {
            if (e.pointerType !== 'touch') setHover(i);
          }}
          onPointerLeave={() => setHover(-1)}
          onFocus={(e) => {
            if (e.currentTarget.matches(':focus-visible')) setFocus(i);
          }}
          onBlur={() => setFocus(-1)}
          onClick={() => begin(i, clock ?? undefined)}
        >
          {i === 0 ? (
            <Seed />
          ) : i === 1 ? (
            <Constellation playing={active === 1} />
          ) : (
            <TrustArt clock={clock} />
          )}
          <span className="entry-title">{String(label)}</span>
          <span className="entry-begin">
            Начать <ArrowRight />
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
        <ArrowLeft />К началу
      </button>
      <div className="seed-orbit" data-left={left ?? undefined}>
        <div className="seed-center">
          <button
            type="button"
            aria-label="Потянуть ветку или назвать зерно"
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
            aria-label="Зерно"
            placeholder="Слово или фраза…"
            value={title}
            maxLength={160}
            onChange={(e) => edit(e.target.value)}
          />
        </div>
        {left !== null && (
          <div className="seed-child">
            <input
              ref={leaf}
              aria-label="Ветка"
              placeholder="Ветка…"
              value={branch}
              maxLength={160}
              onChange={(e) => edit(e.target.value, true)}
            />
            <button
              type="button"
              aria-label="Убрать ветку"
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
            Ветка
          </button>
        )}
        {title.trim() && (
          <button className="seed-save" disabled={saving}>
            На карту <ArrowRight />
          </button>
        )}
      </div>
      {failed && (
        <p role="alert">Не удалось сохранить карту. Текст остался здесь.</p>
      )}
    </form>
  );
}
