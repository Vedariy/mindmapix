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
import { createId } from '../../core/model/document';
import {
  type GraftedProposalOutcome,
  computeParticipantSectorAngleRad,
  computePersonalGladeSeedPosition,
} from '../../core/model/horizon';
import type {
  AgentInitiativeMode,
  AssetMeta,
  CoThinkingAgentArchetype,
  CoThinkingFieldPhase,
  CoThinkingSharedFieldState,
  FieldGhostProposal,
  GhostProposalMorphology,
  PersonalGladeState,
  Point,
  WorkspaceViewMode,
} from '../../core/model/types';
import type {
  ActiveDocumentPromptContext,
  CoThinkingAgentContribution,
  CoThinkingSpatialIntent,
} from '../../core/plugins/types';
import {
  getRegisteredCoThinkingPlaybooks,
  resolveActiveEpistemicOptic,
  resolveAllowedCoThinkingProviders,
} from '../../core/plugins/registry';
import { appSettingsStore } from '../../core/store/appSettingsStore';
import {
  buildCustomPromptDirectives,
  findStudioArchetypePresetById,
} from '../../core/store/coThinkingStudioStore';
import { getActiveSplitDocumentForMap } from '../../core/store/documentTextCache';
import type { EditorController } from '../../core/store/editorStore';
import { bumpOnboardingSignal } from '../../core/store/onboardingStore';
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
  resolveInviteMode,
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
  deleteFieldProposalFromYDoc,
  materializeMapDocumentFromYDoc,
  readFieldProposalsFromYDoc,
  readSharedFieldStateFromYDoc,
  upsertFieldProposalInYDoc,
  upsertPersonalGladeInYDoc,
  writeFieldPhaseInYDoc,
} from './yjsBridge';

const MSG_YJS_SYNC = 1;
const MSG_YJS_AWARENESS = 2;
const MSG_ASSET_REQUEST = 3;
const MSG_ASSET_CHUNK = 4;

const ASSET_CHUNK_BYTES = 32 * 1024; // 32 КБ чанки для надёжной передачи по RTCDataChannel
const MAX_ASSET_BYTES = 10 * 1024 * 1024; // Защитный лимит 10 МБ на один файл

export type PresenceDisplayMode = 'biomorphic-locus' | 'live-cursors';

export interface AttentionBeaconSignal {
  worldPoint?: Point;
  nodeId?: string;
  emittedAtMs: number;
}

export interface ActiveFieldAgentState {
  agentId: string;
  providerId: string;
  providerLabel: string;
  name: string;
  color: string;
  archetype: CoThinkingAgentArchetype;
  /** Опциональный ID пользовательского или библиотечного архетипа из Lens & Archetype Studio */
  customArchetypeId?: string;
  opticId?: string;
  initiativeMode: AgentInitiativeMode;
  locusNodeId: string | null;
  busy: boolean;
  pendingProposals: FieldGhostProposal[];
}

export interface PeerPresence {
  thoughtSpaceVersion?: number;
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
  activeBeacon: AttentionBeaconSignal | null;
  sharedSpotlightRootIds: string[] | null;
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
  /** Режим пространственной семиотики на холсте ('biomorphic-locus' по умолчанию — без мелькающих стрелок) */
  presenceDisplayMode: PresenceDisplayMode;
  /** Собственный активный жест «Маяк внимания» */
  localBeacon: AttentionBeaconSignal | null;
  /** Корни активного собственного приглашения «Позвать в мой луч Spotlight» */
  localSharedSpotlightRootIds: string[] | null;
  /** ID участника, в чей семантический луч Spotlight мы сейчас добровольно вошли */
  subscribedSpotlightUserId: string | null;
  /** Приглашённые в круг агенты-сомыслители (работают и без запуска сетевой комнаты) */
  activeAgents: ActiveFieldAgentState[];
  /** Изолированный слой Эфирных побегов (работает и в одиночном Кентавр-дуэте, и в сетевой комнате) */
  proposals: FieldGhostProposal[];
  /** Разделяемая фаза поля (Расхождение/Схождение), такт таймера и орбитальные Личные поляны */
  fieldState: CoThinkingSharedFieldState;
  /** ID опорного узла, над которым сейчас идёт активный пространственный синтез (для биоморфного дыхания и отмены) */
  spatialSynthesisBusyNodeId: string | null;
}

const sessionByEditorRegistry = new WeakMap<EditorController, CollabSessionManager>();
const sessionByDocIdRegistry = new Map<string, CollabSessionManager>();
const fieldLensListeners = new Set<() => void>();
let fieldLensRevision = 0;

function bumpFieldLensRevision(): void {
  fieldLensRevision += 1;
  for (const listener of fieldLensListeners) {
    listener();
  }
}

export function getCollabSessionForEditor(
  editor: EditorController,
): CollabSessionManager | undefined {
  return sessionByEditorRegistry.get(editor);
}

export function getCollabSessionForDocId(docId: string): CollabSessionManager | undefined {
  return sessionByDocIdRegistry.get(docId);
}

