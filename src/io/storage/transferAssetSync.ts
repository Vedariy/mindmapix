// SPDX-License-Identifier: MIT

import type { SubtreeTransferPacket } from '../../core/model/subtreeTransfer';
import { getCachedAssetBytes, mapRepository, registerAssetInMemoryCache } from './mapRepository';

/**
 * Копирует бинарные блобы ассетов пакета из карты-источника в целевую карту
 * (через RAM-кэш или IndexedDB), не требуя сериализации байтов в JSON-буфер.
 */
export async function ensurePacketAssetsInTargetMap(params: {
  packet: SubtreeTransferPacket;
  targetMapId: string;
  sourceAssetBlobs?: Record<string, Uint8Array>;
  persistToStorage?: boolean;
}): Promise<Record<string, Uint8Array>> {
  const {
    packet,
    targetMapId,
    sourceAssetBlobs = {},
    persistToStorage = true,
  } = params;
  const assetEntries = Object.entries(packet.assets);
  const copiedBlobs: Record<string, Uint8Array> = {};
  if (assetEntries.length === 0) return copiedBlobs;

  let loadedSourceBlobs: Record<string, Uint8Array> | null = null;

  for (const [assetId, meta] of assetEntries) {
    const alreadyInTarget = getCachedAssetBytes(targetMapId, assetId);
    if (alreadyInTarget) {
      copiedBlobs[assetId] = alreadyInTarget.bytes;
      continue;
    }

    let bytes: Uint8Array | undefined =
      sourceAssetBlobs[assetId] ?? getCachedAssetBytes(packet.sourceMapId, assetId)?.bytes;

    if (!bytes && packet.sourceMapId && packet.sourceMapId !== targetMapId) {
      if (loadedSourceBlobs === null) {
        const loaded = await mapRepository.loadMapWithAssets(packet.sourceMapId);
        loadedSourceBlobs = loaded?.assetBlobs ?? {};
      }
      bytes = loadedSourceBlobs[assetId];
    }

    if (bytes && bytes.byteLength > 0) {
      copiedBlobs[assetId] = bytes;
      const mime = meta.mimeType || 'application/octet-stream';
      if (persistToStorage) {
        await mapRepository.saveSingleAsset(targetMapId, assetId, bytes, mime);
      } else {
        registerAssetInMemoryCache(targetMapId, assetId, bytes, mime);
      }
    }
  }

  return copiedBlobs;
}
