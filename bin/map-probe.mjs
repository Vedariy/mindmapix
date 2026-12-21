// SPDX-License-Identifier: MIT
import { unzipSync } from 'fflate';

export const maxBytes = 128 * 1024 * 1024;
export const formats = ['omx', 'imx', 'mmap', 'mytx', 'json', 'zip'];

export function candidate(name) {
  return /\.(omx|imx|mmap|mytx|json|zip)$/i.test(name) && !/\.mindmapix\.zip$/i.test(name);
}

const MMXE_MAGIC = [0x4d, 0x4d, 0x58, 0x45, 0x01, 0x00];

function isEncryptedOmxBytes(bytes) {
  if (bytes.length < 12) return false;
  for (let i = 0; i < MMXE_MAGIC.length; i++) {
    if (bytes[i] !== MMXE_MAGIC[i]) return false;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLen = view.getUint32(6, false);
  if (headerLen < 2 || headerLen > 64 * 1024 || 10 + headerLen + 16 > bytes.length) return false;
  try {
    const header = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(10, 10 + headerLen)),
    );
    return header?.format === 'mindmapix-omx-encrypted-1';
  } catch {
    return false;
  }
}

// Only inflate the map manifest. Generic JSON and ZIP files must have a native map schema.
export function inspectMap(name, bytes) {
  const ext = name.split('.').pop().toLowerCase();
  if (!candidate(name) || !bytes.length || bytes.length > maxBytes) return null;
  if (ext === 'omx' && isEncryptedOmxBytes(bytes)) {
    return { title: name.slice(0, -ext.length - 1) || name, encrypted: true };
  }
  const xml = { imx: 'data.xml', mmap: 'document.xml', mytx: 'mapdata.xml' }[ext];
  let manifest = bytes;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    let size = 0,
      count = 0;
    const entries = unzipSync(bytes, {
      filter(entry) {
        size += entry.originalSize;
        if (++count > 20000 || size > 256 * 1024 * 1024) throw new Error('Archive limit');
        return xml ? entry.name.toLowerCase() === xml : entry.name === 'document.json';
      },
    });
    manifest = Object.values(entries)[0];
    if (!manifest) return null;
  } else if (xml) return null;
  const text = new TextDecoder().decode(manifest).trimStart();
  if (xml) {
    if (!text.startsWith('<') || (ext === 'imx' && !/<root[\s>]/i.test(text))) return null;
    // Read only structural tags, excluding comments and embedded note content.
    const tags =
      /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(?:[\w.-]+:)?(floatingIdea|branchNode|branchBox|Topic|Node)(?=[\s/>])/g;
    let nodes = 0;
    for (const [, tag] of text.matchAll(tags)) {
      if (!tag) continue;
      if (
        ext === 'imx'
          ? tag === 'floatingIdea' || tag === 'branchNode' || tag === 'branchBox'
          : tag === (ext === 'mmap' ? 'Topic' : 'Node')
      )
        nodes++;
    }
    return { title: name.slice(0, -ext.length - 1), ...(nodes ? { nodes } : {}) };
  }
  if (!text.startsWith('{') || !text.includes('"schemaVersion"')) return null;
  const doc = JSON.parse(text);
  if (
    doc?.schemaVersion !== 1 ||
    !doc.nodes ||
    !Array.isArray(doc.rootIds) ||
    typeof doc.id !== 'string' ||
    !doc.id ||
    typeof doc.meta?.title !== 'string'
  )
    return null;
  return {
    id: doc.id,
    title: doc.meta.title || name,
    createdAt: typeof doc.meta.createdAt === 'string' ? doc.meta.createdAt : undefined,
    updatedAt: typeof doc.meta.updatedAt === 'string' ? doc.meta.updatedAt : undefined,
    nodes: Object.keys(doc.nodes).length,
  };
}
