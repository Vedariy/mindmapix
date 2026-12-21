// @vitest-environment jsdom
// SPDX-License-Identifier: MIT
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyMapDocument } from '../../core/model/document';
import { encodeOmxArchive, decodeOmxArchive } from '../../io/omx/omxCodec';
import {
  decryptOmxWithPassword,
  encryptOmxPayload,
  isEncryptedOmx,
} from '../../io/omx/encryptedOmx';
import {
  __clearAllEphemeralSessionsForTests,
  closeEphemeralSession,
  getEphemeralLockedBytes,
  getEphemeralSnapshot,
  isEphemeralMap,
  loadEphemeralBundle,
  lockEphemeralSession,
  markEphemeralSaved,
  openEphemeralSession,
  prepareEphemeralSave,
  unlockEphemeralSession,
  updateEphemeralDocument,
} from '../../io/storage/ephemeralVaultSession';
import {
  getCachedAssetBytes,
  mapRepository,
} from '../../io/storage/mapRepository';
import { saveBytesWithEphemeralHandle } from '../../io/storage/localFileSync';
import { VaultLockOverlay } from '../../components/vault/VaultLockOverlay';

const readBlobBytes = (blob: Blob): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  __clearAllEphemeralSessionsForTests();
  document.body.innerHTML = '';
  localStorage.clear();
  vi.restoreAllMocks();
});

async function openSampleSafeSession(password = 'safe-mode-password') {
  const doc = createEmptyMapDocument('TOP_SECRET_SAFE_MAP');
  const rootId = doc.rootIds[0]!;
  doc.nodes[rootId]!.text = 'SAFE_MODE_SECRET_TEXT';
  const omxZip = encodeOmxArchive(doc, {});
  const encrypted = await encryptOmxPayload(omxZip, { password });
  const sessionId = openEphemeralSession({
    omxZipBytes: omxZip,
    header: encrypted.header,
    fileKey: encrypted.fileKey,
    lockedBytes: encrypted.bytes,
    fileName: 'vault-secret.omx',
    fileHandle: null,
    dirty: false,
  });
  return { sessionId, originalDoc: doc, rootId, password };
}

