// SPDX-License-Identifier: Apache-2.0

import { Store } from '@tanstack/store';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import type { AssetMeta, Point, WorkspaceViewMode } from '../../core/model/types';
import type { EditorController } from '../../core/store/editorStore';
import { getCachedAssetBytes, mapRepository } from '../../io/storage/mapRepository';
import {
  type RoomCredentials,
  buildCollabShareUrl,
  generateRoomCredentials,
} from './crypto';
import {
  type CollabRole,
  type CustomNetworkSettings,
  type LocalCollabProfile,
  loadCustomNetworkSettings,
  loadLocalCollabProfile,
  saveLocalCollabProfile,
} from './iceConfig';
import {
  type P2PBinaryTransport,
  type P2PTransportHandlers,
  type TransportKind,
  createHybridP2PTransport,
} from './p2pTransport';
import {
  type YjsEditorBinding,
  bindYDocToEditorStore,
  materializeMapDocumentFromYDoc,
} from './yjsBridge';

const MSG_YJS_SYNC = 1;
const MSG_YJS_AWARENESS = 2;
const MSG_ASSET_REQUEST = 3;
const MSG_ASSET_CHUNK = 4;

const ASSET_CHUNK_BYTES = 32 * 1024; // 32 КБ чанки для надёжной передачи по RTCDataChannel
const MAX_ASSET_BYTES = 10 * 1024 * 1024; // Защитный лимит 10 МБ на один файл

export interface PeerPresence {
  clientId: number;
  userId: string;
  name: string;
  color: string;
  role: CollabRole;
  cursorWorld: Point | null;
  selectedNodeId: string | null;
  editingNodeId: string | null;
  viewMode: WorkspaceViewMode;
  viewport: { x: number; y: number; zoom: number };
  presentingSlideNodeId: string | null;
}

export interface CollabSessionState {
  status: 'idle' | 'connecting' | 'connected' | 'waiting-for-peers' | 'timeout';
  transportKind: TransportKind | null;
  creds: RoomCredentials | null;
  shareUrl: string;
  localProfile: LocalCollabProfile;
  localRole: CollabRole;
  connectedTransportPeers: number;
  peers: PeerPresence[];
  followingUserId: string | null;
  syncedInitialDoc: boolean;
  assetDownloadsInFlight: number;
}

interface IncomingAssetAssembly {
  assetId: string;
  mimeType: string;
  totalBytes: number;
  totalChunks: number;
  chunks: Array<Uint8Array | undefined>;
  receivedCount: number;
}

export type CustomTransportFactory = (params: {
  localPeerId: string;
  creds: RoomCredentials;
  handlers: P2PTransportHandlers;
  networkSettings?: CustomNetworkSettings;
}) => Promise<P2PBinaryTransport>;

export class CollabSessionManager {
  readonly store: Store<CollabSessionState>;
  private readonly editor: EditorController;
  private readonly mapId: string;
  private readonly transportFactory: CustomTransportFactory;

  private ydoc: Y.Doc | null = null;
  private awareness: Awareness | null = null;
  private binding: YjsEditorBinding | null = null;
  private transport: P2PBinaryTransport | null = null;
  private greetedPeers = new Set<string>();
  private remotePeerToClientId = new Map<string, number>();
  private requestedAssets = new Set<string>();
  private incomingAssets = new Map<string, IncomingAssetAssembly>();
  private waitTimer: ReturnType<typeof setTimeout> | null = null;
  private lastCursorSentAt = 0;
  private sessionEpoch = 0;

  constructor(params: {
    mapId: string;
    editor: EditorController;
    transportFactory?: CustomTransportFactory;
  }) {
    this.mapId = params.mapId;
    this.editor = params.editor;
    this.transportFactory = params.transportFactory ?? createHybridP2PTransport;

    const profile = loadLocalCollabProfile();
    this.store = new Store<CollabSessionState>({
      status: 'idle',
      transportKind: null,
      creds: null,
      shareUrl: '',
      localProfile: profile,
      localRole: 'editor',
      connectedTransportPeers: 0,
      peers: [],
      followingUserId: null,
      syncedInitialDoc: false,
      assetDownloadsInFlight: 0,
    });
  }

