// SPDX-License-Identifier: Apache-2.0
import { useMemo, useState } from 'react';
import { projectionOf, selectedParts } from '../../core/model/projections';
import { timeline, episode, type Axis } from './episodes';
import type { PanelProps } from './Workbench';

export function Timeline({ panel }: { panel: PanelProps }) {
  const doc = panel.ctx.doc;
  const [axis, set] = useState<Axis>('occurred');
  const [from, start] = useState('');
  const [to, end] = useState('');
  const [title, name] = useState('');
  const groups = useMemo(
    () =>
      Object.values(doc.nodes).flatMap((n) => {
        const state = projectionOf(n);
        return state ? [{ id: n.id, state }] : [];
      }),
    [doc],
  );
  const rows = useMemo(() => timeline(doc, groups, axis), [doc, groups, axis]).filter(
    (r) =>
      (!from || (r.until || r.when).slice(0, 10) >= from) && (!to || r.when.slice(0, 10) <= to),
  );
  const selected = rows.filter((r) => r.key);
  function capture() {
    try {
      const { packet, related } = episode(
        title,
        groups
          .filter((g) => selected.some((r) => r.owner === g.id))
          .map((g) => ({
            source: g.id,
            state: g.state,
            keys: selected.filter((r) => r.owner === g.id).map((r) => r.key!),
            parts: selectedParts(doc, g.state),
          })),
      );
      panel.submit(packet, undefined, undefined, undefined, related);
    } catch (e) {
      panel.notice(String(e));
    }
  }
  return (
    <>
      <div className="wt-row">
        {(
          [
            ['occurred', 'События и замеры'],
            ['received', 'Получено'],
            ['accepted', 'Принято в карту'],
          ] as const
        ).map(([key, name]) => (
          <button
            key={key}
            className={axis === key ? 'primary' : ''}
            aria-pressed={axis === key}
            onClick={() => set(key)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="wt-row">
        <label>
          С
          <input
            aria-label="Первый день"
            type="date"
            value={from}
            onChange={(e) => start(e.target.value)}
          />
        </label>
        <label>
          По
          <input
            aria-label="Последний день"
            type="date"
            value={to}
            onChange={(e) => end(e.target.value)}
          />
        </label>
      </div>
      <p>
        {axis === 'occurred'
          ? 'Показаны эпизоды, события и замеры за выбранные дни. Даты берутся из источника без пересчёта часового пояса.'
          : 'Для каждого источника показана последняя принятая версия.'}
      </p>
      {!rows.length && (
        <p>
          Пока нет данных в этом периоде. Создайте событие или загрузите ряд через «Разобрать на
          части».
        </p>
      )}
      {!!selected.length && (
        <div className="wx-section">
          <small>Замеры за период · {selected.length}</small>
          <input
            placeholder="Вопрос к этому периоду"
            value={title}
            onChange={(e) => name(e.target.value)}
          />
          <button disabled={!title.trim()} onClick={capture}>
            Сохранить эпизод за период
          </button>
        </div>
      )}
      <div className="wx-time">
        {rows.map((r) => (
          <button key={r.id} onClick={() => panel.go(r.id)}>
            <span>
              <time>{r.when.replace('T', ' ')}</time>
              <strong>{r.title}</strong>
              <small>{r.detail}</small>
            </span>
            <span aria-hidden="true">↗</span>
          </button>
        ))}
      </div>
    </>
  );
}
