// SPDX-License-Identifier: MIT
import { mapSpaces, setMapSpaces } from '../../core/model/mapSpaces';

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { createId } from '../../core/model/document';
import { remapThoughtLinks } from '../../core/model/thoughtSpace';
import {
  DEFAULT_WORKSPACE_ID,
  type MapDocument,
  type SoilSeed,
  type Workspace,
} from '../../core/model/types';
import { type Layout, subsetLayout, mergeLayout, parseLayout } from '../storage/universeLayout';
import { mapRepository } from '../storage/mapRepository';

export const WORKSPACE_BACKUP_FORMAT = 'mindmapix-workspace-backup' as const;

export interface WorkspaceBackupManifest {
  format: typeof WORKSPACE_BACKUP_FORMAT;
  schemaVersion: 1;
  exportedAt: string;
  scope: 'workspace' | 'library';
  workspaces: Workspace[];
  mapIds: string[];
  soilSeedCount?: number;
  universe?: Layout;
}

export interface WorkspaceBackupPayload {
  manifest: WorkspaceBackupManifest;
  maps: Array<{
    document: MapDocument;
    assetBlobs: Record<string, Uint8Array>;
  }>;
  soilSeeds?: SoilSeed[];
}

export interface BackupContents {
  universe?: Layout;
  scope: 'workspace' | 'library';
  workspaces: Workspace[];
  maps: Array<{
    document: MapDocument;
    assetBlobs: Record<string, Uint8Array>;
  }>;
  soilSeeds?: SoilSeed[];
}

export function encodeWorkspaceBackup(params: BackupContents): Uint8Array {
  const soilSeeds = params.soilSeeds ?? [];
  const manifest: WorkspaceBackupManifest = {
    format: WORKSPACE_BACKUP_FORMAT,
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    scope: params.scope,
    universe: params.universe,
    workspaces: params.workspaces,
    mapIds: params.maps.map((m) => m.document.id),
    ...(soilSeeds.length > 0 ? { soilSeedCount: soilSeeds.length } : {}),
  };

  const entries: Record<string, Uint8Array> = {
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
  };

  if (soilSeeds.length > 0) {
    entries['soilSeeds.json'] = strToU8(JSON.stringify(soilSeeds, null, 2));
  }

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

  if (
    !Array.isArray(manifest.mapIds) ||
    new Set(manifest.mapIds).size !== manifest.mapIds.length ||
    !manifest.mapIds.every((id) => typeof id === 'string' && id.length > 0) ||
    !Array.isArray(manifest.workspaces) ||
    !manifest.workspaces.every(
      (ws) =>
        ws &&
        typeof ws.id === 'string' &&
        typeof ws.name === 'string' &&
        typeof ws.createdAt === 'string',
    )
  ) {
    throw new Error('Повреждён список карт или пространств.');
  }
  if (manifest.universe) manifest.universe = parseLayout(manifest.universe);
  const maps: WorkspaceBackupPayload['maps'] = [];
  for (const mapId of manifest.mapIds) {
    const docBytes = files[`maps/${mapId}/document.json`];
    if (!docBytes) throw new Error('В архиве отсутствует одна из карт.');
    const doc = JSON.parse(strFromU8(docBytes)) as MapDocument;
    if (
      doc?.id !== mapId ||
      doc.schemaVersion !== 1 ||
      !doc.nodes ||
      !doc.settings ||
      typeof doc.meta?.createdAt !== 'string' ||
      typeof doc.meta?.title !== 'string' ||
      typeof doc.meta?.updatedAt !== 'string' ||
      !Array.isArray(doc.rootIds) ||
      !doc.assets ||
      !Object.values(doc.nodes).every((n) => n?.attachments)
    ) {
      throw new Error('Одна из карт в архиве повреждена.');
    }

    const assetBlobs: Record<string, Uint8Array> = Object.create(null);
    const prefix = `maps/${mapId}/assets/`;
    for (const [path, fileBytes] of Object.entries(files)) {
      if (path.startsWith(prefix) && fileBytes.byteLength > 0) {
        const assetId = path.slice(prefix.length).trim();
        if (assetId && Object.hasOwn(doc.assets, assetId)) {
          assetBlobs[assetId] = fileBytes;
        }
      }
    }

    maps.push({ document: doc, assetBlobs });
  }

  let soilSeeds: SoilSeed[] | undefined;
  const soilBytes = files['soilSeeds.json'];
  if (soilBytes) {
    try {
      const parsedSeeds = JSON.parse(strFromU8(soilBytes)) as unknown;
      if (Array.isArray(parsedSeeds)) {
        soilSeeds = parsedSeeds.filter((s): s is SoilSeed =>
          Boolean(
            s &&
            typeof s === 'object' &&
            typeof (s as SoilSeed).id === 'string' &&
            typeof (s as SoilSeed).text === 'string',
          ),
        );
      }
    } catch {
      // Безопасно пропускаем битый файл семян, не блокируя восстановление карт
    }
  }

  if (manifest.soilSeedCount !== undefined && manifest.soilSeedCount !== (soilSeeds?.length ?? 0)) {
    throw new Error('Состав записей не совпадает с описанием архива.');
  }
  return {
    manifest,
    maps,
    ...(soilSeeds && soilSeeds.length > 0 ? { soilSeeds } : {}),
  };
}