  async startSession(options: {
    creds?: RoomCredentials;
    hasLocalMap: boolean;
    role?: CollabRole;
    networkSettings?: CustomNetworkSettings;
  }): Promise<RoomCredentials> {
    this.stopSession();
    const myEpoch = ++this.sessionEpoch;

    const creds = options.creds ?? generateRoomCredentials();
    const role: CollabRole = options.role ?? (options.creds ? 'editor' : 'owner');
    const shareUrl = buildCollabShareUrl(this.mapId, creds);

    const ydoc = new Y.Doc();
    this.ydoc = ydoc;

    // Подгружаем сохранённое CRDT-состояние из IndexedDB, если ранее карта уже синхронизировалась
    const persistedYjs = await mapRepository.loadYjsState(this.mapId);
    if (myEpoch !== this.sessionEpoch) {
      ydoc.destroy();
      return creds;
    }
    if (persistedYjs && persistedYjs.byteLength > 0) {
      try {
        Y.applyUpdate(ydoc, persistedYjs, 'idb-restore');
      } catch {
        // ignore corrupted snapshot
      }
    }

    const awareness = new Awareness(ydoc);
    this.awareness = awareness;

    this.store.setState((prev) => ({
      ...prev,
      status: 'connecting',
      creds,
      shareUrl,
      localRole: role,
      syncedInitialDoc: options.hasLocalMap,
    }));

    this.publishLocalAwareness({ cursorWorld: null, presentingSlideNodeId: null });

    this.binding = bindYDocToEditorStore({
      ydoc,
      editor: this.editor,
      mapId: this.mapId,
      seedFromEditorIfEmpty: options.hasLocalMap,
      onRemoteAssetsDetected: (assets) => {
        this.requestMissingAssets(assets);
      },
      onYDocChanged: (fullStateBytes) => {
        void mapRepository.saveYjsState(this.mapId, fullStateBytes);
        if (!this.store.state.syncedInitialDoc) {
          const mat = materializeMapDocumentFromYDoc(ydoc, this.mapId);
          if (mat) {
            void mapRepository.saveMap(mat);
            this.store.setState((p) => ({ ...p, syncedInitialDoc: true }));
          }
        }
      },
    });

    // Рассылаем локальные Yjs-дельты всем подключённым пирам
    ydoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'remote-p2p' || origin === 'idb-restore') return;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_YJS_SYNC);
      syncProtocol.writeUpdate(enc, update);
      this.transport?.broadcast(encoding.toUint8Array(enc));
    });

    // Рассылаем обновления Awareness (курсор, выбранный узел, имя, камера)
    awareness.on(
      'update',
      (
        {
          added,
          updated,
          removed,
        }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        const changed = added.concat(updated).concat(removed);
        if (origin === 'local') {
          const enc = encoding.createEncoder();
          encoding.writeVarUint(enc, MSG_YJS_AWARENESS);
          encoding.writeVarUint8Array(enc, encodeAwarenessUpdate(awareness, changed));
          this.transport?.broadcast(encoding.toUint8Array(enc));
        }
        this.refreshPeersFromAwareness();
      },
    );

    // Если гость открыл ссылку на пустом браузере — ставим таймер ожидания хоста
    if (!options.hasLocalMap) {
      this.waitTimer = setTimeout(() => {
        if (!this.store.state.syncedInitialDoc && this.store.state.status !== 'idle') {
          this.store.setState((p) => ({ ...p, status: 'timeout' }));
        }
      }, 14_000);
    }

    const net = options.networkSettings ?? loadCustomNetworkSettings();
    const transport = await this.transportFactory({
      localPeerId: `${this.store.state.localProfile.userId}-${ydoc.clientID}`,
      creds,
      networkSettings: net,
      handlers: {
        onTransportReady: (kind) => {
          this.store.setState((p) => ({
            ...p,
            transportKind: kind,
            status: p.connectedTransportPeers > 0 ? 'connected' : 'waiting-for-peers',
          }));
        },
        onPeerConnected: (peerId) => {
          this.handlePeerConnected(peerId);
        },
        onPeerDisconnected: (peerId) => {
          this.handlePeerDisconnected(peerId);
        },
        onPacket: (peerId, packet) => {
          this.handleIncomingPacket(peerId, packet);
        },
      },
    });

    this.transport = transport;
    if (myEpoch !== this.sessionEpoch) {
      transport.destroy();
      return creds;
    }
    for (const pid of transport.getConnectedPeerIds()) {
      this.handlePeerConnected(pid);
    }
    return creds;
  }

  private handlePeerConnected(peerId: string): void {
    if (!this.ydoc || !this.awareness || !this.transport) return;
    if (this.greetedPeers.has(peerId)) return;
    this.greetedPeers.add(peerId);

    this.store.setState((p) => ({
      ...p,
      status: 'connected',
      connectedTransportPeers: this.transport?.getConnectedPeerIds().length ?? 1,
    }));

    // 1. Отправляем Sync Step 1 для двусторонней сверки векторов состояния Y.Doc
    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, MSG_YJS_SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, this.ydoc);
    this.transport.sendToPeer(peerId, encoding.toUint8Array(syncEncoder));

    // 2. Отправляем текущий Awareness (имя, цвет, курсор, узел)
    const awEncoder = encoding.createEncoder();
    encoding.writeVarUint(awEncoder, MSG_YJS_AWARENESS);
    encoding.writeVarUint8Array(
      awEncoder,
      encodeAwarenessUpdate(this.awareness, [this.ydoc.clientID]),
    );
    this.transport.sendToPeer(peerId, encoding.toUint8Array(awEncoder));

    // 3. Проверяем, не нужно ли дозапросить недостающие бинарные картинки у нового пира
    this.requestMissingAssets(this.editor.store.state.doc.assets);
  }

  private handlePeerDisconnected(peerId: string): void {
    this.greetedPeers.delete(peerId);
    const clientId = this.remotePeerToClientId.get(peerId);
    this.remotePeerToClientId.delete(peerId);
    if (clientId !== undefined && this.awareness) {
      removeAwarenessStates(this.awareness, [clientId], 'peer-disconnect');
    }
    const remaining = this.transport?.getConnectedPeerIds().length ?? 0;
    this.store.setState((p) => ({
      ...p,
      connectedTransportPeers: remaining,
      status: remaining > 0 ? 'connected' : 'waiting-for-peers',
    }));
  }

  private handleIncomingPacket(peerId: string, packet: Uint8Array): void {
    if (!this.ydoc || !this.awareness || packet.byteLength === 0) return;

    try {
      const decoder = decoding.createDecoder(packet);
      const msgType = decoding.readVarUint(decoder);

      if (msgType === MSG_YJS_SYNC) {
        const replyEncoder = encoding.createEncoder();
        encoding.writeVarUint(replyEncoder, MSG_YJS_SYNC);
        syncProtocol.readSyncMessage(decoder, replyEncoder, this.ydoc, 'remote-p2p');
        if (encoding.length(replyEncoder) > 1) {
          this.transport?.sendToPeer(peerId, encoding.toUint8Array(replyEncoder));
        }
        return;
      }

      if (msgType === MSG_YJS_AWARENESS) {
        const updateBytes = decoding.readVarUint8Array(decoder);
        // Запоминаем clientID удалённого пира для очистки при дисконнекте
        const tmpDec = decoding.createDecoder(updateBytes);
        const len = decoding.readVarUint(tmpDec);
        if (len > 0) {
          const firstClientId = decoding.readVarUint(tmpDec);
          this.remotePeerToClientId.set(peerId, firstClientId);
        }
        applyAwarenessUpdate(this.awareness, updateBytes, peerId);
        return;
      }

      if (msgType === MSG_ASSET_REQUEST) {
        const assetId = decoding.readVarString(decoder);
        void this.serveAssetToPeer(peerId, assetId);
        return;
      }

      if (msgType === MSG_ASSET_CHUNK) {
        const assetId = decoding.readVarString(decoder);
        const mimeType = decoding.readVarString(decoder);
        const totalBytes = decoding.readVarUint(decoder);
        const chunkIndex = decoding.readVarUint(decoder);
        const totalChunks = decoding.readVarUint(decoder);
        const chunkData = decoding.readVarUint8Array(decoder);
        void this.handleIncomingAssetChunk(
          assetId,
          mimeType,
          totalBytes,
          chunkIndex,
          totalChunks,
          chunkData,
        );
      }
    } catch {
      // Игнорируем некорректные пакеты
    }
  }

  private requestMissingAssets(assets: Record<string, AssetMeta>): void {
    if (!this.transport || this.transport.getConnectedPeerIds().length === 0) return;

    for (const [assetId, meta] of Object.entries(assets)) {
      if (meta.byteSize > MAX_ASSET_BYTES) continue;
      if (this.requestedAssets.has(assetId)) continue;
      if (getCachedAssetBytes(this.mapId, assetId)) continue;

      this.requestedAssets.add(assetId);
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_ASSET_REQUEST);
      encoding.writeVarString(enc, assetId);
      this.transport.broadcast(encoding.toUint8Array(enc));
    }
  }

  private async serveAssetToPeer(peerId: string, assetId: string): Promise<void> {
    if (!this.transport) return;
    let cached = getCachedAssetBytes(this.mapId, assetId);
    if (!cached) {
      const loaded = await mapRepository.loadMapWithAssets(this.mapId);
      if (loaded?.assetBlobs[assetId]) {
        cached = {
          bytes: loaded.assetBlobs[assetId]!,
          mimeType: loaded.document.assets[assetId]?.mimeType ?? 'image/png',
        };
      }
    }
    if (!cached || cached.bytes.byteLength === 0 || cached.bytes.byteLength > MAX_ASSET_BYTES) {
      return;
    }

    const totalBytes = cached.bytes.byteLength;
    const totalChunks = Math.max(1, Math.ceil(totalBytes / ASSET_CHUNK_BYTES));

    for (let idx = 0; idx < totalChunks; idx++) {
      const start = idx * ASSET_CHUNK_BYTES;
      const end = Math.min(totalBytes, start + ASSET_CHUNK_BYTES);
      const slice = cached.bytes.subarray(start, end);

      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_ASSET_CHUNK);
      encoding.writeVarString(enc, assetId);
      encoding.writeVarString(enc, cached.mimeType);
      encoding.writeVarUint(enc, totalBytes);
      encoding.writeVarUint(enc, idx);
      encoding.writeVarUint(enc, totalChunks);
      encoding.writeVarUint8Array(enc, slice);

      this.transport.sendToPeer(peerId, encoding.toUint8Array(enc));
    }
  }

  private async handleIncomingAssetChunk(
    assetId: string,
    mimeType: string,
    totalBytes: number,
    chunkIndex: number,
    totalChunks: number,
    chunkData: Uint8Array,
  ): Promise<void> {
    if (totalBytes > MAX_ASSET_BYTES || totalChunks === 0 || chunkIndex >= totalChunks) {
      return;
    }

    let assembly = this.incomingAssets.get(assetId);
    if (!assembly) {
      assembly = {
        assetId,
        mimeType,
        totalBytes,
        totalChunks,
        chunks: new Array<Uint8Array | undefined>(totalChunks),
        receivedCount: 0,
      };
      this.incomingAssets.set(assetId, assembly);
      this.store.setState((p) => ({
        ...p,
        assetDownloadsInFlight: this.incomingAssets.size,
      }));
    }

    if (!assembly.chunks[chunkIndex]) {
      assembly.chunks[chunkIndex] = chunkData;
      assembly.receivedCount += 1;
    }

    if (assembly.receivedCount < assembly.totalChunks) {
      return;
    }

    // Все чанки получены — собираем единый Uint8Array и сохраняем в IndexedDB
    const fullBytes = new Uint8Array(assembly.totalBytes);
    let offset = 0;
    for (const part of assembly.chunks) {
      if (!part) return;
      fullBytes.set(part, offset);
      offset += part.byteLength;
    }

    this.incomingAssets.delete(assetId);
    await mapRepository.saveSingleAsset(this.mapId, assetId, fullBytes, mimeType);

    this.store.setState((p) => ({
      ...p,
      assetDownloadsInFlight: this.incomingAssets.size,
    }));

    // Триггерим обновление холста, чтобы загруженная картинка сразу отрисовалась
    this.editor.applyRemoteDocument({ ...this.editor.store.state.doc });
  }

  private refreshPeersFromAwareness(): void {
    if (!this.awareness || !this.ydoc) return;
    const states = this.awareness.getStates();
    const peers: PeerPresence[] = [];

    states.forEach((rawState, clientId) => {
      if (clientId === this.ydoc?.clientID) return;
      const st = rawState as Partial<PeerPresence> | undefined;
      if (!st || !st.userId) return;
      peers.push({
        clientId,
        userId: st.userId,
        name: st.name || 'Участник',
        color: st.color || '#0284c7',
        role: st.role || 'editor',
        cursorWorld: st.cursorWorld ?? null,
        selectedNodeId: st.selectedNodeId ?? null,
        editingNodeId: st.editingNodeId ?? null,
        viewMode: st.viewMode ?? 'organic',
        viewport: st.viewport ?? { x: 0, y: 0, zoom: 1 },
        presentingSlideNodeId: st.presentingSlideNodeId ?? null,
      });
    });

    const followingId = this.store.state.followingUserId;
    const followedPeer = followingId ? peers.find((p) => p.userId === followingId) : undefined;

    if (followedPeer) {
      const localMode = this.editor.store.state.doc.settings.viewMode ?? 'organic';
      if (followedPeer.viewMode !== localMode) {
        this.editor.setViewMode(followedPeer.viewMode);
      }
      this.editor.setViewport(followedPeer.viewport);
    }

    this.store.setState((prev) => ({
      ...prev,
      peers,
      followingUserId:
        followingId && !peers.some((p) => p.userId === followingId) ? null : followingId,
    }));
  }

  publishLocalAwareness(patch: {
    cursorWorld?: Point | null;
    presentingSlideNodeId?: string | null;
  }): void {
    if (!this.awareness) return;
    if (patch.cursorWorld !== undefined) {
      const now = Date.now();
      if (patch.cursorWorld !== null && now - this.lastCursorSentAt < 38) {
        return;
      }
      this.lastCursorSentAt = now;
    }

    const prevLocal = (this.awareness.getLocalState() ?? {}) as Partial<PeerPresence>;
    const edState = this.editor.store.state;
    const profile = this.store.state.localProfile;

    this.awareness.setLocalState({
      userId: profile.userId,
      name: profile.name,
      color: profile.color,
      role: this.store.state.localRole,
      cursorWorld:
        patch.cursorWorld !== undefined ? patch.cursorWorld : (prevLocal.cursorWorld ?? null),
      selectedNodeId: edState.selectedNodeId,
      editingNodeId: edState.editingNodeId,
      viewMode: edState.doc.settings.viewMode ?? 'organic',
      viewport: edState.doc.viewport,
      presentingSlideNodeId:
        patch.presentingSlideNodeId !== undefined
          ? patch.presentingSlideNodeId
          : (prevLocal.presentingSlideNodeId ?? null),
    });
  }

  updateLocalProfile(patch: Partial<Pick<LocalCollabProfile, 'name' | 'color'>>): void {
    const current = this.store.state.localProfile;
    const updated: LocalCollabProfile = {
      ...current,
      name: patch.name !== undefined ? patch.name : current.name,
      color: patch.color !== undefined ? patch.color : current.color,
    };
    saveLocalCollabProfile(updated);
    this.store.setState((p) => ({ ...p, localProfile: updated }));
    this.publishLocalAwareness({});
  }

  setFollowingUser(userId: string | null): void {
    this.store.setState((p) => ({ ...p, followingUserId: userId }));
    if (userId) {
      const target = this.store.state.peers.find((p) => p.userId === userId);
      if (target) {
        this.editor.setViewMode(target.viewMode);
        this.editor.setViewport(target.viewport);
      }
    }
  }

  async regenerateRoomCredentials(): Promise<RoomCredentials> {
    const fresh = generateRoomCredentials();
    await this.startSession({
      creds: fresh,
      hasLocalMap: true,
      role: 'owner',
    });
    return fresh;
  }

  stopSession(): void {
    this.sessionEpoch += 1;
    if (this.waitTimer) {
      clearTimeout(this.waitTimer);
      this.waitTimer = null;
    }
    this.binding?.destroy();
    this.binding = null;
    this.transport?.destroy();
    this.transport = null;
    this.awareness?.destroy();
    this.awareness = null;
    this.ydoc?.destroy();
    this.ydoc = null;
    this.greetedPeers.clear();
    this.remotePeerToClientId.clear();
    this.requestedAssets.clear();
    this.incomingAssets.clear();

    this.store.setState((p) => ({
      ...p,
      status: 'idle',
      transportKind: null,
      creds: null,
      shareUrl: '',
      connectedTransportPeers: 0,
      peers: [],
      followingUserId: null,
      assetDownloadsInFlight: 0,
    }));
  }
}