describe('Ephemeral RAM-only Safe Mode & mapRepository isolation', () => {
  it('writes zero bytes to IndexedDB and localStorage across saves, assets, snapshots, Yjs, handles, and soil seeds', async () => {
    const { sessionId, rootId } = await openSampleSafeSession();
    expect(isEphemeralMap(sessionId)).toBe(true);

    const loaded = await mapRepository.loadMapWithAssets(sessionId);
    expect(loaded).not.toBeNull();
    expect(loaded!.document.settings.aiAccessPolicy).toBe('air-gapped');

    // Mutate map & attempt every persistence pathway
    const updatedDoc = {
      ...loaded!.document,
      nodes: {
        ...loaded!.document.nodes,
        [rootId]: {
          ...loaded!.document.nodes[rootId]!,
          text: 'EDITED_IN_SAFE_MODE',
        },
      },
    };
    const assetBytes = new Uint8Array([1, 2, 3, 4, 5]);
    await mapRepository.saveMap(updatedDoc, { 'img-safe': assetBytes });
    await mapRepository.saveSingleAsset(sessionId, 'img-safe-2', assetBytes, 'image/png');
    await mapRepository.saveSnapshot(updatedDoc, { label: 'Leak check', kind: 'manual' });
    await mapRepository.saveYjsState(sessionId, new Uint8Array([9, 9, 9]));
    await mapRepository.saveFileHandle(sessionId, { name: 'leak.omx' }, 'leak.omx');
    await mapRepository.saveSoilSeed({
      id: 'seed-leak',
      text: 'SECRET_SEED',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      originMapId: sessionId,
      sourceKind: 'typed',
      state: 'active',
    });

    // Verify ZERO leakage into persisted stores
    const summaries = await mapRepository.listSummaries();
    expect(summaries.some((s) => s.id === sessionId || s.title.includes('TOP_SECRET'))).toBe(false);
    expect(await mapRepository.listSnapshots(sessionId)).toEqual([]);
    expect(await mapRepository.loadYjsState(sessionId)).toBeNull();
    expect(await mapRepository.loadFileHandle(sessionId)).toBeNull();
    expect((await mapRepository.listSoilSeeds()).some((s) => s.id === 'seed-leak')).toBe(false);
    expect(localStorage.length).toBe(0);

    // Assets are still available in RAM while unlocked
    expect(getCachedAssetBytes(sessionId, 'img-safe-2')?.bytes).toEqual(assetBytes);
  });

  it('re-encrypts dirty edits into lockedBytes on auto-lock, wipes RAM plaintext/cache, and restores edits on unlock', async () => {
    const { sessionId, rootId, password } = await openSampleSafeSession();
    const initial = loadEphemeralBundle(sessionId)!;

    const editedDoc = {
      ...initial.document,
      assets: {
        ...initial.document.assets,
        'inline-img': { id: 'inline-img', mimeType: 'image/png', byteSize: 3 },
      },
      nodes: {
        ...initial.document.nodes,
        [rootId]: {
          ...initial.document.nodes[rootId]!,
          text: 'UNSAVED_EDIT_BEFORE_LOCK',
          attachments: {
            ...initial.document.nodes[rootId]!.attachments,
            centralImageAssetId: 'inline-img',
          },
        },
      },
    };
    const imgBytes = new Uint8Array([0xaa, 0xbb, 0xcc]);
    updateEphemeralDocument(sessionId, editedDoc, { 'inline-img': imgBytes }, true);
    expect(getEphemeralSnapshot(sessionId)?.dirty).toBe(true);

    // Auto-lock!
    await lockEphemeralSession(sessionId);

    // Plaintext & memory caches are completely cleared while locked
    expect(getEphemeralSnapshot(sessionId)?.locked).toBe(true);
    expect(loadEphemeralBundle(sessionId)).toBeNull();
    expect(await mapRepository.loadMapWithAssets(sessionId)).toBeNull();
    expect(getCachedAssetBytes(sessionId, 'inline-img')).toBeUndefined();

    // lockedBytes holds ciphertext without leaking plaintext
    const lockedBytes = getEphemeralLockedBytes(sessionId)!;
    expect(isEncryptedOmx(lockedBytes)).toBe(true);
    expect(new TextDecoder('latin1').decode(lockedBytes)).not.toContain('UNSAVED_EDIT_BEFORE_LOCK');

    // Unlock restores the exact unsaved edit and binary asset
    const unlocked = await decryptOmxWithPassword(lockedBytes, password);
    unlockEphemeralSession(sessionId, unlocked);
    const restored = loadEphemeralBundle(sessionId)!;
    expect(restored.document.nodes[rootId]!.text).toBe('UNSAVED_EDIT_BEFORE_LOCK');
    expect(restored.assetBlobs['inline-img']).toEqual(imgBytes);
    expect(getCachedAssetBytes(sessionId, 'inline-img')?.bytes).toEqual(imgBytes);
  });

  it('writes encrypted MMXE bytes to an ephemeral FileSystemFileHandle on ⌘S without saving handle to IndexedDB', async () => {
    const { sessionId, originalDoc, rootId, password } = await openSampleSafeSession();
    const writtenBlobs: Blob[] = [];
    const mockHandle = {
      name: 'my-vault.omx',
      queryPermission: vi.fn(async () => 'granted' as const),
      createWritable: vi.fn(async () => ({
        write: vi.fn(async (data: Blob | Uint8Array) => {
          writtenBlobs.push(data instanceof Blob ? data : new Blob([data as BlobPart]));
        }),
        close: vi.fn(async () => {}),
      })),
    };
    // Enable File System Access detection for test
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: vi.fn(async () => mockHandle),
    });

    const bundle = loadEphemeralBundle(sessionId)!;
    const edited = {
      ...bundle.document,
      nodes: {
        ...bundle.document.nodes,
        [rootId]: { ...bundle.document.nodes[rootId]!, text: 'SAVED_ENCRYPTED_TO_DISK' },
      },
    };
    const prepared = await prepareEphemeralSave(sessionId, edited);
    expect(prepared).not.toBeNull();

    const outcome = await saveBytesWithEphemeralHandle({
      bytes: prepared!.bytes,
      suggestedFileName: 'my-vault.omx',
      handle: mockHandle,
      forcePicker: false,
    });
    expect(outcome.mode).toBe('disk-handle');
    markEphemeralSaved(sessionId, { fileName: outcome.fileName, fileHandle: outcome.handle });
    expect(getEphemeralSnapshot(sessionId)?.dirty).toBe(false);
    expect(await mapRepository.loadFileHandle(sessionId)).toBeNull();

    const diskBytes = await readBlobBytes(writtenBlobs[0]!);
    expect(isEncryptedOmx(diskBytes)).toBe(true);
    expect(new TextDecoder('latin1').decode(diskBytes)).not.toContain('SAVED_ENCRYPTED_TO_DISK');

    // Original internal doc.id is preserved on disk
    const decrypted = await decryptOmxWithPassword(diskBytes, password);
    const decodedDoc = decodeOmxArchive(decrypted.omxZipBytes).document;
    expect(decodedDoc.id).toBe(originalDoc.id);
    expect(decodedDoc.nodes[rootId]!.text).toBe('SAVED_ENCRYPTED_TO_DISK');
  });

  it('VaultLockOverlay blocks wrong password and unlocks with valid password', async () => {
    const { sessionId, password } = await openSampleSafeSession();
    await lockEphemeralSession(sessionId);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const onUnlocked = vi.fn();
    const onCloseVault = vi.fn();

    await act(async () => {
      root.render(
        <VaultLockOverlay
          session={getEphemeralSnapshot(sessionId)!}
          dark={false}
          onUnlocked={onUnlocked}
          onCloseVault={onCloseVault}
        />,
      );
    });

    const input = container.querySelector('input[type="password"]') as HTMLInputElement;
    const form = container.querySelector('form')!;
    const setValue = (val: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, val);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    // Wrong password shows alert
    await act(async () => {
      setValue('wrong-password');
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 250));
    });
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(onUnlocked).not.toHaveBeenCalled();

    // Valid password unlocks
    await act(async () => {
      setValue(password);
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 250));
    });
    expect(onUnlocked).toHaveBeenCalledTimes(1);
    expect(getEphemeralSnapshot(sessionId)?.locked).toBe(false);

    await act(async () => {
      root.unmount();
    });
    closeEphemeralSession(sessionId);
  });
});
