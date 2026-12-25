// SPDX-License-Identifier: MIT
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LOCALE_META,
  SUPPORTED_LANGUAGES,
  formatMessage,
  getAllTranslationKeys,
  getLanguage,
  getLanguageDir,
  getLocaleTag,
  isLanguageLoaded,
  loadAllLanguages,
  loadLanguage,
  registerLocaleMessages,
  setLanguage,
  translate,
  useLanguage,
} from '../../core/model/interfaceLanguage';
import { useActiveUiLexicon } from '../../core/plugins/registry';
import { LanguageMenu } from '../../components/dashboard/SpaceMenu';
import { AppSettingsModal } from '../../components/settings/AppSettingsModal';
import { PasteFormatDialog } from '../../components/canvas/PasteFormatDialog';

function LexiconProbe() {
  const { lang, dir, t } = useLanguage();
  const lex = useActiveUiLexicon();
  return (
    <div data-testid="lexicon-probe" data-lang={lang} data-dir={dir}>
      <span data-testid="probe-title">{t('Настройки')}</span>
      <span data-testid="probe-lex-spaces">{lex.libraryGridLabel}</span>
      <span data-testid="probe-lex-surface">{lex.surfaceOrganicLabel}</span>
    </div>
  );
}

describe('interfaceLanguage per-locale architecture, persistence, and Kiswahili support', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    sessionStorage.clear();
    await setLanguage('ru');
    localStorage.clear();
    sessionStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    await setLanguage('ru');
    localStorage.clear();
    sessionStorage.clear();
  });

  it('does not write to localStorage on initial read when untouched', () => {
    localStorage.clear();
    sessionStorage.clear();
    expect(getLanguage()).toBe('ru');
    expect(getLocaleTag()).toBe('ru-RU');
    expect(getLanguageDir()).toBe('ltr');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('persists selected languages (en, zh-CN, sw), syncs document lang/dir, and reacts to cross-tab storage events', async () => {
    await setLanguage('en');
    expect(getLanguage()).toBe('en');
    expect(getLocaleTag()).toBe('en-US');
    expect(isLanguageLoaded('en')).toBe(true);
    expect(localStorage.getItem('mindmapix:ui-language')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');

    await setLanguage('sw');
    expect(getLanguage()).toBe('sw');
    expect(getLocaleTag()).toBe('sw-KE');
    expect(isLanguageLoaded('sw')).toBe(true);
    expect(localStorage.getItem('mindmapix:ui-language')).toBe('sw');
    expect(document.documentElement.lang).toBe('sw');
    expect(document.documentElement.dir).toBe('ltr');

    await setLanguage('zh-CN');
    expect(getLanguage()).toBe('zh-CN');
    expect(getLocaleTag()).toBe('zh-CN');
    expect(localStorage.getItem('mindmapix:ui-language')).toBe('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');

    // Simulate cross-tab storage event switching to Swahili
    await act(async () => {
      root.render(<LexiconProbe />);
    });
    expect(container.querySelector('[data-testid="probe-title"]')?.textContent).toBe('设置');

    await act(async () => {
      localStorage.setItem('mindmapix:ui-language', 'sw');
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'mindmapix:ui-language',
          newValue: 'sw',
        }),
      );
    });
    expect(getLanguage()).toBe('sw');
    expect(container.querySelector('[data-testid="probe-title"]')?.textContent).toBe(
      translate('Настройки', 'sw'),
    );
  });

  it('falls back to sessionStorage when localStorage.setItem throws', async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (this === localStorage) {
        throw new Error('QuotaExceededError');
      }
      Object.defineProperty(this, key, { value, configurable: true, writable: true });
    });

    await expect(setLanguage('sw')).resolves.toBeUndefined();
    expect(getLanguage()).toBe('sw');
    expect(setItemSpy).toHaveBeenCalled();
  });

  it('has complete, non-empty translations with matching placeholders across EN, ZH-CN, and SW for every key', async () => {
    await loadAllLanguages();
    const enKeys = getAllTranslationKeys('en');
    const zhKeys = getAllTranslationKeys('zh-CN');
    const swKeys = getAllTranslationKeys('sw');

    expect(enKeys.length).toBeGreaterThan(2000);
    expect(zhKeys.length).toBe(enKeys.length);
    expect(swKeys.length).toBe(enKeys.length);

    const placeholders = (str: string) =>
      [...new Set(str.match(/\{[a-zA-Z0-9_]+\}/g) ?? [])].sort().join(',');

    for (const key of enKeys) {
      expect(translate(key, 'ru')).toBe(key);
      const en = translate(key, 'en');
      const zh = translate(key, 'zh-CN');
      const sw = translate(key, 'sw');
      expect(en.trim().length, `Empty EN translation for ${key}`).toBeGreaterThan(0);
      expect(zh.trim().length, `Empty ZH translation for ${key}`).toBeGreaterThan(0);
      expect(sw.trim().length, `Empty SW translation for ${key}`).toBeGreaterThan(0);
      expect(placeholders(en), `EN placeholder mismatch for ${key}`).toBe(placeholders(key));
      expect(placeholders(zh), `ZH placeholder mismatch for ${key}`).toBe(placeholders(key));
      expect(placeholders(sw), `SW placeholder mismatch for ${key}`).toBe(placeholders(key));
    }

    expect(formatMessage('{count} узлов', { count: 7 }, 'en')).toBe('7 nodes');
    expect(formatMessage('{count} узлов', { count: 7 }, 'zh-CN')).toBe('7 个节点');
    expect(formatMessage('{count} узлов', { count: 7 }, 'sw')).toContain('7');
    expect(formatMessage('{count} узлов', { count: 7 }, 'ru')).toBe('7 узлов');
  });

  it('supports runtime plugin locale overrides via registerLocaleMessages', async () => {
    registerLocaleMessages('sw', { '__custom_plugin_key__': 'Kipengele Maalum' });
    await loadLanguage('sw');
    expect(translate('__custom_plugin_key__', 'sw')).toBe('Kipengele Maalum');
  });

  it('translates UI lexicon reactively across EN, ZH-CN, and SW', async () => {
    await act(async () => {
      root.render(<LexiconProbe />);
    });
    const ruSpaces = container.querySelector('[data-testid="probe-lex-spaces"]')?.textContent;
    const ruSurface = container.querySelector('[data-testid="probe-lex-surface"]')?.textContent;
    expect(ruSpaces).toBeTruthy();
    expect(ruSurface).toBe('Органика');

    await act(async () => {
      await setLanguage('en');
    });
    expect(container.querySelector('[data-testid="probe-lex-surface"]')?.textContent).toBe('Organic');
    expect(container.querySelector('[data-testid="probe-lex-spaces"]')?.textContent).not.toBe(ruSpaces);

    await act(async () => {
      await setLanguage('zh-CN');
    });
    expect(container.querySelector('[data-testid="probe-lex-surface"]')?.textContent).toBe('自然');

    await act(async () => {
      await setLanguage('sw');
    });
    expect(container.querySelector('[data-testid="probe-lex-surface"]')?.textContent).not.toBe('Органика');
    expect(container.querySelector('[data-testid="probe-lex-spaces"]')?.textContent).not.toBe(ruSpaces);
  });

  it('persists Kiswahili and English picked in LanguageMenu across AppSettingsModal and Editor dialogs without Cyrillic leaks', async () => {
    expect(SUPPORTED_LANGUAGES).toEqual(['ru', 'en', 'zh-CN', 'sw']);
    expect(LOCALE_META.sw.nativeName).toBe('Kiswahili');

    // 1. User chooses English from LanguageMenu
    await act(async () => {
      root.render(<LanguageMenu variant="toolbar" />);
    });
    const trigger = container.querySelector<HTMLButtonElement>('.home-language-trigger')!;
    await act(async () => trigger.click());
    const enBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('.space-menu button')).find(
      (b) => b.textContent?.includes('English'),
    )!;
    expect(enBtn).toBeTruthy();
    await act(async () => enBtn.click());
    await loadLanguage('en');

    expect(getLanguage()).toBe('en');
    expect(localStorage.getItem('mindmapix:ui-language')).toBe('en');

    // 2. Navigate to AppSettingsModal — labels are in English with no leaked Cyrillic
    await act(async () => {
      root.render(<AppSettingsModal open onClose={() => {}} />);
    });
    expect(container.textContent).toContain('App settings');
    expect(container.textContent).toContain('Interface language');
    expect(container.textContent).toContain('Kiswahili');
    const enStripped = (container.textContent ?? '').replace(/Русский/g, '');
    expect(enStripped).not.toMatch(/[А-Яа-яЁё]/);

    // 3. Switch to Kiswahili inside AppSettingsModal
    const swBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.dataset.interfaceLanguage === 'sw',
    )!;
    expect(swBtn).toBeTruthy();
    await act(async () => swBtn.click());
    await loadLanguage('sw');

    expect(getLanguage()).toBe('sw');
    expect(localStorage.getItem('mindmapix:ui-language')).toBe('sw');
    const swStripped = (container.textContent ?? '').replace(/Русский/g, '');
    expect(swStripped).not.toMatch(/[А-Яа-яЁё]/);

    // 4. Navigate to an Editor dialog (PasteFormatDialog) — Kiswahili persists seamlessly
    await act(async () => {
      root.render(<PasteFormatDialog name="notes.md" onChoose={() => {}} />);
    });
    expect(container.textContent).not.toMatch(/[А-Яа-яЁё]/);
    expect(container.textContent).toContain('notes.md');
  });
});
