// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import { Radio, RefreshCw, Sparkles, Sprout } from 'lucide-react';
import React, { useState } from 'react';
import { getSubtreeIds } from '../../core/model/document';
import {
  type GraftedProposalOutcome,
  computeRootLineageHighlightSet,
} from '../../core/model/horizon';
import type {
  CoThinkingFieldPhase,
  FieldGhostProposal,
  MapDocument,
  MindNode,
  PersonalGladeState,
  Point,
} from '../../core/model/types';
import type {
  CanvasAttentionMaskInput,
  CollabSessionPort,
  CollabSessionSnapshot,
  FieldParticipantPresence,
  MindMapixPlugin,
  ResolvedCanvasAttentionMask,
} from '../../core/plugins/types';
import type { EditorController } from '../../core/store/editorStore';
import {
  CollabSessionManager,
  type CollabSessionState,
  getCollabFieldLensRevision,
  getCollabSessionForDocId,
  getCollabSessionForEditor,
  subscribeCollabFieldLens,
} from './collabSession';
import { buildCollabHash, parseCollabHash } from './crypto';
import type { CustomNetworkSettings } from './iceConfig';
import { CollabPopover } from './ui/CollabPopover';
import { PeerCursorsOverlay } from './ui/PeerCursorsOverlay';
import {
  CanvasSpatialAiHud,
  SingleNodeSpatialIntentFan,
} from './ui/SpatialAiIntentBar';
import { SplitDocumentAiBar } from './ui/SplitDocumentAiBar';
import {
  FastCaptureConstellationsSvgOverlay,
  FastCaptureWave3DockControls,
  FastCaptureVoiceButton,
  FastCaptureWave3DockPanel,
} from './ui/FastCaptureWave3Controls';
import {
  LensArchetypeStudioModal,
  LensArchetypeStudioSettingsSection,
  LensArchetypeStudioWorkspace,
} from './ui/LensArchetypeStudioModal';
import {
  CENTAUR_DOCUMENTS_VOICE_TRACK_ID,
  COTHINKING_CIRCLE_TRACK_ID,
  COTHINKING_ONBOARDING_TRACKS,
  STUDIO_LENSES_PRIVACY_TRACK_ID,
} from './cothinkingOnboardingTracks';

export {
  CENTAUR_DOCUMENTS_VOICE_TRACK_ID,
  COTHINKING_CIRCLE_TRACK_ID,
  COTHINKING_ONBOARDING_TRACKS,
  STUDIO_LENSES_PRIVACY_TRACK_ID,
};

export { CollabSessionManager } from './collabSession';
export * from './branchArtifactStore';
export * from './contextualDialogueStore';
export * from './fastCaptureWave3Store';
export * from './crypto';
export * from './iceConfig';
export * from './p2pTransport';
export * from './yjsBridge';
export {
  LensArchetypeStudioModal,
  LensArchetypeStudioSettingsSection,
  LensArchetypeStudioWorkspace,
};

function buildCollabSnapshot(
  state: CollabSessionState,
  editor: EditorController,
): CollabSessionSnapshot {
  const edState = editor.store.state;
  const localParticipant = {
    participantId: state.localProfile.userId,
    name: state.localProfile.name,
    color: state.localProfile.color,
  };
  const participants: FieldParticipantPresence[] = [
    {
      participantId: state.localProfile.userId,
      kind: 'human',
      name: state.localProfile.name,
      color: state.localProfile.color,
      locusNodeId: edState.selectedNodeId,
      editingNodeId: edState.editingNodeId,
      viewMode: edState.doc.settings.viewMode ?? 'organic',
    },
    ...state.peers.map((peer) => ({
      participantId: peer.userId,
      kind: 'human' as const,
      name: peer.name,
      color: peer.color,
      locusNodeId: peer.editingNodeId ?? peer.selectedNodeId,
      editingNodeId: peer.editingNodeId,
      viewMode: peer.viewMode,
      activeBeacon: peer.activeBeacon,
      sharedSpotlightRootIds: peer.sharedSpotlightRootIds,
    })),
    ...state.activeAgents.map((agent) => ({
      participantId: agent.agentId,
      kind: 'agent' as const,
      name: agent.name,
      color: agent.color,
      archetype: agent.archetype,
      opticId: agent.opticId,
      initiativeMode: agent.initiativeMode,
      locusNodeId: agent.locusNodeId,
      editingNodeId: null,
      pendingObservationCount: agent.pendingProposals.length,
    })),
  ];

  return {
    status: state.status,
    canEditThoughtSpace:
      state.syncedInitialDoc &&
      state.localRole !== 'viewer' &&
      (state.status === 'connected' || state.status === 'waiting-for-peers') &&
      state.peers.length === state.connectedTransportPeers &&
      state.peers.every(peer => peer.thoughtSpaceVersion === 1),
    syncedInitialDoc: state.syncedInitialDoc,
    localParticipant,
    participants,
    proposals: state.proposals,
    fieldState: state.fieldState,
  };
}

