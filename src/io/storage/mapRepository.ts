import { type IDBPDatabase, openDB } from 'idb';
import { removeSpace, setMapSpaces } from '../../core/model/mapSpaces';
import {
  isEphemeralMap,
  loadEphemeralBundle,
  putEphemeralAsset,
  registerEphemeralCacheHooks,
  updateEphemeralDocument,
} from './ephemeralVaultSession';
import { libraryChanged } from './libraryChanges';
import {
  createId,
  migrateLegacyStickyLeafletsInDocument,
  resolveEffectiveMapTitle,
} from '../../core/model/document';
import { computeLocalMapPulseCounters } from '../../core/model/gardenPulseAndLod';
import { resolveActiveGoalLabel } from '../../core/model/horizon';
import {
  DEFAULT_WORKSPACE_ID,
  type MapDocument,
  type MapSnapshot,
  type MapSnapshotKind,
  type MapSummary,
  type SoilSeed,
  type Workspace,
} from '../../core/model/types';
import { renderPreviewSvg } from '../exporters/svgExporter';

const DB_NAME = 'mindmapix-db';
const DB_VERSION = 6;
const MAX_AUTO_SNAPSHOTS_PER_MAP = 25;

export function createDefaultWorkspace(): Workspace {
  const now = new Date().toISOString();
  return {
    id: DEFAULT_WORKSPACE_ID,
    name: 'Основное пространство',
    color: '#0284c7',
    icon: '🧭',
    createdAt: now,
    updatedAt: now,
  };
}

interface StoredAssetRecord {
  key: string; // `${mapId}:${assetId}`
  mapId: string;
  assetId: string;
  mimeType: string;
  bytes: Uint8Array;
}

interface StoredYjsRecord {
  mapId: string;
  updateBytes: Uint8Array;
  updatedAt: string;
}

interface StoredFileHandleRecord {
  documentUpdatedAt?: string;
  mapId: string;
  handle: unknown;
  fileName: string;
  filePath?: string;
  updatedAt: string;
}

export interface StoredValenceVectorRecord {
  cacheKey: string; // `${entityKey}:${modelSignature}`
  entityKey: string;
  modelSignature: string;
  vector: number[];
  updatedAt: string;
}

interface MindMapixDBSchema {
  maps: {
    key: string;
    value: MapDocument;
  };
  summaries: {
    key: string;
    value: MapSummary;
  };
  assets: {
    key: string;
    value: StoredAssetRecord;
    indexes: { 'by-map': string };
  };
  yjsStates: {
    key: string;
    value: StoredYjsRecord;
  };
  workspaces: {
    key: string;
    value: Workspace;
  };
  fileHandles: {
    key: string;
    value: StoredFileHandleRecord;
  };
  snapshots: {
    key: string;
    value: MapSnapshot;
    indexes: { 'by-map': string };
  };
  soilSeeds: {
    key: string;
    value: SoilSeed;
  };
  valenceVectors: {
    key: string;
    value: StoredValenceVectorRecord;
  };
}

let dbPromise: Promise<IDBPDatabase<MindMapixDBSchema>> | null = null;

function hasIndexedDB(): boolean {
  return typeof indexedDB !== 'undefined';
}

async function migrateLegacyDbIfEmpty(db: IDBPDatabase<MindMapixDBSchema>): Promise<void> {
  try {
    if (typeof indexedDB.databases !== 'function') return;
    const existingCount = await db.count('summaries');
    if (existingCount > 0) return;

    const allDbs = await indexedDB.databases();
    const legacyName = 'mir-mind-map-db';
    if (!allDbs.some((d) => d.name === legacyName)) return;

    const legacyDb = await openDB<MindMapixDBSchema>(legacyName);
    const [maps, summaries, assets, yjsStates] = await Promise.all([
      legacyDb.objectStoreNames.contains('maps') ? legacyDb.getAll('maps') : [],
      legacyDb.objectStoreNames.contains('summaries') ? legacyDb.getAll('summaries') : [],
      legacyDb.objectStoreNames.contains('assets') ? legacyDb.getAll('assets') : [],
      legacyDb.objectStoreNames.contains('yjsStates') ? legacyDb.getAll('yjsStates') : [],
    ]);
    legacyDb.close();

    if (maps.length === 0 && summaries.length === 0) return;
    const tx = db.transaction(['maps', 'summaries', 'assets', 'yjsStates'], 'readwrite');
    for (const m of maps) await tx.objectStore('maps').put(m);
    for (const s of summaries) await tx.objectStore('summaries').put(s);
    for (const a of assets) await tx.objectStore('assets').put(a);
    for (const y of yjsStates) await tx.objectStore('yjsStates').put(y);
    await tx.done;
  } catch {
    // Безопасно игнорируем ошибки миграции в приватных/ограниченных окружениях
  }
}

