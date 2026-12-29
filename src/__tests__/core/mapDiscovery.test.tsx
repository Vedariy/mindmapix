// SPDX-License-Identifier: MIT
import { clusterOutline, copyTree } from '../../components/dashboard/discoverySelection';
import {
  ageRadius,
  mapDates,
  complexityDiameter,
  createDiscoveryLayout,
  starDiameter,
} from '../../components/dashboard/discoveryLayout';
import { placeDiscoveries } from '../../components/dashboard/universeModel';
import { webcrypto } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { inspectMap } from '../../../bin/map-probe.mjs';
import { DiscoveryDialog } from '../../components/dashboard/DiscoveryDialog';
import { forgetSearch, lastSearch, rememberSearch } from '../../io/storage/discoverySnapshot';
import { groupFiles, scanMaps } from '../../io/storage/discovery';

const info = {
  id: 'seed',
  schemaVersion: 1,
  meta: { title: 'Море', updatedAt: '2026-01-01' },
  rootIds: ['a'],
  nodes: { a: { text: 'Море' } },
};
const bytes = zipSync({ 'document.json': strToU8(JSON.stringify(info)) });
const row = {
  id: 'seed',
  name: 'Море.omx',
  size: bytes.length,
  modified: 123,
  title: 'Море',
  hash: 'one',
  path: '/folder/Море.omx',
  ticket: '123',
};
it('distinguishes byte-identical copies, variants and unrelated files with equal titles', () => {
  const files = groupFiles([
    row,
    { ...row, path: '/copy.omx' },
    { ...row, hash: 'two' },
    { ...row, hash: 'three', id: 'different' },
  ]);
  expect(files.map((g) => [g.copies.length, g.variants])).toEqual([
    [2, 2],
    [1, 2],
    [1, 1],
  ]);
  expect(inspectMap('test.zip', bytes)).toMatchObject({ title: 'Море', nodes: 1, id: 'seed' });
  expect(inspectMap('test.json', strToU8('{"title":"not a map"}'))).toBeNull();
  expect(inspectMap('test.zip', zipSync({ 'readme.txt': strToU8('nothing') }))).toBeNull();
  expect(inspectMap('old.imx', zipSync({ 'data.xml': strToU8('<root></root>') }))).toBeTruthy();
});
it('streams partial results and respects disabled importers', async () => {
  const response = new Response(
    [{ file: row }, { file: { ...row, name: 'test.mytx' } }, { done: true }]
      .map((x) => JSON.stringify(x) + '\n')
      .join(''),
    { headers: { 'Content-Type': 'application/x-ndjson' } },
  );
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
  try {
    const report = vi.fn();
    await scanMaps('computer', new AbortController().signal, '.omx', report);
    expect(report).toHaveBeenLastCalledWith([row], { done: true });
  } finally {
    vi.unstubAllGlobals();
  }
});
it('requests no scan before user action and imports only on explicit selection', async () => {
  const fetcher = vi.fn(async (url: string) => {
    if (url.endsWith('available')) return new Response(null, { status: 204 });
    if (url.endsWith('file/123')) return new Response(new Uint8Array(bytes));
    return new Response(
      [
        row,
        ...Array.from({ length: 55 }, (_, i) => ({
          ...row,
          path: '/archive/' + i + '.omx',
          hash: i < 47 ? 'file' + i : i === 54 ? row.hash : 'file' + (i - 47),
        })),
      ]
        .map((file) => JSON.stringify({ file }))
        .join('\n') +
        '\n' +
        JSON.stringify({ done: true, folders: 1, checked: 1, skipped: 0 }) +
        '\n',
      { headers: { 'Content-Type': 'application/x-ndjson' } },
    );
  });
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div'),
    root = createRoot(el),
    add = vi.fn();
  let count = 0;
  const saveCopy = vi.fn(async () => String(++count)),
    showCopies = vi.fn(async () => {});
  const click = async (label: string) =>
    act(async () => {
      Array.from(el.querySelectorAll('button'))
        .find((b) => b.textContent?.includes(label))!
        .click();
    });
  try {
    await act(async () =>
      root.render(
        <DiscoveryDialog
          maps={[]}
          close={vi.fn()}
          open={vi.fn()}
          add={add}
          saveCopy={saveCopy}
          showCopies={showCopies}
          accept=".omx"
        />,
      ),
    );
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual(['/map-discovery/available']);
    const toggle = el.querySelector<HTMLInputElement>('[role="switch"]')!;
    expect(toggle.checked).toBe(false);
    await act(async () => toggle.click());
    expect(fetcher).toHaveBeenCalledTimes(1);
    await click('Все диски');
    expect(fetcher).toHaveBeenCalledWith('/map-discovery/computer', expect.objectContaining({
      headers: expect.objectContaining({ 'X-Mindmapix-Include-Service': '1' }),
    }));
    expect(el.textContent).toContain(row.path);
    const dots = el.querySelectorAll<HTMLButtonElement>('.found-star');
    expect(dots).toHaveLength(56);
    expect(el.querySelectorAll('li')).toHaveLength(48);
    expect(el.querySelector('.discover-field')?.getAttribute('data-scanning')).toBe('false');
    await act(async () => dots[55].click());
    expect(el.querySelector('[data-current="true"]')?.textContent).toBe('/archive/54.omx');
    expect(el.querySelectorAll('[data-same="true"]')).toHaveLength(2);
    expect(el.querySelector('.found-caption')?.textContent).toBe('archive');
    expect(el.querySelector('.cluster-outline')?.getAttribute('d')).toMatch(/^M/);
    expect(el.querySelector('.copy-links')?.getAttribute('d')).toMatch(/^M.*L/);
    await act(async () => dots[12].click());
    expect(el.querySelector('.copy-links')?.getAttribute('d')).toBe('');
    await act(async () => dots[0].click());
    expect(add).not.toHaveBeenCalled();
    await click('Добавить карту');
    expect(saveCopy).toHaveBeenCalledTimes(1);
    expect(showCopies).toHaveBeenCalledWith(new Map([['1', '/folder']]));
    await act(async () => dots[1].click());
    await click('Всю папку');
    expect(saveCopy).toHaveBeenCalledTimes(48);
    await click('Все найденные');
    expect(saveCopy).toHaveBeenCalledTimes(48);
    expect(add).not.toHaveBeenCalled();
    await click('Добавить копию');
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ name: row.name }));
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('redistributes streamed stars and orders distances by folder hierarchy', () => {
  const place = createDiscoveryLayout();
  const files = [
    '/Users/vik/Ideas/A/1',
    '/Users/vik/Ideas/A/2',
    '/Users/vik/Ideas/B/3',
    '/Users/vik/Archive/2020/music/4',
  ].map((path) => ({ ...row, path }));
  const first = place(files.slice(0, 1));
  const earlier = place(files.slice(0, 2));
  const stars = place(files);
  expect(earlier[0]).not.toEqual(first[0]);
  expect(stars.slice(0, 2)).not.toEqual(earlier);
  expect(place(files)).toEqual(stars);
  const d = (i: number) =>
    Math.hypot((stars[i].x - stars[0].x) * 10, (stars[i].y - stars[0].y) * 6.4);
  expect(d(1)).toBeLessThan(d(2));
  expect(d(2)).toBeLessThan(d(3));
  expect(stars[0].glow).toBe(stars[1].glow);
  expect(starDiameter(56)).toBeLessThan(starDiameter(5));
  const more = Array.from({ length: 500 }, (_, i) => ({
    ...row,
    path: 'C:\\Users\\test\\ideas\\' + i + '.omx',
  }));
  const dense = place([...files, ...more]);
  expect(dense.slice(0, 4).map((s) => s.file)).toEqual(files);
  expect(new Set(dense.map((p) => p.x + ',' + p.y)).size).toBe(504);
  for (const s of dense) {
    expect(Math.hypot((s.x - 50) / 16.7, (s.y - 50) / 19.6875)).toBeGreaterThan(1);
    expect(s.x > 5 && s.x < 95 && s.y > 8 && s.y < 92).toBe(true);
  }
});

