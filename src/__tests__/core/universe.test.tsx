// SPDX-License-Identifier: MIT
import { useStarArchive, starArchiveKey } from '../../components/dashboard/useStarArchive';
import { useNoteTools } from '../../components/dashboard/NoteTools';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { MapSummary } from '../../core/model/types';
import { Universe } from '../../components/dashboard/Universe';
import {
  edgesFor,
  horizonZone,
  nearestSpot,
  starPanelPosition,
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
  expect(first.places['6'].sector).toBe(0);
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
it('shows seven maps from five legacy sectors together and retains links', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div');
  const root = createRoot(el);
  const seven = maps.slice(0, 7);
  const places = Object.fromEntries(seven.map(({id}, i) =>
    [id, { x: i < 5 ? 33 : 76, y: 25, sector: i % 5 }]));
  localStorage.setItem(layoutKey, JSON.stringify({ places, links: [['0','4']] }));
  try {
    await act(() => root.render(<Universe maps={seven} all={seven} expanded
      open={vi.fn()} remove={vi.fn()} home={vi.fn()} library={vi.fn()} create={vi.fn()} />));
    expect(el.querySelectorAll('[data-map-star]')).toHaveLength(7);
    expect(el.querySelector('[aria-label="Следующая область"]')).toBeNull();
    const result = readLayout();
    expect(result.links).toEqual([['0','4']]);
    expect(new Set(Object.values(result.places).map(p => p.x + ',' + p.y)).size).toBe(7);
    expect(reconcileLayout(result, seven)).toEqual(result);
  } finally {
    await act(() => root.unmount());
    localStorage.removeItem(layoutKey);
    vi.unstubAllGlobals();
  }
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
          library={vi.fn()}
          create={vi.fn()}
        />,
      ),
    );
    await click('[data-map-star="0"]');
    expect(el.querySelector('.uni-field .uni-panel')).not.toBeNull();
    await click('.uni-panel strong');
    expect(el.querySelector('.uni-create')).toBeNull();
    expect(el.querySelector('.uni-field .uni-panel')).not.toBeNull();
    const field = el.querySelector<HTMLElement>('.uni-field')!;
    field.getBoundingClientRect = () => ({ width: 1000, height: 500, left: 0, top: 0 }) as DOMRect;
    await act(() => {
      field.dispatchEvent(new MouseEvent('click', { clientX: 120, clientY: 120, bubbles: true }));
    });
    expect(el.querySelector('.uni-field .uni-panel')).toBeNull();
    expect(el.querySelector('.uni-create')).toBeNull();
    await act(() => {
      field.dispatchEvent(new MouseEvent('dblclick', { clientX: 120, clientY: 120, button: 0, bubbles: true }));
    });
    expect(el.querySelector('.uni-create')).not.toBeNull();
    await act(() => {
      field.dispatchEvent(new MouseEvent('click', { clientX: 120, clientY: 120, bubbles: true }));
    });
    expect(el.querySelector('.uni-create')).toBeNull();
    await click('[data-map-star="0"]');
    expect(el.querySelector('.uni-field .uni-panel')).not.toBeNull();
    expect(el.querySelector('.uni-buttons')?.textContent).not.toContain('Выбрать место на поле');
    await click('[aria-label="Ещё"]');
    expect(el.querySelector('.uni-buttons button:nth-child(2)')?.textContent).toContain('Выбрать место на поле');
    await click('.uni-buttons button:nth-child(2)');
    expect(el.querySelector('.uni-action')?.textContent).toContain('Укажите свободное место');
    await click('.uni-action button');
    await click('[aria-label="Связать"]');
    expect(el.querySelectorAll('[data-map-star]')).toHaveLength(8);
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

