// SPDX-License-Identifier: Apache-2.0

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  caption,
  checklist,
  download,
  item,
  markdown,
  repeat,
  type Checklist,
  type Check,
} from './model';
import type { PanelProps } from './Workbench';
import { useCardConnections, Availability } from './Connection';
export function ChecklistEditor({ ctx, ids, current, commit, notice, go, cardId }: PanelProps) {
  const { doc } = ctx;
  const connections = useCardConnections().filter((a) => a.tasks);
  const [list, set] = useState<Checklist>(() =>
    current?.kind === 'checklist' ? current : checklist(doc, ids),
  );
  const [text, setText] = useState('');
  const update = (id: string, patch: Partial<Check>) =>
    set((l) => ({ ...l, items: l.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  function append() {
    if (text.trim()) {
      set((l) => ({ ...l, items: [...l.items, item(text.trim())] }));
      setText('');
    }
  }
  const done = list.items.filter((i) => i.done).length;
  const disabled =
    !list.title.trim() || !list.items.length || list.items.some((i) => !i.title.trim());
  return (
    <>
      <input
        aria-label="Название чеклиста"
        value={list.title}
        onChange={(e) => set({ ...list, title: e.target.value })}
      />
      <div className="wt-row">
        <progress value={done} max={list.items.length || 1} />
        <small>
          {done} из {list.items.length}
        </small>
      </div>
      <div className="wt-checks">
        {list.items.map((i) => (
          <div key={i.id}>
            <div className="wt-row">
              <input
                type="checkbox"
                aria-label={'Выполнено · ' + i.title}
                checked={i.done}
                onChange={() => update(i.id, { done: !i.done })}
              />
              <input
                value={i.title}
                aria-label="Пункт чеклиста"
                className={i.done ? 'wt-done' : ''}
                onChange={(e) => update(i.id, { title: e.target.value })}
              />
              <button
                aria-label={'Убрать пункт ' + i.title}
                onClick={() => set({ ...list, items: list.items.filter((v) => v.id !== i.id) })}
              >
                <Trash2 size={15} />
              </button>
            </div>
            <details open={i.result ? true : undefined}>
              <summary>Результат и источник</summary>
              <textarea
                placeholder="Наблюдение, замечание или результат"
                value={i.result}
                onChange={(e) => update(i.id, { result: e.target.value })}
              />
              {i.source && (
                <button disabled={!doc.nodes[i.source]} onClick={() => go(i.source!, false)}>
                  ↗ {doc.nodes[i.source] ? caption(doc.nodes[i.source]) : 'Источник недоступен'}
                </button>
              )}
            </details>
          </div>
        ))}
      </div>
      <div className="wt-row">
        <input
          value={text}
          placeholder="Добавить пункт"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') append();
          }}
        />
        <button aria-label="Добавить пункт" onClick={append}>
          <Plus size={17} />
        </button>
      </div>
      <div className="wt-row">
        <button
          disabled={disabled}
          onClick={() => {
            set(repeat(list));
          }}
        >
          Новое прохождение
        </button>
        <button disabled={disabled} onClick={() => download(markdown(list), list.title + '.md')}>
          Скачать .md
        </button>
      </div>
      {list.history.map((h) => (
        <details key={h.date}>
          <summary>{new Date(h.date).toLocaleString('ru')}</summary>
          <pre>{markdown({ ...list, items: h.items })}</pre>
        </details>
      ))}

      {connections.map((a) => {
        const Tasks = a.tasks!;
        const saved =
          cardId &&
          current?.kind === 'checklist' &&
          current.items.map((i) => i.id).join() === list.items.map((i) => i.id).join();
        return (
          <Availability key={a.id} adapter={a}>
            {saved ? (
              <Tasks
                scope={doc.id + ':' + cardId}
                items={list.items.map(({ id, title, done }) => ({ id, title, done }))}
                disabled={disabled}
                accept={(id, done) => update(id, { done })}
                notice={notice}
              />
            ) : (
              <p>Сохраните пункты перед подключением к {a.label}.</p>
            )}
          </Availability>
        );
      })}
      <button className="primary wt-save" disabled={disabled} onClick={() => commit(list)}>
        Сохранить чеклист
      </button>
    </>
  );
}
