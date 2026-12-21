// SPDX-License-Identifier: Apache-2.0

import * as Y from 'yjs';
import { emptySpace, isThoughtSpace, spaceTables, THOUGHT_SPACE } from '../../core/model/thoughtSpace';

import { migrateLegacyStickyLeafletsInDocument } from '../../core/model/document';
import { CLEAN_V4_PALETTE, DEFAULT_BRANCH_THICKNESS, DEFAULT_LEVEL_FONT_SIZES } from '../../core/model/palettes';
import type {
  AssetMeta,
  Boundary,
  CoThinkingFieldPhase,
  CoThinkingSharedFieldState,
  FieldGhostProposal,
  HorizonPossibility,
  MapDocument,
  MapHorizonMeta,
  MapRootOriginLink,
  MindNode,
  NarrativeThread,
  ParticipantFacet,
  PersonalGladeState,
  Relationship,
} from '../../core/model/types';
import type { EditorController } from '../../core/store/editorStore';

const thoughtTable = (table: string) => THOUGHT_SPACE + '/' + table;

export const LOCAL_YJS_ORIGIN = 'local-editor-mutation';
export const LOCAL_FIELD_AUX_ORIGIN = 'local-field-aux-mutation';

/**
 * Пространства имён `doc.pluginData`, которые принадлежат личному кокону внимания конкретного участника
 * и не должны перезаписывать состояние других участников по сети.
 */
export const LOCAL_ONLY_PLUGIN_DATA_KEYS: ReadonlySet<string> = new Set(['attentionFocus']);

interface OrderedHorizonFacetRecord {
  order: number;
  facet: ParticipantFacet;
}

interface OrderedHorizonPossibilityRecord {
  order: number;
  possibility: HorizonPossibility;
}

interface OrderedRootOriginRecord {
  order: number;
  link: MapRootOriginLink;
}

interface OrderedNarrativeThreadRecord {
  order: number;
  thread: NarrativeThread;
}

const NODE_FIELDS: Array<keyof MindNode> = [
  'id',
  'parentId',
  'childrenIds',
  'kind',
  'presentation',
  'projection',
  'text',
  'content',
  'fallbackRepresentation',
  'collapsed',
  'pinned',
  'locked',
  'createdAt',
  'updatedAt',
  'geometry',
  'style',
  'attachments',
  'pluginData',
];

