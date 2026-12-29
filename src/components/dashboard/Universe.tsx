// SPDX-License-Identifier: MIT
import { libraryChanged } from '../../io/storage/libraryChanges';
import type { StarArchive } from './useStarArchive';
import { horizonZone } from './horizonZone';
import { createPortal } from 'react-dom';
import { MapStorage, StorageLegend, storageHint } from './MapStorage';
import { LanguageMenu } from './SpaceMenu';
import { useLanguage } from '../../core/model/interfaceLanguage';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  MoreHorizontal,
  Radar,
  ArrowLeft,
  ArrowRight,
  Link2,
  List,
  Plus,
  Search,
  X,
  Move,
  Unlink,
  Trash2,
} from 'lucide-react';
import type { MapSummary } from '../../core/model/types';
import {
  nearestSpot,
  starPanelPosition,
  edgesFor,
  readLayout,
  reconcileLayout,
  layoutKey,
  remember,
  returning,
  returnKey,
  type Layout,
  type Place,
} from './universeModel';
import './universe.css';

const tones = ['#98fae1', '#bdaaff', '#83dfff', '#ffd6a5', '#e8aaef', '#a4c1ff'];
function tone(id: string) {
  let n = 0;
  for (const c of id) n = (31 * n + c.charCodeAt(0)) >>> 0;
  return tones[n % tones.length];
}
export const Dust = React.memo(function Dust() {
  return (
    <svg
      className="uni-dust"
      viewBox="0 0 800 560"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <g transform="translate(400 280) rotate(-16) scale(1 .56)">
        {Array.from({ length: 580 }, (_, i) => {
          const r = 22 + 365 * (i / 580) ** 1.45;
          const angle =
            i * Math.PI +
            4.6 * Math.log(1 + r / 97) +
            0.21 * Math.sin(i * 24.51) +
            0.12 * Math.cos(i * 3.24);
          return (
            <circle
              key={i}
              cx={r * Math.cos(angle)}
              cy={r * Math.sin(angle)}
              r={i % 17 === 0 ? 2.1 : 1.1}
              fill={tones[i % 6]}
              opacity={0.12 + 0.28 * Math.sin(i * 3.54) ** 2}
            />
          );
        })}
      </g>
      {Array.from({ length: 1250 }, (_, i) => {
        const angle = i * 2.399963,
          radius = Math.sqrt(i / 1250) * 485;
        const x = radius * Math.cos(angle),
          y = radius * Math.sin(angle) * (0.34 + 0.52 * Math.sin(i * 42.1) ** 2);
        return (
          <circle
            key={i}
            cx={400 + x}
            cy={280 + y - 0.26 * x}
            r={i % 41 === 0 ? 1.6 : i % 5 ? 0.66 : 1}
            opacity={0.11 + (i % 11) * 0.046}
            fill={tones[i % 6]}
          />
        );
      })}
    </svg>
  );
});

