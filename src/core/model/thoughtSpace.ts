// SPDX-License-Identifier: MIT
import { createFreeNode, createId, isFreeRootNode } from './document';
import type { MapDocument, Point } from './types';

export const THOUGHT_SPACE = 'thought-space';
export type Member = {
  kind: 'node' | 'contour' | 'placement' | 'relationship';
  id: string;
  label: string;
  revisionId?: string;
  contextRefs?: string[];
};
export type Revision = {
  id: string;
  members: Member[];
  createdAt: string;
  previousId?: string;
  contourId?: string;
  // Foreign members have opaque IDs, never interpreted as local nodes.
  sourceMapId?: string;
  sourceNodeId?: string;
  detached?: boolean;
};
export type Contour = {
  id: string;
  headRevisionId: string;
  title?: string;
  position?: Point;
  /** An optional interpretation of an existing node, with its own composition. */
  revealsNodeId?: string;
};
export type Reading = {
  revisionId: string;
  contextRefs: string[];
  note?: string;
  placementId?: string;
};
export type Placement = Reading & {
  id: string;
  position: Point;
  derivedFrom?: Reading & { id: string; position: Point };
};
export type Origin = { createdAt: string; inputs: Reading[]; composition?: boolean };
export interface ThoughtSpace {
  version: 1;
  contours: Record<string, Contour>;
  revisions: Record<string, Revision>;
  placements: Record<string, Placement>;
  origins: Record<string, Origin>;
}
export const emptySpace = (): ThoughtSpace => ({
  version: 1,
  contours: {},
  revisions: {},
  placements: {},
  origins: {},
});
export const spaceTables = ['contours', 'revisions', 'placements', 'origins'] as const;
const isObject = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === 'object' && !Array.isArray(x);
const safe = (x: unknown): x is string =>
  typeof x === 'string' && !!x && !Object.hasOwn(Object.prototype, x);
const point = (x: unknown) => isObject(x) && Number.isFinite(x.x) && Number.isFinite(x.y);
const reading = (x: unknown) =>
  isObject(x) &&
  safe(x.revisionId) &&
  Array.isArray(x.contextRefs) &&
  x.contextRefs.every(safe) &&
  (x.placementId === undefined || safe(x.placementId)) &&
  (x.note === undefined || typeof x.note === 'string');

// Treat unknown formats as opaque. A dangling reference is valid and can be shown as unavailable.
export function isThoughtSpace(s: unknown): s is ThoughtSpace {
  if (!isObject(s) || s.version !== 1 || !spaceTables.every((k) => isObject(s[k]))) return false;
  const entries = (
    key: (typeof spaceTables)[number],
    test: (v: Record<string, unknown>) => boolean,
  ) =>
    Object.entries(s[key] as Record<string, unknown>).every(
      ([id, v]) => safe(id) && isObject(v) && (key === 'origins' || id === v.id) && test(v),
    );
  return (
    entries(
      'contours',
      (v) =>
        safe(v.headRevisionId) &&
        (v.revealsNodeId === undefined || safe(v.revealsNodeId)) &&
        (v.position === undefined || point(v.position)) &&
        (v.title === undefined || typeof v.title === 'string'),
    ) &&
    entries(
      'revisions',
      (v) =>
        Array.isArray(v.members) &&
        v.members.every(
          (m) =>
            isObject(m) &&
            safe(m.id) &&
            typeof m.kind === 'string' &&
            ['node', 'contour', 'placement', 'relationship'].includes(m.kind) &&
            (m.contextRefs === undefined ||
              (Array.isArray(m.contextRefs) && m.contextRefs.every(safe))) &&
            typeof m.label === 'string' &&
            (m.revisionId === undefined || safe(m.revisionId)),
        ) &&
        [v.sourceMapId, v.sourceNodeId, v.previousId, v.contourId].every(
          (k) => k === undefined || safe(k),
        ),
    ) &&
    entries(
      'placements',
      (v) =>
        reading(v) &&
        point(v.position) &&
        (v.derivedFrom === undefined ||
          (isObject(v.derivedFrom) &&
            safe(v.derivedFrom.id) &&
            point(v.derivedFrom.position) &&
            reading(v.derivedFrom))),
    ) &&
    entries(
      'origins',
      (v) =>
        (v.composition === undefined || typeof v.composition === 'boolean') &&
        Array.isArray(v.inputs) &&
        v.inputs.every(reading),
    )
  );
}
export function readSpace(doc: MapDocument): ThoughtSpace | undefined {
  const raw = doc.pluginData?.[THOUGHT_SPACE];
  return isThoughtSpace(raw) ? raw : undefined;
}

