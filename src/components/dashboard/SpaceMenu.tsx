// SPDX-License-Identifier: MIT
import { Check, ChevronDown, Plus, Sparkles } from 'lucide-react';
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  LOCALE_META,
  SUPPORTED_LANGUAGES,
  loadLanguage,
  setLanguage,
  useLanguage,
  type Language,
} from '../../core/model/interfaceLanguage';
import type { Workspace } from '../../core/model/types';
import './spaceMenu.css';

function usePopoverMenu(
  open: boolean,
  setOpen: React.Dispatch<React.SetStateAction<boolean>>,
  rootRef: React.RefObject<HTMLDivElement | null>,
  menuRef: React.RefObject<HTMLDivElement | null>,
  triggerRef: React.RefObject<HTMLButtonElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, setOpen, rootRef, triggerRef]);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu || typeof window === 'undefined') return;
    const clamp = () => {
      menu.style.marginLeft = '';
      const rect = menu.getBoundingClientRect();
      if (rect.width === 0) return;
      const pad = 12;
      if (rect.left < pad) {
        menu.style.marginLeft = `${Math.round(pad - rect.left)}px`;
      } else if (rect.right > window.innerWidth - pad) {
        menu.style.marginLeft = `${Math.round(window.innerWidth - pad - rect.right)}px`;
      }
    };
    clamp();
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, [open, menuRef]);

  const focusItem = useCallback(
    (which: 'selected' | 'first' | 'last') => {
      const menu = menuRef.current;
      if (!menu) return;
      const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
      if (!items.length) return;
      if (which === 'first') items[0]?.focus();
      else if (which === 'last') items[items.length - 1]?.focus();
      else {
        const selected = items.find((item) => item.getAttribute('aria-selected') === 'true');
        (selected ?? items[0])?.focus();
      }
    },
    [menuRef],
  );

  const onTriggerKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const target = event.key === 'ArrowUp' ? 'last' : 'selected';
        setOpen(true);
        requestAnimationFrame(() => focusItem(target));
      }
    },
    [focusItem, setOpen],
  );

  const onMenuKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const menu = menuRef.current;
      if (!menu) return;
      if (event.key === 'Tab') {
        setOpen(false);
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
      if (!items.length) return;
      event.preventDefault();
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === 'Home') items[0]?.focus();
      else if (event.key === 'End') items[items.length - 1]?.focus();
      else if (event.key === 'ArrowDown') items[(index + 1 + items.length) % items.length]?.focus();
      else if (event.key === 'ArrowUp') items[(index - 1 + items.length) % items.length]?.focus();
    },
    [menuRef, setOpen],
  );

  return { onTriggerKeyDown, onMenuKeyDown };
}

export interface SpaceMenuProps {
  value: string;
  workspaces: Workspace[];
  counts?: ReadonlyMap<string, number>;
  totalCount?: number;
  variant?: 'portal' | 'sky';
  onSelect: (workspaceId: string) => void;
  onCreate?: () => void;
}

