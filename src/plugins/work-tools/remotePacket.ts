// SPDX-License-Identifier: Apache-2.0
import {
  fieldsPacket,
  markdownPacket,
  seriesPacket,
  tablePacket,
  type Reading,
  type Mode,
} from './projectionSources';
import { events } from './events';
import type { Packet } from '../../core/model/projections';

type DateSpec = { dateTime?: string; date?: string; timeZone?: string };
type CalendarItem = {
  id: string;
  summary: string;
  start: DateSpec;
  end: DateSpec;
  recurringEventId?: string;
  originalStartTime?: DateSpec;
};
export function remotePacket(
  id: string,
  label: string,
  fields: string[],
  result: Record<string, unknown>,
  request: { text: string; id: string } | undefined,
  mode: Mode = 'records',
  key = 0,
): Packet {
  const message = String(result.text ?? '');
  const identity = JSON.stringify(fields);
  if (result.issue && typeof result.issue === 'object') {
    const issue = result.issue as {
      title: string;
      body: string;
      state: string;
      number: number;
      repository: string;
      updated: string;
      author: string;
      labels: string[];
    };
    const key = issue.repository + '#' + issue.number;
    const p = fieldsPacket(
      'GitHub',
      key,
      key + ' · ' + issue.title.slice(0, 90),
      {
        Задача: issue.title,
        Состояние: issue.state,
        Описание: issue.body,
        Автор: issue.author,
        Метки: issue.labels.join(', '),
      },
      'activity',
    );
    p.revision = issue.updated;
    p.url = 'https://github.com/' + issue.repository + '/issues/' + issue.number;
    p.limits.push(
      'Сохранится текст задачи без комментариев и файлов. Получатели карты увидят и закрытые данные.',
    );
    return p;
  }
  if (request) {
    if (result.allDay === true) {
      const end = new Date(fields[0] + 'T00:00:00Z');
      end.setUTCDate(end.getUTCDate() + 1);
      return events(request.text.split('\n')[0], label, request.id, [
        {
          key: request.id,
          summary: request.text,
          start: fields[0],
          end: end.toISOString().slice(0, 10),
          zone: 'Весь день',
        },
      ]);
    }
    return fieldsPacket(
      label,
      request.id,
      label,
      { Отправлено: request.text, Ответ: message },
      'exchange',
    );
  }
  if (Array.isArray(result.rows))
    return tablePacket(
      id,
      identity,
      label + ' · ' + fields[1],
      result.rows.map((row) => row.map(String)),
      mode,
      key,
    );
  if (Array.isArray(result.readings)) {
    const sensor = id === 'home-assistant';
    const subject = sensor ? fields[1] : fields.join(', ');
    // Never persist a private endpoint path or authorization header.
    const origin = sensor ? new URL(fields[0]).origin : '';
    return seriesPacket(
      label,
      origin + '/' + subject,
      label + ' · ' + subject,
      result.readings as Reading[],
    );
  }
  if (Array.isArray(result.events)) {
    return events(
      label,
      label,
      identity,
      (result.events as CalendarItem[]).map((v) => ({
        key: v.id,
        summary: v.summary,
        start: v.start.dateTime ?? v.start.date ?? '',
        end: v.end.dateTime ?? v.end.date ?? '',
        zone: v.start.timeZone ?? (v.start.date ? 'Весь день' : 'Смещение в дате'),
        rule: v.recurringEventId,
        original: v.originalStartTime?.dateTime ?? v.originalStartTime?.date,
      })),
      result.partial === true,
    );
  }
  if (typeof result.markup === 'string') {
    const t = document.createElement('template');
    t.innerHTML = result.markup;
    for (const n of t.content.querySelectorAll('script,style,iframe,object')) n.remove();
    for (const n of t.content.querySelectorAll('h1,h2,h3,h4,h5,h6'))
      n.prepend('\n\n' + '#'.repeat(Number(n.tagName[1])) + ' ');
    for (const n of t.content.querySelectorAll('p,li,br,h1,h2,h3,h4,h5,h6')) n.append('\n\n');
    const p = markdownPacket(t.content.textContent ?? '', message, label, identity);
    p.revision = String(result.revision ?? '');
    p.limits.push('Текст разделов без макросов и внешних вложений.');
    return p;
  }
  if (result.record && typeof result.record === 'object')
    return fieldsPacket(
      label,
      identity,
      message.split('\n')[0].slice(0, 100),
      result.record as Record<string, unknown>,
      result.activity === true ? 'activity' : 'evidence',
    );
  return fieldsPacket(label, identity, label, { Текст: message });
}