it.each([
  [1000, 500],
  [3440, 1280],
  [390, 680],
])('keeps the horizon clear for creation and moves at %i × %i', (width, height) => {
  const zone = horizonZone(width, height);
  const click = { x: (zone.x * 100) / width, y: (zone.y * 100) / height, sector: 1 };
  const distance = (p: typeof click) =>
    Math.hypot((p.x * width) / 100 - zone.x, (p.y * height) / 100 - zone.y);
  for (const except of [undefined, 'moving']) {
    const p = nearestSpot({}, click, { width, height }, except)!;
    expect(distance(p)).toBeGreaterThanOrEqual(zone.radius - 0.001);
    expect(distance(p)).toBeLessThanOrEqual(zone.radius + 8.001);
  }
  for (const p of Object.values(reconcileLayout(empty, maps).places)) {
    expect(distance(p)).toBeGreaterThanOrEqual(zone.radius);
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
    expect(el.querySelector('[aria-label="Удалить карту"]')).toBeNull();
    await click('[aria-label="Ещё"]');
    await click('[aria-label="Удалить карту"]');
    await click('.uni-delete button');
    expect(remove).not.toHaveBeenCalled();
    expect(el.querySelector('[aria-label="Удалить карту"]')).toBeNull();
    await click('[aria-label="Ещё"]');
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
  const render = async (backupFocus?: string, backupIds?: Set<string>) => {
    await act(async () =>
      root.render(
        <Universe
          maps={maps}
          all={maps}
          expanded
          create={vi.fn()}
          library={vi.fn()}
          home={vi.fn()}
          open={vi.fn()}
          remove={vi.fn()}
          backupIds={backupIds}
          backupFocus={backupFocus}
        />,
      ),
    );
  };
  try {
    await render(undefined, new Set(['6']));
    expect(el.querySelector('[data-map-star="6"]')?.getAttribute('data-in-backup')).toBe('true');
    expect(el.querySelector('[data-map-star="7"]')?.getAttribute('data-in-backup')).toBe('false');
    await render('7', new Set(['0', '7']));
    expect(el.querySelector('[data-backup-focus="true"]')?.getAttribute('data-map-star')).toBe('7');
    await render();
    expect(el.querySelector('[data-map-star="0"]')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    localStorage.removeItem(layoutKey);
  }
});

it('anchors the title to the new star and ignores clicks inside its form', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div');
  document.body.append(el);
  const root = createRoot(el);
  try {
    await act(() =>
      root.render(
        <Universe
          maps={[]}
          all={[]}
          expanded
          open={vi.fn()}
          remove={vi.fn()}
          home={vi.fn()}
          library={vi.fn()}
          create={vi.fn()}
        />,
      ),
    );
    const field = el.querySelector<HTMLElement>('.uni-field')!;
    field.getBoundingClientRect = () => ({ width: 1000, height: 500, left: 0, top: 0 }) as DOMRect;
    const place = (x: number, y: number) =>
      act(() => {
        field.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0, clientX: x, clientY: y }));
      });
    const dismiss = (x: number, y: number) =>
      act(() => {
        field.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, clientX: x, clientY: y }));
      });
    await dismiss(350, 200);
    expect(field.querySelector('form')).toBeNull();
    await place(350, 200);
    const form = field.querySelector('form')!;
    const input = form.querySelector('input')!;
    expect(document.activeElement).toBe(input);
    expect(form.style.top).toBe('40%');
    expect(form.dataset.above).toBe('false');
    await act(() => input.click());
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Черновик');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(field.querySelector<HTMLElement>('.uni-new')!.style.left).toBe('35%');
    await dismiss(982, 480);
    expect(field.querySelector('form')).toBeNull();
    expect(field.querySelector('.uni-new')).toBeNull();
    await place(982, 480);
    const reopened = field.querySelector('form')!;
    expect(reopened.querySelector('input')!.value).toBe('Черновик');
    expect(reopened.dataset.above).toBe('true');
    expect(reopened.style.top).toBe(field.querySelector<HTMLElement>('.uni-new')!.style.top);
    await act(() => reopened.querySelector<HTMLButtonElement>('[aria-label="Отменить"]')!.click());
    expect(field.querySelector('form')).toBeNull();
  } finally {
    await act(() => root.unmount());
    el.remove();
    vi.unstubAllGlobals();
  }
});

