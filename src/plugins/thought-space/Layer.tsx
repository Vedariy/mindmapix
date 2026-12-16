// SPDX-License-Identifier: Apache-2.0
import React from 'react';
import type { MapDocument, Point } from '../../core/model/types';
import { clip, type Box, type scene } from './scene';
import { FieldHalo, FieldCard } from './FieldPreview';

export type Ghost = {
  at: Point;
  label: string;
  topics: string[];
  hints: { id: string; distance: number }[];
  field?: { question: string; parts: string[] };
};
export function Layer({
  doc,
  model,
  rects,
  ghost,
  focus,
  folded,
  open,
  move,
  dark,
}: {
  doc: MapDocument;
  model: ReturnType<typeof scene>;
  rects: Map<string, Box>;
  ghost?: Ghost;
  focus: string;
  folded: string[];
  open: (id: string) => void;
  move: (point: Point) => void;
  dark: boolean;
}) {
  const { x, y, zoom } = doc.viewport;
  const ink = dark ? '#e3f6f5' : '#173c44',
    paper = dark ? '#162b35' : '#ffffff',
    accent = dark ? '#64dbc6' : '#08786c';
  const point = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.round((e.clientX - box.left - x) / zoom),
      y: Math.round((e.clientY - box.top - y) / zoom),
    };
  };
  const handle = (id: string, label: string) => ({
    role: 'button',
    tabIndex: ghost ? -1 : 0,
    'aria-label': label,
    'data-thought': id,
    onClick: () => open(id),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (['Enter', ' '].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        open(id);
      }
    },
    style: { pointerEvents: ghost ? ('none' as const) : ('auto' as const), cursor: 'pointer' },
  });
  const p = model.placements.find((p) => p.id === focus);
  const at = ghost?.at ?? p?.position;
  const topics = ghost?.topics ?? p?.contextRefs ?? [];
  const hints = ghost?.hints ?? [];
  const drag = React.useRef<{ id: number; from: Point; offset: Point } | null>(null);
  function interrupt(e: React.PointerEvent<SVGSVGElement>) {
    if (drag.current?.id !== e.pointerId) return;
    if (ghost) move(drag.current.from);
    drag.current = null;
  }
  React.useEffect(() => {
    if (!ghost) drag.current = null;
  }, [!!ghost]);
  return (
    <svg
      className={'ts-layer' + (ghost ? ' is-preview' : '')}
      width="100%"
      height="100%"
      onPointerDown={(e) => {
        if (!ghost || e.button !== 0 || drag.current) return;
        const start = point(e);
        const onCard = (e.target as Element).closest('[data-field-card]');
        const offset = onCard
          ? { x: ghost.at.x - start.x, y: ghost.at.y - start.y }
          : { x: 0, y: 0 };
        drag.current = { id: e.pointerId, from: ghost.at, offset };
        e.currentTarget.setPointerCapture?.(e.pointerId);
        if (!onCard) move(start);
        // Keep canvas shortcuts and Escape in the panel after a pointer gesture.
        if (ghost.field) {
          e.preventDefault();
          e.currentTarget.parentElement
            ?.querySelector<HTMLElement>('.ts-head h2')
            ?.focus({ preventScroll: true });
        }
      }}
      onPointerMove={(e) => {
        const capture = drag.current;
        if (!ghost || capture?.id !== e.pointerId || !(e.buttons & 1)) return;
        const p = point(e);
        move({ x: p.x + capture.offset.x, y: p.y + capture.offset.y });
      }}
      onPointerUp={(e) => {
        if (drag.current?.id === e.pointerId) drag.current = null;
      }}
      onPointerCancel={interrupt}
      onLostPointerCapture={interrupt}
    >
      <g transform={`translate(${x} ${y}) scale(${zoom})`}>
        {model.contours.map(({ id, pathD, at, color, label }) => (
          <g key={id}>
            {!folded.includes(id) && (
              <path
                data-thought-outline={id}
                d={pathD}
                pointerEvents="none"
                fill="none"
                stroke={color}
                strokeWidth={focus === id ? 2.8 : 1.5}
                vectorEffect="non-scaling-stroke"
                strokeOpacity={focus === id ? 1 : 0.73}
              />
            )}
            <g transform={`translate(${at.x} ${at.y})`} {...handle(id, 'Контур · ' + label)}>
              <rect x="-66" y="-13" width="132" height="26" rx="13" fill={paper} stroke={color} />
              <circle cx="-52" r="4" fill={color} />
              <text x="4" y="4" fontSize="12" fill={ink} textAnchor="middle">
                {folded.includes(id) ? '＋ ' : ''}
                {clip(label, 14)}
              </text>
            </g>
          </g>
        ))}
        {at &&
          [...new Set([...topics, ...hints.map((h) => h.id)])].map((id) => {
            const b = rects.get(id);
            if (!b) return null;
            const cx = Math.max(b.minX, Math.min(b.maxX, at.x));
            const cy = Math.max(b.minY, Math.min(b.maxY, at.y));
            const chosen = topics.includes(id);
            const hint = hints.find((h) => h.id === id);
            if (ghost?.field) {
              return (
                <FieldHalo
                  key={id}
                  box={b}
                  at={at}
                  zoom={zoom}
                  selected={chosen}
                  question={ghost.field.question}
                  intensity={hint ? Math.max(0, 1 - hint.distance / 160) : 0}
                />
              );
            }
            const opacity = chosen ? 1 : Math.max(0, 1 - (hint?.distance ?? 0) / 160);
            return (
              <g key={id} opacity={opacity}>
                <path
                  d={`M${at.x} ${at.y} Q${at.x} ${cy} ${cx} ${cy}`}
                  fill="none"
                  stroke={accent}
                  strokeWidth="1.7"
                  strokeDasharray={chosen ? '6 4' : '2 7'}
                />
                <rect
                  x={b.minX}
                  y={b.minY}
                  width={b.maxX - b.minX}
                  height={b.maxY - b.minY}
                  rx="16"
                  stroke={accent}
                  strokeWidth={chosen ? 2 : 1}
                  fill={accent}
                  fillOpacity=".07"
                />
              </g>
            );
          })}
        {model.placements.map((item) => (
          <g
            key={item.id}
            {...handle(item.id, 'Проекция · ' + item.title + ' · ' + item.topics)}
            transform={`translate(${item.position.x} ${item.position.y})`}
            opacity={ghost && focus === item.id ? 0.38 : 1}
          >
            <rect
              x="-105"
              y="-51"
              width="210"
              height="102"
              rx="16"
              stroke={accent}
              strokeWidth={focus === item.id ? 2.5 : 1}
              fill={paper}
            />
            <text fontSize="11" x="-89" y="-29" fill={accent}>
              ↗ ПРОЕКЦИЯ
            </text>
            <text fontSize="13" fontWeight="600" x="-89" y="-7" fill={ink}>
              {clip(item.title, 22)}
            </text>
            <text fontSize="12" x="-89" y="15" fill={accent}>
              {clip(item.topics || 'Без окружения')}
            </text>
            <text fontSize="12" x="-89" y="35" fill={ink}>
              {clip(item.note || '')}
            </text>
          </g>
        ))}
        {ghost?.field ? (
          <g transform={`translate(${ghost.at.x} ${ghost.at.y})`}>
            <FieldCard {...ghost.field} label={ghost.label} zoom={zoom} />
          </g>
        ) : (
          ghost && (
            <g transform={`translate(${ghost.at.x} ${ghost.at.y})`}>
              <rect
                x="-100"
                y="-30"
                width="200"
                height="60"
                rx="15"
                fill={paper}
                fillOpacity=".88"
                stroke={accent}
                strokeWidth="2"
                strokeDasharray="5 4"
              />
              <text textAnchor="middle" fill={accent} fontSize="11" y="-6">
                ПРЕДПРОСМОТР
              </text>
              <text textAnchor="middle" fill={ink} fontSize="13" y="16">
                {clip(ghost.label, 21)}
              </text>
            </g>
          )
        )}
      </g>
    </svg>
  );
}