export function subscribeCollabFieldLens(listener: () => void): () => void {
  fieldLensListeners.add(listener);
  return () => {
    fieldLensListeners.delete(listener);
  };
}

export function getCollabFieldLensRevision(): number {
  return fieldLensRevision;
}

const ARCHETYPE_DEFAULT_LABELS: Record<CoThinkingAgentArchetype, { name: string; color: string }> =
  {
    synthesizer: { name: 'Синтезатор связей', color: '#8b5cf6' },
    'optic-holder': { name: 'Держатель Оптики', color: '#0d9488' },
    'source-scout': { name: 'Скаут источников', color: '#d97706' },
    'horizon-projector': { name: 'Проектор Горизонта', color: '#0284c7' },
  };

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
  readonly editor: EditorController;
  private readonly mapId: string;
  private readonly transportFactory: CustomTransportFactory;
  private readonly agentProviders = new Map<string, CoThinkingAgentContribution>();

  private ydoc: Y.Doc | null = null;
  private awareness: Awareness | null = null;
  private binding: YjsEditorBinding | null = null;
  private transport: P2PBinaryTransport | null = null;
  private greetedPeers = new Set<string>();
  private remotePeerToClientId = new Map<string, number>();
  private requestedAssets = new Set<string>();
  private incomingAssets = new Map<string, IncomingAssetAssembly>();
  private waitTimer: ReturnType<typeof setTimeout> | null = null;
  private beaconTimer: ReturnType<typeof setTimeout> | null = null;
  private activeSpatialAbort: AbortController | null = null;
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
      presenceDisplayMode: 'biomorphic-locus',
      localBeacon: null,
      localSharedSpotlightRootIds: null,
      subscribedSpotlightUserId: null,
      activeAgents: [],
      proposals: [],
      fieldState: {
        phase: 'convergence',
        phaseEndsAtMs: null,
        phaseDurationSec: null,
        glades: {},
      },
      spatialSynthesisBusyNodeId: null,
    });

    sessionByEditorRegistry.set(this.editor, this);
    sessionByDocIdRegistry.set(this.mapId, this);
    sessionByDocIdRegistry.set(this.editor.store.state.doc.id, this);
    this.store.subscribe(() => {
      sessionByDocIdRegistry.set(this.editor.store.state.doc.id, this);
      bumpFieldLensRevision();
      bumpOnboardingSignal();
    });
  }

  async startSession(options: {
    creds?: RoomCredentials;
    hasLocalMap: boolean;
    role?: CollabRole;
    networkSettings?: CustomNetworkSettings;
  }): Promise<RoomCredentials> {
    const preSessionProposals = this.store.state.proposals;
    const preSessionFieldState = this.store.state.fieldState;
    this.stopSession();
    const myEpoch = ++this.sessionEpoch;

    const net = options.networkSettings ?? loadCustomNetworkSettings();
    const creds = options.creds ?? generateRoomCredentials(resolveInviteMode(net));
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
      shareUrl: '',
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
      onFieldAuxiliaryChanged: () => {
        this.refreshFieldAuxiliaryFromYDoc();
      },
    });

    if (options.hasLocalMap) {
      if (preSessionProposals.length > 0) {
        for (const prop of preSessionProposals) {
          upsertFieldProposalInYDoc(ydoc, prop, 'initial-seed');
        }
      }
      if (
        preSessionFieldState.phase !== 'divergence' ||
        preSessionFieldState.phaseEndsAtMs !== null
      ) {
        writeFieldPhaseInYDoc(
          ydoc,
          preSessionFieldState.phase,
          preSessionFieldState.phaseEndsAtMs,
          'initial-seed',
        );
      }
      const preSessionGlades = Object.values(preSessionFieldState.glades);
      for (const glade of preSessionGlades) {
        upsertPersonalGladeInYDoc(ydoc, glade, 'initial-seed');
      }
    }
    this.refreshFieldAuxiliaryFromYDoc();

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

    const transport = await this.transportFactory({
      localPeerId: `${this.store.state.localProfile.userId}-${ydoc.clientID}`,
      creds,
      networkSettings: net,
      handlers: {
        onTransportReady: (kind) => {
          if (myEpoch !== this.sessionEpoch) return;
          this.store.setState((p) => ({
            ...p,
            transportKind: kind,
            status: p.connectedTransportPeers > 0 ? 'connected' : 'waiting-for-peers',
          }));
        },
        onPeerConnected: (peerId) => {
          if (myEpoch !== this.sessionEpoch) return;
          this.handlePeerConnected(peerId);
        },
        onPeerDisconnected: (peerId) => {
          if (myEpoch !== this.sessionEpoch) return;
          this.handlePeerDisconnected(peerId);
        },
        onPacket: (peerId, packet) => {
          if (myEpoch !== this.sessionEpoch) return;
          this.handleIncomingPacket(peerId, packet);
        },
      },
    }).catch(() => null);

    if (myEpoch !== this.sessionEpoch) {
      transport?.destroy();
      return creds;
    }
    if (!transport) {
      this.store.setState((p) => ({ ...p, status: 'timeout' }));
      return creds;
    }
    this.transport = transport;
    this.store.setState((p) => ({ ...p, shareUrl }));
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
        thoughtSpaceVersion: st.thoughtSpaceVersion,
        cursorWorld: st.cursorWorld ?? null,
        selectedNodeId: st.selectedNodeId ?? null,
        editingNodeId: st.editingNodeId ?? null,
        viewMode: st.viewMode ?? 'organic',
        viewport: st.viewport ?? { x: 0, y: 0, zoom: 1 },
        presentingSlideNodeId: st.presentingSlideNodeId ?? null,
        activeBeacon: st.activeBeacon ?? null,
        sharedSpotlightRootIds: Array.isArray(st.sharedSpotlightRootIds)
          ? st.sharedSpotlightRootIds
          : null,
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

    const subSpotlightId = this.store.state.subscribedSpotlightUserId;
    const subPeerStillSharing = subSpotlightId
      ? peers.some(
          (p) =>
            p.userId === subSpotlightId &&
            Boolean(p.sharedSpotlightRootIds && p.sharedSpotlightRootIds.length > 0),
        )
      : false;

    this.store.setState((prev) => ({
      ...prev,
      peers,
      followingUserId:
        followingId && !peers.some((p) => p.userId === followingId) ? null : followingId,
      subscribedSpotlightUserId: subPeerStillSharing ? subSpotlightId : null,
    }));
  }

  publishLocalAwareness(patch: {
    cursorWorld?: Point | null;
    presentingSlideNodeId?: string | null;
    activeBeacon?: AttentionBeaconSignal | null;
    sharedSpotlightRootIds?: string[] | null;
  }): void {
    if (!this.awareness) return;
    const prevLocal = (this.awareness.getLocalState() ?? {}) as Partial<PeerPresence>;
    const edState = this.editor.store.state;
    const hasSemanticStateChange =
      prevLocal.selectedNodeId !== edState.selectedNodeId ||
      prevLocal.editingNodeId !== edState.editingNodeId ||
      prevLocal.viewMode !== (edState.doc.settings.viewMode ?? 'organic') ||
      patch.presentingSlideNodeId !== undefined ||
      patch.activeBeacon !== undefined ||
      patch.sharedSpotlightRootIds !== undefined;

    if (patch.cursorWorld !== undefined) {
      if (patch.cursorWorld === null) {
        this.lastCursorSentAt = 0;
      } else {
        const now = Date.now();
        if (!hasSemanticStateChange && now - this.lastCursorSentAt < 38) {
          return;
        }
        this.lastCursorSentAt = now;
      }
    }

    const profile = this.store.state.localProfile;
    const beacon =
      patch.activeBeacon !== undefined ? patch.activeBeacon : this.store.state.localBeacon;
    const sharedSpotlight =
      patch.sharedSpotlightRootIds !== undefined
        ? patch.sharedSpotlightRootIds
        : this.store.state.localSharedSpotlightRootIds;

    this.awareness.setLocalState({
      userId: profile.userId,
      name: profile.name,
      color: profile.color,
      role: this.store.state.localRole,
      thoughtSpaceVersion: 1,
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
      activeBeacon: beacon ?? null,
      sharedSpotlightRootIds: sharedSpotlight ?? null,
    });
  }

  updateLocalProfile(
    patch: Partial<Pick<LocalCollabProfile, 'userId' | 'name' | 'color'>>,
  ): void {
    const current = this.store.state.localProfile;
    const updated: LocalCollabProfile = {
      ...current,
      userId: patch.userId !== undefined ? patch.userId : current.userId,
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
    const fresh = generateRoomCredentials(
      this.store.state.creds?.via ?? resolveInviteMode(loadCustomNetworkSettings()),
    );
    await this.startSession({
      creds: fresh,
      hasLocalMap: true,
      role: 'owner',
    });
    return fresh;
  }

  private refreshFieldAuxiliaryFromYDoc(): void {
    if (!this.ydoc) return;
    const proposals = readFieldProposalsFromYDoc(this.ydoc);
    const fieldState = readSharedFieldStateFromYDoc(this.ydoc);
    this.store.setState((prev) => ({
      ...prev,
      proposals,
      fieldState,
    }));
  }

  upsertFieldProposal(proposal: FieldGhostProposal): void {
    if (this.ydoc) {
      upsertFieldProposalInYDoc(this.ydoc, proposal);
      this.refreshFieldAuxiliaryFromYDoc();
      return;
    }
    this.store.setState((prev) => {
      const next = prev.proposals.filter((p) => p.id !== proposal.id);
      next.push(structuredClone(proposal));
      next.sort(
        (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
      );
      return { ...prev, proposals: next };
    });
  }

  dissolveFieldProposal(proposalId: string): void {
    if (this.ydoc) {
      deleteFieldProposalFromYDoc(this.ydoc, proposalId);
      this.refreshFieldAuxiliaryFromYDoc();
      return;
    }
    this.store.setState((prev) => ({
      ...prev,
      proposals: prev.proposals.filter((p) => p.id !== proposalId),
    }));
  }

  /**
   * Edit-before-Graft: позволяет автору отредактировать формулировку и выбор дочерних под-семян
   * Эфирного побега перед прививкой, сохраняя его исходный `id` (и серверный `Authority ProID`) неизменным.
   */
  updateFieldProposalDraft(
    proposalId: string,
    patch: { title?: string; rationale?: string; childSeeds?: string[] },
  ): FieldGhostProposal | null {
    const existing = this.store.state.proposals.find((p) => p.id === proposalId);
    if (!existing) return null;
    const nextTitle = patch.title !== undefined ? patch.title.trim() : existing.title;
    if (!nextTitle) return existing;

    const updated: FieldGhostProposal = {
      ...structuredClone(existing),
      id: existing.id,
      title: nextTitle,
      ...(patch.rationale !== undefined
        ? patch.rationale.trim()
          ? { rationale: patch.rationale.trim() }
          : { rationale: undefined }
        : {}),
      ...(patch.childSeeds !== undefined
        ? {
            childSeeds: patch.childSeeds
              .map((s) => s.trim())
              .filter(Boolean),
          }
        : {}),
    };
    this.upsertFieldProposal(updated);
    return updated;
  }

  graftFieldProposal(
    proposalId: string,
    options?: { mode?: 'default' | 'plant-as-seed' },
  ): GraftedProposalOutcome | null {
    const target = this.store.state.proposals.find((p) => p.id === proposalId);
    if (!target) return null;
    const outcome = this.editor.graftFieldProposal(target, options);
    if (outcome) {
      this.dissolveFieldProposal(proposalId);
    }
    return outcome;
  }

  setFieldPhase(phase: CoThinkingFieldPhase, durationSec?: number | null): void {
    // При переходе круга из Расхождения в Схождение автоматически поднимаем завесы черновиков на полянах
    if (phase === 'convergence') {
      const existingGlades = Object.values(this.store.state.fieldState.glades);
      for (const g of existingGlades) {
        if (g.veiled) {
          this.upsertPersonalGlade({
            participantId: g.participantId,
            participantName: g.participantName,
            color: g.color,
            sectorAngleRad: g.sectorAngleRad,
            veiled: false,
            memberNodeIds: g.memberNodeIds,
          });
        }
      }
    }

    if (this.ydoc) {
      writeFieldPhaseInYDoc(this.ydoc, phase, durationSec);
      this.refreshFieldAuxiliaryFromYDoc();
      return;
    }
    this.store.setState((prev) => ({
      ...prev,
      fieldState: {
        ...prev.fieldState,
        phase,
        phaseDurationSec: durationSec && durationSec > 0 ? durationSec : null,
        phaseEndsAtMs: durationSec && durationSec > 0 ? Date.now() + durationSec * 1000 : null,
      },
    }));
  }

  upsertPersonalGlade(gladeInput: Omit<PersonalGladeState, 'updatedAt'>): void {
    const glade: PersonalGladeState = {
      ...structuredClone(gladeInput),
      updatedAt: new Date().toISOString(),
    };
    if (this.ydoc) {
      upsertPersonalGladeInYDoc(this.ydoc, glade);
      this.refreshFieldAuxiliaryFromYDoc();
      return;
    }
    this.store.setState((prev) => ({
      ...prev,
      fieldState: {
        ...prev.fieldState,
        glades: {
          ...prev.fieldState.glades,
          [glade.participantId]: glade,
        },
      },
    }));
  }

  ensurePersonalGlade(options?: { veiled?: boolean }): PersonalGladeState {
    const profile = this.store.state.localProfile;
    const existing = this.store.state.fieldState.glades[profile.userId];
    if (existing) {
      if (options?.veiled !== undefined && existing.veiled !== options.veiled) {
        this.upsertPersonalGlade({ ...existing, veiled: options.veiled });
        return this.store.state.fieldState.glades[profile.userId]!;
      }
      return existing;
    }
    const existingSlotCount = Object.keys(this.store.state.fieldState.glades).length;
    const sectorAngleRad = computeParticipantSectorAngleRad(profile.userId, existingSlotCount);
    const defaultVeiled =
      options?.veiled ?? this.store.state.fieldState.phase === 'divergence';
    this.upsertPersonalGlade({
      participantId: profile.userId,
      participantName: profile.name,
      color: profile.color,
      sectorAngleRad,
      veiled: defaultVeiled,
      memberNodeIds: [],
    });
    return this.store.state.fieldState.glades[profile.userId]!;
  }

  setPersonalGladeVeiled(veiled: boolean): void {
    this.ensurePersonalGlade({ veiled });
  }

  plantSeedInPersonalGlade(text: string): string {
    const cleanText = text.trim() || 'Семя мысли';
    const glade = this.ensurePersonalGlade();
    const doc = this.editor.store.state.doc;
    const validExistingIds = glade.memberNodeIds.filter((id) => Boolean(doc.nodes[id]));
    const pos = computePersonalGladeSeedPosition(
      doc,
      glade.sectorAngleRad,
      validExistingIds.length,
    );
    const createdId = this.editor.addFreeNode({
      position: pos,
      text: cleanText,
      presentation: 'sticky-note',
      colorTone: 'mint',
      startEdit: false,
    });
    // Фиксируем также capturePos, чтобы в режиме «Пузыри / Поток» семена поляны лежали в своём секторе без наложений в центре
    this.editor.applyDocMutation(
      'Привязка позиции семени на Личной поляне',
      (draft) => {
        const node = draft.nodes[createdId];
        if (node) {
          node.geometry.capturePos = { x: pos.x, y: pos.y };
        }
      },
      { recordHistory: false },
    );
    this.upsertPersonalGlade({
      ...glade,
      memberNodeIds: [...validExistingIds, createdId],
    });
    return createdId;
  }

  proposeHumanGhostSprout(params: {
    anchorNodeId: string;
    title: string;
    rationale?: string;
    morphology?: GhostProposalMorphology;
    secondaryNodeId?: string;
  }): FieldGhostProposal | null {
    const cleanTitle = params.title.trim();
    if (!cleanTitle) return null;
    const profile = this.store.state.localProfile;
    const proposal: FieldGhostProposal = {
      id: createId({ entity: 'node', origin: 'manual' }),
      morphology: params.morphology ?? 'branch-sprout',
      authorId: profile.userId,
      authorName: profile.name,
      authorKind: 'human',
      authorColor: profile.color,
      anchorNodeId: params.anchorNodeId,
      ...(params.secondaryNodeId ? { secondaryNodeId: params.secondaryNodeId } : {}),
      title: cleanTitle,
      ...(params.rationale?.trim() ? { rationale: params.rationale.trim() } : {}),
      createdAt: new Date().toISOString(),
    };
    this.upsertFieldProposal(proposal);
    return proposal;
  }

  setPresenceDisplayMode(mode: PresenceDisplayMode): void {
    this.store.setState((prev) => ({ ...prev, presenceDisplayMode: mode }));
  }

  emitAttentionBeacon(target: { nodeId?: string; worldPoint?: Point }): void {
    const signal: AttentionBeaconSignal = {
      ...(target.nodeId ? { nodeId: target.nodeId } : {}),
      ...(target.worldPoint ? { worldPoint: target.worldPoint } : {}),
      emittedAtMs: Date.now(),
    };
    if (this.beaconTimer) {
      clearTimeout(this.beaconTimer);
      this.beaconTimer = null;
    }
    this.store.setState((prev) => ({ ...prev, localBeacon: signal }));
    this.publishLocalAwareness({ activeBeacon: signal });

    this.beaconTimer = setTimeout(() => {
      this.beaconTimer = null;
      this.store.setState((prev) => ({ ...prev, localBeacon: null }));
      this.publishLocalAwareness({ activeBeacon: null });
    }, 4500);
  }

  setLocalSharedSpotlight(rootNodeIds: string[] | null): void {
    const doc = this.editor.store.state.doc;
    const cleanIds = rootNodeIds
      ? Array.from(new Set(rootNodeIds.filter((id) => Boolean(doc.nodes[id]))))
      : null;
    const next = cleanIds && cleanIds.length > 0 ? cleanIds : null;
    this.store.setState((prev) => ({
      ...prev,
      localSharedSpotlightRootIds: next,
      ...(next ? { subscribedSpotlightUserId: null } : {}),
    }));
    this.publishLocalAwareness({ sharedSpotlightRootIds: next });
  }

  setSubscribedSpotlightUser(userId: string | null): void {
    this.store.setState((prev) => ({
      ...prev,
      subscribedSpotlightUserId: userId,
    }));
  }

  inviteAgentToCircle(params: {
    provider: CoThinkingAgentContribution;
    archetype?: CoThinkingAgentArchetype;
    customArchetypeId?: string;
    opticId?: string;
    initiativeMode?: AgentInitiativeMode;
    customName?: string;
    customColor?: string;
  }): string {
    const playbooks = getRegisteredCoThinkingPlaybooks();
    const customPreset = params.customArchetypeId
      ? findStudioArchetypePresetById(params.customArchetypeId, playbooks)
      : undefined;
    const effectiveArchetype: CoThinkingAgentArchetype =
      customPreset?.baseArchetype ?? params.archetype ?? 'optic-holder';
    const defaults = ARCHETYPE_DEFAULT_LABELS[effectiveArchetype];
    const agentId = customPreset
      ? `agent-${params.provider.id}-custom-${customPreset.id}`
      : `agent-${params.provider.id}-${effectiveArchetype}`;
    this.agentProviders.set(params.provider.id, params.provider);

    const effectiveOpticId = params.opticId ?? customPreset?.preferredOpticId;
    const effectiveInitiative =
      params.initiativeMode ??
      customPreset?.defaultInitiativeMode ??
      appSettingsStore.state.aiDefaultInitiativeMode ??
      'reflective';

    this.store.setState((prev) => {
      const existingIdx = prev.activeAgents.findIndex((a) => a.agentId === agentId);
      const entry: ActiveFieldAgentState = {
        agentId,
        providerId: params.provider.id,
        providerLabel: params.provider.label,
        name: params.customName?.trim() || customPreset?.name || defaults.name,
        color: params.customColor?.trim() || customPreset?.color || defaults.color,
        archetype: effectiveArchetype,
        ...(customPreset ? { customArchetypeId: customPreset.id } : {}),
        ...(effectiveOpticId ? { opticId: effectiveOpticId } : {}),
        initiativeMode: effectiveInitiative,
        locusNodeId: null,
        busy: false,
        pendingProposals: existingIdx >= 0 ? prev.activeAgents[existingIdx]!.pendingProposals : [],
      };
      const next = [...prev.activeAgents];
      if (existingIdx >= 0) {
        next[existingIdx] = entry;
      } else {
        next.push(entry);
      }
      return { ...prev, activeAgents: next };
    });

    return agentId;
  }

  removeAgentFromCircle(agentId: string): void {
    this.store.setState((prev) => ({
      ...prev,
      activeAgents: prev.activeAgents.filter((a) => a.agentId !== agentId),
    }));
  }

  setAgentInitiativeMode(agentId: string, mode: AgentInitiativeMode): void {
    this.store.setState((prev) => ({
      ...prev,
      activeAgents: prev.activeAgents.map((a) =>
        a.agentId === agentId ? { ...a, initiativeMode: mode } : a,
      ),
    }));
  }

  cancelActiveSpatialRequests(): void {
    if (this.activeSpatialAbort) {
      this.activeSpatialAbort.abort();
      this.activeSpatialAbort = null;
    }
    this.store.setState((prev) => ({
      ...prev,
      spatialSynthesisBusyNodeId: null,
      activeAgents: prev.activeAgents.map((a) => (a.busy ? { ...a, busy: false } : a)),
    }));
  }

  private resolveEffectiveFocusIds(explicitFocusIds?: string[]): string[] {
    const doc = this.editor.store.state.doc;
    const edState = this.editor.store.state;
    if (explicitFocusIds && explicitFocusIds.length > 0) {
      const valid = explicitFocusIds.filter((id) => Boolean(doc.nodes[id]));
      if (valid.length > 0) return valid;
    }
    if (edState.selectedNodeIds.length > 0) {
      const valid = edState.selectedNodeIds.filter((id) => Boolean(doc.nodes[id]));
      if (valid.length > 0) return valid;
    }
    if (edState.selectedNodeId && doc.nodes[edState.selectedNodeId]) {
      return [edState.selectedNodeId];
    }
    return doc.rootIds.slice(0, 1);
  }

  /**
   * Прямой вызов пространственного веера намерений на узле или мульти-выделении (работает без ручного открытия Круга),
   * строго соблюдая `doc.settings.aiAccessPolicy`, настройки объёма контекста и активную `🧭 Оптику`.
   */
  async invokeSpatialIntent(params: {
    intent: CoThinkingSpatialIntent;
    focusNodeIds?: string[];
    archetype?: CoThinkingAgentArchetype;
    customArchetypeId?: string;
    opticId?: string;
    promptNote?: string;
    activeDocument?: ActiveDocumentPromptContext;
    publishProposals?: boolean;
  }): Promise<FieldGhostProposal[]> {
    const doc = this.editor.store.state.doc;
    const appSettings = appSettingsStore.state;
    const allowedProviders = resolveAllowedCoThinkingProviders(
      doc,
      appSettings.preferredAiProviderId,
    );
    if (allowedProviders.length === 0) {
      return [];
    }

    const provider = allowedProviders[0]!;
    this.agentProviders.set(provider.id, provider);

    const effectiveFocus = this.resolveEffectiveFocusIds(params.focusNodeIds);
    const playbooks = getRegisteredCoThinkingPlaybooks();
    const activeMapOptic = resolveActiveEpistemicOptic(doc);
    const activeCustomAgentId =
      params.customArchetypeId ?? this.store.state.activeAgents[0]?.customArchetypeId;
    const customArchPreset = findStudioArchetypePresetById(activeCustomAgentId, playbooks);
    const effectiveOpticId =
      params.opticId ?? activeMapOptic?.opticId ?? customArchPreset?.preferredOpticId;
    const customDirectives = buildCustomPromptDirectives({
      customOpticId:
        params.opticId ??
        (activeMapOptic?.isCustomStudioLens
          ? activeMapOptic.opticId
          : doc.settings.activeCustomOpticId) ??
        customArchPreset?.preferredOpticId,
      customArchetypeId: customArchPreset?.id,
      extraPacks: playbooks,
    });

    const cachedSplitDoc = appSettings.aiIncludeDocumentExcerpts
      ? getActiveSplitDocumentForMap(doc.id)
      : null;
    const effectiveActiveDoc: ActiveDocumentPromptContext | undefined =
      params.activeDocument ??
      (cachedSplitDoc
        ? {
            assetId: cachedSplitDoc.assetId,
            fileName: cachedSplitDoc.fileName,
            ownerNodeId: cachedSplitDoc.ownerNodeId,
            textExcerpt: cachedSplitDoc.plainText,
            ...(cachedSplitDoc.selectedQuote
              ? { selectedQuote: cachedSplitDoc.selectedQuote }
              : {}),
          }
        : undefined);

    const isDocumentIntent =
      params.intent === 'document-extract' ||
      params.intent === 'document-verify' ||
      params.intent === 'quote-crystallize' ||
      params.intent === 'document-submap';

    if (isDocumentIntent && !appSettings.aiIncludeDocumentExcerpts) {
      throw new Error('Для этого действия разрешите выдержки документов в настройках «Интеллект и приватность».');
    }

    const chosenArchetype: CoThinkingAgentArchetype =
      params.archetype ??
      (isDocumentIntent
        ? 'source-scout'
        : params.intent === 'bridge-selection' ||
            params.intent === 'synthesize-cluster' ||
            params.intent === 'fast-capture-constellations' ||
            params.intent === 'voice-stream-atomize'
          ? 'synthesizer'
          : params.intent === 'optic-challenge'
            ? 'optic-holder'
            : this.store.state.activeAgents[0]?.archetype ?? 'optic-holder');

    if (this.activeSpatialAbort) {
      this.activeSpatialAbort.abort();
    }
    const controller = new AbortController();
    this.activeSpatialAbort = controller;

    this.store.setState((prev) => ({
      ...prev,
      spatialSynthesisBusyNodeId: effectiveFocus[0] ?? null,
      activeAgents: prev.activeAgents.map((a) =>
        a.archetype === 'optic-holder' && !a.opticId && effectiveOpticId
          ? { ...a, opticId: effectiveOpticId }
          : a,
      ),
    }));

    try {
      const rawResults = await provider.invokeOnField({
        doc,
        archetype: chosenArchetype,
        opticId: effectiveOpticId,
        focusNodeIds: effectiveFocus,
        facets: doc.meta.horizon?.facets,
        fieldPhase: this.store.state.fieldState.phase,
        intent: params.intent,
        promptNote: params.promptNote,
        activeDocument: effectiveActiveDoc,
        contextPolicy: {
          scope: appSettings.aiContextScope,
          includeNotes: appSettings.aiIncludeNotes,
          includeDocuments: appSettings.aiIncludeDocumentExcerpts,
        },
        stylePolicy: {
          language: appSettings.aiResponseLanguage,
          density: appSettings.aiNodeDensity,
        },
        ...(customDirectives ? { customDirectives } : {}),
        signal: controller.signal,
      });

      const results = rawResults.map((prop) => {
        const withAuthor = customArchPreset
          ? {
              ...prop,
              authorName: customArchPreset.name,
              authorColor: customArchPreset.color,
            }
          : prop;
        return effectiveActiveDoc && isDocumentIntent && !withAuthor.sourceAnchor
          ? {
              ...withAuthor,
              sourceAnchor: {
                assetId: effectiveActiveDoc.assetId,
                fileName: effectiveActiveDoc.fileName,
                ...(effectiveActiveDoc.ownerNodeId
                  ? { ownerNodeId: effectiveActiveDoc.ownerNodeId }
                  : {}),
                ...(effectiveActiveDoc.selectedQuote
                  ? { quoteExcerpt: effectiveActiveDoc.selectedQuote.slice(0, 220) }
                  : {}),
              },
            }
          : withAuthor;
      });

      if (params.publishProposals !== false) {
        for (const prop of results) {
          this.upsertFieldProposal(prop);
        }
      }

      if (this.activeSpatialAbort === controller) {
        this.activeSpatialAbort = null;
      }
      this.store.setState((prev) => ({
        ...prev,
        spatialSynthesisBusyNodeId: null,
      }));
      return results;
    } catch (err) {
      if (this.activeSpatialAbort === controller) {
        this.activeSpatialAbort = null;
      }
      this.store.setState((prev) => ({
        ...prev,
        spatialSynthesisBusyNodeId: null,
      }));
      if (controller.signal.aborted) {
        return [];
      }
      throw err;
    }
  }

  async invokeAgentBeacon(params: {
    agentId?: string;
    focusNodeIds?: string[];
    intent?: CoThinkingSpatialIntent;
    promptNote?: string;
    deferIfReflective?: boolean;
  }): Promise<FieldGhostProposal[]> {
    const doc = this.editor.store.state.doc;
    const appSettings = appSettingsStore.state;
    const allowedProviders = resolveAllowedCoThinkingProviders(
      doc,
      appSettings.preferredAiProviderId,
    );
    const allowedIds = new Set(allowedProviders.map((p) => p.id));

    const agents = this.store.state.activeAgents;
    const targetAgent = params.agentId
      ? agents.find((a) => a.agentId === params.agentId)
      : agents[0];
    if (!targetAgent) return [];

    // Строго соблюдаем политику приватности карты (`air-gapped` / `local-only`)
    const provider =
      allowedProviders.find((p) => p.id === targetAgent.providerId) ??
      (allowedIds.has(targetAgent.providerId)
        ? this.agentProviders.get(targetAgent.providerId)
        : undefined);
    if (!provider) return [];

    const effectiveFocus = this.resolveEffectiveFocusIds(params.focusNodeIds);
    const playbooks = getRegisteredCoThinkingPlaybooks();
    const activeMapOptic = resolveActiveEpistemicOptic(doc);
    const effectiveOpticId =
      targetAgent.opticId ??
      (targetAgent.archetype === 'optic-holder' ? activeMapOptic?.opticId : undefined);
    const customDirectives = buildCustomPromptDirectives({
      customOpticId:
        targetAgent.opticId ??
        (activeMapOptic?.isCustomStudioLens
          ? activeMapOptic.opticId
          : doc.settings.activeCustomOpticId),
      customArchetypeId: targetAgent.customArchetypeId,
      extraPacks: playbooks,
    });

    if (this.activeSpatialAbort) {
      this.activeSpatialAbort.abort();
    }
    const controller = new AbortController();
    this.activeSpatialAbort = controller;

    this.store.setState((prev) => ({
      ...prev,
      spatialSynthesisBusyNodeId: effectiveFocus[0] ?? null,
      activeAgents: prev.activeAgents.map((a) =>
        a.agentId === targetAgent.agentId
          ? {
              ...a,
              busy: true,
              locusNodeId: effectiveFocus[0] ?? null,
              ...(effectiveOpticId && !a.opticId ? { opticId: effectiveOpticId } : {}),
            }
          : a,
      ),
    }));

    try {
      const rawAgentResults = await provider.invokeOnField({
        doc,
        archetype: targetAgent.archetype,
        opticId: effectiveOpticId,
        focusNodeIds: effectiveFocus,
        facets: doc.meta.horizon?.facets,
        fieldPhase: this.store.state.fieldState.phase,
        intent: params.intent,
        promptNote: params.promptNote,
        contextPolicy: {
          scope: appSettings.aiContextScope,
          includeNotes: appSettings.aiIncludeNotes,
          includeDocuments: appSettings.aiIncludeDocumentExcerpts,
        },
        stylePolicy: {
          language: appSettings.aiResponseLanguage,
          density: appSettings.aiNodeDensity,
        },
        ...(customDirectives ? { customDirectives } : {}),
        signal: controller.signal,
      });

      const results = targetAgent.customArchetypeId
        ? rawAgentResults.map((prop) => ({
            ...prop,
            authorName: targetAgent.name,
            authorColor: targetAgent.color,
          }))
        : rawAgentResults;

      if (this.activeSpatialAbort === controller) {
        this.activeSpatialAbort = null;
      }

      const shouldDefer =
        Boolean(params.deferIfReflective) && targetAgent.initiativeMode === 'reflective';

      if (shouldDefer && results.length > 0) {
        this.store.setState((prev) => ({
          ...prev,
          spatialSynthesisBusyNodeId: null,
          activeAgents: prev.activeAgents.map((a) =>
            a.agentId === targetAgent.agentId
              ? {
                  ...a,
                  busy: false,
                  pendingProposals: [...a.pendingProposals, ...results],
                }
              : a,
          ),
        }));
      } else {
        for (const prop of results) {
          this.upsertFieldProposal(prop);
        }
        this.store.setState((prev) => ({
          ...prev,
          spatialSynthesisBusyNodeId: null,
          activeAgents: prev.activeAgents.map((a) =>
            a.agentId === targetAgent.agentId ? { ...a, busy: false } : a,
          ),
        }));
      }
      return results;
    } catch (err) {
      if (this.activeSpatialAbort === controller) {
        this.activeSpatialAbort = null;
      }
      this.store.setState((prev) => ({
        ...prev,
        spatialSynthesisBusyNodeId: null,
        activeAgents: prev.activeAgents.map((a) =>
          a.agentId === targetAgent.agentId ? { ...a, busy: false } : a,
        ),
      }));
      if (controller.signal.aborted) {
        return [];
      }
      throw err;
    }
  }

  revealAgentObservations(agentId: string): number {
    const agent = this.store.state.activeAgents.find((a) => a.agentId === agentId);
    if (!agent || agent.pendingProposals.length === 0) return 0;
    const toPublish = [...agent.pendingProposals];
    this.store.setState((prev) => ({
      ...prev,
      activeAgents: prev.activeAgents.map((a) =>
        a.agentId === agentId ? { ...a, pendingProposals: [] } : a,
      ),
    }));
    for (const prop of toPublish) {
      this.upsertFieldProposal(prop);
    }
    return toPublish.length;
  }

  stopSession(): void {
    this.sessionEpoch += 1;
    if (this.waitTimer) {
      clearTimeout(this.waitTimer);
      this.waitTimer = null;
    }
    if (this.beaconTimer) {
      clearTimeout(this.beaconTimer);
      this.beaconTimer = null;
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
      localBeacon: null,
      localSharedSpotlightRootIds: null,
      subscribedSpotlightUserId: null,
      assetDownloadsInFlight: 0,
    }));
  }
}