it('balances nearest neighbours in a growing folder independently of scan batches', () => {
  const files = Array.from({ length: 56 }, (_, i) => ({ ...row, path: '/garden/' + i + '.omx' }));
  const stream = createDiscoveryLayout();
  for (let n = 1; n < files.length; n++) stream(files.slice(0, n));
  const stars = stream(files);
  expect(stars).toEqual(createDiscoveryLayout()(files));
  const gaps = stars.map((p) =>
    Math.min(
      ...stars.map((q) => (p === q ? Infinity : Math.hypot((p.x - q.x) * 10, (p.y - q.y) * 6.4))),
    ),
  );
  expect(Math.max(...gaps) / Math.min(...gaps)).toBeLessThan(1.5);
});

it('reserves space on both sides of the centre as large folders arrive', () => {
  const layout = createDiscoveryLayout();
  const files = [2, 4, 6, 8, 40, 38, 8, 5, 4, 3, 5, 6, 4].flatMap((n, i) =>
    Array.from({ length: n }, (_, j) => ({
      ...row,
      path: '/Test/' + Math.floor(i / 3) + '/Folder ' + i + '/' + j + '.omx',
    })),
  );
  expect(files.length).toBe(133);
  for (let n = 32; n <= 133; n++) {
    const stars = layout(files.slice(0, n));
    for (const axis of ['x', 'y'] as const) {
      const ratio = stars.filter((s) => s[axis] < 50).length / n;
      expect(ratio).toBeGreaterThan(0.32);
      expect(ratio).toBeLessThan(0.68);
    }
  }
});