/**
 * Экспортирует либо одно выбранное пространство (вместе со всеми вложенными Sub-maps,
 * на которые ведут узлы!), либо всю библиотеку целиком в единый ZIP-архив.
 */
export async function prepareWorkspaceBackup(params: {
  workspaceId?: string;
  currentMap?: BackupContents['maps'][number];
  signal?: AbortSignal;
}): Promise<BackupContents> {
  const allWorkspaces = await mapRepository.listWorkspaces();
  const allSummaries = await mapRepository.listSummaries();

  const isWholeLibrary = !params.workspaceId || params.workspaceId === 'all';
  const targetWorkspace = isWholeLibrary
    ? null
    : (allWorkspaces.find((w) => w.id === params.workspaceId) ?? null);

  const initialMapIds = isWholeLibrary
    ? allSummaries.map((s) => s.id)
    : allSummaries
        .filter((s) => mapSpaces(s).includes(params.workspaceId!))
        .map((s) => s.id);

  if (
    params.currentMap &&
    (isWholeLibrary ||
      mapSpaces(params.currentMap.document.meta).includes(params.workspaceId!))
  ) {
    initialMapIds.push(params.currentMap.document.id);
  }
  // Рекурсивно подтягиваем все связанные вложенные подкарты (linkedMapId), чтобы не было битых порталов
  const loadedMaps = new Map<
    string,
    { document: MapDocument; assetBlobs: Record<string, Uint8Array> }
  >();
  const queue = [...initialMapIds];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (loadedMaps.has(id)) continue;
    params.signal?.throwIfAborted();
    const loaded =
      params.currentMap?.document.id === id
        ? params.currentMap
        : await mapRepository.loadMapWithAssets(id);
    if (!loaded) {
      if (initialMapIds.includes(id))
        throw new Error('Состав карт изменился. Откройте панель заново.');
      continue;
    }
    loadedMaps.set(id, loaded);

    for (const node of Object.values(loaded.document.nodes)) {
      const linked = node.attachments.linkedMapId;
      // A map used as a thought is an independent source. Its reference
      // must not silently widen the scope of a workspace export.
      if (node.pluginData?.['thought-space:map'] === true) continue;
      if (linked && !loadedMaps.has(linked)) {
        queue.push(linked);
      }
    }
  }

  const includedWorkspaceIds = new Set<string>();
  if (targetWorkspace) includedWorkspaceIds.add(targetWorkspace.id);
  for (const { document: doc } of loadedMaps.values()) {
    for (const id of mapSpaces(doc.meta)) includedWorkspaceIds.add(id);
  }

  const exportedWorkspaces = isWholeLibrary
    ? allWorkspaces
    : allWorkspaces.filter((w) => includedWorkspaceIds.has(w.id));

  const allSoilSeeds = await mapRepository.listSoilSeeds();
  const exportedSoilSeeds = isWholeLibrary
    ? allSoilSeeds
    : allSoilSeeds.filter((seed) => {
        if (seed.originMapId && loadedMaps.has(seed.originMapId)) return true;
        if (seed.graftedToMapId && loadedMaps.has(seed.graftedToMapId)) return true;
        const wsId = seed.workspaceId ?? DEFAULT_WORKSPACE_ID;
        return wsId === params.workspaceId;
      });

  return {
    universe: subsetLayout(new Set(loadedMaps.keys())),
    scope: isWholeLibrary ? 'library' : 'workspace',
    workspaces: exportedWorkspaces,
    maps: Array.from(loadedMaps.values()),
    soilSeeds: exportedSoilSeeds,
  };
}

// Encode the exact snapshot shown in the preview.
export function packWorkspaceBackup(contents: BackupContents, workspaceId?: string) {
  const bytes = encodeWorkspaceBackup(contents);
  const isWholeLibrary = contents.scope === 'library';
  const targetWorkspace = contents.workspaces.find((w) => w.id === workspaceId);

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
    mapCount: contents.maps.length,
    workspaceCount: contents.workspaces.length,
    soilSeedCount: contents.soilSeeds?.length ?? 0,
  };
}

export async function buildWorkspaceBackupArchive(params: { workspaceId?: string }) {
  return packWorkspaceBackup(await prepareWorkspaceBackup(params), params.workspaceId);
}

