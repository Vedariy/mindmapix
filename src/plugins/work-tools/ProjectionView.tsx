// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react';
import {
  accepted,
  activeParts,
  differences,
  matches,
  projectionNodes,
  projectionOf,
  relatedToChanges,
  selectedParts,
  type Choices,
  type Packet,
  type Part,
  type Projection,
  type Resolution,
} from '../../core/model/projections';
import type { MapDocument } from '../../core/model/types';
import { valueOf } from './projectionSources';
import { episode } from './episodes';
import type { PanelProps } from './Workbench';

type LivePart = Part & { nodeId: string };
type Submit = (p: Packet, id?: string, choices?: Choices, received?: string) => string | null;

import { Assembly } from './Assembly';
const roles: Record<string, string> = {
  FRAME: 'Фрейм',
  GROUP: 'Группа',
  INSTANCE: 'Экземпляр',
  COMPONENT: 'Компонент',
  TEXT: 'Текст',
  RECTANGLE: 'Прямоугольник',
  dependency: 'Внешнее определение',
  paragraph: 'Абзац',
  heading: 'Заголовок',
  quote: 'Реплика',
  record: 'Запись',
  measurement: 'Замер',
  event: 'Событие',
  cell: 'Поле',
  intersection: 'Ячейка',
  source: 'Источник',
  excerpt: 'Фрагмент',
  value: 'Значение',
  field: 'Поле',
};
function describe(a: Part) {
  const role = Object.hasOwn(roles, a.role) ? roles[a.role] : a.role;
  return role + (a.definition ? ' · компонент ' + a.definition : '');
}
function Breakdown({ parts }: { parts: Part[] }) {
  const depths = new Map<string, number>();
  return (
    <div className="wx-list">
      {parts.slice(0, 60).map((a) => {
        const d = a.parent ? (depths.get(a.parent) ?? 0) + 1 : 0;
        depths.set(a.key, d);
        return (
          <div key={a.key} style={{ paddingLeft: Math.min(d, 6) * 12 }}>
            <small>{describe(a)}</small>
            {a.text}
          </div>
        );
      })}
      {parts.length > 60 && <small>Показаны первые 60 из {parts.length}</small>}
    </div>
  );
}

