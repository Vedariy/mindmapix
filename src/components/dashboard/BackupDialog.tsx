// SPDX-License-Identifier: MIT
import { getLocaleTag, useLanguage } from '../../core/model/interfaceLanguage';
import { mapSpaces } from '../../core/model/mapSpaces';
import { useSyncExternalStore } from 'react';
import { canConnect, configureCopies, readCopyStatus, saveCopy, subscribeCopies } from '../../io/storage/libraryCopies';
import { useQueryClient } from '@tanstack/react-query';
import { ArchiveRestore, Check, Download, HardDrive, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_WORKSPACE_ID, type MapSummary, type Workspace } from '../../core/model/types';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
import {
  type ImportChoice,
  type BackupContents,
  type WorkspaceBackupPayload,
  decodeWorkspaceBackup,
  prepareWorkspaceBackup,
  packWorkspaceBackup,
  restoreBackupPayload,
} from '../../io/omx/workspaceBackupCodec';
import { mapQueryKeys, soilQueryKeys, workspaceQueryKeys } from '../../io/queries/mapQueries';
import './backup.css';

export type BackupRequest = 'export' | File;
type Props = {
  request: BackupRequest;
  workspaceId: string;
  workspaces: Workspace[];
  maps: MapSummary[];
  currentMap?: BackupContents['maps'][number];
  onClose: () => void;
  onHighlight?: (ids: Set<string> | null) => void;
  onRestored?: () => void;
  onLocate?: (id: string | null) => void;
};

type Receipt = { at: string; versions: Record<string, string> };
const receiptKey = (scope: string) => 'mindmapix-backup-created-v1:' + scope;
function readReceipt(scope: string): Receipt | null {
  try {
    const value = JSON.parse(localStorage.getItem(receiptKey(scope)) ?? 'null');
    return value?.versions && typeof value.at === 'string' ? value : null;
  } catch {
    return null;
  }
}

function dateLabel(iso: string) {
  return new Date(iso).toLocaleString(getLocaleTag(), { dateStyle: 'medium', timeStyle: 'short' });
}

export function CopyWarning({ open }: { open: () => void }) {
  const state = useSyncExternalStore(subscribeCopies, readCopyStatus);
  if (!state.error) return null;
  return <button className="copy-warning" onClick={open}>
    <HardDrive size={16} /> <span role="alert">{state.message}</span>
  </button>;
}

function LibraryCopies({ currentMap }: Pick<Props, 'currentMap'>) {
  const { t } = useLanguage();
  const state = useSyncExternalStore(subscribeCopies, readCopyStatus);
  return <section className="library-copies">
    <strong>{t('Автокопии всей библиотеки')}{state.folder && ' · ' + state.folder}</strong>
    {canConnect() ? <>
      <small>{t('После изменений раз в минуту создаётся новый ZIP со всеми пространствами, картами и записями, включая корзину. Старые архивы остаются в папке. Выберите личную папку.')}</small>
      {state.folder && <button disabled={state.busy} onClick={() => void saveCopy(true, currentMap)}>{t('Создать копию сейчас')}</button>}
      <button disabled={state.busy} onClick={() => void configureCopies(!state.folder, currentMap)}>
        {state.folder ? t('Отключить автокопии') : t('Выбрать папку и включить')}
      </button>
      <small role="status" style={{ color: state.error ? '#ffbb96' : undefined }}>{state.message}</small>
    </> : <small>{t('Браузер не поддерживает запись в папку. Скачайте ZIP вручную.')}</small>}
    <small>{t('В другом браузере или на другом порту выберите «Восстановить из файла» и откройте нужный ZIP. Слияние выполняется вручную.')}</small>
  </section>;
}

