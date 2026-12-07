import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { createId } from '../../core/model/document';
import type { MapDocument } from '../../core/model/types';
import { type ImportedMapBundle, detectMimeType } from '../imx/imxImporter';

export function encodeOmxArchive(
  doc: MapDocument,
  assetBlobs: Record<string, Uint8Array>,
): Uint8Array {
  const entries: Record<string, Uint8Array> = {
    'document.json': strToU8(JSON.stringify(doc, null, 2)),
  };

  for (const [assetId, bytes] of Object.entries(assetBlobs)) {
    if (doc.assets[assetId] && bytes.byteLength > 0) {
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

  // Поддержка чистого .json файла документа
  const firstNonWs = bytes.find((b) => b !== 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d);
  if (firstNonWs === 0x7b /* '{' */) {
    const parsed = JSON.parse(strFromU8(bytes)) as MapDocument;
    if (!parsed || parsed.schemaVersion !== 1 || !parsed.nodes) {
      throw new Error('Некорректный JSON-документ карты');
    }
    const doc: MapDocument = assignNewId
      ? {
          ...parsed,
          id: createId(),
          meta: { ...parsed.meta, updatedAt: new Date().toISOString() },
        }
      : parsed;
    return { document: doc, assetBlobs: {} };
  }

  const files = unzipSync(bytes);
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

  const doc: MapDocument = assignNewId
    ? {
        ...parsed,
        id: createId(),
        meta: { ...parsed.meta, updatedAt: new Date().toISOString() },
      }
    : parsed;

  return {
    document: doc,
    assetBlobs,
  };
}
