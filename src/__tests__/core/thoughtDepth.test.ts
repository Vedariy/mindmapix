import { describe, expect, it } from 'vitest';
import {
  createEmptyMapDocument,
  createChildNode,
  createFreeNode,
  getVisibleNodeIds,
} from '../../core/model/document';
import { createEditorStore } from '../../core/store/editorStore';
import { resolveCanvasFolds } from '../../core/model/canvasFolds';
import {
  editSpace,
  member,
  readSpace,
  revision,
  enclose,
  place,
  THOUGHT_SPACE,
} from '../../core/model/thoughtSpace';
import {
  compositionGroups,
  compositionParts,
  foldRevision,
  depthViews,
  viewEdges,
  insertMapNode,
  wholeMap,
  addInterpretation,
} from '../../core/model/thoughtDepth';
import { createSubmapFromNode } from '../../core/model/submap';
import { decodeOmxArchive, encodeOmxArchive } from '../../io/omx/omxCodec';
import { mapRepository } from '../../io/storage/mapRepository';
import {
  prepareWorkspaceBackup,
  packWorkspaceBackup,
  restoreWorkspaceBackupToRepository,
} from '../../io/omx/workspaceBackupCodec';
import { scene, bounds } from '../../plugins/thought-space/scene';

function sample() {
  const doc = createEmptyMapDocument('Карта');
  const root = doc.rootIds[0];
  for (const [i, id] of ['a', 'b', 'c'].entries()) {
    const n = createChildNode({
      doc,
      id,
      parentId: root,
      kind: 'box',
      x: 80,
      y: i * 145,
      text: id,
    });
    doc.nodes[id] = n;
    doc.nodes[root].childrenIds.push(id);
  }
  doc.relationships = [
    { id: 'r1', sourceNodeId: 'a', targetNodeId: 'b', color: '#887', label: 'влияет' },
    { id: 'r2', sourceNodeId: 'c', targetNodeId: 'a', color: '#888', label: 'условие' },
  ];
  const c = enclose(doc, [member(doc, 'a'), member(doc, 'b')]);
  const rev = editSpace(doc).contours[c].headRevisionId;
  return { doc, root, c, rev };
}
const at = { x: -200, y: 50 };
const hidden = (
  doc: ReturnType<typeof createEmptyMapDocument>,
  expanded: string[] = [],
  protectedIds: string[] = [],
) =>
  resolveCanvasFolds(
    compositionGroups(doc),
    getVisibleNodeIds(doc),
    new Set(expanded),
    protectedIds,
  );

