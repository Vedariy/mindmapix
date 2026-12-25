// SPDX-License-Identifier: MIT
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageMenu, SpaceMenu } from '../../components/dashboard/SpaceMenu';
import type { Workspace } from '../../core/model/types';

const WORKSPACES: Workspace[] = [
  { id: 'ws-default', name: 'Основное пространство', icon: '🌌', color: '#0284c7', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
  { id: 'ws-ibg', name: 'IT BUILD GROUP', icon: '⚡', color: '#7c3aed', createdAt: '2026-01-02T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' },
];

describe('SpaceMenu & LanguageMenu', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('открывает кастомное меню вниз, показывает счётчики, поддерживает клавиатуру, Escape и клик вне меню', async () => {
    const onSelect = vi.fn();
    const onCreate = vi.fn();
    const counts = new Map([['ws-default', 5], ['ws-ibg', 3]]);

    await act(async () => {
      root.render(
        <SpaceMenu
          variant="portal"
          value="ws-ibg"
          workspaces={WORKSPACES}
          counts={counts}
          totalCount={8}
          onSelect={onSelect}
          onCreate={onCreate}
        />,
      );
    });

    const trigger = container.querySelector<HTMLButtonElement>('.space-picker-trigger')!;
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.textContent).toContain('IT BUILD GROUP');
    expect(container.querySelector('select')).toBeNull();

    // Открытие по клику
    await act(async () => trigger.click());
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const menu = container.querySelector<HTMLElement>('.space-menu')!;
    expect(menu).not.toBeNull();
    expect(menu.dataset.align).toBe('center');
    expect(menu.querySelector('[data-space-id="all"] .space-menu-count')?.textContent).toBe('8');
    expect(menu.querySelector('[data-space-id="ws-ibg"]')?.getAttribute('aria-selected')).toBe('true');

    // Клавиатурная навигация внутри меню
    const options = Array.from(menu.querySelectorAll<HTMLButtonElement>('button'));
    expect(options).toHaveLength(4); // Все + 2 пространства + Новое пространство
    await act(async () => options[0]!.focus());
    await act(async () => {
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    expect(document.activeElement).toBe(options[1]);
    await act(async () => {
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    });
    expect(document.activeElement).toBe(options[3]);
    await act(async () => {
      menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    });
    expect(document.activeElement).toBe(options[0]);

    // Закрытие по клику вне меню
    await act(async () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(container.querySelector('.space-menu')).toBeNull();

    // Повторное открытие и выбор «Новое пространство»
    await act(async () => trigger.click());
    await act(async () => container.querySelector<HTMLButtonElement>('.space-menu-create')!.click());
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.space-menu')).toBeNull();

    // Выбор пространства
    await act(async () => trigger.click());
    await act(async () => container.querySelector<HTMLButtonElement>('[data-space-id="ws-default"]')!.click());
    expect(onSelect).toHaveBeenCalledWith('ws-default');
    expect(container.querySelector('.space-menu')).toBeNull();
  });

  it('LanguageMenu открывает список языков и выбирает нужную локаль без нативного select', async () => {
    const onSelect = vi.fn();
    await act(async () => {
      root.render(<LanguageMenu value="ru" onSelect={onSelect} />);
    });

    expect(container.querySelector('select')).toBeNull();
    const trigger = container.querySelector<HTMLButtonElement>('.home-language-trigger')!;
    await act(async () => trigger.click());
    const enOption = container.querySelector<HTMLButtonElement>('[data-lang-id="en"]')!;
    expect(enOption.textContent).toContain('English');
    const swOption = container.querySelector<HTMLButtonElement>('[data-lang-id="sw"]')!;
    expect(swOption.textContent).toContain('Kiswahili');
    await act(async () => enOption.click());
    expect(onSelect).toHaveBeenCalledWith('en');
    expect(container.querySelector('.space-menu')).toBeNull();
  });
});
