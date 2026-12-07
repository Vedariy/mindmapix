// SPDX-License-Identifier: Apache-2.0

import { Radio, RefreshCw } from 'lucide-react';
import React from 'react';
import type { MapDocument, Point } from '../../core/model/types';
import type {
  CollabSessionPort,
  CollabSessionSnapshot,
  MindMapixPlugin,
} from '../../core/plugins/types';
import type { EditorController } from '../../core/store/editorStore';
import { CollabSessionManager } from './collabSession';
import { buildCollabHash, parseCollabHash } from './crypto';
import type { CustomNetworkSettings } from './iceConfig';
import { CollabPopover } from './ui/CollabPopover';
import { PeerCursorsOverlay } from './ui/PeerCursorsOverlay';

export { CollabSessionManager } from './collabSession';
export * from './crypto';
export * from './iceConfig';
export * from './p2pTransport';
export * from './yjsBridge';

class P2PCollabSessionAdapter implements CollabSessionPort {
  private readonly manager: CollabSessionManager;
  private snapshot: CollabSessionSnapshot;

  constructor(params: { mapId: string; editor: EditorController }) {
    this.manager = new CollabSessionManager(params);
    this.snapshot = {
      status: this.manager.store.state.status,
      syncedInitialDoc: this.manager.store.state.syncedInitialDoc,
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    return this.manager.store.subscribe(() => {
      const nextStatus = this.manager.store.state.status;
      const nextSynced = this.manager.store.state.syncedInitialDoc;
      if (
        this.snapshot.status !== nextStatus ||
        this.snapshot.syncedInitialDoc !== nextSynced
      ) {
        this.snapshot = {
          status: nextStatus,
          syncedInitialDoc: nextSynced,
        };
        listener();
      }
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
    if (current.status !== 'idle' && current.creds?.roomId === creds.roomId) {
      return true;
    }

    await this.manager.startSession({
      creds,
      hasLocalMap: params.hasLocalMap,
      role: 'editor',
    });
    return true;
  }

  private async startHosting(net: CustomNetworkSettings): Promise<void> {
    const creds = await this.manager.startSession({
      hasLocalMap: true,
      role: 'owner',
      networkSettings: net,
    });
    if (typeof window !== 'undefined') {
      const nextUrl = `${window.location.pathname}${window.location.search}${buildCollabHash(creds)}`;
      window.history.replaceState(null, '', nextUrl);
    }
  }

  private async regenerateLink(): Promise<void> {
    const creds = await this.manager.regenerateRoomCredentials();
    if (typeof window !== 'undefined') {
      const nextUrl = `${window.location.pathname}${window.location.search}${buildCollabHash(creds)}`;
      window.history.replaceState(null, '', nextUrl);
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

  renderToolbarControl(): React.ReactNode {
    return (
      <CollabPopover
        collab={this.manager}
        onStartHosting={(net) => void this.startHosting(net)}
        onRegenerateLink={() => void this.regenerateLink()}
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
            ? 'Сейчас в P2P-комнате никого нет онлайн'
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
            ? 'В Local-First режиме без облака хотя бы у одного участника карта должна быть открыта в браузере для первичной передачи. Попросите автора открыть ссылку и нажмите «Повторить».'
            : 'Устанавливаем прямой зашифрованный канал WebRTC и синхронизируем граф Yjs…'}
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
          {isTimeout && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={params.onRetryJoin}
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

export const p2pCollabPlugin: MindMapixPlugin = {
  id: 'p2p-collab',
  name: 'Live P2P Collaboration (WebRTC + Yjs E2EE)',
  version: '1.0.0',
  license: 'Apache-2.0',
  description:
    'Бессерверная совместная работа в реальном времени со сквозным шифрованием AES-256-GCM, живыми курсорами, персональным Undo и передачей бинарных вложений.',
  enabledByDefault: true,
  collabProvider: {
    id: 'webrtc-yjs-e2ee',
    hasInviteInLocationHash: (hash: string) => parseCollabHash(hash) !== null,
    createSession: ({ mapId, editor }) => new P2PCollabSessionAdapter({ mapId, editor }),
  },
};
