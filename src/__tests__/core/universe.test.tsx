// SPDX-License-Identifier: MIT
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { MapSummary } from '../../core/model/types';
import { Universe } from '../../components/dashboard/Universe';
import {
  edgesFor,
  nearestSpot,
  readLayout,
  reconcileLayout,
  returning,
  layoutKey,
  returnKey,
} from '../../components/dashboard/universeModel';

const maps: MapSummary[] = Array.from({ length: 8 }, (_, i) => ({
  id: String(i),
  title: 'Карта ' + i,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-02',
  nodeCount: 1,
  rootCount: 1,
}));
const empty = { places: {}, links: [] };
it('keeps positions through reordering, additions and removal', () => {
  const first = reconcileLayout(empty, maps);
  expect(first.places['6'].sector).toBe(1);
  const next = reconcileLayout({ ...first, links: [['1', '0']] }, maps.slice(1).reverse());
  expect(next.places['7']).toEqual(first.places['7']);
  expect(next.links).toEqual([]);
  expect(reconcileLayout(next, maps)).toEqual(first);
});
it('uses provenance once and never invents links from proximity', () => {
  const scoped = [
    { ...maps[0], sproutedMapIds: ['2', '4'] },
    { ...maps[1], parentMapId: '0' },
    { ...maps[2], rootSourceMapIds: ['0'] },
    maps[3],
  ];
  expect(edgesFor(scoped, { places: {}, links: [['2', '0']] })).toEqual([
    { a: '0', b: '2', kind: 'Горизонт' },
    { a: '0', b: '1', kind: 'Подкарта' },
  ]);
});
it('links across sectors, follows a link, unlinks and remembers the open star', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div');
  const root = createRoot(el);
  const open = vi.fn();
  const click = async (selector: string) =>
    act(() => el.querySelector<HTMLButtonElement>(selector)!.click());
  try {
    await act(() =>
      root.render(
        <Universe
          maps={maps}
          all={maps}
          expanded
          open={open}
          remove={vi.fn()}
          home={vi.fn()}
          expand={vi.fn()}
          library={vi.fn()}
          create={vi.fn()}
        />,
      ),
    );
    await click('[data-map-star="0"]');
    await click('.uni-buttons button:nth-child(2)');
    await click('[aria-label="Следующая область"]');
    await click('[data-map-star="7"]');
    expect(readLayout().links).toEqual([['0', '7']]);
    await click('.uni-related button');
    await click('.uni-related button[aria-label]');
    expect(readLayout().links).toEqual([]);
    await click('.uni-primary');
    expect(open).toHaveBeenCalledWith('7');
    expect(returning()).toEqual({ id: '7', expanded: true });
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
    localStorage.removeItem(layoutKey);
    sessionStorage.removeItem(returnKey);
  }
});

it('accepts the free space between upper stars even with seven maps and avoids a direct collision', () => {
  const places = reconcileLayout(empty, maps.slice(0, 6)).places;
  places['6'] = { x: 50, y: 50, sector: 0 };
  const box = { width: 1400, height: 680 };
  const click = { x: 53, y: 19, sector: 0 };
  const placed = nearestSpot(places, click, box)!;
  expect(placed.x).toBeCloseTo(click.x);
  expect(placed.y).toBeCloseTo(click.y);
  expect(placed.sector).toBe(click.sector);
  const near = nearestSpot(places, places['6'], box)!;
  expect(Math.hypot((near.x - 50) * 14, (near.y - 50) * 6.8)).toBeGreaterThanOrEqual(62);
});

it('moves stars with their links, cancels a drag, and requires confirmation before deletion', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div');
  const root = createRoot(el);
  const remove = vi.fn().mockResolvedValue('0');
  const open = vi.fn();
  const click = async (selector: string) =>
    act(() => el.querySelector<HTMLButtonElement>(selector)!.click());
  const scoped = [{ ...maps[0], sproutedMapIds: ['1'] }, maps[1]];
  try {
    await act(() =>
      root.render(
        <Universe
          maps={scoped}
          all={scoped}
          expanded
          open={open}
          home={vi.fn()}
          expand={vi.fn()}
          library={vi.fn()}
          create={vi.fn()}
          remove={remove}
        />,
      ),
    );
    const field = el.querySelector<HTMLElement>('.uni-field')!;
    field.getBoundingClientRect = () => ({ width: 1000, height: 500, left: 0, top: 0 }) as DOMRect;
    const star = el.querySelector<HTMLElement>('[data-map-star="0"]')!;
    star.setPointerCapture = vi.fn();
    const pointer = async (type: string, x: number) =>
      act(() => {
        const event = new MouseEvent(type, { clientX: x, clientY: 125, bubbles: true });
        Object.assign(event, { pointerId: 1, isPrimary: true });
        star.dispatchEvent(event);
      });
    const line = () => el.querySelector('.uni-edges path')!.getAttribute('d');
    const before = line();
    await pointer('pointerdown', 330);
    await pointer('pointermove', 550);
    expect(line()).not.toBe(before);
    await pointer('pointercancel', 550);
    expect(line()).toBe(before);
    await pointer('pointerdown', 330);
    await pointer('pointermove', 550);
    await pointer('pointerup', 550);
    expect(readLayout().places['0'].x).toBe(55);
    expect(open).not.toHaveBeenCalled();
    await click('[aria-label="Удалить карту"]');
    await click('.uni-delete button');
    expect(remove).not.toHaveBeenCalled();
    await click('[aria-label="Удалить карту"]');
    await click('.uni-delete .uni-danger');
    expect(remove).toHaveBeenCalledExactlyOnceWith('0');
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
    localStorage.removeItem(layoutKey);
  }
});

it('previews backed-up maps across sectors without losing the original position', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div');
  const root = createRoot(el);
  const lastSector = {current:0};
  const render = async (backupFocus?: string, backupIds?: Set<string>) => {
    await act(async () => root.render(
      <Universe maps={maps} all={maps} expanded lastSector={lastSector}
        create={vi.fn()} library={vi.fn()} home={vi.fn()} open={vi.fn()} remove={vi.fn()} expand={vi.fn()}
        backupIds={backupIds} backupFocus={backupFocus} />
    ));
  };
  try {
    await render(undefined,new Set(['6']));
    expect(el.querySelector('[data-map-star="6"]')?.getAttribute('data-in-backup')).toBe('true');
    expect(el.querySelector('[data-map-star="7"]')?.getAttribute('data-in-backup')).toBe('false');
    await render('7',new Set(['0','7']));
    expect(el.querySelector('[data-backup-focus="true"]')?.getAttribute('data-map-star')).toBe('7');
    await render();
    expect(lastSector.current).toBe(0);
    expect(el.querySelector('[data-map-star="0"]')).not.toBeNull();
  } finally {
    await act(async()=>root.unmount());
    vi.unstubAllGlobals();
    localStorage.removeItem(layoutKey);
  }
});