export function BackupDialog({
  request,
  workspaceId,
  workspaces,
  maps,
  currentMap,
  onClose,
  onHighlight,
  onRestored,
  onLocate,
}: Props) {
  const { t, format, locale } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const [scope, setScope] = useState(() =>
    workspaces.some((w) => w.id === workspaceId) ? workspaceId : 'all',
  );
  const [file, setFile] = useState<File | null>(request === 'export' ? null : request);
  const [snapshot, setSnapshot] = useState<BackupContents | null>(null);
  const [payload, setPayload] = useState<WorkspaceBackupPayload | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState(new Map<string, ImportChoice>());
  const [restored, setRestored] = useState(false);
  const [receipt, setReceipt] = useState(() => readReceipt(scope));
  const contents = file ? payload : snapshot;
  const trashedNotes = contents?.soilSeeds?.filter(note => note.state === 'composted').length ?? 0;
  const existing = useMemo(() => new Set(maps.map((m) => m.id)), [maps]);
  const collisions = payload?.maps.filter((m) => existing.has(m.document.id)).length ?? 0;
  const changed = snapshot?.maps.filter(
    ({ document: d }) => receipt?.versions[d.id] !== d.meta.updatedAt,
  ).length;
  const extras =
    scope === 'all'
      ? 0
      : snapshot?.maps.filter(
          ({ document: d }) => !mapSpaces(d.meta).includes(scope),
        ).length;
  const assets = contents?.maps.reduce(
    (n, m) => n + Object.keys(m.assetBlobs).filter((id) => m.document.assets[id]).length,
    0,
  );

  useEffect(() => {
    const el = dialog.current!;
    if (el.showModal) el.showModal();
    else el.open = true;
    return () => el.close?.();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setReceipt(readReceipt(scope));
    async function load() {
      try {
        if (file) {
          const buffer = await file.arrayBuffer();
          if (!signal.aborted) setPayload(decodeWorkspaceBackup(buffer));
        } else {
          const prepared = await prepareWorkspaceBackup({ workspaceId: scope, currentMap, signal });
          if (!signal.aborted) setSnapshot(prepared);
        }
      } catch (err) {
        if (!signal.aborted)
          setError(
            file
              ? t('Не удалось прочитать копию MindMapix. Проверьте файл .mindmapix.zip.')
              : err instanceof Error
                ? err.message
                : t('Не удалось получить данные карт.'),
          );
      }
    }
    void load();
    return () => controller.abort();
  }, [scope, file, currentMap]);

  useEffect(() => {
    onHighlight?.(contents ? new Set(contents.maps.map((m) => m.document.id)) : null);
    return () => {
      onHighlight?.(null);
      onLocate?.(null);
    };
  }, [contents, onHighlight, onLocate]);

  function reset(next: File | null) {
    setError('');
    setMessage('');
    setChoices(new Map());
    setPayload(null);
    setSnapshot(null);
    setFile(next);
    setRestored(false);
  }
  function download() {
    if (!snapshot || busy) return;
    setError('');
    setMessage('');
    try {
      const { bytes, fileName } = packWorkspaceBackup(snapshot, scope);
      triggerFileDownload(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }), fileName);
      const next = {
        at: new Date().toISOString(),
        versions: Object.fromEntries(
          snapshot.maps.map(({ document: d }) => [d.id, d.meta.updatedAt]),
        ),
      };
      setReceipt(next);
      try {
        localStorage.setItem(receiptKey(scope), JSON.stringify(next));
      } catch {
        /* Optional history */
      }
      setMessage(format('Архив создан. Проверьте загрузку файла «{fileName}».', { fileName }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Не удалось создать архив.'));
    }
  }
  async function restore() {
    if (!payload || busy || restored) return;
    setBusy(true);
    setError('');
    try {
      const result = await restoreBackupPayload(payload, choices);
      for (const id of result.replacedIds) client.removeQueries({ queryKey: mapQueryKeys.detail(id) });
      setRestored(true);
      setMessage(
        format('Добавлено карт — {added}, заменено — {replaced}, пропущено — {skipped}, записей — {seeds}.', {
          added: result.restoredMaps - result.replacedIds.length,
          replaced: result.replacedIds.length,
          skipped: result.skippedMaps,
          seeds: result.restoredSoilSeeds,
        }) +
          (result.layoutSaved ? '' : t(' Не удалось сохранить расположение звёзд и ручные связи.')),
      );
      onRestored?.();
      await Promise.all(
        [mapQueryKeys.list(), workspaceQueryKeys.list(), soilQueryKeys.list()].map((queryKey) =>
          client.invalidateQueries({ queryKey }),
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Не удалось восстановить копию.'));
    } finally {
      setBusy(false);
    }
  }
  const hasData = !!(contents?.maps.length || contents?.soilSeeds?.length);
  return (
    <dialog
      ref={dialog}
      className="backup-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const next = e.dataTransfer.files[0];
        if (next && !busy) reset(next);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="backup-body">
        <div className="backup-heading">
          <h2 id="backup-title">{t('Резервные копии')}</h2>
          <button
            type="button"
            aria-label={t('Закрыть резервные копии')}
            disabled={busy}
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </div>
        {!file ? (
          <>
            <div className="backup-storage">
              <HardDrive size={18} />
              <div>
                {t('Карты хранятся в этом браузере')}<small>{location.origin} · IndexedDB</small>
                <small>{t('Личные раскрытия сохраняются отдельно в разделе «Только я».')}</small>
              </div>
            </div>
            <LibraryCopies currentMap={currentMap} />
            <label>
              {t('Что включить в копию')}
              <select
                value={scope}
                onChange={(e) => {
                  reset(null);
                  setScope(e.target.value);
                }}
              >
                <option value="all">{t('Все пространства')}</option>
                {workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="backup-history">
              {receipt ? (
                <>
                  {t('Последний архив этого набора')}
                  <small>
                    {dateLabel(receipt.at)}
                    {snapshot && ' · ' + format('Новых или изменённых карт — {count}', { count: changed ?? 0 })}
                  </small>
                </>
              ) : (
                t('Нет данных о предыдущих копиях этого набора.')
              )}
            </div>
          </>
        ) : (
          <div className="backup-file">
            {t('Восстановление из файла')}<small>{file.name}</small>
            {payload && (
              <small>
                {dateLabel(payload.manifest.exportedAt)} ·{' '}
                {payload.manifest.workspaces.map((w) => w.name).join(', ')}
              </small>
            )}
          </div>
        )}
        <div aria-live="polite">
          {!contents && !error && <span>{t('Проверяем состав архива…')}</span>}
          {contents && (
            <>
              <div className="backup-count">{format('Карт в архиве — {count}', { count: contents.maps.length })}</div>
              <small>
                {format('Вложений — {assets} · Записей — {seeds}', { assets: assets ?? 0, seeds: contents.soilSeeds?.length ?? 0 })}
              </small>
              {trashedNotes > 0 && (
                <p role="note">
                  {format('В копию входят тексты записей из корзины ({count}). Для передачи одной карты проверьте её содержимое и сохраните в .omx.', { count: trashedNotes })}
                </p>
              )}
              {!!extras && <small>{format('Подкарт из других пространств — {count}', { count: extras })}</small>}
              {contents.maps.length > 0 && (
                <ul aria-label={t('Карты в архиве')}>
                  {contents.maps.map(({ document: d }) => (
                    <li key={d.id}>
                      <Check size={15} />
                      <div>
                        {onLocate && existing.has(d.id) && (
                          <button
                            type="button"
                            className="backup-locate"
                            onClick={() => onLocate(d.id)}
                            onFocus={() => onLocate(d.id)}
                            onMouseEnter={() => onLocate(d.id)}
                            aria-label={format('Показать на карте «{title}»', { title: d.meta.title })}
                          >
                            {d.meta.title}
                          </button>
                        )}
                        <span className="backup-name">{d.meta.title}</span>
                        {file && !restored && existing.has(d.id) ? (
                          <label>
                            <small>{t('В библиотеке')} · {new Date(maps.find(m => m.id === d.id)!.updatedAt).toLocaleString(locale)}</small>
                            <small>{t('В архиве')} · {new Date(d.meta.updatedAt).toLocaleString(locale)}</small>
                            <select aria-label={format('Действие для «{title}»', { title: d.meta.title })}
                              disabled={busy} value={choices.get(d.id) ?? 'keep'}
                              onChange={event => setChoices(new Map(choices).set(d.id, event.target.value as ImportChoice))}>
                              <option value="keep">{t('Оставить существующую')}</option>
                              <option value="copy">{t('Создать копию')}</option>
                              {currentMap?.document.id !== d.id && <option value="replace">{t('Заменить из архива')}</option>}
                            </select>
                            {currentMap?.document.id === d.id && <small>{t('Для замены открытой карты перейдите в библиотеку.')}</small>}
                          </label>
                        ) : (
                          !file &&
                          scope !== 'all' &&
                          !mapSpaces(d.meta).includes(scope) && (
                            <small>
                              {t('Подкарта')} ·{' '}
                              {
                                snapshot?.workspaces.find(
                                  (w) => w.id === (d.meta.workspaceId ?? DEFAULT_WORKSPACE_ID),
                                )?.name
                              }
                            </small>
                          )
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {!hasData && <small>{t('Здесь пока нет карт или записей.')}</small>}
              {file && !restored && hasData && (
                <p>
                  {collisions > 0 && <>{format('Уже есть в библиотеке — {count}. ', { count: collisions })}</>}{t('Новые карты и записи добавятся в библиотеку.')}
                  {[...choices.values()].includes('replace') && <strong>{t(' Выбранные для замены карты будут перезаписаны.')}</strong>}
                </p>
              )}
              {!file && hasData && (
                <small>
                  {t('Включены подкарты и связи между выбранными картами. История версий остаётся в браузере.')}
                </small>
              )}
            </>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        {restored ? (
          <button type="button" className="backup-main" disabled={busy} onClick={onClose}>
            {t('Готово')}
          </button>
        ) : (
          <div className="backup-actions">
            {!file ? (
              <button type="button" className="backup-main" disabled={!hasData} onClick={download}>
                <Download size={17} />
                {t('Скачать резервную копию (.zip)')}
              </button>
            ) : (
              payload && (
                <button
                  type="button"
                  className="backup-main"
                  disabled={busy || !hasData}
                  onClick={() => void restore()}
                >
                  {busy ? t('Восстанавливаем…') : [...choices.values()].includes('replace') ? t('Заменить и восстановить') : t('Добавить из архива')}
                </button>
              )
            )}
            <button type="button" disabled={busy} onClick={() => picker.current?.click()}>
              <ArchiveRestore size={17} />
              {file ? t('Выбрать другой файл…') : t('Восстановить из файла…')}
            </button>
            {file && (
              <button type="button" disabled={busy} onClick={() => reset(null)}>
                {t('К созданию копии')}
              </button>
            )}
          </div>
        )}
        <input
          hidden
          type="file"
          accept=".zip"
          ref={picker}
          aria-label={t('Выбрать архив MindMapix')}
          onChange={(e) => {
            const selected = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (selected) reset(selected);
          }}
        />
      </div>
    </dialog>
  );
}
