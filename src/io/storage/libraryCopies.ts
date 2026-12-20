// SPDX-License-Identifier: MIT
import { openDB } from 'idb';
import { type BackupContents, prepareWorkspaceBackup, packWorkspaceBackup, decodeWorkspaceBackup } from '../omx/workspaceBackupCodec';
import { watchLibrary } from './libraryChanges';

type CurrentMap = BackupContents['maps'][number];
const access = { mode: 'readwrite' } as const;
type Folder = FileSystemDirectoryHandle & {
  queryPermission(mode: typeof access): Promise<PermissionState>;
  requestPermission(mode: typeof access): Promise<PermissionState>;
};
const picker = () => (window as Window & {
  showDirectoryPicker?: (options: typeof access) => Promise<Folder>;
}).showDirectoryPicker;
export const canConnect = () => typeof picker() === 'function';
const database = () => openDB('mindmapix-library-copy', 1, {
  upgrade(db) { db.createObjectStore('settings'); },
});
type Config = { folder: Folder; token: string };
let config: Config | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let revision = 0;
let running = false;
let status = { folder: '', message: '', error: false, busy: false };
const listeners = new Set<() => void>();
export const readCopyStatus = () => status;
export function subscribeCopies(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
function report(message: string, error = false, busy = false) {
  status = { folder: config?.folder.name ?? '', message, error, busy };
  listeners.forEach(fn => fn());
}

export async function writeSnapshot(folder: FileSystemDirectoryHandle, bytes: Uint8Array) {
  const stamp = new Date().toISOString().replace(/:/g, '-');
  const name = stamp + '-' + crypto.randomUUID() + '.mindmapix.zip';
  const handle = await folder.getFileHandle(name, { create: true });
  const stream = await handle.createWritable();
  try {
    await stream.write(new Uint8Array(bytes));
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }
  const saved = new Uint8Array(await (await handle.getFile()).arrayBuffer());
  if (saved.length !== bytes.length || saved.some((v,i) => v !== bytes[i])) throw Error('Incomplete copy');
  decodeWorkspaceBackup(saved);
}

const pendingKey = 'mindmapix:pending-library-copy';
function pending() {
  try { return localStorage.getItem(pendingKey); } catch { return null; }
}
function schedule() {
  if (config) {
    try { localStorage.setItem(pendingKey, crypto.randomUUID()); } catch { /* session only */ }
  }
  revision++;
  if (!config || running || timer || status.error) return;
  report('Есть изменения. Копия будет создана в течение минуты.');
  timer = setTimeout(() => void saveCopy(), 60000);
}

export async function saveCopy(manual = false, currentMap?: CurrentMap) {
  if (!config || running) return;
  clearTimeout(timer);
  timer = undefined;
  const { folder, token } = config;
  const start = revision;
  const marker = pending();
  running = true;
  report('Создаю копию…', false, true);
  try {
    const permission = await (manual ? folder.requestPermission(access) : folder.queryPermission(access));
    if (permission !== 'granted') {
      report('Нет доступа к папке. Нажмите «Создать копию сейчас».', true);
      return;
    }
    const { bytes, mapCount, soilSeedCount } = packWorkspaceBackup(await prepareWorkspaceBackup({ currentMap }));
    if (!mapCount && !soilSeedCount) {
      report('Пока нет карт и записей для копирования.');
      return;
    }
    const db = await database();
    if ((await db.get('settings', 'config'))?.token !== token) {
      config = undefined;
      report('Настройки изменены в другой вкладке. Обновите страницу.', true);
      return;
    }
    await writeSnapshot(folder, bytes);
    if (marker && marker === pending()) {
      try { localStorage.removeItem(pendingKey); } catch { /* retry on launch */ }
    }
    report('Копия проверена · ' + new Date().toLocaleString() + ' · Карт ' + mapCount + ' · Записей ' + soilSeedCount);
  } catch {
    report('Запись не подтверждена. Проверьте доступ к папке и свободное место.', true);
  } finally {
    running = false;
    if (revision !== start) schedule();
  }
}

export async function configureCopies(enable: boolean, currentMap?: CurrentMap) {
  if (running || status.busy) return;
  report('Настройка…', false, true);
  try {
    const next = enable ? { folder: await picker()!.call(window, access), token: crypto.randomUUID() } : undefined;
    const db = await database();
    if (next) await db.put('settings', next, 'config');
    else await db.delete('settings', 'config');
    config = next;
    clearTimeout(timer);
    timer = undefined;
    report('');
    if (next) { schedule(); await saveCopy(false, currentMap); }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') report('');
    else report('Не удалось изменить настройки копирования.', true);
  }
}

export async function startCopies() {
  if (!canConnect()) return;
  watchLibrary(schedule);
  window.addEventListener('visibilitychange', () => {
    if (document.hidden && timer) void saveCopy();
  });
  try {
    const db = await database();
    config = await db.get('settings', 'config');
    if (!config) return;
    if (await config.folder.queryPermission(access) !== 'granted') {
      report('Для автокопий нужен доступ к папке.', true);
    } else if (revision || pending()) await saveCopy();
    else report('Автокопирование включено.');
  } catch {
    report('Не удалось проверить настройки автокопирования.', true);
  }
}