it('preserves manual placements and places incoming folders on one plane', () => {
  const old = { sector: 3, x: 22, y: 30 };
  const added = new Map(Array.from({ length: 9 }, (_, i) => ['m' + i, i < 7 ? 'a' : 'b'] as const));
  const { layout } = placeDiscoveries({ places: { old }, links: [] }, added);
  expect(layout.places.old).toEqual({ ...old, sector: 0 });
  expect(Object.values(layout.places)).toHaveLength(10);
  expect(Object.values(layout.places).every(p => p.sector === 0)).toBe(true);
});

it('counts map elements in foreign archives without counting notes and comments', () => {
  for (const [ext, entry, body] of [
    ['imx', 'data.xml', '<root><floatingIdea/><branchBox/><branchNode/><branch/></root>'],
    ['mmap', 'Document.xml', '<m:Topic><m:Topic/><m:Topic/></m:Topic>'],
    ['mytx', 'mapdata.xml', '<Node><Node/><Node/></Node>'],
  ]) {
    const archive = zipSync({
      [entry]: strToU8(body + '<!-- <branchBox/><Node/><Topic/> --><![CDATA[<Topic/><Node/>]]>'),
    });
    expect(inspectMap('a.' + ext, archive)?.nodes).toBe(3);
  }
});

it('rescales by the largest known map without hiding the smallest', () => {
  const d = (n: number, max: number) => complexityDiameter(347, n, max);
  expect(d(1, 200)).toBeGreaterThan(2);
  expect(d(17, 32)).toBeLessThan(d(32, 32));
  expect(d(32, 32)).toBeGreaterThan(d(32, 1200));
  expect(d(1200, 1200)).toBeCloseTo(d(32, 32));
});

it('joins all 35 copies with 34 edges and keeps versions separate', () => {
  const stars = createDiscoveryLayout()(
    Array.from({ length: 347 }, (_, i) => ({
      ...row,
      path: '/folder/' + i + '.imx',
      hash: i % 10 ? 'other' : 'selected',
    })),
  );
  const edges = copyTree(stars, stars[10]);
  expect(edges).toHaveLength(34);
  const reached = new Set([stars[10]]);
  for (const [a, b] of edges) {
    expect(reached.has(a)).toBe(true);
    expect(b.file.hash).toBe('selected');
    reached.add(b);
  }
  expect(reached.size).toBe(35);
  for (const n of [1, 2, 35])
    expect(clusterOutline(stars.slice(0, n), 10)).not.toMatch(/NaN|Infinity/);
});

