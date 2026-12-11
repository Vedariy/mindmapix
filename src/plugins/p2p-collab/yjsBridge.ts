// SPDX-License-Identifier: Apache-2.0

import * as Y from 'yjs';
import { migrateLegacyStickyLeafletsInDocument } from '../../core/model/document';
import { CLEAN_V4_PALETTE, DEFAULT_BRANCH_THICKNESS, DEFAULT_LEVEL_FONT_SIZES } from '../../core/model/palettes';
import type {
  AssetMeta,
  Boundary,
  MapDocument,
  MindNode,
  Relationship,
} from '../../core/model/types';
import type { EditorController } from '../../core/store/editorStore';

export const LOCAL_YJS_ORIGIN = 'local-editor-mutation';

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

    // 8. Document-level Plugin Data
    const yPluginData = ydoc.getMap<unknown>('pluginData');
    const docPlugins = doc.pluginData ?? {};
    for (const key of Array.from(yPluginData.keys())) {
      if (!(key in docPlugins)) yPluginData.delete(key);
    }
    for (const [key, val] of Object.entries(docPlugins)) {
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
    pluginData[key] = structuredClone(val);
  });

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

  const trackedScopes = [
    ydoc.getMap('meta'),
    ydoc.getMap('settings'),
    ydoc.getArray('rootIds'),
    ydoc.getMap('nodes'),
    ydoc.getMap('relationships'),
    ydoc.getMap('boundaries'),
    ydoc.getMap('assets'),
    ydoc.getMap('pluginData'),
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

  const unsubscribeStore = editor.store.subscribe(() => {
    const state = editor.store.state;
    if (applyingFromYjs) return;
    if (state.revision === lastSyncedRevision) return;
    lastSyncedRevision = state.revision;
    if (state.lastChangeOrigin === 'remote') return;

    writeMapDocumentIntoYDoc(ydoc, state.doc, LOCAL_YJS_ORIGIN);
  });

  const handleYUpdate = (_update: Uint8Array, origin: unknown) => {
    params.onYDocChanged?.(Y.encodeStateAsUpdate(ydoc));
    if (origin === LOCAL_YJS_ORIGIN || origin === 'initial-seed') {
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
