// SPDX-License-Identifier: Apache-2.0
import { useMemo, useState } from 'react';
import type { PanelProps } from './Workbench';
import type { Packet } from '../../core/model/projections';
import { AcceptPacket } from './ProjectionView';
import { events, parseCalendar } from './events';
import {
  dialoguePacket,
  localFramePacket,
  markdownPacket,
  parseDelimited,
  seriesPacket,
  tablePacket,
} from './projectionSources';
import { sampleFrame } from './sampleFrame';
import { sampleIssue } from './sampleIssue';

const formats = {
  records: 'Таблица · записи',
  matrix: 'Матрица',
  series: 'Ряд наблюдений',
  note: 'Текст · Markdown / Obsidian',
  ics: 'Календарь · ICS',
  event: 'Событие вручную',
  telegram: 'Реплики · Telegram JSON',
  figma: 'Фрейм · JSON',
  issue: 'GitHub · учебная задача',
  reading: 'Измерение вручную',
};
type Format = keyof typeof formats;
const localExamples = {
  records: 'Грядка;Площадь, м²;Культура\nДальняя;6;Базилик\nУ дома;4;Мята',
  matrix: 'Грядка;17 июня;18 июня\nДальняя;24;25\nУ дома;23;36',
  series:
    'Время;Объект;Значение;Единица;Способ\n2026-06-17T08:00;Дальняя;24;%;Датчик\n2026-06-17T08:30;Дальняя;;%;Пропуск\n2026-06-17T09:00;Дальняя;25;%;Датчик',
  note: '# Полив\nКак поливать сад в отъезде?\n\n## Проверка\nСравнить влажность до и после. См. [[#Полив]].',
  telegram: JSON.stringify(
    {
      messages: [
        { id: 1, from: 'Автор', text: 'Когда начнётся полив?' },
        { id: 2, from: 'Редактор', text: 'Покажем время рядом с кнопкой.', reply_to_message_id: 1 },
      ],
    },
    null,
    2,
  ),
  ics: 'BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:garden\nDTSTART;VALUE=DATE:20260617\nDTEND;VALUE=DATE:20260618\nSUMMARY:Проверить полив\nRRULE:FREQ=DAILY;COUNT=3\nEND:VEVENT\nEND:VCALENDAR',
  figma: JSON.stringify(sampleFrame('7'), null, 2),
};
export function ImportPanel({ panel }: { panel: PanelProps }) {
  const [format, change] = useState<Format>('records');
  const [title, name] = useState('');
  const [raw, fill] = useState('');
  const [keyCol, index] = useState(0);
  const [date, start] = useState('');
  const [end, until] = useState('');
  const [unit, measure] = useState('');
  const [number, value] = useState('');
  const [error, say] = useState('');
  const [draft, show] = useState<{ packet: Packet; at: string }>();
  const table = format === 'records' || format === 'series' || format === 'matrix';
  const manual = format === 'event' || format === 'reading';
  const header = useMemo(() => {
    try {
      return table ? (parseDelimited(raw)[0] ?? []) : [];
    } catch {
      return [];
    }
  }, [table, raw]);
  const clear = () => {
    show(undefined);
    say('');
  };
  function parse() {
    try {
      const label = title.trim() || formats[format];
      if (!manual && raw.length > 520000) throw Error('Выберите фрагмент до 500 КБ.');
      let p: Packet;
      switch (format) {
        case 'issue':
          return;
        case 'records':
        case 'matrix':
        case 'series':
          p = tablePacket('CSV', label, label, parseDelimited(raw), format, keyCol);
          break;
        case 'note':
          p = markdownPacket(raw, label);
          break;
        case 'ics':
          p = parseCalendar(raw, label);
          break;
        case 'telegram':
          p = dialoguePacket(JSON.parse(raw), label);
          break;
        case 'figma':
          p = localFramePacket(raw);
          break;
        case 'event':
          if (!date || !end || end <= date)
            throw Error('Укажите начало и более позднее окончание.');
          p = events(label, 'Вручную', label, [
            {
              key: label,
              summary: label,
              start: date,
              end,
              zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            },
          ]);
          break;
        case 'reading':
          if (!date || !unit.trim()) throw Error('Укажите время и единицу измерения.');
          p = seriesPacket('Вручную', label, label, [
            { subject: label, time: date, value: number, unit, method: 'Вручную' },
          ]);
          break;
      }
      show({ packet: p, at: new Date().toISOString() });
      say('');
    } catch (e) {
      say(String(e));
    }
  }
  return (
    <>
      <select
        aria-label="Вид материала"
        value={format}
        onChange={(e) => {
          change(e.target.value as Format);
          index(0);
          clear();
        }}
      >
        {Object.entries(formats).map(([key, text]) => (
          <option value={key} key={key}>
            {text}
          </option>
        ))}
      </select>
      {format === 'issue' ? (
        <>
          <p>Две версии вымышленной задачи № 42. Запросов к GitHub нет.</p>
          <div className="wt-row">
            {(['open', 'closed'] as const).map((state) => (
              <button
                key={state}
                onClick={() => show({ packet: sampleIssue(state), at: new Date().toISOString() })}
              >
                {state === 'open' ? 'Версия 1 · открыта' : 'Версия 2 · закрыта'}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <input
            placeholder="Название или имя источника"
            aria-label="Название материала"
            value={title}
            onChange={(e) => {
              name(e.target.value);
              clear();
            }}
          />
          {manual ? (
            <>
              <label>
                Начало
                <input
                  aria-label="Начало"
                  type="datetime-local"
                  value={date}
                  onChange={(e) => {
                    start(e.target.value);
                    clear();
                  }}
                />
              </label>
              {format === 'event' ? (
                <label>
                  Конец
                  <input
                    type="datetime-local"
                    value={end}
                    onChange={(e) => {
                      until(e.target.value);
                      clear();
                    }}
                  />
                </label>
              ) : (
                <>
                  <input
                    placeholder="Значение · пусто для пропуска"
                    value={number}
                    onChange={(e) => {
                      value(e.target.value);
                      clear();
                    }}
                  />
                  <input
                    placeholder="Единица"
                    value={unit}
                    onChange={(e) => {
                      measure(e.target.value);
                      clear();
                    }}
                  />
                </>
              )}
            </>
          ) : (
            <>
              <input
                type="file"
                aria-label="Файл для разбора"
                accept=".md,.txt,.tsv,.csv,.json,.ics"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  clear();
                  if (f.size > 512000) return say('Выберите файл до 500 КБ.');
                  try {
                    const str = await f.text();
                    const ext = f.name.toLowerCase().split('.').at(-1);
                    name(f.name);
                    index(0);
                    fill(str);
                    if (ext === 'ics') change('ics');
                    else if (ext === 'md' || ext === 'txt') change('note');
                    else if (ext === 'json')
                      change(/"messages"\s*:/.test(str) ? 'telegram' : 'figma');
                    else if (!table) change('records');
                  } catch {
                    say('Не получилось прочитать файл.');
                  }
                }}
              />
              {format === 'series' && (
                <small>
                  Колонки по порядку · время, объект, значение, единица, способ получения, выпуск
                  прогноза (если есть).
                </small>
              )}
              <textarea
                rows={6}
                aria-label="Фрагмент для разбора"
                value={raw}
                placeholder="Вставьте фрагмент или откройте пример"
                onChange={(e) => {
                  fill(e.target.value);
                  clear();
                }}
              />
              {table && header.length > 0 && format !== 'series' && (
                <label>
                  Ключ строки
                  <select
                    value={keyCol}
                    onChange={(e) => {
                      index(Number(e.target.value));
                      clear();
                    }}
                  >
                    {header.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="wt-row">
                <button
                  onClick={() => {
                    fill(localExamples[format]);
                    name('Полив · ' + formats[format]);
                    clear();
                    index(0);
                  }}
                >
                  Пример{format === 'figma' ? ' · v7' : ''}
                </button>
                {format === 'figma' && (
                  <button
                    onClick={() => {
                      fill(JSON.stringify(sampleFrame('8'), null, 2));
                      clear();
                    }}
                  >
                    Пример · v8
                  </button>
                )}
              </div>
            </>
          )}
          <button className="primary" onClick={parse}>
            Разобрать
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {draft && (
        <AcceptPacket
          doc={panel.ctx.doc}
          p={draft.packet}
          at={draft.at}
          submit={panel.submit}
          parent={panel.ids[0]}
        />
      )}
    </>
  );
}
