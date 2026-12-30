// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { createEmptyMapDocument } from '../../core/model/document';
import { markdownSource } from '../../core/model/markdownNote';
import {
  extractSubtreePacket,
  graftPacketIntoDocumentInPlace,
  removeMovedNodesFromDocumentInPlace,
} from '../../core/model/subtreeTransfer';
import { createEditorStore } from '../../core/store/editorStore';

describe('SubtreeTransferPacket (extract, graft child/free/note, remap IDs, 1-Undo, lock safety)', () => {
  it('extracts multi-level subtree with MD & HTML notes, files, links, internal relationships, and grafts with remapped IDs in 1 Undo', () => {
    const sourceDoc = createEmptyMapDocument('StreamDonation');
    const srcEditor = createEditorStore(sourceDoc);
    const srcRoot = sourceDoc.rootIds[0]!;

    const branchId = srcEditor.addChildNode(srcRoot, 'organic', {
      text: 'Онбординг',
      startEdit: false,
    })!;
    srcEditor.setMarkdownNote(branchId, '**OAuth-first** без анкеты');
    srcEditor.addLink(branchId, 'https://stream.example.com/auth');
    srcEditor.attachFileToNode(branchId, {
      id: 'asset-spec-1',
      mimeType: 'text/markdown',
      byteSize: 64,
      originalName: 'spec.md',
    });

    const childHtmlId = srcEditor.addChildNode(branchId, 'box', {
      text: 'Прототип экрана',
      startEdit: false,
    })!;
    srcEditor.setHtmlNote(
      childHtmlId,
      '<!DOCTYPE html><html><head><title>Макет</title></head><body><h1>Экран 1</h1></body></html>',
    );

    const childStep2Id = srcEditor.addChildNode(branchId, 'organic', {
      text: 'OBS оверлей',
      startEdit: false,
    })!;
    srcEditor.addRelationship(childHtmlId, childStep2Id);

    const packet = extractSubtreePacket(srcEditor.store.state.doc, [branchId, childHtmlId], {
      includeSubtree: true,
      mode: 'copy',
      recordLineage: true,
    })!;
    expect(packet).not.toBeNull();
    // Дедуплицирован до верхнего предка branchId, включает все 3 узла и 1 связь
    expect(packet.rootOriginalIds).toEqual([branchId]);
    expect(Object.keys(packet.nodes)).toHaveLength(3);
    expect(packet.relationships).toHaveLength(1);
    expect(packet.assets['asset-spec-1']?.originalName).toBe('spec.md');
    expect(packet.markdownPreview).toContain('- Онбординг');
    expect(packet.markdownPreview).toContain('[HTML: Макет]');

    // Прививаем в другую карту как дочернюю ветку за 1 Undo
    const targetDoc = createEmptyMapDocument('Дорожная карта');
    const dstEditor = createEditorStore(targetDoc);
    const dstRoot = targetDoc.rootIds[0]!;

    const grafted = dstEditor.graftSubtreePacket(
      packet,
      { kind: 'child', parentId: dstRoot },
      { recordLineage: true },
    );
    expect(grafted.createdRootIds).toHaveLength(1);
    expect(grafted.allCreatedIds).toHaveLength(3);

    const dstState = dstEditor.store.state.doc;
    const newBranch = dstState.nodes[grafted.createdRootIds[0]!]!;
    expect(newBranch.id).not.toBe(branchId);
    expect(newBranch.text).toBe('Онбординг');
    expect(newBranch.attachments.notesFormat).toBe('markdown');
    expect(markdownSource(newBranch.attachments.notesHtml)).toBe('**OAuth-first** без анкеты');
    expect(newBranch.attachments.links.map((l) => l.url)).toEqual([
      'https://stream.example.com/auth',
    ]);
    expect(newBranch.attachments.attachedFiles?.[0]?.assetId).toBe('asset-spec-1');
    expect(dstState.assets['asset-spec-1']?.originalName).toBe('spec.md');

    const newHtmlChild = dstState.nodes[newBranch.childrenIds[0]!]!;
    expect(newHtmlChild.attachments.notesFormat).toBe('html');
    expect(markdownSource(newHtmlChild.attachments.notesHtml)).toContain('<h1>Экран 1</h1>');

    // Внутренняя связь перемаплена на новые ID
    expect(dstState.relationships).toHaveLength(1);
    expect(dstState.relationships![0]!.sourceNodeId).toBe(newBranch.childrenIds[0]);
    expect(dstState.relationships![0]!.targetNodeId).toBe(newBranch.childrenIds[1]);
    expect(dstState.meta.rootOrigins?.[0]?.sourceMapId).toBe(sourceDoc.id);

    // 1 Undo полностью откатывает прививку
    dstEditor.undo();
    expect(dstEditor.store.state.doc.nodes[dstRoot]!.childrenIds).toHaveLength(0);
    expect(dstEditor.store.state.doc.relationships ?? []).toHaveLength(0);
  });

  it('supports node-only extraction (includeSubtree=false), free placement, note placement, and lock-safe move removal', () => {
    const doc = createEmptyMapDocument('Источник');
    const editor = createEditorStore(doc);
    const rootId = doc.rootIds[0]!;
    const p1 = editor.addChildNode(rootId, 'organic', { text: 'Родитель', startEdit: false })!;
    const c1 = editor.addChildNode(p1, 'organic', { text: 'Ребёнок 1', startEdit: false })!;
    const lockedBranch = editor.addChildNode(rootId, 'organic', {
      text: 'Заблокировано',
      startEdit: false,
    })!;
    editor.toggleLock(lockedBranch);

    const nodeOnlyPacket = extractSubtreePacket(editor.store.state.doc, [p1], {
      includeSubtree: false,
      mode: 'move',
    })!;
    expect(Object.keys(nodeOnlyPacket.nodes)).toHaveLength(1);

    const target = createEmptyMapDocument('Цель');
    const freeGraft = graftPacketIntoDocumentInPlace(target, nodeOnlyPacket, {
      kind: 'free',
      worldPoint: { x: 320, y: 140 },
    });
    expect(freeGraft.createdRootIds).toHaveLength(1);
    expect(target.rootIds).toContain(freeGraft.createdRootIds[0]);

    // Вливание в заметку узла
    graftPacketIntoDocumentInPlace(target, nodeOnlyPacket, {
      kind: 'note',
      targetNodeId: target.rootIds[0]!,
    });
    expect(markdownSource(target.nodes[target.rootIds[0]!]!.attachments.notesHtml)).toContain(
      '- Родитель',
    );

    // При удалении одного узла без поддерева его дети переподвешиваются к родителю, а locked пропускается
    const copyDoc = JSON.parse(JSON.stringify(editor.store.state.doc));
    const removed = removeMovedNodesFromDocumentInPlace(copyDoc, [p1, lockedBranch], {
      includeSubtree: false,
    });
    expect(removed).toEqual({ removedCount: 1, skippedCount: 1 });
    expect(copyDoc.nodes[p1]).toBeUndefined();
    expect(copyDoc.nodes[c1]?.parentId).toBe(rootId);
    expect(copyDoc.nodes[lockedBranch]).toBeDefined();
  });
});
