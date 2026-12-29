// SPDX-License-Identifier: MIT
import { candidate, inspectMap, maxBytes, type MapInfo } from '../../../bin/map-probe.mjs';

import { isServiceFolder } from '../../../bin/discovery-folders.mjs';

export interface ReadableFileHandleLike {
  readonly kind: 'file';
  readonly name: string;
  getFile: () => Promise<File>;
  createWritable?: () => Promise<{
    write: (data: Blob | Uint8Array) => Promise<void>;
    close: () => Promise<void>;
  }>;
  queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

export interface DirectoryHandleLike {
  readonly kind: 'directory';
  readonly name: string;
  entries: () => AsyncIterable<[string, DirectoryHandleLike | ReadableFileHandleLike]>;
}

export type FoundMap = MapInfo & {
  path: string;
  name: string;
  hash: string;
  size: number;
  birthtime?: number;
  modified: number;
  ticket?: string;
  manageable?: boolean;
  verifiedOnly?: boolean;
  file?: File;
  handle?: ReadableFileHandleLike;
};
export type ScanProgress = { checked: number; skipped: number; folders: number; done: boolean };
export const emptyScan: ScanProgress = { checked: 0, skipped: 0, folders: 0, done: false };
export type ScanSource = 'computer' | 'home' | File[] | DirectoryHandleLike;

function isDirectoryHandle(source: ScanSource): source is DirectoryHandleLike {
  return (
    typeof source === 'object' &&
    source !== null &&
    !Array.isArray(source) &&
    source.kind === 'directory' &&
    typeof source.entries === 'function'
  );
}
const request = (action: string, signal?: AbortSignal, includeService = false) =>
  fetch('/map-discovery/' + action, {
    method: 'POST',
    headers: {
      'X-Mindmapix-Discovery': '1',
      ...(includeService ? { 'X-Mindmapix-Include-Service': '1' } : {}),
    },
    signal,
    cache: 'no-store',
    redirect: 'error',
  });
export async function canSearchComputer() {
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) return false;
  try {
    return (await request('available')).status === 204;
  } catch {
    return false;
  }
}

export function groupFiles(files: FoundMap[]) {
  const groups = new Map<string, FoundMap[]>(),
    versions = new Map<string, Set<string>>();
  for (const file of files) {
    const copies = groups.get(file.hash) ?? [];
    copies.push(file);
    groups.set(file.hash, copies);
    if (file.id) {
      const hashes = versions.get(file.id) ?? new Set<string>();
      hashes.add(file.hash);
      versions.set(file.id, hashes);
    }
  }
  return Array.from(groups.values(), (copies) => ({
    file: copies[0],
    copies,
    variants: versions.get(copies[0].id ?? '')?.size ?? 1,
  }));
}

export async function scanMaps(
  source: ScanSource,
  signal: AbortSignal,
  accept: string,
  report: (files: FoundMap[], progress: ScanProgress) => void,
  includeService = false,
) {
  const hits: FoundMap[] = [];
  const allowed = new Set(accept.toLowerCase().split(','));
  const supported = (name: string) => allowed.has('.' + name.toLowerCase().split('.').pop());
  let progress = { ...emptyScan };
  let last = 0;
  const update = () => {
    if (signal.aborted) return;
    if (progress.done || Date.now() - last > 120) {
      report(hits.slice(), { ...progress });
      last = Date.now();
    }
  };
  if (typeof source === 'string') {
    const response = await request(source, signal, includeService);
    if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('ndjson'))
      throw new Error(
        response.status === 429
          ? 'Поиск уже идёт в другой вкладке.'
          : 'Поиск на компьютере недоступен. Выберите папку.',
      );
    const reader = response.body.getReader(),
      decoder = new TextDecoder();
    let buffer = '';
    while (!signal.aborted) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop()!;
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.file) {
          if (supported(event.file.name)) hits.push(event.file);
        } else progress = event;
      }
      update();
    }
    if (!progress.done && !signal.aborted)
      throw new Error('Поиск прерван. Проверьте локальный сервер.');
    return;
  }
  const folders = new Set<string>();
  const inspectCandidateFile = async (
    file: File,
    path: string,
    handle?: ReadableFileHandleLike,
  ) => {
    progress.checked++;
    try {
      if (file.size > maxBytes) {
        progress.skipped++;
        return;
      }
      const data = await file.arrayBuffer();
      const info = inspectMap(file.name, new Uint8Array(data));
      if (info) {
        const digest = await crypto.subtle.digest('SHA-256', data);
        const hash = Array.from(new Uint8Array(digest), (v) =>
          v.toString(16).padStart(2, '0'),
        ).join('');
        hits.push({
          ...info,
          path,
          file,
          ...(handle ? { handle } : {}),
          name: file.name,
          hash,
          size: file.size,
          modified: file.lastModified,
        });
      }
    } catch {
      progress.skipped++;
    }
    update();
  };

  if (isDirectoryHandle(source)) {
    const walk = async (dir: DirectoryHandleLike, prefix: string) => {
      if (signal.aborted) return;
      if (prefix) {
        folders.add(prefix);
        progress.folders = folders.size;
      }
      try {
        for await (const [entryName, entry] of dir.entries()) {
          if (signal.aborted) return;
          if (!entryName || entryName.startsWith('.')) continue;
          const entryPath = prefix ? `${prefix}/${entryName}` : entryName;
          if (entry.kind === 'directory') {
            if (!includeService && isServiceFolder(entryName)) continue;
            await walk(entry, entryPath);
          } else if (entry.kind === 'file') {
            if (!candidate(entryName) || !supported(entryName)) continue;
            try {
              const file = await entry.getFile();
              await inspectCandidateFile(file, entryPath, entry);
            } catch {
              progress.skipped++;
              update();
            }
          }
        }
      } catch {
        progress.skipped++;
        update();
      }
    };
    await walk(source, source.name);
    progress.done = true;
    update();
    return;
  }

  for (const file of source) {
    if (signal.aborted) return;
    const path = file.webkitRelativePath || file.name;
    const folder = path.substring(0, path.lastIndexOf('/'));
    if (!includeService && folder.split('/').some(isServiceFolder)) continue;
    if (folder) folders.add(folder);
    progress.folders = folders.size;
    if (!candidate(file.name) || !supported(file.name)) continue;
    await inspectCandidateFile(file, path);
  }
  progress.done = true;
  update();
}