it('assigns one primary per digest, confirms the chosen duplicate and restores hidden singles across scans', async () => {
  const key = 'mindmapix-discovery-stars-v1';
  localStorage.removeItem(key);
  const sample = [
    row,
    { ...row, path: '/sub/copy.omx', ticket: '456' },
    { ...row, path: '/single.omx', hash: 'single', ticket: '789' },
  ];
  const fetcher = vi.fn(async (url: string) => {
    if (url.endsWith('available') || url.includes('/symlink/'))
      return new Response(null, { status: 204 });
    const events = sample.map((file) => JSON.stringify({ file: { ...file, manageable: true } }));
    return new Response(
      [...events, '{"done":true,"folders":2,"checked":3,"skipped":0}', ''].join('\n'),
      { headers: { 'Content-Type': 'application/x-ndjson' } },
    );
  });
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div'),
    root = createRoot(el);
  const click = async (selector: string) =>
    act(async () => {
      el.querySelector<HTMLButtonElement>(selector)!.click();
    });
  const start = async () =>
    act(async () => {
      Array.from(el.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === 'Все диски')!
        .click();
    });
  const active = () => el.querySelectorAll('[data-primary="true"]');
  const link = '[aria-label="Заменить копию символьной ссылкой"]';
  try {
    await act(async () =>
      root.render(
        <DiscoveryDialog maps={[]} accept=".omx" close={vi.fn()} open={vi.fn()} add={vi.fn()} />,
      ),
    );
    await start();
    expect(el.querySelector(link)).toBeNull();
    await click('[aria-label="Сделать основной"]');
    await click('.copy-path[data-current="false"]');
    expect(el.querySelector(link)).toBeTruthy();
    await click('[aria-label="Сделать основной"]');
    expect(active()).toHaveLength(1);
    expect(active()[0].getAttribute('aria-label')).toContain('/sub/copy.omx');
    await start();
    expect(active()).toHaveLength(1);
    await click('.copy-path[data-current="false"]');
    await click(link);
    expect(fetcher.mock.calls.some(([url]) => url.includes('/symlink/'))).toBe(false);
    fetcher.mockResolvedValueOnce(
      new Response(JSON.stringify({ dependent: '/outside/linked.omx' }), { status: 423 }),
    );
    await click('.star-confirm button:last-child');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('/outside/linked.omx');
    expect(el.querySelectorAll('.found-star')).toHaveLength(3);
    expect(active()).toHaveLength(1);
    await click(link);
    await click('.star-confirm button:last-child');
    expect(fetcher.mock.calls.at(-1)?.[0]).toBe('/map-discovery/symlink/123/456');
    expect(el.querySelectorAll('.found-star')).toHaveLength(2);
    await click('[data-hash="single"] button');
    await click('[aria-label="Скрыть в «Мусор» без удаления файла"]');
    expect(el.querySelectorAll('.found-star')).toHaveLength(1);
    await start();
    expect(el.querySelectorAll('.found-star')).toHaveLength(2);
    await click('.hidden-stars button');
    expect(el.querySelectorAll('.found-star')).toHaveLength(3);
    expect(fetcher.mock.calls.some(([url]) => url.includes('/trash/'))).toBe(false);
  } finally {
    await act(() => root.unmount());
    localStorage.removeItem(key);
    vi.unstubAllGlobals();
  }
});

it('filters service folders before reading selected files and retains both ordinary paths', async ({ onTestFinished }) => {
  if (!globalThis.crypto?.subtle) {
    vi.stubGlobal('crypto', webcrypto);
    onTestFinished(() => { vi.unstubAllGlobals(); });
  }
  const batch = ['Мои/assets', 'Мои/build notes', 'Мои/Dist/assets', 'tmp', 'Мои/fixtures/imx']
    .map(folder => ({
      webkitRelativePath: folder + '/garden.omx',
      name: 'garden.omx',
      size: bytes.length,
      arrayBuffer: vi.fn(async () => Buffer.alloc(bytes.length).fill(bytes).buffer),
    }));
  const report = vi.fn();
  const signal = new AbortController().signal;
  await scanMaps(batch as unknown as File[], signal, '.omx', report);
  expect(report.mock.lastCall?.[0]).toHaveLength(2);
  for (const file of batch.slice(2)) expect(file.arrayBuffer).not.toHaveBeenCalled();
  await scanMaps(batch as unknown as File[], signal, '.omx', report, true);
  expect(report.mock.lastCall?.[0]).toHaveLength(5);
});

