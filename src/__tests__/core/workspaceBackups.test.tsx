// SPDX-License-Identifier: MIT
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { BackupDialog } from '../../components/dashboard/BackupDialog';
import { createEmptyMapDocument } from '../../core/model/document';
import { createSoilSeed } from '../../core/model/soilAndValences';
import { DEFAULT_WORKSPACE_ID } from '../../core/model/types';
import { mapRepository } from '../../io/storage/mapRepository';
import { layoutKey, readLayout } from '../../io/storage/universeLayout';
import {
  prepareWorkspaceBackup,
  packWorkspaceBackup,
  decodeWorkspaceBackup,
  restoreWorkspaceBackupToRepository,
  encodeWorkspaceBackup,
} from '../../io/omx/workspaceBackupCodec';
import * as downloads from '../../io/exporters/pngExporter';

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  for (const m of await mapRepository.listSummaries()) await mapRepository.deleteMap(m.id);
  for (const seed of await mapRepository.listSoilSeeds())
    await mapRepository.deleteSoilSeed(seed.id);
  await mapRepository.deleteWorkspace('extra');
});

it('includes recursive submaps, isolates unrelated notes and remaps manual connections and positions', async () => {
  const [main] = await mapRepository.listWorkspaces();
  const other = await mapRepository.saveWorkspace({ ...main, id: 'extra', name: 'Второе' });
  const first = createEmptyMapDocument('Первая');
  const sub = createEmptyMapDocument('Связанная');
  const excluded = createEmptyMapDocument('Посторонняя');
  sub.meta.workspaceId = excluded.meta.workspaceId = other.id;
  first.nodes[first.rootIds[0]].attachments.linkedMapId = sub.id;
  sub.nodes[sub.rootIds[0]].attachments.linkedMapId = first.id;
  for (const doc of [first, sub, excluded]) await mapRepository.saveMap(doc);
  await mapRepository.saveSoilSeed(
    createSoilSeed({ text: 'Личная запись', workspaceId: other.id }),
  );
  await mapRepository.saveSoilSeed(
    createSoilSeed({ text: 'По теме', workspaceId: other.id, originMapId: sub.id }),
  );
  const place = { x: 30, y: 25, sector: 0 };
  localStorage.setItem(
    layoutKey,
    JSON.stringify({
      places: {
        [first.id]: place,
        [sub.id]: { ...place, x: 80 },
        [excluded.id]: { ...place, y: 56 },
      },
      links: [
        [first.id, sub.id],
        [first.id, excluded.id],
      ],
    }),
  );
  const snapshot = await prepareWorkspaceBackup({ workspaceId: main.id });
  expect(snapshot.soilSeeds?.map((s) => s.text)).toEqual(['По теме']);
  expect(snapshot.maps.map((m) => m.document.id)).toEqual([first.id, sub.id]);
  expect(snapshot.universe?.links).toEqual([[first.id, sub.id]]);
  expect(snapshot.universe?.places[excluded.id]).toBeUndefined();
  const { bytes } = packWorkspaceBackup(snapshot, main.id);
  const result = await restoreWorkspaceBackupToRepository(bytes);
  expect(result.restoredMaps).toBe(2);
  const copy = await mapRepository.loadMapWithAssets(result.firstMapId!);
  const linked = copy!.document.nodes[first.rootIds[0]].attachments.linkedMapId;
  expect(linked).not.toBe(sub.id);
  const layout = readLayout();
  expect(layout.links).toContainEqual([result.firstMapId, linked]);
  expect(layout.places[first.id]).toEqual(place);
  expect(layout.places[result.firstMapId!]).toEqual({ ...place, sector: 1 });
});

it('exports the active edit and its assets without overwriting the stored version', async () => {
  const doc = createEmptyMapDocument('До');
  await mapRepository.saveMap(doc);
  doc.meta.title = 'После';
  doc.assets.photo = { id: 'photo', mimeType: 'image/jpeg', byteSize: 2 };
  const snapshot = await prepareWorkspaceBackup({
    currentMap: { document: doc, assetBlobs: { photo: new Uint8Array([1, 2]) } },
  });
  const [item] = decodeWorkspaceBackup(encodeWorkspaceBackup(snapshot)).maps;
  expect(item.document.meta.title).toBe('После');
  expect([...item.assetBlobs.photo]).toEqual([1, 2]);
  expect((await mapRepository.loadMapWithAssets(doc.id))?.document.meta.title).toBe('До');
});

