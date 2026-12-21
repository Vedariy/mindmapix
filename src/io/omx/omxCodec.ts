import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { EncryptedOmxError, isEncryptedOmx } from './encryptedOmx';
import { remapThoughtLinks } from '../../core/model/thoughtSpace';
import {
  type ContentPayload,
  type FallbackRepresentation,
  collectContentAssetIds,
} from '../../core/model/content';
import {
  createId,
  migrateLegacyStickyLeafletsInDocument,
} from '../../core/model/document';
import type { AssetMeta, MapDocument } from '../../core/model/types';
import { type ImportedMapBundle, detectMimeType } from '../imx/imxImporter';

/**
 * Собирает множество всех `assetId`, реально используемых живыми узлами, связями и представлениями карты.
 * Исключает «осиротевшие» бинарные блобы от давно удалённых медиа-узлов и вложений.
 */
export function collectDocumentReachableAssetIds(doc: MapDocument): Set<string> {
  const reachable = new Set<string>();

  for (const node of Object.values(doc.nodes)) {
    if (!node) continue;
    for (const aid of collectContentAssetIds(node.content, node.fallbackRepresentation)) {
      reachable.add(aid);
    }
    if (node.attachments.centralImageAssetId) {
      reachable.add(node.attachments.centralImageAssetId);
    }
    for (const img of node.attachments.branchImages ?? []) {
      if (img.assetId) reachable.add(img.assetId);
    }
    for (const f of node.attachments.attachedFiles ?? []) {
      if (f.assetId) reachable.add(f.assetId);
    }
  }

  for (const rel of doc.relationships ?? []) {
    for (const img of rel.attachments?.branchImages ?? []) {
      if (img.assetId) reachable.add(img.assetId);
    }
    for (const f of rel.attachments?.attachedFiles ?? []) {
      if (f.assetId) reachable.add(f.assetId);
    }
  }

  const legacySticky = doc.pluginData?.['sticky-clusters'] as
    | {
        notes?: Record<
          string,
          { content?: ContentPayload; fallbackRepresentation?: FallbackRepresentation }
        >;
      }
    | undefined;
  if (legacySticky?.notes) {
    for (const note of Object.values(legacySticky.notes)) {
      for (const aid of collectContentAssetIds(note?.content, note?.fallbackRepresentation)) {
        reachable.add(aid);
      }
    }
  }

  return reachable;
}

export function encodeOmxArchive(
  doc: MapDocument,
  assetBlobs: Record<string, Uint8Array>,
): Uint8Array {
  const reachable = collectDocumentReachableAssetIds(doc);
  const currentAssetIds = Object.keys(doc.assets);
  const hasOrphanedMeta = currentAssetIds.some((id) => !reachable.has(id));

  let docToSerialize = doc;
  if (hasOrphanedMeta) {
    const prunedAssets: Record<string, AssetMeta> = {};
    for (const id of currentAssetIds) {
      if (reachable.has(id) && doc.assets[id]) {
        prunedAssets[id] = doc.assets[id]!;
      }
    }
    docToSerialize = {
      ...doc,
      assets: prunedAssets,
    };
  }

  const entries: Record<string, Uint8Array> = {
    'document.json': strToU8(JSON.stringify(docToSerialize, null, 2)),
  };

  for (const [assetId, bytes] of Object.entries(assetBlobs)) {
    if (reachable.has(assetId) && docToSerialize.assets[assetId] && bytes.byteLength > 0) {
      entries[`assets/${assetId}`] = bytes;
    }
  }

  return zipSync(entries, { level: 6 });
}

export function decodeOmxArchive(
  buffer: ArrayBuffer | Uint8Array,
  assignNewId = false,
): ImportedMapBundle {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (isEncryptedOmx(bytes)) {
    throw new EncryptedOmxError();
  }

  // Поддержка чистого .json файла документа
  const firstNonWs = bytes.find((b) => b !== 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d);
  if (firstNonWs === 0x7b /* '{' */) {
    const parsed = JSON.parse(strFromU8(bytes)) as MapDocument;
    if (!parsed || parsed.schemaVersion !== 1 || !parsed.nodes) {
      throw new Error('Некорректный JSON-документ карты');
    }
    const doc = migrateLegacyStickyLeafletsInDocument(
      assignNewId
        ? {
            ...parsed,
            id: createId({ entity: 'map', origin: 'import' }),
            meta: { ...parsed.meta, updatedAt: new Date().toISOString() },
          }
        : parsed,
    );
    if (assignNewId) remapThoughtLinks(doc, new Map());
    return { document: doc, assetBlobs: {} };
  }

  let totalUncompressed = 0;
  let entryCount = 0;
  const files = unzipSync(bytes, {
    filter(entry) {
      totalUncompressed += entry.originalSize;
      if (++entryCount > 20000 || totalUncompressed > 256 * 1024 * 1024) {
        throw new Error('Архив .omx превышает безопасные пределы распаковки.');
      }
      return true;
    },
  });
  const docJson = files['document.json'];
  if (!docJson) {
    throw new Error('Архив .omx не содержит document.json');
  }

  const parsed = JSON.parse(strFromU8(docJson)) as MapDocument;
  if (!parsed || parsed.schemaVersion !== 1 || !parsed.nodes) {
    throw new Error('Повреждённая схема document.json в .omx');
  }

  const assetBlobs: Record<string, Uint8Array> = {};
  for (const [path, fileBytes] of Object.entries(files)) {
    if (path.startsWith('assets/') && fileBytes.byteLength > 0) {
      const assetId = path.slice('assets/'.length).trim();
      if (!assetId) continue;
      assetBlobs[assetId] = fileBytes;
      if (!parsed.assets[assetId]) {
        parsed.assets[assetId] = {
          id: assetId,
          mimeType: detectMimeType(fileBytes),
          byteSize: fileBytes.byteLength,
        };
      }
    }
  }

  const doc = migrateLegacyStickyLeafletsInDocument(
    assignNewId
      ? {
          ...parsed,
          id: createId({ entity: 'map', origin: 'import' }),
          meta: { ...parsed.meta, updatedAt: new Date().toISOString() },
        }
      : parsed,
  );

  if (assignNewId) remapThoughtLinks(doc, new Map());
  return {
    document: doc,
    assetBlobs,
  };
}
