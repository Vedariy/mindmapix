// SPDX-License-Identifier: Apache-2.0
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  Layers,
  Plus,
  X,
  Maximize2,
  Minus,
  Network,
  Map as MapIcon,
} from 'lucide-react';
import type { MapDocument, MapSummary, Point } from '../../core/model/types';
import {
  depthViews,
  nodeCaption,
  viewEdges,
  wholeMap,
  type DepthPart,
} from '../../core/model/thoughtDepth';
import { readSpace } from '../../core/model/thoughtSpace';
import { mapRepository } from '../../io/storage/mapRepository';
import './depth.css';

type Frame = { nodeId?: string; linked?: MapDocument; key?: string };
type Props = {
  doc: MapDocument;
  start: string;
  initialView?: string;
  dark: boolean;
  variants: Record<string, string>;
  availableMaps: MapSummary[];
  shared: boolean;
  writable: boolean;
  onExit: (id?: string) => void;
  onInterpret: (id: string) => void;
  addChild: (id: string, text: string) => boolean;
};

function layout(parts: DepthPart[], w: number, h: number) {
  const n = parts.length;
  const narrow = w < 680;
  const orbit = !narrow && h >= 380 && n <= (w >= 980 && h >= 540 ? 8 : 5);
  const cols = Math.max(1, Math.floor((w - 24) / 210));
  const width = orbit ? Math.min(200, w * 0.24) : Math.min(250, (w - 24) / cols - 14);
  const height = orbit ? h : Math.max(h, 192 + Math.ceil(n / cols) * 106);
  const center = { x: w / 2, y: orbit || !n ? h / 2 : 90 };
  const rx = Math.min((w - width) / 2 - 24, 410),
    ry = Math.min(h * 0.5 - 64, 250);
  const points = parts.map((_, i) => {
    if (orbit) {
      const a = (Math.PI * 2 * i) / n + (n === 2 ? 0 : -Math.PI / 2);
      return { x: w / 2 + rx * Math.cos(a), y: h / 2 + ry * Math.sin(a) };
    }
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, n - row * cols);
    return { x: w / 2 + ((i % cols) - (inRow - 1) / 2) * (width + 14), y: 214 + 106 * row };
  });
  return { points, width, height, center, orbit, rx, ry };
}

function useStage() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 880, h: 540 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth) setSize({ w: el.clientWidth, h: el.clientHeight });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const frameName = (doc: MapDocument, f: Frame) => {
  const d = f.linked ?? doc;
  return f.nodeId ? nodeCaption(d, f.nodeId) : d.meta.title;
};

