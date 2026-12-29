// SPDX-License-Identifier: MIT
import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { Radar, FolderOpen, FileUp, HardDrive, X, Square, House } from 'lucide-react';
import { useLanguage } from '../../core/model/interfaceLanguage';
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
  verifyFound,
  type DirectoryHandleLike,
  type FoundMap,
  type ReadableFileHandleLike,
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

export type DiscoveryFileMeta = {
  path?: string;
  handle?: ReadableFileHandleLike;
};

type Props = {
  maps: MapSummary[];
  accept: string;
  matches?: (files: FoundMap[]) => void;
  close: () => void;
  open: (id: string) => void;
  saveCopy?: (file: File, meta?: DiscoveryFileMeta) => Promise<string>;
  showCopies?: (added: Map<string, string>) => Promise<void>;
  add: (file: File, meta?: DiscoveryFileMeta) => Promise<void>;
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
  const { t, format, locale } = useLanguage();
  const ref = useRef<HTMLDialogElement>(null),
    picker = useRef<HTMLInputElement>(null),
    filePicker = useRef<HTMLInputElement>(null);
  const lastDirHandleRef = useRef<DirectoryHandleLike | null>(null);
  const run = useRef<AbortController | null>(null);
  const verifyRun = useRef<AbortController | null>(null);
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
  const scannedRef = useRef(scanned);
  scannedRef.current = scanned;
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const [verification, setVerification] = useState<
    Record<string, 'checking' | 'unchanged' | 'changed' | 'missing' | 'invalid'>
  >({});
  const verificationRef = useRef(verification);
  verificationRef.current = verification;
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
  const isDiskScope = (scope: Snapshot['scope']): scope is 'home' | 'computer' =>
    scope === 'home' || scope === 'computer';
  const canVerify = local && !!snapshot && isDiskScope(snapshot.scope);
  const hasFullScanTickets = status === 'done' && scanned.some((f) => f.ticket && !f.verifiedOnly);
  const fileState = file ? verification[file.path] : undefined;
  const verifying = fileState === 'checking';
  const fileUnavailable = fileState === 'missing' || fileState === 'invalid';
  const readOnly = !!file && !file.file && !file.ticket && (!canVerify || fileUnavailable);
  const primary = group?.copies.find((c) => preferences.primary[c.hash] === c.path);
  const busy = status === 'busy';
  const setVerifyState = useCallback(
    (path: string, next?: 'checking' | 'unchanged' | 'changed' | 'missing' | 'invalid') => {
      setVerification((prev) => {
        const copy = { ...prev };
        if (next) copy[path] = next;
        else delete copy[path];
        verificationRef.current = copy;
        return copy;
      });
    },
    [],
  );
  const verifyStar = useCallback(
    async (target: FoundMap, signal?: AbortSignal): Promise<FoundMap | null> => {
      const snap = snapshotRef.current;
      if (!snap || !isDiskScope(snap.scope) || !local) return null;
      setVerifyState(target.path, 'checking');
      try {
        const result = await verifyFound(target, snap.scope, snap.includeService, signal);
        if (signal?.aborted) {
          if (verificationRef.current[target.path] === 'checking') setVerifyState(target.path);
          return null;
        }
        if (result.status === 'unchanged' || result.status === 'changed') {
          const nextFiles = scannedRef.current.map((f) =>
            f.path === target.path ? result.file : f,
          );
          scannedRef.current = nextFiles;
          setFiles(nextFiles);
          matches?.(nextFiles);
          const nextSnap: Snapshot = { ...snap, files: nextFiles };
          snapshotRef.current = nextSnap;
          setSnapshot(nextSnap);
          rememberSearch(nextSnap);
          setVerifyState(target.path, result.status);
          return result.file;
        }
        setVerifyState(target.path, result.status);
        return null;
      } catch {
        if (signal?.aborted) {
          if (verificationRef.current[target.path] === 'checking') setVerifyState(target.path);
          return null;
        }
        setVerifyState(target.path, 'invalid');
        return null;
      }
    },
    [local, matches, setVerifyState],
  );
  const chooseFile = useCallback(
    (target: FoundMap) => {
      setSelectedPath(target.path);
      const snap = snapshotRef.current;
      if (!local || busy || target.file || target.ticket || !snap || !isDiskScope(snap.scope))
        return;
      verifyRun.current?.abort();
      const controller = new AbortController();
      verifyRun.current = controller;
      void verifyStar(target, controller.signal);
    },
    [local, busy, verifyStar],
  );
  const selectStar = useCallback(
    (star: DiscoveryStar) => {
      chooseFile(star.file);
      const row = list.current?.querySelector<HTMLElement>('[data-hash="' + star.file.hash + '"]');
      row?.scrollIntoView?.({ block: 'nearest' });
    },
    [chooseFile],
  );
  const existing = file?.id ? maps.find((m) => m.id === file.id) : undefined;
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal?.();
    picker.current?.setAttribute('webkitdirectory', '');
    if (snapshot) matches?.(snapshot.files);
    void canSearchComputer().then(setLocal);
    return () => {
      run.current?.abort();
      verifyRun.current?.abort();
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
  async function chooseFolder() {
    const dirPicker = (
      window as Window & {
        showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<DirectoryHandleLike>;
      }
    ).showDirectoryPicker;
    if (typeof dirPicker === 'function') {
      try {
        const dirHandle = await dirPicker({ mode: 'read' });
        lastDirHandleRef.current = dirHandle;
        void start(dirHandle, 'picker');
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    lastDirHandleRef.current = null;
    picker.current?.click();
  }
  async function start(source: ScanSource, pickerScope: 'picker' | 'files' = 'picker') {
    if (typeof source === 'string' || Array.isArray(source)) {
      lastDirHandleRef.current = null;
    }
    run.current?.abort();
    verifyRun.current?.abort();
    const controller = new AbortController();
    run.current = controller;
    setError('');
    setStatus('busy');
    setFiles([]);
    setVerification({});
    verificationRef.current = {};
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
              scope: typeof source === 'string' ? source : pickerScope,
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
  const pending = groups.filter((g) => !g.file.encrypted && !saved.has(g.file.hash));
  const cluster = pending.flatMap((g) => g.copies.find((c) => folderOf(c.path) === folder) ?? []);
  async function readOrVerify(item: FoundMap, signal: AbortSignal): Promise<File> {
    const current = scannedRef.current.find((f) => f.path === item.path) ?? item;
    if (current.file) return current.file;
    let ready = current;
    if (!ready.ticket) {
      if (!canVerify) throw new Error('Файл недоступен. Обновите поиск.');
      const verified = await verifyStar(ready, signal);
      if (!verified) {
        throw new Error(
          verificationRef.current[ready.path] === 'missing'
            ? 'Файл не найден на диске. Обновите поиск.'
            : 'Не удалось подтвердить файл. Обновите поиск.',
        );
      }
      ready = verified;
    }
    try {
      return await readFound(ready, signal);
    } catch (err) {
      if (!canVerify || signal.aborted) throw err;
      const refreshed = await verifyStar(ready, signal);
      if (!refreshed) throw err;
      return await readFound(refreshed, signal);
    }
  }
  async function collect(items: FoundMap[]) {
    if (!saveCopy || !showCopies || importing || busy || !items.length) return;
    verifyRun.current?.abort();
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
          const source = await readOrVerify(item, controller.signal);
          if (controller.signal.aborted) break;
          const fresh = scannedRef.current.find((f) => f.path === item.path) ?? item;
          const id = fresh.handle
            ? await saveCopy(source, { path: fresh.path, handle: fresh.handle })
            : await saveCopy(source);
          next.set(fresh.hash, id);
          added.set(id, folderOf(fresh.path));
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
    verifyRun.current?.abort();
    setNotice('');
    setImporting(true);
    setError('');
    const controller = new AbortController();
    run.current = controller;
    try {
      const item = await readOrVerify(file, controller.signal);
      if (!controller.signal.aborted) {
        const fresh = scannedRef.current.find((f) => f.path === file.path) ?? file;
        if (fresh.handle) {
          await add(item, { path: fresh.path, handle: fresh.handle });
        } else {
          await add(item);
        }
      }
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
          <Radar /> {t('Найти карты на диске')}
        </h2>
        <button disabled={importing} onClick={close} aria-label={t('Закрыть')}>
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
                if (batch.length) void start(batch, 'picker');
              }}
            />
            <input
              hidden
              type="file"
              multiple
              accept={accept}
              ref={filePicker}
              onChange={(e) => {
                const batch = Array.from(e.target.files ?? []);
                e.target.value = '';
                if (batch.length) void start(batch, 'files');
              }}
            />
            {busy ? (
              <button onClick={stop}>
                <Square /> {t('Остановить')}
              </button>
            ) : (
              <>
                <button disabled={importing} onClick={() => void chooseFolder()}>
                  <FolderOpen /> {t('Выбрать папку')}
                </button>
                <button disabled={importing} onClick={() => filePicker.current?.click()}>
                  <FileUp /> {t('Выбрать файл')}
                </button>
                {local && (
                  <>
                    <button disabled={importing} onClick={() => void start('home')}>
                      <House /> {t('Домашняя папка')}
                    </button>
                    <button disabled={importing} onClick={() => void start('computer')}>
                      <HardDrive /> {t('Все диски')}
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
                  ? t('Домашняя папка')
                  : snapshot.scope === 'computer'
                    ? t('Все диски')
                    : snapshot.scope === 'files'
                      ? t('Выбранные файлы')
                      : t('Выбранная папка')}{' '}
                · {new Date(snapshot.time).toLocaleString(locale)}
              </small>
              <div className="discover-actions">
                <button
                  disabled={importing || (isDiskScope(snapshot.scope) && !local)}
                  onClick={() =>
                    snapshot.scope === 'picker'
                      ? lastDirHandleRef.current
                        ? void start(lastDirHandleRef.current, 'picker')
                        : void chooseFolder()
                      : snapshot.scope === 'files'
                        ? filePicker.current?.click()
                        : void start(snapshot.scope)
                  }
                >
                  {t('Обновить')}
                </button>
                <button
                  disabled={importing}
                  title={t('Удалить только сохранённый список, файлы останутся на диске')}
                  onClick={() => {
                    try {
                      forgetSearch();
                    } catch {
                      setError(t('Не удалось удалить снимок.'));
                      return;
                    }
                    verifyRun.current?.abort();
                    setSnapshot(undefined);
                    setFiles([]);
                    setVerification({});
                    verificationRef.current = {};
                    matches?.([]);
                    setStatus('idle');
                    setError('');
                    setFeedback('');
                  }}
                >
                  {t('Забыть список')}
                </button>
              </div>
              {scanned.length > 0 && !hasFullScanTickets && !scanned[0].file && (
                <small>
                  {canVerify
                    ? t('Сохранённый обзор. При выборе звезды файл подтвердится автоматически; «Обновить» нужно для поиска новых карт и переноса.')
                    : t('Сохранённый обзор. Для доступа к файлам обновите поиск.')}
                </small>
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
            {t('Показывать служебные файлы')}
          </label>
          <small>
            {includeService
              ? t('При следующем поиске включу временные папки, сборки и тестовые примеры.')
              : t('При следующем поиске пропущу временные папки, сборки и тестовые примеры.')}
          </small>
          <HiddenStars items={preferences.hidden} restore={restore} disabled={busy || importing} />
          {feedback && <small role="status">{feedback}</small>}
          {error && <p role="alert">{error}</p>}
          <p role="status">
            {status === 'idle'
              ? t('Выберите, где искать. Файлы останутся на месте.')
              : (busy ? t('Ищу карты…') : status === 'stopped' ? t('Остановлено') : t('Готово')) +
                ' · ' +
                format('Файлов {files} · Разных по содержимому {groups}', { files: files.length, groups: groups.length })}
          </p>
          {status !== 'idle' && (
            <small>
              {format('Папок {folders} · Проверено {checked} · Пропущено {skipped}', {
                folders: progress.folders,
                checked: progress.checked,
                skipped: progress.skipped,
              })}
            </small>
          )}
          {groups.length > 0 && (
            <input
              type="search"
              aria-label={t('Фильтр найденных карт')}
              placeholder={t('Название или путь')}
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
          <ul ref={list} aria-label={t('Найденные карты')}>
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
                    onClick={() => chooseFile(hit)}
                  >
                    <strong>{hit.title}</strong>
                    <small>
                      {hit.name} {g.copies.length > 1 && ' · ' + format('Копий {count}', { count: g.copies.length })}{' '}
                      {g.variants > 1 && ' · ' + format('Вариантов {count}', { count: g.variants })}
                    </small>
                  </button>
                </li>
              );
            })}
          </ul>
          {status === 'done' && !results.length && (
            <p>
              {query
                ? t('Нет совпадений')
                : scanned.length
                  ? t('Все найденные карты скрыты.')
                  : snapshot?.scope === 'files'
                    ? t('Выбранный файл не является поддерживаемой картой')
                    : t('В доступных папках карт не найдено')}
            </p>
          )}
          <small>
            {format('Поиск выполняется локально. Поддерживаются {accept}. Лимит файла 128 МиБ. При поиске по дискам пропускаются скрытые папки, кэши, символические ссылки и недоступные пути.', { accept: accept.split(',').join(', ') })}
          </small>
        </section>
        <section>
          {stars.length > 0 && !busy && (
            <div className="folder-modes">
              <label>
                {t('Контуры')}{' '}
                <select
                  aria-label={t('Контуры папок')}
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
                  <option value="selected">{t('Выбранная папка')}</option>
                  <option value="all">{t('Все папки')}</option>
                  <option value="none">{t('Без контуров')}</option>
                </select>
              </label>
              {hasFullScanTickets && (
                <small>{t('Потяните звезду в другую папку для переноса')}</small>
              )}
            </div>
          )}
          <DiscoveryGalaxy
            outlines={outlines}
            canMove={hasFullScanTickets}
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
              <span>{t('Ближе к центру — моложе · Крупнее — больше узлов')}</span>
              {stars.some((s) => s.alpha) && (
                <span title={t('При равном числе узлов выбирается последняя изменённая карта')}>
                  <b>α</b> · {t('Самая крупная в папке')}
                </span>
              )}
              <span>
                {t('Правки недавно')} <i aria-hidden="true" /> {t('давно')}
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
              <small title={format('Файл изменён {date}', { date: new Date(file.modified).toLocaleString(locale) })}>
                {file.nodes != null && format('{nodes} узл.', { nodes: file.nodes }) + ' · '}
                {format('{kb} КБ', { kb: Math.ceil(file.size / 1024) })} ·{' '}
                {dates.created
                  ? format(
                      dates.source === 'document'
                        ? 'Создана {date}'
                        : dates.source === 'file'
                          ? 'По дате создания файла ≈ {date}'
                          : 'По дате изменения ≈ {date}',
                      { date: new Date(dates.created).toLocaleDateString(locale) },
                    )
                  : t('Возраст неизвестен')}
                {dates.updated && ' · ' + format('Изменена {date}', { date: new Date(dates.updated).toLocaleString(locale) })}
              </small>
              {fileState === 'checking' && (
                <small className="verify-note" role="status">
                  {t('Проверяю файл на диске…')}
                </small>
              )}
              {fileState === 'unchanged' && (
                <small className="verify-note is-ok" role="status">
                  {t('Файл подтверждён на диске')}
                </small>
              )}
              {fileState === 'changed' && (
                <small className="verify-note is-changed" role="status">
                  {t('Файл изменился на диске — показаны актуальные данные')}
                </small>
              )}
              {fileState === 'missing' && (
                <small className="verify-note is-warn" role="alert">
                  {t('Файл не найден по прежнему пути. Обновите поиск, чтобы обновить галактику.')}
                </small>
              )}
              {fileState === 'invalid' && (
                <small className="verify-note is-warn" role="alert">
                  {t('Не удалось подтвердить файл. Обновите поиск на диске.')}
                </small>
              )}
              {existing && (
                <p>
                  {t('В библиотеке')} · {existing.title} ·{' '}
                  {!file.updatedAt
                    ? t('версия неизвестна')
                    : existing.updatedAt === file.updatedAt
                      ? t('дата версии совпадает')
                      : t('дата версии отличается')}
                </p>
              )}
              {group.variants > 1 && <p>{t('Один ID карты, разное содержимое файлов.')}</p>}
              <details open key={file.hash}>
                <summary>
                  {group.copies.length > 1
                    ? format('Идентичных копий · {count}', { count: group.copies.length })
                    : t('Расположение')}
                </summary>
                {[file, ...group.copies.filter((c) => c !== file)].map((c) => (
                  <button
                    className="copy-path"
                    key={c.path}
                    disabled={importing}
                    data-current={c === file}
                    onClick={() => {
                      setQuery('');
                      chooseFile(c);
                    }}
                  >
                    {primary === c ? '★ ' : ''}
                    {c.path}
                  </button>
                ))}
              </details>
              {saveCopy && !busy && !file.encrypted && (
                <div className="discover-actions discover-batch">
                  {loadingCopy && notice ? (
                    <button onClick={() => run.current?.abort()}>{t('Остановить добавление')}</button>
                  ) : (
                    <>
                      <button
                        className="discover-add"
                        disabled={importing || verifying || readOnly || saved.has(file.hash)}
                        onClick={() => void collect([file])}
                      >
                        {saved.has(file.hash) ? t('Уже добавлена') : t('Добавить карту')}
                      </button>
                      <button
                        title={folder || t('Корневая папка')}
                        disabled={importing || verifying || (readOnly && !canVerify) || !cluster.length}
                        onClick={() => void collect(cluster)}
                      >
                        {format('Всю папку · {count}', { count: cluster.length })}
                      </button>
                      <button
                        disabled={importing || verifying || (readOnly && !canVerify) || !pending.length}
                        onClick={() => void collect(pending.map((g) => g.file))}
                      >
                        {format('Все найденные · {count}', { count: pending.length })}
                      </button>
                    </>
                  )}
                  {notice && <small role="status">{notice}</small>}
                  {saved.size > 0 && !importing && <button onClick={close}>{t('К моим картам')}</button>}
                </div>
              )}
              {file.encrypted && (
                <p role="note">
                  {t('🔒 Зашифрованный файл .omx. Откроется только в Сейф-режиме (RAM) без записи в библиотеку браузера.')}
                </p>
              )}
              <div className="discover-actions">
                {existing && !file.encrypted && (
                  <button disabled={importing} onClick={() => open(existing.id)}>
                    {t('Открыть свою')}
                  </button>
                )}
                <button
                  className={!saveCopy || busy || file.encrypted ? 'discover-add' : ''}
                  disabled={importing || verifying || readOnly}
                  onClick={() => void importCopy()}
                >
                  {loadingCopy
                    ? file.encrypted
                      ? t('Читаю файл…')
                      : t('Добавляю…')
                    : file.encrypted
                      ? t('Открыть в Сейф-режиме…')
                      : t('Добавить копию и открыть')}
                </button>
              </div>
            </div>
          ) : (
            <p>{t('Найденные карты появятся здесь. Вы сами решаете, какие добавить в библиотеку.')}</p>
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
  const { t } = useLanguage();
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
      aria-label={t('Переместить файл на диске')}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }}
    >
      <h3>{t('Переместить файл на диске?')}</h3>
      <p>{source.path}</p>
      <small>{t('Новое расположение')}</small>
      <p>{anchor.path.slice(0, -anchor.name.length) + source.name}</p>
      <small>
        {t('Ссылки на прежний путь могут перестать работать. Существующие файлы не заменяются.')}
      </small>
      <div className="discover-actions">
        <button autoFocus onClick={cancel}>
          {t('Отмена')}
        </button>
        <button className="discover-add" onClick={confirm}>
          {t('Переместить')}
        </button>
      </div>
    </dialog>
  );
}