it('refuses a partial archive before any write', async () => {
  const doc = createEmptyMapDocument('Целая');
  const zip = encodeWorkspaceBackup({
    scope: 'library',
    workspaces: [],
    maps: [doc, createEmptyMapDocument('Вторая')].map((document) => ({ document, assetBlobs: {} })),
  });
  const files = unzipSync(zip);
  delete files['maps/' + doc.id + '/document.json'];
  await expect(restoreWorkspaceBackupToRepository(zipSync(files))).rejects.toThrow('отсутствует');
  expect(await mapRepository.listSummaries()).toHaveLength(0);
});

it('requires confirmation even for a legacy ZIP and preserves the matching original', async () => {
  const doc = createEmptyMapDocument('Существующая');
  await mapRepository.saveMap(doc);
  const workspaces = await mapRepository.listWorkspaces();
  const bytes = encodeWorkspaceBackup({
    scope: 'library',
    workspaces,
    maps: [{ document: doc, assetBlobs: {} }],
  });
  const file = Object.assign(new File([], 'legacy.mindmapix.zip'), {
    arrayBuffer: async () => bytes.buffer,
  });
  const el = document.createElement('div');
  const root = createRoot(el);
  const client = new QueryClient();
  const maps = await mapRepository.listSummaries();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <BackupDialog
            request={file}
            maps={maps}
            workspaces={workspaces}
            workspaceId="all"
            onClose={() => {}}
          />
        </QueryClientProvider>,
      ),
    );
    expect(el.textContent).toContain('Будет создана копия');
    expect(await mapRepository.listSummaries()).toHaveLength(1);
    await act(async () => el.querySelector<HTMLButtonElement>('.backup-main')!.click());
    expect(el.textContent).toContain('Добавлено карт — 1');
    expect(await mapRepository.listSummaries()).toHaveLength(2);
    expect(await mapRepository.loadMapWithAssets(doc.id)).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});

it('tracks newly created and changed maps per scope after a download starts', async () => {
  const doc = createEmptyMapDocument('Старая');
  await mapRepository.saveSoilSeed({ ...createSoilSeed({ text: 'В корзине' }), state: 'composted' });
  await mapRepository.saveSoilSeed(createSoilSeed({ text: 'В работе' }));
  await mapRepository.saveMap(doc);
  const workspaces = await mapRepository.listWorkspaces();
  const el = document.createElement('div');
  const root = createRoot(el);
  const client = new QueryClient();
  const highlight = vi.fn();
  const download = vi.spyOn(downloads, 'triggerFileDownload').mockImplementation(() => {});
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const render = async (key: string) => {
    const maps = await mapRepository.listSummaries();
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <BackupDialog
            key={key}
            request="export"
            maps={maps}
            workspaces={workspaces}
            workspaceId="all"
            onHighlight={highlight}
            onClose={() => {}}
          />
        </QueryClientProvider>,
      ),
    );
  };
  try {
    await render('first');
    expect(el.textContent).toContain('тексты записей из корзины (1)');
    expect(highlight).toHaveBeenLastCalledWith(new Set([doc.id]));
    await act(async () => el.querySelector<HTMLButtonElement>('.backup-main')!.click());
    expect(download).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain('изменённых карт — 0');
    doc.meta.updatedAt = '2030-01-01T10:00:00Z';
    await mapRepository.saveMap(doc);
    await mapRepository.saveMap(createEmptyMapDocument('Новая'));
    await render('next');
    expect(el.textContent).toContain('изменённых карт — 2');
    const select = el.querySelector('select')!;
    await act(async () => {
      select.value = DEFAULT_WORKSPACE_ID;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(el.textContent).toContain('Нет данных о предыдущих копиях');
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});
