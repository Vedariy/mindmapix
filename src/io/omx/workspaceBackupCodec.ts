// SPDX-License-Identifier: MIT

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { createId } from '../../core/model/document';
import {
  DEFAULT_WORKSPACE_ID,
  type MapDocument,
  type Workspace,
} from '../../core/model/types';
import { mapRepository } from '../storage/mapRepository';

export const WORKSPACE_BACKUP_FORMAT = 'mindmapix-workspace-backup' as const;

export interface WorkspaceBackupManifest {
  format: typeof WORKSPACE_BACKUP_FORMAT;
  schemaVersion: 1;
  exportedAt: string;
  scope: 'workspace' | 'library';
  workspaces: Workspace[];
  mapIds: string[];
}

export interface WorkspaceBackupPayload {
  manifest: WorkspaceBackupManifest;
  maps: Array<{
    document: MapDocument;
    assetBlobs: Record<string, Uint8Array>;
  }>;
}

export function encodeWorkspaceBackup(params: {
  scope: 'workspace' | 'library';
  workspaces: Workspace[];
  maps: Array<{
    document: MapDocument;
    assetBlobs: Record<string, Uint8Array>;
  }>;
}): Uint8Array {
  const manifest: WorkspaceBackupManifest = {
    format: WORKSPACE_BACKUP_FORMAT,
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    scope: params.scope,
    workspaces: params.workspaces,
    mapIds: params.maps.map((m) => m.document.id),
  };

  const entries: Record<string, Uint8Array> = {
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
  };

  for (const { document: doc, assetBlobs } of params.maps) {
    entries[`maps/${doc.id}/document.json`] = strToU8(JSON.stringify(doc, null, 2));
    for (const [assetId, bytes] of Object.entries(assetBlobs)) {
      if (doc.assets[assetId] && bytes.byteLength > 0) {
        entries[`maps/${doc.id}/assets/${assetId}`] = bytes;
      }
    }
  }

  return zipSync(entries, { level: 6 });
}

export function isWorkspaceBackupArchive(input: ArrayBuffer | Uint8Array): boolean {
  try {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return false;
    const files = unzipSync(bytes);
    const manifestBytes = files['manifest.json'];
    if (!manifestBytes) return false;
    const parsed = JSON.parse(strFromU8(manifestBytes)) as Partial<WorkspaceBackupManifest>;
    return parsed?.format === WORKSPACE_BACKUP_FORMAT && parsed?.schemaVersion === 1;
  } catch {
    return false;
  }
}

export function decodeWorkspaceBackup(input: ArrayBuffer | Uint8Array): WorkspaceBackupPayload {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const files = unzipSync(bytes);

  const manifestBytes = files['manifest.json'];
  if (!manifestBytes) {
    throw new Error('Архив бэкапа не содержит manifest.json');
  }
  const manifest = JSON.parse(strFromU8(manifestBytes)) as WorkspaceBackupManifest;
  if (manifest?.format !== WORKSPACE_BACKUP_FORMAT || manifest?.schemaVersion !== 1) {
    throw new Error('Неподдерживаемый формат архива бэкапа mindmapix');
  }

  const maps: WorkspaceBackupPayload['maps'] = [];
  for (const mapId of manifest.mapIds) {
    const docBytes = files[`maps/${mapId}/document.json`];
    if (!docBytes) continue;
    const doc = JSON.parse(strFromU8(docBytes)) as MapDocument;
    if (!doc || doc.schemaVersion !== 1 || !doc.nodes) continue;

    const assetBlobs: Record<string, Uint8Array> = {};
    const prefix = `maps/${mapId}/assets/`;
    for (const [path, fileBytes] of Object.entries(files)) {
      if (path.startsWith(prefix) && fileBytes.byteLength > 0) {
        const assetId = path.slice(prefix.length).trim();
        if (assetId) {
          assetBlobs[assetId] = fileBytes;
        }
      }
    }

    maps.push({ document: doc, assetBlobs });
  }

  return { manifest, maps };
}

/**
 * Экспортирует либо одно выбранное пространство (вместе со всеми вложенными Sub-maps,
 * на которые ведут узлы!), либо всю библиотеку целиком в единый ZIP-архив.
 */