function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function writeMapDocumentIntoYDoc(
  ydoc: Y.Doc,
  doc: MapDocument,
  origin: unknown = LOCAL_YJS_ORIGIN,
): void {
  ydoc.transact(() => {
    // 1. Meta & Document ID
    const yMeta = ydoc.getMap<unknown>('meta');
    if (yMeta.get('docId') !== doc.id) yMeta.set('docId', doc.id);
    if (yMeta.get('title') !== doc.meta.title) yMeta.set('title', doc.meta.title);
    if (yMeta.get('titleCustomized') !== doc.meta.titleCustomized) {
      yMeta.set('titleCustomized', doc.meta.titleCustomized);
    }
    if (yMeta.get('author') !== doc.meta.author) yMeta.set('author', doc.meta.author);
    if (yMeta.get('createdAt') !== doc.meta.createdAt) yMeta.set('createdAt', doc.meta.createdAt);
    if (yMeta.get('updatedAt') !== doc.meta.updatedAt) yMeta.set('updatedAt', doc.meta.updatedAt);
    if (yMeta.get('sourceImxVersion') !== doc.meta.sourceImxVersion) {
      yMeta.set('sourceImxVersion', doc.meta.sourceImxVersion);
    }
    if (yMeta.get('parentMapId') !== doc.meta.parentMapId) {
      if (doc.meta.parentMapId === undefined) yMeta.delete('parentMapId');
      else yMeta.set('parentMapId', doc.meta.parentMapId);
    }
    if (yMeta.get('parentNodeId') !== doc.meta.parentNodeId) {
      if (doc.meta.parentNodeId === undefined) yMeta.delete('parentNodeId');
      else yMeta.set('parentNodeId', doc.meta.parentNodeId);
    }

    // 1b. Гранулярная CRDT-синхронизация Призмы Намерения, Горизонта и Корневой микоризы
    const yHorizonMeta = ydoc.getMap<unknown>('horizonMeta');
    const yHorizonFacets = ydoc.getMap<OrderedHorizonFacetRecord>('horizonFacets');
    const yHorizonPossibilities =
      ydoc.getMap<OrderedHorizonPossibilityRecord>('horizonPossibilities');

    const horizon = doc.meta.horizon;
    if (!horizon) {
      for (const k of Array.from(yHorizonMeta.keys())) yHorizonMeta.delete(k);
      for (const k of Array.from(yHorizonFacets.keys())) yHorizonFacets.delete(k);
      for (const k of Array.from(yHorizonPossibilities.keys())) yHorizonPossibilities.delete(k);
    } else {
      if (yHorizonMeta.get('present') !== true) yHorizonMeta.set('present', true);
      const scalarFields: Array<
        keyof Pick<
          MapHorizonMeta,
          'intention' | 'customGoal' | 'focusedPossibilityId' | 'focusStripCollapsed'
        >
      > = ['intention', 'customGoal', 'focusedPossibilityId', 'focusStripCollapsed'];

      for (const field of scalarFields) {
        const nextVal = horizon[field];
        if (nextVal === undefined) {
          if (yHorizonMeta.has(field)) yHorizonMeta.delete(field);
        } else if (!jsonEqual(yHorizonMeta.get(field), nextVal)) {
          yHorizonMeta.set(field, nextVal);
        }
      }

      const facets = horizon.facets ?? [];
      const facetByPid = new Map(facets.map((f, idx) => [f.participantId, { order: idx, facet: f }]));
      for (const pid of Array.from(yHorizonFacets.keys())) {
        if (!facetByPid.has(pid)) yHorizonFacets.delete(pid);
      }
      for (const [pid, rec] of facetByPid.entries()) {
        if (!jsonEqual(yHorizonFacets.get(pid), rec)) {
          yHorizonFacets.set(pid, structuredClone(rec));
        }
      }

      const possList = horizon.possibilities ?? [];
      const possById = new Map(possList.map((p, idx) => [p.id, { order: idx, possibility: p }]));
      for (const pid of Array.from(yHorizonPossibilities.keys())) {
        if (!possById.has(pid)) yHorizonPossibilities.delete(pid);
      }
      for (const [pid, rec] of possById.entries()) {
        if (!jsonEqual(yHorizonPossibilities.get(pid), rec)) {
          yHorizonPossibilities.set(pid, structuredClone(rec));
        }
      }
    }

    const yRootOrigins = ydoc.getMap<OrderedRootOriginRecord>('rootOrigins');
    const origins = doc.meta.rootOrigins ?? [];
    const originById = new Map(origins.map((link, idx) => [link.id, { order: idx, link }]));
    for (const oid of Array.from(yRootOrigins.keys())) {
      if (!originById.has(oid)) yRootOrigins.delete(oid);
    }
    for (const [oid, rec] of originById.entries()) {
      if (!jsonEqual(yRootOrigins.get(oid), rec)) {
        yRootOrigins.set(oid, structuredClone(rec));
      }
    }

    // 1c. Гранулярная CRDT-синхронизация маршрутов рассказа (`narrativeThreads` по `thread.id`)
    const yNarrativeThreads = ydoc.getMap<OrderedNarrativeThreadRecord>('narrativeThreads');
    const threads = doc.meta.narrativeThreads ?? [];
    const threadById = new Map(threads.map((thread, idx) => [thread.id, { order: idx, thread }]));
    for (const tid of Array.from(yNarrativeThreads.keys())) {
      if (!threadById.has(tid)) yNarrativeThreads.delete(tid);
    }
    for (const [tid, rec] of threadById.entries()) {
      if (!jsonEqual(yNarrativeThreads.get(tid), rec)) {
        yNarrativeThreads.set(tid, structuredClone(rec));
      }
    }
    if (yMeta.get('activeNarrativeThreadId') !== doc.meta.activeNarrativeThreadId) {
      if (!doc.meta.activeNarrativeThreadId) yMeta.delete('activeNarrativeThreadId');
      else yMeta.set('activeNarrativeThreadId', doc.meta.activeNarrativeThreadId);
    }

    // 2. Shared Settings (исключая локальные viewport и viewMode)
    const ySettings = ydoc.getMap<unknown>('settings');
    const sharedSettings: Record<string, unknown> = {
      backgroundColor: doc.settings.backgroundColor,
      palette: doc.settings.palette,
      branchThickness: doc.settings.branchThickness,
      levelFontSizes: doc.settings.levelFontSizes,
      gridVisible: doc.settings.gridVisible,
      controlPointsVisible: doc.settings.controlPointsVisible,
      organicness: doc.settings.organicness,
      themeId: doc.settings.themeId,
    };
    for (const [k, v] of Object.entries(sharedSettings)) {
      if (!jsonEqual(ySettings.get(k), v)) {
        ySettings.set(k, structuredClone(v));
      }
    }

    // 3. Root IDs
    const yRootIds = ydoc.getArray<string>('rootIds');
    const currentRoots = yRootIds.toArray();
    if (!jsonEqual(currentRoots, doc.rootIds)) {
      yRootIds.delete(0, yRootIds.length);
      yRootIds.insert(0, doc.rootIds);
    }

    // 4. Поузловой и пополевой Y.Map для MindNode
    const yNodes = ydoc.getMap<Y.Map<unknown>>('nodes');
    for (const existingId of Array.from(yNodes.keys())) {
      if (!doc.nodes[existingId]) {
        yNodes.delete(existingId);
      }
    }
    for (const [nodeId, node] of Object.entries(doc.nodes)) {
      let yNode = yNodes.get(nodeId);
      if (!yNode) {
        yNode = new Y.Map<unknown>();
        for (const field of NODE_FIELDS) {
          yNode.set(field, structuredClone(node[field]));
        }
        yNodes.set(nodeId, yNode);
      } else {
        for (const field of NODE_FIELDS) {
          const prevVal = yNode.get(field);
          const nextVal = node[field];
          if (!jsonEqual(prevVal, nextVal)) {
            yNode.set(field, structuredClone(nextVal));
          }
        }
      }
    }

    // 5. Relationships
    const yRels = ydoc.getMap<Relationship>('relationships');
    const relMap = new Map((doc.relationships ?? []).map((r) => [r.id, r]));
    for (const rid of Array.from(yRels.keys())) {
      if (!relMap.has(rid)) yRels.delete(rid);
    }
    for (const [rid, rel] of relMap.entries()) {
      if (!jsonEqual(yRels.get(rid), rel)) {
        yRels.set(rid, structuredClone(rel));
      }
    }

    // 6. Boundaries
    const yBounds = ydoc.getMap<Boundary>('boundaries');
    const boundMap = new Map((doc.boundaries ?? []).map((b) => [b.id, b]));
    for (const bid of Array.from(yBounds.keys())) {
      if (!boundMap.has(bid)) yBounds.delete(bid);
    }
    for (const [bid, bound] of boundMap.entries()) {
      if (!jsonEqual(yBounds.get(bid), bound)) {
        yBounds.set(bid, structuredClone(bound));
      }
    }

    // 7. Assets Meta (без бинарных блобов)
    const yAssets = ydoc.getMap<AssetMeta>('assets');
    for (const aid of Array.from(yAssets.keys())) {
      if (!doc.assets[aid]) yAssets.delete(aid);
    }
    for (const [aid, meta] of Object.entries(doc.assets)) {
      if (!jsonEqual(yAssets.get(aid), meta)) {
        yAssets.set(aid, structuredClone(meta));
      }
    }

    // 8. Document-level Plugin Data (за исключением строго индивидуальных ключей кокона внимания)
    const yPluginData = ydoc.getMap<unknown>('pluginData');
    const docPlugins = { ...doc.pluginData };
    // Keep separately editable objects in separate Y.Map entries. Unknown schemas
    // still round-trip in the ordinary pluginData bucket.
    const thought = docPlugins[THOUGHT_SPACE];
    const valid = isThoughtSpace(thought);
    if (valid) delete docPlugins[THOUGHT_SPACE];
    for (const table of spaceTables) {
      const target = ydoc.getMap<unknown>(thoughtTable(table));
      const entries = valid ? thought[table] : {};
      for (const id of target.keys()) if (!Object.hasOwn(entries, id)) target.delete(id);
      for (const [id, value] of Object.entries(entries)) {
        if (!jsonEqual(value, target.get(id))) target.set(id, structuredClone(value));
      }
    }
    for (const key of Array.from(yPluginData.keys())) {
      if (LOCAL_ONLY_PLUGIN_DATA_KEYS.has(key) || !(key in docPlugins)) {
        yPluginData.delete(key);
      }
    }
    for (const [key, val] of Object.entries(docPlugins)) {
      if (LOCAL_ONLY_PLUGIN_DATA_KEYS.has(key)) continue;
      if (!jsonEqual(yPluginData.get(key), val)) {
        yPluginData.set(key, structuredClone(val));
      }
    }
  }, origin);
}

