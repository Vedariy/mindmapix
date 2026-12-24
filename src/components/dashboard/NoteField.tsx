// SPDX-License-Identifier: MIT
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { noteShape, clusters, moveNote, pinNote, placeNotes, type Point } from './noteLayout';
import './noteField.css';
import type { NoteTools } from './NoteTools';

type Note = { id: string; text: string };

export function NoteField({ notes, tools }: { notes: Note[]; tools: NoteTools }) {
  const { t } = useLanguage();
  const viewport = useRef<HTMLDivElement>(null);
  const [size, resize] = useState({ width: 900, height: 500 });
  const [pins, setPins] = useState<Record<string, Point>>({});
  const plane = useRef<HTMLDivElement>(null);
  const { width, height } = size;
  const ids = useMemo(() => notes.map((n) => n.id), [notes]);
  const layout = useMemo(() => placeNotes(ids, width, height, pins), [ids, width, height, pins]);
  const extent = Math.max(height, ...layout.map((n) => n.y + n.height / 2 + 26));
  const groups = useMemo(() => {
    const drag = tools.floating;
    if (!drag) return clusters(layout);
    if (drag.edge || drag.over) return clusters(layout.filter((n) => n.id !== drag.note.id));
    const rect = plane.current?.getBoundingClientRect();
    return rect
      ? clusters(
          layout.map((n) =>
            n.id === drag.note.id ? { ...n, x: drag.x - rect.left, y: drag.y - rect.top } : n,
          ),
        )
      : [];
  }, [layout, tools.floating]);
  useLayoutEffect(() => {
    const el = viewport.current!;
    if (!window.ResizeObserver) return;
    const measure = () => resize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = viewport.current!;
    const last = layout[layout.length - 1];
    if (last && (last.y + 88 > el.scrollTop + height || last.y - 88 < el.scrollTop))
      el.scrollTop = Math.max(0, last.y - height / 2);
  }, [notes.length, height]);

  function commit(id: string, point: Point) {
    const to = moveNote(layout, id, point, width, extent);
    const next: Record<string, Point> = {};
    for (const n of layout) {
      next[n.id] = pinNote(n.id === id ? { ...n, ...to } : n, width, height);
    }
    setPins(next);
  }
  // The floating pebble already travelled with the pointer. Finish only the
  // dropped button's positional transitions before the browser paints it again.
  const dropped = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = dropped.current;
    if (id === null) return;
    dropped.current = null;
    const button = plane.current?.querySelectorAll<HTMLButtonElement>('.note-pebble')[ids.indexOf(id)];
    for (const animation of button?.getAnimations?.() ?? []) {
      if (
        ('transitionProperty' in animation &&
          (animation.transitionProperty === 'left' || animation.transitionProperty === 'top')) ||
        ('animationName' in animation && animation.animationName === 'note-arrive')
      ) animation.finish();
    }
  }, [pins]);
  function dropAt(id: string, x: number, y: number) {
    const rect = plane.current!.getBoundingClientRect();
    dropped.current = id;
    commit(id, { x: x - rect.left, y: y - rect.top });
  }
  useLayoutEffect(() => {
    const point = tools.incoming.current;
    if (
      !point ||
      !layout.some((n) => n.id === point.id) ||
      width !== viewport.current?.clientWidth ||
      height !== viewport.current?.clientHeight
    )
      return;
    tools.incoming.current = null;
    dropAt(point.id, point.x, point.y);
  }, [layout, width, height, tools.incoming]);
  return (
    <div ref={viewport} className="note-viewport" role="region" aria-label={t('Поле заметок')}>
      <div ref={plane} className="note-plane" style={{ height: extent }}>
        <svg aria-hidden="true">
          {groups.map((g) => (
            <path key={g.id} d={g.path} />
          ))}
        </svg>
        {layout.map((n, i) => {
          const text = notes[i].text;
          const events = tools.handlers(notes[i], false, (x, y) => dropAt(n.id, x, y));
          return (
            <button
              key={n.id}
              type="button"
              className="note-pebble"
              aria-label={text}
              style={{ left: n.x, top: n.y, width: n.width, height: n.height }}
              {...events}
              onKeyDown={(e) => {
                events.onKeyDown(e);
                const step = e.shiftKey ? 48 : 16;
                const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
                const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
                if (dx || dy) {
                  e.preventDefault();
                  commit(n.id, { x: n.x + dx * step, y: n.y + dy * step });
                }
              }}
            >
              <svg
                className="pebble-light"
                aria-hidden="true"
                viewBox="0 0 212 124"
                preserveAspectRatio="none"
              >
                <path d={noteShape(n.id)} />
              </svg>
              <span>{text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
