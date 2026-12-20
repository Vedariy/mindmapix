import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createEmptyMapDocument, createFreeNode, createChildNode } from '../../core/model/document';
import { createSubmapFromNode } from '../../core/model/submap';
import {
  captureHead,
  alternateHeads,
  missingExcerpts,
  removeExcerpts,
  editSpace,
  enclose,
  member,
  moveMembers,
  nodeIds,
  place,
  readSpace,
  remapThoughtLinks,
  revision,
  separate,
  sweepSpace,
  synthesize,
  THOUGHT_SPACE,
} from '../../core/model/thoughtSpace';
import { createEditorStore } from '../../core/store/editorStore';
import { decodeOmxArchive, encodeOmxArchive } from '../../io/omx/omxCodec';
import {
  encodeWorkspaceBackup,
  restoreWorkspaceBackupToRepository,
} from '../../io/omx/workspaceBackupCodec';
import { mapRepository } from '../../io/storage/mapRepository';
import { nearby } from '../../plugins/thought-space/scene';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';
import { registerBuiltinPlugins } from '../../plugins';
import { exportDocumentToMarkdown } from '../../plugins/markdown-export';
import { bindYDocToEditorStore } from '../../plugins/p2p-collab/yjsBridge';
import {
  CollabSessionManager,
  type CustomTransportFactory,
} from '../../plugins/p2p-collab/collabSession';
import { InMemoryLoopbackHub } from '../../plugins/p2p-collab/p2pTransport';

function sample() {
  const doc = createEmptyMapDocument('Качества');
  ['Открытость', 'Анализ', 'Тишина', 'Ресурс', 'Цена'].forEach((text, i) => {
    const node = createFreeNode({
      doc,
      id: String(i),
      x: 150 * i,
      y: 60,
      text,
      presentation: 'sticky-note',
    });
    doc.nodes[node.id] = node;
  });
  const members = ['0', '1', '2'].map((k) => member(doc, k));
  const id = enclose(doc, members),
    s = editSpace(doc);
  const revisionId = s.contours[id].headRevisionId;
  const p = place(s, { revisionId, contextRefs: ['3', '4'], note: 'общее' }, { x: 0, y: -300 });
  return { doc, members, id, s, revisionId, p };
}