export type VerifyFoundResult =
  | { status: 'unchanged' | 'changed'; file: FoundMap }
  | { status: 'missing' | 'invalid' };

export async function verifyFound(
  map: FoundMap,
  scope: 'home' | 'computer',
  includeService: boolean,
  signal?: AbortSignal,
): Promise<VerifyFoundResult> {
  const response = await fetch('/map-discovery/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Mindmapix-Discovery': '1',
    },
    body: JSON.stringify({
      path: map.path,
      scope,
      includeService,
      ...(/^[a-f0-9]{64}$/.test(map.hash) ? { expectedHash: map.hash } : {}),
    }),
    signal,
    cache: 'no-store',
    redirect: 'error',
  });
  if (response.status === 200) {
    return (await response.json()) as { status: 'unchanged' | 'changed'; file: FoundMap };
  }
  if (response.status === 404) return { status: 'missing' };
  if (response.status === 409 || response.status === 403) return { status: 'invalid' };
  throw new Error('Не удалось проверить файл на диске. Проверьте локальный сервер.');
}

export async function readFound(map: FoundMap, signal: AbortSignal) {
  if (map.file) return map.file;
  const response = await request('file/' + map.ticket, signal);
  if (!response.ok) throw new Error('Файл изменился или доступ истёк. Повторите поиск.');
  return new File([await response.blob()], map.name, { lastModified: map.modified });
}

export async function manageDuplicate(
  action: 'trash' | 'symlink',
  source: FoundMap,
  keep: FoundMap,
) {
  if (
    !source.manageable ||
    !source.ticket ||
    !keep.ticket ||
    source.hash !== keep.hash ||
    source.path === keep.path
  )
    throw new Error('Для работы с копиями запустите локальный поиск по диску.');
  const response = await request(
    [action, source.ticket, keep.ticket].join('/'),
    new AbortController().signal,
  );
  if (response.status === 204) return;
  if (response.status === 423) {
    const { dependent } = await response.json();
    throw new Error(
      'Файл защищён. На него ведёт ссылка ' + dependent +
      '. Сначала перенаправьте её или замените самостоятельной копией и повторите поиск.',
    );
  }
  if (response.status === 500) {
    const data = await response.json();
    if (data.recovery)
      throw new Error('Не удалось вернуть копию на место. Проверьте путь ' + data.recovery);
  }
  if (response.status === 501) throw new Error('Системная корзина недоступна.');
  if (response.status === 429) throw new Error('Дождитесь завершения другой операции.');
  throw new Error(
    'Не удалось изменить копию. Проверьте права доступа и повторите поиск для сверки файлов.',
  );
}

export type StarPreferences = {
  primary: Record<string, string>;
  hidden: { path: string; hash: string; title: string }[];
};
const preferencesKey = 'mindmapix-discovery-stars-v1';
export function readStarPreferences(): StarPreferences {
  try {
    const data = JSON.parse(localStorage.getItem(preferencesKey) ?? 'null');
    if (data?.primary && Array.isArray(data.hidden)) return data;
  } catch {
    /* preferences unavailable */
  }
  return { primary: {}, hidden: [] };
}
export function writeStarPreferences(data: StarPreferences) {
  localStorage.setItem(preferencesKey, JSON.stringify(data));
}

export async function moveFound(source: FoundMap, anchor: FoundMap): Promise<FoundMap> {
  if (!source.ticket || !anchor.ticket) throw new Error('Обновите поиск на диске.');
  const result = await request(['move', source.ticket, anchor.ticket].join('/'));
  if (result.status === 200) {
    const { path, ticket } = await result.json();
    return { ...source, path, ticket };
  }
  if (result.status === 412) throw new Error('В этой папке уже есть файл с таким именем.');
  if (result.status === 422) throw new Error('Перенос возможен только в пределах одного тома.');
  if (result.status === 423) throw new Error('На файл ведёт ссылка ' + (await result.json()).dependent);
  if (result.status === 500) {
    const { recovery } = await result.json();
    if (recovery) throw new Error('Проверьте расположение исходного файла: ' + recovery);
  }
  throw new Error('Перенос не подтверждён. Проверьте права и обновите карту диска.');
}
