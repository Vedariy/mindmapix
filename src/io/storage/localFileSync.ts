// SPDX-License-Identifier: MIT

import { triggerFileDownload } from '../exporters/pngExporter';
import { mapRepository } from './mapRepository';

export interface WritableFileHandleLike {
  readonly name: string;
  queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  createWritable: () => Promise<{
    write: (data: Blob | Uint8Array) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

export interface ReadableWritableFileHandleLike extends WritableFileHandleLike {
  getFile: () => Promise<File>;
}

interface SaveFilePickerWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<WritableFileHandleLike>;
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<ReadableWritableFileHandleLike[]>;
}

export function isOpenFilePickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as SaveFilePickerWindow).showOpenFilePicker === 'function'
  );
}

export function isFileSystemAccessSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as SaveFilePickerWindow).showSaveFilePicker === 'function'
  );
}

export interface LocalSaveOutcome {
  mode: 'disk-handle' | 'download' | 'cancelled';
  fileName: string;
}

async function ensureWritePermission(handle: WritableFileHandleLike): Promise<boolean> {
  if (typeof handle.queryPermission === 'function') {
    const state = await handle.queryPermission({ mode: 'readwrite' });
    if (state === 'granted') return true;
  }
  if (typeof handle.requestPermission === 'function') {
    const req = await handle.requestPermission({ mode: 'readwrite' });
    return req === 'granted';
  }
  return true;
}

export async function getLinkedLocalFileName(mapId: string): Promise<string | null> {
  const stored = await mapRepository.loadFileHandle(mapId);
  return stored?.fileName ?? null;
}

export async function unlinkLocalFile(mapId: string): Promise<void> {
  await mapRepository.clearFileHandle(mapId);
}

/**
 * Сохраняет `.omx` архив напрямую на диск через File System Access API (перезаписывая
 * привязанный файл при повторном Cmd/Ctrl+S), с плавным fallback на скачивание в Safari/Firefox.
 */
export async function saveOmxToLocalFile(params: {
  mapId: string;
  omxBytes: Uint8Array;
  suggestedFileName: string;
  documentUpdatedAt?: string;
  forcePicker?: boolean;
}): Promise<LocalSaveOutcome> {
  const { mapId, omxBytes, suggestedFileName, forcePicker = false } = params;
  const copy = new Uint8Array(omxBytes.byteLength);
  copy.set(omxBytes);
  const blob = new Blob([copy], { type: 'application/octet-stream' });

  async function download(): Promise<LocalSaveOutcome> {
    triggerFileDownload(blob, suggestedFileName);
    try {
      // A download gives no completion signal. Preserve any verified linked file.
      if (!(await mapRepository.loadFileHandle(mapId))) {
        await mapRepository.saveFileHandle(mapId, null, suggestedFileName);
      }
    } catch {
      // Browser downloads also work when metadata storage is unavailable.
    }
    return { mode: 'download', fileName: suggestedFileName };
  }

  if (!isFileSystemAccessSupported()) {
    return download();
  }

  let handle: WritableFileHandleLike | null = null;

  if (!forcePicker) {
    const stored = await mapRepository.loadFileHandle(mapId);
    if (stored?.handle && typeof (stored.handle as WritableFileHandleLike).createWritable === 'function') {
      const candidate = stored.handle as WritableFileHandleLike;
      try {
        if (await ensureWritePermission(candidate)) {
          handle = candidate;
        }
      } catch {
        handle = null;
      }
    }
  }

  if (!handle) {
    try {
      const picker = (window as SaveFilePickerWindow).showSaveFilePicker!;
      handle = await picker({
        suggestedName: suggestedFileName,
        types: [
          {
            description: 'mindmapix Archive (.omx)',
            accept: {
              'application/zip': ['.omx'],
              'application/octet-stream': ['.omx'],
            },
          },
        ],
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { mode: 'cancelled', fileName: suggestedFileName };
      }
      // Если браузер заблокировал пикер (например, iframe/sandbox), выполняем обычное скачивание
      return download();
    }
  }

  try {
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    await mapRepository.saveFileHandle(mapId, handle, handle.name || suggestedFileName, params.documentUpdatedAt);
    return {
      mode: 'disk-handle',
      fileName: handle.name || suggestedFileName,
    };
  } catch {
    // Если файл был перемещён/удалён на диске — сбрасываем устаревший handle и отдаём скачивание
    await mapRepository.clearFileHandle(mapId);
    return download();
  }
}

export interface EphemeralSaveOutcome {
  mode: 'disk-handle' | 'download' | 'cancelled';
  fileName: string;
  handle: WritableFileHandleLike | null;
}

/**
 * Открывает локальный файл карты через File System Access API (возвращая RAM-handle для ⌘S).
 * Возвращает `null`, если API недоступен (нужен fallback на `<input type="file">`),
 * или `'cancelled'` при отмене диалога пользователем.
 */
export async function openLocalMapFileWithPicker(
  extensions: string[] = ['.omx', '.imx', '.mmap', '.mytx', '.json', '.zip'],
): Promise<{ file: File; handle: ReadableWritableFileHandleLike } | 'cancelled' | null> {
  if (!isOpenFilePickerSupported()) return null;
  try {
    const picker = (window as SaveFilePickerWindow).showOpenFilePicker!;
    const handles = await picker({
      multiple: false,
      types: [
        {
          description: 'Карты MindMapix (.omx, .imx, .mmap, .mytx)',
          accept: {
            'application/octet-stream': extensions,
          },
        },
      ],
    });
    const handle = handles[0];
    if (!handle) return 'cancelled';
    const file = await handle.getFile();
    return { file, handle };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return null;
  }
}

/**
 * Записывает зашифрованный `.omx` на диск, удерживая FileSystemFileHandle ТОЛЬКО в RAM
 * (никогда не записывает имя файла или handle в IndexedDB `mindmapix-db`).
 */
export async function saveBytesWithEphemeralHandle(params: {
  bytes: Uint8Array;
  suggestedFileName: string;
  handle?: WritableFileHandleLike | null;
  forcePicker?: boolean;
}): Promise<EphemeralSaveOutcome> {
  const { bytes, suggestedFileName, forcePicker = false } = params;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'application/octet-stream' });

  const download = (): EphemeralSaveOutcome => {
    triggerFileDownload(blob, suggestedFileName);
    return { mode: 'download', fileName: suggestedFileName, handle: null };
  };

  if (!isFileSystemAccessSupported()) {
    return download();
  }

  let handle: WritableFileHandleLike | null = null;
  if (!forcePicker && params.handle && typeof params.handle.createWritable === 'function') {
    try {
      if (await ensureWritePermission(params.handle)) {
        handle = params.handle;
      }
    } catch {
      handle = null;
    }
  }

  if (!handle) {
    try {
      const picker = (window as SaveFilePickerWindow).showSaveFilePicker!;
      handle = await picker({
        suggestedName: suggestedFileName,
        types: [
          {
            description: 'Зашифрованная карта MindMapix (.omx)',
            accept: {
              'application/octet-stream': ['.omx'],
            },
          },
        ],
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { mode: 'cancelled', fileName: suggestedFileName, handle: null };
      }
      return download();
    }
  }

  try {
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return {
      mode: 'disk-handle',
      fileName: handle.name || suggestedFileName,
      handle,
    };
  } catch {
    return download();
  }
}