export function editSpace(doc: MapDocument): ThoughtSpace {
  const raw = ((doc.pluginData ??= {})[THOUGHT_SPACE] ??= emptySpace());
  if (!isThoughtSpace(raw)) throw Error('Эта версия пространства доступна только для чтения');
  return raw;
}

export function member(doc: MapDocument, id: string): Member {
  const node = doc.nodes[id];
  if (!safe(id) || !node) throw Error('Источник недоступен');
  return {
    kind: 'node',
    id,
    label: node.text.trim() || node.fallbackRepresentation?.text || 'Без названия',
  };
}
export function summary(r?: Revision) {
  if (!r) return 'Источник недоступен';
  return (
    r.members
      .slice(0, 2)
      .map((m) => m.label || 'Подпись удалена')
      .join(' · ') + (r.members.length > 2 ? ' +' + (r.members.length - 2) : '')
  );
}
export function nodeIds(s: ThoughtSpace, r: Revision | undefined): string[] {
  const seen = new Set<string>(),
    ids = new Set<string>(),
    pending = [r];
  while (pending.length) {
    const next = pending.pop();
    if (!next || next.sourceMapId || next.detached || seen.has(next.id)) continue;
    seen.add(next.id);
    for (const m of next.members) {
      if (m.kind === 'node') ids.add(m.id);
      else if (m.revisionId) pending.push(s.revisions[m.revisionId]);
    }
  }
  return [...ids];
}
export function currentMembers(doc: MapDocument, s: ThoughtSpace, members: Member[]) {
  const selected = new Set(members.filter((m) => m.kind === 'node').map((m) => m.id));
  return members.map((m): Member => {
    if (m.kind === 'node') return member(doc, m.id);
    if (m.kind === 'relationship') {
      const rel = doc.relationships?.find((r) => r.id === m.id);
      if (!rel || !selected.has(rel.sourceNodeId) || !selected.has(rel.targetNodeId))
        throw Error('Для связи нужны оба конца');
      return { kind: m.kind, id: m.id, label: rel.label || 'Связь' };
    }
    const c = m.kind === 'contour' ? s.contours[m.id] : undefined;
    const p = m.kind === 'placement' ? s.placements[m.id] : undefined;
    const rev = c?.headRevisionId ?? p?.revisionId;
    if (!rev || !s.revisions[rev]) throw Error('Источник недоступен');
    return {
      kind: m.kind,
      id: m.id,
      revisionId: rev,
      label: c?.title || summary(s.revisions[rev]),
      ...(p && { contextRefs: [...p.contextRefs] }),
    };
  });
}
export function revision(
  s: ThoughtSpace,
  members: Member[],
  contourId?: string,
  previousId?: string,
) {
  const unique = [...new Map(members.map((m) => [m.kind + '|' + m.id, m])).values()];
  if (unique.length < (contourId ? 2 : 1)) throw Error('Недостаточно элементов');
  if (contourId) {
    const queue = [...unique],
      seen = new Set<string>();
    while (queue.length) {
      const m = queue.pop()!;
      const child = m.revisionId && s.revisions[m.revisionId];
      if ((m.kind === 'contour' && m.id === contourId) || (child && child.contourId === contourId))
        throw Error('Контур не может включать сам себя');
      if (child && !seen.has(child.id)) {
        seen.add(child.id);
        queue.push(...child.members);
      }
    }
  }
  const id = createId({ entity: 'snapshot', pluginId: THOUGHT_SPACE });
  const item: Revision = {
    id,
    createdAt: new Date().toISOString(),
    members: unique.map((m) => ({ ...m })),
    ...(contourId && { contourId }),
    ...(previousId && { previousId }),
  };
  s.revisions[id] = item;
  return item;
}