export function isYDocPopulated(ydoc: Y.Doc): boolean {
  return ydoc.getMap('nodes').size > 0;
}

export function materializeMapDocumentFromYDoc(
  ydoc: Y.Doc,
  fallbackId: string,
): MapDocument | null {
  const yNodes = ydoc.getMap<Y.Map<unknown>>('nodes');
  if (yNodes.size === 0) return null;

  const yMeta = ydoc.getMap<unknown>('meta');
  const ySettings = ydoc.getMap<unknown>('settings');
  const yRootIds = ydoc.getArray<string>('rootIds');
  const yRels = ydoc.getMap<Relationship>('relationships');
  const yBounds = ydoc.getMap<Boundary>('boundaries');
  const yAssets = ydoc.getMap<AssetMeta>('assets');
  const yPluginData = ydoc.getMap<unknown>('pluginData');

  const nodes: Record<string, MindNode> = {};
  yNodes.forEach((yNode, nodeId) => {
    nodes[nodeId] = {
      id: (yNode.get('id') as string) ?? nodeId,
      parentId: (yNode.get('parentId') as string | null) ?? null,
      childrenIds: structuredClone((yNode.get('childrenIds') as string[]) ?? []),
      kind: (yNode.get('kind') as MindNode['kind']) ?? 'organic',
      presentation: yNode.get('presentation')
        ? (yNode.get('presentation') as MindNode['presentation'])
        : undefined,
      projection: yNode.get('projection')
        ? structuredClone(yNode.get('projection') as MindNode['projection'])
        : undefined,
      text: (yNode.get('text') as string) ?? '',
      content: yNode.get('content')
        ? structuredClone(yNode.get('content') as MindNode['content'])
        : undefined,
      fallbackRepresentation: yNode.get('fallbackRepresentation')
        ? structuredClone(
            yNode.get('fallbackRepresentation') as MindNode['fallbackRepresentation'],
          )
        : undefined,
      collapsed: Boolean(yNode.get('collapsed')),
      pinned: Boolean(yNode.get('pinned')),
      locked: Boolean(yNode.get('locked')) || undefined,
      ...(typeof yNode.get('createdAt') === 'number'
        ? { createdAt: yNode.get('createdAt') as number }
        : {}),
      ...(typeof yNode.get('updatedAt') === 'number'
        ? { updatedAt: yNode.get('updatedAt') as number }
        : {}),
      geometry: structuredClone(
        (yNode.get('geometry') as MindNode['geometry']) ?? { x: 0, y: 0 },
      ),
      style: structuredClone(
        (yNode.get('style') as MindNode['style']) ?? {
          branchColor: CLEAN_V4_PALETTE[0]!,
          fontFamily: 'Helvetica Neue',
          fontSize: 18,
          bold: false,
          italic: false,
          textColor: '#222222',
        },
      ),
      attachments: structuredClone(
        (yNode.get('attachments') as MindNode['attachments']) ?? {
          links: [],
          branchImages: [],
        },
      ),
      pluginData: yNode.get('pluginData')
        ? structuredClone(yNode.get('pluginData') as Record<string, unknown>)
        : undefined,
    };
  });

  const relationships: Relationship[] = [];
  yRels.forEach((rel) => {
    relationships.push(structuredClone(rel));
  });

  const boundaries: Boundary[] = [];
  yBounds.forEach((b) => {
    boundaries.push(structuredClone(b));
  });

  const assets: Record<string, AssetMeta> = {};
  yAssets.forEach((meta, aid) => {
    assets[aid] = structuredClone(meta);
  });

  const pluginData: Record<string, unknown> = {};
  yPluginData.forEach((val, key) => {
    if (LOCAL_ONLY_PLUGIN_DATA_KEYS.has(key)) return;
    pluginData[key] = structuredClone(val);
  });

  if (!(THOUGHT_SPACE in pluginData)) {
    const space = emptySpace();
    for (const table of spaceTables) {
      const records: Record<string, unknown> = space[table];
      ydoc.getMap(thoughtTable(table)).forEach((value, id) => {
        if (!Object.hasOwn(Object.prototype, id)) records[id] = structuredClone(value);
      });
    }
    if (spaceTables.some((t) => Object.keys(space[t]).length)) pluginData[THOUGHT_SPACE] = space;
  }

  const yHorizonMeta = ydoc.getMap<unknown>('horizonMeta');
  const yHorizonFacets = ydoc.getMap<OrderedHorizonFacetRecord>('horizonFacets');
  const yHorizonPossibilities =
    ydoc.getMap<OrderedHorizonPossibilityRecord>('horizonPossibilities');

  let horizon: MapHorizonMeta | undefined;
  if (
    yHorizonMeta.size > 0 ||
    yHorizonFacets.size > 0 ||
    yHorizonPossibilities.size > 0
  ) {
    const facetRecords: OrderedHorizonFacetRecord[] = [];
    yHorizonFacets.forEach((rec) => {
      if (rec && rec.facet) facetRecords.push(structuredClone(rec));
    });
    facetRecords.sort(
      (a, b) =>
        a.order - b.order || a.facet.participantId.localeCompare(b.facet.participantId),
    );
    const facets = facetRecords.map((r) => r.facet);

    const possRecords: OrderedHorizonPossibilityRecord[] = [];
    yHorizonPossibilities.forEach((rec) => {
      if (rec && rec.possibility) possRecords.push(structuredClone(rec));
    });
    possRecords.sort(
      (a, b) =>
        a.order - b.order ||
        a.possibility.createdAt.localeCompare(b.possibility.createdAt) ||
        a.possibility.id.localeCompare(b.possibility.id),
    );
    const possibilities = possRecords.map((r) => r.possibility);

    const intention = yHorizonMeta.get('intention') as string | undefined;
    const customGoal = yHorizonMeta.get('customGoal') as string | undefined;
    const focusedPossibilityId = yHorizonMeta.get('focusedPossibilityId') as string | undefined;
    const focusStripCollapsed = yHorizonMeta.get('focusStripCollapsed') as boolean | undefined;

    horizon = {
      ...(intention ? { intention } : {}),
      ...(facets.length > 0 ? { facets } : {}),
      ...(customGoal ? { customGoal } : {}),
      ...(focusedPossibilityId ? { focusedPossibilityId } : {}),
      ...(focusStripCollapsed !== undefined ? { focusStripCollapsed } : {}),
      possibilities,
    };
  }

  const yRootOrigins = ydoc.getMap<OrderedRootOriginRecord>('rootOrigins');
  let rootOrigins: MapRootOriginLink[] | undefined;
  if (yRootOrigins.size > 0) {
    const originRecords: OrderedRootOriginRecord[] = [];
    yRootOrigins.forEach((rec) => {
      if (rec && rec.link) originRecords.push(structuredClone(rec));
    });
    originRecords.sort(
      (a, b) =>
        a.order - b.order ||
        a.link.createdAt.localeCompare(b.link.createdAt) ||
        a.link.id.localeCompare(b.link.id),
    );
    rootOrigins = originRecords.map((r) => r.link);
  }

  const yNarrativeThreads = ydoc.getMap<OrderedNarrativeThreadRecord>('narrativeThreads');
  let narrativeThreads: NarrativeThread[] | undefined;
  if (yNarrativeThreads.size > 0) {
    const threadRecords: OrderedNarrativeThreadRecord[] = [];
    yNarrativeThreads.forEach((rec) => {
      if (rec && rec.thread) threadRecords.push(structuredClone(rec));
    });
    threadRecords.sort(
      (a, b) =>
        a.order - b.order ||
        a.thread.createdAt.localeCompare(b.thread.createdAt) ||
        a.thread.id.localeCompare(b.thread.id),
    );
    narrativeThreads = threadRecords.map((r) => r.thread);
  }
  const activeNarrativeThreadId = yMeta.get('activeNarrativeThreadId') as string | undefined;

  const now = new Date().toISOString();
  return migrateLegacyStickyLeafletsInDocument({
    schemaVersion: 1,
    id: (yMeta.get('docId') as string) || fallbackId,
    meta: {
      title: (yMeta.get('title') as string) || 'Совместная карта',
      titleCustomized: yMeta.get('titleCustomized') as boolean | undefined,
      author: yMeta.get('author') as string | undefined,
      createdAt: (yMeta.get('createdAt') as string) || now,
      updatedAt: (yMeta.get('updatedAt') as string) || now,
      sourceImxVersion: yMeta.get('sourceImxVersion') as string | undefined,
      ...(yMeta.get('parentMapId') ? { parentMapId: yMeta.get('parentMapId') as string } : {}),
      ...(yMeta.get('parentNodeId') ? { parentNodeId: yMeta.get('parentNodeId') as string } : {}),
      ...(horizon ? { horizon } : {}),
      ...(rootOrigins ? { rootOrigins } : {}),
      ...(narrativeThreads ? { narrativeThreads } : {}),
      ...(activeNarrativeThreadId ? { activeNarrativeThreadId } : {}),
    },
    settings: {
      backgroundColor: (ySettings.get('backgroundColor') as string) || '#ffffff',
      palette: structuredClone((ySettings.get('palette') as string[]) ?? CLEAN_V4_PALETTE),
      branchThickness: structuredClone(
        (ySettings.get('branchThickness') as [number, number, number]) ?? DEFAULT_BRANCH_THICKNESS,
      ),
      levelFontSizes: structuredClone(
        (ySettings.get('levelFontSizes') as number[]) ?? DEFAULT_LEVEL_FONT_SIZES,
      ),
      gridVisible: ySettings.get('gridVisible') !== false,
      controlPointsVisible: Boolean(ySettings.get('controlPointsVisible')),
      organicness: Number(ySettings.get('organicness') ?? 0),
      themeId: ySettings.get('themeId') as string | undefined,
    },
    viewport: { x: 0, y: 0, zoom: 1 },
    rootIds: yRootIds.toArray(),
    nodes,
    relationships,
    boundaries,
    assets,
    pluginData: Object.keys(pluginData).length > 0 ? pluginData : undefined,
  });
}