type ReviewProps = {
  doc: MapDocument;
  p: Packet;
  state?: Projection;
  choices: Choices;
  choose: (choices: Choices) => void;
};
export function Review({ doc, p, state, choices, choose }: ReviewProps) {
  const diff = differences(doc, state, p);
  const { added, changed, conflicts, missing } = diff;
  const related = state ? relatedToChanges(doc, state, diff) : [];
  const [full, expand] = useState(false);
  return (
    <div className="wx-section">
      <h3>{p.title}</h3>
      <small>
        {p.provider} {p.revision && ' · ' + p.revision} · частей {p.parts.length} · связей{' '}
        {p.links?.length ?? 0}
      </small>
      {p.limits.map((line, i) => (
        <p key={i}>{line}</p>
      ))}
      {p.provider === 'Figma' && <Assembly parts={p.parts} />}
      <details>
        <summary>Посмотреть части</summary>
        <Breakdown parts={p.parts} />
      </details>
      <details onToggle={(e) => expand(e.currentTarget.open)}>
        <summary>Весь сохраняемый фрагмент · JSON</summary>
        {full && <pre>{JSON.stringify(p, null, 2)}</pre>}
      </details>
      {state && (
        <p>
          Новых частей {added} · правок {changed} · расхождений {conflicts.length}
        </p>
      )}
      {related.length > 0 && (
        <div className="wx-section">
          <strong>Что ещё стоит проверить · {related.length}</strong>
          <small>
            У этих узлов есть связи с изменившимися частями. Они останутся без изменений.
          </small>
          {related.map((n) => (
            <div key={n.id}>{n.text}</div>
          ))}
        </div>
      )}
      {missing.length > 0 && (
        <details>
          <summary>Нет в новом ответе · оставим на карте ({missing.length})</summary>
          {missing.map((a) => (
            <p key={a.key}>{a.text}</p>
          ))}
        </details>
      )}
      {conflicts.map((c) => (
        <div className="wx-conflict" key={c.key}>
          <small>Раньше · {c.base}</small>
          <div>В карте · {c.local}</div>
          <div>В источнике · {c.incoming}</div>
          <select
            aria-label={'Выбрать версию · ' + c.key}
            value={choices.get(c.key) ?? ''}
            onChange={(e) => {
              const map = new Map(choices);
              if (e.target.value) map.set(c.key, e.target.value as Resolution);
              else map.delete(c.key);
              choose(map);
            }}
          >
            <option value="">Выберите версию</option>
            <option value="local">Сохранить местную</option>
            <option value="incoming">Принять входящую</option>
            <option value="both">Оставить обе</option>
          </select>
        </div>
      ))}
    </div>
  );
}
export function AcceptPacket({
  doc,
  p,
  submit,
  at,
  parent,
}: {
  doc: MapDocument;
  p: Packet;
  submit: Submit;
  at?: string;
  parent: string;
}) {
  const targets = Object.values(doc.nodes).filter((n) => {
    const s = projectionOf(n);
    return s && matches(s, p);
  });
  const preferred = targets.filter((n) => n.id === parent || n.parentId === parent);
  const [target, pick] = useState(
    preferred.length === 1 ? preferred[0].id : targets.length === 1 ? targets[0].id : '',
  );
  const [choices, choose] = useState<Choices>(new Map());
  const state = projectionOf(doc.nodes[target]);
  const same = state && JSON.stringify(accepted(state)) === JSON.stringify(p);
  const unresolved = state && differences(doc, state, p).conflicts.some((c) => !choices.has(c.key));
  return (
    <div className="wx-section">
      {targets.length > 0 && (
        <label>
          Куда сохранить
          <select
            aria-label="Куда сохранить"
            value={target}
            onChange={(e) => {
              pick(e.target.value);
              choose(new Map());
            }}
          >
            <option value="">Отдельная ветвь</option>
            {targets.map((n, i) => (
              <option key={n.id} value={n.id}>
                Сверить · {n.text} · {i + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      {target && !preferred.some((n) => n.id === target) && (
        <p>
          Эта версия относится к другой ветви ·{' '}
          {doc.nodes[doc.nodes[target]?.parentId ?? '']?.text ?? 'Корень карты'}. Проверьте место
          сохранения.
        </p>
      )}
      <Review doc={doc} p={p} state={state} choices={choices} choose={choose} />
      <p>Сохраняются выбранные данные и их исходные значения. Они видны получателям карты.</p>
      <button
        className="primary"
        disabled={!!same || !!unresolved}
        onClick={() => submit(p, target || undefined, choices, at)}
      >
        {same ? 'Эта версия уже принята' : state ? 'Применить изменения' : 'Сохранить как ветвь'}
      </button>
    </div>
  );
}
function Editable({ a, edit }: { a: LivePart; edit: (a: LivePart, value: string) => void }) {
  const value = valueOf(a);
  const [draft, set] = useState(value);
  return (
    <textarea
      rows={Math.min(5, Math.max(1, draft.split('\n').length, Math.ceil(draft.length / 32)))}
      aria-label={a.field ?? a.role + ' · ' + a.key}
      value={draft}
      onChange={(e) => set(e.target.value)}
      onBlur={() => {
        if (value !== draft) edit(a, a.field && a.parent ? a.field + ' · ' + draft : draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') {
          e.stopPropagation();
          set(value);
        }
      }}
    />
  );
}
type Edit = (a: LivePart, v: string) => void;
function Table({
  parts,
  edit,
  onPick,
  selected,
  mode,
}: {
  parts: LivePart[];
  edit: Edit;
  onPick: (key: string) => void;
  selected: string[];
  mode: Packet['kind'];
}) {
  const heads = parts.filter((a) => !a.parent);
  const fields = Array.from(new Set(parts.filter((a) => a.parent && a.field).map((a) => a.field!)));
  const [sort, order] = useState({ name: mode === 'event' ? 'Начало' : '', desc: false });
  const [query, filter] = useState('');
  const cells = new Map<string, Map<string, LivePart>>();
  for (const a of parts)
    if (a.field && a.parent) {
      if (!cells.has(a.parent)) cells.set(a.parent, new Map());
      cells.get(a.parent)!.set(a.field, a);
    }
  const data = (a: LivePart) =>
    sort.name === '*' ? a.text : valueOf(cells.get(a.key)?.get(sort.name) ?? { text: '' });
  const sorted = heads.filter((a) =>
    [a.text, ...[...(cells.get(a.key)?.values() ?? [])].map((c) => valueOf(c))]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  if (sort.name)
    sorted.sort(
      (a, b) => (sort.desc ? -1 : 1) * data(a).localeCompare(data(b), 'ru', { numeric: true }),
    );
  const sortHeader = (name: string, label: string) => (
    <button onClick={() => order({ name, desc: sort.name === name && !sort.desc })}>
      {label}
      {sort.name === name ? (sort.desc ? ' ↓' : ' ↑') : ''}
    </button>
  );
  return (
    <>
      <input
        placeholder="Найти во всех полях"
        value={query}
        onChange={(e) => filter(e.target.value)}
      />
      <div className="wx-table">
        <table>
          <thead>
            <tr>
              <th>Выбор</th>
              <th>{sortHeader('*', heads[0]?.field ?? 'Запись')}</th>
              {fields.map((f) => (
                <th key={f}>{sortHeader(f, f)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((a) => (
              <tr key={a.key}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={'Выбрать · ' + a.text}
                    checked={selected.includes(a.key)}
                    onChange={() => onPick(a.key)}
                  />
                </td>
                {[a, ...fields.map((f) => cells.get(a.key)?.get(f))].map((v, i) => (
                  <td key={i}>
                    {v ? <Editable key={v.key + v.text} a={v} edit={edit} /> : <span>—</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        Показано {sorted.length} из {heads.length} · сортировка не меняет источник
      </small>
    </>
  );
}
export function ProjectionView({ panel, state }: { panel: PanelProps; state: Projection }) {
  const { ctx, go, notice, cardId } = panel;
  const { doc } = ctx;
  const p = accepted(state);
  const parts = selectedParts(doc, state);
  const [selected, pick] = useState<string[]>([]);
  const [question, ask] = useState('');
  const [asTree, toggle] = useState(false);
  const [showSource, expand] = useState(false);
  const [search, find] = useState('');
  const [lens, open] = useState('');
  const [other, compare] = useState('');
  const [second, mark] = useState<string[]>([]);
  const otherState = projectionOf(doc.nodes[other]);
  const otherParts = otherState ? selectedParts(doc, otherState) : [];
  const keys = activeParts(state).readings?.find((r) => r.title === lens)?.keys;
  const subset = parts.filter(
    (a) => (!keys || keys.includes(a.key)) && a.text.toLowerCase().includes(search.toLowerCase()),
  );
  const nodes = projectionNodes(doc, state);
  const tabular = ['records', 'series', 'event'].includes(p.kind);
  const edit: Edit = (part, text) => {
    try {
      panel.check();
      const n = ctx.editor.store.state.doc.nodes[part.nodeId];
      if (!n || n.locked || n.text !== part.text || (n.content && n.content.type !== 'text'))
        throw Error('Обновите представление, часть изменилась.');
      ctx.editor.updateNodeText(n.id, text);
    } catch (e) {
      notice(String(e));
    }
  };
  function saveEpisode() {
    if (!question.trim() || !cardId) return;
    try {
      const selection = [{ keys: selected, parts, state, source: cardId }];
      if (otherState)
        selection.push({ keys: second, parts: otherParts, state: otherState, source: other });
      const saved = episode(question, selection);
      panel.submit(saved.packet, undefined, undefined, undefined, saved.related);
    } catch (e) {
      notice(String(e));
    }
  }
  const pickRow = (list: string[], k: string) =>
    list.includes(k) ? list.filter((x) => x !== k) : [...list, k];
  return (
    <>
      <div className="wx-section">
        <h3>{doc.nodes[cardId!]?.text}</h3>
        <small>
          {p.provider} ·{' '}
          {state.detached
            ? 'местная копия'
            : 'принято ' + new Date(state.accepted).toLocaleString('ru')}{' '}
          · {parts.length} частей
        </small>
        <details onToggle={(e) => expand(e.currentTarget.open)}>
          <summary>Источник и исходные значения</summary>
          <p>
            Получено {new Date(state.received).toLocaleString('ru')}{' '}
            {p.revision && ' · ' + p.revision}
          </p>
          {p.limits.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
          {showSource && p.provider === 'Figma' && (
            <>
              <strong>По данным источника</strong>
              <Assembly parts={p.parts} />
            </>
          )}
          <Breakdown parts={p.parts} />
          <button onClick={() => panel.exportPacket(p)}>Скачать принятый фрагмент</button>
          {state.latest && (
            <button onClick={() => panel.exportPacket(state.original)}>Первая версия</button>
          )}
          {!state.detached && p.provider !== 'Чеклист' && p.provider !== 'Excalidraw' && (
            <button onClick={panel.detach}>Отключить сверку</button>
          )}
        </details>
      </div>
      {p.provider === 'Figma' && <Assembly parts={parts} />}
      {tabular && (
        <button onClick={() => toggle(!asTree)}>
          {asTree ? 'Открыть таблицу' : 'Показать узлы'}
        </button>
      )}
      {tabular && !asTree ? (
        <Table
          parts={parts}
          mode={p.kind}
          edit={edit}
          selected={selected}
          onPick={(k) => pick(pickRow(selected, k))}
        />
      ) : (
        <>
          <div className="wt-row">
            <select value={lens} aria-label="Прочтение" onChange={(e) => open(e.target.value)}>
              <option value="">Все части</option>
              {activeParts(state)
                .readings?.filter((r) => r.keys.length)
                .map((r) => (
                  <option key={r.title}>{r.title}</option>
                ))}
            </select>
            <input
              value={search}
              placeholder="Найти часть"
              onChange={(e) => find(e.target.value)}
            />
          </div>
          <div className="wx-list">
            {subset.map((a) => {
              const parent = a.parent && nodes.get(a.parent);
              return (
                <div key={a.key}>
                  <small>
                    {parent ? parent.text + ' → ' : ''}
                    {describe(a)}
                  </small>
                  <div className="wt-row">
                    <div className="wx-content">
                      <Editable a={a} key={a.text} edit={edit} />
                    </div>
                    <button title="К узлу на карте" onClick={() => go(a.nodeId)}>
                      ↗
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      {p.kind === 'series' && (
        <label>
          Сопоставить со вторым рядом
          <select
            value={other}
            onChange={(e) => {
              compare(e.target.value);
              mark([]);
            }}
          >
            <option value="">Без сравнения</option>
            {Object.values(doc.nodes)
              .filter((n) => n.id !== cardId && projectionOf(n)?.original.kind === 'series')
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.text}
                </option>
              ))}
          </select>
        </label>
      )}
      {otherState && (
        <Table
          key={other}
          parts={otherParts}
          mode="series"
          edit={edit}
          selected={second}
          onPick={(k) => mark(pickRow(second, k))}
        />
      )}
      {selected.length + second.length > 0 && (
        <div className="wx-section">
          <strong>Эпизод · выбрано {selected.length + second.length}</strong>
          <p>
            Сохраним значения и связи с выбранными строками. Пустые значения не заменяются нулями.
          </p>
          <input
            value={question}
            onChange={(e) => ask(e.target.value)}
            placeholder="Наблюдение или вопрос"
          />
          <button disabled={!question.trim()} className="primary" onClick={saveEpisode}>
            Сохранить эпизод
          </button>
        </div>
      )}
    </>
  );
}