describe('Пространство становления мысли', () => {
  it('keeps the tree intact and an unnamed whole after explicit regrouping', () => {
    const { doc, id, s, members, revisionId } = sample();
    const nodes = structuredClone(doc.nodes);
    enclose(doc, members.slice(0, 2), id);
    sweepSpace(s);
    expect(s.revisions[revisionId].members).toHaveLength(3);
    expect(s.revisions[s.contours[id].headRevisionId].members).toHaveLength(2);
    expect(doc.nodes).toEqual(nodes);
    expect(s.contours[id].title).toBeUndefined();
  });
  it('allows overlap and nesting but not cyclic containment', () => {
    const { doc, id, s, members } = sample();
    const nested = enclose(doc, [members[2], { kind: 'contour', id, label: '' }]);
    expect(new Set(nodeIds(s, s.revisions[s.contours[nested].headRevisionId]))).toEqual(
      new Set(['0', '1', '2']),
    );
    expect(() =>
      enclose(doc, [members[0], { kind: 'contour', id: nested, label: '' }], id),
    ).toThrow(/сам себя/);
  });
  it('accepts only explicit relationships with both endpoints included', () => {
    const { doc, id, members, s } = sample();
    doc.relationships = [
      { id: 'r', sourceNodeId: '0', targetNodeId: '2', label: 'влияет', color: '#111' },
    ];
    const rel = { id: 'r', kind: 'relationship' as const, label: '' };
    const old = s.contours[id].headRevisionId;
    expect(() => enclose(doc, [members[0], rel], id)).toThrow(/оба конца/);
    expect(s.contours[id].headRevisionId).toBe(old);
    enclose(doc, [...members, rel], id);
    expect(s.revisions[s.contours[id].headRevisionId].members[3].label).toBe('влияет');
  });
  it('rejects partial movement without touching any member', () => {
    const { doc, s, revisionId } = sample();
    doc.nodes['1'].locked = true;
    expect(() => moveMembers(doc, s.revisions[revisionId], { x: 3, y: 4 })).toThrow();
    expect(doc.nodes['0'].geometry.x).toBe(0);
    doc.nodes['1'].locked = false;
    moveMembers(doc, s.revisions[revisionId], { x: 3, y: 4 });
    expect(doc.nodes['1'].geometry.x).toBe(153);
  });
  it('treats equal neighbours equally and filters distant and selected objects', () => {
    const rects = new Map(
      [-100, 100, 0, 200].map((x) => [
        String(x),
        { minX: x - 10, maxX: x + 10, minY: -5, maxY: 5 },
      ]),
    );
    expect(nearby(rects, new Set(['0']), { x: 0, y: 0 }, 1).map((h) => h.distance)).toEqual([
      90, 90,
    ]);
    expect(nearby(rects, new Set(['0']), { x: 0, y: 0 }, 2)).toEqual([]);
  });
  it('replaces one appearance with two in a single reversible step', () => {
    const { doc, p } = sample(),
      editor = createEditorStore(doc);
    editor.applyDocMutation('Сравнить', (d) => {
      separate(editSpace(d), p.id, p.contextRefs, false);
    });
    const states = () => Object.values(readSpace(editor.store.state.doc)!.placements);
    expect(states().map((q) => q.contextRefs)).toEqual([['3'], ['4']]);
    expect(states()[0].derivedFrom?.note).toEqual('общее');
    editor.undo();
    expect(states()).toEqual([p]);
    editor.redo();
    expect(states()).toHaveLength(2);
  });
  it('keeps distinct readings, a nameless node and origin through OMX and removal', () => {
    const { doc, s, id, p } = sample();
    const pair = separate(s, p.id, p.contextRefs, false);
    pair[0].note = 'нюансы';
    const result = synthesize(doc, pair, { x: 400, y: 0 }, '');
    delete s.placements[pair[0].id];
    delete s.contours[id];
    delete doc.nodes['0'];
    sweepSpace(s);
    const saved = decodeOmxArchive(encodeOmxArchive(doc, {})).document;
    expect(saved.nodes[result].text).toBe('');
    expect(saved.nodes[result].content?.type).toBe('plugin:thought');
    const copy = readSpace(saved)!;
    expect(copy.origins[result].inputs.map((x) => x.note)).toEqual(['нюансы', undefined]);
    expect(copy.revisions[p.revisionId].members[0].label).toBe('Открытость');
    expect(copy).toEqual(s);
  });
  it('exports projections as text with escaped markup and includes their extents', () => {
    registerBuiltinPlugins();
    const { doc, p } = sample();
    p.note = '<foreignObject>';
    p.position.x = -2000;
    const svg = renderStandaloneSvg(doc);
    expect(svg).toContain('&lt;foreignObject&gt;');
    expect(svg).toContain('translate(-2000 -300)');
    expect(exportDocumentToMarkdown(doc)).toContain('Проекция «Ресурс + Цена»');
  });
  it('rewrites only included maps and detaches links to excluded ones', () => {
    const { doc, s, revisionId } = sample();
    s.revisions[revisionId].sourceMapId = 'external';
    const other = revision(s, [member(doc, '0')]);
    other.sourceMapId = 'old';
    remapThoughtLinks(doc, new Map([['old', 'restored']]));
    expect(other.sourceMapId).toBe('restored');
    expect(s.revisions[revisionId].detached).toBe(true);
    expect(s.revisions[revisionId].sourceMapId).toBeUndefined();
  });
  it('refreshes a changed original exactly once while keeping the prior reading', () => {
    const { doc, id, s, p, revisionId } = sample();
    doc.nodes['1'].text = 'Новая подпись';
    const fresh = captureHead(doc, s, id);
    expect(fresh.id).not.toBe(revisionId);
    expect(fresh.members[1].label).toBe('Новая подпись');
    expect(captureHead(doc, s, id).id).toBe(fresh.id);
    expect(s.revisions[p.revisionId].members[1].label).toBe('Анализ');
    expect(alternateHeads(s)).toHaveLength(0);
  });
  it('can cancel deletion or explicitly clear the missing original and nested summaries', () => {
    const { doc, id, p } = sample();
    enclose(doc, [member(doc, '2'), { id, kind: 'contour', label: '' }]);
    let allow = false;
    const editor = createEditorStore(doc, () => allow);
    editor.deleteNode('0');
    expect(editor.store.state.doc.nodes['0']).toBeDefined();
    allow = true;
    editor.deleteNode('0');
    const after = editor.store.state.doc;
    expect(missingExcerpts(after, readSpace(after)!)).toEqual([
      { id: '0', labels: ['Открытость'] },
    ]);
    editor.applyDocMutation('Убрать выдержки', (d) => removeExcerpts(d, editSpace(d), '0'));
    const cleared = readSpace(editor.store.state.doc)!;
    expect(JSON.stringify(cleared)).not.toContain('Открытость');
    expect(cleared.placements[p.id].note).toBe('общее');
    editor.undo();
    expect(readSpace(editor.store.state.doc)).toEqual(readSpace(after));
  });
  it('forgets provenance with a deleted result and restores it with undo', () => {
    const { doc, p } = sample();
    const result = synthesize(doc, [{ ...p, placementId: p.id }], { x: 0, y: 0 }, 'Условия');
    const editor = createEditorStore(doc);
    editor.deleteNode(result);
    expect(readSpace(editor.store.state.doc)?.origins[result]).toBeUndefined();
    editor.undo();
    expect(readSpace(editor.store.state.doc)?.origins[result].inputs[0].placementId).toBe(p.id);
  });
  it('restores a pair of maps with colliding IDs and does not rebind partial restores', async () => {
    const { doc, s, revisionId } = sample();
    const source = createEmptyMapDocument('Карта-источник');
    s.revisions[revisionId].sourceMapId = source.id;
    s.revisions[revisionId].sourceNodeId = source.rootIds[0];
    await mapRepository.saveMap(source);
    await mapRepository.saveMap(doc);
    const restore = async (both: boolean) => {
      const bytes = encodeWorkspaceBackup({
        scope: 'library',
        workspaces: [],
        maps: (both ? [doc, source] : [doc]).map((document) => ({ document, assetBlobs: {} })),
      });
      const result = await restoreWorkspaceBackupToRepository(bytes, 'copy');
      expect(result.firstMapId).not.toEqual(doc.id);
      const bundle = await mapRepository.loadMapWithAssets(result.firstMapId!);
      return readSpace(bundle!.document)!.revisions[revisionId];
    };
    const full = await restore(true);
    expect(full.sourceMapId).toBeTruthy();
    expect(full.sourceMapId).not.toEqual(source.id);
    const restored = await mapRepository.loadMapWithAssets(full.sourceMapId!);
    expect(restored?.document.nodes[full.sourceNodeId!]).toBeDefined();
    const partial = await restore(false);
    expect(partial.sourceMapId).toBeUndefined();
    expect(partial.detached).toBe(true);
  });
  it('detaches external addresses when importing a single archive into a new library', () => {
    const { doc, s, revisionId } = sample();
    s.revisions[revisionId].sourceMapId = 'another-library';
    for (const bytes of [
      encodeOmxArchive(doc, {}),
      new TextEncoder().encode(JSON.stringify(doc)),
    ]) {
      const saved = decodeOmxArchive(bytes, true).document;
      const r = readSpace(saved)!.revisions[revisionId];
      expect(r.sourceMapId).toBeUndefined();
      expect(r.detached).toBe(true);
    }
  });
  it('remaps complete submap readings and excludes those reaching outside the branch', () => {
    const { doc, s } = sample();
    const add = (id: string, parentId: string, x: number) => {
      const child = createChildNode({ doc, id, parentId, kind: 'box', text: id, x, y: 5 });
      doc.nodes[id] = child;
      doc.nodes[parentId].childrenIds.push(id);
      return member(doc, id);
    };
    const central = add('a', doc.rootIds[0], 230);
    const inside = enclose(doc, [central, add('b', 'a', 290)]);
    const partial = enclose(doc, [central, member(doc, '1')]);
    const reading = place(
      s,
      { revisionId: s.contours[inside].headRevisionId, contextRefs: ['a'] },
      { x: 360, y: 115 },
    );
    const copy = createSubmapFromNode({ sourceDoc: doc, nodeId: 'a' }).document;
    const sub = readSpace(copy)!;
    expect(sub.contours[partial]).toBeUndefined();
    expect(Object.keys(sub.contours)).toEqual([inside]);
    expect(sub.placements[reading.id].contextRefs).toEqual(copy.rootIds);
    expect(sub.placements[reading.id].position).toEqual({ x: 130, y: 110 });
    expect(sub.revisions[reading.revisionId].members.every((m) => !!copy.nodes[m.id])).toBe(true);
    expect(JSON.stringify(sub)).not.toContain('Анализ');
  });
  it('preserves unknown formats and rejects mutations of them', () => {
    const { doc } = sample();
    doc.pluginData![THOUGHT_SPACE] = { version: 42, future: 'x' };
    expect(readSpace(doc)).toBeUndefined();
    expect(() => editSpace(doc)).toThrow();
    expect(decodeOmxArchive(encodeOmxArchive(doc, {})).document.pluginData).toEqual(doc.pluginData);
  });
  it('negotiates support and synchronizes readings over a collaboration session', async () => {
    const { doc, p } = sample();
    const one = createEditorStore(doc),
      two = createEditorStore();
    const hub = new InMemoryLoopbackHub();
    const transportFactory: CustomTransportFactory = async ({ creds, localPeerId, handlers }) =>
      hub.join(creds.roomId, localPeerId, handlers);
    const host = new CollabSessionManager({ mapId: doc.id, editor: one, transportFactory });
    const guest = new CollabSessionManager({
      mapId: two.store.state.doc.id,
      editor: two,
      transportFactory,
    });
    try {
      const creds = await host.startSession({ hasLocalMap: true, role: 'owner' });
      await guest.startSession({ creds, hasLocalMap: false, role: 'editor' });
      expect(host.store.state.peers[0]?.thoughtSpaceVersion).toBe(1);
      expect(guest.store.state.peers[0]?.thoughtSpaceVersion).toBe(1);
      expect(readSpace(two.store.state.doc)?.placements[p.id]).toEqual(p);
      two.applyDocMutation('Сравнить', (d) => {
        separate(editSpace(d), p.id, p.contextRefs, false);
      });
      expect(Object.values(readSpace(one.store.state.doc)!.placements)).toHaveLength(2);
      two.undo();
      expect(Object.values(readSpace(one.store.state.doc)!.placements)).toEqual([p]);
    } finally {
      host.stopSession();
      guest.stopSession();
    }
  });
  it('merges independent peer changes, keeps concurrent compositions and undoes only own edit', () => {
    const { doc, s, p, id, members } = sample();
    const [left, right] = separate(s, p.id, p.contextRefs, false);
    const a = new Y.Doc(),
      b = new Y.Doc();
    const one = createEditorStore(doc),
      two = createEditorStore(structuredClone(doc));
    const bindA = bindYDocToEditorStore({
      editor: one,
      ydoc: a,
      mapId: doc.id,
      seedFromEditorIfEmpty: true,
    });
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const bindB = bindYDocToEditorStore({
      editor: two,
      ydoc: b,
      mapId: doc.id,
      seedFromEditorIfEmpty: false,
    });
    function sync() {
      Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
      Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    }
    one.applyDocMutation('left', (d) => {
      editSpace(d).placements[left.id].note = 'L';
    });
    two.applyDocMutation('right', (d) => {
      editSpace(d).placements[right.id].note = 'R';
    });
    sync();
    const state = () => readSpace(one.store.state.doc)!;
    expect(state().placements[left.id].note).toBe('L');
    expect(state().placements[right.id].note).toBe('R');
    one.undo();
    sync();
    expect(state().placements[left.id].note).toBeUndefined();
    expect(state().placements[right.id].note).toBe('R');
    one.applyDocMutation('A', (d) => {
      enclose(d, members.slice(0, 2), id);
    });
    two.applyDocMutation('B', (d) => {
      enclose(d, members.slice(1), id);
    });
    sync();
    expect(Object.values(state().revisions).filter((r) => r.previousId)).toHaveLength(2);
    expect(readSpace(two.store.state.doc)).toEqual(state());
    const merged = structuredClone(state());
    sweepSpace(merged);
    expect(alternateHeads(merged)).toHaveLength(1);
    bindA.destroy();
    bindB.destroy();
    a.destroy();
    b.destroy();
  });
});
