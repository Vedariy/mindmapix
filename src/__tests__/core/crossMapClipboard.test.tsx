// SPDX-License-Identifier: MIT

import { act } from 'react';
import ReactDOM from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MindMapCanvas } from '../../components/canvas/MindMapCanvas';
import { createEmptyMapDocument } from '../../core/model/document';
import { markdownSource } from '../../core/model/markdownNote';
import { extractSubtreePacket } from '../../core/model/subtreeTransfer';
import { createEditorStore } from '../../core/store/editorStore';
import {
  SUBTREE_TRANSFER_MIME,
  clearCrossMapClipboardForTests,
  readSubtreeFromCrossMapClipboard,
  writeSubtreeToCrossMapClipboard,
} from '../../io/storage/crossMapClipboard';
import { getCachedAssetBytes, mapRepository } from '../../io/storage/mapRepository';
import { registerBuiltinPlugins } from '../../plugins';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeClipboardEvent(type: 'copy' | 'cut' | 'paste', initial?: Record<string, string>) {
  const store = new Map<string, string>(Object.entries(initial ?? {}));
  const clipboardData = {
    files: [],
    items: [],
    types: Array.from(store.keys()),
    getData: (mime: string) => store.get(mime) ?? '',
    setData: (mime: string, val: string) => {
      store.set(mime, val);
      clipboardData.types = Array.from(store.keys());
    },
  };
  const evt = new Event(type, { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(evt, 'clipboardData', { value: clipboardData });
  return { evt, store };
}

describe('Cross-Map Clipboard (Cmd/Ctrl+C/X -> Cmd/Ctrl+V, asset sync, external text guard, Vault RAM isolation)', () => {
  let container: HTMLDivElement;
  let root: ReactDOM.Root;

  beforeEach(() => {
    registerBuiltinPlugins();
    clearCrossMapClipboardForTests();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = ReactDOM.createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    clearCrossMapClipboardForTests();
  });

  it('copies and cuts subtrees with binary assets across two maps via MindMapCanvas and ignores stale packet when external text is copied', async () => {
    const mapA = createEmptyMapDocument('Карта А');
    const editorA = createEditorStore(mapA);
    const ideaId = editorA.addChildNode(mapA.rootIds[0]!, 'organic', {
      text: 'Идея переноса',
      startEdit: false,
    })!;
    editorA.setMarkdownNote(ideaId, 'Заметка идеи');
    const subId = editorA.addChildNode(ideaId, 'organic', {
      text: 'Деталь 1',
      startEdit: false,
    })!;
    expect(subId).toBeTruthy();

    const assetBytes = new TextEncoder().encode('# Вложение');
    await mapRepository.saveSingleAsset(mapA.id, 'asset-cross-1', assetBytes, 'text/markdown');
    editorA.attachFileToNode(ideaId, {
      id: 'asset-cross-1',
      mimeType: 'text/markdown',
      byteSize: assetBytes.byteLength,
      originalName: 'doc.md',
    });
    await mapRepository.saveMap(editorA.store.state.doc, { 'asset-cross-1': assetBytes });

    // 1. Вырезаем (Cut) ветку на Карте А
    editorA.selectNode(ideaId);
    await act(async () => {
      root.render(
        <MindMapCanvas editor={editorA} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });

    const { evt: cutEvt, store: clipStore } = makeClipboardEvent('cut');
    await act(async () => {
      window.dispatchEvent(cutEvt);
    });
    expect(clipStore.get('text/plain')).toContain('- Идея переноса');
    expect(clipStore.get(SUBTREE_TRANSFER_MIME)).toBeTruthy();
    // До момента реальной вставки ветка на Карте А ещё цела (неразрушающий Cut)
    expect(editorA.store.state.doc.nodes[ideaId]).toBeDefined();

    // 2. Переходим на Карту Б и вставляем по системному text/plain fingerprint (даже без custom MIME!)
    const mapB = createEmptyMapDocument('Карта Б');
    const editorB = createEditorStore(mapB);
    const rootB = mapB.rootIds[0]!;
    editorB.selectNode(rootB);

    await act(async () => {
      root.render(
        <MindMapCanvas editor={editorB} spacePressed={false} onOpenInspectorTab={() => {}} />,
      );
    });

    const { evt: pasteEvt } = makeClipboardEvent('paste', {
      'text/plain': clipStore.get('text/plain')!,
    });
    await act(async () => {
      window.dispatchEvent(pasteEvt);
      await new Promise((r) => setTimeout(r, 60));
    });

    const kidsB = editorB.store.state.doc.nodes[rootB]!.childrenIds;
    expect(kidsB).toHaveLength(1);
    const pastedBranch = editorB.store.state.doc.nodes[kidsB[0]!]!;
    expect(pastedBranch.text).toBe('Идея переноса');
    expect(markdownSource(pastedBranch.attachments.notesHtml)).toBe('Заметка идеи');
    expect(pastedBranch.childrenIds).toHaveLength(1);
    expect(getCachedAssetBytes(mapB.id, 'asset-cross-1')?.bytes.byteLength).toBe(
      assetBytes.byteLength,
    );

    // Исходная Карта А в хранилище очистилась от перемещённой ветки
    const reloadedA = await mapRepository.loadMapWithAssets(mapA.id);
    expect(reloadedA?.document.nodes[ideaId]).toBeUndefined();

    // 3. Если пользователь скопировал свежий внешний текст в другой программе — старый пакет НЕ перехватывается
    const { evt: externalPaste } = makeClipboardEvent('paste', {
      'text/plain': 'Внешняя строка из браузера',
    });
    expect(readSubtreeFromCrossMapClipboard(externalPaste.clipboardData)).toBeNull();
  });

  it('isolates Safe Mode (Vault RAM) packets strictly in memory with zero localStorage writes', () => {
    const safeDoc = createEmptyMapDocument('Секретная карта');
    const editor = createEditorStore(safeDoc);
    const n1 = editor.addChildNode(safeDoc.rootIds[0]!, 'organic', {
      text: 'TOP_SECRET_BRANCH',
      startEdit: false,
    })!;
    const packet = extractSubtreePacket(editor.store.state.doc, [n1])!;

    writeSubtreeToCrossMapClipboard(packet, { safeMode: true });
    expect(localStorage.getItem('mindmapix:subtree-clipboard:v1')).toBeNull();
  });
});