function getDb(): Promise<IDBPDatabase<MindMapixDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<MindMapixDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('maps')) {
          db.createObjectStore('maps', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('summaries')) {
          db.createObjectStore('summaries', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('assets')) {
          const store = db.createObjectStore('assets', { keyPath: 'key' });
          store.createIndex('by-map', 'mapId', { unique: false });
        }
        if (!db.objectStoreNames.contains('yjsStates')) {
          db.createObjectStore('yjsStates', { keyPath: 'mapId' });
        }
        if (!db.objectStoreNames.contains('workspaces')) {
          db.createObjectStore('workspaces', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('fileHandles')) {
          db.createObjectStore('fileHandles', { keyPath: 'mapId' });
        }
        if (!db.objectStoreNames.contains('snapshots')) {
          const snapStore = db.createObjectStore('snapshots', { keyPath: 'id' });
          snapStore.createIndex('by-map', 'mapId', { unique: false });
        }
        if (!db.objectStoreNames.contains('soilSeeds')) {
          db.createObjectStore('soilSeeds', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('valenceVectors')) {
          db.createObjectStore('valenceVectors', { keyPath: 'cacheKey' });
        }
      },
    }).then(async (db) => {
      await migrateLegacyDbIfEmpty(db);
      return db;
    });
  }
  return dbPromise;
}

// Резервное хранилище в памяти для тестовой среды без IndexedDB
const memoryMaps = new Map<string, MapDocument>();
const memorySummaries = new Map<string, MapSummary>();
const memoryAssets = new Map<string, StoredAssetRecord>();
const memoryYjsStates = new Map<string, StoredYjsRecord>();
const memoryWorkspaces = new Map<string, Workspace>([
  [DEFAULT_WORKSPACE_ID, createDefaultWorkspace()],
]);
const memoryFileHandles = new Map<string, StoredFileHandleRecord>();
const memorySnapshots = new Map<string, MapSnapshot>();
const memorySoilSeeds = new Map<string, SoilSeed>();
const memoryValenceVectors = new Map<string, StoredValenceVectorRecord>();

// Кэш Object URL для мгновенного отображения ассетов на SVG-холсте
const objectUrlCache = new Map<string, string>();
const bytesCache = new Map<string, { bytes: Uint8Array; mimeType: string }>();

function makeAssetKey(mapId: string, assetId: string): string {
  return `${mapId}:${assetId}`;
}

export function registerAssetInMemoryCache(
  mapId: string,
  assetId: string,
  bytes: Uint8Array,
  mimeType: string,
): string {
  const key = makeAssetKey(mapId, assetId);
  bytesCache.set(key, { bytes, mimeType });
  const existing = objectUrlCache.get(key);
  if (existing) return existing;

  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: mimeType });
    const url = URL.createObjectURL(blob);
    objectUrlCache.set(key, url);
    return url;
  }
  if (bytes.byteLength > 0 && bytes.byteLength <= 512 * 1024 && typeof btoa === 'function') {
    let bin = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      bin += String.fromCharCode(bytes[i]!);
    }
    const dataUrl = `data:${mimeType || 'application/octet-stream'};base64,${btoa(bin)}`;
    objectUrlCache.set(key, dataUrl);
    return dataUrl;
  }
  return '';
}

export function getCachedAssetObjectUrl(mapId: string, assetId: string): string | undefined {
  return objectUrlCache.get(makeAssetKey(mapId, assetId));
}

export function getCachedAssetBytes(
  mapId: string,
  assetId: string,
): { bytes: Uint8Array; mimeType: string } | undefined {
  return bytesCache.get(makeAssetKey(mapId, assetId));
}