it('keeps an old map on its orbit when edits heat it up and copies change file dates', () => {
  const now = Date.parse('2026-12-01');
  const place = createDiscoveryLayout(now);
  const createdAt = '2018-01-01';
  const native = { ...info, meta: { ...info.meta, createdAt, updatedAt: createdAt } };
  const metadata = inspectMap('history.omx', zipSync({ 'document.json': strToU8(JSON.stringify(native)) }));
  expect(metadata?.createdAt).toBe(createdAt);
  const old = { ...row, ...metadata, modified: now, birthtime: now };
  const active = { ...old, updatedAt: '2026-12-01' };
  const [cold, hot, young] = place([old, { ...active, path: '/b' }, { ...active, path: '/c', createdAt: active.updatedAt }]);
  const radius = (star: typeof hot) => Math.hypot((star.x - 50) / 44, (star.y - 50) / 41);
  const [edited] = place([active, { ...active, path: '/b' }, { ...active, path: '/c', createdAt: active.updatedAt }]);
  expect(radius(cold)).toBeCloseTo(radius(edited));
  expect(radius(hot)).toBeGreaterThan(radius(young));
  expect(hot.glow).toEqual(young.glow);
  expect(cold.glow).toBe('rgb(255,63,91)');
  expect(hot.glow).toBe('rgb(70,164,255)');
  const warm = { ...active, updatedAt: '2026-10-01' };
  expect(place([warm])[0].glow).not.toEqual(place([{ ...warm, nodes: 800 }])[0].glow);
});

it('marks uncertain dates and ignores invalid or future timestamps', () => {
  const file = { ...row, createdAt: 'invalid', updatedAt: '2099-01-01', birthtime: 100 };
  expect(mapDates(file, 200)).toMatchObject({ created: 100, source: 'file' });
  expect(mapDates({ ...file, birthtime: 150 }, 200)).toMatchObject({ created: 123, source: 'estimate' });
  expect(mapDates({ ...file, modified: 0, birthtime: 0 }, 200).source).toBe('unknown');
});

it('keeps young maps near the centre and spreads identical dates across a cloud', () => {
  expect(ageRadius(30)).toBeLessThan(0.33);
  expect(ageRadius(365)).toBeGreaterThan(ageRadius(30));
  expect(ageRadius(3650)).toBeGreaterThan(ageRadius(365));
  const files = Array.from({ length: 200 }, (_, i) => ({ ...row, path: '/old/' + i }));
  const layout = createDiscoveryLayout();
  const stars = layout(files);
  const radii = stars.map(s => Math.hypot((s.x - 50) / 44, (s.y - 50) / 41));
  expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(0.18);
  expect(layout([...files].reverse()).reverse()).toEqual(stars);
});

it('marks one alpha by node count, edit date and stable path only in groups', () => {
  const files = [
    { ...row, path: '/ideas/d', nodes: 9, modified: 400 },
    { ...row, path: '/ideas/c', nodes: 10, modified: 200 },
    { ...row, path: '/ideas/b', nodes: 10, modified: 200 },
    { ...row, path: '/ideas/a', nodes: 10, modified: 100 },
    { ...row, path: '/solo/file', nodes: 100 },
  ];
  const stars = createDiscoveryLayout()(files);
  expect(stars.filter(s => s.alpha).map(s => s.file.path)).toEqual(['/ideas/b']);
});


