// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest';
import { createEmptyMapDocument } from '../../core/model/document';
import { createEditorStore } from '../../core/store/editorStore';
import { cacheDocumentTextExcerptInRam, clearDocumentTextCacheForMap } from '../../core/store/documentTextCache';
import { converseLocalCoThinkerField, serializeCompactLocalContext } from '../../plugins/local-cothinker/localLlmClient';

const policy = { scope: 'focus-subtree' as const, includeNotes: true, includeDocuments: true };
function sample(size: number) {
  const editor = createEditorStore(createEmptyMapDocument('Root'));
  const root = editor.store.state.doc.rootIds[0];
  const child = (id: string, text: string) =>
    editor.addChildNode(id, 'organic', { text, startEdit: false })!;
  const parent = child(root, 'Parent');
  const leaf = child(parent, 'Selected leaf');
  const sibling = child(root, 'OUTSIDE');
  child(sibling, 'OUTSIDE child');
  const doc = structuredClone(editor.store.state.doc);
  for (let i = 5; i < size; i++) {
    const id = 'extra-' + i;
    doc.nodes[id] = { ...doc.nodes[leaf], id, text: 'OUTSIDE', parentId: sibling };
    doc.nodes[sibling].childrenIds.push(id);
  }
  return { doc, root, parent, leaf, sibling };
}

describe('Только ветвь', () => {
  it.each([5, 80])('keeps only the path to a leaf on a %i-node map', size => {
    const { doc, leaf, parent, root, sibling } = sample(size);
    const ids = (...focus: string[]) => serializeCompactLocalContext(doc, focus, policy).nodes.map(n => n.id);
    expect(ids(leaf)).toEqual([leaf, parent, root]);
    expect(new Set(ids(parent))).toEqual(new Set([leaf, parent, root]));
    expect(ids(parent, sibling)).toHaveLength(Math.min(40, size));
    expect(ids(leaf, root)).toHaveLength(Math.min(40, size));
    expect(() => ids('missing')).toThrow();
    expect(serializeCompactLocalContext(doc, [leaf]).nodes).toHaveLength(size);
  });

  it('omits unrelated roots, cached files, open documents and earlier turns from the request', async () => {
    const { doc, leaf, sibling } = sample(5);
    doc.rootIds.unshift(sibling);
    doc.nodes[sibling].parentId = null;
    doc.nodes[doc.rootIds[1]].childrenIds = doc.nodes[doc.rootIds[1]].childrenIds.filter(id => id !== sibling);
    doc.meta.title = 'OUTSIDE title';
    for (const id of [leaf, sibling]) {
      doc.nodes[id].attachments.attachedFiles = [{
        id, assetId: id, name: id + '.md', mimeType: 'text/markdown', byteSize: 10,
      }];
      cacheDocumentTextExcerptInRam({ mapId: doc.id, assetId: id, plainText: id === leaf ? 'allowed file' : 'OUTSIDE file' });
    }
    let body = '';
    try {
      await converseLocalCoThinkerField({
        doc, focusNodeIds: [leaf], contextPolicy: policy, archetype: 'synthesizer',
        activeDocument: { ownerNodeId: sibling, assetId: sibling, fileName: 'old.md', textExcerpt: 'OUTSIDE split' },
        messages: [{ role: 'assistant', content: 'OUTSIDE history' }, { role: 'user', content: 'current question' }],
      }, { enabled: true, preset: 'ollama', baseUrl: 'http://localhost:11434', model: 'test' }, async (_, init) => {
        body = String(init?.body);
        return Response.json({ choices: [{ message: { content: '{"replyText":"ok"}' } }] });
      });
      expect(body).not.toContain('OUTSIDE');
      expect(body).toContain('allowed file');
      expect(body).toContain('current question');
    } finally {
      clearDocumentTextCacheForMap(doc.id);
    }
  });
});
