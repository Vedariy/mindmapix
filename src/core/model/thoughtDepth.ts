// SPDX-License-Identifier: MIT
import { createFreeNode, getEffectiveVisibleChildrenIds, getFreeRootIds } from './document';
import type { MapDocument, Point } from './types';
import { activeParts, projectionNodes, projectionOf } from './projections';
import {
  editSpace,
  enclose,
  readSpace,
  synthesize,
  type Member,
  type Revision,
  type ThoughtSpace,
} from './thoughtSpace';

export function nodeCaption(doc: MapDocument, id: string) {
  const node = doc.nodes[id];
  return node?.text.trim() || node?.fallbackRepresentation?.text || 'Без названия';
}

// A projection is a member in its own right. Folding it never hides its original.
export function compositionParts(space: ThoughtSpace, first: Revision | undefined) {
  const parts = new Map<string, Member>();
  if (!first || first.sourceMapId || first.detached) return [];
  const visited = new Set<string>([first.id]);
  const stack = [...first.members].reverse();
  while (stack.length) {
    const m = stack.pop()!;
    if (m.kind === 'relationship') continue;
    if (m.kind === 'contour') {
      const r = space.revisions[m.revisionId ?? ''];
      if (r && !r.sourceMapId && !r.detached && !visited.has(r.id)) {
        visited.add(r.id);
        for (let i = r.members.length - 1; i >= 0; i--) stack.push(r.members[i]);
      }
    } else if (!parts.has(m.id)) parts.set(m.id, m);
  }
  return [...parts.values()];
}

export function foldRevision(doc: MapDocument, revisionId: string, at: Point, title: string) {
  const s = editSpace(doc);
  const parts = compositionParts(s, s.revisions[revisionId]);
  if (
    parts.length < 2 ||
    parts.some((m) => (m.kind === 'node' ? !doc.nodes[m.id] : !s.placements[m.id]))
  )
    throw Error('Выберите хотя бы две доступные части');
  const id = synthesize(doc, [{ revisionId, contextRefs: [] }], at, title);
  s.origins[id].composition = true;
  return id;
}

export function addInterpretation(
  doc: MapDocument,
  owner: string,
  members: Member[],
  title: string,
) {
  const s = editSpace(doc);
  if (!doc.nodes[owner] || doc.nodes[owner].locked) throw Error('Узел недоступен');
  if (members.some((m) => (m.kind === 'node' ? m.id === owner : m.kind !== 'relationship')))
    throw Error('Выберите другие узлы и связи между ними');
  const id = enclose(doc, members);
  s.contours[id].revealsNodeId = owner;
  if (title.trim()) s.contours[id].title = title.trim();
  return id;
}

export function insertMapNode(doc: MapDocument, source: { id: string; title: string }, at: Point) {
  if (!source.id || source.id === doc.id) throw Error('Выберите другую карту');
  const node = createFreeNode({
    doc,
    ...at,
    text: source.title || 'Карта',
    presentation: 'box',
    boxShape: 'rounded',
    branchColor: '#257a78',
    width: 212,
    height: 64,
    pluginData: { 'thought-space:map': true },
  });
  node.attachments.linkedMapId = source.id;
  node.attachments.linkedMapTitle = source.title;
  doc.nodes[node.id] = node;
  return node.id;
}

export type DepthPart = {
  id: string;
  label: string;
  point: Point;
  unavailable?: boolean;
  annotation?: string;
  isNode: boolean;
};
export type DepthEdge = { from: string; to: string; label: string; kind: 'branch' | 'relation' };
export type DepthView = { key: string; title: string; parts: DepthPart[]; notes: string[] };

export function edgesOf(doc: MapDocument) {
  const edges: DepthEdge[] = [];
  for (const n of Object.values(doc.nodes)) {
    if (n.parentId && doc.nodes[n.parentId])
      edges.push({ from: n.parentId, to: n.id, label: '', kind: 'branch' });
  }
  for (const r of doc.relationships ?? []) {
    if (doc.nodes[r.sourceNodeId] && doc.nodes[r.targetNodeId])
      edges.push({
        from: r.sourceNodeId,
        to: r.targetNodeId,
        label: r.label ?? '',
        kind: 'relation',
      });
  }
  return edges;
}

