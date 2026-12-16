// SPDX-License-Identifier: Apache-2.0
import { useId, useRef, useState } from 'react';
import type { Point } from '../../core/model/types';
import { clip, type Box } from './scene';

const questions = ['Что помогает?', 'Что мешает?'];

// These are ways to display a question, never a classification of a neighbour.
const lenses = [
  { color: 'var(--ts-tone)', dash: '2 6' },
  { color: 'var(--ts-sky)', dash: undefined },
  { color: 'var(--ts-violet)', dash: '10 5 2 5' },
  { color: 'var(--ts-gold)', dash: '5 4' },
];
function lens(question: string) {
  if (!question.trim()) return lenses[0];
  const index = questions.indexOf(question.trim());
  return lenses[index === -1 ? 3 : index + 1];
}

export function QuestionPicker({
  question,
  change,
}: {
  question: string;
  change: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div
      className="ts-question"
      style={{ '--ts-lens': lens(question).color } as React.CSSProperties}
    >
      <div className="ts-tags">
        <button
          ref={trigger}
          aria-expanded={editing}
          aria-label={editing ? 'Свернуть вопрос' : question ? 'Изменить вопрос' : 'Задать вопрос'}
          onClick={() => setEditing(!editing)}
          className="ts-question-open"
        >
          <span>{question.trim() || 'Свободно'}</span>
          <small>{editing ? 'Свернуть' : question ? 'Изменить' : 'Задать вопрос'}</small>
        </button>
      </div>
      {editing && (
        <>
          <div className="ts-tags">
            {questions.map((q) => (
              <button
                key={q}
                aria-pressed={question === q}
                onClick={() => change(question === q ? '' : q)}
              >
                {q}
              </button>
            ))}
          </div>
          <input
            type="text"
            aria-label="Свой вопрос"
            autoComplete="off"
            spellCheck={false}
            placeholder="Или свой вопрос…"
            value={question}
            onChange={(e) => change(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                trigger.current?.focus();
                setEditing(false);
              }
            }}
          />
          {!question && <p>Вопрос исчезнет после примерки.</p>}
        </>
      )}
      {question && (
        <button
          className="ts-quiet"
          onClick={() => {
            change('');
            trigger.current?.focus();
            setEditing(false);
          }}
        >
          Без вопроса
        </button>
      )}
    </div>
  );
}

export function FieldHalo({
  box,
  at,
  zoom,
  intensity,
  question,
  selected,
}: {
  box: Box;
  at: Point;
  zoom: number;
  intensity: number;
  question: string;
  selected: boolean;
}) {
  const id = 'field-' + useId().replace(/:/g, '');
  const { color, dash } = lens(question);
  const x = (box.minX + box.maxX) / 2;
  const y = (box.minY + box.maxY) / 2;
  const pad = (12 + intensity * 20) / zoom;
  const rx = (box.maxX - box.minX) / 2 + pad;
  const ry = (box.maxY - box.minY) / 2 + pad;
  const pull = 0.13 * intensity;
  return (
    <g pointerEvents="none" aria-hidden="true" data-field-halo={selected ? 'selected' : 'nearby'}>
      <radialGradient id={id}>
        <stop offset="0%" stopColor={color} stopOpacity=".025" />
        <stop offset="68%" stopColor={color} stopOpacity=".15" />
        <stop offset="100%" stopColor={color} stopOpacity="0" />
      </radialGradient>
      <g
        opacity={intensity}
        transform={`translate(${x + (at.x - x) * pull} ${y + (at.y - y) * pull})`}
      >
        <ellipse rx={rx * 1.3} ry={ry * 1.3} fill={`url(#${id})`} />
        {[1, 1.16].map((scale) => (
          <ellipse
            key={scale}
            rx={rx * scale}
            ry={ry * scale}
            fill="none"
            stroke={color}
            strokeOpacity={scale === 1 ? 0.72 : 0.32}
            strokeDasharray={dash}
            vectorEffect="non-scaling-stroke"
            strokeWidth={1.5}
          />
        ))}
      </g>
      {selected && (
        <g transform={`translate(${x} ${box.minY - 10 / zoom}) scale(${1 / zoom})`}>
          <circle r="9" fill="var(--ts-tone)" />
          <path d="M-4 0l3 3 5-6" fill="none" stroke="var(--ts-paper)" strokeWidth="2" />
        </g>
      )}
    </g>
  );
}

export function FieldCard({
  question,
  label,
  parts,
  zoom,
}: {
  question: string;
  label: string;
  parts: string[];
  zoom: number;
}) {
  const { color } = lens(question);
  const lines = parts.length > 1 ? parts.slice(0, 3) : [];
  const half = 30 + lines.length * 9;
  return (
    <g data-field-card="" transform={`scale(${1 / zoom})`} style={{ cursor: 'grab' }}>
      <rect
        x={-101}
        y={-half}
        width={202}
        height={half * 2}
        rx="18"
        fill="var(--ts-paper)"
        fillOpacity=".95"
        stroke={color}
        strokeWidth="1.7"
        strokeDasharray="6 4"
      />
      <g transform={`translate(0 ${-half})`} textAnchor="middle">
        <text x="-84" y="22" fontSize="17" fill={color}>
          ⠿
        </text>
        <text fill={color} fontSize="12" y="21">
          {clip(question.trim() || 'Примерка', 22)}
        </text>
        <text fill="var(--ts-ink)" fontWeight="600" fontSize="13" y="43">
          {clip(label, 21)}
        </text>
        {lines.map((line, i) => (
          <text key={i} fill="var(--ts-dim)" fontSize="12" y={62 + i * 18}>
            {clip(line, i === 2 && parts.length > 3 ? 16 : 23)}
            {i === 2 && parts.length > 3 ? '  +' + (parts.length - 3) : ''}
          </text>
        ))}
      </g>
    </g>
  );
}
