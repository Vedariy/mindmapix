// SPDX-License-Identifier: MIT
import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { Radar, FolderOpen, HardDrive, X, Square, House } from 'lucide-react';
import type { MapSummary } from '../../core/model/types';
import {
  manageDuplicate,
  readStarPreferences,
  writeStarPreferences,
  type StarPreferences,
  canSearchComputer,
  emptyScan,
  groupFiles,
  readFound,
  scanMaps,
  type FoundMap,
  type ScanSource,
} from '../../io/storage/discovery';
import { DiscoveryControls, HiddenStars, type StarAction } from './DiscoveryControls';
import { DiscoveryGalaxy } from './DiscoveryGalaxy';
import { folderOf, createDiscoveryLayout, type DiscoveryStar } from './discoveryLayout';
import './discovery.css';

type Props = {
  maps: MapSummary[];
  accept: string;
  matches?: (files: FoundMap[]) => void;
  close: () => void;
  open: (id: string) => void;
  saveCopy?: (file: File) => Promise<string>;
  showCopies?: (added: Map<string, string>) => Promise<void>;
  add: (file: File) => Promise<void>;
};
export function DiscoveryDialog({
  maps,
  accept,
  matches,
  close,
  open,
  add,
  saveCopy,
  showCopies,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null),
    picker = useRef<HTMLInputElement>(null);
  const run = useRef<AbortController | null>(null);
  const [local, setLocal] = useState(false);
  const [scanned, setFiles] = useState<FoundMap[]>([]);
  const [preferences, setPreferences] = useState(readStarPreferences);
  const [collapsing, setCollapsing] = useState<string>();
  const [feedback, setFeedback] = useState('');
  const [editing, setEditing] = useState(false);
  const files = useMemo(
    () =>
      scanned.filter(
        (file) => !preferences.hidden.some((h) => h.path === file.path && h.hash === file.hash),
      ),
    [scanned, preferences.hidden],
  );
  const [progress, setProgress] = useState(emptyScan);
  const [status, setStatus] = useState<'idle' | 'busy' | 'stopped' | 'done'>('idle');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const layout = useRef(createDiscoveryLayout());
  const stars = useMemo(() => layout.current(files), [files]);
  const [selectedPath, setSelectedPath] = useState<string>();
  const [highlight, setHighlight] = useState<string>();
  const list = useRef<HTMLUListElement>(null);
  const [loadingCopy, setImporting] = useState(false);
  const importing = loadingCopy || editing;
  const [saved, setSaved] = useState(new Map<string, string>());
  const [notice, setNotice] = useState('');
  const groups = useMemo(
    () =>
      groupFiles(files).map((g) => {
        const primary = g.copies.find((c) => c.path === preferences.primary[c.hash]);
        return primary
          ? { ...g, file: primary, copies: [primary, ...g.copies.filter((c) => c !== primary)] }
          : g;
      }),
    [files, preferences.primary],
  );
  const matching = useMemo(() => {
    const text = query.trim().toLowerCase();
    return new Set(
      files.filter((c) => (c.title + ' ' + c.path).toLowerCase().includes(text)).map((c) => c.path),
    );
  }, [files, query]);
  const results = useMemo(
    () => groups.filter((g) => g.copies.some((c) => matching.has(c.path))),
    [groups, matching],
  );
  const group = results.find((g) => g.copies.some((c) => c.path === selectedPath)) ?? results[0];
  const file =
    group?.copies.find((c) => c.path === selectedPath && matching.has(c.path)) ??
    group?.copies.find((c) => matching.has(c.path));
  const primary = group?.copies.find((c) => preferences.primary[c.hash] === c.path);
  const selectStar = useCallback((star: DiscoveryStar) => {
    setSelectedPath(star.file.path);
    const row = list.current?.querySelector<HTMLElement>('[data-hash="' + star.file.hash + '"]');
    row?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  const existing = file?.id ? maps.find((m) => m.id === file.id) : undefined;
  const busy = status === 'busy';
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal?.();
    picker.current?.setAttribute('webkitdirectory', '');
    void canSearchComputer().then(setLocal);
    return () => {
      run.current?.abort();
      dialog.close?.();
    };
  }, []);
  function stop() {
    run.current?.abort();
    setStatus('stopped');
  }
  async function start(source: ScanSource) {
    run.current?.abort();
    const controller = new AbortController();
    run.current = controller;
    setError('');
    setStatus('busy');
    setFiles([]);
    setSaved(new Map());
    setNotice('');
    matches?.([]);
    layout.current = createDiscoveryLayout();
    setFeedback('');
    let received = 0;

    setSelectedPath(undefined);
    setHighlight(undefined);
    setQuery('');
    setProgress(emptyScan);
    try {
      await scanMaps(source, controller.signal, accept, (next, stats) => {
        if (received !== next.length) {
          received = next.length;

          setFiles(next);
          matches?.(next);
        }
        setProgress(stats);
      });
      if (!controller.signal.aborted) setStatus('done');
    } catch (e) {
      if (!controller.signal.aborted) {
        setStatus('stopped');
        setError((e as Error).message);
      }
    }
  }
  function savePreferences(next: StarPreferences) {
    try {
      writeStarPreferences(next);
      setPreferences(next);
      return true;
    } catch {
      setError('Не удалось сохранить настройки звёзд в этом браузере.');
      return false;
    }
  }
  function restore(entry: StarPreferences['hidden'][number]) {
    if (!savePreferences({ ...preferences, hidden: preferences.hidden.filter((h) => h !== entry) }))
      return;
    setQuery('');
    setSelectedPath(entry.path);
    setFeedback(
      scanned.some((c) => c.hash === entry.hash && c.path === entry.path)
        ? 'Звезда восстановлена.'
        : 'Звезда появится при следующем поиске.',
    );
  }
  async function act(action: StarAction, keep?: FoundMap) {
    if (!file || busy || importing) return;
    setError('');
    setFeedback('');
    const next = { ...preferences, primary: { ...preferences.primary } };
    if (action === 'primary') {
      if (primary === file) delete next.primary[file.hash];
      else next.primary[file.hash] = file.path;
      setSelectedPath(file.path);
      savePreferences(next);
      return;
    }
    if (primary === file) delete next.primary[file.hash];
    setEditing(true);
    try {
      if (action === 'hide') {
        if (group.copies.length !== 1) return;
        const { title, path, hash } = file;
        next.hidden = [...preferences.hidden, { title, path, hash }];
        writeStarPreferences(next);
      } else {
        if (!keep || (action === 'symlink' && keep !== primary)) return;
        await manageDuplicate(action, file, keep);
      }
      setCollapsing(file.path);
      if (
        typeof matchMedia === 'function' &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches
      )
        await new Promise((resolve) => setTimeout(resolve, 520));
      if (action === 'hide') setPreferences(next);
      else {
        const remaining = scanned.filter((c) => c !== file);
        setFiles(remaining);
        matches?.(remaining);
        if (primary === file) savePreferences(next);
      }
      setQuery('');
      setHighlight(undefined);
      setSelectedPath(keep?.path);
      setFeedback(
        action === 'hide'
          ? 'В «Мусоре». Файл остался на диске.'
          : action === 'trash'
            ? 'Копия в системной корзине.'
            : 'Ссылка создана. Копия в системной корзине.',
      );
    } catch (e) {
      setError(action === 'hide' ? 'Не удалось сохранить список «Мусор».' : (e as Error).message);
    } finally {
      setEditing(false);
      setCollapsing(undefined);
    }
  }
  const folder = file ? folderOf(file.path) : '';
  const pending = groups.filter((g) => !saved.has(g.file.hash));
  const cluster = pending.flatMap((g) => g.copies.find((c) => folderOf(c.path) === folder) ?? []);
  async function collect(items: FoundMap[]) {
    if (!saveCopy || !showCopies || importing || busy || !items.length) return;
    const controller = new AbortController();
    run.current = controller;
    setImporting(true);
    setError('');
    const added = new Map<string, string>();
    const next = new Map(saved);
    const failures: string[] = [];
    try {
      for (const [i, item] of items.entries()) {
        if (controller.signal.aborted) break;
        setNotice('Добавляю ' + (i + 1) + ' из ' + items.length);
        try {
          const source = await readFound(item, controller.signal);
          if (controller.signal.aborted) break;
          const id = await saveCopy(source);
          next.set(item.hash, id);
          added.set(id, folderOf(item.path));
        } catch (e) {
          if (!controller.signal.aborted) failures.push(item.name + ' — ' + (e as Error).message);
        }
      }
      setSaved(next);
      setNotice(
        (controller.signal.aborted ? 'Остановлено. ' : '') +
          'Добавлено в «Мои карты» · ' +
          added.size,
      );
      if (failures.length) setError('Не удалось добавить ' + failures.length + '. ' + failures[0]);
      if (added.size) await showCopies(added);
    } catch {
      setError('Копии сохранены. Не удалось обновить расположение в «Моих картах».');
    } finally {
      setImporting(false);
    }
  }
  async function importCopy() {
    if (!file || importing) return;
    if (busy) stop();
    setNotice('');
    setImporting(true);
    setError('');
    const controller = new AbortController();
    run.current = controller;
    try {
      const item = await readFound(file, controller.signal);
      if (!controller.signal.aborted) await add(item);
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      setImporting(false);
    }
  }
  return (
    <dialog
      className="discover"
      ref={ref}
      aria-labelledby="discover-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!importing) close();
      }}
    >
      <header>
        <h2 id="discover-title">
          <Radar /> Найти карты на диске
        </h2>
        <button disabled={importing} onClick={close} aria-label="Закрыть поиск">
          <X />
        </button>
      </header>
      <div className="discover-body">
        <section>
          <div className="discover-actions">
            <input
              hidden
              type="file"
              multiple
              ref={picker}
              onChange={(e) => {
                const batch = Array.from(e.target.files ?? []);
                e.target.value = '';
                if (batch.length) void start(batch);
              }}
            />
            {busy ? (
              <button onClick={stop}>
                <Square /> Остановить
              </button>
            ) : (
              <>
                <button disabled={importing} onClick={() => picker.current?.click()}>
                  <FolderOpen /> Выбрать папку
                </button>
                {local && (
                  <>
                    <button disabled={importing} onClick={() => void start('home')}>
                      <House /> Домашняя папка
                    </button>
                    <button disabled={importing} onClick={() => void start('computer')}>
                      <HardDrive /> Все диски
                    </button>
                  </>
                )}
              </>
            )}
          </div>
          <HiddenStars items={preferences.hidden} restore={restore} disabled={busy || importing} />
          {feedback && <small role="status">{feedback}</small>}
          {error && <p role="alert">{error}</p>}
          <p role="status">
            {status === 'idle'
              ? 'Выберите, где искать. Файлы останутся на месте.'
              : (busy ? 'Ищу карты…' : status === 'stopped' ? 'Остановлено' : 'Готово') +
                ' · Файлов ' +
                files.length +
                ' · Разных по содержимому ' +
                groups.length}
          </p>
          {status !== 'idle' && (
            <small>
              Папок {progress.folders} · Проверено {progress.checked} · Пропущено {progress.skipped}
            </small>
          )}
          {groups.length > 0 && (
            <input
              type="search"
              aria-label="Фильтр найденных карт"
              placeholder="Название или путь"
              disabled={importing}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedPath(undefined);
                setHighlight(undefined);
                if (list.current) list.current.scrollTop = 0;
              }}
            />
          )}
          <ul ref={list} aria-label="Найденные карты">
            {results.map((g) => {
              const hit = g.copies.find((c) => matching.has(c.path))!;
              return (
                <li key={g.file.hash} data-hash={g.file.hash}>
                  <button
                    disabled={importing}
                    aria-pressed={g === group}
                    onMouseEnter={() => setHighlight(hit.path)}
                    onMouseLeave={() => setHighlight(undefined)}
                    onFocus={() => setHighlight(hit.path)}
                    onBlur={() => setHighlight(undefined)}
                    onClick={() => setSelectedPath(hit.path)}
                  >
                    <strong>{hit.title}</strong>
                    <small>
                      {hit.name} {g.copies.length > 1 && ' · Копий ' + g.copies.length}{' '}
                      {g.variants > 1 && ' · Вариантов ' + g.variants}
                    </small>
                  </button>
                </li>
              );
            })}
          </ul>
          {status === 'done' && !results.length && (
            <p>
              {query
                ? 'Нет совпадений'
                : scanned.length
                  ? 'Все найденные карты скрыты.'
                  : 'В доступных папках карт не найдено'}
            </p>
          )}
          <small>
            Поиск выполняется локально. Поддерживаются {accept.split(',').join(', ')}. Лимит файла
            128 МиБ. При поиске по дискам пропускаются скрытые папки, кэши, символические ссылки и
            недоступные пути.
          </small>
        </section>
        <section>
          <DiscoveryGalaxy
            stars={stars}
            primary={primary?.path}
            collapsing={collapsing}
            active={file?.path}
            highlight={highlight}
            matching={matching}
            busy={busy}
            disabled={importing}
            select={selectStar}
          />
          {file ? (
            <div className="discover-detail">
              <div className="star-heading">
                <h3>{file.title}</h3>
                {!busy && (
                  <DiscoveryControls
                    key={file.path}
                    file={file}
                    copies={group.copies}
                    primary={primary}
                    disabled={importing}
                    act={act}
                  />
                )}
              </div>
              <small>
                {file.nodes != null && file.nodes + ' узл. · '}
                {Math.ceil(file.size / 1024)} КБ · {new Date(file.modified).toLocaleString('ru-RU')}
              </small>
              {existing && (
                <p>
                  В библиотеке · {existing.title} ·{' '}
                  {!file.updatedAt
                    ? 'версия неизвестна'
                    : existing.updatedAt === file.updatedAt
                      ? 'дата версии совпадает'
                      : 'дата версии отличается'}
                </p>
              )}
              {group.variants > 1 && <p>Один ID карты, разное содержимое файлов.</p>}
              <details open key={file.hash}>
                <summary>
                  {group.copies.length > 1
                    ? 'Идентичных копий · ' + group.copies.length
                    : 'Расположение'}
                </summary>
                {[file, ...group.copies.filter((c) => c !== file)].map((c) => (
                  <button
                    className="copy-path"
                    key={c.path}
                    disabled={importing}
                    data-current={c === file}
                    onClick={() => {
                      setQuery('');
                      setSelectedPath(c.path);
                    }}
                  >
                    {primary === c ? '★ ' : ''}
                    {c.path}
                  </button>
                ))}
              </details>
              {saveCopy && !busy && (
                <div className="discover-actions discover-batch">
                  {loadingCopy && notice ? (
                    <button onClick={() => run.current?.abort()}>Остановить добавление</button>
                  ) : (
                    <>
                      <button
                        className="discover-add"
                        disabled={importing || saved.has(file.hash)}
                        onClick={() => void collect([file])}
                      >
                        {saved.has(file.hash) ? 'Уже добавлена' : 'Добавить карту'}
                      </button>
                      <button
                        title={folder || 'Корневая папка'}
                        disabled={importing || !cluster.length}
                        onClick={() => void collect(cluster)}
                      >
                        Всю папку · {cluster.length}
                      </button>
                      <button
                        disabled={importing || !pending.length}
                        onClick={() => void collect(pending.map((g) => g.file))}
                      >
                        Все найденные · {pending.length}
                      </button>
                    </>
                  )}
                  {notice && <small role="status">{notice}</small>}
                  {saved.size > 0 && !importing && <button onClick={close}>К моим картам</button>}
                </div>
              )}
              <div className="discover-actions">
                {existing && (
                  <button disabled={importing} onClick={() => open(existing.id)}>
                    Открыть свою
                  </button>
                )}
                <button
                  className={!saveCopy || busy ? 'discover-add' : ''}
                  disabled={importing}
                  onClick={() => void importCopy()}
                >
                  {loadingCopy ? 'Добавляю…' : 'Добавить копию и открыть'}
                </button>
              </div>
            </div>
          ) : (
            <p>Найденные карты появятся здесь. Вы сами решаете, какие добавить в библиотеку.</p>
          )}
        </section>
      </div>
    </dialog>
  );
}