export function buildMapSummary(doc: MapDocument): MapSummary {
  const goal = resolveActiveGoalLabel(doc);
  const intentionLabel = doc.meta.horizon?.intention?.trim() || undefined;
  const possibilities = doc.meta.horizon?.possibilities ?? [];
  const activeHorizonCount = possibilities.filter((p) => p.state !== 'dormant').length;
  const sproutedMapIds = Array.from(
    new Set(
      possibilities
        .map((p) => p.spawnedMapId)
        .filter((id): id is string => Boolean(id && id.trim())),
    ),
  );
  const rootSourceMapIds = Array.from(
    new Set(
      (doc.meta.rootOrigins ?? [])
        .map((r) => r.sourceMapId)
        .filter((id): id is string => Boolean(id && id.trim())),
    ),
  );

  const pulseCounters = computeLocalMapPulseCounters(doc);

  return {
    id: doc.id,
    ...(doc.meta.importHash ? { importHash: doc.meta.importHash } : {}),
    title: resolveEffectiveMapTitle(doc),
    createdAt: doc.meta.createdAt,
    updatedAt: doc.meta.updatedAt,
    nodeCount: Object.keys(doc.nodes).length,
    rootCount: doc.rootIds.length,
    sourceImxVersion: doc.meta.sourceImxVersion,
    workspaceId: doc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID,
    additionalWorkspaceIds: doc.meta.additionalWorkspaceIds,
    parentMapId: doc.meta.parentMapId,
    parentNodeId: doc.meta.parentNodeId,
    ...(goal?.label ? { activeFocusLabel: goal.label } : {}),
    ...(intentionLabel ? { intentionLabel } : {}),
    ...(activeHorizonCount > 0 ? { horizonCount: activeHorizonCount } : {}),
    ...(rootSourceMapIds.length > 0 ? { rootSourceMapIds } : {}),
    ...(sproutedMapIds.length > 0 ? { sproutedMapIds } : {}),
    ...(pulseCounters.tensionCount > 0 ? { tensionCount: pulseCounters.tensionCount } : {}),
    ...(pulseCounters.openQuestionCount > 0
      ? { openQuestionCount: pulseCounters.openQuestionCount }
      : {}),
    ...(pulseCounters.unverifiedAssumptionCount > 0
      ? { unverifiedAssumptionCount: pulseCounters.unverifiedAssumptionCount }
      : {}),
    ...(pulseCounters.linkedSubmapIds.length > 0
      ? { linkedSubmapIds: pulseCounters.linkedSubmapIds }
      : {}),
    ...(doc.settings.themeId ? { themeId: doc.settings.themeId } : {}),
    ...(doc.settings.backgroundColor ? { backgroundColor: doc.settings.backgroundColor } : {}),
    ...(doc.settings.viewMode ? { viewMode: doc.settings.viewMode } : {}),
    previewSvg: renderPreviewSvg(doc),
  };
}

export function clearMapAssetCache(mapId: string) {
  for (const key of Array.from(objectUrlCache.keys())) {
    if (key.startsWith(`${mapId}:`)) {
      const url = objectUrlCache.get(key);
      if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
      objectUrlCache.delete(key);
      bytesCache.delete(key);
    }
  }
}

registerEphemeralCacheHooks({
  registerAsset: registerAssetInMemoryCache,
  clearAssets: clearMapAssetCache,
});

