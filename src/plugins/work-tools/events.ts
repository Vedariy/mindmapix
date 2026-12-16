// SPDX-License-Identifier: Apache-2.0
import ICAL from 'ical.js';
import { packet, prepared } from './projectionSources';
export interface EventRow {
  key: string;
  summary: string;
  start: string;
  end: string;
  zone: string;
  rule?: string;
  original?: string;
  state?: string;
}
export function events(
  title: string,
  provider: string,
  identity: string,
  rows: EventRow[],
  partial = false,
) {
  const p = packet('event', provider, identity, title);
  for (const item of rows) {
    const { key } = item;
    p.parts.push({ key, role: 'event', field: 'Событие', text: item.summary || 'Событие' });
    for (const [field, value] of Object.entries({
      Начало: item.start,
      Конец: item.end,
      Зона: item.zone,
      Повтор: item.rule,
      План: item.original,
      Статус: item.state || 'Запланировано',
    })) {
      if (value)
        p.parts.push({
          key: JSON.stringify([key, field]),
          parent: key,
          text: field + ' · ' + value,
          field,
          role: 'cell',
        });
    }
  }
  p.readings = [
    { title: 'События', keys: rows.map((r) => r.key) },
    { title: 'Время', keys: p.parts.filter((a) => a.field === 'Начало').map((a) => a.key) },
  ];
  if (partial) p.limits.push('Показана часть расписания. Не пришедшие события останутся на карте.');
  p.limits.push(
    'Даты без времени обозначают весь день. Конечная дата такого периода в него не входит.',
  );
  return prepared(p);
}
export function parseCalendar(raw: string, title: string) {
  if (!raw.trim().startsWith('BEGIN:VCALENDAR')) throw Error('Нужен файл ICS.');
  const source = new ICAL.Component(ICAL.parse(raw.trim()));
  const all = source.getAllSubcomponents('vevent');
  if (all.length > 500) throw Error('Выберите фрагмент не более чем с 500 событиями.');
  const rows: EventRow[] = [];
  let partial = false;
  for (const c of all) {
    if (c.hasProperty('recurrence-id')) continue;
    const uid = String(c.getFirstPropertyValue('uid') ?? '');
    if (!uid) throw Error('В событии отсутствует UID.');
    const exceptions = all.filter(
      (x) => x.hasProperty('recurrence-id') && x.getFirstPropertyValue('uid') === uid,
    );
    const e = new ICAL.Event(c, { exceptions });
    const rule = c.getFirstPropertyValue('rrule')?.toString();
    if (!c.hasProperty('dtstart')) throw Error('Нужна дата начала события.');
    if (
      c.getAllProperties('rrule').length > 1 ||
      (rule &&
        (rule.length > 512 ||
          !/FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;|$)/.test(rule) ||
          /BY(SECOND|MINUTE|HOUR)=|INTERVAL=0(;|$)/.test(rule)))
    )
      throw Error('Выберите более простой повтор с шагом от одного дня.');
    const it = e.iterator();
    for (let count = 0; count <= 100; count++) {
      const occurrence = it.next();
      if (!occurrence) break;
      if (rows.length >= 100 || count === 100) {
        partial = true;
        break;
      }
      const info = e.getOccurrenceDetails(occurrence);
      const start = info.startDate;
      const zone = info.item.component.getFirstProperty('dtstart')?.getParameter('tzid');
      rows.push({
        key: JSON.stringify([uid, e.isRecurring() ? occurrence.toString() : 'single']),
        summary: info.item.summary,
        start: start.toString(),
        end: info.endDate.toString(),
        zone: start.isDate
          ? 'Весь день'
          : String(zone ?? (start.toString().endsWith('Z') ? 'UTC' : 'Местное время')),
        rule,
        original: occurrence.toString() !== start.toString() ? occurrence.toString() : undefined,
        state:
          info.item.component.getFirstPropertyValue('status') === 'CANCELLED'
            ? 'Отменено'
            : undefined,
      });
      if (!e.isRecurring()) break;
    }
    if (partial) break;
  }
  return events(title, 'ICS', title, rows, partial);
}
