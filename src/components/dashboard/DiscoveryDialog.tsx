// SPDX-License-Identifier: MIT
import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { Radar, FolderOpen, HardDrive, X, Square, House } from 'lucide-react';
import type { MapSummary } from '../../core/model/types';
import {
  manageDuplicate,
  moveFound,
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
import { mapDates, folderOf, createDiscoveryLayout, type DiscoveryStar } from './discoveryLayout';
import {
  lastSearch,
  rememberSearch,
  forgetSearch,
  type Snapshot,
} from '../../io/storage/discoverySnapshot';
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
  const [snapshot, setSnapshot] = useState(() => {
    const saved = lastSearch();
    if (!saved) return;
    const allowed = new Set(accept.toLowerCase().split(','));
    return {
      ...saved,
      files: saved.files.filter((f) => allowed.has('.' + f.name.toLowerCase().split('.').pop())),
    };
  });
  const [includeService, setIncludeService] = useState(snapshot?.includeService ?? false);
  const [proposal, setProposal] = useState<{ source: FoundMap; anchor: FoundMap }>();
  const [outlines, setOutlines] = useState(() => {
    try {
      return localStorage.getItem('mindmapix-outlines') ?? 'selected';
    } catch {
      return 'selected';
    }
  });
  const [local, setLocal] = useState(false);
  const [scanned, setFiles] = useState<FoundMap[]>(snapshot?.files ?? []);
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
  const [progress, setProgress] = useState(snapshot?.progress ?? emptyScan);
  const [status, setStatus] = useState<'idle' | 'busy' | 'stopped' | 'done'>(
    snapshot ? 'done' : 'idle',
  );
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const layout = useRef(createDiscoveryLayout());
  const stars = useMemo(() => layout.current(files), [files]);
  const [selectedPath, setSelectedPath] = useState<string>();
  const [highlight, setHighlight] = useState<string>();
  const list = useRef<HTMLUListElement>(null);
  const [loadingCopy, setImporting] = useState(false);
  const importing = loadingCopy || editing || !!proposal;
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
  const readOnly = !!file && !file.file && !file.ticket;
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
    if (snapshot) matches?.(snapshot.files);
    void canSearchComputer().then(setLocal);
    return () => {
      run.current?.abort();
      dialog.close?.();
    };
  }, []);
  function commit(next: Snapshot) {
    setSnapshot(next);
    if (!rememberSearch(next)) setError('Снимок доступен только до перезагрузки страницы.');
  }
  function updateFiles(next: FoundMap[]) {
    setFiles(next);
    matches?.(next);
    if (snapshot && status === 'done') commit({ ...snapshot, files: next });
  }
  async function confirmMove() {
    if (!proposal || editing) return;
    const { source, anchor } = proposal;
    setProposal(undefined);
    setEditing(true);
    setFeedback('');
    setError('');
    try {
      const moved = await moveFound(source, anchor);
      updateFiles(scanned.map((f) => (f === source ? moved : f)));
      if (preferences.primary[source.hash] === source.path)
        savePreferences({
          ...preferences,
          primary: { ...preferences.primary, [source.hash]: moved.path },
        });
      setQuery('');
      setHighlight(undefined);
      setSelectedPath(moved.path);
      setFeedback('Файл перемещён в ' + folderOf(moved.path));
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setEditing(false);
    }
  }
  function restorePrevious() {
    if (!snapshot) return setStatus('stopped');
    setQuery('');
    setSelectedPath(undefined);
    setFiles(snapshot.files);
    matches?.(snapshot.files);
    setProgress(snapshot.progress);
    setStatus('done');
    setFeedback('Показан предыдущий завершённый поиск.');
  }
  function stop() {
    run.current?.abort();
    restorePrevious();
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
      await scanMaps(
        source,
        controller.signal,
        accept,
        (next, stats) => {
          if (stats.done && !controller.signal.aborted)
            commit({
              files: next,
              progress: stats,
              time: Date.now(),
              includeService,
              scope: typeof source === 'string' ? source : 'picker',
            });
          if (received !== next.length || stats.done) {
            received = next.length;

            setFiles(next);
            matches?.(next);
          }
          setProgress(stats);
        },
        includeService,
      );
      if (!controller.signal.aborted) setStatus('done');
    } catch (e) {
      if (!controller.signal.aborted) {
        restorePrevious();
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
        updateFiles(remaining);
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
  const dates = file && mapDates(file);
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
        if (proposal) setProposal(undefined);
        else if (!importing) close();
      }}
    >
      {proposal && (
        <MoveConfirmation
          source={proposal.source}
          anchor={proposal.anchor}
          cancel={() => setProposal(undefined)}
          confirm={() => void confirmMove()}
        />
      )}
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
          {snapshot && !busy && (
            <div className="last-scan">
              <small>
                {snapshot.scope === 'home'
                  ? 'Домашняя папка'
                  : snapshot.scope === 'computer'
                    ? 'Все диски'
                    : 'Выбранная папка'}{' '}
                · {new Date(snapshot.time).toLocaleString('ru-RU')}
              </small>
              <div className="discover-actions">
                <button
                  disabled={importing || (snapshot.scope !== 'picker' && !local)}
                  onClick={() =>
                    snapshot.scope === 'picker'
                      ? picker.current?.click()
                      : void start(snapshot.scope)
                  }
                >
                  Обновить
                </button>
                <button
                  disabled={importing}
                  title="Удалить только сохранённый список, файлы останутся на диске"
                  onClick={() => {
                    try {
                      forgetSearch();
                    } catch {
                      setError('Не удалось удалить снимок.');
                      return;
                    }
                    setSnapshot(undefined);
                    setFiles([]);
                    matches?.([]);
                    setStatus('idle');
                    setError('');
                    setFeedback('');
                  }}
                >
                  Забыть список
                </button>
              </div>
              {scanned.length > 0 && !scanned[0].ticket && !scanned[0].file && (
                <small>Сохранённый обзор. Для доступа к файлам обновите поиск.</small>
              )}
            </div>
          )}
          <label className="discover-service">
            <input
              type="checkbox"
              role="switch"
              checked={includeService}
              disabled={busy || importing}
              onChange={(event) => setIncludeService(event.target.checked)}
            />
            Показывать служебные файлы
          </label>
          <small>
            При следующем поиске {includeService ? 'включу' : 'пропущу'} временные папки, сборки и
            тестовые примеры.
          </small>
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
          {stars.length > 0 && !busy && (
            <div className="folder-modes">
              <label>
                Контуры{' '}
                <select
                  aria-label="Контуры папок"
                  value={outlines}
                  onChange={(event) => {
                    setOutlines(event.target.value);
                    try {
                      localStorage.setItem('mindmapix-outlines', event.target.value);
                    } catch {
                      /* session only */
                    }
                  }}
                >
                  <option value="selected">Выбранная папка</option>
                  <option value="all">Все папки</option>
                  <option value="none">Без контуров</option>
                </select>
              </label>
              {status === 'done' && scanned[0]?.ticket && (
                <small>Потяните звезду в другую папку для переноса</small>
              )}
            </div>
          )}
          <DiscoveryGalaxy
            outlines={outlines}
            canMove={status === 'done'}
            propose={(source, anchor) => setProposal({ source, anchor })}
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
          {stars.length > 0 && (
            <div className="orbit-key">
              <span>Ближе к центру — моложе · Крупнее — больше узлов</span>
              {stars.some((s) => s.alpha) && (
                <span title="При равном числе узлов выбирается последняя изменённая карта">
                  <b>α</b> · Самая крупная в папке
                </span>
              )}
              <span>
                Правки недавно <i aria-hidden="true" /> давно
              </span>
            </div>
          )}
          {file && dates ? (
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
              <small title={'Файл изменён ' + new Date(file.modified).toLocaleString('ru-RU')}>
                {file.nodes != null && file.nodes + ' узл. · '}
                {Math.ceil(file.size / 1024)} КБ ·{' '}
                {dates.created
                  ? (dates.source === 'document'
                      ? 'Создана '
                      : dates.source === 'file'
                        ? 'По дате создания файла ≈ '
                        : 'По дате изменения ≈ ') +
                    new Date(dates.created).toLocaleDateString('ru-RU')
                  : 'Возраст неизвестен'}
                {dates.updated && ' · Изменена ' + new Date(dates.updated).toLocaleString('ru-RU')}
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
                        disabled={importing || readOnly || saved.has(file.hash)}
                        onClick={() => void collect([file])}
                      >
                        {saved.has(file.hash) ? 'Уже добавлена' : 'Добавить карту'}
                      </button>
                      <button
                        title={folder || 'Корневая папка'}
                        disabled={importing || readOnly || !cluster.length}
                        onClick={() => void collect(cluster)}
                      >
                        Всю папку · {cluster.length}
                      </button>
                      <button
                        disabled={importing || readOnly || !pending.length}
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
                  disabled={importing || readOnly}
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

function MoveConfirmation({
  source,
  anchor,
  cancel,
  confirm,
}: {
  source: FoundMap;
  anchor: FoundMap;
  cancel: () => void;
  confirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal?.();
    return () => node.close?.();
  }, []);
  return (
    <dialog
      className="move-confirm"
      ref={dialog}
      aria-label="Переместить файл на диске"
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }}
    >
      <h3>Переместить файл на диске?</h3>
      <p>{source.path}</p>
      <small>Новое расположение</small>
      <p>{anchor.path.slice(0, -anchor.name.length) + source.name}</p>
      <small>
        Ссылки на прежний путь могут перестать работать. Существующие файлы не заменяются.
      </small>
      <div className="discover-actions">
        <button autoFocus onClick={cancel}>
          Отмена
        </button>
        <button className="discover-add" onClick={confirm}>
          Переместить
        </button>
      </div>
    </dialog>
  );
}
