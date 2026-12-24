// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Pause, Play, RotateCcw } from 'lucide-react';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { useNoteTools } from './NoteTools';
import { pebble } from './noteLayout';
import { countAt, progressAt, duration, maxNotes, phrase, shorePoints } from './shoreModel';
import './shoreLab.css';

function viewport() {
  return { width: window.innerWidth, height: window.innerHeight - 66 };
}
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function ShoreLab() {
  const { t } = useLanguage();
  const [size, resize] = useState(viewport);
  const { width: w, height: h } = size;
  const [organic, changeView] = useState(true);
  const [visits, remember] = useState<Record<number, number>>({});
  const [progress, setProgress] = useState(0);
  const [play, run] = useState(() => !reduced());
  const count = countAt(progress);
  const [focus, setFocus] = useState(-1);
  const [recalled, pin] = useState(false);
  function look(index: number) {
    pin(false);
    setFocus(index);
  }
  const [picked, collect] = useState<number[]>([]);
  const [archived, store] = useState<number[]>([]);
  const omitted = useMemo(() => new Set([...archived, ...picked]), [archived, picked]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const held = useRef(-1);
  const [drag, lift] = useState<{ x: number; y: number; light: number; over: boolean } | null>(
    null,
  );
  const tools = useNoteTools(
    {
      notes: [],
      bringNote: () => {},
      putAside: () => {},
      workspaceNotes: [
        { id: 'sample', text: '', state: 'active' },
        ...archived.map((i) => ({ id: String(i), text: phrase(i), state: 'composted' })),
      ],
      updateNote: async (id, changes) =>
        store((ids) =>
          changes.state === 'composted'
            ? [...ids, Number(id)]
            : ids.filter((i) => i !== Number(id)),
        ),
    },
    false,
    drag ?? undefined,
  );
  const stones = useMemo(
    () => shorePoints(w, h, organic).map((p) => ({ ...p, path: new Path2D(pebble(p.phase)) })),
    [w, h, organic],
  );
  // Cap the resting radius locally. Keep hit testing at the original centres
  // so the lens never moves the next stone away from the pointer.
  const spacing = useMemo(() => {
    const gaps = new Float32Array(count).fill(Infinity);
    if (!organic) return gaps;
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < i; j++) {
        const d = Math.sqrt(
          (stones[i].x - stones[j].x) ** 2 + ((stones[i].y - stones[j].y) * 1.35) ** 2,
        );
        gaps[i] = Math.min(gaps[i], d);
        gaps[j] = Math.min(gaps[j], d);
      }
    }
    return gaps;
  }, [stones, count, organic]);
  const selected = focus >= 0 && focus < count && !omitted.has(focus) ? focus : -1;
  const at = stones[selected];
  const pool = picked.filter((i) => i < count);
  const limit = w < 690 || h < 580 ? 3 : 6;
  const small = w < 690;
  const labels = small ? 8 : 18;
  const radius = Math.min(72, Math.sqrt((w * h) / count) * 0.26);
  useEffect(() => {
    const handle = () => resize(viewport());
    window.addEventListener('resize', handle);
    return () => window.removeEventListener('resize', handle);
  }, []);
  useEffect(() => {
    if (!play || drag) return;
    let last = performance.now() + (progress === 0 ? 2200 : 0);
    const timer = setInterval(() => {
      const now = performance.now();
      if (now < last) return;
      const dt = Math.min(120, now - last);
      last = now;
      setProgress((v) => Math.min(1, v + dt / duration));
    }, 50);
    return () => clearInterval(timer);
  }, [play, !!drag]);
  useEffect(() => {
    if (progress >= 1) run(false);
  }, [progress]);

  const offsets = useRef(new Float32Array(maxNotes * 3));
  useLayoutEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext('2d')!;
    const scale = Math.min(2, window.devicePixelRatio);
    if (el.width !== Math.round(w * scale) || el.height !== Math.round(h * scale)) {
      el.width = Math.round(w * scale);
      el.height = Math.round(h * scale);
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const still = reduced();
    let frame = 0;
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      let moving = false;
      for (let i = 0; i < count; i++) {
        if (omitted.has(i) || (drag && i === selected)) continue;
        const p = stones[i];
        const dx = at ? p.x - at.x : 0,
          dy = at ? p.y - at.y : 0;
        const distance = Math.hypot(dx, dy);
        const lens = at && distance && !drag ? Math.max(0, 1 - distance / 118) ** 2 : 0;
        const shift = still ? 0 : ((organic ? 19 : 12) * lens) / (distance || 1);
        const k = i * 3;
        const offset = offsets.current;
        const ease = (j: number, to: number) => {
          const delta = to - offset[j];
          if (still || !organic || Math.abs(delta) < 0.035) offset[j] = to;
          else {
            offset[j] += delta * 0.29;
            moving = true;
          }
          return offset[j];
        };
        const x = ease(k, dx * shift);
        const y = ease(k + 1, dy * shift);
        const lift = ease(k + 2, selected === i && organic && !drag ? 0.52 : 0.56 * lens);
        const familiarity = organic ? Math.min(0.42, (visits[i] ?? 0) * 0.14) : 0;
        const base = radius * (count < 10 ? 1 : p.weight);
        const r = Math.min(base, Math.max(3.5, spacing[i] * 0.55)) * (1 + lift + familiarity);
        ctx.save();
        ctx.translate(p.x + x, p.y + y);
        ctx.rotate(p.angle * Math.min(1, count / 50));
        ctx.scale(r / 106, r / 106);
        ctx.translate(-106, -62);
        ctx.fillStyle = p.color;
        ctx.strokeStyle = p.color;
        ctx.globalAlpha =
          selected === i ? 0.48 : 0.035 + 0.11 * p.weight + 0.14 * lens + familiarity * 0.48;
        ctx.fill(p.path);
        ctx.lineWidth = Math.min(13, 106 / r);
        ctx.globalAlpha = selected === i ? 1 : 0.26 + 0.32 * p.weight + 0.24 * lens;
        ctx.stroke(p.path);
        ctx.restore();
      }
      if (moving) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [count, stones, selected, omitted, !!drag, organic, visits, spacing]);
  function nearest(x: number, y: number) {
    let index = -1,
      best = Math.max(24, radius * 1.22);
    for (let i = 0; i < count; i++) {
      if (omitted.has(i)) continue;
      const d = Math.hypot(stones[i].x - x, stones[i].y - y);
      if (d < best) {
        index = i;
        best = d;
      }
    }
    return index;
  }
  function take(i: number) {
    if (i < 0 || omitted.has(i)) return;
    remember((values) => ({ ...values, [i]: (values[i] ?? 0) + 1 }));
    collect((ids) => [...ids.filter((id) => id !== i && id < count), i].slice(-limit));
    look(-1);
  }
  function seek(n: number) {
    run(false);
    setProgress(progressAt(n));
    look(-1);
  }
  function recall() {
    run(false);
    const ids = stones
      .slice(0, count)
      .map((_, i) => i)
      .filter((i) => !omitted.has(i) && i !== selected);
    const unseen = ids.filter((i) => !visits[i]);
    const options = unseen.length ? unseen : ids;
    look(options[Math.floor(Math.random() * options.length)] ?? -1);
    pin(options.length > 0);
    canvas.current?.focus({ preventScroll: true });
  }
  const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));
  const lensWidth = Math.min(222, w * 0.59);
  return (
    <main className="shore-lab">
      <header>
        <a href={location.pathname}>
          <ArrowLeft size={17} /> {t('На главную')}
        </a>
        <div className="shore-variants" role="group" aria-label={t('Расположение гальки')}>
          {[true, false].map((variant) => (
            <button
              key={String(variant)}
              aria-pressed={variant === organic}
              onClick={() => {
                run(false);
                look(-1);
                changeView(variant);
              }}
            >
              {variant ? t('Скопления') : t('Равномерно')}
            </button>
          ))}
        </div>
        <span>{t('Пример без сохранения')}</span>
      </header>
      <div className="thought-portal shore-anchor">
        <div className="field-horizon" style={tools.anchorStyle} onPointerDown={() => run(false)}>
          {tools.horizon}
        </div>
        {tools.dialog}
      </div>
      <section className="shore-water" style={{ top: 54, bottom: 12 }}>
        <canvas
          ref={canvas}
          tabIndex={0}
          aria-label={t('Берег заметок. Стрелки для просмотра, Enter для переноса в центр.')}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              held.current = -1;
              lift(null);
              look(-1);
              return;
            }
            if (e.key === 'Enter') {
              take(selected);
              return;
            }
            if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
            e.preventDefault();
            run(false);
            const delta = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1;
            let i = selected < 0 ? (delta === 1 ? -1 : 0) : selected;
            for (let n = 0; n < count; n++) {
              i = (i + delta + count) % count;
              if (!omitted.has(i)) break;
            }
            look(i);
          }}
          onPointerMove={(e) => {
            const x = e.clientX,
              y = e.clientY - 54;
            if (held.current >= 0) {
              const pos = tools.preview(x, e.clientY, 0, 0);
              lift({ ...pos, y: pos.y - 54 });
              return;
            }
            if (!recalled) look(nearest(x, y));
          }}
          onLostPointerCapture={() => {
            if (held.current >= 0) {
              held.current = -1;
              lift(null);
              look(-1);
            }
          }}
          onPointerLeave={() => {
            if (!recalled && held.current < 0) look(-1);
          }}
          onPointerDown={(e) => {
            if (e.button !== 0 || !e.isPrimary) return;
            const i = nearest(e.clientX, e.clientY - 54);
            look(i);
            held.current = i;
            if (i >= 0) {
              e.currentTarget.setPointerCapture(e.pointerId);
              run(false);
            }
          }}
          onPointerCancel={() => {
            held.current = -1;
            lift(null);
            look(-1);
          }}
          onPointerUp={(e) => {
            const i = held.current;
            held.current = -1;
            const drop = tools.preview(e.clientX, e.clientY, 0, 0);
            if (i >= 0 && drop.over) tools.archive({ id: String(i), text: phrase(i) }, drop);
            else if (
              i >= 0 &&
              (!drag ||
                nearest(e.clientX, e.clientY - 54) === i ||
                (Math.abs(e.clientX - w / 2) < w * 0.35 &&
                  Math.abs(e.clientY - 54 - h / 2) < h * 0.35))
            )
              take(i);
            lift(null);
            look(-1);
          }}
        />
        {count <= labels &&
          stones.slice(0, 5).map((p, i) =>
            omitted.has(i) || i === selected ? null : (
              <span
                className="shore-caption"
                key={i}
                style={{
                  left: clamp(p.x, 62, w - 62),
                  top: p.y,
                  opacity: Math.min(1, ((labels - count) / (labels - 5)) * 1.6),
                }}
              >
                {phrase(i)}
              </span>
            ),
          )}
        <div className="shore-center">
          {recalled && at ? (
            <div className="shore-memory">
              <h1>{phrase(selected)}</h1>
              <button onClick={() => take(selected)}>{t('В центр')}</button>
              <button onClick={() => look(-1)}>{t('Оставить на берегу')}</button>
            </div>
          ) : !pool.length ? (
            <>
              <div className="shore-kernel" />
              <h1>{t('Что хочется сохранить?')}</h1>
              <p>{t('Проведи по гальке и перенеси мысль в центр')}</p>
            </>
          ) : (
            <div className="shore-pool">
              {pool.map((i) => (
                <button
                  key={i}
                  title={t('Вернуть на берег')}
                  onClick={() => collect((ids) => ids.filter((id) => id !== i))}
                >
                  <svg viewBox="0 0 212 124" preserveAspectRatio="none">
                    <path d={pebble(stones[i].phase)} />
                  </svg>
                  {phrase(i)}
                </button>
              ))}
              <p>{t('Нажми на мысль, чтобы вернуть её на берег')}</p>
            </div>
          )}
        </div>
        {at && !recalled && (
          <div
            className="shore-lens"
            role="status"
            style={{
              width: lensWidth,
              left: clamp(drag?.x ?? at.x, lensWidth / 2 + 4, w - lensWidth / 2 - 4),
              top: clamp(drag?.y ?? at.y + (at.y < h / 2 ? 75 : -75), 60, h - 60),
              color: at.color,
              filter: drag
                ? 'drop-shadow(0 0 12px rgb(255 210 140 / ' + drag.light * 0.68 + '))'
                : undefined,
            }}
          >
            <svg viewBox="0 0 212 124" preserveAspectRatio="none">
              <path d={pebble(at.phase)} />
            </svg>
            <span>{phrase(selected)}</span>
          </div>
        )}
        <div className="shore-controls">
          <button
            aria-label={play ? t('Пауза') : progress >= 1 ? t('Повторить') : t('Продолжить')}
            onClick={() => {
              if (progress >= 1) {
                setProgress(0);
                collect([]);
                store([]);
                remember({});
              }
              look(-1);
              run(!play);
            }}
          >
            {play ? <Pause /> : progress >= 1 ? <RotateCcw /> : <Play />}
          </button>
          <input
            aria-label={t('Количество заметок')}
            type="range"
            min="5"
            max={maxNotes}
            value={count}
            onChange={(e) => seek(+e.target.value)}
            style={{ '--fraction': ((count - 5) / 495) * 100 + '%' } as React.CSSProperties}
          />
          <output>
            {count} <span>/ 500</span>
          </output>
          <button className="shore-recall" onClick={recall}>
            {t('Вспомнить')}
          </button>
          <button
            aria-label={t('Сбросить до пяти')}
            onClick={() => {
              seek(5);
              collect([]);
              store([]);
              remember({});
            }}
          >
            <RotateCcw />
          </button>
        </div>
      </section>
    </main>
  );
}
