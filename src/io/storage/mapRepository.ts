import { type IDBPDatabase, openDB } from 'idb';
import type { MapDocument, MapSummary } from '../../core/model/types';
import { renderPreviewSvg } from '../exporters/svgExporter';

const DB_NAME = 'mindmapix-db';
const DB_VERSION = 2;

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
  return {
    id: doc.id,
    title: doc.meta.title,
    createdAt: doc.meta.createdAt,
    updatedAt: doc.meta.updatedAt,
    nodeCount: Object.keys(doc.nodes).length,
    rootCount: doc.rootIds.length,
    sourceImxVersion: doc.meta.sourceImxVersion,
    previewSvg: renderPreviewSvg(doc),
  };
}

export const mapRepository = {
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

  async saveMap(
    doc: MapDocument,
    newAssets?: Record<string, Uint8Array>,
  ): Promise<MapSummary> {
    const summary = buildMapSummary(doc);

    if (newAssets) {
      for (const [assetId, bytes] of Object.entries(newAssets)) {
        const mimeType = doc.assets[assetId]?.mimeType ?? 'image/png';
        registerAssetInMemoryCache(doc.id, assetId, bytes, mimeType);
      }
    }

    if (!hasIndexedDB()) {
      memoryMaps.set(doc.id, structuredClone(doc));
      memorySummaries.set(doc.id, summary);
      if (newAssets) {
        for (const [assetId, bytes] of Object.entries(newAssets)) {
          const key = makeAssetKey(doc.id, assetId);
          memoryAssets.set(key, {
            key,
            mapId: doc.id,
            assetId,
            mimeType: doc.assets[assetId]?.mimeType ?? 'image/png',
            bytes,
          });
        }
      }
      return summary;
    }

    const db = await getDb();
    const tx = db.transaction(['maps', 'summaries', 'assets'], 'readwrite');
    await tx.objectStore('maps').put(doc);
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
    return summary;
  },

  async saveSingleAsset(
    mapId: string,
    assetId: string,
    bytes: Uint8Array,
    mimeType: string,
  ): Promise<string> {
    const url = registerAssetInMemoryCache(mapId, assetId, bytes, mimeType);
    const key = makeAssetKey(mapId, assetId);

    if (!hasIndexedDB()) {
      memoryAssets.set(key, { key, mapId, assetId, mimeType, bytes });
      return url;
    }

    const db = await getDb();
    await db.put('assets', { key, mapId, assetId, mimeType, bytes });
    return url;
  },

  async loadMapWithAssets(mapId: string): Promise<{
    document: MapDocument;
    assetBlobs: Record<string, Uint8Array>;
  } | null> {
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
      return { document: structuredClone(doc), assetBlobs };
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

    return { document: doc, assetBlobs };
  },

  async deleteMap(mapId: string): Promise<void> {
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

    if (!hasIndexedDB()) {
      memoryMaps.delete(mapId);
      memorySummaries.delete(mapId);
      memoryYjsStates.delete(mapId);
      for (const key of Array.from(memoryAssets.keys())) {
        if (key.startsWith(`${mapId}:`)) memoryAssets.delete(key);
      }
      return;
    }

    const db = await getDb();
    const tx = db.transaction(['maps', 'summaries', 'assets', 'yjsStates'], 'readwrite');
    await tx.objectStore('maps').delete(mapId);
    await tx.objectStore('summaries').delete(mapId);
    await tx.objectStore('yjsStates').delete(mapId);
    const assetStore = tx.objectStore('assets');
    const keys = await assetStore.index('by-map').getAllKeys(mapId);
    for (const k of keys) {
      await assetStore.delete(k);
    }
    await tx.done;
  },

  async saveYjsState(mapId: string, updateBytes: Uint8Array): Promise<void> {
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
    if (!hasIndexedDB()) {
      return memoryYjsStates.get(mapId)?.updateBytes ?? null;
    }
    const db = await getDb();
    const rec = await db.get('yjsStates', mapId);
    return rec?.updateBytes ?? null;
  },
};