export async function restoreWorkspaceBackupToRepository(input: ArrayBuffer | Uint8Array, mode: 'keep' | 'copy' = 'keep') {
  return restoreBackupPayload(decodeWorkspaceBackup(input), mode);
}

export type ImportChoice = 'keep' | 'copy' | 'replace';

export async function restoreBackupPayload(
  payload: WorkspaceBackupPayload,
  choices: 'keep' | 'copy' | ReadonlyMap<string, ImportChoice> = 'keep',
) {
  const keep = new Set<string>();
  const replace = new Set<string>();
  const existingWorkspaces = await mapRepository.listWorkspaces();
  const existingSummaries = await mapRepository.listSummaries();
  const existingWsIds = new Set(existingWorkspaces.map((w) => w.id));
  const existingMapIds = new Set(existingSummaries.map((s) => s.id));

  // 1. Подготавливаем пространства (повторно используя существующие по ID)
  const newWorkspaces: Workspace[] = [];
  const newMaps: BackupContents['maps'] = [];
  const newSeeds: SoilSeed[] = [];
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
      newWorkspaces.push(ws);
      existingWsIds.add(ws.id);
      wsIdMap.set(ws.id, ws.id);

      if (!primaryWorkspaceId) primaryWorkspaceId = ws.id;
    }
  }

  // 2. Готовим таблицу переназначения ID карт (если карта с таким ID уже есть локально)
  const mapIdRemap = new Map<string, string>();
  for (const { document: doc } of payload.maps) {
    const choice = typeof choices === 'string' ? choices : choices.get(doc.id) ?? 'keep';
    if (existingMapIds.has(doc.id)) {
      if (choice === 'keep') keep.add(doc.id);
      if (choice === 'replace') replace.add(doc.id);
    }
    const nextId = existingMapIds.has(doc.id) && choice === 'copy'
      ? createId({ entity: 'map', origin: 'import' })
      : doc.id;
    mapIdRemap.set(doc.id, nextId);
    existingMapIds.add(nextId);
  }

  // 3. Сохраняем карты с перелинкованными `parentMapId`, `workspaceId` и `linkedMapId`
  let firstMapId: string | null = null;
  for (const { document: rawDoc, assetBlobs } of payload.maps) {
    if (keep.has(rawDoc.id)) continue;
    const doc = structuredClone(rawDoc);
    doc.id = mapIdRemap.get(rawDoc.id) ?? rawDoc.id;
    remapThoughtLinks(doc, mapIdRemap);

    setMapSpaces(doc.meta, mapSpaces(doc.meta).flatMap(id =>
      id === DEFAULT_WORKSPACE_ID ? [id] : wsIdMap.get(id) ?? []));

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

    newMaps.push({ document: doc, assetBlobs });
    if (!firstMapId) firstMapId = doc.id;
  }

  if (payload.soilSeeds && payload.soilSeeds.length > 0) {
    const existingSeeds = await mapRepository.listSoilSeeds();
    const existingSeedIds = new Set(existingSeeds.map((s) => s.id));

    for (const rawSeed of payload.soilSeeds) {
      const seed = structuredClone(rawSeed);
      if (existingSeedIds.has(seed.id)) {
        if (choices !== 'copy' && (!seed.originMapId || !mapIdRemap.has(seed.originMapId) ||
            mapIdRemap.get(seed.originMapId) === seed.originMapId)) continue;
        seed.id = createId({
          entity: 'note',
          origin: 'import',
          contentType: 'text',
          traits: ['free', 'note'],
        });
      }
      existingSeedIds.add(seed.id);

      if (seed.workspaceId) {
        seed.workspaceId = wsIdMap.get(seed.workspaceId) ?? DEFAULT_WORKSPACE_ID;
      }
      if (seed.originMapId && mapIdRemap.has(seed.originMapId)) {
        seed.originMapId = mapIdRemap.get(seed.originMapId);
      }
      if (seed.graftedToMapId && mapIdRemap.has(seed.graftedToMapId)) {
        seed.graftedToMapId = mapIdRemap.get(seed.graftedToMapId);
      }
      newSeeds.push(seed);
    }
  }

  await mapRepository.insertBackup(newWorkspaces, newMaps, newSeeds, replace);
  const layoutSaved =
    !payload.manifest.universe || mergeLayout(payload.manifest.universe, mapIdRemap, keep);
  return {
    layoutSaved,
    restoredWorkspaces: newWorkspaces.length,
    restoredMaps: newMaps.length,
    replacedIds: [...replace],
    skippedMaps: keep.size,
    restoredSoilSeeds: newSeeds.length,
    firstMapId,
    primaryWorkspaceId,
  };
}