it('restores the last completed search without scanning, keeps credentials tab-local and forgets it', async () => {
  const fetcher = vi.fn(async () => new Response(null, {status: 204}));
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div');
  const root = createRoot(el);
  const key = 'mindmapix-discovery-last-v1';
  try {
    rememberSearch({ files: [row, {...row, path:'/other/file.omx', hash:'two', ticket:'456'}],
      time:Date.now(), includeService:false, scope:'computer',
      progress:{done:true,folders:2,checked:2,skipped:0} });
    expect(localStorage.getItem(key)).not.toContain('"ticket"');
    expect(lastSearch()?.files[0].ticket).toBe('123');
    sessionStorage.removeItem(key);
    expect(lastSearch()?.files[0].ticket).toBeUndefined();
    await act(async () => root.render(
      <DiscoveryDialog maps={[]} accept=".omx" close={vi.fn()} open={vi.fn()} add={vi.fn()} />
    ));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith('/map-discovery/available', expect.anything());
    expect(el.querySelectorAll('.found-star')).toHaveLength(2);
    expect(el.querySelectorAll('.folder-contour[d]')).toHaveLength(2);
    const select = el.querySelector('select')!;
    await act(async () => {
      select.value = 'all';
      select.dispatchEvent(new Event('change', {bubbles:true}));
    });
    expect(el.querySelector('.discover-field')?.getAttribute('data-outlines')).toBe('all');
    await act(async () => Array.from(el.querySelectorAll('button')).find(b => b.textContent === 'Забыть список')!.click());
    expect(lastSearch()).toBeUndefined();
    expect(el.querySelectorAll('.found-star')).toHaveLength(0);
  } finally {
    await act(() => root.unmount());
    forgetSearch();
    localStorage.removeItem('mindmapix-outlines');
    vi.unstubAllGlobals();
  }
});