class P2PCollabSessionAdapter implements CollabSessionPort {
  private readonly manager: CollabSessionManager;
  private readonly editor: EditorController;
  private snapshot: CollabSessionSnapshot;
  private startingRoom = false;

  constructor(params: { mapId: string; editor: EditorController }) {
    this.editor = params.editor;
    this.manager = new CollabSessionManager(params);
    this.snapshot = buildCollabSnapshot(this.manager.store.state, this.editor);
  }

  subscribe = (listener: () => void): (() => void) => {
    return this.manager.store.subscribe(() => {
      this.snapshot = buildCollabSnapshot(this.manager.store.state, this.editor);
      listener();
    });
  };

  getSnapshot = (): CollabSessionSnapshot => {
    return this.snapshot;
  };

  hasInviteInLocationHash(hash: string): boolean {
    return parseCollabHash(hash) !== null;
  }

  async joinFromLocationHash(params: {
    hash: string;
    hasLocalMap: boolean;
  }): Promise<boolean> {
    const creds = parseCollabHash(params.hash);
    if (!creds) return false;

    const current = this.manager.store.state;
    if (this.startingRoom || (current.status !== 'idle' && current.creds?.roomId === creds.roomId)) {
      return true;
    }

    await this.manager.startSession({
      creds,
      hasLocalMap: params.hasLocalMap,
      role: 'editor',
    });
    return true;
  }