export async function buildWorkspaceBackupArchive(params: {
  workspaceId?: string | 'all';
}): Promise<{ bytes: Uint8Array; fileName: string; mapCount: number; workspaceCount: number }> {
  const allWorkspaces = await mapRepository.listWorkspaces();
  const allSummaries = await mapRepository.listSummaries();

  const isWholeLibrary = !params.workspaceId || params.workspaceId === 'all';
  const targetWorkspace = isWholeLibrary
    ? null
    : allWorkspaces.find((w) => w.id === params.workspaceId) ?? null;

  const initialMapIds = isWholeLibrary
    ? allSummaries.map((s) => s.id)
    : allSummaries
        .filter((s) => (s.workspaceId ?? DEFAULT_WORKSPACE_ID) === params.workspaceId)
        .map((s) => s.id);

  // Рекурсивно подтягиваем все связанные вложенные подкарты (linkedMapId), чтобы не было битых порталов
  const loadedMaps = new Map<
    string,
    { document: MapDocument; assetBlobs: Record<string, Uint8Array> }
  >();
  const queue = [...initialMapIds];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (loadedMaps.has(id)) continue;
    const loaded = await mapRepository.loadMapWithAssets(id);
    if (!loaded) continue;
    loadedMaps.set(id, loaded);

    for (const node of Object.values(loaded.document.nodes)) {
      const linked = node.attachments.linkedMapId;
      if (linked && !loadedMaps.has(linked)) {
        queue.push(linked);
      }
    }
  }

  const includedWorkspaceIds = new Set<string>();
  if (targetWorkspace) includedWorkspaceIds.add(targetWorkspace.id);
  for (const { document: doc } of loadedMaps.values()) {
    includedWorkspaceIds.add(doc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID);
  }

  const exportedWorkspaces = isWholeLibrary
    ? allWorkspaces
    : allWorkspaces.filter((w) => includedWorkspaceIds.has(w.id));

  const bytes = encodeWorkspaceBackup({
    scope: isWholeLibrary ? 'library' : 'workspace',
    workspaces: exportedWorkspaces,
    maps: Array.from(loadedMaps.values()),
  });

  const dateSlug = new Date().toISOString().slice(0, 10);
  const rawSlug = isWholeLibrary
    ? `mindmapix_library_${dateSlug}`
    : `${targetWorkspace?.name || 'workspace'}_${dateSlug}`;
  const cleanSlug =
    rawSlug
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, '_') || 'mindmapix_backup';

  return {
    bytes,
    fileName: `${cleanSlug}.mindmapix.zip`,
    mapCount: loadedMaps.size,
    workspaceCount: exportedWorkspaces.length,
  };
}

/**
 * Восстанавливает бэкап пространства/библиотеки в локальный IndexedDB.
 * При коллизии ID существующих карт безопасно переназначает ID и атомарно перелинковывает
 * все `parentMapId` и `node.attachments.linkedMapId`, сохраняя 100% целостность вложенных подкарт!
 */
export async function restoreWorkspaceBackupToRepository(
  input: ArrayBuffer | Uint8Array,
): Promise<{
  restoredWorkspaces: number;
  restoredMaps: number;
  firstMapId: string | null;
  primaryWorkspaceId: string | null;
}> {
  const payload = decodeWorkspaceBackup(input);
  const existingWorkspaces = await mapRepository.listWorkspaces();
  const existingSummaries = await mapRepository.listSummaries();
  const existingWsIds = new Set(existingWorkspaces.map((w) => w.id));
  const existingMapIds = new Set(existingSummaries.map((s) => s.id));

  // 1. Восстанавливаем пространства (повторно используя существующие по ID)
  let restoredWorkspaces = 0;
  const wsIdMap = new Map<string, string>();
  let primaryWorkspaceId: string | null = null;

  for (const ws of payload.manifest.workspaces) {
    if (ws.id === DEFAULT_WORKSPACE_ID) {
      wsIdMap.set(ws.id, DEFAULT_WORKSPACE_ID);
      if (!primaryWorkspaceId) primaryWorkspaceId = DEFAULT_WORKSPACE_ID;
      continue;
    }
    if (existingWsIds.has(ws.id)) {
      wsIdMap.set(ws.id, ws.id);
      if (!primaryWorkspaceId) primaryWorkspaceId = ws.id;
    } else {
      await mapRepository.saveWorkspace(ws);
      existingWsIds.add(ws.id);
      wsIdMap.set(ws.id, ws.id);
      restoredWorkspaces += 1;
      if (!primaryWorkspaceId) primaryWorkspaceId = ws.id;
    }
  }

  // 2. Готовим таблицу переназначения ID карт (если карта с таким ID уже есть локально)
  const mapIdRemap = new Map<string, string>();
  for (const { document: doc } of payload.maps) {
    const nextId = existingMapIds.has(doc.id) ? createId() : doc.id;
    mapIdRemap.set(doc.id, nextId);
    existingMapIds.add(nextId);
  }

  // 3. Сохраняем карты с перелинкованными `parentMapId`, `workspaceId` и `linkedMapId`
  let firstMapId: string | null = null;
  for (const { document: rawDoc, assetBlobs } of payload.maps) {
    const doc = structuredClone(rawDoc);
    doc.id = mapIdRemap.get(rawDoc.id) ?? rawDoc.id;

    const origWs = doc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID;
    doc.meta.workspaceId = wsIdMap.get(origWs) ?? DEFAULT_WORKSPACE_ID;

    if (doc.meta.parentMapId && mapIdRemap.has(doc.meta.parentMapId)) {
      doc.meta.parentMapId = mapIdRemap.get(doc.meta.parentMapId);
    }

    if (doc.meta.horizon?.possibilities) {
      for (const possibility of doc.meta.horizon.possibilities) {
        if (possibility.spawnedMapId && mapIdRemap.has(possibility.spawnedMapId)) {
          possibility.spawnedMapId = mapIdRemap.get(possibility.spawnedMapId);
        }
      }
    }

    if (doc.meta.rootOrigins) {
      for (const origin of doc.meta.rootOrigins) {
        if (origin.sourceMapId && mapIdRemap.has(origin.sourceMapId)) {
          origin.sourceMapId = mapIdRemap.get(origin.sourceMapId)!;
        }
      }
    }

    for (const node of Object.values(doc.nodes)) {
      if (node.attachments.linkedMapId && mapIdRemap.has(node.attachments.linkedMapId)) {
        node.attachments.linkedMapId = mapIdRemap.get(node.attachments.linkedMapId);
      }
    }

    await mapRepository.saveMap(doc, assetBlobs);
    if (!firstMapId) firstMapId = doc.id;
  }

  return {
    restoredWorkspaces,
    restoredMaps: payload.maps.length,
    firstMapId,
    primaryWorkspaceId,
  };
}
