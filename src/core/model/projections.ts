// SPDX-License-Identifier: MIT
import { createChildNode, createId } from './document';
import { computeNewChildPlacement, resolveTreeOverlapsFromNode } from '../layout/smartLayout';
import type { MapDocument, MindNode } from './types';

// External keys are local to a packet. They must never be interpreted as document IDs.
export type FormKind =
  | 'composition'
  | 'activity'
  | 'document'
  | 'dialogue'
  | 'records'
  | 'series'
  | 'event'
  | 'evidence'
  | 'exchange';
export type Rectangle = {
  x: number;
  y: number;
  width: number;
  height: number;
  fill?: string;
  radius?: number;
  font?: number;
};
export interface Part {
  key: string;
  parent?: string;
  text: string;
  role: string;
  field?: string;
  // Source column index for a measurement, independent of visible labels or missing cells.
  column?: number;
  bounds?: Rectangle;
  definition?: string;
}
export interface Packet {
  kind: FormKind;
  provider: string;
  identity: string;
  revision?: string;
  title: string;
  url?: string;
  limits: string[];
  parts: Part[];
  links?: { from: string; to: string; label: string }[];
  readings?: { title: string; keys: string[] }[];
  interval?: { start: string; end: string };
  // A narrowly selected source fragment, never transport headers or an entire API response.
  excerpt?: string;
}
export interface Projection {
  scope: string;
  original: Packet;
  latest?: Packet;
  // A sliding sensor response should not replace earlier accepted observations.
  series?: Packet;
  received: string;
  accepted: string;
  detached?: boolean;
}
export const PROJECTION = 'mindmapix:projection';
const SLOT = 'mindmapix:part';
// The adapter supplies data, never identity or permissions for accepted material.
const localImport = { pluginId: 'core', origin: 'import' } as const;
export function projectionOf(n?: MindNode) {
  const v = n?.pluginData?.[PROJECTION] as Projection | undefined;
  return v &&
    typeof v.scope === 'string' &&
    typeof v.received === 'string' &&
    typeof v.accepted === 'string' &&
    validPacket(v.original) &&
    (!v.latest || validPacket(v.latest)) &&
    (!v.series || validPacket(v.series))
    ? v
    : undefined;
}
export function validPacket(p: Packet | undefined): p is Packet {
  if (
    !p ||
    typeof p.provider !== 'string' ||
    typeof p.identity !== 'string' ||
    typeof p.title !== 'string' ||
    typeof p.kind !== 'string' ||
    (p.interval !== undefined &&
      (!p.interval ||
        typeof p.interval.start !== 'string' ||
        typeof p.interval.end !== 'string')) ||
    (p.revision !== undefined && typeof p.revision !== 'string') ||
    !Array.isArray(p.parts) ||
    p.parts.length > 1200 ||
    !Array.isArray(p.limits) ||
    !p.limits.every((s) => typeof s === 'string')
  )
    return false;
  const seen = new Map<string, number>();
  for (const a of p.parts) {
    if (
      !a ||
      typeof a.key !== 'string' ||
      !a.key ||
      seen.has(a.key) ||
      typeof a.role !== 'string' ||
      typeof a.text !== 'string' ||
      (a.column !== undefined && !Number.isInteger(a.column)) ||
      (a.field !== undefined && typeof a.field !== 'string') ||
      (a.definition !== undefined && typeof a.definition !== 'string') ||
      (a.parent !== undefined && !seen.has(a.parent))
    )
      return false;
    const depth = a.parent ? (seen.get(a.parent) ?? 0) + 1 : 0;
    if (depth > 40) return false;
    seen.set(a.key, depth);
    const b = a.bounds;
    if (
      b &&
      (![b.x, b.y, b.width, b.height].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e7) ||
        b.width < 0 ||
        b.height < 0 ||
        (b.fill !== undefined &&
          (typeof b.fill !== 'string' || !/^#[\da-f]{6}([\da-f]{2})?$/i.test(b.fill))) ||
        (b.font !== undefined && !Number.isFinite(b.font)) ||
        (b.radius !== undefined && !Number.isFinite(b.radius)))
    )
      return false;
  }
  if (
    p.readings !== undefined &&
    (!Array.isArray(p.readings) ||
      !p.readings.every(
        (r) =>
          r &&
          typeof r.title === 'string' &&
          Array.isArray(r.keys) &&
          r.keys.every((k: string) => seen.has(k)),
      ))
  )
    return false;
  if (
    p.links !== undefined &&
    (!Array.isArray(p.links) ||
      !p.links.every((l) => l && typeof l.label === 'string' && seen.has(l.from) && seen.has(l.to)))
  )
    return false;
  return true;
}
export function projectionNodes(doc: MapDocument, state?: Projection) {
  const nodes = new Map<string, MindNode>();
  if (state)
    for (const n of Object.values(doc.nodes)) {
      const tag = n.pluginData?.[SLOT] as { scope?: string; key?: string } | undefined;
      if (tag?.scope === state.scope && typeof tag.key === 'string') nodes.set(tag.key, n);
    }
  return nodes;
}
// A part copied alone becomes an ordinary node. A copied whole owns a fresh
// namespace, so its views cannot read or write parts of the original.
export function remapClonedProjections(doc: MapDocument, idMap: Map<string, string>) {
  const scopes = new Map<string, string>();
  for (const id of idMap.values()) {
    const state = projectionOf(doc.nodes[id]);
    if (!state) continue;
    const next = createId({ entity: 'snapshot', origin: 'clone' });
    scopes.set(state.scope, next);
    state.scope = next;
  }
  for (const id of idMap.values()) {
    const data = doc.nodes[id].pluginData;
    const part = data?.[SLOT] as { scope: string; key: string } | undefined;
    if (!data || !part) continue;
    const scope = scopes.get(part.scope);
    if (scope) data[SLOT] = { ...part, scope };
    else delete data[SLOT];
  }
  if (!scopes.size) return;
  for (const edge of doc.relationships?.slice() ?? []) {
    const source = idMap.get(edge.sourceNodeId),
      target = idMap.get(edge.targetNodeId);
    if (!source || !target) continue;
    doc.relationships!.push({
      id: createId({ entity: 'relationship', origin: 'clone' }),
      sourceNodeId: source,
      targetNodeId: target,
      label: edge.label,
      color: edge.color,
    });
  }
}
export function accepted(state: Projection) {
  return state.latest ?? state.original;
}
export function activeParts(state: Projection) {
  return state.series ?? accepted(state);
}
export function selectedParts(doc: MapDocument, state: Projection) {
  const nodes = projectionNodes(doc, state);
  return activeParts(state).parts.flatMap((a) => {
    const node = nodes.get(a.key);
    return node ? [{ ...a, text: node.text, nodeId: node.id }] : [];
  });
}
export function matches(state: Projection, p: Packet) {
  const b = accepted(state);
  return (
    !state.detached && b.provider === p.provider && b.identity === p.identity && b.kind === p.kind
  );
}
export type Resolution = 'local' | 'incoming' | 'both';
export type Choices = ReadonlyMap<string, Resolution>;
export function differences(doc: MapDocument, s: Projection | undefined, p: Packet) {
  const nodes = projectionNodes(doc, s);
  const base = new Map((s ? activeParts(s).parts : []).map((v) => [v.key, v]));
  const conflicts: { key: string; base: string; local: string; incoming: string }[] = [];
  let added = 0,
    changed = 0;
  const update = new Set<string>();
  for (const a of p.parts) {
    const b = base.get(a.key),
      n = nodes.get(a.key);
    base.delete(a.key);
    if (!n && !b) {
      added++;
      continue;
    }
    if (n?.text === a.text || b?.text === a.text) continue;
    const positional = p.kind === 'document' && a.key.startsWith('b');
    if (n && b && n.text === b.text && !positional && !n.locked) {
      changed++;
      update.add(a.key);
    } else
      conflicts.push({
        key: a.key,
        base: b?.text ?? 'Нет в прошлой версии',
        local: n?.text ?? 'Удалено на карте',
        incoming: a.text,
      });
  }
  return { added, changed, conflicts, update, missing: [...base.values()] };
}

/** Only explicit local links to changed parts. No map text goes back to the adapter. */
export function relatedToChanges(
  doc: MapDocument,
  state: Projection,
  diff: ReturnType<typeof differences>,
) {
  const members = projectionNodes(doc, state);
  const all = new Set([...members.values()].map((n) => n.id));
  const changed = new Set<string>();
  for (const key of [
    ...diff.update,
    ...diff.conflicts.map((v) => v.key),
    ...diff.missing.map((v) => v.key),
  ]) {
    const node = members.get(key);
    if (node) changed.add(node.id);
  }
  if (!changed.size && !diff.added) return [];
  const nodes = Object.values(doc.nodes);
  const root = nodes.find((n) => projectionOf(n)?.scope === state.scope);
  if (root) {
    changed.add(root.id);
    all.add(root.id);
  }
  const related = new Set<string>();
  for (const edge of doc.relationships ?? []) {
    if (changed.has(edge.sourceNodeId)) related.add(edge.targetNodeId);
    if (changed.has(edge.targetNodeId)) related.add(edge.sourceNodeId);
  }
  for (const node of nodes) {
    const content = node.content;
    if (
      content &&
      'nodeRefs' in content &&
      Object.values(content.nodeRefs ?? {}).some((id) => changed.has(id))
    )
      related.add(node.id);
  }
  return nodes.filter((n) => related.has(n.id) && !all.has(n.id));
}
export function nativeBranch(
  doc: MapDocument,
  parentId: string,
  text: string,
  at?: { x: number; y: number },
) {
  const parent = doc.nodes[parentId];
  if (!parent || parent.locked) throw Error('Ветвь недоступна или заблокирована.');
  const pos = at ?? computeNewChildPlacement(doc, parentId, 'box');
  const n = createChildNode({
    doc,
    parentId,
    text,
    kind: 'box',
    boxShape: 'rounded',
    idHint: localImport,
    ...pos,
  });
  doc.nodes[n.id] = n;
  parent.childrenIds.push(n.id);
  return n;
}
function writeText(n: MindNode, text: string) {
  if (n.locked || (n.content && n.content.type !== 'text'))
    throw Error('Часть заблокирована или её тип изменён. Сохраните локальный вариант.');
  n.text = text;
  if (n.content) n.content = { type: 'text', text };
}
export function materialize(
  doc: MapDocument,
  root: MindNode,
  p: Packet,
  choices: Choices = new Map(),
  received = new Date().toISOString(),
) {
  if (root.locked || !validPacket(p) || JSON.stringify(p).length > 1_500_000)
    throw Error('Проверьте структуру. Выберите до 1200 частей, 40 уровней и 1,5 млн символов.');
  const prior = projectionOf(root);
  if (prior && !matches(prior, p)) throw Error('Для другого источника нужна отдельная ветвь.');
  const old = prior && accepted(prior);
  // An explicit edit from the local checklist or drawing can revert a native
  // field to its original value. A repeated external response cannot.
  if (!choices.size && old && JSON.stringify(old) === JSON.stringify(p)) return false;
  const diff = differences(doc, prior, p);
  if (diff.conflicts.some((c) => !choices.has(c.key)))
    throw Error('Выберите вариант для каждой спорной части.');
  const now = new Date().toISOString();
  const scope = prior?.scope ?? createId({ entity: 'snapshot', ...localImport });
  const state: Projection = prior
    ? { ...prior, latest: p, received, accepted: now }
    : { scope, original: p, received, accepted: now };
  if (prior && p.kind === 'series' && diff.missing.length) {
    const all = [...p.parts, ...diff.missing];
    const series = {
      ...p,
      parts: all,
      readings: [
        { title: 'Время', keys: all.filter((a) => a.role === 'measurement').map((a) => a.key) },
        { title: 'Значения', keys: all.filter((a) => a.column === 2).map((a) => a.key) },
      ],
    };
    if (!validPacket(series))
      throw Error('Ряд заполнен. Сохраните новый интервал отдельной ветвью.');
    state.series = series;
  } else delete state.series;
  const nodes = projectionNodes(doc, prior);
  const before = new Set(prior && activeParts(prior).parts.map((a) => a.key));
  doc.relationships ??= [];
  const sizes = new Map<string, number>();
  for (const a of p.parts.slice().reverse()) {
    const size = sizes.get(a.key) ?? 1;
    sizes.set(a.parent ?? '', (sizes.get(a.parent ?? '') ?? 0) + size);
  }
  const side =
    root.geometry.x < (root.parentId ? doc.nodes[root.parentId]?.geometry.x : 0) ? -1 : 1;
  const offsets = new Map<string, number>();
  let freeY = root.geometry.y + 49;
  for (const node of nodes.values()) freeY = Math.max(freeY, node.geometry.y + 49);
  offsets.set('', root.geometry.y - ((sizes.get('') ?? 1) * 98) / 2);
  for (const a of p.parts) {
    const parent = a.parent ? nodes.get(a.parent) : root;
    // Reserve a fresh vertical band only for the top of an added subtree.
    const addedRoot = prior && !nodes.has(a.key) && (!a.parent || before.has(a.parent));
    const top = addedRoot ? freeY : (offsets.get(a.parent ?? '') ?? root.geometry.y);
    const height = (sizes.get(a.key) ?? 1) * 98;
    if (addedRoot) freeY += height;
    offsets.set(a.parent ?? '', top + height);
    offsets.set(a.key, top);
    const choice = choices.get(a.key);
    let n = nodes.get(a.key);
    if (choice === 'both' && n) {
      const copy = nativeBranch(doc, root.id, 'Другой вариант · ' + a.text);
      doc.relationships.push({
        id: createId({ entity: 'relationship' }),
        sourceNodeId: n.id,
        targetNodeId: copy.id,
        label: 'вариант источника',
        color: '#688cc2',
      });
    }
    if (n) {
      if (n.text !== a.text && (diff.update.has(a.key) || choice === 'incoming'))
        writeText(n, a.text);
    } else if (!before.has(a.key) || choice === 'incoming' || choice === 'both') {
      if (!parent)
        throw Error('Родитель удалён на карте. Верните его или сохраните отдельный вариант.');
      n = nativeBranch(doc, parent.id, a.text, {
        x: parent.geometry.x + side * 286,
        y: top + height / 2,
      });
      n.pluginData = { [SLOT]: { scope, key: a.key } };
      if (
        a.role === 'record' ||
        a.role === 'event' ||
        a.role === 'measurement' ||
        a.role === 'item'
      )
        n.collapsed = true;
      nodes.set(a.key, n);
    }
  }
  // Retain local notes, gestures, IDs and missing parts. A partial reply is not a deletion.
  const edges = new Set(
    doc.relationships.map((r) => JSON.stringify([r.sourceNodeId, r.targetNodeId, r.label])),
  );
  for (const l of p.links ?? []) {
    const from = nodes.get(l.from),
      to = nodes.get(l.to);
    const token = JSON.stringify([from?.id, to?.id, l.label]);
    if (!from || !to || from === to || edges.has(token)) continue;
    edges.add(token);
    doc.relationships.push({
      id: createId({ entity: 'relationship', ...localImport }),
      sourceNodeId: from.id,
      targetNodeId: to.id,
      label: l.label,
      color: '#398579',
    });
  }
  root.pluginData = { ...root.pluginData, [PROJECTION]: state };
  if (!prior) root.collapsed = true;
  return true;
}
export function project(
  doc: MapDocument,
  parentId: string,
  p: Packet,
  options: { id?: string; choices?: Choices; received?: string } = {},
) {
  const parent = doc.nodes[parentId];
  if (!parent || parent.locked) throw Error('Ветвь недоступна');
  const n = options.id ? doc.nodes[options.id] : nativeBranch(doc, parentId, p.title);
  if (!n) throw Error('Объект удалён');
  materialize(doc, n, p, options.choices, options.received);
  if (!options.id && p.kind === 'composition' && p.parts.some((a) => a.bounds)) {
    n.content = { type: 'plugin:composition', data: {} };
    n.fallbackRepresentation = { text: p.title, visual: { kind: 'icon', icon: 'image' } };
  }
  if (!options.id) {
    parent.collapsed = false;
    resolveTreeOverlapsFromNode(doc, parentId, { anchorChildId: n.id });
  }
  return n.id;
}
