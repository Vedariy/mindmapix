// SPDX-License-Identifier: MIT
import type { StarArchive } from './useStarArchive';
import { horizonZone } from './horizonZone';
import { createPortal } from 'react-dom';
import { MapStorage, StorageLegend, storageHint } from './MapStorage';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Radar,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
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
  lastSector?: React.MutableRefObject<number | null>;
  workspace?: string;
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
  lastSector,
  workspace,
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
  const [resume] = useState(returning);
  const [saved, setSaved] = useState(readLayout);
  const layout = useMemo(() => reconcileLayout(saved, all), [saved, all]);
  const edges = useMemo(() => edgesFor(maps, layout), [maps, layout]);
  const [current, setCurrent] = useState(resume?.id ?? '');
  const [hover, setHover] = useState('');
  const [mode, setMode] = useState<'browse' | 'link' | 'move' | 'create' | 'delete'>('browse');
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
  const sectors = [...new Set(maps.map((m) => layout.places[m.id].sector))].sort((a, b) => a - b);
  const [page, setPage] = useState<number | null>(null);
  const [initialSector] = useState(() => lastSector?.current);
  const fallback =
    initialSector != null && sectors.includes(initialSector) ? initialSector : (sectors[0] ?? 0);
  const browseSector =
    page != null && sectors.includes(page)
      ? page
      : selected
        ? layout.places[selected.id].sector
        : fallback;
  useEffect(() => {
    if (lastSector) lastSector.current = browseSector;
  }, [lastSector, browseSector]);
  // Preview other sectors without moving the user's selection or return point.
  const focused = backupFocus && backupIds?.has(backupFocus) ? backupFocus : null;
  const inScope = backupIds ? maps.filter((m) => backupIds.has(m.id)) : [];
  const sector =
    focused && layout.places[focused]
      ? layout.places[focused].sector
      : inScope.length && !inScope.some((m) => layout.places[m.id].sector === browseSector)
        ? layout.places[inScope[0].id].sector
        : browseSector;
  const local = maps.filter((m) => layout.places[m.id].sector === sector);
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
      localStorage.setItem(layoutKey, JSON.stringify(next));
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
      setPage(null);
    } else {
      setCurrent(id);
      setPage(null);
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
  const projected: Layout['places'] = {};
  if (frame?.width && frame.height && stars) {
    const zone = exclusion(frame);
    // Reserve archived places so that hiding one star never displaces its neighbours.
    const reserved = stars.archived.filter((m) => layout.places[m.id]?.sector === sector);
    for (const m of [...local, ...reserved].sort((a, b) => a.id.localeCompare(b.id))) {
      const p = layout.places[m.id];
      projected[m.id] = nearestSpot(projected, p, frame, undefined, zone) ?? p;
    }
  }
  function position(id: string) {
    return preview?.id === id ? preview.place : (projected[id] ?? layout.places[id]);
  }
  function spot(p: Place, except?: string) {
    const rect = field.current!.getBoundingClientRect();
    return nearestSpot({ ...layout.places, ...projected }, p, rect, except, exclusion(rect));
  }
  function moveStar(id: string, p: Place) {
    setSaved({ ...layout, places: { ...layout.places, [id]: p } });
    setCurrent(id);
    setPage(null);
    reset();
  }
  function place(p: Place) {
    const moving = mode === 'move' && selected;
    const next = spot(p, moving ? current : undefined);
    if (!next) {
      setError('Нет свободного места. Выберите другую область.');
      return;
    }
    setError('');
    if (moving) moveStar(current, next);
    else {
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
        sector: Math.max(0, ...Object.values(layout.places).map((p) => p.sector)) + 1,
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
      setPage(sector);
      reset();
    } catch {
      setError('Не удалось удалить карту. Попробуйте ещё раз.');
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
      setError('Не удалось создать карту. Попробуйте ещё раз.');
      setPending(false);
    }
  }
  function cancel() {
    if (pending) return;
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
      if (selected) setPage(null);
    } else if (current) {
      setPage(sector);
      setCurrent('');
    } else home();
  }
  const points = !backupIds && point && point.sector !== sector ? [] : local;
  const nextSector = (d: number) => {
    setPage(sectors[sectors.indexOf(sector) + d]);
    if (mode === 'browse') setCurrent('');
    setError('');
  };
  const visibleEdges = edges.filter(
    (e) => points.some((m) => m.id === e.a) && points.some((m) => m.id === e.b),
  );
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
  }, [frame, sector, layout, showing, points.length, !!preview]);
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
  const stage = (
    <div
      className="uni-field"
      inert={mode === 'delete'}
      ref={field}
      role="group"
      aria-label="Карты в пространстве"
      onClick={(e) => {
        if (
          !expanded ||
          pending ||
          mode === 'link' ||
          mode === 'delete' ||
          (point?.sector !== undefined && point.sector !== sector)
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
        {visibleEdges.map(({ a, b, kind }) => {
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
              <title>{kind}</title>
            </path>
          );
        })}
      </svg>
      {points.map((m) => {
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
                '--size': Math.min(35, 17 + Math.sqrt(m.nodeCount) * 2) + 'px',
              } as React.CSSProperties
            }
            aria-label={(expanded ? 'Выбрать карту «' : 'Открыть карту «') + m.title + '»'}
            aria-description={storageHint(m)}
            title={m.title + ' · ' + storageHint(m)}
            aria-pressed={expanded ? current === m.id : undefined}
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
          >
            <i />
            <span>
              <MapStorage map={m} view="icon" />
              {m.title}
            </span>
          </button>
        );
      })}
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
              placeholder="Назовите мысль"
              aria-label="Название новой карты"
              maxLength={160}
            />
            <button className="uni-primary" disabled={!draft.trim() || pending}>
              Создать <ArrowRight />
            </button>
            <button type="button" disabled={pending} onClick={reset} aria-label="Отменить">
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
      aria-label="Мои карты"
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
          <ArrowLeft /> К началу
        </button>
        <div className="uni-search">
          <Search size={17} />
          <input
            ref={search}
            type="search"
            aria-label="Найти карту"
            placeholder="Найти карту"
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
                : 'Совпадений нет'}
            </div>
          )}
        </div>
        <div className="uni-tools">
          {discover && (
            <button onClick={discover} aria-haspopup="dialog" aria-label="Найти карты на диске">
              <Radar /> На диске
            </button>
          )}
          <button data-testid="universe-library" onClick={library}>
            <List /> Библиотека
          </button>
          {backups && (
            <button onClick={backups} aria-haspopup="dialog">
              <Archive /> Резервные копии
            </button>
          )}
        </div>
      </header>
      <div className="uni-context" inert={mode === 'delete'}>
        <span>
          {workspace || 'Все пространства'} · {maps.length}
          {backupIds && (
            <>
              {' '}
              · В архиве {inScope.length} из {maps.length}
            </>
          )}
        </span>
        {!backupIds && maps.length > 0 && <StorageLegend maps={maps} />}
        {backupIds && sectors.length > 1 && (
          <span>
            Область {sectors.indexOf(sector) + 1} из {sectors.length}
          </span>
        )}
        {!backupIds && sectors.length > 1 && mode !== 'create' && (
          <div>
            <button
              aria-label="Предыдущая область"
              disabled={sector === sectors[0]}
              onClick={() => nextSector(-1)}
            >
              <ChevronLeft />
            </button>
            {sectors.indexOf(sector) + 1} / {sectors.length}
            <button
              aria-label="Следующая область"
              disabled={sector === sectors.at(-1)}
              onClick={() => nextSector(1)}
            >
              <ChevronRight />
            </button>
          </div>
        )}
      </div>
      {stage}
      <footer>
        {volatile && (
          <small role="status">Позиции и ручные связи доступны только в этом сеансе.</small>
        )}
        {error && <small role="alert">{error}</small>}
        {mode === 'create' ? null : mode === 'delete' && selected ? (
          <div className="uni-action uni-delete" role="alert">
            <span>
              Удалить карту «{selected.title}» вместе со звездой, вложениями и историей? Отменить
              удаление нельзя.
            </span>
            <button autoFocus disabled={pending} onClick={cancel}>
              Отменить
            </button>
            <button className="uni-danger" disabled={pending} onClick={() => void deleteSelected()}>
              Удалить карту
            </button>
          </div>
        ) : mode !== 'browse' ? (
          <div className="uni-action">
            <span>
              {mode === 'link' ? 'Выберите вторую карту' : 'Укажите свободное место'} ·{' '}
              {selected?.title}
            </span>
            <button onClick={cancel}>Отменить</button>
          </div>
        ) : selected ? (
          <div className="uni-panel">
            <div className="uni-detail">
              <strong>{selected.title}</strong>
              <MapStorage map={selected} view="detail" />
              <small>
                {selected.activeFocusLabel ||
                  selected.intentionLabel ||
                  'Узлов · ' + selected.nodeCount}{' '}
                · {new Date(selected.updatedAt).toLocaleDateString('ru-RU')}
              </small>
            </div>
            <div className="uni-buttons">
              <button className="uni-primary" onClick={() => visit(current)}>
                Открыть <ArrowRight />
              </button>
              {maps.length > 1 && (
                <button onClick={() => setMode('link')}>
                  <Link2 /> Связать
                </button>
              )}
              {stars && (
                <button
                  title="Убрать с неба, оставить в библиотеке"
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
                  Убрать с неба
                </button>
              )}
              <button onClick={() => setMode('move')} title="Переместить" aria-label="Переместить">
                <Move />
              </button>
              <button
                className="uni-danger"
                title="Удалить карту"
                aria-label="Удалить карту"
                onClick={() => {
                  setQuery('');
                  setMode('delete');
                }}
              >
                <Trash2 />
              </button>
              <button
                onClick={() => {
                  setPage(sector);
                  setCurrent('');
                }}
                aria-label="Снять выделение"
              >
                <X />
              </button>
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
                          ? 'Связано вручную'
                          : kind === 'Подкарта'
                            ? a === current
                              ? 'Подкарта'
                              : 'Родительская карта'
                            : a === current
                              ? 'Из Горизонта'
                              : 'Источник'}{' '}
                        · {name}
                      </button>
                      {kind === 'Связано вручную' && (
                        <button
                          aria-label={'Снять связь с картой «' + name + '»'}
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
        ) : (
          <div className="uni-action">
            <span>
              {maps.length
                ? 'Нажмите на свободное место или перетащите звезду'
                : 'Выберите место для первой мысли'}
            </span>
            <button className="uni-primary" onClick={() => place(freeSpot())}>
              <Plus /> Новая карта
            </button>
          </div>
        )}
      </footer>
    </section>
  );
}