export function DepthLens({
  doc,
  start,
  initialView,
  dark,
  variants,
  availableMaps,
  shared,
  writable,
  onExit,
  onInterpret,
  addChild,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const marker = useId().replace(/:/g, '');
  const [trail, setTrail] = useState<Frame[]>([{ nodeId: start, key: initialView }]);
  const [scale, setScale] = useState(1);
  const [details, setDetails] = useState(false);
  const [writing, setWriting] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const request = useRef(0);
  const previous = useRef<HTMLElement | null>(null);
  const pinch = useRef(0);
  const lastWheelTransition = useRef(0);
  const { ref, w, h } = useStage();
  const current = trail[trail.length - 1];
  const d = current.linked ?? doc;
  const id = current.nodeId;
  const node = id ? d.nodes[id] : undefined;
  const title = frameName(doc, current);
  const s = useMemo(() => readSpace(d), [d.pluginData]);
  const views = useMemo(
    () => (id ? depthViews(d, id, s, current.linked ? undefined : variants) : [wholeMap(d)]),
    [d.nodes, d.pluginData, variants, current.linked, id],
  );
  const view = views.find((v) => v.key === current.key) ?? views[0];
  const parts = view?.parts ?? [];
  const links = useMemo(() => viewEdges(d, parts, id), [d.nodes, d.relationships, view, id]);
  const linkedId = node?.attachments.linkedMapId;
  const foreign = !!current.linked;
  const canWrite = writable && !foreign && !!node && !node.locked;
  const canLoad = !!linkedId && !shared && availableMaps.some((m) => m.id === linkedId);
  const { width, height, center, points, orbit, rx, ry } = layout(parts, w, h);
  const centerY = orbit ? center.y : Math.max(center.y, h * 0.5) * (1 - scale) + center.y * scale;
  const mix = (p: Point) => ({
    x: center.x + (p.x - center.x) * scale,
    y: centerY + (p.y - center.y) * scale,
  });
  const positions = new Map(parts.map((p, i) => [p.id, mix(points[i])]));
  const visible = scale > 0.28;
  const alternativeNodes = useMemo(
    () => new Set(Object.values(s?.contours ?? {}).map((c) => c.revealsNodeId)),
    [s],
  );
  const hasInfo =
    links.outside.length +
    links.inner.length +
    (view?.notes.length ?? 0) +
    parts.filter((p) => p.annotation).length;
  const isExpanded = scale > 0.65;
  useEffect(() => {
    const el = dialog.current!;
    previous.current = document.activeElement as HTMLElement;
    if (el.showModal) el.showModal();
    else el.setAttribute('open', '');
    el.focus({ preventScroll: true });
    return () => {
      request.current++;
      el.close?.();
      previous.current?.focus?.({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (shared && foreign) {
      request.current++;
      setTrail((t) => t.filter((f) => !f.linked));
      setPending(false);
    }
  }, [shared, foreign]);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
    const last = dialog.current?.querySelector('nav [aria-current]');
    last?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    dialog.current
      ?.querySelector('.td-views [aria-pressed=true]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [trail, view?.key]);
  function discard() {
    if (writing && draft.trim() && !window.confirm('Отбросить незаписанную часть?')) return false;
    setDraft('');
    setWriting(false);
    return true;
  }
  function go(next: Frame[]) {
    if (!discard()) return;
    request.current++;
    setPending(false);
    setError('');
    setDetails(false);
    setScale(1);
    if (!next.length) onExit();
    else {
      setTrail(next);
      dialog.current?.focus({ preventScroll: true });
    }
  }
  function enter(part: DepthPart) {
    if (!part.isNode || part.unavailable) return;
    const previous = trail.findIndex((f) => f.nodeId === part.id && (f.linked ?? doc).id === d.id);
    if (previous >= 0) go(trail.slice(0, previous + 1));
    else go([...trail, { nodeId: part.id, linked: current.linked }]);
  }
  async function openLinked() {
    if (pending || !canLoad || !linkedId) return;
    const index = trail.findIndex((f) => (f.linked ?? doc).id === linkedId);
    if (index >= 0) {
      go(trail.slice(0, index + 1));
      return;
    }
    const token = ++request.current;
    setPending(true);
    try {
      const bundle = await mapRepository.loadMapWithAssets(linkedId);
      if (request.current !== token) return;
      if (!bundle || bundle.document.id !== linkedId) throw Error();
      go([...trail, { linked: bundle.document }]);
    } catch {
      if (request.current === token) setError('Связанная карта недоступна');
    } finally {
      if (request.current === token) setPending(false);
    }
  }
  function back() {
    if (writing) {
      discard();
      return;
    }
    if (details) {
      setDetails(false);
      return;
    }
    go(trail.slice(0, -1));
  }
  function handleKey(e: KeyboardEvent) {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      back();
      return;
    }
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'Backspace') {
      e.preventDefault();
      back();
    }
    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      setScale((k) => clamp(k + 0.2));
    }
    if (e.key === '-') {
      e.preventDefault();
      setScale((k) => clamp(k - 0.2));
    }
  }
  function changeScale(value: number) {
    setScale(clamp(value));
    if (value < 0.28 && ref.current) ref.current.scrollTop = 0;
  }
  const graphTitle = scale < 0.28 ? 'Целое' : (view?.title ?? 'Целое');
  return createPortal(
    <dialog
      className={'td-lens' + (dark ? ' td-dark' : '')}
      aria-label="Смысловая глубина"
      ref={dialog}
      tabIndex={-1}
      onKeyDown={handleKey}
      onCancel={(e) => {
        e.preventDefault();
        back();
      }}
    >
      {!(foreign && shared) && (
        <div className="td-shell">
          <header className="td-top">
            <button onClick={back} aria-label="На уровень выше" title="На уровень выше · Esc">
              <ArrowLeft />
            </button>
            <nav aria-label="Путь к мысли">
              <button onClick={() => go([])} title={doc.meta.title}>
                <MapIcon />
                {doc.meta.title}
              </button>
              {trail.map((frame, i) => (
                <span key={i}>
                  <ChevronRight />
                  <button
                    aria-current={i === trail.length - 1 ? 'page' : undefined}
                    onClick={() => go(trail.slice(0, i + 1))}
                    title={frameName(doc, frame)}
                  >
                    {frameName(doc, frame)}
                  </button>
                </span>
              ))}
            </nav>
            <button
              aria-label="Вернуться на холст"
              title="Вернуться на холст"
              onClick={() => go([])}
            >
              <X />
            </button>
          </header>
          <div className="td-tools">
            <div className="td-views" role="group" aria-label="Способ раскрытия">
              {views.map((v) => (
                <button
                  key={v.key}
                  aria-pressed={view?.key === v.key}
                  onClick={() => go([...trail.slice(0, -1), { ...current, key: v.key }])}
                >
                  {v.title} <small>{v.parts.length}</small>
                </button>
              ))}
              {!linkedId && node?.pluginData?.['thought-space:map'] === true && (
                <small>Карта недоступна</small>
              )}
              {linkedId && (
                <button disabled={!canLoad || pending} onClick={openLinked}>
                  <MapIcon />
                  {canLoad
                    ? 'Войти в карту'
                    : shared
                      ? 'Связь с личной картой'
                      : 'Карта недоступна'}
                </button>
              )}
              {canWrite && (
                <button
                  onClick={() => {
                    if (discard()) onInterpret(id!);
                  }}
                >
                  <Plus />
                  Другое раскрытие
                </button>
              )}
            </div>
            {hasInfo > 0 && (
              <button
                className="td-info-btn"
                aria-pressed={details}
                onClick={() => setDetails(!details)}
              >
                <Network />
                Связи и контекст
              </button>
            )}
            {foreign && <small>Просмотр другой карты</small>}
          </div>
          <div className="td-main">
            <div
              ref={ref}
              className="td-stage"
              onWheel={(e) => {
                if (!orbit && !e.ctrlKey && !e.metaKey && height > h && visible) return;
                if (performance.now() - lastWheelTransition.current < 430) return;
                if (e.deltaY > 0 && scale <= 0 && trail.length > 1) {
                  lastWheelTransition.current = performance.now();
                  back();
                  return;
                }
                const target = (e.target as Element).closest<HTMLElement>('[data-depth-part]');
                if (target && e.deltaY < 0 && scale >= 1) {
                  const part = parts.find((p) => p.id === target.dataset.depthPart);
                  if (part && part.isNode && !part.unavailable) {
                    lastWheelTransition.current = performance.now();
                    enter(part);
                    return;
                  }
                }
                changeScale(scale - e.deltaY * 0.0025);
              }}
              onTouchStart={(e) => {
                if (e.touches.length === 2)
                  pinch.current = Math.hypot(
                    e.touches[1].clientX - e.touches[0].clientX,
                    e.touches[1].clientY - e.touches[0].clientY,
                  );
              }}
              onTouchMove={(e) => {
                if (e.touches.length !== 2 || !pinch.current) return;
                const next = Math.hypot(
                  e.touches[1].clientX - e.touches[0].clientX,
                  e.touches[1].clientY - e.touches[0].clientY,
                );
                changeScale(scale + (next - pinch.current) / 160);
                pinch.current = next;
              }}
              onTouchEnd={() => {
                pinch.current = 0;
              }}
            >
              <div
                className="td-world"
                style={{ height: visible ? height : h }}
                key={trail.length + '-' + (view?.key ?? '')}
              >
                <svg width="100%" height="100%" aria-hidden="true">
                  <defs>
                    <marker
                      id={marker}
                      viewBox="0 0 10 10"
                      refX="8"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto"
                    >
                      <path d="M0 0L10 5L0 10Z" fill="currentColor" />
                    </marker>
                  </defs>
                  {orbit && parts.length > 1 && (
                    <ellipse
                      cx={center.x}
                      cy={center.y}
                      rx={rx * scale}
                      ry={ry * scale}
                      fill="none"
                      stroke="currentColor"
                      opacity=".34"
                      strokeDasharray="2 7"
                    />
                  )}
                  <g opacity={visible ? scale : 0}>
                    {parts.map((p) => {
                      const end = positions.get(p.id)!;
                      return (
                        <path
                          key={p.id}
                          d={'M' + center.x + ' ' + centerY + ' L' + end.x + ' ' + end.y}
                          stroke="currentColor"
                          opacity=".35"
                          fill="none"
                          strokeDasharray="5 5"
                        />
                      );
                    })}
                    {links.inner.map((edge, i) => {
                      const a = positions.get(edge.from)!,
                        b = positions.get(edge.to)!;
                      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
                      if (
                        orbit &&
                        Math.abs(middle.x - center.x) < 122 &&
                        Math.abs(middle.y - center.y) < 75
                      ) {
                        if (Math.abs(b.x - a.x) > Math.abs(b.y - a.y))
                          middle.y += Math.sign(b.x - a.x) * Math.min(215, h * 0.44);
                        else middle.x += Math.sign(a.y - b.y) * Math.min(315, w * 0.44);
                      }
                      const len = Math.max(
                        1,
                        Math.abs(b.x - middle.x) / (width * 0.52),
                        Math.abs(b.y - middle.y) / 48,
                      );
                      const dest = {
                        x: b.x + (middle.x - b.x) / len,
                        y: b.y + (middle.y - b.y) / len,
                      };
                      return (
                        <path
                          key={i}
                          d={
                            'M' +
                            a.x +
                            ' ' +
                            a.y +
                            ' Q' +
                            middle.x +
                            ' ' +
                            middle.y +
                            ' ' +
                            dest.x +
                            ' ' +
                            dest.y
                          }
                          stroke="currentColor"
                          strokeWidth="2"
                          fill="none"
                          markerEnd={'url(#' + marker + ')'}
                        />
                      );
                    })}
                  </g>
                </svg>
                <button
                  className="td-center"
                  style={{ left: center.x, top: parts.length ? centerY : h / 2 }}
                  title={title}
                  aria-label={isExpanded ? 'Свернуть до целого' : 'Раскрыть части'}
                  onClick={() => changeScale(isExpanded ? 0 : 1)}
                  disabled={!parts.length}
                >
                  <small>
                    <Layers />
                    {graphTitle}
                    {parts.length ? ' · ' + parts.length : ''}
                  </small>
                  <strong>{title}</strong>
                  {!parts.length && (
                    <span>
                      {linkedId
                        ? 'Связанная карта'
                        : node || !id
                          ? 'Пока без частей'
                          : 'Узел недоступен'}
                    </span>
                  )}
                </button>
                {visible &&
                  parts.map((p, i) => {
                    const pos = positions.get(p.id)!;
                    const unavailable = p.unavailable || !p.isNode;
                    const nested =
                      !unavailable &&
                      (s?.origins[p.id] ||
                        alternativeNodes.has(p.id) ||
                        d.nodes[p.id]?.childrenIds.length ||
                        d.nodes[p.id]?.attachments.linkedMapId);
                    return (
                      <button
                        className="td-part"
                        key={p.id}
                        data-depth-part={p.id}
                        disabled={unavailable || !visible}
                        aria-hidden={!visible}
                        aria-label={p.label}
                        onClick={() => enter(p)}
                        title={p.label}
                        style={{
                          left: pos.x,
                          top: pos.y,
                          width,
                          opacity: clamp((scale - 0.2) * 1.55),
                          transform: 'translate(-50%,-50%) scale(' + (0.68 + 0.32 * scale) + ')',
                        }}
                      >
                        <small>
                          {p.unavailable ? (
                            'Недоступно'
                          ) : nested ? (
                            <span className="td-nested">
                              <Layers />
                              Есть раскрытие
                            </span>
                          ) : p.isNode ? (
                            'Часть ' + (i + 1)
                          ) : (
                            'Проекция'
                          )}
                          {!unavailable && <ChevronRight />}
                        </small>
                        <strong>{p.label}</strong>
                      </button>
                    );
                  })}
              </div>
            </div>
            {details && (
              <aside className="td-side">
                <button
                  className="td-dismiss"
                  onClick={() => setDetails(false)}
                  aria-label="Скрыть связи"
                >
                  <X />
                </button>
                {view?.notes.map((n, i) => (
                  <p key={i}>{n}</p>
                ))}
                {parts
                  .filter((p) => p.annotation)
                  .map((p) => (
                    <p key={p.id}>
                      <b>{p.label}</b>
                      <br />
                      {p.annotation}
                    </p>
                  ))}
                {[links.inner, links.outside].map((group, i) =>
                  group.length ? (
                    <section key={i}>
                      <h3>
                        {i ? 'Внешние связи' : 'Внутренние связи'} · {group.length}
                      </h3>
                      {group.map((edge, j) => (
                        <p key={j}>
                          {nodeCaption(d, edge.from)}{' '}
                          <span>→ {edge.label && edge.label + ' → '}</span>
                          {nodeCaption(d, edge.to)}
                        </p>
                      ))}
                    </section>
                  ) : null,
                )}
              </aside>
            )}
          </div>
          {error && (
            <div className="td-error" role="alert">
              {error}
            </div>
          )}
          <footer className="td-foot">
            {writing && canWrite ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!draft.trim() || !id) return;
                  if (addChild(id, draft.trim())) {
                    setDraft('');
                    setWriting(false);
                    setError('');
                    setTrail([...trail.slice(0, -1), { ...current, key: 'children' }]);
                    setScale(1);
                  } else setError('Не удалось добавить часть. Проверьте права и доступность узла.');
                }}
              >
                <input
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Новая ветвь"
                  aria-label="Название новой части"
                />
                <button type="submit" disabled={!draft.trim()}>
                  Добавить
                </button>
                <button type="button" onClick={discard}>
                  Отмена
                </button>
              </form>
            ) : (
              <>
                {parts.length > 0 && (
                  <div className="td-slider">
                    <button onClick={() => changeScale(0)}>
                      <Minus />
                      Целое
                    </button>
                    <input
                      type="range"
                      aria-label="Глубина раскрытия"
                      min="0"
                      max="100"
                      value={Math.round(scale * 100)}
                      onChange={(e) => changeScale(+e.target.value / 100)}
                    />
                    <button onClick={() => changeScale(1)}>
                      Части
                      <Maximize2 />
                    </button>
                  </div>
                )}
                {canWrite && (
                  <button onClick={() => setWriting(true)} title="Создать дочернюю ветвь">
                    <Plus />
                    Добавить ветвь
                  </button>
                )}
                {id && !foreign && node && (
                  <button onClick={() => onExit(id)}>
                    <ArrowUpRight />
                    Показать на карте
                  </button>
                )}
              </>
            )}
          </footer>
        </div>
      )}
    </dialog>,
    document.body,
  );
}