export function SpaceMenu({
  value,
  workspaces,
  counts,
  totalCount,
  variant = 'portal',
  onSelect,
  onCreate,
}: SpaceMenuProps) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const { onTriggerKeyDown, onMenuKeyDown } = usePopoverMenu(
    open,
    setOpen,
    rootRef,
    menuRef,
    triggerRef,
  );

  const active = value === 'all' ? undefined : workspaces.find((ws) => ws.id === value);
  const activeColor = active?.color || '#9cebdc';
  const activeLabel = active?.name || t('Все пространства');

  const choose = (id: string) => {
    setOpen(false);
    onSelect(id);
  };

  return (
    <div
      ref={rootRef}
      className={variant === 'portal' ? 'thought-workspace space-picker' : 'space-picker is-sky'}
      data-open={open || undefined}
      data-space-value={value}
      style={{ '--space-color': activeColor } as React.CSSProperties}
    >
      <button
        ref={triggerRef}
        type="button"
        className="space-picker-trigger"
        aria-label={`${t('Пространство')}: ${activeLabel}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="space-picker-mark" aria-hidden="true">
          {active ? <i className="space-orb" /> : <Sparkles size={14} />}
        </span>
        <span className="space-picker-label">{activeLabel}</span>
        <ChevronDown className="space-picker-chevron" size={14} aria-hidden="true" />
      </button>

      {open && (
        <div
          ref={menuRef}
          className="space-menu"
          data-align={variant === 'portal' ? 'center' : 'start'}
          onKeyDown={onMenuKeyDown}
        >
          <div id={listId} className="space-menu-list" role="listbox" aria-label={t('Пространство')}>
            <button
              type="button"
              role="option"
              aria-selected={value === 'all'}
              data-space-id="all"
              className={`space-menu-item${value === 'all' ? ' is-selected' : ''}`}
              style={{ '--item-color': '#9cebdc' } as React.CSSProperties}
              onClick={() => choose('all')}
            >
              <span className="space-menu-mark" aria-hidden="true">
                <Sparkles size={14} />
              </span>
              <span className="space-menu-name">{t('Все пространства')}</span>
              {typeof totalCount === 'number' && (
                <span className="space-menu-count">{totalCount}</span>
              )}
              <span className="space-menu-check" aria-hidden="true">
                {value === 'all' && <Check size={14} />}
              </span>
            </button>

            {workspaces.length > 0 && <div className="space-menu-divider" role="separator" />}

            {workspaces.map((ws) => {
              const selected = value === ws.id;
              const count = counts ? (counts.get(ws.id) ?? 0) : undefined;
              return (
                <button
                  key={ws.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-space-id={ws.id}
                  title={ws.name}
                  className={`space-menu-item${selected ? ' is-selected' : ''}`}
                  style={{ '--item-color': ws.color || '#9cebdc' } as React.CSSProperties}
                  onClick={() => choose(ws.id)}
                >
                  <span className="space-menu-mark" aria-hidden="true">
                    <i className="space-orb" />
                  </span>
                  <span className="space-menu-name">{ws.name}</span>
                  {typeof count === 'number' && <span className="space-menu-count">{count}</span>}
                  <span className="space-menu-check" aria-hidden="true">
                    {selected && <Check size={14} />}
                  </span>
                </button>
              );
            })}
          </div>

          {onCreate && (
            <>
              <div className="space-menu-divider" role="separator" />
              <button
                type="button"
                className="space-menu-item space-menu-create"
                onClick={() => {
                  setOpen(false);
                  onCreate();
                }}
              >
                <span className="space-menu-mark" aria-hidden="true">
                  <Plus size={14} />
                </span>
                <span className="space-menu-name">{t('Новое пространство')}</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export interface LanguageMenuProps {
  value?: Language;
  onSelect?: (lang: string) => void;
  variant?: 'portal' | 'toolbar';
}

export function LanguageMenu({ value, onSelect, variant = 'portal' }: LanguageMenuProps) {
  const { lang, t } = useLanguage();
  const activeValue = value ?? lang;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const { onTriggerKeyDown, onMenuKeyDown } = usePopoverMenu(
    open,
    setOpen,
    rootRef,
    menuRef,
    triggerRef,
  );

  const choose = (id: string) => {
    setOpen(false);
    if (onSelect) onSelect(id);
    else setLanguage(id);
  };

  return (
    <div
      ref={rootRef}
      className={variant === 'toolbar' ? 'home-language is-toolbar' : 'home-language'}
      data-open={open || undefined}
      data-language={activeValue}
    >
      <button
        ref={triggerRef}
        type="button"
        className="home-language-trigger"
        title={t('Язык интерфейса')}
        aria-label={t('Язык интерфейса')}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={onTriggerKeyDown}
      >
        <span aria-hidden="true">{LOCALE_META[activeValue].badge}</span>
      </button>

      {open && (
        <div
          ref={menuRef}
          className={`space-menu space-menu-lang${variant === 'toolbar' ? ' is-toolbar' : ''}`}
          data-align="end"
          onKeyDown={onMenuKeyDown}
        >
          <div
            id={listId}
            className="space-menu-list"
            role="listbox"
            aria-label={t('Язык интерфейса')}
          >
            {SUPPORTED_LANGUAGES.map((id) => {
              const meta = LOCALE_META[id];
              const selected = activeValue === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="option"
                  lang={id}
                  aria-selected={selected}
                  data-lang-id={id}
                  className={`space-menu-item${selected ? ' is-selected' : ''}`}
                  style={{ '--item-color': '#9cebdc' } as React.CSSProperties}
                  onMouseEnter={() => void loadLanguage(id)}
                  onFocus={() => void loadLanguage(id)}
                  onClick={() => choose(id)}
                >
                  <span className="space-menu-flag" aria-hidden="true">
                    {meta.badge}
                  </span>
                  <span className="space-menu-name">{meta.nativeName}</span>
                  <span className="space-menu-check" aria-hidden="true">
                    {selected && <Check size={14} />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
