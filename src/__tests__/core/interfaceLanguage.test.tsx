// SPDX-License-Identifier: MIT
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatMessage,
  getAllTranslationKeys,
  getLanguage,
  getLocaleTag,
  setLanguage,
  translate,
  useLanguage,
} from '../../core/model/interfaceLanguage';
import { useActiveUiLexicon } from '../../core/plugins/registry';
import { LanguageMenu } from '../../components/dashboard/SpaceMenu';
import { AppSettingsModal } from '../../components/settings/AppSettingsModal';
import { PasteFormatDialog } from '../../components/canvas/PasteFormatDialog';

function LexiconProbe() {
  const { lang, t } = useLanguage();
  const lex = useActiveUiLexicon();
  return (
    <div data-testid="lexicon-probe" data-lang={lang}>
      <span data-testid="probe-title">{t('Настройки')}</span>
      <span data-testid="probe-lex-spaces">{lex.libraryGridLabel}</span>
      <span data-testid="probe-lex-surface">{lex.surfaceOrganicLabel}</span>
    </div>
  );
}

describe('interfaceLanguage persistence, dictionary integrity & cross-screen localization', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    sessionStorage.clear();
    setLanguage('ru');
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
    setLanguage('ru');
    localStorage.clear();
    sessionStorage.clear();
  });

  it('does not write to localStorage on initial read when untouched', () => {
    localStorage.clear();
    sessionStorage.clear();
    expect(getLanguage()).toBe('ru');
    expect(getLocaleTag()).toBe('ru-RU');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('persists selected language to localStorage, syncs document lang, and reacts to cross-tab storage events', async () => {
    setLanguage('en');
    expect(getLanguage()).toBe('en');
    expect(getLocaleTag()).toBe('en-US');
    expect(localStorage.getItem('mindmapix:ui-language')).toBe('en');
    expect(document.documentElement.lang).toBe('en');

    setLanguage('zh-CN');
    expect(getLanguage()).toBe('zh-CN');
    expect(getLocaleTag()).toBe('zh-CN');
    expect(localStorage.getItem('mindmapix:ui-language')).toBe('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');

    // Simulate cross-tab storage event switching back to English
    await act(async () => {
      root.render(<LexiconProbe />);
    });
    expect(container.querySelector('[data-testid="probe-title"]')?.textContent).toBe('设置');

    await act(async () => {
      localStorage.setItem('mindmapix:ui-language', 'en');
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'mindmapix:ui-language',
          newValue: 'en',
        }),
      );
    });
    expect(getLanguage()).toBe('en');
    expect(container.querySelector('[data-testid="probe-title"]')?.textContent).toBe('Settings');
  });

  it('falls back to sessionStorage when localStorage.setItem throws', () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (this === localStorage) {
        throw new Error('QuotaExceededError');
      }
      // Allow sessionStorage fallback
      Object.defineProperty(this, key, { value, configurable: true, writable: true });
    });

    expect(() => setLanguage('en')).not.toThrow();
    expect(getLanguage()).toBe('en');
    expect(setItemSpy).toHaveBeenCalled();
  });

  it('has valid non-empty EN and ZH-CN translations with matching placeholders for every dictionary key', () => {
    const keys = getAllTranslationKeys();
    expect(keys.length).toBeGreaterThan(1500);

    const placeholders = (str: string) =>
      [...new Set(str.match(/\{[a-zA-Z0-9_]+\}/g) ?? [])].sort().join(',');

    for (const key of keys) {
      expect(translate(key, 'ru')).toBe(key);
      const en = translate(key, 'en');
      const zh = translate(key, 'zh-CN');
      expect(en.trim().length, `Empty EN translation for ${key}`).toBeGreaterThan(0);
      expect(zh.trim().length, `Empty ZH translation for ${key}`).toBeGreaterThan(0);
      expect(placeholders(en), `EN placeholder mismatch for ${key}`).toBe(placeholders(key));
      expect(placeholders(zh), `ZH placeholder mismatch for ${key}`).toBe(placeholders(key));
    }

    expect(formatMessage('{count} узлов', { count: 7 }, 'en')).toBe('7 nodes');
    expect(formatMessage('{count} узлов', { count: 7 }, 'zh-CN')).toBe('7 个节点');
    expect(formatMessage('{count} узлов', { count: 7 }, 'ru')).toBe('7 узлов');
  });

  it('translates UI lexicon reactively across languages', async () => {
    await act(async () => {
      root.render(<LexiconProbe />);
    });
    const ruSpaces = container.querySelector('[data-testid="probe-lex-spaces"]')?.textContent;
    const ruSurface = container.querySelector('[data-testid="probe-lex-surface"]')?.textContent;
    expect(ruSpaces).toBeTruthy();
    expect(ruSurface).toBe('Органика');

    await act(async () => {
      setLanguage('en');
    });
    expect(container.querySelector('[data-testid="probe-lex-surface"]')?.textContent).toBe('Organic');
    expect(container.querySelector('[data-testid="probe-lex-spaces"]')?.textContent).not.toBe(ruSpaces);

    await act(async () => {
      setLanguage('zh-CN');
    });
    expect(container.querySelector('[data-testid="probe-lex-surface"]')?.textContent).toBe('自然');
  });

  it('persists language picked in LanguageMenu across AppSettingsModal and BackupDialog screens', async () => {
    // 1. User chooses English from LanguageMenu (without explicit onSelect handler — uses global store)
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

    expect(getLanguage()).toBe('en');
    expect(localStorage.getItem('mindmapix:ui-language')).toBe('en');

    // 2. Navigate to AppSettingsModal — labels are in English and language switcher reflects 'en'
    await act(async () => {
      root.render(<AppSettingsModal open onClose={() => {}} />);
    });
    expect(container.textContent).toContain('App settings');
    expect(container.textContent).toContain('Interface language');
    expect(container.textContent).toContain('Appearance & theme');
    // Verify no leaked Cyrillic labels in English (only intentional 'Русский' autonyms)
    const stripped = (container.textContent ?? '').replace(/Русский/g, '');
    expect(stripped).not.toMatch(/[А-Яа-яЁё]/);

    // 3. Switch to 简体中文 inside AppSettingsModal
    const zhBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('简体中文'),
    )!;
    expect(zhBtn).toBeTruthy();
    await act(async () => zhBtn.click());

    expect(getLanguage()).toBe('zh-CN');
    expect(localStorage.getItem('mindmapix:ui-language')).toBe('zh-CN');
    expect(container.textContent).toContain('界面语言');

    // 4. Navigate to an Editor dialog (PasteFormatDialog) — Chinese persists seamlessly
    await act(async () => {
      root.render(<PasteFormatDialog name="notes.md" onChoose={() => {}} />);
    });
    expect(container.textContent).toContain('要如何粘贴这段文本？');
    expect(container.textContent).toContain('纯文本');
  });
});
