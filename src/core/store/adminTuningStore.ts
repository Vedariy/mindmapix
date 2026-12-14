// SPDX-License-Identifier: MIT

import { Store, useStore } from '@tanstack/react-store';
import { useEffect } from 'react';
import {
  DEFAULT_NEUTRAL_UI_LEXICON,
  FUNCTIONAL_PRAGMATIC_UI_LEXICON,
  FUNCTIONAL_UI_LEXICON_ID,
  GARDEN_UI_LEXICON_ID,
  NEUTRAL_UI_LEXICON_ID,
  ONTOLOGICAL_GARDEN_UI_LEXICON,
  type UiLexiconDictionary,
  type UiLexiconKey,
} from '../model/uiLexicon';

const ADMIN_STORAGE_KEY = 'mindmapix-admin-tuning-v1';

export type AdminBaseLexiconPreset =
  | 'active-consumer'
  | typeof GARDEN_UI_LEXICON_ID
  | typeof NEUTRAL_UI_LEXICON_ID
  | typeof FUNCTIONAL_UI_LEXICON_ID
  | (string & {});

export interface AdminTuningState {
  /** Активирован ли режим автора / администратора (`Admin`) в этом браузере */
  adminModeEnabled: boolean;
  /** Применять ли сейчас базовый пресет и точечные правки поверх живого интерфейса */
  applyLiveTuning: boolean;
  /** Базовый словарь для предпросмотра и тонкой настройки */
  previewBaseLexiconId: AdminBaseLexiconPreset;
  /** Поштучные правки (fine-tuning overrides) поверх выбранного базового словаря */
  lexiconOverrides: Partial<UiLexiconDictionary>;
  /** Открыто ли окно Лаборатории Admin (не сериализуется в localStorage) */
  workbenchOpen: boolean;
}

const VALID_LEXICON_KEYS = new Set<string>(Object.keys(DEFAULT_NEUTRAL_UI_LEXICON));

export const DEFAULT_ADMIN_TUNING_STATE: AdminTuningState = {
  adminModeEnabled: false,
  applyLiveTuning: true,
  previewBaseLexiconId: 'active-consumer',
  lexiconOverrides: {},
  workbenchOpen: false,
};

function sanitizeOverrides(raw: unknown): Partial<UiLexiconDictionary> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Partial<UiLexiconDictionary> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (VALID_LEXICON_KEYS.has(k) && typeof v === 'string') {
      out[k as UiLexiconKey] = v;
    }
  }
  return out;
}

function loadInitialAdminState(): AdminTuningState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_ADMIN_TUNING_STATE };
  }
  try {
    const raw = window.localStorage.getItem(ADMIN_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<AdminTuningState>) : {};
    const state: AdminTuningState = {
      adminModeEnabled:
        typeof parsed.adminModeEnabled === 'boolean' ? parsed.adminModeEnabled : false,
      applyLiveTuning:
        typeof parsed.applyLiveTuning === 'boolean' ? parsed.applyLiveTuning : true,
      previewBaseLexiconId:
        typeof parsed.previewBaseLexiconId === 'string' && parsed.previewBaseLexiconId.trim()
          ? parsed.previewBaseLexiconId.trim()
          : 'active-consumer',
      lexiconOverrides: sanitizeOverrides(parsed.lexiconOverrides),
      workbenchOpen: false,
    };

    // URL-переключатель `?admin=1` / `?admin=0` для быстрого входа автора
    if (typeof window.location?.search === 'string' && window.location.search.includes('admin=')) {
      const params = new URLSearchParams(window.location.search);
      const adminParam = params.get('admin');
      if (adminParam === '1' || adminParam === 'true') {
        state.adminModeEnabled = true;
      } else if (adminParam === '0' || adminParam === 'false') {
        state.adminModeEnabled = false;
      }
    }
    return state;
  } catch {
    return { ...DEFAULT_ADMIN_TUNING_STATE };
  }
}

function persistAdminState(next: AdminTuningState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const serializable = {
      adminModeEnabled: next.adminModeEnabled,
      applyLiveTuning: next.applyLiveTuning,
      previewBaseLexiconId: next.previewBaseLexiconId,
      lexiconOverrides: next.lexiconOverrides,
    };
    window.localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    // ignore quota / private mode errors
  }
}

export const adminTuningStore = new Store<AdminTuningState>(loadInitialAdminState());

function commitAdminState(updater: (prev: AdminTuningState) => AdminTuningState): void {
  adminTuningStore.setState((prev) => {
    const next = updater(prev);
    persistAdminState(next);
    return next;
  });
}

export function useAdminTuningState(): AdminTuningState {
  return useStore(adminTuningStore, (s) => s);
}

export function setAdminModeEnabled(enabled: boolean, options?: { openWorkbench?: boolean }): void {
  commitAdminState((prev) => ({
    ...prev,
    adminModeEnabled: enabled,
    workbenchOpen: enabled ? (options?.openWorkbench ?? prev.workbenchOpen) : false,
  }));
}