it('auto-verifies a selected star from a saved snapshot and adds it without rescanning the galaxy', async () => {
  const hashA = 'a'.repeat(64);
  const hashB = 'b'.repeat(64);
  const hashC = 'c'.repeat(64);
  const hashBNew = 'd'.repeat(64);
  const starA = { ...row, path: '/MyMaps/A.omx', name: 'A.omx', title: 'Карта A', hash: hashA, ticket: undefined };
  const starB = { ...row, path: '/MyMaps/B.omx', name: 'B.omx', title: 'Старое имя B', hash: hashB, ticket: undefined };
  const starC = { ...row, path: '/MyMaps/C.omx', name: 'C.omx', title: 'Исчезнувшая C', hash: hashC, ticket: undefined };
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('available')) return new Response(null, { status: 204 });
    if (url.endsWith('verify')) {
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.path === starA.path) {
        return new Response(
          JSON.stringify({ status: 'unchanged', file: { ...starA, ticket: 'tok-a', verifiedOnly: true } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (body.path === starB.path) {
        return new Response(
          JSON.stringify({
            status: 'changed',
            file: { ...starB, title: 'Свежее имя B', hash: hashBNew, ticket: 'tok-b', verifiedOnly: true },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (body.path === starC.path) {
        return new Response(JSON.stringify({ status: 'missing' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }
    if (url.endsWith('file/tok-a')) return new Response(new Uint8Array(bytes), { status: 200 });
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const el = document.createElement('div');
  const root = createRoot(el);
  const saveCopy = vi.fn(async () => 'new-map-1');
  const showCopies = vi.fn(async () => {});
  try {
    // Эмулируем старый снимок (старше 30 минут, без живых тикетов)
    rememberSearch({
      files: [starA, starB, starC],
      time: Date.now() - 3600_000,
      includeService: false,
      scope: 'home',
      progress: { done: true, folders: 172159, checked: 43686, skipped: 172 },
    });
    sessionStorage.removeItem('mindmapix-discovery-last-v1');
    await act(async () => {
      root.render(
        <DiscoveryDialog
          maps={[]}
          accept=".omx"
          close={vi.fn()}
          open={vi.fn()}
          add={vi.fn()}
          saveCopy={saveCopy}
          showCopies={showCopies}
        />,
      );
    });
    // При открытии сохранённого обзора не запускается ни полный скан, ни проверка файлов
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual(['/map-discovery/available']);
    expect(el.textContent).not.toContain('Потяните звезду в другую папку');

    // Выбор звезды A автоматически проверяет только её и разблокирует добавление карты
    await act(async () => {
      el.querySelector<HTMLButtonElement>(`[data-hash="${hashA}"] button`)!.click();
    });
    expect(fetcher.mock.calls.some(([u]) => u === '/map-discovery/verify')).toBe(true);
    expect(fetcher.mock.calls.some(([u]) => u === '/map-discovery/home')).toBe(false);
    expect(el.querySelector('.verify-note.is-ok')?.textContent).toContain('Файл подтверждён');
    const addBtn = () =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.includes('Добавить карту'),
      )!;
    expect(addBtn().disabled).toBe(false);
    await act(async () => addBtn().click());
    expect(saveCopy).toHaveBeenCalledTimes(1);
    expect(showCopies).toHaveBeenCalledWith(new Map([['new-map-1', '/MyMaps']]));

    // Выбор изменившейся звезды B обновляет её данные на месте
    await act(async () => {
      el.querySelector<HTMLButtonElement>(`[data-hash="${hashB}"] button`)!.click();
    });
    expect(el.querySelector('.discover-detail h3')?.textContent).toBe('Свежее имя B');
    expect(el.querySelector('.verify-note.is-changed')?.textContent).toContain('Файл изменился');

    // Выбор исчезнувшей звезды C предупреждает и отключает добавление
    await act(async () => {
      el.querySelector<HTMLButtonElement>(`[data-hash="${hashC}"] button`)!.click();
    });
    expect(el.querySelector('.verify-note.is-warn')?.textContent).toContain('Файл не найден');
    expect(addBtn().disabled).toBe(true);
  } finally {
    await act(() => root.unmount());
    forgetSearch();
    vi.unstubAllGlobals();
  }
});

it('allows picking individual map files alongside folders, saves files scope, and handles unsupported files', async () => {
  if (!globalThis.crypto?.subtle) {
    vi.stubGlobal('crypto', webcrypto);
  }
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  forgetSearch();
  const el = document.createElement('div');
  const root = createRoot(el);
  const saveCopy = vi.fn(async () => 'imported-single-1');
  const showCopies = vi.fn(async () => {});
  const add = vi.fn(async () => {});

  const makeMockFile = (name: string, payload: Uint8Array) => {
    const copy = new Uint8Array(payload);
    const file = new File([copy], name, { lastModified: Date.now() });
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => Buffer.alloc(payload.length).fill(payload).buffer,
    });
    return file;
  };

  try {
    await act(async () => {
      root.render(
        <DiscoveryDialog
          maps={[]}
          accept=".omx,.imx,.json,.zip"
          close={vi.fn()}
          open={vi.fn()}
          add={add}
          saveCopy={saveCopy}
          showCopies={showCopies}
        />,
      );
    });

    const inputs = Array.from(el.querySelectorAll<HTMLInputElement>('input[type="file"]'));
    expect(inputs).toHaveLength(2);
    const folderInput = inputs.find((i) => i.hasAttribute('webkitdirectory'))!;
    const fileInput = inputs.find((i) => !i.hasAttribute('webkitdirectory'))!;
    expect(folderInput).toBeTruthy();
    expect(fileInput).toBeTruthy();
    expect(fileInput.getAttribute('accept')).toBe('.omx,.imx,.json,.zip');
    expect(fileInput.multiple).toBe(true);

    const fileClickSpy = vi.spyOn(fileInput, 'click').mockImplementation(() => {});
    const folderClickSpy = vi.spyOn(folderInput, 'click').mockImplementation(() => {});

    const findButton = (label: string) =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.includes(label),
      )!;

    await act(async () => findButton('Выбрать папку').click());
    expect(folderClickSpy).toHaveBeenCalledTimes(1);

    await act(async () => findButton('Выбрать файл').click());
    expect(fileClickSpy).toHaveBeenCalledTimes(1);

    // Загружаем отдельный валидный файл .omx (без webkitRelativePath)
    const validFile = makeMockFile('Море.omx', bytes);
    Object.defineProperty(fileInput, 'files', { value: [validFile], configurable: true });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(el.querySelectorAll('.found-star')).toHaveLength(1);
    expect(el.querySelector('.discover-detail h3')?.textContent).toBe('Море');
    expect(el.querySelector('.last-scan small')?.textContent).toContain('Выбранные файлы');
    expect(lastSearch()?.scope).toBe('files');
    expect(lastSearch()?.progress.folders).toBe(0);

    // «Обновить» для снимка из файлов снова открывает файловый пикер
    await act(async () => findButton('Обновить').click());
    expect(fileClickSpy).toHaveBeenCalledTimes(2);

    // Добавление выбранного файла работает без ошибок
    await act(async () => findButton('Добавить карту').click());
    expect(saveCopy).toHaveBeenCalledTimes(1);
    expect(showCopies).toHaveBeenCalledWith(new Map([['imported-single-1', '']]));

    // Выбор неподдерживаемого файла показывает понятное сообщение
    const badFile = makeMockFile('random.json', strToU8('{"hello":"world"}'));
    Object.defineProperty(fileInput, 'files', { value: [badFile], configurable: true });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(el.querySelectorAll('.found-star')).toHaveLength(0);
    expect(el.textContent).toContain('Выбранный файл не является поддерживаемой картой');
  } finally {
    await act(() => root.unmount());
    forgetSearch();
    vi.unstubAllGlobals();
  }
});

it('scans folders via showDirectoryPicker when available and forwards relative path + writable file handle', async () => {
  if (!globalThis.crypto?.subtle) {
    vi.stubGlobal('crypto', webcrypto);
  }
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  forgetSearch();

  const makeHandle = (name: string) => {
    const file = new File([new Uint8Array(bytes)], name, { lastModified: 1700000000000 });
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => Buffer.alloc(bytes.length).fill(bytes).buffer,
    });
    return {
      kind: 'file' as const,
      name,
      getFile: vi.fn(async () => file),
      createWritable: vi.fn(async () => ({ write: vi.fn(), close: vi.fn() })),
    };
  };

  const onePlusHandle = makeHandle('OnePlus.omx');
  const hiddenHandle = makeHandle('secret.omx');
  const buildHandle = makeHandle('artifact.omx');

  const dirHandle = {
    kind: 'directory' as const,
    name: 'MyMaps',
    entries: async function* () {
      yield [
        'Phones',
        {
          kind: 'directory' as const,
          name: 'Phones',
          entries: async function* () {
            yield ['OnePlus.omx', onePlusHandle] as const;
          },
        },
      ] as const;
      yield [
        '.git',
        {
          kind: 'directory' as const,
          name: '.git',
          entries: async function* () {
            yield ['secret.omx', hiddenHandle] as const;
          },
        },
      ] as const;
      yield [
        'build',
        {
          kind: 'directory' as const,
          name: 'build',
          entries: async function* () {
            yield ['artifact.omx', buildHandle] as const;
          },
        },
      ] as const;
    },
  };

  const showDirectoryPicker = vi.fn(async () => dirHandle);
  vi.stubGlobal('showDirectoryPicker', showDirectoryPicker);

  const el = document.createElement('div');
  const root = createRoot(el);
  const saveCopy = vi.fn(async () => 'copy-1');
  const showCopies = vi.fn(async () => {});
  const add = vi.fn(async () => {});

  try {
    await act(async () => {
      root.render(
        <DiscoveryDialog
          maps={[]}
          accept=".omx,.imx"
          close={vi.fn()}
          open={vi.fn()}
          add={add}
          saveCopy={saveCopy}
          showCopies={showCopies}
        />,
      );
    });

    const findButton = (label: string) =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.includes(label),
      )!;

    await act(async () => {
      findButton('Выбрать папку').click();
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    expect(showDirectoryPicker).toHaveBeenCalledWith({ mode: 'read' });
    expect(hiddenHandle.getFile).not.toHaveBeenCalled();
    expect(buildHandle.getFile).not.toHaveBeenCalled();
    expect(el.querySelectorAll('.found-star')).toHaveLength(1);
    expect(el.textContent).toContain('MyMaps/Phones/OnePlus.omx');
    expect(localStorage.getItem('mindmapix-discovery-last-v1')).not.toContain('"handle"');

    await act(async () => {
      findButton('Добавить карту').click();
    });
    expect(saveCopy).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'OnePlus.omx' }),
      { path: 'MyMaps/Phones/OnePlus.omx', handle: onePlusHandle },
    );

    await act(async () => {
      findButton('Добавить копию и открыть').click();
    });
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'OnePlus.omx' }),
      { path: 'MyMaps/Phones/OnePlus.omx', handle: onePlusHandle },
    );
  } finally {
    await act(() => root.unmount());
    forgetSearch();
    vi.unstubAllGlobals();
  }
});
