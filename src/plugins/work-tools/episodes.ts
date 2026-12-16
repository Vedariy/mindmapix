// SPDX-License-Identifier: Apache-2.0
import { accepted, selectedParts, type Projection } from '../../core/model/projections';
import type { MapDocument } from '../../core/model/types';
import { packet, prepared, valueOf } from './projectionSources';

type Live = ReturnType<typeof selectedParts>;
type Selection = { keys: string[]; parts: Live; state: Projection; source: string };
export function episode(question: string, selected: Selection[]) {
  const q = packet('evidence', 'Эпизод', crypto.randomUUID(), question.trim());
  const related: { id: string; source: string }[] = [];
  const dates: string[] = [];
  for (const { keys, parts, state, source } of selected) {
    if (!keys.length) continue;
    const src = accepted(state);
    const key = 's' + source;
    q.parts.push({
      key,
      text: src.title + ' · ' + src.provider + ' · ' + state.received,
      role: 'source',
    });
    for (const a of parts.filter((v) => keys.includes(v.key))) {
      if (a.role === 'measurement' && Number.isFinite(Date.parse(a.text))) dates.push(a.text);
      const rowKey = key + '/' + a.key;
      q.parts.push({ key: rowKey, parent: key, text: a.text, role: 'excerpt' });
      related.push({ id: a.nodeId, source: rowKey });
      for (const v of parts.filter((v) => v.parent === a.key))
        q.parts.push({ key: rowKey + '/' + v.key, parent: rowKey, text: v.text, role: 'value' });
    }
  }
  if (!related.length || !q.title) throw Error('Выберите строки и назовите эпизод.');
  if (dates.length) {
    dates.sort((a, b) => Date.parse(a) - Date.parse(b));
    q.interval = { start: dates[0], end: dates[dates.length - 1] };
  }
  q.readings = [{ title: 'Основания', keys: related.map((v) => v.source) }];
  return { packet: prepared(q), related };
}
export type Axis = 'occurred' | 'received' | 'accepted';
export function timeline(
  doc: MapDocument,
  groups: { id: string; state: Projection }[],
  axis: Axis,
) {
  const out: {
    id: string;
    when: string;
    until?: string;
    title: string;
    detail: string;
    owner: string;
    key?: string;
  }[] = [];
  for (const { state, id } of groups) {
    const p = accepted(state);
    if (axis !== 'occurred') {
      out.push({ id, owner: id, when: state[axis], title: doc.nodes[id].text, detail: p.provider });
      continue;
    }
    if (p.interval) {
      out.push({
        id,
        owner: id,
        when: p.interval.start,
        until: p.interval.end,
        title: doc.nodes[id].text,
        detail: 'Эпизод · по ' + p.interval.end,
      });
      continue;
    }
    if (!['event', 'series'].includes(p.kind)) continue;
    const parts = selectedParts(doc, state);
    for (const a of parts.filter((v) => !v.parent)) {
      const data = parts.filter((v) => v.parent === a.key);
      const field = (name: string) => {
        const v = data.find((x) => x.field === name);
        return v ? valueOf(v) : '';
      };
      if (p.kind === 'event') {
        const end = field('Конец');
        // The end date of an all-day event is exclusive.
        const until =
          /^\d{4}-\d{2}-\d{2}$/.test(end) && Number.isFinite(Date.parse(end))
            ? new Date(Date.parse(end) - 1).toISOString()
            : end;
        out.push({
          id: a.nodeId,
          owner: id,
          when: field('Начало'),
          until,
          title: a.text,
          detail: [
            field('Конец') && 'до ' + field('Конец'),
            field('Зона'),
            field('Статус'),
            field('План') && 'ранее ' + field('План'),
          ]
            .filter(Boolean)
            .join(' · '),
        });
      } else {
        const [subject, v, unit, method, issue] = [1, 2, 3, 4, 5].map((i) => {
          const cell = data.find((x) => x.column === i);
          return cell ? valueOf(cell) : '';
        });
        const gap = !v || ['unavailable', 'unknown'].includes(v);
        out.push({
          id: a.nodeId,
          key: a.key,
          owner: id,
          when: a.text,
          title: subject || p.title,
          detail: [
            gap ? 'Нет замера' : v + ' ' + (unit ?? ''),
            method,
            issue && 'выпуск ' + issue,
            p.provider,
          ]
            .filter(Boolean)
            .join(' · '),
        });
      }
    }
  }
  return out.sort((a, b) => {
    const t = Date.parse(a.when) - Date.parse(b.when);
    return Number.isFinite(t) ? t : a.when.localeCompare(b.when);
  });
}
