// SPDX-License-Identifier: Apache-2.0

import { useState } from 'react';
import { AgentPanel } from './AgentPanel';
import { ExternalTools } from './ExternalTools';
import { caption, download } from './model';
import type { PanelProps } from './Workbench';
import { fieldsPacket } from './projectionSources';

export function calendar(title: string, day: string) {
  const date = (s: Date) => s.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const summary = title.replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MindMapix//EN',
    'BEGIN:VEVENT',
    'UID:' + crypto.randomUUID() + '@mindmapix',
    'DTSTAMP:' + date(new Date()),
    'DTSTART;VALUE=DATE:' + day.replaceAll('-', ''),
    'SUMMARY:' + summary,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
export function Exchange(panel: PanelProps) {
  const { ctx, ids, addThought, acceptObservation, notice } = panel;
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [day, setDay] = useState('');
  const [body, edit] = useState(ids.map((id) => caption(ctx.doc.nodes[id])).join('\n\n'));
  return (
    <>
      <h3>Из браузера или заметок</h3>
      <input
        type="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="Ссылка на источник"
      />
      <textarea
        rows={4}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Вставьте фрагмент, наблюдение, вопрос…"
      />
      <input
        type="file"
        aria-label="Открыть заметку или таблицу"
        accept=".md,.txt,.csv,.tsv"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          if (f.size > 512000) return notice('Выберите фрагмент до 500 КБ.');
          setText(await f.text());
        }}
      />
      <button
        className="primary"
        disabled={!text.trim() && !url.trim()}
        onClick={() => {
          if (url && !/^https?:\/\/\S+$/i.test(url.trim()))
            return notice('Нужна ссылка HTTP или HTTPS');
          if (url && text.trim()) {
            const p = fieldsPacket('Браузер', url.trim(), text.trim().split('\n')[0].slice(0, 70), {
              Фрагмент: text.trim(),
              Источник: url.trim(),
            });
            panel.submit({ ...p, url: url.trim() });
          } else if (addThought(text.trim() || url.trim(), url.trim() || undefined)) {
            setText('');
            setUrl('');
            notice('Добавлено к выбранной мысли.');
          }
        }}
      >
        Добавить в карту
      </button>
      <h3>Выбранный фрагмент</h3>
      <textarea
        rows={4}
        aria-label="Передаваемый текст"
        value={body}
        onChange={(e) => edit(e.target.value)}
      />
      <div className="wt-row">
        <button disabled={!body.trim()} onClick={() => download(body, 'MindMapix.md')}>
          Markdown
        </button>
        <a
          href={
            'obsidian://new?name=' +
            encodeURIComponent(
              'MindMapix ' + new Date().toISOString().slice(0, 19).replaceAll(':', '-'),
            ) +
            '&content=' +
            encodeURIComponent(body)
          }
        >
          Создать в Obsidian ↗
        </a>
      </div>
      <div className="wt-row">
        <input
          aria-label="Дата проверки"
          type="date"
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
        <button
          disabled={!day || !body.trim()}
          onClick={() => download(calendar(body, day), 'MindMapix.ics')}
        >
          В календарь · ICS
        </button>
      </div>
      <a
        href={
          'https://t.me/share/url?url=' +
          encodeURIComponent(/^https?:\/\//.test(url) ? url : '') +
          '&text=' +
          encodeURIComponent(body)
        }
        rel="noreferrer"
        target="_blank"
      >
        Выбрать получателя в Telegram ↗
      </a>
      <ExternalTools panel={panel} text={body} accept={acceptObservation} />
      {ctx.doc.settings.aiAccessPolicy === 'air-gapped' ? (
        <p>Доступ агента отключён политикой этой карты.</p>
      ) : (
        <AgentPanel
          body={body}
          accept={(text, question, id, action) =>
            panel.submit(
              fieldsPacket(
                'MCP / HTTP',
                id,
                'Ответ агента · ' + action,
                { Запрос: question, Ответ: text },
                'exchange',
              ),
              undefined,
              undefined,
              undefined,
              undefined,
              true,
            )
          }
          notice={notice}
        />
      )}
    </>
  );
}
