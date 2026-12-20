import { describe, expect, it, vi } from 'vitest';
import { createEmptyMapDocument } from '../../core/model/document';
import { createSubmapFromNode } from '../../core/model/submap';
import { resolveEffectiveNodeGrounding } from '../../core/model/cognitiveGrounding';
import { createEditorStore } from '../../core/store/editorStore';
import { encodeOmxArchive, decodeOmxArchive } from '../../io/omx/omxCodec';
import {
  packWorkspaceBackup,
  restoreWorkspaceBackupToRepository,
} from '../../io/omx/workspaceBackupCodec';
import { mapRepository } from '../../io/storage/mapRepository';
import {
  cardOf,
  checklist,
  figmaFrame,
  frameUrl,
  markdown,
  repeat,
  saveCard,
  type Sketch,
} from '../../plugins/work-tools/model';
import { sources } from '../../plugins/work-tools/sources';
import { publicIssues } from '../../plugins/work-tools/publicIssues';
import { remotePacket } from '../../plugins/work-tools/remotePacket';
import { project, projectionOf, projectionNodes, differences } from '../../core/model/projections';
import { calendar } from '../../plugins/work-tools/Exchange';
import {
  registerPlugin,
  getRegisteredIntegrations,
  setPluginEnabled,
} from '../../core/plugins/registry';
import { workToolsPlugin } from '../../plugins/work-tools';