describe('Смысловая глубина', () => {
  it('preserves node identities, coordinates, branch topology and directed external edges through a fold', () => {
    const { doc, rev, root } = sample();
    const original = structuredClone(doc);
    const id = foldRevision(doc, rev, at, 'Доверие');
    expect(hidden(doc)).toEqual(
      new Map([
        ['a', id],
        ['b', id],
      ]),
    );
    expect(hidden(doc, [id]).size).toBe(0);
    expect(hidden(doc, [], ['a']).has('a')).toBe(false);
    const [v] = depthViews(doc, id);
    expect(v.parts.map((p) => p.id)).toEqual(['a', 'b']);
    const edges = viewEdges(doc, v.parts, id);
    expect(edges.inner).toEqual([{ from: 'a', to: 'b', kind: 'relation', label: 'влияет' }]);
    expect(edges.outside).toContainEqual({
      from: 'c',
      to: 'a',
      kind: 'relation',
      label: 'условие',
    });
    expect(edges.outside).toContainEqual({ from: root, to: 'b', kind: 'branch', label: '' });
    expect(doc.nodes).toMatchObject(original.nodes);
    expect(doc.relationships).toEqual(original.relationships);
  });
  it('folds as one undo step and restores all sources when the representative is deleted', () => {
    const { doc, rev } = sample();
    const editor = createEditorStore(doc);
    let id = '';
    editor.applyDocMutation('Свернуть', (d) => {
      id = foldRevision(d, rev, at, '');
    });
    const current = () => editor.store.state.doc;
    expect(current().nodes[id].text).toBe('');
    expect(hidden(current()).size).toBe(2);
    editor.undo();
    expect(current().nodes[id]).toBeUndefined();
    expect(hidden(current()).size).toBe(0);
    editor.redo();
    expect(hidden(current()).size).toBe(2);
    editor.deleteNode(id);
    expect(hidden(current()).size).toBe(0);
    expect(current().nodes.a).toBeDefined();
  });
  it('keeps a projection separate from its source when nested with other notes', () => {
    const { doc, rev } = sample();
    const s = editSpace(doc);
    const p = place(s, { revisionId: rev, contextRefs: ['c'] }, at);
    const next = enclose(doc, [{ kind: 'placement', id: p.id, label: '' }, member(doc, 'c')]);
    const r = s.revisions[s.contours[next].headRevisionId];
    expect(compositionParts(s, r).map((m) => m.id)).toEqual([p.id, 'c']);
    const fold = foldRevision(doc, r.id, at, 'Группа');
    expect(hidden(doc).get(p.id)).toBe(fold);
    expect(hidden(doc).has('a')).toBe(false);
    expect(scene(doc, s, bounds(doc), hidden(doc)).placements).toHaveLength(0);
  });
  it('resolves nested nodes, ambiguous overlaps and malformed cycles without losing access', () => {
    const { doc, rev } = sample();
    const inner = foldRevision(doc, rev, at, 'А');
    const r = revision(editSpace(doc), [member(doc, inner), member(doc, 'c')]);
    const outer = foldRevision(doc, r.id, { x: 290, y: 0 }, 'Б');
    expect(hidden(doc).get('a')).toBe(outer);
    expect(hidden(doc, [outer]).get('a')).toBe(inner);
    expect(hidden(doc, [inner]).get('a')).toBe(outer);
    expect(hidden(doc, [inner, outer]).size).toBe(0);
    const other = foldRevision(doc, rev, { x: 90, y: 0 }, 'В');
    expect(hidden(doc).has('a')).toBe(false);
    expect(hidden(doc, [other]).get('b')).toBe(outer);
    const cycle = new Map([
      ['a', ['b']],
      ['b', ['a']],
    ]);
    expect(resolveCanvasFolds(cycle, ['a', 'b'], new Set(), []).size).toBe(0);
  });
  it('round trips multiple independent views, a branch and the old caption through OMX', () => {
    const { doc, rev } = sample();
    const id = foldRevision(doc, rev, at, 'Качества');
    addInterpretation(doc, id, [member(doc, 'b'), member(doc, 'c')], 'Иначе');
    addInterpretation(doc, id, [member(doc, 'a'), member(doc, 'c')], 'Альтернатива');
    doc.nodes.a.text = 'новое a';
    const editor = createEditorStore(doc);
    const before = editor.store.state;
    editor.addChildNode(id, 'box', { text: 'Аспект', keepCanvasFocus: true });
    expect(editor.store.state.selectedNodeIds).toEqual(before.selectedNodeIds);
    expect(editor.store.state.doc.viewport).toEqual(before.doc.viewport);
    const copy = decodeOmxArchive(encodeOmxArchive(editor.store.state.doc, {}), true).document;
    const views = depthViews(copy, id);
    expect(views.map((v) => v.title)).toEqual(['Состав', 'Иначе', 'Альтернатива', 'Ветви']);
    expect(views[0].parts[0]).toMatchObject({ label: 'новое a', annotation: 'При сборке — a' });
    expect(views[1].parts.map((p) => p.id)).toEqual(['b', 'c']);
    expect(views[3].parts[0].label).toBe('Аспект');
    expect(hidden(copy).get('b')).toBe(id);
  });
  it('blocks self-inclusion and handles unavailable and incompatible sources without rebinding', () => {
    const { doc, rev } = sample();
    expect(() => addInterpretation(doc, 'a', [member(doc, 'a'), member(doc, 'c')], '')).toThrow();
    const id = foldRevision(doc, rev, at, 'А');
    delete doc.nodes.a;
    expect(depthViews(doc, id)[0].parts[0]).toMatchObject({ label: 'a', unavailable: true });
    expect(() => foldRevision(doc, rev, at, 'Б')).toThrow();
    doc.pluginData![THOUGHT_SPACE] = { version: 99 };
    expect(compositionGroups(doc).size).toBe(0);
  });
  it('remaps interpretation owners in extracted submaps', () => {
    const { doc, root } = sample();
    const view = addInterpretation(doc, 'a', [member(doc, 'b'), member(doc, 'c')], 'Состав А');
    const sub = createSubmapFromNode({ sourceDoc: doc, nodeId: root }).document;
    const owner = readSpace(sub)!.contours[view].revealsNodeId!;
    expect(owner).not.toBe('a');
    expect(sub.nodes[owner].text).toBe('a');
    expect(depthViews(sub, owner)[0].parts.every((p) => !!sub.nodes[p.id])).toBe(true);
  });
  it('stores a reference to a map, detaches an isolated import and preserves included links in a backup', async () => {
    const { doc } = sample();
    const source = createEmptyMapDocument('Раскрытие');
    source.meta.workspaceId = 'outside';
    doc.meta.workspaceId = 'inside';
    const free = createFreeNode({ doc: source, text: 'Пример', x: 0, y: 10 });
    source.nodes[free.id] = free;
    expect(wholeMap(source).parts.map((p) => p.id)).toContain(free.id);
    const id = insertMapNode(doc, { id: source.id, title: 'Раскрытие' }, at);
    expect(() => insertMapNode(doc, { id: doc.id, title: 'Цикл' }, at)).toThrow();
    expect(doc.nodes[id].attachments.linkedMapId).toBe(source.id);
    expect(JSON.stringify(doc)).not.toContain('Пример');
    const single = decodeOmxArchive(encodeOmxArchive(doc, {}), true).document;
    expect(single.nodes[id].attachments.linkedMapId).toBeUndefined();
    await mapRepository.saveMap(doc);
    await mapRepository.saveMap(source);
    const partial = await prepareWorkspaceBackup({ workspaceId: 'inside' });
    expect(partial.maps.some((m) => m.document.id === source.id)).toBe(false);
    const backup = packWorkspaceBackup({
      scope: 'library',
      workspaces: [],
      maps: [doc, source].map((document) => ({ document, assetBlobs: {} })),
    });
    const result = await restoreWorkspaceBackupToRepository(backup.bytes, 'copy');
    const restored = await mapRepository.loadMapWithAssets(result.firstMapId!);
    const link = restored!.document.nodes[id].attachments.linkedMapId;
    expect(link).toBeTruthy();
    expect(link).not.toEqual(source.id);
    const dest = await mapRepository.loadMapWithAssets(link!);
    expect(dest?.document.nodes[free.id]).toBeDefined();
  });
});
