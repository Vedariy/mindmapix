// SPDX-License-Identifier: MIT

import {
  type SubtreeTransferPacket,
  computeTransferFingerprint,
  removeMovedNodesFromDocumentInPlace,
} from '../../core/model/subtreeTransfer';
import type { EditorController } from '../../core/store/editorStore';
import { isEphemeralMap } from './ephemeralVaultSession';
import { mapRepository } from './mapRepository';

export const SUBTREE_TRANSFER_MIME = 'application/x-mindmapix-transfer';
const CLIPBOARD_STORAGE_KEY = 'mindmapix:subtree-clipboard:v1';
const CLIPBOARD_CHANNEL_NAME = 'mindmapix:clipboard:v1';

interface CrossTabCutMessage {
  type: 'consume-cut';
  packetId: string;
  sourceMapId: string;
  rootOriginalIds: string[];
  includeSubtree: boolean;
}

interface CrossTabSetMessage {
  type: 'clipboard-set';
  packet: SubtreeTransferPacket;
}

type CrossTabMessage = CrossTabCutMessage | CrossTabSetMessage;

let ramPacket: SubtreeTransferPacket | null = null;
let ramIsSafeOnly = false;

function readStoredPacket(): SubtreeTransferPacket | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CLIPBOARD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SubtreeTransferPacket;
    if (parsed && parsed.version === 1 && Array.isArray(parsed.rootOriginalIds)) {
      return parsed;
    }
  } catch {
    // ignore storage access or JSON errors
  }
  return null;
}

function writeStoredPacket(packet: SubtreeTransferPacket | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (packet) {
      localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify(packet));
    } else {
      localStorage.removeItem(CLIPBOARD_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota/privacy errors
  }
}

function postBroadcastMessage(msg: CrossTabMessage): void {
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(CLIPBOARD_CHANNEL_NAME);
    ch.postMessage(msg);
    ch.close();
  } catch {
    // ignore environments without BroadcastChannel
  }
}

export function writeSubtreeToCrossMapClipboard(
  packet: SubtreeTransferPacket,
  options?: {
    safeMode?: boolean;
    clipboardData?: DataTransfer | null;
  },
): void {
  const isSafe = Boolean(options?.safeMode || isEphemeralMap(packet.sourceMapId));
  ramPacket = packet;
  ramIsSafeOnly = isSafe;

  if (options?.clipboardData) {
    try {
      options.clipboardData.setData(SUBTREE_TRANSFER_MIME, packet.packetId);
      options.clipboardData.setData('text/plain', packet.markdownPreview);
    } catch {
      // ignore read-only DataTransfer in synthetic events
    }
  }

  if (!isSafe) {
    writeStoredPacket(packet);
    postBroadcastMessage({ type: 'clipboard-set', packet });
  }
}

export function readPacketByIdFromCrossMapClipboard(
  packetId: string,
): SubtreeTransferPacket | null {
  if (!packetId) return null;
  if (ramPacket && ramPacket.packetId === packetId) {
    return ramPacket;
  }
  const stored = readStoredPacket();
  if (stored && stored.packetId === packetId) {
    return stored;
  }
  return null;
}

export function getLatestCrossMapClipboardPacket(): SubtreeTransferPacket | null {
  if (ramIsSafeOnly && ramPacket) return ramPacket;
  const stored = readStoredPacket();
  if (ramPacket && stored) {
    return ramPacket.createdAt >= stored.createdAt ? ramPacket : stored;
  }
  return ramPacket ?? stored;
}

export function readSubtreeFromCrossMapClipboard(
  clipboardData?: DataTransfer | null,
): SubtreeTransferPacket | null {
  const explicitId = clipboardData?.getData(SUBTREE_TRANSFER_MIME)?.trim() || '';
  if (explicitId) {
    return readPacketByIdFromCrossMapClipboard(explicitId);
  }

  const candidate = getLatestCrossMapClipboardPacket();
  if (!candidate) return null;

  const plain = clipboardData?.getData('text/plain') ?? '';
  if (!plain.trim()) return null;

  return computeTransferFingerprint(plain) === candidate.fingerprint ? candidate : null;
}

export async function consumeCutPacketSource(
  packet: SubtreeTransferPacket,
  options?: {
    activeEditor?: EditorController;
    onSourceMapMutated?: (sourceMapId: string) => void;
  },
): Promise<void> {
  if (packet.mode !== 'move') return;

  const demoted: SubtreeTransferPacket = { ...packet, mode: 'copy' };
  if (ramPacket?.packetId === packet.packetId) {
    ramPacket = demoted;
  }
  if (!ramIsSafeOnly && !isEphemeralMap(packet.sourceMapId)) {
    const stored = readStoredPacket();
    if (stored?.packetId === packet.packetId) {
      writeStoredPacket(demoted);
    }
  }

  const activeEditor = options?.activeEditor;
  if (activeEditor && activeEditor.store.state.doc.id === packet.sourceMapId) {
    activeEditor.removeTransferredNodes(packet.rootOriginalIds, {
      includeSubtree: packet.includeSubtree,
    });
    options?.onSourceMapMutated?.(packet.sourceMapId);
    return;
  }

  if (ramIsSafeOnly || isEphemeralMap(packet.sourceMapId)) {
    return;
  }

  postBroadcastMessage({
    type: 'consume-cut',
    packetId: packet.packetId,
    sourceMapId: packet.sourceMapId,
    rootOriginalIds: packet.rootOriginalIds,
    includeSubtree: packet.includeSubtree,
  });

  const loaded = await mapRepository.loadMapWithAssets(packet.sourceMapId);
  if (loaded?.document) {
    const outcome = removeMovedNodesFromDocumentInPlace(
      loaded.document,
      packet.rootOriginalIds,
      { includeSubtree: packet.includeSubtree },
    );
    if (outcome.removedCount > 0) {
      await mapRepository.saveMap(loaded.document);
      options?.onSourceMapMutated?.(packet.sourceMapId);
    }
  }
}

export function subscribeCrossMapClipboardChannel(handlers: {
  onRemoteCut?: (msg: Omit<CrossTabCutMessage, 'type'>) => void;
}): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  try {
    const ch = new BroadcastChannel(CLIPBOARD_CHANNEL_NAME);
    ch.onmessage = (e: MessageEvent<CrossTabMessage>) => {
      const data = e.data;
      if (!data) return;
      if (data.type === 'clipboard-set' && !ramIsSafeOnly) {
        ramPacket = data.packet;
      } else if (data.type === 'consume-cut') {
        handlers.onRemoteCut?.({
          packetId: data.packetId,
          sourceMapId: data.sourceMapId,
          rootOriginalIds: data.rootOriginalIds,
          includeSubtree: data.includeSubtree,
        });
      }
    };
    return () => ch.close();
  } catch {
    return () => {};
  }
}

export function clearCrossMapClipboardForTests(): void {
  ramPacket = null;
  ramIsSafeOnly = false;
  writeStoredPacket(null);
}