function part(doc: MapDocument, id: string, saved?: string): DepthPart {
  const n = doc.nodes[id];
  const label = n ? nodeCaption(doc, id) : saved || 'Источник недоступен';
  return {
    id,
    label,
    isNode: true,
    unavailable: !n,
    point: n?.geometry ?? { x: 0, y: 0 },
    annotation: n && saved && saved !== label ? 'При сборке — ' + saved : undefined,
  };
}

export function depthViews(
  doc: MapDocument,
  id: string,
  s = readSpace(doc),
  variants?: Record<string, string>,
): DepthView[] {
  const node = doc.nodes[id];
  if (!node) return [];
  const views: DepthView[] = [];
  const projection = projectionOf(node);
  if (projection) {
    const nodes = projectionNodes(doc, projection);
    for (const [i, reading] of (activeParts(projection).readings ?? []).entries()) {
      const parts = reading.keys.flatMap((key) => {
        const n = nodes.get(key);
        return n ? [part(doc, n.id, n.text)] : [];
      });
      if (parts.length) views.push({ key: 'projection-' + i, title: reading.title, parts, notes: [] });
    }
  }
  if (s) {
    const fromRevision = (revisionId: string): DepthPart[] => {
      const rev = s.revisions[revisionId];
      if (!rev) return [];
      if (rev.sourceMapId || rev.detached)
        return rev.members.map((m, i) => ({
          id: m.id,
          label: m.label || 'Без подписи',
          point: { x: i, y: 0 },
          isNode: false,
          annotation: rev.detached ? 'Карта недоступна' : 'Из другой карты',
        }));
      return compositionParts(s, rev).map((m) => {
        if (m.kind === 'node') return part(doc, m.id, m.label);
        const p = s.placements[m.id];
        return {
          id: m.id,
          label: m.label || 'Проекция',
          point: p?.position ?? { x: 0, y: 0 },
          isNode: false,
          annotation: p?.note || 'Проекция',
          unavailable: !p,
        };
      });
    };
    const origin = s.origins[id];
    if (origin) {
      const inputs = origin.inputs;
      const parts = new Map<string, DepthPart>(),
        notes: string[] = [];
      for (const reading of inputs) {
        for (const p of fromRevision(reading.revisionId)) parts.set(p.id, p);
        const topics = reading.contextRefs.map((k) =>
          doc.nodes[k] ? nodeCaption(doc, k) : 'Тема недоступна',
        );
        const line = [topics.join(' + '), reading.note].filter(Boolean).join(' — ');
        if (line) notes.push(line);
      }
      views.push({
        key: 'origin',
        title: origin.composition ? 'Состав' : 'Основания',
        parts: [...parts.values()],
        notes,
      });
    }
    let count = 0;
    for (const c of Object.values(s.contours)) {
      if (c.revealsNodeId !== id) continue;
      count++;
      views.push({
        key: c.id,
        title: c.title || 'Раскрытие ' + count,
        parts: fromRevision(c.headRevisionId),
        notes: [],
      });
    }
  }
  const children = getEffectiveVisibleChildrenIds(doc, id, { localPreviewByNodeId: variants });
  if (children.length)
    views.push({
      key: 'children',
      title: 'Ветви',
      parts: children.map((k) => part(doc, k)),
      notes: [],
    });
  return views;
}

export function wholeMap(doc: MapDocument): DepthView {
  const ids = [...doc.rootIds, ...getFreeRootIds(doc)];
  return { key: 'map', title: doc.meta.title, parts: ids.map((id) => part(doc, id)), notes: [] };
}

export function viewEdges(doc: MapDocument, parts: DepthPart[], owner?: string) {
  const inside = new Set(parts.filter((p) => p.isNode && !p.unavailable).map((p) => p.id));
  const inner: DepthEdge[] = [],
    outside: DepthEdge[] = [];
  for (const edge of edgesOf(doc)) {
    const a = inside.has(edge.from),
      b = inside.has(edge.to);
    if (a && b) inner.push(edge);
    else if (a !== b && !(edge.kind === 'branch' && edge.from === owner)) outside.push(edge);
  }
  return { inner, outside };
}

export function compositionGroups(doc: MapDocument) {
  const s = readSpace(doc);
  const groups = new Map<string, string[]>();
  if (!s) return groups;
  for (const [id, o] of Object.entries(s.origins)) {
    if (!o.composition || !doc.nodes[id]) continue;
    groups.set(
      id,
      o.inputs.flatMap((i) => compositionParts(s, s.revisions[i.revisionId]).map((p) => p.id)),
    );
  }
  return groups;
}
