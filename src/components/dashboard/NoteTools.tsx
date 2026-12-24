// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MindMapixBrandMark } from '../common/MindMapixBrandMark';
import { RotateCcw, X } from 'lucide-react';
import { useLanguage } from '../../core/model/interfaceLanguage';
import {
  horizonField,
  horizonLanding,
  noteShape,
  nearShore,
  peripheralNotes,
  noteTime,
  shoreAppearance,
} from './noteLayout';
import { horizonZone } from './horizonZone';
import type { StarArchive } from './useStarArchive';
import './noteTools.css';

type Note = { id: string; text: string; updatedAt?: string; createdAt?: string };
export type NoteToolsProps = {
  stars?: StarArchive;
  makeMap?: (id: string, text: string) => Promise<void>;
  notes: Note[];
  workspaceNotes: (Note & { state: string })[];
  bringNote: (id: string) => void;
  putAside: (id: string) => void;
  updateNote: (
    id: string,
    changes: { text?: string; state?: 'active' | 'composted' },
  ) => Promise<void>;
};
export type NoteTools = ReturnType<typeof useNoteTools>;

export function useNoteTools(
  { stars, notes, workspaceNotes, bringNote, putAside, updateNote, makeMap }: NoteToolsProps,
  visible: boolean,
  externalDrag?: { light: number; over: boolean },
) {
  const { t, format, locale } = useLanguage();
  const measureZone = () => horizonZone(window.innerWidth, window.innerHeight);
  const [zone, setZone] = useState(measureZone);
  useLayoutEffect(() => {
    const update = () => setZone(measureZone());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const anchorStyle = { left: zone.x, top: zone.y };
  const current = useMemo(() => new Set(notes.map((n) => n.id)), [notes]);
  const [lastAside, setLastAside] = useState<{ id: string; x: number; y: number }>();
  const [landing, setLanding] = useState<{ id: string; x: number; y: number }>();
  const savedSlots = useRef(new Map<string, number>());
  const previous = useMemo(
    () =>
      workspaceNotes
        .filter((n) => n.state === 'active' && !current.has(n.id))
        .map((n) => ({ ...n, time: noteTime(n) }))
        .sort(
          (a, b) =>
            Number(b.id === lastAside?.id) - Number(a.id === lastAside?.id) || b.time - a.time,
        )
        .slice(0, 16),
    [workspaceNotes, current, lastAside],
  );
  const peripheral = visible && previous.length > 0;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!peripheral) return;
    const refresh = () => setNow(Date.now());
    refresh();
    const timer = window.setInterval(refresh, 30 * 60 * 1000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [peripheral]);
  const trash = workspaceNotes.filter((n) => n.state === 'composted');
  const shore = useRef<HTMLDivElement>(null);
  const [protectedAreas, protect] = useState<DOMRect[]>([]);
  const [bounds, setBounds] = useState({ width: 1000, height: 600, left: 0, top: 0 });
  useLayoutEffect(() => {
    const el = shore.current;
    if (!peripheral || !el || !window.ResizeObserver) return;
    const root = el.closest('.thought-portal');
    const obstacles = Array.from(
      root?.querySelectorAll<HTMLElement>(
        '.thought-header, .thought-footer, .thought-body .thought-intro, .entry-body .thought-intro, .thought-field.personal, .entry-composer',
      ) ?? [],
    );
    const measure = () => {
      setBounds(el.getBoundingClientRect());
      protect(
        obstacles.map((node) => node.getBoundingClientRect()).filter((r) => r.width && r.height),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    obstacles.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [peripheral, notes.length > 0, !!stars?.visible.length]);
  const basePositions = useMemo(
    () => (peripheral ? peripheralNotes(16, bounds.width, bounds.height) : undefined),
    [peripheral, bounds],
  );
  const anchor = landing && previous.some((n) => n.id === landing.id) ? landing : undefined;
  const positions = basePositions?.slice();
  // Keep neighbours in their slots when a single note leaves or rejoins the shore.
  const slots = new Map<string, number>();
  const free = new Set(positions?.map((_, i) => i));
  if (positions) {
    const blocked = (p: (typeof positions)[number]) => {
      const x = p.left + bounds.left,
        y = p.top + bounds.top;
      const w = p.width / 2 + 12,
        h = p.height / 2 + 10;
      return (
        (Math.abs(x - zone.x) < w + 48 && Math.abs(y - zone.y) < h + 48) ||
        protectedAreas.some(
          (r) => x + w > r.left && x - w < r.right && y + h > r.top && y - h < r.bottom,
        )
      );
    };
    for (const [i, p] of positions.entries()) if (blocked(p)) free.delete(i);
    if (anchor && positions.length) {
      const place = horizonLanding(positions[0], bounds, anchor);
      if (!blocked(place)) {
        for (const [i, p] of positions.entries()) {
          if (
            Math.abs(p.left - place.left) < place.width + 10 &&
            Math.abs(p.top - place.top) < place.height + 8
          )
            free.delete(i);
        }
        slots.set(anchor.id, positions.length);
        positions.push(place);
      }
    }
    if (
      lastAside &&
      !slots.has(lastAside.id) &&
      free.size &&
      previous[0]?.id === lastAside.id &&
      positions.length
    ) {
      const distance = (index: number) =>
        Math.hypot(
          positions[index].left - lastAside.x * bounds.width,
          positions[index].top - lastAside.y * bounds.height,
        );
      const nearest = [...free].sort((a, b) => distance(a) - distance(b))[0];
      slots.set(lastAside.id, nearest);
      free.delete(nearest);
    }
    // Choose the most recent subset before preserving slots, even on narrow screens.
    const candidates = previous
      .filter((n) => !slots.has(n.id))
      .slice(0, Math.min(free.size, 16 - slots.size));
    for (const note of candidates) {
      const slot = savedSlots.current.get(note.id);
      if (slots.size < 16 && !slots.has(note.id) && slot !== undefined && free.delete(slot))
        slots.set(note.id, slot);
    }
    for (const note of candidates) {
      if (!free.size || slots.size >= 16) break;
      if (slots.has(note.id)) continue;
      const first = free.values().next().value!;
      slots.set(note.id, first);
      free.delete(first);
    }
  }
  useLayoutEffect(() => {
    if (positions) savedSlots.current = slots;
  });
  const localTarget = useRef<HTMLButtonElement>(null);
  const target = stars?.target ?? localTarget;
  const modal = useRef<HTMLDialogElement>(null);
  const [panel, setPanel] = useState<'trash' | { note: Note; x: number; y: number }>();
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const firstClick = useRef<{ time: number; x: number; y: number } | undefined>(undefined);
  const closing = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const source = useRef<HTMLButtonElement | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const incoming = useRef<{ id: string; x: number; y: number } | null>(null);
  const drag = useRef<
    | {
        id: string;
        pointer: number;
        x: number;
        y: number;
        dx: number;
        dy: number;
        area: DOMRect;
      }
    | undefined
  >(undefined);
  const moved = useRef(false);
  const [floating, float] = useState<{
    note: Note;
    x: number;
    y: number;
    edge: boolean;
    over: boolean;
    light: number;
  }>();
  const [fall, setFall] = useState<{ note: Note; x: number; y: number; cx: number; cy: number }>();
  const returnFocus = useRef(false);
  useLayoutEffect(() => {
    if (returnFocus.current && !panel) source.current?.focus({ preventScroll: true });
    returnFocus.current = false;
    if (panel === 'trash') {
      const el = modal.current;
      el?.showModal?.();
      return () => el?.close?.();
    }
    if (!panel) return;
    const el = editor.current;
    el?.focus({ preventScroll: true });
    if (!firstClick.current && !el?.readOnly) el?.setSelectionRange(el.value.length, el.value.length);
    const origin = source.current?.getBoundingClientRect();
    const box = el?.parentElement?.getBoundingClientRect();
    if (origin && box && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      el?.parentElement?.animate?.(
        [
          {
            translate: `${panel.x - box.left - box.width / 2}px ${panel.y - box.top - box.height / 2}px`,
            scale: String(origin.width / box.width),
          },
          { translate: '0px 0px', scale: '1' },
        ],
        { duration: 220, easing: 'ease-out' },
      );
    }
  }, [panel]);

  function closeEditor() {
    setPanel(undefined);
    closing.current = true;
    returnFocus.current = true;
  }
  function reveal(note: Note, button: HTMLButtonElement, event?: React.MouseEvent<HTMLButtonElement>) {
    setEditing(!event || event.detail === 2);
    // The second click lands on the enlarged pebble, a different DOM element.
    firstClick.current = event?.detail === 1
      ? { time: event.timeStamp, x: event.clientX, y: event.clientY }
      : undefined;
    closing.current = false;
    source.current = button;
    const rect = button.getBoundingClientRect();
    setError('');
    setText(note.text);
    setPanel({ note, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  }
  async function change(note: Note, action: 'save' | 'trash' | 'restore' | 'map') {
    if (busy) return;
    if (action === 'save' || action === 'map') closing.current = true;
    const originButton = source.current;
    setBusy(true);
    setError('');
    try {
      const value = text.trim();
      if (action === 'map') {
        if (value && makeMap) {
          await makeMap(note.id, value);
          setPanel(undefined);
        }
        return;
      }
      if (action !== 'save' || value !== note.text)
        await updateNote(
          note.id,
          action === 'save'
            ? { text: value }
            : { state: action === 'trash' ? 'composted' : 'active' },
        );

      if (action === 'trash' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        target.current?.animate?.(
          [
            { transform: 'scale(1)' },
            { transform: 'scale(.68)', offset: 0.35 },
            { transform: 'scale(1)' },
          ],
          440,
        );
      }
      if (action === 'save') {
        returnFocus.current =
          originButton === source.current && document.activeElement === editor.current;
        // A blur save can finish after another pebble has already opened.
        setPanel((current) => (current === panel ? undefined : current));
      } else if (action === 'restore' && total === 1) setPanel(undefined);
    } catch {
      setFall(undefined);
      closing.current = false;
      editor.current?.focus();
      setError(action === 'map' ? t('Не удалось создать карту. Попробуйте ещё раз.') : t('Не удалось сохранить изменения. Попробуйте ещё раз.'));
    } finally {
      setBusy(false);
    }
  }
  function preview(x: number, y: number, dx: number, dy: number) {
    const core = target.current?.querySelector('i');
    if (!core) return { x: x + dx, y: y + dy, light: 0, over: false, cx: x, cy: y };
    const rect = core.getBoundingClientRect();
    const cx = rect.left + rect.width / 2,
      cy = rect.top + rect.height / 2;
    const field = horizonField({ x, y }, { x: cx, y: cy }, core.offsetWidth / 2 + 12);
    const { light, over } = field;
    // Leave the aperture exposed, including when the bin is in the header.
    const px = field.x + dx * (1 - light);
    const py = field.y + dy * (1 - light);
    const side = cy > window.innerHeight / 2 ? -1 : 1;
    return {
      cx,
      cy,
      over,
      light,
      x: px + (Math.max(112, Math.min(window.innerWidth - 112, px)) - px) * light,
      y: py + side * Math.max(0, core.offsetWidth / 2 + 84 - side * (py - cy)) * light,
    };
  }
  function archive(note: Note, drop: ReturnType<typeof preview>) {
    if (!drop.over || busy) return;
    if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      setFall({ note, ...drop });
    stop();
    void change(note, 'trash');
  }
  function stop() {
    drag.current = undefined;
    float(undefined);
  }
  const dragging = !!floating;
  useLayoutEffect(() => {
    if (!dragging) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        stop();
      }
    };
    window.addEventListener('keydown', cancel, true);
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('keydown', cancel, true);
      window.removeEventListener('blur', stop);
    };
  }, [dragging]);
  function moveBetween(note: Note, edge: boolean, point?: { x: number; y: number }) {
    if (landing?.id === note.id) setLanding(undefined);
    if (edge) {
      const area = drag.current?.area;
      setLastAside({
        id: note.id,
        x: point && area ? (point.x - area.left) / area.width : 0.5,
        y: point && area ? (point.y - area.top) / area.height : 0,
      });
      putAside(note.id);
    } else {
      incoming.current = point ? { id: note.id, ...point } : null;
      bringNote(note.id);
    }
  }
  function handlers(note: Note, fromEdge: boolean, move?: (x: number, y: number) => void) {
    return {
      'data-lifted':
        floating?.note.id === note.id ||
        fall?.note.id === note.id ||
        (panel && panel !== 'trash' && panel.note.id === note.id),
      title:
        note.text +
        (fromEdge && noteTime(note)
          ? ' · ' +
            new Date(noteTime(note)).toLocaleString(locale, {
              dateStyle: 'medium',
              timeStyle: 'short',
            })
          : '') +
        ' · ' + t('Изменить — двойной клик или F2') + ' · ' +
        (fromEdge ? t('К центру') : t('К краю')) +
        ' — ' + t('пробел'),
      onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
        if (!e.isPrimary || e.button !== 0 || busy) return;
        const button = e.currentTarget;
        const area = (
          button.closest('.note-shore, .thought-intro') ?? button
        ).getBoundingClientRect();
        const r = button.getBoundingClientRect();
        moved.current = false;
        button.setPointerCapture(e.pointerId);
        drag.current = {
          id: note.id,
          pointer: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          dx: r.left + r.width / 2 - e.clientX,
          dy: r.top + r.height / 2 - e.clientY,
          area,
        };
      },
      onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
        const d = drag.current;
        if (!d || e.pointerId !== d.pointer) return;
        if (!moved.current && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
        moved.current = true;
        const edge = nearShore(
          e.clientX - d.area.left,
          e.clientY - d.area.top,
          d.area.width,
          d.area.height,
        );
        float({
          note,
          edge,
          ...preview(e.clientX, e.clientY, d.dx, d.dy),
        });
      },
      onPointerUp(e: React.PointerEvent<HTMLButtonElement>) {
        const d = drag.current;
        if (!d || e.pointerId !== d.pointer) return;
        if (!moved.current) {
          stop();
          return;
        }
        const x = e.clientX,
          y = e.clientY;
        const drop = preview(x, y, d.dx, d.dy);
        if (drop.over) {
          archive(note, drop);
          return;
        }
        const edge = nearShore(x - d.area.left, y - d.area.top, d.area.width, d.area.height);
        if (drop.light > 0 && (edge || drop.light > 0.5)) {
          moveBetween(note, true, drop);
          setLanding({
            id: note.id,
            x: (drop.x - d.area.left) / d.area.width,
            y: (drop.y - d.area.top) / d.area.height,
          });
        } else if (edge || fromEdge) moveBetween(note, edge, drop);
        else move?.(drop.x, drop.y);
        stop();
      },
      onLostPointerCapture: stop,
      onPointerCancel: stop,
      onClick(e: React.MouseEvent<HTMLButtonElement>) {
        if (!e.detail || !moved.current) reveal(note, e.currentTarget, e);
      },
      onKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
        if (e.key === 'Escape') {
          stop();
          return;
        }
        if (e.key === 'F2') {
          e.preventDefault();
          reveal(note, e.currentTarget);
          return;
        }
        if (e.key === ' ' || e.key === 'Delete') {
          e.preventDefault();
          if (e.key === 'Delete') void change(note, 'trash');
          else moveBetween(note, !fromEdge);
        }
      },
    };
  }
  const attraction = externalDrag ?? floating;
  const total = trash.length + (stars?.archived.length ?? 0);
  const horizon = (workspaceNotes.length > 0 || total > 0 || !!stars?.visible.length) && (
    <>
      <button
        ref={target}
        data-dragging={!!attraction}
        style={{ '--heat': attraction?.light ?? 0 } as React.CSSProperties}
        data-over={attraction?.over}
        className="note-horizon"
        title={
          stars
            ? t('Корзина · Перетащите заметку или звезду. Карта останется в библиотеке.')
            : t('Корзина · Перетащите сюда заметку')
        }
        aria-label={`${t('Корзина')} · ${total}`}
        onClick={() => {
          setError('');
          setPanel('trash');
        }}
      >
        <i aria-hidden="true" />
        {total > 0 && <small>{total}</small>}
      </button>
      {stars?.error && !panel && <span role="alert">{stars.error}</span>}
      {error && !panel && <span role="alert">{error}</span>}
    </>
  );
  const shelf = peripheral && (
    <div ref={shore} className="note-shore" role="region" aria-label={t('Прежние заметки')}>
      <div>
        {previous
          .filter((n) => slots.has(n.id))
          .map((note) => (
            <button
              key={note.id}
              style={
                {
                  ...positions?.[slots.get(note.id)!],
                  '--shore-opacity': shoreAppearance(note.time, now).opacity,
                  '--shore-scale': shoreAppearance(note.time, now).scale,
                } as React.CSSProperties
              }
              type="button"
              {...handlers(note, true)}
            >
              <svg aria-hidden="true" viewBox="0 0 212 124" preserveAspectRatio="none">
                <path d={noteShape(note.id)} />
              </svg>
              <span>{note.text}</span>
            </button>
          ))}
      </div>
    </div>
  );
  const dialog = (
    <>
      {floating && (
        <div
          className="lifted-pebble"
          aria-hidden="true"
          data-edge={floating.edge}
          data-over={floating.over}
          style={
            { left: floating.x, top: floating.y, '--heat': floating.light } as React.CSSProperties
          }
        >
          <svg viewBox="0 0 212 124" preserveAspectRatio="none">
            <path d={noteShape(floating.note.id)} />
          </svg>
          <span>{floating.note.text}</span>
        </div>
      )}
      {fall && (
        <div
          key={fall.note.id}
          className="lifted-pebble falling-pebble"
          aria-hidden="true"
          style={
            {
              left: fall.cx,
              top: fall.cy,
              '--heat': 1,
              '--dx': fall.x - fall.cx + 'px',
              '--dy': fall.y - fall.cy + 'px',
            } as React.CSSProperties
          }
          onAnimationEnd={() => setFall(undefined)}
        >
          <svg viewBox="0 0 212 124" preserveAspectRatio="none">
            <path d={noteShape(fall.note.id)} />
          </svg>
          <span>{fall.note.text}</span>
        </div>
      )}
      {panel && panel !== 'trash' && (
        <div
          className="pebble-edit"
          onMouseDown={(e) => {
            if (e.target !== editor.current) e.preventDefault();
          }}
          onClick={(e) => {
            const first = firstClick.current;
            firstClick.current = undefined;
            if (!first || editing || busy || (e.target as Element).closest('button')) return;
            if (e.timeStamp - first.time <= 500 &&
                Math.hypot(e.clientX - first.x, e.clientY - first.y) < 10) {
              setEditing(true);
              editor.current?.focus({ preventScroll: true });
            }
          }}
          onDoubleClick={(e) => {
            if (!busy && !editing && !(e.target as Element).closest('button')) {
              setEditing(true);
              editor.current?.focus({ preventScroll: true });
            }
          }}
          style={{
            left: `clamp(min(50vw, 186px), ${panel.x}px, 100vw - min(50vw, 186px))`,
            top: `clamp(min(50vh, 112px), ${panel.y}px, 100vh - min(50vh, 112px))`,
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape' && !busy) {
              e.preventDefault();
              closeEditor();
            }
          }}
          onBlur={(e) => {
            if (!closing.current && !busy && !e.currentTarget.contains(e.relatedTarget as Node)) {
              if (editing && text.trim() && text.trim() !== panel.note.text) void change(panel.note, 'save');
              else setPanel(undefined);
            }
          }}
        >
          <svg aria-hidden="true" viewBox="0 0 212 124" preserveAspectRatio="none">
            <path d={noteShape(panel.note.id)} />
          </svg>
          <textarea
            ref={editor}
            aria-label={t('Текст заметки')}
            value={text}
            readOnly={!editing || busy}
            title={editing ? undefined : t('Изменить — двойной клик или F2')}
            rows={4}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (!busy && !editing && (e.key === 'F2' || e.key === 'Enter')) {
                e.preventDefault();
                setEditing(true);
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (text.trim()) void change(panel.note, 'save');
              }
            }}
          />
          {makeMap && (
            <div className="pebble-accept" onPointerDown={(e) => e.preventDefault()}>
              <button
                type="button"
                className="pebble-map"
                title={t('Сделать картой')}
                aria-label={t('Сделать картой')}
                disabled={busy || !text.trim()}
                onClick={() => void change(panel.note, 'map')}
              >
                <MindMapixBrandMark size={22} />
              </button>
            </div>
          )}
          {error && <small role="alert">{error}</small>}
        </div>
      )}
      {panel === 'trash' && (
        <dialog
          ref={modal}
          className="note-editor"
          aria-label={t('Корзина')}
          onCancel={(e) => {
            e.preventDefault();
            if (!busy) setPanel(undefined);
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <header>
            {t('Корзина')}
            <button aria-label={t('Закрыть')} disabled={busy} onClick={() => setPanel(undefined)}>
              <X />
            </button>
          </header>
          {stars?.error && <p role="alert">{stars.error}</p>}
          {stars && (stars.visible.length > 0 || stars.archived.length > 0) && (
            <p>{t('Перетащите звезду в кольцо, чтобы убрать её с неба. Карта останется в библиотеке.')}</p>
          )}
          {stars?.archived.map((m) => (
            <div key={m.id} className="note-restore">
              <span>{format('Карта · {title}', { title: m.title })}</span>
              <button
                aria-label={format('Восстановить карту «{title}»', { title: m.title })}
                onClick={() => {
                  if (stars.restore(m.id) && total === 1) setPanel(undefined);
                }}
              >
                <RotateCcw />
                {t('Восстановить')}
              </button>
            </div>
          ))}
          {!total && (
            <p>
              {t('Перетащите заметку к тёмному кольцу, чтобы убрать её с поля. Здесь её можно будет восстановить.')}
            </p>
          )}
          {trash.map((n) => (
            <div className="note-restore" key={n.id}>
              <span>{n.text}</span>
              <button
                disabled={busy}
                aria-label={format('Восстановить «{text}»', { text: n.text })}
                onClick={() => void change(n, 'restore')}
              >
                <RotateCcw />
                {t('Восстановить')}
              </button>
            </div>
          ))}
          {error && <p role="alert">{error}</p>}
        </dialog>
      )}
    </>
  );
  return {
    horizon,
    anchorStyle,
    archive,
    preview,
    peripheral,
    shelf,
    dialog,
    handlers,
    incoming,
    floating,
  };
}
