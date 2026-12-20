// SPDX-License-Identifier: MIT

import { useSyncExternalStore } from 'react';
import type { EditorController } from '../core/store/editorStore';
import { mapRepository } from './storage/mapRepository';

import { version as APP_VERSION } from '../../package.json';
export { APP_VERSION };

export interface AppUpdateState {
  updateAvailable: boolean;
  remoteVersion: string | null;
  checking: boolean;
  updating: boolean;
}

const INITIAL_STATE: AppUpdateState = {
  updateAvailable: false,
  remoteVersion: null,
  checking: false,
  updating: false,
};

let state: AppUpdateState = { ...INITIAL_STATE };
let bootBuildHash: string | null = null;
let lastVisibilityCheckAt = 0;
let monitorInstalled = false;
const listeners = new Set<() => void>();

function emit(patch: Partial<AppUpdateState>): void {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

export function getAppUpdateState(): AppUpdateState {
  return state;
}

export function useAppUpdateState(): AppUpdateState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => INITIAL_STATE,
  );
}

export function parseWorkOfflineMeta(
  source: string,
): { version: string; appVersion?: string } | null {
  const verMatch = /\bversion:\s*"([^"]+)"/.exec(source);
  if (!verMatch?.[1]) return null;
  const appVerMatch = /\bappVersion:\s*"([^"]+)"/.exec(source);
  return {
    version: verMatch[1],
    appVersion: appVerMatch?.[1],
  };
}

function baseUrl(): string {
  const raw = import.meta.env.BASE_URL || '/';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

export async function checkForAppUpdate(): Promise<boolean> {
  if (typeof window === 'undefined' || state.checking || state.updating) {
    return state.updateAvailable;
  }
  emit({ checking: true });
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker
        .getRegistration(baseUrl())
        .catch(() => undefined);
      if (reg) {
        await reg.update().catch(() => undefined);
        if (reg.waiting) {
          emit({ updateAvailable: true });
        }
      }
    }

    const res = await fetch(`${baseUrl()}work-offline.js`, { cache: 'no-store' }).catch(
      () => null,
    );
    if (res?.ok) {
      const meta = parseWorkOfflineMeta(await res.text());
      if (meta) {
        if (bootBuildHash === null) {
          bootBuildHash = meta.version;
          if (meta.appVersion && meta.appVersion !== APP_VERSION) {
            emit({ updateAvailable: true, remoteVersion: meta.appVersion });
          }
        } else if (
          meta.version !== bootBuildHash ||
          (meta.appVersion && meta.appVersion !== APP_VERSION)
        ) {
          emit({
            updateAvailable: true,
            remoteVersion: meta.appVersion ?? state.remoteVersion,
          });
        }
      }
    }
  } finally {
    emit({ checking: false });
  }
  return state.updateAvailable;
}

export interface ApplyAppUpdateOptions {
  editor?: EditorController;
  reload?: () => void;
}

/**
 * Сохраняет текущую открытую карту в IndexedDB (не затрагивая пользовательские данные и настройки),
 * сбрасывает устаревший Service Worker и CacheStorage (`mindmapix-pwa-*`) и перезагружает приложение из сети.
 */
export async function applyAppUpdate(options?: ApplyAppUpdateOptions): Promise<void> {
  if (state.updating) return;
  emit({ updating: true });

  try {
    const editor = options?.editor;
    if (editor) {
      if (
        (editor.store.state.editingNodeId || editor.store.state.editingRelId) &&
        typeof document !== 'undefined' &&
        document.activeElement instanceof HTMLElement
      ) {
        document.activeElement.blur();
      }
      editor.commitActiveEditing();
      await mapRepository.saveMap(editor.store.state.doc).catch(() => undefined);
      editor.setSaveStatus('saved');
    }

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
      await Promise.allSettled(regs.map((r) => r.unregister()));
    }

    if (typeof window !== 'undefined' && 'caches' in window) {
      const keys = await window.caches.keys().catch(() => []);
      await Promise.allSettled(
        keys
          .filter((k) => k.startsWith('mindmapix-pwa-'))
          .map((k) => window.caches.delete(k)),
      );
    }

    if (typeof window !== 'undefined') {
      const cleanPath = `${window.location.pathname}${window.location.search}`;
      await fetch(cleanPath, { cache: 'reload' }).catch(() => undefined);
      const reload = options?.reload ?? (() => window.location.reload());
      reload();
    }
  } catch {
    emit({ updating: false });
  }
}

export function initAppUpdateMonitor(): void {
  if (
    monitorInstalled ||
    !import.meta.env.PROD ||
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !(
      window.location.protocol === 'https:' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1'
    )
  ) {
    return;
  }
  monitorInstalled = true;

  const watchRegistration = (reg: ServiceWorkerRegistration) => {
    if (reg.waiting && navigator.serviceWorker.controller) {
      emit({ updateAvailable: true });
    }
    reg.addEventListener('updatefound', () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          emit({ updateAvailable: true });
        }
      });
    });
  };

  window.addEventListener('load', () => {
    const scope = baseUrl();
    void navigator.serviceWorker
      .register(`${scope}sw.js`, { scope, updateViaCache: 'none' })
      .then((reg) => {
        watchRegistration(reg);
        return checkForAppUpdate();
      })
      .catch(() => {
        // Service Worker недоступен в текущей среде (например, self-signed HTTPS)
      });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const now = Date.now();
    if (now - lastVisibilityCheckAt < 60_000) return;
    lastVisibilityCheckAt = now;
    void checkForAppUpdate();
  });
}

export function resetAppUpdateStateForTests(): void {
  state = { ...INITIAL_STATE };
  bootBuildHash = null;
  lastVisibilityCheckAt = 0;
  for (const fn of listeners) fn();
}
