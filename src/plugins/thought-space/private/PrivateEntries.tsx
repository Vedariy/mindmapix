// SPDX-License-Identifier: Apache-2.0
import { useRef, useState } from 'react';
import { ArrowLeft, Download, Link2, Plus, Trash2 } from 'lucide-react';
import { triggerFileDownload } from '../../../io/exporters/pngExporter';
import {
  type Entry,
  type Session,
  type RecordCache,
  pack,
  commit,
  Conflict,
  newEntry,
  recover,
  maxArchive,
} from './vault';

export interface Targets {
  mapId: string;
  selection: string[];
  label: (id: string) => string | undefined;
  copyText?: () => string;
  publish?: (text: string) => boolean;
}

export function PrivateEntries({
  session,
  signal,
  mapId,
  selection,
  label,
  copyText,
  publish,
}: Targets & {
  session: Session;
  signal: AbortSignal;
}) {
  const [entries, setEntries] = useState(session.entries);
  const [selected, setSelected] = useState('');
  const [sharing, setSharing] = useState(false);
  const [conclusion, setConclusion] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [archive, setArchive] = useState<File>();
  const [code, setCode] = useState('');
  const [importing, setImporting] = useState(false);
  const source = useRef(session.source);
  const cache = useRef<RecordCache>(new WeakMap());
  const pending = useRef<Entry[] | null>(null);
  const writing = useRef(false);
  const draft = entries.find((item) => item.id === selected);
  const attached = (item: Entry) =>
    item.map === mapId && item.nodes.some((id) => selection.includes(id));
  const describe = (item: Entry) =>
    !item.nodes.length
      ? 'Личный мем'
      : item.map !== mapId
        ? 'Другая карта'
        : item.nodes.map((id) => label(id) || 'Без привязки').join(' → ');
  const target = selection.map((id) => label(id) || 'Без привязки').join(' → ');

  // Serialize writes and coalesce input. A close hides the panel immediately while
  // the last requested save can finish. No callback can reopen it.
  async function save(next: Entry[]) {
    setEntries(next);
    setError('');
    pending.current = next;
    if (writing.current) return;
    writing.current = true;
    setSaving(true);
    try {
      while (pending.current) {
        const items = pending.current;
        pending.current = null;
        const updated = await pack(session.key, session.archive.header, items, cache.current);
        await commit(source.current, updated);
        source.current = updated;
      }
    } catch (e) {
      if (!signal.aborted)
        setError(
          e instanceof Conflict
            ? 'Изменения не сохранены. Другая вкладка обновила хранилище. Скачайте локальный черновик до закрытия.'
            : 'Не удалось сохранить. Проверьте свободное место или скачайте зашифрованный черновик.',
        );
    } finally {
      writing.current = false;
      if (!signal.aborted) setSaving(false);
    }
  }

  function add(nodes: string[], text = '') {
    const item = newEntry(nodes.length ? mapId : '', nodes);
    item.text = text;
    void save([item, ...entries]);
    setSelected(item.id);
  }
  function update(item: Entry) {
    void save(entries.map((old) => (old.id === item.id ? item : old)));
  }
  async function download() {
    try {
      const text = error
        ? await pack(session.key, session.archive.header, entries)
        : source.current;
      if (!signal.aborted)
        triggerFileDownload(
          new Blob([text], { type: 'application/json' }),
          'mindmapix-private.json',
        );
    } catch {
      setError('Не удалось создать архив. Уменьшите объём записи и повторите сохранение.');
    }
  }
  async function merge() {
    if (!archive || archive.size > maxArchive) {
      setError('Выберите личный архив до 8 МБ.');
      return;
    }
    setImporting(true);
    try {
      const other = await recover(await archive.text(), code);
      if (signal.aborted) return;
      const copies = other.entries.map((item) => ({
        ...newEntry('', []),
        title: item.title,
        text: item.text,
      }));
      setArchive(undefined);
      setCode('');
      await save([...copies, ...entries]);
    } catch {
      setError('Не удалось проверить код и целостность архива.');
    } finally {
      if (!signal.aborted) setImporting(false);
    }
  }
  const back = () => {
    if (sharing) {
      setSharing(false);
      setConclusion('');
      return;
    }
    if (draft && !draft.title && !draft.text && !draft.nodes.length) {
      void save(entries.filter((e) => e.id !== draft.id));
    }
    setSelected('');
  };
  const backup = (
    <button disabled={saving} onClick={download}>
      <Download size={16} />
      {error ? 'Скачать зашифрованный черновик' : 'Скачать личный архив'}
    </button>
  );
  return (
    <fieldset disabled={importing}>
      {draft ? (
        <>
          <button className="back" onClick={back}>
            <ArrowLeft size={16} />
            {sharing ? 'К личной записи' : 'Все записи'}
          </button>
          {sharing ? (
            <>
              <h2>Поделиться выводом</h2>
              <p>
                Новый дочерний узел у «{target}» увидят все, кому доступна карта. Отозвать
                полученные копии нельзя.
              </p>
              <label>
                Только этот текст попадёт в карту
                <textarea
                  rows={3}
                  maxLength={1000}
                  spellCheck={false}
                  autoComplete="off"
                  value={conclusion}
                  onChange={(e) => setConclusion(e.target.value)}
                />
              </label>
              <output>{conclusion.trim()}</output>
              <button
                className="primary"
                disabled={!publish || !conclusion.trim()}
                onClick={() => {
                  if (publish?.(conclusion.trim())) back();
                  else setError('Добавление в карту недоступно.');
                }}
              >
                Добавить в общую карту
              </button>
            </>
          ) : (
            <>
              <small>{describe(draft)}</small>
              <label>
                Название
                <input
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={180}
                  value={draft.title}
                  onChange={(e) => update({ ...draft, title: e.target.value })}
                />
              </label>
              <label>
                Личное содержание
                <textarea
                  rows={6}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={50000}
                  value={draft.text}
                  onChange={(e) => update({ ...draft, text: e.target.value })}
                />
              </label>
              <small role="status">
                {saving
                  ? 'Шифруем и сохраняем…'
                  : error
                    ? 'Не сохранено'
                    : 'Сохранено в личном хранилище'}
              </small>
              {!!draft.nodes.length && (
                <button onClick={() => update({ ...draft, map: '', nodes: [] })}>
                  Убрать привязку
                </button>
              )}
              {draft.nodes.length > 1 && (
                <button onClick={() => update({ ...draft, nodes: [...draft.nodes].reverse() })}>
                  Изменить направление
                </button>
              )}
              {target && !draft.nodes.length && (
                <button onClick={() => update({ ...draft, map: mapId, nodes: selection })}>
                  <Link2 size={16} />
                  Связать с выбором · {target}
                </button>
              )}
              {publish && (
                <button
                  onClick={() => {
                    setConclusion('');
                    setSharing(true);
                  }}
                >
                  Поделиться выводом…
                </button>
              )}
              <button
                className="danger"
                onClick={() => {
                  if (!window.confirm('Удалить личную запись? Ранее созданные архивы сохранят её.'))
                    return;
                  void save(entries.filter((item) => item.id !== draft.id));
                  setSelected('');
                }}
              >
                <Trash2 size={16} />
                Удалить запись
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <h2>Личные мысли</h2>
          {target && (
            <>
              <small>Выбрано · {target}</small>
              <button className="primary" onClick={() => add(selection)}>
                <Link2 size={16} />
                {selection.length > 1 ? 'Добавить личную связь' : 'Добавить личное раскрытие'}
              </button>
              {copyText && (
                <button
                  onClick={() => {
                    if (
                      !window.confirm(
                        'Скопировать текст узла и заметку без файлов и ветвей? Оригинал, история и прежние копии останутся доступны всем читателям карты.',
                      )
                    )
                      return;
                    const text = copyText();
                    if (!text || text.length > 50000) {
                      setError('Для копирования нужен текст от 1 до 50 000 символов.');
                      return;
                    }
                    add([], text);
                  }}
                >
                  Создать личную копию текста…
                </button>
              )}
            </>
          )}
          <button onClick={() => add([])}>
            <Plus size={16} />
            Создать личный мем
          </button>
          {!entries.length && <p>Пока пусто. Записи видны только здесь и не меняют общую карту.</p>}
          {[...entries]
            .sort((a, b) => Number(attached(b)) - Number(attached(a)))
            .map((item) => (
              <button key={item.id} className="entry" onClick={() => setSelected(item.id)}>
                <strong>{item.title || 'Без названия'}</strong>
                <small>{describe(item)}</small>
              </button>
            ))}
          {saving && <small role="status">Сохраняем…</small>}
          {!error && backup}
          <small>
            Обычный ZIP не включает личные записи. Храните код отдельно от личного архива.
          </small>
          <details>
            <summary>Добавить записи из архива</summary>
            <p>Будут созданы независимые копии без привязки к общим узлам.</p>
            <input
              type="file"
              aria-label="Личный архив"
              accept=".json"
              onChange={(e) => setArchive(e.target.files?.[0])}
            />
            <label>
              Код восстановления
              <input
                type="password"
                autoComplete="off"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <button disabled={!archive || !code || saving} onClick={merge}>
              Добавить копии
            </button>
          </details>
        </>
      )}
      {error && (
        <>
          <p role="alert">{error}</p>
          {backup}
        </>
      )}
    </fieldset>
  );
}