  private async startHosting(net?: CustomNetworkSettings): Promise<void> {
    if (this.startingRoom) return;
    this.startingRoom = true;
    try {
      const creds = net
        ? await this.manager.startSession({ hasLocalMap: true, role: 'owner', networkSettings: net })
        : await this.manager.regenerateRoomCredentials();
      const { creds: active, shareUrl } = this.manager.store.state;
      if (active !== creds) return;
      // The owner keeps the local editor and IndexedDB. Only the copied invite changes origin.
      const hash = shareUrl ? buildCollabHash(creds) : '';
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + hash);
    } finally {
      this.startingRoom = false;
    }
  }

  private stopAndClearUrlHash(): void {
    if (typeof window !== 'undefined' && window.location.hash) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`,
      );
    }
    this.manager.stopSession();
  }

  stopSession(): void {
    this.manager.stopSession();
  }

  isNodeBusyByRemotePeer(nodeId: string): boolean {
    if (this.manager.store.state.status === 'idle') return false;
    return this.manager.store.state.peers.some((p) => p.editingNodeId === nodeId);
  }

  onManualViewportInteraction(): void {
    if (this.manager.store.state.followingUserId) {
      this.manager.setFollowingUser(null);
    }
  }

  publishAwareness(patch: { cursorWorld?: Point | null } = {}): void {
    if (this.manager.store.state.status === 'idle') return;
    this.manager.publishLocalAwareness(patch);
  }

  upsertFieldProposal(proposal: FieldGhostProposal): void {
    this.manager.upsertFieldProposal(proposal);
  }

  dissolveFieldProposal(proposalId: string): void {
    this.manager.dissolveFieldProposal(proposalId);
  }

  graftFieldProposal(
    proposalId: string,
    options?: { mode?: 'default' | 'plant-as-seed' },
  ): GraftedProposalOutcome | null {
    return this.manager.graftFieldProposal(proposalId, options);
  }

  setFieldPhase(phase: CoThinkingFieldPhase, durationSec?: number | null): void {
    this.manager.setFieldPhase(phase, durationSec);
  }

  upsertPersonalGlade(glade: Omit<PersonalGladeState, 'updatedAt'>): void {
    this.manager.upsertPersonalGlade(glade);
  }

  emitAttentionBeacon(target: { nodeId?: string; worldPoint?: Point }): void {
    this.manager.emitAttentionBeacon(target);
  }

  setLocalSharedSpotlight(rootNodeIds: string[] | null): void {
    this.manager.setLocalSharedSpotlight(rootNodeIds);
  }

  setSubscribedSpotlightUser(userId: string | null): void {
    this.manager.setSubscribedSpotlightUser(userId);
  }

  renderToolbarControl(): React.ReactNode {
    return (
      <CollabPopover
        collab={this.manager}
        onStartHosting={(net) => void this.startHosting(net)}
        onRegenerateLink={() => void this.startHosting()}
        onStopSession={() => this.stopAndClearUrlHash()}
      />
    );
  }

  renderCanvasOverlay(doc: MapDocument): React.ReactNode {
    return <PeerCursorsOverlay collab={this.manager} doc={doc} />;
  }

  renderGuestHandshakeScreen(params: {
    onNavigateDashboard: () => void;
    onRetryJoin: () => void;
  }): React.ReactNode {
    const isTimeout = this.snapshot.status === 'timeout';
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 14,
          padding: 24,
          textAlign: 'center',
        }}
      >
        <div className="brand-mark" style={{ width: 52, height: 52 }}>
          <Radio size={26} />
        </div>
        <div style={{ fontSize: 18, fontWeight: 700 }}>
          {isTimeout
            ? 'Пока не удалось получить карту'
            : 'Подключение к зашифрованной P2P-комнате…'}
        </div>
        <div
          style={{
            maxWidth: 440,
            fontSize: 13.5,
            color: 'var(--text-secondary)',
            lineHeight: 1.5,
          }}
        >
          {isTimeout
            ? 'Попросите автора оставить карту открытой в активной сессии. Проверьте сеть и повторите подключение.'
            : 'Устанавливаем прямой зашифрованный канал WebRTC и синхронизируем граф Yjs…'}
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
          {isTimeout && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                // This screen is only shown before the guest has a map. A fresh page also
                // resets Trystero's shared relay sockets while preserving the invitation.
                if (this.manager.store.state.creds?.via === 'nostr' ||
                    this.manager.store.state.transportKind === 'serverless-nostr') {
                  window.location.reload();
                  return;
                }
                this.manager.stopSession();
                params.onRetryJoin();
              }}
            >
              <RefreshCw size={15} />
              <span>Повторить подключение</span>
            </button>
          )}
          <button
            type="button"
            className="btn"
            onClick={params.onNavigateDashboard}
          >
            Мои карты
          </button>
        </div>
      </div>
    );
  }
}

function resolveCoThinkingFieldAttentionMask(
  input: CanvasAttentionMaskInput,
): ResolvedCanvasAttentionMask | null {
  const manager = getCollabSessionForDocId(input.doc.id);
  if (!manager) return null;

  const state = manager.store.state;
  const localUserId = state.localProfile.userId;

  // 1. Собираем узлы чужих закрытых завесой Личных полян (сырой черновик скрыт от чужих глаз до снятия завесы / Схождения)
  const veiledRemoteNodeIds = new Set<string>();
  for (const glade of Object.values(state.fieldState.glades)) {
    if (glade.participantId !== localUserId && glade.veiled) {
      for (const nid of glade.memberNodeIds) {
        if (input.doc.nodes[nid]) {
          veiledRemoteNodeIds.add(nid);
        }
      }
    }
  }

  // 2. Проверяем добровольную подписку на семантический луч докладчика (Shared Spotlight)
  const subscribedPeer = state.subscribedSpotlightUserId
    ? state.peers.find((p) => p.userId === state.subscribedSpotlightUserId)
    : undefined;
  const sharedRootIds = (subscribedPeer?.sharedSpotlightRootIds ?? []).filter((id) =>
    Boolean(input.doc.nodes[id]),
  );

  if (sharedRootIds.length > 0 && subscribedPeer) {
    const focusSet = new Set<string>();
    for (const rid of sharedRootIds) {
      for (const sid of getSubtreeIds(input.doc, rid, true)) {
        focusSet.add(sid);
      }
    }
    const { anchorSet, lineageSet } = computeRootLineageHighlightSet(input.doc, sharedRootIds);
    const peripheral = 0.22;

    return {
      profileId: 'cothinking-shared-spotlight',
      accentColor: subscribedPeer.color,
      peripheralOpacity: peripheral,
      anchorNodeIds: anchorSet,
      focusRootIds: anchorSet,
      getNodeOpacity: (nodeId) => {
        if (veiledRemoteNodeIds.has(nodeId)) return 0.04;
        if (input.editingNodeId === nodeId) return 1;
        if (focusSet.has(nodeId)) return 1;
        if (lineageSet.has(nodeId)) return 0.84;
        return peripheral;
      },
      getBranchOpacity: (nodeId) => {
        if (veiledRemoteNodeIds.has(nodeId)) return 0.04;
        if (focusSet.has(nodeId)) return 1;
        if (lineageSet.has(nodeId)) return 0.8;
        return peripheral;
      },
      getRelationshipOpacity: (rel) => {
        if (
          veiledRemoteNodeIds.has(rel.sourceNodeId) ||
          veiledRemoteNodeIds.has(rel.targetNodeId)
        ) {
          return 0.04;
        }
        if (focusSet.has(rel.sourceNodeId) || focusSet.has(rel.targetNodeId)) {
          return 0.92;
        }
        return peripheral * 0.8;
      },
      getBoundaryOpacity: (nodeId) => {
        if (veiledRemoteNodeIds.has(nodeId)) return 0.04;
        return focusSet.has(nodeId) ? 0.95 : peripheral * 0.8;
      },
    };
  }

  // 3. Если активны только чужие завесы полян — возвращаем мягкую композируемую маску завесы
  if (veiledRemoteNodeIds.size > 0) {
    const emptySet = new Set<string>();
    return {
      profileId: 'cothinking-glade-veil',
      accentColor: '#64748b',
      peripheralOpacity: 1,
      anchorNodeIds: emptySet,
      focusRootIds: emptySet,
      composeWithLowerPriority: true,
      getNodeOpacity: (nodeId) => (veiledRemoteNodeIds.has(nodeId) ? 0.04 : 1),
      getBranchOpacity: (nodeId) => (veiledRemoteNodeIds.has(nodeId) ? 0.04 : 1),
      getRelationshipOpacity: (rel) =>
        veiledRemoteNodeIds.has(rel.sourceNodeId) || veiledRemoteNodeIds.has(rel.targetNodeId)
          ? 0.04
          : 1,
      getBoundaryOpacity: (nodeId) => (veiledRemoteNodeIds.has(nodeId) ? 0.04 : 1),
    };
  }

  return null;
}

const CoThinkingNodePopupStrip: React.FC<{
  editor: EditorController;
  node: MindNode;
  onClosePopup: () => void;
}> = ({ editor, node, onClosePopup }) => {
  const manager = getCollabSessionForEditor(editor);
  const [proposingOpen, setProposingOpen] = useState(false);
  const [proposalDraft, setProposalDraft] = useState('');

  if (!manager) return null;

  return <CoThinkingNodePopupStripInner
    manager={manager}
    node={node}
    proposingOpen={proposingOpen}
    setProposingOpen={setProposingOpen}
    proposalDraft={proposalDraft}
    setProposalDraft={setProposalDraft}
    onClosePopup={onClosePopup}
  />;
};

const CoThinkingNodePopupStripInner: React.FC<{
  manager: CollabSessionManager;
  node: MindNode;
  proposingOpen: boolean;
  setProposingOpen: React.Dispatch<React.SetStateAction<boolean>>;
  proposalDraft: string;
  setProposalDraft: React.Dispatch<React.SetStateAction<string>>;
  onClosePopup: () => void;
}> = ({
  manager,
  node,
  proposingOpen,
  setProposingOpen,
  proposalDraft,
  setProposalDraft,
  onClosePopup,
}) => {
  const status = useStore(manager.store, (s) => s.status);
  const activeAgents = useStore(manager.store, (s) => s.activeAgents);
  const isNetworkActive = status !== 'idle';

  const submitHumanProposal = () => {
    const clean = proposalDraft.trim();
    if (!clean) return;
    manager.proposeHumanGhostSprout({
      anchorNodeId: node.id,
      title: clean,
      morphology: 'branch-sprout',
    });
    setProposalDraft('');
    setProposingOpen(false);
    onClosePopup();
  };

  return (
    <div
      className="popup-plugin-strip"
      data-testid="cothinking-node-popup-strip"
      style={{ display: 'flex', flexDirection: 'column', gap: 5 }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
        <button
          type="button"
          data-testid="propose-ghost-sprout-chip"
          className={`popup-chip ${proposingOpen ? 'active' : ''}`}
          style={{ fontSize: 11 }}
          onClick={() => setProposingOpen((v) => !v)}
          title="Предложить бережный Эфирный побег в эту ветвь без прямой ломки чужой структуры"
        >
          <Sprout size={11} /> Предложить побег
        </button>

        {isNetworkActive && (
          <button
            type="button"
            data-testid="emit-node-beacon-chip"
            className="popup-chip"
            style={{ fontSize: 11 }}
            onClick={() => {
              manager.emitAttentionBeacon({ nodeId: node.id });
              onClosePopup();
            }}
            title="Послать мягкую волну Маяка внимания участникам круга на эту ветвь"
          >
            ◎ Маяк сюда
          </button>
        )}

        {activeAgents.length > 0 && (
          <button
            type="button"
            data-testid="invoke-agent-on-node-chip"
            className="popup-chip active"
            style={{ fontSize: 11 }}
            onClick={() => {
              void manager.invokeAgentBeacon({ focusNodeIds: [node.id] });
              onClosePopup();
            }}
            title={`Позвать сомыслителя (${activeAgents[0]!.name}) на эту ветвь`}
          >
            <Sparkles size={11} /> Сомыслитель
          </button>
        )}
      </div>

      {proposingOpen && (
        <div style={{ display: 'flex', gap: 4 }}>
          <input
            type="text"
            aria-label="Текст эфирного побега"
            className="input-control"
            style={{ height: 27, fontSize: 11.5 }}
            placeholder="Идея эфирного побега…"
            value={proposalDraft}
            onChange={(e) => setProposalDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submitHumanProposal();
              }
            }}
          />
          <button
            type="button"
            data-testid="submit-ghost-sprout-btn"
            className="btn btn-primary"
            style={{ height: 27, padding: '0 9px', fontSize: 11 }}
            disabled={!proposalDraft.trim()}
            onClick={submitHumanProposal}
          >
            Посеять
          </button>
        </div>
      )}

      <SingleNodeSpatialIntentFan
        doc={manager.editor.store.state.doc}
        node={node}
        manager={manager}
        onClosePopup={onClosePopup}
      />
    </div>
  );
};

const CoThinkingFastCaptureChip: React.FC<{
  editor: EditorController;
  focusInput: () => void;
}> = ({ editor, focusInput }) => {
  const manager = getCollabSessionForEditor(editor);
  if (!manager) return null;
  return <CoThinkingFastCaptureChipInner manager={manager} focusInput={focusInput} />;
};

const CoThinkingFastCaptureChipInner: React.FC<{
  manager: CollabSessionManager;
  focusInput: () => void;
}> = ({ manager, focusInput }) => {
  const status = useStore(manager.store, (s) => s.status);
  const localUserId = useStore(manager.store, (s) => s.localProfile.userId);
  const phase = useStore(manager.store, (s) => s.fieldState.phase);
  const localGlade = useStore(manager.store, (s) => s.fieldState.glades[localUserId]);

  if (status === 'idle' && !localGlade && phase !== 'divergence') return null;

  const isActive = phase === 'divergence' || Boolean(localGlade);

  return (
    <button
      type="button"
      data-testid="fast-capture-glade-chip"
      className={`popup-chip ${isActive ? 'active' : ''}`}
      onClick={() => {
        if (!localGlade) {
          manager.ensurePersonalGlade({ veiled: true });
        } else {
          manager.setPersonalGladeVeiled(!localGlade.veiled);
        }
        focusInput();
      }}
      title="Орбитальная Личная поляна: ваши пузыри высаживаются в персональный сектор без наложения с коллегами"
    >
      <Sprout size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
      {localGlade
        ? localGlade.veiled
          ? 'Моя поляна · Завеса'
          : 'Моя поляна · Открыта'
        : 'В свою поляну'}
    </button>
  );
};

export const p2pCollabPlugin: MindMapixPlugin = {
  id: 'p2p-collab',
  name: 'Live P2P Collaboration (WebRTC + Yjs E2EE)',
  version: '1.1.0',
  license: 'Apache-2.0',
  description:
    'Бессерверное Круг-поле со-мышления со сквозным шифрованием AES-256-GCM, спокойным биоморфным локусом присутствия, Эфирными побегами, Личными полянами и персональным Undo.',
  enabledByDefault: true,
  collabProvider: {
    id: 'webrtc-yjs-e2ee',
    hasInviteInLocationHash: (hash: string) => parseCollabHash(hash) !== null,
    createSession: ({ mapId, editor }) => new P2PCollabSessionAdapter({ mapId, editor }),
  },
  attentionLenses: [
    {
      id: 'cothinking-field-attention-lens',
      priority: 150,
      subscribe: (listener) => subscribeCollabFieldLens(listener),
      getRevision: () => getCollabFieldLensRevision(),
      resolveAttentionMask: (ctx) => resolveCoThinkingFieldAttentionMask(ctx),
    },
  ],
  canvasOverlays: [
    {
      id: 'cothinking-spatial-ai-hud',
      renderHudOverlay: ({ doc, editor, isDark, onOpenAttachedFiles }) => (
        <CanvasSpatialAiHud
          doc={doc}
          editor={editor}
          isDark={isDark}
          onOpenAttachedFiles={onOpenAttachedFiles}
        />
      ),
    },
  ],
  filePreviewAssistants: [
    {
      id: 'cothinking-split-doc-assistant',
      order: 10,
      renderSplitPaneBar: (ctx) => <SplitDocumentAiBar {...ctx} />,
    },
  ],
  inspectorSections: [
    {
      id: 'cothinking-node-popup-actions',
      renderNodePopupStrip: ({ editor, node, onClosePopup }) => (
        <CoThinkingNodePopupStrip editor={editor} node={node} onClosePopup={onClosePopup} />
      ),
    },
  ],
  fastCaptureAddons: [
    {
      id: 'cothinking-fast-capture-glade',
      renderDockControl: ({ editor, focusInput }) => (
        <CoThinkingFastCaptureChip editor={editor} focusInput={focusInput} />
      ),
    },
    {
      id: 'cothinking-fast-capture-wave3',
      renderDockControl: (ctx) => <FastCaptureWave3DockControls {...ctx} />,
      renderInputControl: (ctx) => <FastCaptureVoiceButton {...ctx} />,
      renderStageSvgOverlay: (ctx) => <FastCaptureConstellationsSvgOverlay {...ctx} />,
      renderDockPanel: (ctx) => <FastCaptureWave3DockPanel {...ctx} />,
    },
  ],
  settingsSections: [
    {
      id: 'cothinking-lens-archetype-studio',
      title: 'Студия оптик и архетипов (Lens & Archetype Studio)',
      placement: 'intelligence',
      order: 40,
      render: ({ editor, isDark }) => (
        <LensArchetypeStudioSettingsSection editor={editor} isDark={isDark} />
      ),
    },
  ],
  onboardingTracks: COTHINKING_ONBOARDING_TRACKS,
};
