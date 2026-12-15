// SPDX-License-Identifier: Apache-2.0
import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { createEmptyMapDocument } from '../../core/model/document';
import { createEditorStore } from '../../core/store/editorStore';
import { ThoughtPanel } from '../../plugins/thought-space';
import {
  commit,
  load,
  provision,
  recoveryCode,
  recover,
} from '../../plugins/thought-space/private/vault';
import {
  writeMapDocumentIntoYDoc,
  materializeMapDocumentFromYDoc,
} from '../../plugins/p2p-collab/yjsBridge';
import { decodeOmxArchive, encodeOmxArchive } from '../../io/omx/omxCodec';
import { decodeWorkspaceBackup, encodeWorkspaceBackup } from '../../io/omx/workspaceBackupCodec';

vi.mock('../../plugins/thought-space/private/passkey', () => ({
  available: () => true,
  authenticate: async () => new Uint8Array(32).fill(41),
}));

it('keeps the private editor outside the map, peers and backups, publishing only an explicit conclusion', async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const d = createEmptyMapDocument('Доверие');
  d.nodes[d.rootIds[0]].attachments.notesHtml = '<p>Общий пример</p>';
  const editor = createEditorStore(d);
  const otherNode = editor.addChildNode(d.rootIds[0], 'box', { text: 'Опыт', startEdit: false })!;
  editor.selectNode(d.rootIds[0]);
  const doc = () => editor.store.state.doc;
  const original = structuredClone(doc());
  const peer = new Y.Doc();
  const code = await recoveryCode();
  const source = await provision(
    { id: 'test', origin: location.origin, prfInput: 'test', publicKey: 'test' },
    new Uint8Array(32).fill(41),
    code,
  );
  const marker = 'PRIVATE-MARKER-5489';
  const click = async (label: string) => {
    const btn = [...document.querySelectorAll('button')].find(
      (n) => n.getAttribute('aria-label') === label || n.textContent?.trim() === label,
    );
    if (!btn) throw Error(label);
    await act(async () => btn.click());
  };
  const wait = async (matches: () => boolean) => {
    for (let i = 0; i < 150 && !matches(); i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
    }
    expect(matches()).toBe(true);
  };
  const input = async (text: string) => {
    const area = document.querySelector('dialog textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        area,
        text,
      );
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const open = async (action = 'Добавить личное раскрытие') => {
    await click('Личное хранилище');
    await wait(() => document.body.textContent!.includes('Открыть с passkey'));
    await click('Открыть с passkey');
    await wait(() => document.body.textContent!.includes(action));
  };
  const checkMap = () => {
    writeMapDocumentIntoYDoc(peer, doc());
    const other = materializeMapDocumentFromYDoc(peer, doc().id);
    const omx = decodeOmxArchive(encodeOmxArchive(doc(), {}), true);
    const zip = decodeWorkspaceBackup(
      encodeWorkspaceBackup({
        scope: 'library',
        workspaces: [],
        maps: [{ document: doc(), assetBlobs: {} }],
      }),
    );
    expect(JSON.stringify([doc(), other, omx, zip])).not.toContain(marker);
  };
  try {
    await commit(undefined, source);
    await act(async () => root.render(<ThoughtPanel editor={editor} doc={doc()} isDark={false} />));
    await open();
    await click('Добавить личное раскрытие');
    await input('first edit');
    await input(marker);
    await wait(() => document.body.textContent!.includes('Сохранено в личном хранилище'));
    const stored = (await load())!;
    expect(stored).not.toContain(marker);
    expect((await recover(stored, code)).entries[0].text).toEqual(marker);
    expect(doc()).toEqual(original);
    checkMap();
    await act(async () => {
      window.dispatchEvent(new Event('mindmapix:present'));
    });
    expect(document.querySelector('.mm-private')).toBeNull();
    await open();
    await act(async () => document.querySelector<HTMLButtonElement>('.mm-private .entry')!.click());
    expect(document.querySelector('textarea')!.value).toEqual(marker);
    await click('Все записи');
    const consent = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    await click('Создать личную копию текста…');
    expect(consent.mock.calls[0][0]).toContain('останутся доступны');
    expect(document.querySelector('textarea')).toBeNull();
    await click('Создать личную копию текста…');
    expect(document.querySelector('textarea')!.value).toContain('Общий пример');
    await wait(() => document.body.textContent!.includes('Сохранено в личном хранилище'));
    await click('Закрыть личное');
    await act(async () => editor.toggleNodeSelection(otherNode));
    await open('Добавить личную связь');
    await click('Добавить личную связь');
    await input(marker);
    await click('Изменить направление');
    await wait(() => document.body.textContent!.includes('Сохранено в личном хранилище'));
    expect((await recover((await load())!, code)).entries[0].nodes).toEqual([
      otherNode,
      d.rootIds[0],
    ]);
    expect(doc()).toEqual(original);
    checkMap();
    await click('Закрыть личное');
    await act(async () => editor.selectNode(d.rootIds[0]));
    await open();
    await click('Создать личный мем');
    await input(marker);
    await wait(() => document.body.textContent!.includes('Сохранено в личном хранилище'));
    expect((await recover((await load())!, code)).entries[0].nodes).toEqual([]);
    expect(doc()).toEqual(original);
    await click('Поделиться выводом…');
    expect(document.querySelector('textarea')!.value).toEqual('');
    await input('Общий вывод');
    await click('Добавить в общую карту');
    expect(Object.values(doc().nodes).map((n) => n.text)).toContain('Общий вывод');
    checkMap();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(document.querySelector('.mm-private')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    peer.destroy();
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