export function enclose(doc: MapDocument, members: Member[], existing?: string) {
  const s = editSpace(doc);
  const id = existing ?? createId({ entity: 'boundary', pluginId: THOUGHT_SPACE });
  const prior = s.contours[id];
  if (existing && !prior) throw Error('Контур снят');
  const live = currentMembers(doc, s, members);
  const owner = prior?.revealsNodeId;
  if (
    owner &&
    live.some((m) =>
      m.kind === 'node'
        ? m.id === owner
        : m.revisionId && nodeIds(s, s.revisions[m.revisionId]).includes(owner),
    )
  ) {
    throw Error('Узел не может входить в собственное раскрытие');
  }
  const head = revision(s, live, id, prior?.headRevisionId);
  s.contours[id] = { ...prior, id, headRevisionId: head.id };
  return id;
}

// A projection freezes its reading. A new reading of a contour uses the current
// labels and composition, sharing the head only if it still represents them.
export function captureHead(doc: MapDocument, s: ThoughtSpace, id: string) {
  const contour = s.contours[id];
  const head = s.revisions[contour?.headRevisionId];
  if (!head) throw Error('Контур недоступен');
  const fresh = currentMembers(doc, s, head.members);
  if (
    fresh.every(
      (m, i) =>
        m.label === head.members[i].label &&
        m.revisionId === head.members[i].revisionId &&
        JSON.stringify(m.contextRefs) === JSON.stringify(head.members[i].contextRefs),
    )
  )
    return head;
  const next = revision(s, fresh, id, head.id);
  contour.headRevisionId = next.id;
  return next;
}

export function readingOf(p: Reading): Reading {
  return {
    revisionId: p.revisionId,
    contextRefs: [...p.contextRefs],
    ...(p.note && { note: p.note }),
  };
}

export function place(s: ThoughtSpace, input: Reading, pos: Point, prior?: Placement) {
  if (!s.revisions[input.revisionId] || !point(pos)) throw Error('Невозможно оставить проекцию');
  const id = createId({ entity: 'placement', pluginId: THOUGHT_SPACE });
  const p: Placement = { id, ...readingOf(input), position: { ...pos } };
  if (prior) p.derivedFrom = { ...readingOf(prior), id: prior.id, position: { ...prior.position } };
  s.placements[id] = p;
  return p;
}

export function separate(s: ThoughtSpace, id: string, pair: string[], keep: boolean) {
  const p = s.placements[id];
  if (
    !p ||
    new Set(pair).size !== 2 ||
    pair.length !== 2 ||
    !pair.every((k) => p.contextRefs.includes(k))
  )
    throw Error('Выберите две темы');
  const next = pair.map((topic, i) =>
    place(
      s,
      { revisionId: p.revisionId, contextRefs: [topic] },
      { x: p.position.x + (i ? 120 : -120), y: p.position.y + (keep ? 138 : 0) },
      p,
    ),
  );
  if (!keep && p.contextRefs.length === 2) delete s.placements[id];
  return next;
}

export function synthesize(doc: MapDocument, inputs: Reading[], pos: Point, label: string) {
  const s = editSpace(doc);
  if (!inputs.length || !inputs.every((i) => s.revisions[i.revisionId]) || !point(pos))
    throw Error('Проверьте состав мысли');
  const count = new Set(
    inputs.flatMap((i) => s.revisions[i.revisionId].members.map((m) => m.kind + m.id)),
  ).size;
  const text = label.trim();
  const node = createFreeNode({
    doc,
    ...pos,
    text,
    presentation: 'box',
    boxShape: 'hexagon',
    width: 212,
    height: 68,
    branchColor: '#117e76',
    idHint: { origin: 'crystallized', pluginId: THOUGHT_SPACE },
    ...(!text && {
      content: { type: 'plugin:thought', data: { count } },
      fallbackRepresentation: {
        visual: { kind: 'icon', icon: 'plugin' },
        text: 'Мысль · ' + count,
      },
    }),
  });
  doc.nodes[node.id] = node;
  s.origins[node.id] = {
    createdAt: new Date().toISOString(),
    inputs: inputs.map((i) => ({
      ...readingOf(i),
      ...(i.placementId && { placementId: i.placementId }),
    })),
  };
  return node.id;
}