export const mapRepository = {
  // Validate summaries before the first write. add() also guards against a
  // concurrent import in another tab after the preview was opened.
  async insertBackup(
    workspaces: Workspace[],
    maps: Array<{ document: MapDocument; assetBlobs: Record<string, Uint8Array> }>,
    seeds: SoilSeed[],
    replace: ReadonlySet<string> = new Set(),
  ): Promise<void> {
    const summaries = maps.map(({ document }) => buildMapSummary(document));
    if (!hasIndexedDB()) {
      for (const id of replace) {
        clearMapAssetCache(id);
        memoryYjsStates.delete(id);
        for (const [key, asset] of memoryAssets) if (asset.mapId === id) memoryAssets.delete(key);
      }
      for (const ws of workspaces) await this.saveWorkspace(ws);
      for (const { document, assetBlobs } of maps) await this.saveMap(document, assetBlobs);
      for (const seed of seeds) await this.saveSoilSeed(seed);
      return;
    }

    const db = await getDb();
    const tx = db.transaction(['workspaces', 'maps', 'summaries', 'assets', 'soilSeeds', 'yjsStates'], 'readwrite');
    const writes: Promise<unknown>[] = [];
    for (const id of replace) {
      const assets = tx.objectStore('assets');
      const keys = await assets.index('by-map').getAllKeys(id);
      for (const key of keys) writes.push(assets.delete(key));
      writes.push(tx.objectStore('yjsStates').delete(id));
    }
    for (const ws of workspaces) writes.push(tx.objectStore('workspaces').add(ws));
    for (const [index, { document: doc, assetBlobs }] of maps.entries()) {
      const write = replace.has(doc.id) ? 'put' : 'add';
      writes.push(tx.objectStore('maps')[write](doc), tx.objectStore('summaries')[write](summaries[index]));
      for (const [assetId, bytes] of Object.entries(assetBlobs)) {
        writes.push(tx.objectStore('assets').add({
          key: makeAssetKey(doc.id, assetId),
          mapId: doc.id,
          assetId,
          mimeType: doc.assets[assetId]?.mimeType ?? 'application/octet-stream',
          bytes,
        }));
      }
    }
    for (const seed of seeds) writes.push(tx.objectStore('soilSeeds').add(seed));
    await Promise.all([...writes, tx.done]);
    libraryChanged();
    for (const id of replace) clearMapAssetCache(id);
  },

  async listSummaries(): Promise<MapSummary[]> {
    if (!hasIndexedDB()) {
      return Array.from(memorySummaries.values()).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      );
    }
    const db = await getDb();
    const all = await db.getAll('summaries');
    return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  // Join by id in one batch, keeping native file handles out of the query cache.
  async listSummariesWithStorage(): Promise<MapSummary[]> {
    const summaries = await mapRepository.listSummaries();
    if (!summaries.length) return summaries;
    try {
      const files = hasIndexedDB()
        ? await (await getDb()).getAll('fileHandles')
        : Array.from(memoryFileHandles.values());
      const byId = new Map(files.map(file => [file.mapId, file]));
      return summaries.map((map): MapSummary => {
        const file = byId.get(map.id);
        if (!file) return map;
        const state = !file.handle ? 'download'
          : !file.documentUpdatedAt ? 'linked'
          : file.documentUpdatedAt === map.updatedAt ? 'saved' : 'changed';
        return {
          ...map,
          localFile: {
            state,
            name: file.fileName,
            ...(file.filePath ? { path: file.filePath } : {}),
            savedAt: file.updatedAt,
          },
        };
      });
    } catch {
      return summaries.map(map => ({ ...map, localFile: { state: 'unknown' } }));
    }
  },

  async saveMap(
    doc: MapDocument,
    newAssets?: Record<string, Uint8Array>,
  ): Promise<MapSummary> {
    if (isEphemeralMap(doc.id)) {
      updateEphemeralDocument(doc.id, doc, newAssets, false);
      return buildMapSummary(doc);
    }
    const effectiveTitle = resolveEffectiveMapTitle(doc);
    const docToSave: MapDocument =
      !doc.meta.titleCustomized && !doc.meta.sourceImxVersion && doc.meta.title !== effectiveTitle
        ? { ...doc, meta: { ...doc.meta, title: effectiveTitle } }
        : doc;
    const summary = buildMapSummary(docToSave);

    if (newAssets) {
      for (const [assetId, bytes] of Object.entries(newAssets)) {
        const mimeType = docToSave.assets[assetId]?.mimeType ?? 'image/png';
        registerAssetInMemoryCache(docToSave.id, assetId, bytes, mimeType);
      }
    }

    if (!hasIndexedDB()) {
      memoryMaps.set(docToSave.id, structuredClone(docToSave));
      memorySummaries.set(docToSave.id, summary);
      if (newAssets) {
        for (const [assetId, bytes] of Object.entries(newAssets)) {
          const key = makeAssetKey(docToSave.id, assetId);
          memoryAssets.set(key, {
            key,
            mapId: docToSave.id,
            assetId,
            mimeType: docToSave.assets[assetId]?.mimeType ?? 'image/png',
            bytes,
          });
        }
      }
      return summary;
    }

    const db = await getDb();
    const tx = db.transaction(['maps', 'summaries', 'assets'], 'readwrite');
    await tx.objectStore('maps').put(docToSave);
    await tx.objectStore('summaries').put(summary);
    if (newAssets) {
      const assetStore = tx.objectStore('assets');
      for (const [assetId, bytes] of Object.entries(newAssets)) {
        const key = makeAssetKey(doc.id, assetId);
        await assetStore.put({
          key,
          mapId: doc.id,
          assetId,
          mimeType: doc.assets[assetId]?.mimeType ?? 'image/png',
          bytes,
        });
      }
    }
    await tx.done;
    libraryChanged();
    return summary;
  },

  async saveSingleAsset(
    mapId: string,
    assetId: string,
    bytes: Uint8Array,
    mimeType: string,
  ): Promise<string> {
    if (isEphemeralMap(mapId)) {
      return putEphemeralAsset(mapId, assetId, bytes, mimeType);
    }
    const url = registerAssetInMemoryCache(mapId, assetId, bytes, mimeType);
    const key = makeAssetKey(mapId, assetId);

    if (!hasIndexedDB()) {
      memoryAssets.set(key, { key, mapId, assetId, mimeType, bytes });
      return url;
    }

    const db = await getDb();
    await db.put('assets', { key, mapId, assetId, mimeType, bytes });
    libraryChanged();
    return url;
  },

  async loadMapWithAssets(mapId: string): Promise<{
    document: MapDocument;
    assetBlobs: Record<string, Uint8Array>;
  } | null> {
    if (isEphemeralMap(mapId)) {
      return loadEphemeralBundle(mapId);
    }
    if (!hasIndexedDB()) {
      const doc = memoryMaps.get(mapId);
      if (!doc) return null;
      const assetBlobs: Record<string, Uint8Array> = {};
      for (const rec of memoryAssets.values()) {
        if (rec.mapId === mapId) {
          assetBlobs[rec.assetId] = rec.bytes;
          registerAssetInMemoryCache(mapId, rec.assetId, rec.bytes, rec.mimeType);
        }
      }
      return {
        document: migrateLegacyStickyLeafletsInDocument(structuredClone(doc)),
        assetBlobs,
      };
    }

    const db = await getDb();
    const doc = await db.get('maps', mapId);
    if (!doc) return null;

    const records = await db.getAllFromIndex('assets', 'by-map', mapId);
    const assetBlobs: Record<string, Uint8Array> = {};
    for (const rec of records) {
      assetBlobs[rec.assetId] = rec.bytes;
      registerAssetInMemoryCache(mapId, rec.assetId, rec.bytes, rec.mimeType);
    }

    return {
      document: migrateLegacyStickyLeafletsInDocument(doc),
      assetBlobs,
    };
  },

  async deleteMap(mapId: string): Promise<void> {
    if (isEphemeralMap(mapId)) {
      clearMapAssetCache(mapId);
      return;
    }
    clearMapAssetCache(mapId);
    if (!hasIndexedDB()) {
      memoryMaps.delete(mapId);
      memoryFileHandles.delete(mapId);
      memorySummaries.delete(mapId);
      memoryYjsStates.delete(mapId);
      for (const key of Array.from(memoryAssets.keys())) {
        if (key.startsWith(`${mapId}:`)) memoryAssets.delete(key);
      }
      for (const [sid, snap] of Array.from(memorySnapshots.entries())) {
        if (snap.mapId === mapId) memorySnapshots.delete(sid);
      }
      return;
    }

    const db = await getDb();
    const tx = db.transaction(
      ['maps', 'summaries', 'assets', 'yjsStates', 'fileHandles', 'snapshots'],
      'readwrite',
    );
    await tx.objectStore('maps').delete(mapId);
    await tx.objectStore('summaries').delete(mapId);
    await tx.objectStore('yjsStates').delete(mapId);
    await tx.objectStore('fileHandles').delete(mapId);
    const assetStore = tx.objectStore('assets');
    const keys = await assetStore.index('by-map').getAllKeys(mapId);
    for (const k of keys) {
      await assetStore.delete(k);
    }
    const snapStore = tx.objectStore('snapshots');
    const snapKeys = await snapStore.index('by-map').getAllKeys(mapId);
    for (const sk of snapKeys) {
      await snapStore.delete(sk);
    }
    await tx.done;
    libraryChanged();
  },

  async saveYjsState(mapId: string, updateBytes: Uint8Array): Promise<void> {
    if (isEphemeralMap(mapId)) return;
    const rec: StoredYjsRecord = {
      mapId,
      updateBytes,
      updatedAt: new Date().toISOString(),
    };
    if (!hasIndexedDB()) {
      memoryYjsStates.set(mapId, rec);
      return;
    }
    const db = await getDb();
    await db.put('yjsStates', rec);
  },

  async loadYjsState(mapId: string): Promise<Uint8Array | null> {
    if (isEphemeralMap(mapId)) return null;
    if (!hasIndexedDB()) {
      return memoryYjsStates.get(mapId)?.updateBytes ?? null;
    }
    const db = await getDb();
    const rec = await db.get('yjsStates', mapId);
    return rec?.updateBytes ?? null;
  },

  async listWorkspaces(): Promise<Workspace[]> {
    if (!hasIndexedDB()) {
      if (!memoryWorkspaces.has(DEFAULT_WORKSPACE_ID)) {
        memoryWorkspaces.set(DEFAULT_WORKSPACE_ID, createDefaultWorkspace());
      }
      return Array.from(memoryWorkspaces.values()).sort((a, b) => {
        if (a.id === DEFAULT_WORKSPACE_ID) return -1;
        if (b.id === DEFAULT_WORKSPACE_ID) return 1;
        return a.createdAt.localeCompare(b.createdAt);
      });
    }

    const db = await getDb();
    const all = await db.getAll('workspaces');
    if (!all.some((w) => w.id === DEFAULT_WORKSPACE_ID)) {
      const def = createDefaultWorkspace();
      await db.put('workspaces', def);
      all.unshift(def);
    }
    return all.sort((a, b) => {
      if (a.id === DEFAULT_WORKSPACE_ID) return -1;
      if (b.id === DEFAULT_WORKSPACE_ID) return 1;
      return a.createdAt.localeCompare(b.createdAt);
    });
  },

  async saveWorkspace(workspace: Workspace): Promise<Workspace> {
    const next: Workspace = {
      ...workspace,
      updatedAt: new Date().toISOString(),
    };
    if (!hasIndexedDB()) {
      memoryWorkspaces.set(next.id, structuredClone(next));
      return next;
    }
    const db = await getDb();
    await db.put('workspaces', next);
    libraryChanged();
    return next;
  },

  async deleteWorkspace(workspaceId: string): Promise<void> {
    if (workspaceId === DEFAULT_WORKSPACE_ID) return;

    // Переводим все карты удаляемого пространства в основное, чтобы данные не терялись
    if (!hasIndexedDB()) {
      memoryWorkspaces.delete(workspaceId);
      for (const [id, doc] of memoryMaps.entries()) {
        if (removeSpace(doc.meta, workspaceId)) {
          doc.meta.updatedAt = new Date().toISOString();
          memorySummaries.set(id, buildMapSummary(doc));
        }
      }
      return;
    }

    const db = await getDb();
    const tx = db.transaction(['workspaces', 'maps', 'summaries'], 'readwrite');
    await tx.objectStore('workspaces').delete(workspaceId);
    const allMaps = await tx.objectStore('maps').getAll();
    for (const doc of allMaps) {
      if (removeSpace(doc.meta, workspaceId)) {
        doc.meta.updatedAt = new Date().toISOString();
        await tx.objectStore('maps').put(doc);
        await tx.objectStore('summaries').put(buildMapSummary(doc));
      }
    }
    await tx.done;
    libraryChanged();
  },

  async moveMapToWorkspace(mapId: string, workspaceId: string, additional: string[] = []): Promise<void> {
    if (isEphemeralMap(mapId)) return;
    const targetWsId = workspaceId || DEFAULT_WORKSPACE_ID;
    if (!hasIndexedDB()) {
      const doc = memoryMaps.get(mapId);
      if (!doc) return;
      setMapSpaces(doc.meta, [targetWsId, ...additional]);
      doc.meta.updatedAt = new Date().toISOString();
      memorySummaries.set(mapId, buildMapSummary(doc));
      return;
    }

    const db = await getDb();
    const tx = db.transaction(['maps', 'summaries'], 'readwrite');
    const doc = await tx.objectStore('maps').get(mapId);
    if (doc) {
      setMapSpaces(doc.meta, [targetWsId, ...additional]);
      doc.meta.updatedAt = new Date().toISOString();
      await tx.objectStore('maps').put(doc);
      await tx.objectStore('summaries').put(buildMapSummary(doc));
    }
    await tx.done;
    libraryChanged();
  },

  async saveFileHandle(
    mapId: string,
    handle: unknown,
    fileName: string,
    documentUpdatedAt?: string,
    filePath?: string,
  ): Promise<void> {
    if (isEphemeralMap(mapId)) return;
    let resolvedPath = filePath;
    if (resolvedPath === undefined) {
      const existing = hasIndexedDB()
        ? await (await getDb()).get('fileHandles', mapId)
        : memoryFileHandles.get(mapId);
      if (existing?.filePath && existing.fileName === fileName) {
        resolvedPath = existing.filePath;
      }
    }
    const rec: StoredFileHandleRecord = {
      mapId,
      handle,
      documentUpdatedAt,
      fileName,
      ...(resolvedPath ? { filePath: resolvedPath } : {}),
      updatedAt: new Date().toISOString(),
    };
    if (!hasIndexedDB()) {
      memoryFileHandles.set(mapId, rec);
      return;
    }
    const db = await getDb();
    await db.put('fileHandles', rec);
  },

  async loadFileHandle(
    mapId: string,
  ): Promise<{ handle: unknown; fileName: string } | null> {
    if (isEphemeralMap(mapId)) return null;
    if (!hasIndexedDB()) {
      const rec = memoryFileHandles.get(mapId);
      return rec?.handle ? { handle: rec.handle, fileName: rec.fileName } : null;
    }
    const db = await getDb();
    const rec = await db.get('fileHandles', mapId);
    return rec?.handle ? { handle: rec.handle, fileName: rec.fileName } : null;
  },

  async clearFileHandle(mapId: string): Promise<void> {
    if (isEphemeralMap(mapId)) return;
    if (!hasIndexedDB()) {
      memoryFileHandles.delete(mapId);
      return;
    }
    const db = await getDb();
    await db.delete('fileHandles', mapId);
  },

  async listSnapshots(mapId: string): Promise<MapSnapshot[]> {
    if (isEphemeralMap(mapId)) return [];
    if (!hasIndexedDB()) {
      return Array.from(memorySnapshots.values())
        .filter((s) => s.mapId === mapId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((s) => structuredClone(s));
    }
    const db = await getDb();
    const list = await db.getAllFromIndex('snapshots', 'by-map', mapId);
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async saveSnapshot(
    doc: MapDocument,
    options?: { label?: string; kind?: MapSnapshotKind },
  ): Promise<MapSnapshot> {
    if (isEphemeralMap(doc.id)) {
      return {
        id: createId({ entity: 'snapshot', origin: 'system' }),
        mapId: doc.id,
        label: options?.label?.trim() || 'Сейф-режим',
        kind: options?.kind ?? 'manual',
        createdAt: new Date().toISOString(),
        nodeCount: Object.keys(doc.nodes).length,
        relCount: doc.relationships?.length ?? 0,
        previewSvg: '',
        document: doc,
      };
    }
    const kind: MapSnapshotKind = options?.kind ?? 'manual';
    const createdAt = new Date().toISOString();
    const cleanedLabel = options?.label?.trim();
    const fallbackLabel =
      kind === 'auto'
        ? 'Автоснимок'
        : `Версия от ${new Date(createdAt).toLocaleTimeString('ru-RU', {
            hour: '2-digit',
            minute: '2-digit',
          })}`;

    const snapshot: MapSnapshot = {
      id: createId({ entity: 'snapshot', origin: kind === 'auto' ? 'system' : 'manual' }),
      mapId: doc.id,
      label: cleanedLabel || fallbackLabel,
      kind,
      createdAt,
      nodeCount: Object.keys(doc.nodes).length,
      relCount: doc.relationships?.length ?? 0,
      previewSvg: renderPreviewSvg(doc),
      document: structuredClone(doc),
    };

    if (!hasIndexedDB()) {
      memorySnapshots.set(snapshot.id, structuredClone(snapshot));
      if (kind === 'auto') {
        const autos = Array.from(memorySnapshots.values())
          .filter((s) => s.mapId === doc.id && s.kind === 'auto')
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        for (const stale of autos.slice(MAX_AUTO_SNAPSHOTS_PER_MAP)) {
          memorySnapshots.delete(stale.id);
        }
      }
      return snapshot;
    }

    const db = await getDb();
    const tx = db.transaction('snapshots', 'readwrite');
    await tx.store.put(snapshot);
    if (kind === 'auto') {
      const existing = await tx.store.index('by-map').getAll(doc.id);
      const autos = existing
        .filter((s) => s.kind === 'auto')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      for (const stale of autos.slice(MAX_AUTO_SNAPSHOTS_PER_MAP)) {
        await tx.store.delete(stale.id);
      }
    }
    await tx.done;
    return snapshot;
  },

  async renameSnapshot(snapshotId: string, label: string): Promise<MapSnapshot | null> {
    const cleaned = label.trim();
    if (!cleaned) return null;

    if (!hasIndexedDB()) {
      const existing = memorySnapshots.get(snapshotId);
      if (!existing) return null;
      const next: MapSnapshot = { ...existing, label: cleaned, kind: 'manual' };
      memorySnapshots.set(snapshotId, next);
      return structuredClone(next);
    }

    const db = await getDb();
    const existing = await db.get('snapshots', snapshotId);
    if (!existing) return null;
    const next: MapSnapshot = { ...existing, label: cleaned, kind: 'manual' };
    await db.put('snapshots', next);
    return next;
  },

  async deleteSnapshot(snapshotId: string): Promise<void> {
    if (!hasIndexedDB()) {
      memorySnapshots.delete(snapshotId);
      return;
    }
    const db = await getDb();
    await db.delete('snapshots', snapshotId);
  },

  async clearAutoSnapshots(mapId: string): Promise<void> {
    if (!hasIndexedDB()) {
      for (const [sid, snap] of Array.from(memorySnapshots.entries())) {
        if (snap.mapId === mapId && snap.kind === 'auto') {
          memorySnapshots.delete(sid);
        }
      }
      return;
    }
    const db = await getDb();
    const tx = db.transaction('snapshots', 'readwrite');
    const all = await tx.store.index('by-map').getAll(mapId);
    for (const snap of all) {
      if (snap.kind === 'auto') {
        await tx.store.delete(snap.id);
      }
    }
    await tx.done;
  },

  async listSoilSeeds(): Promise<SoilSeed[]> {
    if (!hasIndexedDB()) {
      return Array.from(memorySoilSeeds.values())
        .map((s) => structuredClone(s))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    const db = await getDb();
    const all = await db.getAll('soilSeeds');
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async saveSoilSeed(seed: SoilSeed): Promise<SoilSeed> {
    if (seed.originMapId && isEphemeralMap(seed.originMapId)) {
      return seed;
    }
    const next: SoilSeed = {
      ...structuredClone(seed),
      updatedAt: seed.updatedAt || new Date().toISOString(),
    };
    if (!hasIndexedDB()) {
      memorySoilSeeds.set(next.id, structuredClone(next));
      return next;
    }
    const db = await getDb();
    await db.put('soilSeeds', next);
    libraryChanged();
    return next;
  },

  async deleteSoilSeed(seedId: string): Promise<void> {
    if (!hasIndexedDB()) {
      memorySoilSeeds.delete(seedId);
      return;
    }
    const db = await getDb();
    await db.delete('soilSeeds', seedId);
    libraryChanged();
  },

  async clearSoilSeeds(): Promise<void> {
    if (!hasIndexedDB()) {
      memorySoilSeeds.clear();
      memoryValenceVectors.clear();
      return;
    }
    const db = await getDb();
    const tx = db.transaction(['soilSeeds', 'valenceVectors'], 'readwrite');
    await tx.objectStore('soilSeeds').clear();
    await tx.objectStore('valenceVectors').clear();
    await tx.done;
    libraryChanged();
  },

  async saveValenceVector(params: {
    entityKey: string;
    modelSignature: string;
    vector: readonly number[];
  }): Promise<void> {
    const cacheKey = `${params.entityKey}:${params.modelSignature}`;
    const rec: StoredValenceVectorRecord = {
      cacheKey,
      entityKey: params.entityKey,
      modelSignature: params.modelSignature,
      vector: Array.from(params.vector),
      updatedAt: new Date().toISOString(),
    };
    if (!hasIndexedDB()) {
      memoryValenceVectors.set(cacheKey, rec);
      return;
    }
    const db = await getDb();
    await db.put('valenceVectors', rec);
  },

  async getValenceVector(
    entityKey: string,
    modelSignature: string,
  ): Promise<number[] | null> {
    const cacheKey = `${entityKey}:${modelSignature}`;
    if (!hasIndexedDB()) {
      const rec = memoryValenceVectors.get(cacheKey);
      return rec ? [...rec.vector] : null;
    }
    const db = await getDb();
    const rec = await db.get('valenceVectors', cacheKey);
    return rec ? [...rec.vector] : null;
  },
};
