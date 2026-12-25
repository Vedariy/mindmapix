// SPDX-License-Identifier: MIT
import { useSyncExternalStore } from 'react';
import type { LocaleDictionary, TranslationPair } from './locales/types';

export type { LocaleDictionary, TranslationPair };

export type TextDirection = 'ltr' | 'rtl';

export interface LocaleMeta {
  readonly code: Language;
  readonly label: string;
  readonly nativeName: string;
  readonly badge: string;
  readonly localeTag: string;
  readonly dir: TextDirection;
}

export const LOCALE_META = {
  ru: {
    code: 'ru',
    label: '🇷🇺 Русский',
    nativeName: 'Русский',
    badge: '🇷🇺',
    localeTag: 'ru-RU',
    dir: 'ltr',
  },
  en: {
    code: 'en',
    label: '🇬🇧 English',
    nativeName: 'English',
    badge: '🇬🇧',
    localeTag: 'en-US',
    dir: 'ltr',
  },
  'zh-CN': {
    code: 'zh-CN',
    label: '🇨🇳 简体中文',
    nativeName: '简体中文',
    badge: '🇨🇳',
    localeTag: 'zh-CN',
    dir: 'ltr',
  },
  sw: {
    code: 'sw',
    label: '🌍 Kiswahili',
    nativeName: 'Kiswahili',
    badge: '🌍',
    localeTag: 'sw-KE',
    dir: 'ltr',
  },
} as const;

export type Language = keyof typeof LOCALE_META;
export type TargetLanguage = Exclude<Language, 'ru'>;

export const SUPPORTED_LANGUAGES = Object.keys(LOCALE_META) as readonly Language[];

export const languages: Readonly<Record<Language, string>> = {
  ru: LOCALE_META.ru.label,
  en: LOCALE_META.en.label,
  'zh-CN': LOCALE_META['zh-CN'].label,
  sw: LOCALE_META.sw.label,
};

const STORAGE_KEY = 'mindmapix:ui-language';

const valid = (value: string | null | undefined): value is Language =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(LOCALE_META, value);

type LocaleModuleLoader = () => Promise<{ default: LocaleDictionary }>;

/**
 * Per-locale dynamic chunk loaders.
 * Each non-default language is split into its own Vite chunk so adding new
 * languages never bloats the main application bundle.
 */
const localeLoaders: Record<TargetLanguage, LocaleModuleLoader> = {
  en: () => import('./locales/en'),
  'zh-CN': () => import('./locales/zh-CN'),
  sw: () => import('./locales/sw'),
};

const loadedCatalogs: Partial<Record<TargetLanguage, LocaleDictionary>> = {};
const pluginOverrides: Partial<Record<TargetLanguage, LocaleDictionary>> = {};
const pendingLoads: Partial<Record<TargetLanguage, Promise<void>>> = {};

let catalogVersion = 0;

function readStoredLanguage(): Language {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (valid(value)) return value;
  } catch {
    /* localStorage unavailable */
  }
  try {
    const fallback = sessionStorage.getItem(STORAGE_KEY);
    if (valid(fallback)) return fallback;
  } catch {
    /* sessionStorage unavailable */
  }
  return 'ru';
}

let language: Language = readStoredLanguage();

function applyDocumentLanguage(next: Language): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next;
    document.documentElement.dir = LOCALE_META[next].dir;
  }
}

applyDocumentLanguage(language);

const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function getStoreSnapshot(): string {
  return `${language}:${catalogVersion}`;
}

export function isLanguageLoaded(lang: Language = language): boolean {
  if (lang === 'ru') return true;
  return Boolean(loadedCatalogs[lang]);
}

/**
 * Lazily loads a locale dictionary chunk on demand (deduplicated).
 * Safe to call repeatedly or ahead of time (e.g. on menu hover or app boot).
 */
export function loadLanguage(lang: Language): Promise<void> {
  if (lang === 'ru' || loadedCatalogs[lang]) {
    return Promise.resolve();
  }
  const existing = pendingLoads[lang];
  if (existing) return existing;

  const loader = localeLoaders[lang];
  const task = loader()
    .then((mod) => {
      const base = mod.default ?? {};
      const overrides = pluginOverrides[lang];
      loadedCatalogs[lang] = overrides ? { ...base, ...overrides } : { ...base };
      catalogVersion += 1;
      notify();
    })
    .catch((err) => {
      console.error(`[i18n] Failed to load locale "${lang}":`, err);
    })
    .finally(() => {
      delete pendingLoads[lang];
    });

  pendingLoads[lang] = task;
  return task;
}