export function moveMembers(doc: MapDocument, r: Revision, delta: Point) {
  if (
    r.sourceMapId ||
    r.detached ||
    !r.members.every((m) => {
      const n = doc.nodes[m.id];
      return (
        m.kind === 'node' &&
        n &&
        isFreeRootNode(doc, n.id) &&
        !n.locked &&
        !n.pinned &&
        !n.childrenIds.length
      );
    })
  )
    throw Error('Вместе можно перемещать свободные листки. Попробуйте «Примерить рядом»');
  for (const { id } of r.members) {
    const n = doc.nodes[id];
    n.geometry.x += delta.x;
    n.geometry.y += delta.y;
    if (n.projection) {
      n.projection.offsetX += delta.x;
      n.projection.offsetY += delta.y;
    }
  }
}

// Only addresses included in this backup can be rebound. Never resolve an accidental ID collision.
export function remapThoughtLinks(doc: MapDocument, remap: Map<string, string>) {
  // The workspace importer remaps standard linkedMapId values later. In a
  // partial archive a map-node remains a caption without a live local address.
  for (const node of Object.values(doc.nodes)) {
    const source = node.attachments?.linkedMapId;
    if (source && node.pluginData?.['thought-space:map'] === true && !remap.has(source)) {
      delete node.attachments.linkedMapId;
      delete node.attachments.linkedMapTitle;
    }
  }
  const s = readSpace(doc);
  if (!s) return;
  for (const r of Object.values(s.revisions)) {
    if (!r.sourceMapId) continue;
    const id = remap.get(r.sourceMapId);
    if (id) r.sourceMapId = id;
    else {
      r.detached = true;
      delete r.sourceMapId;
      delete r.sourceNodeId;
    }
  }
}

export function removeOrigins(doc: MapDocument, removed: Iterable<string>) {
  const space = readSpace(doc);
  if (!space) return;
  let changed = false;
  const removedIds = new Set(removed);
  for (const c of Object.values(space.contours)) {
    if (c.revealsNodeId && removedIds.has(c.revealsNodeId)) delete c.revealsNodeId;
  }
  for (const id of removedIds) {
    if (Object.hasOwn(space.origins, id)) {
      delete space.origins[id];
      changed = true;
    }
  }
  if (changed) sweepSpace(space);
}

export function alternateHeads(s: ThoughtSpace) {
  const revisions = Object.values(s.revisions);
  const parents = new Set(revisions.map((r) => r.previousId));
  return revisions.filter(
    (r) =>
      r.contourId &&
      s.contours[r.contourId] &&
      !parents.has(r.id) &&
      s.contours[r.contourId].headRevisionId !== r.id,
  );
}

export function sweepSpace(s: ThoughtSpace) {
  const keep = new Set<string>();
  const ids = [
    ...alternateHeads(s).map((r) => r.id),
    ...Object.values(s.contours).map((c) => c.headRevisionId),
    ...Object.values(s.placements).flatMap((p) => [p.revisionId, p.derivedFrom?.revisionId]),
    ...Object.values(s.origins).flatMap((o) => o.inputs.map((i) => i.revisionId)),
  ];
  while (ids.length) {
    const id = ids.pop();
    if (!id || keep.has(id)) continue;
    keep.add(id);
    for (const m of s.revisions[id]?.members ?? []) if (m.revisionId) ids.push(m.revisionId);
  }
  for (const id of Object.keys(s.revisions)) if (!keep.has(id)) delete s.revisions[id];
}