type Props = {
  stars?: StarArchive;
  maps: MapSummary[];
  all: MapSummary[];
  expanded: boolean;
  workspace?: string;
  workspaceTools?: React.ReactNode;
  spaceAction?: (map: MapSummary) => React.ReactNode;
  home: () => void;
  library: () => void;
  discover?: () => void;
  backups?: () => void;
  backupIds?: Set<string> | null;
  backupFocus?: string | null;
  open: (id: string) => void;
  remove: (id: string) => Promise<unknown>;
  create: (title: string) => Promise<string>;
};
export function Universe({
  stars,
  maps,
  all,
  expanded,
  workspace,
  workspaceTools,
  spaceAction,
  home,
  library,
  backups,
  discover,
  backupIds,
  backupFocus,
  open,
  create,
  remove,
}: Props) {
  const { lang, t, format, locale } = useLanguage();
  const [resume] = useState(returning);
  const [saved, setSaved] = useState(readLayout);
  const layout = useMemo(() => reconcileLayout(saved, all), [saved, all]);
  const edges = useMemo(() => edgesFor(maps, layout), [maps, layout]);
  const [current, setCurrent] = useState(resume?.id ?? '');
  const [hover, setHover] = useState('');
  const [mode, setMode] = useState<'browse' | 'link' | 'move' | 'create' | 'delete'>('browse');
  const [more, setMore] = useState(false);
  const [draft, setDraft] = useState('');
  const [point, setPoint] = useState<Place | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [volatile, setVolatile] = useState(false);
  const [query, setQuery] = useState('');
  const field = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (point) titleInput.current?.focus({ preventScroll: true });
  }, [point]);
  const selected = maps.find((m) => m.id === current);
  const sector = 0;
  const focused = backupFocus && backupIds?.has(backupFocus) ? backupFocus : null;
  const inScope = backupIds ? maps.filter((m) => backupIds.has(m.id)) : [];
  const showing = hover || selected?.id;
  const results = query.trim()
    ? maps.filter((m) =>
        [m.title, m.intentionLabel, m.activeFocusLabel]
          .join(' ')
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
      )
    : [];
  const related = edges.filter((e) => e.a === current || e.b === current);
  const isLinked = (id: string) => related.some((e) => e.a === id || e.b === id);
  function persist(next: Layout) {
    try {
      const serialized = JSON.stringify(next);
      if (localStorage.getItem(layoutKey) !== serialized) {
        localStorage.setItem(layoutKey, serialized);
        libraryChanged();
      }
      setVolatile(false);
    } catch {
      setVolatile(true);
    }
  }
  useEffect(() => {
    if (!pending) persist(layout);
  }, [layout, all.length, pending]);
  useEffect(() => {
    if (expanded) field.current?.closest('section')?.focus({ preventScroll: true });
    if (!resume) return;
    try {
      sessionStorage.removeItem(returnKey);
    } catch {
      /* optional */
    }
    const star = field.current?.querySelector<HTMLElement>('[data-returning="true"]');
    if (!star?.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = star.getBoundingClientRect();
    const origin = resume.origin ?? { x: innerWidth / 2, y: innerHeight / 2 };
    star.animate(
      [
        {
          translate: `${origin.x - r.left - r.width / 2}px ${origin.y - r.top - r.height / 2}px`,
          opacity: 0.25,
          scale: 1.6,
        },
        { translate: '0 0', opacity: 1, scale: 1 },
      ],
      { duration: 650, easing: 'cubic-bezier(.2,.72,.2,1)' },
    );
  }, [resume, expanded]);
  function visit(id: string) {
    remember({ id, expanded });
    open(id);
  }
  function reset() {
    setMore(false);
    setMode('browse');
    setPoint(null);
    setError('');
    setQuery('');
  }
  function pick(id: string) {
    if (pending) return;
    setHover('');
    if (!expanded) {
      visit(id);
      return;
    }
    if (mode === 'link' && selected) {
      if (id === current || isLinked(id)) {
        setError(id === current ? 'Выберите другую карту' : 'Эти карты уже связаны');
        return;
      }
      setSaved({ ...layout, links: [...layout.links, [current, id]] });
    } else {
      setCurrent(id);
    }
    reset();
  }
  const drag = useRef<{
    id: string;
    pointer: number;
    x: number;
    y: number;
    from: Place;
    moving: boolean;
  } | null>(null);
  const [preview, setPreview] = useState<{ id: string; place: Place } | null>(null);
  const suppressClick = useRef(false);
  const [ghost, setGhost] = useState<{ id: string; x: number; y: number; light: number }>();
  const [frame, setFrame] = useState<DOMRect>();
  React.useLayoutEffect(() => {
    const node = field.current;
    if (!node || !window.ResizeObserver) return;
    const measure = () => setFrame(node.getBoundingClientRect());
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [expanded, mode, !!selected]);
  function exclusion(rect: DOMRect) {
    if (!stars) return undefined;
    const zone = horizonZone(window.innerWidth, window.innerHeight);
    return { ...zone, x: zone.x - rect.left, y: zone.y - rect.top };
  }
  // Screen size affects projection only. Resizing must never rewrite saved coordinates.
  const spacing = frame?.width && frame.height
    ? Math.min(62, Math.sqrt(frame.width * frame.height / Math.max(1, all.length)) * 0.52)
    : 62;
  const projected: Layout['places'] = {};
  if (frame?.width && frame.height && stars) {
    const zone = exclusion(frame);
    // Reserve archived places so that hiding one star never displaces its neighbours.
    const reserved = stars.archived.filter((m) => layout.places[m.id]);
    for (const m of [...maps, ...reserved].sort((a, b) => a.id.localeCompare(b.id))) {
      const p = layout.places[m.id];
      projected[m.id] = nearestSpot(projected, p, frame, undefined, zone, spacing) ?? p;
    }
  }
  function position(id: string) {
    return preview?.id === id ? preview.place : (projected[id] ?? layout.places[id]);
  }
  function spot(p: Place, except?: string) {
    const rect = field.current!.getBoundingClientRect();
    return nearestSpot({ ...layout.places, ...projected }, p, rect, except, exclusion(rect), spacing);
  }
  function moveStar(id: string, p: Place) {
    setSaved({ ...layout, places: { ...layout.places, [id]: p } });
    setCurrent(id);
    reset();
  }
  function place(p: Place) {
    const moving = mode === 'move' && selected;
    const next = spot(p, moving ? current : undefined);
    if (!next) {
      setError('Не удалось найти свободное место. Увеличьте окно.');
      return;
    }
    setError('');
    if (moving) moveStar(current, next);
    else {
      setMore(false);
      setPoint(next);
      setMode('create');
    }
  }
  function freeSpot() {
    for (const [x, y] of [
      [50, 50],
      [22, 30],
      [78, 68],
      [73, 26],
      [28, 72],
    ]) {
      const p = spot({ x, y, sector });
      if (p && Math.hypot(p.x - x, p.y - y) < 1) return p;
    }
    return (
      spot({ x: 50, y: 50, sector }) ?? {
        x: 50,
        y: 50,
        sector,
      }
    );
  }
  function startDrag(e: React.PointerEvent<HTMLButtonElement>, id: string) {
    if (!e.isPrimary || e.button !== 0 || pending || (mode !== 'browse' && mode !== 'move')) return;
    suppressClick.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id,
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      from: position(id),
      moving: false,
    };
  }
  function updateDrag(e: React.PointerEvent<HTMLButtonElement>, finish = false) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    if (!d.moving && Math.hypot(dx, dy) < 5) {
      if (finish) drag.current = null;
      return;
    }
    d.moving = true;
    const hit = stars?.approach(e.clientX, e.clientY);
    if (stars && hit) {
      if (finish && hit.over) {
        suppressClick.current = true;
        stopDrag();
        if (stars.collapse(d.id, e.clientX, e.clientY, tone(d.id))) {
          setCurrent('');
          setHover('');
          reset();
        }
        return;
      }
      if (!finish) {
        setGhost({ id: d.id, x: e.clientX, y: e.clientY, light: hit.light });
        const bin = stars.target.current;
        if (bin) {
          bin.dataset.dragging = 'true';
          bin.dataset.over = String(hit.over);
          bin.style.setProperty('--heat', String(hit.light));
        }
      }
    }
    const rect = field.current!.getBoundingClientRect();
    if (
      finish &&
      hit &&
      (e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom)
    ) {
      suppressClick.current = true;
      stopDrag();
      return;
    }
    const p = spot(
      {
        sector,
        x: d.from.x + (dx * 100) / (rect.width || 800),
        y: d.from.y + (dy * 100) / (rect.height || 500),
      },
      d.id,
    );
    if (finish) {
      suppressClick.current = true;
      stopDrag();
      if (p) moveStar(d.id, p);
    } else if (p) setPreview({ id: d.id, place: p });
  }
  function stopDrag() {
    const bin = stars?.target.current;
    if (bin && drag.current?.moving) {
      bin.dataset.dragging = 'false';
      bin.dataset.over = 'false';
      bin.style.setProperty('--heat', '0');
    }
    setGhost(undefined);
    drag.current = null;
    setPreview(null);
  }
  async function deleteSelected() {
    if (!selected || pending) return;
    setPending(true);
    try {
      await remove(selected.id);
      setCurrent('');
      setHover('');
      reset();
    } catch {
      setError(t('Не удалось удалить карту. Попробуйте ещё раз.'));
    } finally {
      setPending(false);
    }
  }
  async function submit() {
    if (!point || pending || !draft.trim()) return;
    setPending(true);
    try {
      const id = await create(draft.trim());
      const next = { ...layout, places: { ...layout.places, [id]: point } };
      setSaved(next);
      persist(next);
      visit(id);
    } catch {
      setError(t('Не удалось создать карту. Попробуйте ещё раз.'));
      setPending(false);
    }
  }
  function cancel() {
    if (pending) return;
    if (more) { setMore(false); return; }
    if (drag.current) {
      suppressClick.current = true;
      stopDrag();
      return;
    }
    if (query) {
      setQuery('');
      return;
    }
    if (mode !== 'browse') {
      reset();
    } else if (current) {
      setCurrent('');
    } else home();
  }
  React.useLayoutEffect(() => {
    const node = field.current;
    if (!node || !frame?.width) return;
    const items = Array.from(node.querySelectorAll<HTMLElement>('[data-map-star]'));
    const occupied = items.map((el) => el.getBoundingClientRect());
    const bin = stars?.target.current;
    if (bin) occupied.push(bin.getBoundingClientRect());
    const labels = items.map((el) => el.querySelector('span')?.getBoundingClientRect());
    for (const [i, el] of items.entries()) {
      const r = labels[i];
      if (!r) continue;
      const blocked = occupied.some(
        (q, j) =>
          j !== i &&
          q.left < r.right + 5 &&
          q.right > r.left - 5 &&
          q.top < r.bottom + 4 &&
          q.bottom > r.top - 4,
      );
      el.dataset.quiet = String(blocked);
      if (!blocked) occupied.push(r);
    }
  }, [frame, sector, layout, showing, maps.length, !!preview]);
  React.useEffect(() => {
    if (!ghost) return;
    const cancelMove = () => {
      suppressClick.current = true;
      stopDrag();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        cancelMove();
      }
    };
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', cancelMove);
    return () => {
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancelMove);
    };
  }, [!!ghost]);
  const panelOpen = expanded && selected && mode === 'browse' && !preview && !ghost;
  const panelRef = useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const panel = panelRef.current;
    const node = field.current;
    if (!panel || !node || !selected) return;
    const { left, top } = starPanelPosition(node.getBoundingClientRect(),
      panel.getBoundingClientRect(), position(selected.id),
      maps.filter(m => m.id !== selected.id).map(m => position(m.id)));
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
  }, [frame, layout, maps, selected, mode, preview, ghost, more, related.length]);
  const stage = (
    <div
      className="uni-field"
      inert={mode === 'delete'}
      ref={field}
      role="group"
      aria-label={t('Карты в пространстве')}
      onClick={(e) => {
        if (
          !expanded ||
          pending ||
          mode === 'link' ||
          mode === 'delete'
        )
          return;
        if (mode === 'create') {
          reset();
          return;
        }
        if (mode === 'move' && selected) {
          const box = e.currentTarget.getBoundingClientRect();
          place({
            x: ((e.clientX - box.left) * 100) / (box.width || 800),
            y: ((e.clientY - box.top) * 100) / (box.height || 500),
            sector,
          });
          return;
        }
        if (panelOpen) {
          setMore(false);
          setCurrent('');
        }
      }}
      onDoubleClick={(e) => {
        if (
          e.button !== 0 ||
          !expanded ||
          pending ||
          mode === 'link' ||
          mode === 'delete' ||
          mode === 'move'
        )
          return;
        const box = e.currentTarget.getBoundingClientRect();
        place({
          x: ((e.clientX - box.left) * 100) / (box.width || 800),
          y: ((e.clientY - box.top) * 100) / (box.height || 500),
          sector,
        });
      }}
    >
      <Dust />
      {ghost &&
        createPortal(
          <div
            aria-hidden="true"
            className="uni-collapse uni-carried"
            style={{
              left: ghost.x,
              top: ghost.y,
              color: tone(ghost.id),
              scale: String(1 + ghost.light * 0.45),
            }}
          />,
          document.body,
        )}
      <svg
        className="uni-edges"
        viewBox="0 0 1000 600"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {edges.map(({ a, b, kind }) => {
          const p = position(a),
            q = position(b);
          return (
            <path
              key={JSON.stringify([a, b])}
              d={`M${10 * p.x} ${6 * p.y} Q${5 * (p.x + q.x) + 0.9 * (q.y - p.y)} ${3 * (p.y + q.y) - 0.8 * (q.x - p.x)} ${10 * q.x} ${6 * q.y}`}
              opacity={
                backupIds
                  ? backupIds.has(a) && backupIds.has(b)
                    ? 0.95
                    : 0.1
                  : !showing || showing === a || showing === b
                    ? 0.84
                    : 0.22
              }
              stroke={tone(a)}
              vectorEffect="non-scaling-stroke"
            >
              <title>{t(kind)}</title>
            </path>
          );
        })}
      </svg>
      {maps.map((m) => {
        const p = position(m.id);
        return (
          <button
            type="button"
            key={m.id}
            data-map-star={m.id}
            data-in-backup={backupIds?.has(m.id)}
            data-backup-focus={focused === m.id}
            data-carried={ghost?.id === m.id}
            data-dragging={preview?.id === m.id}
            data-bottom={p.y > 81}
            data-side={p.x < 15 ? 'left' : p.x > 85 ? 'right' : undefined}
            onPointerDown={(e) => startDrag(e, m.id)}
            onPointerMove={(e) => updateDrag(e)}
            onPointerUp={(e) => updateDrag(e, true)}
            onLostPointerCapture={(e) => {
              if (drag.current?.pointer === e.pointerId) stopDrag();
            }}
            onPointerCancel={stopDrag}
            data-returning={m.id === resume?.id}
            className="uni-star"
            style={
              {
                left: p.x + '%',
                top: p.y + '%',
                '--glow': tone(m.id),
                '--size': Math.min(35, spacing * 0.56, 17 + Math.sqrt(m.nodeCount) * 2) + 'px',
              } as React.CSSProperties
            }
            aria-label={format(expanded ? 'Выбрать карту «{title}»' : 'Открыть карту «{title}»', { title: m.title })}
            aria-description={storageHint(m)}
            title={m.title + ' · ' + storageHint(m)}
            aria-pressed={expanded ? current === m.id : undefined}
            data-panel={!!panelOpen && current === m.id}
            data-lit={showing === m.id}
            onMouseEnter={() => setHover(m.id)}
            onMouseLeave={() => setHover('')}
            onFocus={() => setHover(m.id)}
            onBlur={() => setHover('')}
            onClick={(e) => {
              e.stopPropagation();
              if (suppressClick.current && e.detail) {
                suppressClick.current = false;
                return;
              }
              pick(m.id);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (!expanded || pending || mode === 'link' || mode === 'delete' || mode === 'move') {
                return;
              }
              visit(m.id);
            }}
          >
            <i />
            <span>
              <MapStorage map={m} view="icon" />
              {m.title}
            </span>
          </button>
        );
      })}
      {panelOpen && selected && (
          <div className="uni-panel" ref={panelRef} role="group" aria-label={selected.title}
            style={{ '--star-tint': tone(current) } as React.CSSProperties}
            onClick={e => e.stopPropagation()}
            onDoubleClick={e => e.stopPropagation()}>
            <div className="uni-detail">
              <strong title={selected.title}>{selected.title}</strong>
              <button aria-label={t('Снять выделение')} title={t('Закрыть')} onClick={() => {
                setMore(false);
                setCurrent('');
              }}><X /></button>
            </div>
            {(selected.activeFocusLabel || selected.intentionLabel) &&
              <div className="uni-focus">{selected.activeFocusLabel || selected.intentionLabel}</div>}
            <div className="uni-facts">
              <MapStorage map={selected} view="path" />
              <span>{format('Узлов · {count}', { count: selected.nodeCount })}</span>
              <time dateTime={selected.updatedAt} title={t('Последнее изменение')}>
                {new Date(selected.updatedAt).toLocaleDateString(locale, {
                  day: 'numeric', month: 'short', year: 'numeric',
                }).replace(/ г\.$/, '')}
              </time>
            </div>
            <div className="uni-buttons">
            {!more ? <>
              <button className="uni-primary" onClick={() => visit(current)}>
                {t('Открыть')} <ArrowRight />
              </button>
              {maps.length > 1 && (
                <button aria-label={t('Связать')} onClick={() => setMode('link')}>
                  <Link2 />
                </button>
              )}
              {spaceAction?.(selected)}
              <button aria-label={t('Ещё')} onClick={() => setMore(true)}><MoreHorizontal /></button>
            </> : <>
              <button aria-label={t('Назад')} onClick={() => setMore(false)}><ArrowLeft /></button>
              <button onClick={() => { setMore(false); setMode('move'); }}>
                <Move /> {t('Выбрать место на поле')}
              </button>
              {stars && (
                <button
                  title={t('Убрать с неба, оставить в библиотеке')}
                  onClick={() => {
                    const rect = field.current!.getBoundingClientRect();
                    const p = position(current);
                    if (
                      stars.collapse(
                        current,
                        rect.left + (p.x * rect.width) / 100,
                        rect.top + (p.y * rect.height) / 100,
                        tone(current),
                      )
                    ) {
                      setCurrent('');
                      setHover('');
                      reset();
                    }
                  }}
                >
                  <Archive />
                  {t('Убрать с неба')}
                </button>
              )}
              <button className="uni-danger" aria-label={t('Удалить карту')}
                onClick={() => {
                  setQuery('');
                  setMore(false);
                  setMode('delete');
                }}>
                <Trash2 /> {t('Удалить')}
              </button>
            </>}
            </div>
            {related.length > 0 && (
              <div className="uni-related">
                {related.map(({ a, b, kind }) => {
                  const id = current === a ? b : a;
                  const name = maps.find((m) => m.id === id)?.title;
                  return (
                    <span key={id}>
                      <button onClick={() => pick(id)}>
                        {kind === 'Связано вручную'
                          ? t('Связано вручную')
                          : kind === 'Подкарта'
                            ? a === current
                              ? t('Подкарта')
                              : t('Родительская карта')
                            : a === current
                              ? t('Из Горизонта')
                              : t('Источник')}{' '}
                        · {name}
                      </button>
                      {kind === 'Связано вручную' && (
                        <button
                          aria-label={format('Снять связь с картой «{name}»', { name: name ?? '' })}
                          onClick={() =>
                            setSaved({
                              ...layout,
                              links: layout.links.filter(
                                (pair) => !(pair[0] === a && pair[1] === b),
                              ),
                            })
                          }
                        >
                          <Unlink />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
      )}
      {point && (
        <>
          <div
            className="uni-new"
            aria-hidden="true"
            style={{ left: point.x + '%', top: point.y + '%' }}
          >
            <Plus size={20} />
          </div>
          <form
            className="uni-create"
            data-above={point.y > 70}
            style={{
              left: `clamp(var(--half), ${point.x}%, 100% - var(--half))`,
              top: point.y + '%',
            }}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <input
              ref={titleInput}
              disabled={pending}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t('Назовите мысль')}
              aria-label={t('Название новой карты')}
              maxLength={160}
            />
            <button className="uni-primary" disabled={!draft.trim() || pending}>
              {t('Создать')} <ArrowRight />
            </button>
            <button type="button" disabled={pending} onClick={reset} aria-label={t('Отменить')}>
              <X />
            </button>
          </form>
        </>
      )}
    </div>
  );
  if (!expanded)
    return (
      <div className="uni-mini">
        {stage}
      </div>
    );

  return (
    <section
      tabIndex={-1}
      className="universe"
      aria-label={t('Мои карты')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          cancel();
        }
        if (e.key === '/' && e.target instanceof HTMLButtonElement) {
          e.preventDefault();
          search.current?.focus();
        }
      }}
    >
      <header inert={mode === 'delete'}>
        <button onClick={home}>
          <ArrowLeft /> {t('К началу')}
        </button>
        <div className="uni-search">
          <Search size={17} />
          <input
            ref={search}
            type="search"
            aria-label={t('Найти карту')}
            placeholder={t('Найти карту')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results.length) pick(results[0].id);
            }}
          />
          {query.trim() && (
            <div>
              {results.length
                ? results.map((m) => (
                    <button key={m.id} onClick={() => pick(m.id)}>
                      {m.title} <MapStorage map={m} />
                    </button>
                  ))
                : t('Совпадений нет')}
            </div>
          )}
        </div>
        <div className="uni-tools">
          {discover && (
            <button onClick={discover} aria-haspopup="dialog" aria-label={t('Найти карты на диске')}>
              <Radar /> {t('На диске')}
            </button>
          )}
          <button data-testid="universe-library" onClick={library}>
            <List /> {t('Библиотека')}
          </button>
          {backups && (
            <button onClick={backups} aria-haspopup="dialog">
              <Archive /> {t('Резервные копии')}
            </button>
          )}
          <LanguageMenu value={lang} variant="portal" />
        </div>
      </header>
      <div className="uni-context" inert={mode === 'delete'}>
        <span>
          {workspaceTools ?? (workspace || t('Все пространства'))} · {maps.length}
          {backupIds && (
            <>
              {' '}
              · {format('В архиве {inScope} из {total}', { inScope: inScope.length, total: maps.length })}
            </>
          )}
        </span>
        {!backupIds && maps.length > 0 && <StorageLegend maps={maps} />}
      </div>
      {stage}
      <footer>
        {volatile && (
          <small role="status">{t('Позиции и ручные связи доступны только в этом сеансе.')}</small>
        )}
        {error && <small role="alert">{error}</small>}
        {mode === 'create' ? null : mode === 'delete' && selected ? (
          <div className="uni-action uni-delete" role="alert">
            <span>
              {format('Удалить карту «{title}» вместе со звездой, вложениями и историей? Отменить удаление нельзя.', { title: selected.title })}
            </span>
            <button autoFocus disabled={pending} onClick={cancel}>
              {t('Отменить')}
            </button>
            <button className="uni-danger" disabled={pending} onClick={() => void deleteSelected()}>
              {t('Удалить карту')}
            </button>
          </div>
        ) : mode !== 'browse' ? (
          <div className="uni-action">
            <span>
              {mode === 'link' ? t('Выберите вторую карту') : t('Укажите свободное место')} ·{' '}
              {selected?.title}
            </span>
            <button onClick={cancel}>{t('Отменить')}</button>
          </div>
        ) : selected ? null : (
          <div className="uni-action">
            <span>
              {maps.length
                ? t('Нажмите на свободное место или перетащите звезду')
                : t('Выберите место для первой мысли')}
            </span>
            <button className="uni-primary" onClick={() => place(freeSpot())}>
              <Plus /> {t('Новая карта')}
            </button>
          </div>
        )}
      </footer>
    </section>
  );
}
