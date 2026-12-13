// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  KeyRound,
  Lock,
  Power,
  Radio,
  ShieldCheck,
  Users,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { PresenceOrbitGlyph } from '../../../components/common/IntentionGlyphs';
import { useAppSettings } from '../../../core/store/appSettingsStore';
import type { CollabSessionManager } from '../collabSession';
import {
  COLLAB_USER_COLORS,
  type CustomNetworkSettings,
  loadCustomNetworkSettings,
  saveCustomNetworkSettings,
} from '../iceConfig';

interface CollabPopoverProps {
  collab: CollabSessionManager;
  onStartHosting: (net: CustomNetworkSettings) => void;
  onRegenerateLink: () => void;
  onStopSession: () => void;
}

const VIEW_LABELS: Record<string, string> = {
  organic: 'Органика',
  speed: 'Speed',
  radial: 'Радиус',
  capture: 'Пузыри',
};

export const CollabPopover: React.FC<CollabPopoverProps> = ({
  collab,
  onStartHosting,
  onRegenerateLink,
  onStopSession,
}) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [turnOpen, setTurnOpen] = useState(false);
  const [netSettings, setNetSettings] = useState<CustomNetworkSettings>(() =>
    loadCustomNetworkSettings(),
  );
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const state = useStore(collab.store, (s) => s);
  const { headerUxParadigm } = useAppSettings();
  const isInStream = headerUxParadigm === 'instream';
  const isActive = state.status !== 'idle';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const handleCopyLink = async () => {
    if (!state.shareUrl) return;
    try {
      await navigator.clipboard.writeText(state.shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors in headless environments
    }
  };

  const updateNet = (patch: Partial<CustomNetworkSettings>) => {
    const next = { ...netSettings, ...patch };
    setNetSettings(next);
    saveCustomNetworkSettings(next);
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      {/* Стек аватарок подключённых участников в тулбаре */}
      {isActive && state.peers.length > 0 && (
        <div className="collab-avatars-bar">
          {state.peers.slice(0, 4).map((peer) => {
            const isFollowing = state.followingUserId === peer.userId;
            return (
              <button
                key={peer.clientId}
                type="button"
                className={`collab-avatar-pill ${isFollowing ? 'following' : ''}`}
                style={{ backgroundColor: peer.color }}
                title={`${peer.name} (${VIEW_LABELS[peer.viewMode] ?? peer.viewMode}) — кликните, чтобы ${
                  isFollowing ? 'перестать следовать' : 'следовать за камерой'
                }`}
                onClick={() =>
                  collab.setFollowingUser(isFollowing ? null : peer.userId)
                }
              >
                {peer.name.trim().slice(0, 1).toUpperCase()}
              </button>
            );
          })}
        </div>
      )}

      <button
        type="button"
        className={`icon-btn collab-trigger-btn ${isActive ? 'live-active' : ''} ${
          isInStream ? 'is-instream-orbit' : ''
        }`}
        onClick={() => setOpen((v) => !v)}
        aria-label={
          isInStream
            ? 'Круг со-мышления (Live P2P)'
            : 'Совместная работа в реальном времени (Live P2P)'
        }
        title={
          isInStream
            ? isActive
              ? `Круг со-мышления активен (${state.peers.length + 1} участн.)`
              : 'Круг со-мышления (Live P2P): пригласить участников в живое поле'
            : 'Совместная работа в реальном времени (P2P WebRTC + E2EE)'
        }
      >
        {isInStream ? (
          <>
            <PresenceOrbitGlyph size={17} active={isActive} />
            {isActive && (
              <span className="collab-peer-count">{state.peers.length + 1}</span>
            )}
          </>
        ) : (
          <>
            <span className={`collab-dot ${isActive ? 'online' : ''}`} />
            <Radio size={15} />
            <span className="toolbar-plugin-label">Live P2P</span>
            {isActive && (
              <span className="collab-peer-count">{state.peers.length + 1}</span>
            )}
          </>
        )}
      </button>

      {open && (
        <div className="floating-panel collab-popover-card">
          <div className="collab-popover-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 700, fontSize: 13.5 }}>
              <ShieldCheck size={17} color="var(--accent)" />
              <span>Совместная P2P-сессия</span>
            </div>
            <span className="badge" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Lock size={11} /> E2EE
            </span>
          </div>

          {/* Профиль текущего участника */}
          <div className="field-group">
            <span className="field-label">Ваше имя и цвет курсора</span>
            <input
              type="text"
              className="input-control"
              value={state.localProfile.name}
              placeholder="Ваше имя…"
              onChange={(e) => collab.updateLocalProfile({ name: e.target.value })}
            />
            <div style={{ display: 'flex', gap: 6, marginTop: 3 }}>
              {COLLAB_USER_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={`color-swatch ${
                    state.localProfile.color.toLowerCase() === hex.toLowerCase() ? 'selected' : ''
                  }`}
                  style={{ width: 20, height: 20, backgroundColor: hex }}
                  onClick={() => collab.updateLocalProfile({ color: hex })}
                />
              ))}
            </div>
          </div>

          {!isActive ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                Карта синхронизируется напрямую между браузерами через <b>Yjs CRDT + WebRTC</b>.
                Ключ шифрования передаётся в <code>#hash</code> и не покидает браузер.
              </div>

              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                onClick={() => onStartHosting(netSettings)}
              >
                <Users size={16} />
                <span>Начать совместную сессию</span>
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              {/* Статус транспорта */}
              <div className="collab-status-box">
                <div style={{ fontSize: 12, fontWeight: 650 }}>
                  {state.status === 'connecting' && 'Установка канала сигналинга…'}
                  {state.status === 'waiting-for-peers' && 'Комната открыта · ожидание участников'}
                  {state.status === 'connected' &&
                    `Прямой P2P-канал активен (${state.peers.length + 1} уч.)`}
                  {state.status === 'timeout' && 'В комнате пока нет других пиров онлайн'}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                  Транспорт:{' '}
                  <b>
                    {state.transportKind === 'ws-webrtc'
                      ? '⚡ Локальный / WS WebRTC'
                      : state.transportKind === 'serverless-nostr'
                        ? '🌐 Serverless Relay (Nostr P2P)'
                        : state.transportKind === 'loopback'
                          ? '🧪 In-Memory Loopback'
                          : 'подключение…'}
                  </b>
                  {state.assetDownloadsInFlight > 0 &&
                    ` · 📥 Загрузка вложений (${state.assetDownloadsInFlight})`}
                </div>
              </div>

              {/* Ссылка приглашения */}
              <div className="field-group">
                <span className="field-label">Секретная ссылка для приглашения</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type="text"
                    className="input-control"
                    readOnly
                    value={state.shareUrl}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flexShrink: 0, padding: '0 12px' }}
                    onClick={() => void handleCopyLink()}
                    title="Скопировать ссылку"
                  >
                    {copied ? <Check size={15} /> : <Copy size={15} />}
                  </button>
                </div>
              </div>

              {/* Список подключённых участников */}
              <div className="field-group">
                <span className="field-label">
                  Участники онлайн ({state.peers.length + 1})
                </span>
                <div className="collab-peers-list">
                  <div className="collab-peer-row">
                    <span
                      className="outline-dot"
                      style={{ width: 10, height: 10, backgroundColor: state.localProfile.color }}
                    />
                    <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600 }}>
                      {state.localProfile.name} (Вы)
                    </span>
                    <span className="badge">{state.localRole}</span>
                  </div>

                  {state.peers.map((peer) => {
                    const following = state.followingUserId === peer.userId;
                    return (
                      <div key={peer.clientId} className="collab-peer-row">
                        <span
                          className="outline-dot"
                          style={{ width: 10, height: 10, backgroundColor: peer.color }}
                        />
                        <span
                          style={{
                            flex: 1,
                            fontSize: 12.5,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {peer.name}
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {VIEW_LABELS[peer.viewMode] ?? peer.viewMode}
                        </span>
                        <button
                          type="button"
                          className={`popup-chip ${following ? 'active' : ''}`}
                          onClick={() =>
                            collab.setFollowingUser(following ? null : peer.userId)
                          }
                          title="Синхронизировать камеру с участником"
                        >
                          <Eye size={12} style={{ verticalAlign: 'middle' }} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Управление ключом и завершение */}
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn"
                  style={{ flex: 1, height: 34, fontSize: 12 }}
                  onClick={onRegenerateLink}
                  title="Сгенерировать новую комнату и ключ, отозвав старую ссылку"
                >
                  <KeyRound size={14} />
                  <span>Новый ключ</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{
                    flex: 1,
                    height: 34,
                    fontSize: 12,
                    color: 'var(--danger)',
                    borderColor: '#fecaca',
                    background: 'var(--danger-soft)',
                  }}
                  onClick={() => {
                    onStopSession();
                    setOpen(false);
                  }}
                >
                  <Power size={14} />
                  <span>Завершить</span>
                </button>
              </div>
            </div>
          )}

          {/* Сворачиваемый блок настроек NAT / TURN для корпоративных VPN */}
          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 9 }}>
            <button
              type="button"
              className="btn-ghost"
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '4px 2px',
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                border: 'none',
              }}
              onClick={() => setTurnOpen((v) => !v)}
            >
              <span>Настройки NAT / TURN и сигналинга (VPN)</span>
              {turnOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>

            {turnOpen && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={netSettings.turnEnabled}
                    onChange={(e) => updateNet({ turnEnabled: e.target.checked })}
                  />
                  <span>Использовать свой TURN-сервер</span>
                </label>

                {netSettings.turnEnabled && (
                  <>
                    <input
                      type="text"
                      className="input-control"
                      placeholder="turn:turn.example.com:3478"
                      value={netSettings.turnUrl}
                      onChange={(e) => updateNet({ turnUrl: e.target.value })}
                    />
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <input
                        type="text"
                        className="input-control"
                        placeholder="Логин TURN"
                        value={netSettings.turnUsername}
                        onChange={(e) => updateNet({ turnUsername: e.target.value })}
                      />
                      <input
                        type="password"
                        className="input-control"
                        placeholder="Пароль TURN"
                        value={netSettings.turnCredential}
                        onChange={(e) => updateNet({ turnCredential: e.target.value })}
                      />
                    </div>
                  </>
                )}

                <input
                  type="text"
                  className="input-control"
                  placeholder="Кастомный WS сигналинг (по умолч. /ws-signaling)"
                  value={netSettings.customSignalingUrl}
                  onChange={(e) => updateNet({ customSignalingUrl: e.target.value })}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