// Submaps get only complete, self-contained readings. A partial copy would
// silently change the meaning or carry material from an unrelated branch.
export function copyThoughtSubset(
  source: MapDocument,
  target: MapDocument,
  ids: Map<string, string>,
  origin: Point,
  relationships = new Map<string, string>(),
) {
  const old = readSpace(source);
  if (!old) return;
  const next = emptySpace();
  const translate = (p: Point) => ({ x: p.x - origin.x, y: p.y - origin.y });
  const included = (r: Reading) =>
    !!next.revisions[r.revisionId] && r.contextRefs.every((id) => ids.has(id));
  const remap = (r: Reading): Reading => ({
    ...readingOf(r),
    contextRefs: r.contextRefs.map((id) => ids.get(id)!),
  });
  // Resolve nested compositions bottom-up. Missing and circular references
  // reach a fixed point without ever being copied.
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of Object.values(old.revisions)) {
      if (next.revisions[r.id] || r.sourceMapId || r.detached || !r.members.length) continue;
      if (
        !r.members.every((m) =>
          m.kind === 'node'
            ? ids.has(m.id)
            : m.kind === 'relationship'
              ? relationships.has(m.id)
              : m.revisionId &&
                next.revisions[m.revisionId] &&
                m.contextRefs?.every((id) => ids.has(id)) !== false &&
                (m.kind === 'placement' ? next.placements[m.id] : next.contours[m.id]),
        )
      )
        continue;
      next.revisions[r.id] = {
        ...r,
        members: r.members.map((m) => ({
          ...m,
          id:
            m.kind === 'node'
              ? ids.get(m.id)!
              : m.kind === 'relationship'
                ? relationships.get(m.id)!
                : m.id,
          ...(m.contextRefs && { contextRefs: m.contextRefs.map((id) => ids.get(id)!) }),
        })),
      };
      changed = true;
    }
    for (const c of Object.values(old.contours)) {
      if (!next.contours[c.id] && next.revisions[c.headRevisionId]) {
        const { revealsNodeId, ...contour } = c;
        next.contours[c.id] = {
          ...contour,
          ...(revealsNodeId &&
            ids.has(revealsNodeId) && { revealsNodeId: ids.get(revealsNodeId)! }),
          ...(c.position && { position: translate(c.position) }),
        };
        changed = true;
      }
    }
    for (const p of Object.values(old.placements)) {
      if (next.placements[p.id] || !included(p)) continue;
      const prior = p.derivedFrom;
      next.placements[p.id] = {
        id: p.id,
        ...remap(p),
        position: translate(p.position),
        ...(prior &&
          included(prior) && {
            derivedFrom: { ...remap(prior), id: prior.id, position: translate(prior.position) },
          }),
      };
      changed = true;
    }
  }
  for (const [id, o] of Object.entries(old.origins)) {
    if (ids.has(id) && o.inputs.every(included))
      next.origins[ids.get(id)!] = {
        createdAt: o.createdAt,
        ...(o.composition && { composition: true }),
        inputs: o.inputs.map((i) => ({
          ...remap(i),
          ...(i.placementId && next.placements[i.placementId] && { placementId: i.placementId }),
        })),
      };
  }
  for (const r of Object.values(next.revisions)) {
    if (r.previousId && !next.revisions[r.previousId]) delete r.previousId;
    if (r.contourId && !next.contours[r.contourId]) delete r.contourId;
  }
  sweepSpace(next);
  if (Object.keys(next.revisions).length) (target.pluginData ??= {})[THOUGHT_SPACE] = next;
}

export function missingExcerpts(doc: MapDocument, s: ThoughtSpace) {
  const missing = new Map<string, Set<string>>();
  for (const r of Object.values(s.revisions)) {
    if (r.detached || r.sourceMapId) continue;
    for (const m of r.members) {
      if (m.kind !== 'node' || doc.nodes[m.id] || !m.label) continue;
      if (!missing.has(m.id)) missing.set(m.id, new Set());
      missing.get(m.id)!.add(m.label);
    }
  }
  return [...missing].map(([id, labels]) => ({ id, labels: [...labels] }));
}

// Explicit redaction is the only operation allowed to erase frozen labels.
// Derived summaries can also contain the deleted text. User notes stay intact.
export function removeExcerpts(doc: MapDocument, s: ThoughtSpace, id: string) {
  if (doc.nodes[id]) throw Error('Источник снова доступен');
  const affected = new Set<string>();
  for (const r of Object.values(s.revisions)) {
    if (r.sourceMapId || r.detached) continue;
    for (const m of r.members) {
      if (m.kind === 'node' && m.id === id) {
        m.label = '';
        affected.add(r.id);
      }
    }
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of Object.values(s.revisions)) {
      if (r.sourceMapId || r.detached) continue;
      for (const m of r.members) {
        if (!m.revisionId || !affected.has(m.revisionId) || !m.label) continue;
        m.label = '';
        affected.add(r.id);
        changed = true;
      }
    }
  }
}