export function readFieldProposalsFromYDoc(ydoc: Y.Doc): FieldGhostProposal[] {
  const yProposals = ydoc.getMap<FieldGhostProposal>('fieldProposals');
  const out: FieldGhostProposal[] = [];
  yProposals.forEach((item) => {
    if (item && typeof item.id === 'string') {
      out.push(structuredClone(item));
    }
  });
  out.sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
  return out;
}

export function upsertFieldProposalInYDoc(
  ydoc: Y.Doc,
  proposal: FieldGhostProposal,
  origin: unknown = LOCAL_FIELD_AUX_ORIGIN,
): void {
  const yProposals = ydoc.getMap<FieldGhostProposal>('fieldProposals');
  ydoc.transact(() => {
    if (!jsonEqual(yProposals.get(proposal.id), proposal)) {
      yProposals.set(proposal.id, structuredClone(proposal));
    }
  }, origin);
}

export function deleteFieldProposalFromYDoc(
  ydoc: Y.Doc,
  proposalId: string,
  origin: unknown = LOCAL_FIELD_AUX_ORIGIN,
): void {
  const yProposals = ydoc.getMap<FieldGhostProposal>('fieldProposals');
  if (!yProposals.has(proposalId)) return;
  ydoc.transact(() => {
    yProposals.delete(proposalId);
  }, origin);
}

