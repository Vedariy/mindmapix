// SPDX-License-Identifier: MIT
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { createEmptyMapDocument } from '../../core/model/document';
import { MapStorage, StorageLegend } from '../../components/dashboard/MapStorage';
import { saveOmxToLocalFile, getLinkedLocalFileName } from '../../io/storage/localFileSync';
import { mapRepository } from '../../io/storage/mapRepository';

vi.mock('../../io/exporters/pngExporter', () => ({ triggerFileDownload: vi.fn() }));

it('reports successful OMX writes separately from browser edits, cancellations and downloads', async () => {
  const doc = createEmptyMapDocument('Прибой');
  const params = {
    mapId: doc.id,
    suggestedFileName: 'waves.omx',
    omxBytes: new Uint8Array([1]),
    documentUpdatedAt: doc.meta.updatedAt,
  };
  const read = async () =>
    (await mapRepository.listSummariesWithStorage()).find((m) => m.id === doc.id)!;
  const picker = vi.fn();
  vi.stubGlobal('showSaveFilePicker', picker);
  try {
    await mapRepository.saveMap(doc);
    const initial = await read();
    expect(initial.localFile).toBeUndefined();
    picker.mockRejectedValueOnce(new DOMException('cancel', 'AbortError'));
    await saveOmxToLocalFile(params);
    expect((await read()).localFile).toBeUndefined();
    picker.mockRejectedValueOnce(new Error('blocked'));
    await saveOmxToLocalFile(params);
    expect((await read()).localFile?.state).toBe('download');
    expect(await getLinkedLocalFileName(doc.id)).toBeNull();
    const handle = {
      name: 'sea.omx',
      createWritable: async () => ({ write: vi.fn(), close: vi.fn() }),
    };
    picker.mockResolvedValueOnce(handle);
    await saveOmxToLocalFile(params);
    const saved = await read();
    expect(saved.localFile).toMatchObject({ state: 'saved', name: 'sea.omx' });
    expect(renderToStaticMarkup(<MapStorage map={saved} view="detail" />)).toContain('sea.omx');
    expect(renderToStaticMarkup(<MapStorage map={saved} view="path" />)).toContain('sea.omx');
    expect(renderToStaticMarkup(<MapStorage map={initial} view="path" />)).not.toContain('map-storage-path');
    await mapRepository.saveFileHandle(doc.id, handle, 'sea.omx', doc.meta.updatedAt, '/Users/me/Maps/sea.omx');
    const withPath = await read();
    expect(withPath.localFile).toMatchObject({ state: 'saved', name: 'sea.omx', path: '/Users/me/Maps/sea.omx' });
    expect(renderToStaticMarkup(<MapStorage map={withPath} view="path" />)).toContain('/Users/me/Maps/sea.omx');
    // Повторное сохранение того же файла сохраняет известный путь, а смена имени файла сбрасывает устаревший путь
    await mapRepository.saveFileHandle(doc.id, handle, 'sea.omx', doc.meta.updatedAt);
    expect((await read()).localFile?.path).toBe('/Users/me/Maps/sea.omx');
    await mapRepository.saveFileHandle(doc.id, handle, 'other.omx', doc.meta.updatedAt);
    expect((await read()).localFile?.path).toBeUndefined();
    await mapRepository.saveFileHandle(doc.id, handle, 'sea.omx', doc.meta.updatedAt);
    await mapRepository.saveMap({
      ...doc,
      meta: { ...doc.meta, updatedAt: '2030-01-01T12:00:00.000Z' },
    });
    const changed = await read();
    expect(changed.localFile?.state).toBe('changed');
    const html = renderToStaticMarkup(<StorageLegend maps={[initial, saved, changed]} />);
    for (const label of ['Только в браузере', 'На диске', 'Изменения в браузере'])
      expect(html).toContain(label);
    await mapRepository.saveFileHandle(doc.id, handle, 'old.omx');
    expect((await read()).localFile?.state).toBe('linked');
  } finally {
    vi.unstubAllGlobals();
    await mapRepository.deleteMap(doc.id);
  }
});
