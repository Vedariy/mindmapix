// SPDX-License-Identifier: MIT
import type { MapDocument } from '../../core/model/types';
import {
  type Bytes,
  type EncryptedOmxHeader,
  encodeBase64Url,
  randomBytes,
  reencryptOmxWithFileKey,
} from '../omx/encryptedOmx';
import { decodeOmxArchive, encodeOmxArchive } from '../omx/omxCodec';

export const EPHEMERAL_MAP_PREFIX = 'vault-';

export interface EphemeralFileHandleLike {
  readonly name: string;
  queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  createWritable: () => Promise<{
    write: (data: Blob | Uint8Array) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

export interface EphemeralVaultSnapshot {
  readonly sessionId: string;
  readonly originalDocId: string;
  readonly fileName: string;
  readonly hasFileHandle: boolean;
  readonly header: EncryptedOmxHeader;
  readonly dirty: boolean;
  readonly locked: boolean;
  readonly lastSavedAtIso: string | null;
  readonly revision: number;
}

interface InternalEphemeralSession {
  sessionId: string;
  originalDocId: string;
  fileName: string;
  fileHandle: EphemeralFileHandleLike | null;
  header: EncryptedOmxHeader;
  fileKey: CryptoKey | null;
  lockedBytes: Bytes | null;
  document: MapDocument | null;
  assetBlobs: Record<string, Uint8Array>;
  dirty: boolean;
  locked: boolean;
  lastSavedAtIso: string | null;
  revision: number;
  snapshot: EphemeralVaultSnapshot;
}

interface EphemeralCacheHooks {
  registerAsset: (mapId: string, assetId: string, bytes: Uint8Array, mimeType: string) => string;
  clearAssets: (mapId: string) => void;
}

let cacheHooks: EphemeralCacheHooks = {
  registerAsset: () => '',
  clearAssets: () => {},
};

export function registerEphemeralCacheHooks(hooks: EphemeralCacheHooks): void {
  cacheHooks = hooks;
}

const sessions = new Map<string, InternalEphemeralSession>();
const listeners = new Map<string, Set<() => void>>();

function buildSnapshot(s: InternalEphemeralSession): EphemeralVaultSnapshot {
  return {
    sessionId: s.sessionId,
    originalDocId: s.originalDocId,
    fileName: s.fileName,
    hasFileHandle: s.fileHandle !== null,
    header: s.header,
    dirty: s.dirty,
    locked: s.locked,
    lastSavedAtIso: s.lastSavedAtIso,
    revision: s.revision,
  };
}

function emit(sessionId: string): void {
  const s = sessions.get(sessionId);
  if (s) {
    s.revision += 1;
    s.snapshot = buildSnapshot(s);
  }
  const set = listeners.get(sessionId);
  if (!set) return;
  for (const fn of set) fn();
}

export function isEphemeralMap(mapId: string | null | undefined): boolean {
  if (!mapId) return false;
  return mapId.startsWith(EPHEMERAL_MAP_PREFIX) || sessions.has(mapId);
}

export function getEphemeralSnapshot(mapId: string): EphemeralVaultSnapshot | null {
  return sessions.get(mapId)?.snapshot ?? null;
}

export function subscribeEphemeralSession(mapId: string, listener: () => void): () => void {
  let set = listeners.get(mapId);
  if (!set) {
    set = new Set();
    listeners.set(mapId, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) listeners.delete(mapId);
  };
}

function normalizeEphemeralDocument(doc: MapDocument, sessionId: string): MapDocument {
  return {
    ...doc,
    id: sessionId,
    settings: {
      ...doc.settings,
      aiAccessPolicy: 'air-gapped',
    },
  };
}

export function openEphemeralSession(params: {
  omxZipBytes: Uint8Array;
  header: EncryptedOmxHeader;
  fileKey: CryptoKey;
  lockedBytes: Bytes;
  fileName: string;
  fileHandle?: EphemeralFileHandleLike | null;
  dirty?: boolean;
}): string {
  const bundle = decodeOmxArchive(params.omxZipBytes, false);
  const sessionId = `${EPHEMERAL_MAP_PREFIX}${encodeBase64Url(randomBytes(12))}`;
  const doc = normalizeEphemeralDocument(bundle.document, sessionId);
  const assetBlobs: Record<string, Uint8Array> = { ...bundle.assetBlobs };

  for (const [assetId, bytes] of Object.entries(assetBlobs)) {
    const mimeType = doc.assets[assetId]?.mimeType ?? 'application/octet-stream';
    cacheHooks.registerAsset(sessionId, assetId, bytes, mimeType);
  }

  const session: InternalEphemeralSession = {
    sessionId,
    originalDocId: bundle.document.id,
    fileName: params.fileName || 'protected.omx',
    fileHandle: params.fileHandle ?? null,
    header: params.header,
    fileKey: params.fileKey,
    lockedBytes: params.lockedBytes,
    document: doc,
    assetBlobs,
    dirty: Boolean(params.dirty),
    locked: false,
    lastSavedAtIso: params.dirty ? null : new Date().toISOString(),
    revision: 0,
    snapshot: null as unknown as EphemeralVaultSnapshot,
  };
  session.snapshot = buildSnapshot(session);
  sessions.set(sessionId, session);
  emit(sessionId);
  return sessionId;
}

export function loadEphemeralBundle(mapId: string): {
  document: MapDocument;
  assetBlobs: Record<string, Uint8Array>;
} | null {
  const s = sessions.get(mapId);
  if (!s || s.locked || !s.document) return null;
  for (const [assetId, bytes] of Object.entries(s.assetBlobs)) {
    const mimeType = s.document.assets[assetId]?.mimeType ?? 'application/octet-stream';
    cacheHooks.registerAsset(mapId, assetId, bytes, mimeType);
  }
  return {
    document: s.document,
    assetBlobs: { ...s.assetBlobs },
  };
}

export function updateEphemeralDocument(
  mapId: string,
  doc: MapDocument,
  newAssets?: Record<string, Uint8Array>,
  markDirty = true,
): void {
  const s = sessions.get(mapId);
  if (!s || s.locked) return;
  const normalized = normalizeEphemeralDocument(doc, s.sessionId);
  s.document = normalized;
  if (newAssets) {
    for (const [assetId, bytes] of Object.entries(newAssets)) {
      s.assetBlobs[assetId] = bytes;
      const mimeType = normalized.assets[assetId]?.mimeType ?? 'application/octet-stream';
      cacheHooks.registerAsset(s.sessionId, assetId, bytes, mimeType);
    }
  }
  if (markDirty && !s.dirty) {
    s.dirty = true;
    emit(s.sessionId);
  }
}

export function putEphemeralAsset(
  mapId: string,
  assetId: string,
  bytes: Uint8Array,
  mimeType: string,
): string {
  const url = cacheHooks.registerAsset(mapId, assetId, bytes, mimeType);
  const s = sessions.get(mapId);
  if (s && !s.locked) {
    s.assetBlobs[assetId] = bytes;
    if (!s.dirty) {
      s.dirty = true;
      emit(s.sessionId);
    }
  }
  return url;
}

export function getEphemeralLockedBytes(mapId: string): Bytes | null {
  return sessions.get(mapId)?.lockedBytes ?? null;
}

export function getEphemeralPlainOmxZip(
  mapId: string,
  latestDoc?: MapDocument,
  extraAssets?: Record<string, Uint8Array>,
): Uint8Array | null {
  const s = sessions.get(mapId);
  if (!s || s.locked) return null;
  const doc = latestDoc ? normalizeEphemeralDocument(latestDoc, s.sessionId) : s.document;
  if (!doc) return null;
  const mergedAssets: Record<string, Uint8Array> = { ...s.assetBlobs, ...(extraAssets ?? {}) };
  const docForDisk: MapDocument = { ...doc, id: s.originalDocId };
  return encodeOmxArchive(docForDisk, mergedAssets);
}

export async function prepareEphemeralSave(
  mapId: string,
  latestDoc?: MapDocument,
  extraAssets?: Record<string, Uint8Array>,
): Promise<{
  bytes: Bytes;
  fileName: string;
  fileHandle: EphemeralFileHandleLike | null;
} | null> {
  const s = sessions.get(mapId);
  if (!s) return null;
  if (s.locked) {
    if (!s.lockedBytes) return null;
    return { bytes: s.lockedBytes, fileName: s.fileName, fileHandle: s.fileHandle };
  }
  if (!s.fileKey) return null;
  if (latestDoc) {
    s.document = normalizeEphemeralDocument(latestDoc, s.sessionId);
  }
  if (extraAssets) {
    Object.assign(s.assetBlobs, extraAssets);
  }
  const omxZip = getEphemeralPlainOmxZip(mapId);
  if (!omxZip) return null;
  const packed = await reencryptOmxWithFileKey(omxZip, s.header, s.fileKey);
  s.lockedBytes = packed.bytes;
  s.header = packed.header;
  return { bytes: packed.bytes, fileName: s.fileName, fileHandle: s.fileHandle };
}

export function markEphemeralSaved(
  mapId: string,
  outcome: { fileName?: string; fileHandle?: EphemeralFileHandleLike | null },
): void {
  const s = sessions.get(mapId);
  if (!s) return;
  if (outcome.fileName) s.fileName = outcome.fileName;
  if (outcome.fileHandle !== undefined) s.fileHandle = outcome.fileHandle;
  s.dirty = false;
  s.lastSavedAtIso = new Date().toISOString();
  emit(s.sessionId);
}

export function updateEphemeralKeys(
  mapId: string,
  next: { bytes: Bytes; header: EncryptedOmxHeader; fileKey: CryptoKey },
): void {
  const s = sessions.get(mapId);
  if (!s) return;
  s.lockedBytes = next.bytes;
  s.header = next.header;
  s.fileKey = next.fileKey;
  s.dirty = true;
  emit(s.sessionId);
}

const activeLocks = new Map<string, Promise<void>>();

export async function lockEphemeralSession(
  mapId: string,
  latestDoc?: MapDocument,
  extraAssets?: Record<string, Uint8Array>,
): Promise<void> {
  const existing = activeLocks.get(mapId);
  if (existing) return existing;

  const task = (async () => {
    const s = sessions.get(mapId);
    if (!s || s.locked) return;
    try {
      if (latestDoc) {
        s.document = normalizeEphemeralDocument(latestDoc, s.sessionId);
      }
      if (extraAssets) {
        Object.assign(s.assetBlobs, extraAssets);
      }
      if (s.dirty && s.document && s.fileKey) {
        const omxZip = getEphemeralPlainOmxZip(mapId);
        if (omxZip) {
          const packed = await reencryptOmxWithFileKey(omxZip, s.header, s.fileKey);
          s.lockedBytes = packed.bytes;
          s.header = packed.header;
        }
      }
    } finally {
      s.document = null;
      s.assetBlobs = {};
      s.fileKey = null;
      s.locked = true;
      cacheHooks.clearAssets(mapId);
      emit(mapId);
    }
  })();

  activeLocks.set(mapId, task);
  try {
    await task;
  } finally {
    activeLocks.delete(mapId);
  }
}

export function unlockEphemeralSession(
  mapId: string,
  unlocked: { omxZipBytes: Uint8Array; header: EncryptedOmxHeader; fileKey: CryptoKey },
): boolean {
  const s = sessions.get(mapId);
  if (!s) return false;
  const bundle = decodeOmxArchive(unlocked.omxZipBytes, false);
  const doc = normalizeEphemeralDocument(bundle.document, s.sessionId);
  s.originalDocId = bundle.document.id;
  s.document = doc;
  s.assetBlobs = { ...bundle.assetBlobs };
  s.header = unlocked.header;
  s.fileKey = unlocked.fileKey;
  s.locked = false;

  for (const [assetId, bytes] of Object.entries(s.assetBlobs)) {
    const mimeType = doc.assets[assetId]?.mimeType ?? 'application/octet-stream';
    cacheHooks.registerAsset(s.sessionId, assetId, bytes, mimeType);
  }
  emit(s.sessionId);
  return true;
}

export function closeEphemeralSession(mapId: string): void {
  const s = sessions.get(mapId);
  if (s) {
    s.document = null;
    s.assetBlobs = {};
    s.fileKey = null;
    s.lockedBytes = null;
    s.fileHandle = null;
    sessions.delete(mapId);
  }
  cacheHooks.clearAssets(mapId);
  const set = listeners.get(mapId);
  if (set) {
    for (const fn of set) fn();
    listeners.delete(mapId);
  }
}

export function __clearAllEphemeralSessionsForTests(): void {
  for (const id of Array.from(sessions.keys())) {
    closeEphemeralSession(id);
  }
}