export function openAdminWorkbench(): void {
  commitAdminState((prev) => ({
    ...prev,
    adminModeEnabled: true,
    workbenchOpen: true,
  }));
}

export function closeAdminWorkbench(): void {
  adminTuningStore.setState((prev) => ({
    ...prev,
    workbenchOpen: false,
  }));
}

export function toggleAdminWorkbench(): void {
  const cur = adminTuningStore.state;
  if (cur.workbenchOpen) {
    closeAdminWorkbench();
  } else {
    openAdminWorkbench();
  }
}

export function setAdminApplyLiveTuning(applyLiveTuning: boolean): void {
  commitAdminState((prev) => ({
    ...prev,
    applyLiveTuning,
  }));
}

export function setAdminPreviewBaseLexicon(previewBaseLexiconId: AdminBaseLexiconPreset): void {
  commitAdminState((prev) => ({
    ...prev,
    previewBaseLexiconId,
  }));
}

export function setAdminLexiconOverride(key: UiLexiconKey, value: string): void {
  commitAdminState((prev) => ({
    ...prev,
    lexiconOverrides: {
      ...prev.lexiconOverrides,
      [key]: value,
    },
  }));
}

export function clearAdminLexiconOverride(key: UiLexiconKey): void {
  commitAdminState((prev) => {
    const nextOverrides = { ...prev.lexiconOverrides };
    delete nextOverrides[key];
    return {
      ...prev,
      lexiconOverrides: nextOverrides,
    };
  });
}

export function resetAllAdminLexiconOverrides(): void {
  commitAdminState((prev) => ({
    ...prev,
    lexiconOverrides: {},
  }));
}

export function resetAdminTuningState(): void {
  const clean = { ...DEFAULT_ADMIN_TUNING_STATE, lexiconOverrides: {} };
  persistAdminState(clean);
  adminTuningStore.setState(() => clean);
}

export function resolveReferenceLexiconById(
  presetId: string,
  fallbackConsumerLexicon: UiLexiconDictionary,
): UiLexiconDictionary {
  if (presetId === GARDEN_UI_LEXICON_ID) return ONTOLOGICAL_GARDEN_UI_LEXICON;
  if (presetId === NEUTRAL_UI_LEXICON_ID) return DEFAULT_NEUTRAL_UI_LEXICON;
  if (presetId === FUNCTIONAL_UI_LEXICON_ID) return FUNCTIONAL_PRAGMATIC_UI_LEXICON;
  return fallbackConsumerLexicon;
}

export function exportAdminLexiconDiffJson(): string {
  const cur = adminTuningStore.state;
  return JSON.stringify(
    {
      previewBaseLexiconId: cur.previewBaseLexiconId,
      overrideCount: Object.keys(cur.lexiconOverrides).length,
      lexiconOverrides: cur.lexiconOverrides,
    },
    null,
    2,
  );
}

export function exportAdminTypeScriptSnippet(
  effectiveLexicon: UiLexiconDictionary,
  mode: 'overrides-only' | 'full-dictionary' = 'overrides-only',
): string {
  const cur = adminTuningStore.state;
  const payload =
    mode === 'overrides-only' ? cur.lexiconOverrides : effectiveLexicon;
  const entries = Object.entries(payload)
    .filter(([, v]) => typeof v === 'string')
    .map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`)
    .join('\n');

  if (mode === 'overrides-only') {
    return `// Fine-tuned terminology patch (base: '${cur.previewBaseLexiconId}')\nexport const TUNED_UI_LEXICON_PATCH: Partial<UiLexiconDictionary> = {\n${entries}\n};\n`;
  }
  return `export const TUNED_UI_LEXICON: UiLexiconDictionary = {\n${entries}\n};\n`;
}

export function importAdminTuningJson(rawJson: string): { importedCount: number } {
  const parsed = JSON.parse(rawJson) as Record<string, unknown>;
  const candidateDict =
    parsed && typeof parsed.lexiconOverrides === 'object' && parsed.lexiconOverrides !== null
      ? parsed.lexiconOverrides
      : parsed;
  const cleaned = sanitizeOverrides(candidateDict);
  const nextBase =
    typeof parsed.previewBaseLexiconId === 'string' && parsed.previewBaseLexiconId.trim()
      ? parsed.previewBaseLexiconId.trim()
      : undefined;

  commitAdminState((prev) => ({
    ...prev,
    previewBaseLexiconId: nextBase ?? prev.previewBaseLexiconId,
    lexiconOverrides: {
      ...prev.lexiconOverrides,
      ...cleaned,
    },
  }));

  return { importedCount: Object.keys(cleaned).length };
}

/**
 * Глобальный хоткей автора `⌘⌥⇧A` (`Ctrl/Cmd + Alt + Shift + A`) для вызова Лаборатории Admin с любого экрана.
 */
export function useAdminWorkbenchGlobalShortcut(): void {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('admin') === '1') {
      setAdminModeEnabled(true);
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.altKey && e.shiftKey && e.code === 'KeyA') {
        e.preventDefault();
        e.stopPropagation();
        toggleAdminWorkbench();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
}
