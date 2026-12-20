// SPDX-License-Identifier: MIT
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useEntryStudy } from '../../components/dashboard/EntryStudy';

import { drawVariant, useEntryVariant } from '../../components/dashboard/entryVariant';

function Study({ enabled }: { enabled: boolean }) {
  const study = useEntryStudy(enabled);
  return <>{study.panel}<button id="action" onClick={() => study.record('seed')} /></>;
}

it('скрывает исследование и останавливает запись вне режима автора, сохраняя историю', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const key = 'mindmapix:entry-study:1';
  const el = document.createElement('div');
  const root = createRoot(el);
  const render = (enabled: boolean) => act(() => root.render(<Study enabled={enabled} />));
  const record = () => act(() => el.querySelector<HTMLButtonElement>('#action')!.click());
  try {
    await render(true);
    expect(el.querySelector('button[aria-label="Исследование входа"]')).not.toBeNull();
    await record();
    expect(localStorage.getItem(key)).toBeNull();
    el.querySelector('dialog')!.close = vi.fn();
    await act(() => el.querySelector<HTMLButtonElement>('.entry-study > button:last-child')!.click());
    const saved = localStorage.getItem(key);
    expect(saved).not.toBeNull();
    await render(false);
    expect(el.querySelector('.entry-study')).toBeNull();
    await record();
    expect(localStorage.getItem(key)).toBe(saved);
    await render(true);
    await record();
    expect(JSON.parse(localStorage.getItem(key)!)[0].path).toBe('seed');
  } finally {
    await act(() => root.unmount());
    localStorage.removeItem(key);
    vi.unstubAllGlobals();
  }
});


it('делит диапазон поровну, сохраняет выбор и изолирует предпросмотр', async () => {
  expect([0, .33, 1/3, .66, 2/3, .99].map(drawVariant)).toEqual(['A','A','B','B','C','C']);
  const key = 'mindmapix:entry-variant:1';
  const el = document.createElement('div');
  const root = createRoot(el);
  const original = location.href;
  function Screen() {
    const entry = useEntryVariant(true);
    return <span>{entry.variant}{entry.preview && '*'}</span>;
  }
  try {
    localStorage.removeItem(key);
    await act(() => root.render(<Screen />));
    const value = localStorage.getItem(key);
    expect(['A','B','C']).toContain(value);
    for (const variant of ['A','B','C','invalid']) {
      history.replaceState(null, '', '?entry=' + variant);
      await act(() => root.render(<Screen key={variant} />));
      expect(el.textContent).toBe(variant === 'invalid' ? value : variant + '*');
      expect(localStorage.getItem(key)).toBe(value);
    }
  } finally {
    await act(() => root.unmount());
    history.replaceState(null, '', original);
    localStorage.removeItem(key);
  }
});