it.each([false, true])(
  'archives only on release and restores the linked star (expanded=%s)',
  async (expanded) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const scoped = maps.slice(0, 2);
    const initial = { ...reconcileLayout(empty, scoped), links: [['0', '1']] };
    localStorage.setItem(layoutKey, JSON.stringify(initial));
    const el = document.createElement('div');
    const root = createRoot(el);
    const remove = vi.fn(),
      open = vi.fn();
    function Sky() {
      const stars = useStarArchive(scoped);
      const tools = useNoteTools(
        {
          stars,
          notes: [],
          workspaceNotes: [],
          putAside: vi.fn(),
          bringNote: vi.fn(),
          updateNote: vi.fn(),
        },
        false,
      );
      return (
        <>
          <Universe
            maps={stars.visible}
            stars={stars}
            all={scoped}
            expanded={expanded}
            open={open}
            home={vi.fn()}
            library={vi.fn()}
            create={vi.fn()}
            remove={remove}
          />
          {tools.horizon}
          {tools.dialog}
        </>
      );
    }
    const find = (s: string) => el.querySelector<HTMLElement>(s)!;
    const selector = '[data-map-star="0"]';
    try {
      await act(() => root.render(<Sky />));
      find('.uni-field').getBoundingClientRect = () => new DOMRect(0, 0, 1000, 500);
      find('.note-horizon i').getBoundingClientRect = () => new DOMRect(772, 97, 56, 56);
      const star = find(selector);
      star.setPointerCapture = vi.fn();
      const pointer = async (type: string, x: number) =>
        act(() => {
          const event = new MouseEvent(type, { clientX: x, clientY: 125, bubbles: true });
          star.dispatchEvent(Object.assign(event, { pointerId: 1, isPrimary: true }));
        });
      for (const [end, x] of [
        ['pointercancel', 800],
        ['pointerup', 1100],
        ['pointerup', 800],
      ] as const) {
        await pointer('pointerdown', 330);
        await pointer('pointermove', 800);
        expect(find(selector)).toBe(star);
        await pointer(end, x);
      }
      expect(find(selector)).toBeNull();
      await act(() => root.render(null));
      await act(() => root.render(<Sky />));
      expect(find(selector)).toBeNull();
      await act(() => find('.note-horizon').click());
      await act(() => find('.note-restore button').click());
      expect(find(selector)).toBeTruthy();
      expect(readLayout()).toEqual(initial);
      expect(remove).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
    } finally {
      await act(() => root.unmount());
      vi.unstubAllGlobals();
      localStorage.removeItem(layoutKey);
      localStorage.removeItem(starArchiveKey);
    }
  },
);

it.each([
  [1366, 768, 1366 * 0.955],
  [2048, 1187, 2048 * 0.91],
  [3440, 1350, 2830],
])('aligns the horizon with the content edge at %i × %i', (w, h, right) => {
  const zone = horizonZone(w, h);
  expect(zone.x + 54).toBeCloseTo(right);
  expect(zone.y + 38 - h).toBe(12);
});

it('keeps the panel inside the sky and off the selected star at the edges', () => {
  for (const width of [340, 1150]) {
    const panel = { width: Math.min(width, 396), height: 180 };
    for (const x of [5, 95]) for (const y of [5, 95]) {
      const { left, top } = starPanelPosition({ width, height: 500 }, panel, { x, y, sector: 0 }, []);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(left + panel.width).toBeLessThanOrEqual(width);
      expect(top + panel.height).toBeLessThanOrEqual(500);
      expect(x*width/100 < left || x*width/100 > left + panel.width ||
        y*5 < top || y*5 > top + panel.height).toBe(true);
    }
  }
});

it('opens a star on double-click without triggering the background create-thought form', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div');
  const root = createRoot(el);
  const open = vi.fn();
  try {
    await act(() =>
      root.render(
        <Universe
          maps={maps.slice(0, 3)}
          all={maps.slice(0, 3)}
          expanded
          open={open}
          remove={vi.fn()}
          home={vi.fn()}
          library={vi.fn()}
          create={vi.fn()}
        />,
      ),
    );
    const field = el.querySelector<HTMLElement>('.uni-field')!;
    field.getBoundingClientRect = () => ({ width: 1000, height: 500, left: 0, top: 0 }) as DOMRect;
    const star = el.querySelector<HTMLButtonElement>('[data-map-star="0"]')!;

    // Одиночный клик выделяет звезду и открывает панель; двойной клик по панели не создаёт новую мысль
    await act(() => {
      star.click();
    });
    const panel = el.querySelector<HTMLElement>('.uni-panel')!;
    expect(panel).not.toBeNull();
    await act(() => {
      panel.dispatchEvent(new MouseEvent('dblclick', { clientX: 200, clientY: 200, button: 0, bubbles: true }));
    });
    expect(el.querySelector('.uni-create')).toBeNull();
    expect(open).not.toHaveBeenCalled();

    // Двойной клик по самой звезде открывает карту и не открывает форму создания рядом
    await act(() => {
      star.dispatchEvent(new MouseEvent('dblclick', { clientX: 330, clientY: 125, button: 0, bubbles: true }));
    });
    expect(open).toHaveBeenCalledExactlyOnceWith('0');
    expect(el.querySelector('.uni-create')).toBeNull();
    expect(returning()).toEqual({ id: '0', expanded: true });

    // Двойной клик по пустому пространству по-прежнему открывает форму создания
    await act(() => {
      field.dispatchEvent(new MouseEvent('dblclick', { clientX: 120, clientY: 120, button: 0, bubbles: true }));
    });
    expect(el.querySelector('.uni-create')).not.toBeNull();
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
    localStorage.removeItem(layoutKey);
    sessionStorage.removeItem(returnKey);
  }
});