export function ensureInitialLanguageLoaded(): Promise<void> {
  return loadLanguage(language);
}

export async function loadAllLanguages(): Promise<void> {
  await Promise.all(
    (Object.keys(localeLoaders) as TargetLanguage[]).map((code) => loadLanguage(code)),
  );
}

// Kick off background loading if a non-default language was already persisted.
if (language !== 'ru') {
  void loadLanguage(language);
}

// Keep language synchronized across tabs/windows and after browser back/forward cache restore.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    const next = valid(event.newValue) ? event.newValue : readStoredLanguage();
    if (next !== language) {
      language = next;
      applyDocumentLanguage(next);
      notify();
      if (next !== 'ru') {
        void loadLanguage(next);
      }
    }
  });
}

export function getLanguage(): Language {
  return language;
}

export function getLocaleMeta(lang: Language = language): LocaleMeta {
  return LOCALE_META[lang];
}

export function getLocaleTag(lang: Language = language): string {
  return LOCALE_META[lang].localeTag;
}

export function getLanguageDir(lang: Language = language): TextDirection {
  return LOCALE_META[lang].dir;
}

export function setLanguage(value: string): Promise<void> {
  if (!valid(value)) return Promise.resolve();
  language = value;
  applyDocumentLanguage(value);
  let persistedToLocal = false;
  try {
    localStorage.setItem(STORAGE_KEY, value);
    persistedToLocal = true;
  } catch {
    /* fallback below */
  }
  if (!persistedToLocal) {
    try {
      sessionStorage.setItem(STORAGE_KEY, value);
    } catch {
      /* session memory only */
    }
  }
  notify();
  return loadLanguage(value);
}

/**
 * Register additional translations for a specific target locale (e.g. from plugins).
 * Overrides survive lazy chunk loading regardless of registration order.
 */
export function registerLocaleMessages(
  lang: TargetLanguage,
  bundle: LocaleDictionary,
): void {
  pluginOverrides[lang] = { ...(pluginOverrides[lang] ?? {}), ...bundle };
  if (loadedCatalogs[lang]) {
    Object.assign(loadedCatalogs[lang]!, bundle);
    catalogVersion += 1;
    notify();
  }
}

/**
 * Legacy helper for registering EN + ZH-CN pairs together.
 */
export function registerTranslations(bundle: Record<string, TranslationPair>): void {
  const enPatch: LocaleDictionary = {};
  const zhPatch: LocaleDictionary = {};
  for (const [key, pair] of Object.entries(bundle)) {
    enPatch[key] = pair[0];
    zhPatch[key] = pair[1];
  }
  registerLocaleMessages('en', enPatch);
  registerLocaleMessages('zh-CN', zhPatch);
}

export function getAllTranslationKeys(lang: TargetLanguage = 'en'): string[] {
  const dict = loadedCatalogs[lang];
  return dict ? Object.keys(dict) : [];
}

export function hasTranslation(label: string, lang: TargetLanguage = 'en'): boolean {
  const dict = loadedCatalogs[lang];
  return dict ? Object.prototype.hasOwnProperty.call(dict, label) : false;
}

export function translate(label: string, lang: Language = language): string {
  if (lang === 'ru') return label;
  const catalog = loadedCatalogs[lang];
  if (catalog) {
    return catalog[label] ?? label;
  }
  const override = pluginOverrides[lang];
  if (override && Object.prototype.hasOwnProperty.call(override, label)) {
    return override[label]!;
  }
  // Trigger background load so React subscribers re-render once ready.
  void loadLanguage(lang);
  return label;
}

export function formatMessage(
  label: string,
  params: Record<string, string | number>,
  lang: Language = language,
): string {
  return translate(label, lang).replace(/\{(\w+)\}/g, (_, k: string) =>
    Object.prototype.hasOwnProperty.call(params, k) ? String(params[k]) : `{${k}}`,
  );
}

export function useLanguage() {
  useSyncExternalStore(subscribe, getStoreSnapshot, getStoreSnapshot);
  const lang = language;
  const dir = getLanguageDir(lang);
  const ready = isLanguageLoaded(lang);
  const version = catalogVersion;
  const t = (label: string) => translate(label, lang);
  const format = (label: string, params: Record<string, string | number>) =>
    formatMessage(label, params, lang);
  const locale = getLocaleTag(lang);
  return { lang, dir, ready, version, t, format, locale };
}