function setup() {
  const doc = createEmptyMapDocument('Работа');
  const editor = createEditorStore(doc);
  const parent = editor.addChildNode(doc.rootIds[0], 'box', { text: 'Вход', startEdit: false })!;
  const id = editor.addChildNode(parent, 'box', { text: 'Повтор', startEdit: false })!;
  return { parent, id, editor };
}
describe('Рабочие инструменты', () => {
  it('читает публичную Issue без токена и сверяет изменения с тем же номером и локальной правкой', async () => {
    const signal = new AbortController().signal;
    let title = 'Заголовок';
    const fetchIssue = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({
        number: 42,
        state: 'open',
        title,
        body: 'Описание',
        user: { login: 'writer', email: 'secret' },
        labels: [{ name: 'ux' }],
        other: 'secret',
        html_url: 'https://example.org/secret',
      }),
    );
    vi.stubGlobal('fetch', fetchIssue);
    try {
      const read = async (field: string) => {
        const result = await publicIssues.invoke(
          'read',
          { fields: [field], credential: 'secret', text: 'secret' },
          signal,
        );
        return remotePacket(publicIssues.id, publicIssues.label, [field], result, undefined);
      };
      const p = await read('https://github.com/Owner/Repo/issues/42');
      expect(p.url).toBe('https://github.com/owner/repo/issues/42');
      expect(p.parts.map((v) => v.text)).toContain('Метки · ux');
      expect(fetchIssue.mock.calls[0][0]).toBe('https://api.github.com/repos/owner/repo/issues/42');
      expect(fetchIssue.mock.calls[0][1]).toMatchObject({
        credentials: 'omit',
        redirect: 'error',
        method: 'GET',
      });
      expect(JSON.stringify([fetchIssue.mock.calls, p])).not.toContain('secret');
      const doc = createEmptyMapDocument('Проект');
      const id = project(doc, doc.rootIds[0], p);
      const s = projectionOf(doc.nodes[id])!;
      projectionNodes(doc, s).get('Задача')!.text = 'Своя формулировка';
      title = 'Новая версия';
      const next = await read('owner/repo#42');
      expect(next.identity).toBe(p.identity);
      expect(differences(doc, s, next).conflicts).toHaveLength(1);
      for (const bad of [
        'owner/..#42',
        'https://other.example/owner/repo/issues/42',
        'owner/repo#0',
        'owner/repo#42?secret',
      ])
        await expect(read(bad)).rejects.toThrow();
      expect(fetchIssue).toHaveBeenCalledTimes(2);
      fetchIssue.mockResolvedValueOnce(
        Response.json({ number: 42, state: 'open', title, pull_request: {} }),
      );
      await expect(read('owner/repo#42')).rejects.toThrow('слияние');
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('превращает ветку в список с происхождением и сохраняет прошлое прохождение', () => {
    const { editor, parent, id } = setup();
    const l = checklist(editor.store.state.doc, [parent]);
    expect(l.items[0].source).toBe(id);
    const saved = saveCard(editor, parent, l)!;
    l.items[0].result = 'Без ошибок';
    l.items[0].done = true;
    saveCard(editor, parent, l, saved);
    expect(markdown(l)).toContain('[x] Повтор — Без ошибок');
    const next = repeat(l);
    expect(next.items[0].done).toBe(false);
    expect(next.items[0].id).not.toEqual(l.items[0].id);
    saveCard(editor, parent, next, saved);
    const read = () => cardOf(editor.store.state.doc.nodes[saved]);
    expect(read()).toEqual(next);
    editor.undo();
    expect(read()).toEqual(l);
    editor.redo();
    expect(read()).toEqual(next);
    const sub = createSubmapFromNode({
      sourceDoc: editor.store.state.doc,
      nodeId: parent,
    }).document;
    const [source, card] = sub.nodes[sub.rootIds[0]].childrenIds;
    expect(source).not.toEqual(id);
    expect(cardOf(sub.nodes[card])).toMatchObject({
      items: [{ source }],
      history: [{ items: [{ source }] }],
    });
    expect(resolveEffectiveNodeGrounding(sub.nodes[card])).toBeNull();
  });
  it('сохраняет сцену, превью, источники и версии в OMX и копии архива без подключения', async () => {
    const { editor, parent, id } = setup();
    const scene: Sketch = {
      kind: 'sketch',
      scene: 'scene',
      preview: 'png',
      title: 'Flow',
      links: [{ element: 'foo', source: id }],
    };
    const assetBlobs = {
      scene: new TextEncoder().encode('{"elements":[{"id":"foo"}]}'),
      png: new Uint8Array([3, 2, 1]),
    };
    const meta = Object.entries(assetBlobs).map(([id, bytes]) => ({
      id,
      mimeType: id === 'png' ? 'image/png' : 'application/json',
      byteSize: bytes.length,
    }));
    const s = saveCard(editor, parent, scene, undefined, meta)!;
    const f = figmaFrame('https://www.figma.com/design/Ab1/file?node-id=1-2&t=private');
    f.versions.push({ image: 'png', id: 'v1', at: 'yesterday' });
    const fid = saveCard(editor, parent, f)!;
    const doc = editor.store.state.doc;
    const copy = decodeOmxArchive(encodeOmxArchive(doc, assetBlobs), true);
    expect(cardOf(copy.document.nodes[s])).toEqual(scene);
    expect([...copy.assetBlobs.scene]).toEqual([...assetBlobs.scene]);
    expect([...copy.assetBlobs.png]).toEqual([...assetBlobs.png]);
    expect(frameUrl(f)).toBe('https://www.figma.com/design/Ab1/?node-id=1-2');
    expect(JSON.stringify(copy.document)).not.toContain('private');
    expect(doc.nodes[s].fallbackRepresentation?.visual).toEqual({ kind: 'asset', assetId: 'png' });
    await mapRepository.saveMap(doc, assetBlobs);
    const b = packWorkspaceBackup({
      scope: 'library',
      workspaces: [],
      maps: [{ document: doc, assetBlobs }],
    });
    const r = await restoreWorkspaceBackupToRepository(b.bytes, 'copy');
    const restored = await mapRepository.loadMapWithAssets(r.firstMapId!);
    expect(restored?.document.id).not.toBe(doc.id);
    expect(cardOf(restored!.document.nodes[s])).toEqual(scene);
    expect(cardOf(restored!.document.nodes[fid])).toEqual(f);
    expect([...restored!.assetBlobs.scene]).toEqual([...assetBlobs.scene]);
    expect([...restored!.assetBlobs.png]).toEqual([...assetBlobs.png]);
  });
  it('принимает только выделение Figma и экранирует поля календаря', () => {
    expect(() => figmaFrame('https://www.figma.com.evil.example/design/x/?node-id=1-2')).toThrow();
    expect(() => figmaFrame('https://www.figma.com/design/x')).toThrow();
    expect(calendar('План,\nLOCATION:место', '2026-12-16')).toContain(
      'SUMMARY:План\\,\\nLOCATION:место',
    );
  });
  it('делит данные для датчика, модели погоды и исходящего вебхука', async () => {
    const signal = new AbortController().signal;
    const request = vi.fn(async (url: URL, _options: RequestInit) => {
      if (url.hostname === 'api.open-meteo.com')
        return Response.json({
          current: {
            temperature_2m: 25,
            relative_humidity_2m: 55,
            precipitation: 0,
            time: '12:00',
          },
        });
      if (url.hostname === 'ha.example')
        return Response.json([[{ last_changed: '09:00', state: '47' }]]);
      return new Response('ok');
    });
    vi.stubGlobal('fetch', request);
    try {
      const [weather, home, webhook] = sources;
      const args = {
        credential: 'local-only',
        fields: ['https://ha.example', 'sensor.soil', '24'],
      };
      expect((await home.invoke('read', args, signal)).text).toContain('09:00 · 47');
      const [url, init] = request.mock.calls[0];
      expect(url.searchParams.get('filter_entity_id')).toBe('sensor.soil');
      expect(init.headers).toEqual({ Authorization: 'Bearer local-only' });
      expect((await weather.invoke('read', { fields: ['50', '35'] }, signal)).text).toContain(
        '25 °C',
      );
      await webhook.invoke(
        'project',
        { fields: ['https://workflow.example/path'], text: 'approved', uuid: '123' },
        signal,
      );
      expect(JSON.parse(String(request.mock.calls[2][1].body))).toEqual({
        text: 'approved',
        requestId: '123',
      });
      expect(JSON.stringify(request.mock.calls.slice(1))).not.toContain('local-only');
      await expect(
        home.invoke(
          'read',
          { ...args, fields: ['https://ha.example', 'switch.pump', '0'] },
          signal,
        ),
      ).rejects.toThrow('sensor');
      expect(request).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('отключает адаптеры и не даёт обращаться к незащищённым удалённым источникам', async () => {
    registerPlugin(workToolsPlugin);
    expect(getRegisteredIntegrations()).toContain(sources[0]);
    setPluginEnabled(workToolsPlugin.id, false);
    expect(getRegisteredIntegrations()).not.toContain(sources[0]);
    setPluginEnabled(workToolsPlugin.id, true);
    await expect(
      sources[2].invoke(
        'project',
        { fields: ['http://example.com'] },
        new AbortController().signal,
      ),
    ).rejects.toThrow('HTTPS');
  });
});