export function readSharedFieldStateFromYDoc(ydoc: Y.Doc): CoThinkingSharedFieldState {
  const yFieldState = ydoc.getMap<unknown>('fieldState');
  const yFieldGlades = ydoc.getMap<PersonalGladeState>('fieldGlades');
  const rawPhase = yFieldState.get('phase');
  const phase: CoThinkingFieldPhase = rawPhase === 'divergence' ? 'divergence' : 'convergence';
  const phaseEndsAtMs =
    typeof yFieldState.get('phaseEndsAtMs') === 'number'
      ? (yFieldState.get('phaseEndsAtMs') as number)
      : null;
  const phaseDurationSec =
    typeof yFieldState.get('phaseDurationSec') === 'number'
      ? (yFieldState.get('phaseDurationSec') as number)
      : null;

  const glades: Record<string, PersonalGladeState> = {};
  yFieldGlades.forEach((glade, pid) => {
    if (glade && typeof pid === 'string') {
      glades[pid] = structuredClone(glade);
    }
  });

  return {
    phase,
    phaseEndsAtMs,
    phaseDurationSec,
    glades,
  };
}

export function writeFieldPhaseInYDoc(
  ydoc: Y.Doc,
  phase: CoThinkingFieldPhase,
  durationSec?: number | null,
  origin: unknown = LOCAL_FIELD_AUX_ORIGIN,
): void {
  const yFieldState = ydoc.getMap<unknown>('fieldState');
  ydoc.transact(() => {
    yFieldState.set('phase', phase);
    if (durationSec && durationSec > 0) {
      yFieldState.set('phaseDurationSec', durationSec);
      yFieldState.set('phaseEndsAtMs', Date.now() + durationSec * 1000);
    } else {
      yFieldState.delete('phaseDurationSec');
      yFieldState.delete('phaseEndsAtMs');
    }
  }, origin);
}

export function upsertPersonalGladeInYDoc(
  ydoc: Y.Doc,
  glade: PersonalGladeState,
  origin: unknown = LOCAL_FIELD_AUX_ORIGIN,
): void {
  const yFieldGlades = ydoc.getMap<PersonalGladeState>('fieldGlades');
  ydoc.transact(() => {
    if (!jsonEqual(yFieldGlades.get(glade.participantId), glade)) {
      yFieldGlades.set(glade.participantId, structuredClone(glade));
    }
  }, origin);
}

export interface YjsEditorBinding {
  undoManager: Y.UndoManager;
  destroy: () => void;
}

export function bindYDocToEditorStore(params: {
  ydoc: Y.Doc;
  editor: EditorController;
  mapId: string;
  seedFromEditorIfEmpty: boolean;
  onRemoteAssetsDetected?: (assets: Record<string, AssetMeta>) => void;
  onYDocChanged?: (updateBytes: Uint8Array) => void;
  onFieldAuxiliaryChanged?: () => void;
}): YjsEditorBinding {
  const { ydoc, editor, mapId } = params;

  if (params.seedFromEditorIfEmpty && !isYDocPopulated(ydoc)) {
    writeMapDocumentIntoYDoc(ydoc, editor.store.state.doc, 'initial-seed');
  } else if (isYDocPopulated(ydoc)) {
    const remoteDoc = materializeMapDocumentFromYDoc(ydoc, mapId);
    if (remoteDoc) {
      editor.applyRemoteDocument(remoteDoc);
      params.onRemoteAssetsDetected?.(remoteDoc.assets);
    }
  }

  const yFieldProposals = ydoc.getMap('fieldProposals');
  const yFieldState = ydoc.getMap('fieldState');
  const yFieldGlades = ydoc.getMap('fieldGlades');
  const auxRootTypes = new Set<object>([
    yFieldProposals,
    yFieldState,
    yFieldGlades,
  ]);

  // Слои fieldProposals / fieldState / fieldGlades намеренно исключены из UndoManager,
  // чтобы приход или растворение Эфирных побегов не затрагивали персональный стек Undo автора ветви.
  const trackedScopes = [
    ydoc.getMap('meta'),
    ydoc.getMap('horizonMeta'),
    ydoc.getMap('horizonFacets'),
    ydoc.getMap('horizonPossibilities'),
    ydoc.getMap('rootOrigins'),
    ydoc.getMap('narrativeThreads'),
    ydoc.getMap('settings'),
    ydoc.getArray('rootIds'),
    ydoc.getMap('nodes'),
    ydoc.getMap('relationships'),
    ydoc.getMap('boundaries'),
    ydoc.getMap('assets'),
    ydoc.getMap('pluginData'),
    ...spaceTables.map((table) => ydoc.getMap(thoughtTable(table))),
  ];

  const undoManager = new Y.UndoManager(trackedScopes, {
    trackedOrigins: new Set([LOCAL_YJS_ORIGIN]),
    captureTimeout: 450,
  });

  const refreshUndoFlags = () => {
    editor.updateCollabUndoFlags(
      undoManager.undoStack.length > 0,
      undoManager.redoStack.length > 0,
    );
  };

  undoManager.on('stack-item-added', refreshUndoFlags);
  undoManager.on('stack-item-popped', refreshUndoFlags);
  undoManager.on('stack-cleared', refreshUndoFlags);

  editor.setExternalUndoAdapter(
    {
      undo: () => {
        undoManager.undo();
        refreshUndoFlags();
      },
      redo: () => {
        undoManager.redo();
        refreshUndoFlags();
      },
      stopCapturing: () => {
        undoManager.stopCapturing();
      },
    },
    {
      canUndo: undoManager.undoStack.length > 0,
      canRedo: undoManager.redoStack.length > 0,
    },
  );

  let applyingFromYjs = false;
  let lastSyncedRevision = editor.store.state.revision;
  let lastThought = editor.store.state.doc.pluginData?.[THOUGHT_SPACE];

  const unsubscribeStore = editor.store.subscribe(() => {
    const state = editor.store.state;
    if (applyingFromYjs) return;
    if (state.revision === lastSyncedRevision) return;
    lastSyncedRevision = state.revision;
    if (state.lastChangeOrigin === 'remote') return;

    const changedThought = state.doc.pluginData?.[THOUGHT_SPACE] !== lastThought;
    lastThought = state.doc.pluginData?.[THOUGHT_SPACE];
    if (changedThought) undoManager.stopCapturing();
    writeMapDocumentIntoYDoc(ydoc, state.doc, LOCAL_YJS_ORIGIN);
    if (changedThought) undoManager.stopCapturing();
  });

  const handleYUpdate = (
    _update: Uint8Array,
    origin: unknown,
    _doc: Y.Doc,
    tr: Y.Transaction,
  ) => {
    params.onYDocChanged?.(Y.encodeStateAsUpdate(ydoc));

    let touchedAux = false;
    let touchedDoc = false;
    if (tr.changed.size === 0) {
      touchedAux = true;
      touchedDoc = true;
    } else {
      tr.changed.forEach((_subs, changedType) => {
        let rootType: { parent: unknown } = changedType;
        while (rootType.parent && typeof rootType.parent === 'object') {
          rootType = rootType.parent as { parent: unknown };
        }
        if (auxRootTypes.has(rootType)) {
          touchedAux = true;
        } else {
          touchedDoc = true;
        }
      });
    }

    if (touchedAux) {
      params.onFieldAuxiliaryChanged?.();
    }

    if (!touchedDoc || origin === LOCAL_YJS_ORIGIN || origin === LOCAL_FIELD_AUX_ORIGIN || origin === 'initial-seed') {
      return;
    }
    const materialized = materializeMapDocumentFromYDoc(ydoc, mapId);
    if (!materialized) return;

    applyingFromYjs = true;
    try {
      editor.applyRemoteDocument(materialized);
      lastSyncedRevision = editor.store.state.revision;
    } finally {
      applyingFromYjs = false;
    }
    params.onRemoteAssetsDetected?.(materialized.assets);
  };

  ydoc.on('update', handleYUpdate);

  return {
    undoManager,
    destroy: () => {
      unsubscribeStore();
      ydoc.off('update', handleYUpdate);
      undoManager.destroy();
      editor.setExternalUndoAdapter(null);
    },
  };
}
