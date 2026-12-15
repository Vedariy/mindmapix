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
  MessageSquare,
  Power,
  Radio,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sprout,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { PresenceOrbitGlyph } from '../../../components/common/IntentionGlyphs';
import type { AgentInitiativeMode, CoThinkingAgentArchetype } from '../../../core/model/types';
import { useAllowedCoThinkingProviders } from '../../../core/plugins/registry';
import { useAppSettings } from '../../../core/store/appSettingsStore';
import {
  openCoThinkingStudioModal,
  useCoThinkingStudioState,
} from '../../../core/store/coThinkingStudioStore';
import type { CollabSessionManager } from '../collabSession';
import { openContextualDialogue } from '../contextualDialogueStore';
import {
  COLLAB_USER_COLORS,
  type CustomNetworkSettings,
  loadCustomNetworkSettings,
  resolveInviteMode,
  saveCustomNetworkSettings,
} from '../iceConfig';
import { publicEditor } from '../crypto';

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

const ARCHETYPE_SHORT_LABELS: Record<CoThinkingAgentArchetype, string> = {
  synthesizer: 'Синтезатор',
  'optic-holder': 'Оптика 🧭',
  'source-scout': 'Скаут источников',
  'horizon-projector': 'Проектор Горизонта',
};

const INITIATIVE_LABELS: Record<AgentInitiativeMode, string> = {
  reflective: 'На паузах',
  'on-beacon': 'По маяку',
  sparring: 'Спарринг',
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
  const [, setClockTick] = useState(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const state = useStore(collab.store, (s) => s);
  const doc = useStore(collab.editor.store, (s) => s.doc);
  const selectedNodeIds = useStore(collab.editor.store, (s) => s.selectedNodeIds);
  const selectedNodeId = useStore(collab.editor.store, (s) => s.selectedNodeId);
  const { headerUxParadigm, preferredAiProviderId, aiContextualChatEnabled } = useAppSettings();
  const studio = useCoThinkingStudioState();
  const allowedAgentProviders = useAllowedCoThinkingProviders(doc, preferredAiProviderId);
  const primaryAgentProvider = allowedAgentProviders[0];
  const isInStream = headerUxParadigm === 'instream';

  const isNetworkActive = state.status !== 'idle';
  const inviteMode = resolveInviteMode(netSettings);
  const isCircleEngaged = isNetworkActive || state.activeAgents.length > 0;
  const totalCircleCount = 1 + state.peers.length + state.activeAgents.length;
  const localGlade = state.fieldState.glades[state.localProfile.userId];
  const isSharingMySpotlight = Boolean(
    state.localSharedSpotlightRootIds && state.localSharedSpotlightRootIds.length > 0,
  );

  const [agentError, setAgentError] = useState<string | null>(null);
  const isSecureCryptoAvailable =
    typeof window !== 'undefined' && Boolean(window.crypto?.subtle);

  useEffect(() => {
    if (!open || !state.fieldState.phaseEndsAtMs) return;
    const id = window.setInterval(() => setClockTick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [open, state.fieldState.phaseEndsAtMs]);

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

  const remainingPhaseSec = state.fieldState.phaseEndsAtMs
    ? Math.max(0, Math.ceil((state.fieldState.phaseEndsAtMs - Date.now()) / 1000))
    : null;

  const formatCountdown = (sec: number): string => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleToggleShareMySpotlight = () => {
    if (isSharingMySpotlight) {
      collab.setLocalSharedSpotlight(null);
      return;
    }
    const roots =
      selectedNodeIds.length > 0
        ? selectedNodeIds
        : selectedNodeId
          ? [selectedNodeId]
          : collab.editor.store.state.doc.rootIds.slice(0, 1);
    collab.setLocalSharedSpotlight(roots);
  };

  return (
    <div
      ref={wrapRef}
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6 }}
    >
      {/* Стек орбит участников круга (люди онлайн + приглашённые агенты-сомыслители) */}
      {(isNetworkActive || state.activeAgents.length > 0) &&
        (state.peers.length > 0 || state.activeAgents.length > 0) && (
          <div className="collab-avatars-bar">
            {state.peers.slice(0, 4).map((peer) => {
              const isInSpotlight = state.subscribedSpotlightUserId === peer.userId;
              const isFollowing = state.followingUserId === peer.userId;
              return (
                <button
                  key={peer.clientId}
                  type="button"
                  className={`collab-avatar-pill ${isFollowing || isInSpotlight ? 'following' : ''}`}
                  style={{ backgroundColor: peer.color }}
                  title={`${peer.name} (${VIEW_LABELS[peer.viewMode] ?? peer.viewMode}) — кликните, чтобы ${
                    peer.sharedSpotlightRootIds?.length
                      ? isInSpotlight
                        ? 'выйти из луча'
                        : 'войти в луч фокуса'
                      : isFollowing
                        ? 'перестать следовать за камерой'
                        : 'следовать за камерой'
                  }`}
                  onClick={() => {
                    if (peer.sharedSpotlightRootIds?.length) {
                      collab.setSubscribedSpotlightUser(isInSpotlight ? null : peer.userId);
                    } else {
                      collab.setFollowingUser(isFollowing ? null : peer.userId);
                    }
                  }}
                >
                  {peer.name.trim().slice(0, 1).toUpperCase()}
                </button>
              );
            })}

            {state.activeAgents.slice(0, 3).map((agent) => {
              const obsCount = agent.pendingProposals.length;
              return (
                <button
                  key={agent.agentId}
                  type="button"
                  data-circle-agent-pill={agent.agentId}
                  className={`collab-avatar-pill ${obsCount > 0 ? 'following' : ''}`}
                  style={{ backgroundColor: agent.color, position: 'relative' }}
                  title={
                    obsCount > 0
                      ? `${agent.name}: ${obsCount} наблюд. — кликните, чтобы проявить на холсте`
                      : `${agent.name} — кликните, чтобы позвать на выбранную ветвь`
                  }
                  onClick={() => {
                    if (obsCount > 0) {
                      collab.revealAgentObservations(agent.agentId);
                    } else {
                      setAgentError(null);
                      void collab
                        .invokeAgentBeacon({ agentId: agent.agentId })
                        .catch((err: unknown) => {
                          setAgentError(
                            err instanceof Error
                              ? err.message
                              : 'Не удалось вызвать сомыслителя на ветвь',
                          );
                          setOpen(true);
                        });
                    }
                  }}
                >
                  ✦
                  {obsCount > 0 && (
                    <span
                      data-agent-pending-badge={agent.agentId}
                      style={{
                        position: 'absolute',
                        top: -4,
                        right: -4,
                        minWidth: 13,
                        height: 13,
                        borderRadius: 999,
                        background: '#10b981',
                        color: '#fff',
                        fontSize: 9,
                        fontWeight: 700,
                        lineHeight: '13px',
                        padding: '0 3px',
                      }}
                    >
                      {obsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

      <button
        type="button"
        className={`icon-btn collab-trigger-btn ${isCircleEngaged ? 'live-active' : ''} ${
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
            ? isCircleEngaged
              ? `Круг со-мышления активен (${totalCircleCount} участн.)`
              : 'Круг со-мышления (Live P2P): пригласить участников в живое поле'
            : 'Совместная работа в реальном времени (P2P WebRTC + E2EE)'
        }
      >
        {isInStream ? (
          <>
            <PresenceOrbitGlyph size={17} active={isCircleEngaged} />
            {isCircleEngaged && (
              <span className="collab-peer-count">{totalCircleCount}</span>
            )}
          </>
        ) : (
          <>
            <span className={`collab-dot ${isCircleEngaged ? 'online' : ''}`} />
            <Radio size={15} />
            <span className="toolbar-plugin-label">Live P2P</span>
            {isCircleEngaged && (
              <span className="collab-peer-count">{totalCircleCount}</span>
            )}
          </>
        )}
      </button>

      {open && (
        <div className="floating-panel collab-popover-card"
          style={{ maxHeight: 'calc(100dvh - 100px)', overflowY: 'auto', overscrollBehavior: 'contain' }}>
          <div className="collab-popover-header">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                fontWeight: 700,
                fontSize: 13.5,
              }}
            >
              <ShieldCheck size={17} color="var(--accent)" />
              <span>Круг со-мышления</span>
            </div>
            <span
              className="badge"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              <Lock size={11} /> E2EE
            </span>
          </div>

          {/* Профиль текущего участника */}
          <div className="field-group">
            <span className="field-label">Ваше имя и цвет орбиты</span>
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

          {/* Кентавр-круг: подключённые провайдеры агентов-сомыслителей (работает и без открытия сети) */}
          {primaryAgentProvider && (
            <div
              className="field-group"
              data-testid="cothinking-agents-section"
              style={{
                padding: '8px 9px',
                borderRadius: 10,
                background: 'rgba(139, 92, 246, 0.06)',
                border: '1px solid rgba(139, 92, 246, 0.2)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 5, margin: 0 }}>
                  <Sparkles size={12} color="#8b5cf6" />
                  <span>Сомыслители в круге ({state.activeAgents.length})</span>
                </span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    data-testid="collab-open-studio-btn"
                    className="popup-chip"
                    style={{ fontSize: 10.5, padding: '2px 7px' }}
                    onClick={() => {
                      openCoThinkingStudioModal();
                      setOpen(false);
                    }}
                    title="Открыть Lens & Archetype Studio (кастомные оптики, архетипы и плейбуки)"
                  >
                    <Sliders size={10} /> Студия
                  </button>
                  {aiContextualChatEnabled && (
                    <button
                      type="button"
                      data-testid="collab-open-dialogue-btn"
                      className="popup-chip"
                      style={{ fontSize: 10.5, padding: '2px 7px' }}
                      onClick={() => {
                        openContextualDialogue({ mapId: doc.id });
                        setOpen(false);
                      }}
                      title="Открыть личный контекстный чат «✦ Диалог у ветви» (⌥⇧Space)"
                    >
                      <MessageSquare size={10} /> Диалог
                    </button>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                {primaryAgentProvider.supportedArchetypes.map((arch) => {
                  const agentId = `agent-${primaryAgentProvider.id}-${arch}`;
                  const active = state.activeAgents.some((a) => a.agentId === agentId);
                  return (
                    <button
                      key={agentId}
                      type="button"
                      data-invite-archetype={arch}
                      className={`popup-chip ${active ? 'active' : ''}`}
                      style={{ fontSize: 11 }}
                      onClick={() => {
                        if (active) {
                          collab.removeAgentFromCircle(agentId);
                        } else {
                          collab.inviteAgentToCircle({
                            provider: primaryAgentProvider,
                            archetype: arch,
                          });
                        }
                      }}
                    >
                      ✦ {ARCHETYPE_SHORT_LABELS[arch]}
                    </button>
                  );
                })}

                {studio.archetypes.map((preset) => {
                  const agentId = `agent-${primaryAgentProvider.id}-custom-${preset.id}`;
                  const active = state.activeAgents.some((a) => a.agentId === agentId);
                  return (
                    <button
                      key={agentId}
                      type="button"
                      data-invite-custom-archetype={preset.id}
                      className={`popup-chip ${active ? 'active' : ''}`}
                      style={{ fontSize: 11 }}
                      title={preset.personaPrompt}
                      onClick={() => {
                        if (active) {
                          collab.removeAgentFromCircle(agentId);
                        } else {
                          collab.inviteAgentToCircle({
                            provider: primaryAgentProvider,
                            customArchetypeId: preset.id,
                          });
                        }
                      }}
                    >
                      {preset.badgeEmoji ? `${preset.badgeEmoji} ` : '✦ '}
                      {preset.shortLabel}
                    </button>
                  );
                })}
              </div>

              {studio.lenses.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 5 }}>
                  {studio.lenses.map((lens) => {
                    const isActive = doc.settings.activeCustomOpticId === lens.id;
                    return (
                      <button
                        key={lens.id}
                        type="button"
                        data-collab-custom-lens={lens.id}
                        className={`popup-chip ${isActive ? 'active' : ''}`}
                        style={{ fontSize: 10.5, padding: '2px 7px' }}
                        title={`Методологическая оптика: ${lens.name}`}
                        onClick={() =>
                          collab.editor.updateSettings({
                            activeCustomOpticId: isActive ? null : lens.id,
                          })
                        }
                      >
                        {lens.badgeEmoji ?? '🧭'} {lens.shortLabel}
                      </button>
                    );
                  })}
                </div>
              )}

              {state.activeAgents.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 7 }}>
                  {state.activeAgents.map((agent) => (
                    <div
                      key={agent.agentId}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        padding: '5px 7px',
                        borderRadius: 8,
                        background: 'var(--surface-elevated, rgba(255,255,255,0.65))',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span
                          className="outline-dot"
                          style={{ width: 9, height: 9, backgroundColor: agent.color }}
                        />
                        <span style={{ flex: 1, fontSize: 12, fontWeight: 650 }}>
                          {agent.name}
                        </span>
                        <select
                          aria-label={`Темперамент ${agent.name}`}
                          className="input-control"
                          style={{ width: 'auto', height: 24, fontSize: 11, padding: '0 6px' }}
                          value={agent.initiativeMode}
                          onChange={(e) =>
                            collab.setAgentInitiativeMode(
                              agent.agentId,
                              e.target.value as AgentInitiativeMode,
                            )
                          }
                        >
                          {(Object.keys(INITIATIVE_LABELS) as AgentInitiativeMode[]).map((m) => (
                            <option key={m} value={m}>
                              {INITIATIVE_LABELS[m]}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ height: 22, minWidth: 22, padding: 0 }}
                          title="Вывести из круга"
                          onClick={() => collab.removeAgentFromCircle(agent.agentId)}
                        >
                          <X size={12} />
                        </button>
                      </div>

                      <div style={{ display: 'flex', gap: 5 }}>
                        <button
                          type="button"
                          data-invoke-agent-beacon={agent.agentId}
                          className="popup-chip active"
                          style={{ fontSize: 11 }}
                          disabled={agent.busy}
                          onClick={() => {
                            setAgentError(null);
                            void collab
                              .invokeAgentBeacon({ agentId: agent.agentId })
                              .catch((err: unknown) => {
                                setAgentError(
                                  err instanceof Error
                                    ? err.message
                                    : 'Не удалось вызвать сомыслителя на ветвь',
                                );
                              });
                          }}
                        >
                          ✦ {agent.busy ? 'Синтез…' : 'Позвать на ветвь'}
                        </button>
                        {agent.pendingProposals.length > 0 && (
                          <button
                            type="button"
                            data-reveal-agent-observations={agent.agentId}
                            className="popup-chip active"
                            style={{
                              fontSize: 11,
                              background: 'rgba(16, 185, 129, 0.16)',
                              color: '#10b981',
                            }}
                            onClick={() => collab.revealAgentObservations(agent.agentId)}
                          >
                            Проявить ({agent.pendingProposals.length})
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {agentError && (
                    <div
                      data-testid="collab-agent-error"
                      role="alert"
                      style={{
                        fontSize: 11,
                        padding: '6px 8px',
                        borderRadius: 8,
                        background: 'rgba(239, 68, 68, 0.12)',
                        border: '1px solid rgba(239, 68, 68, 0.3)',
                        color: '#ef4444',
                      }}
                    >
                      ⚠ {agentError}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Фазы поля, Личная поляна, Студия линз, Со-фокус Spotlight и режим присутствия */}
          <div className="field-group" data-testid="cothinking-field-controls">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span className="field-label" style={{ margin: 0 }}>
                Фаза поля и территория
              </span>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                {remainingPhaseSec !== null && (
                  <span className="badge" style={{ fontSize: 10.5 }}>
                    ⏱ {formatCountdown(remainingPhaseSec)}
                  </span>
                )}
                {!primaryAgentProvider && (
                  <button
                    type="button"
                    data-testid="collab-open-studio-btn"
                    className="popup-chip"
                    style={{ fontSize: 10.5, padding: '2px 7px' }}
                    onClick={() => {
                      openCoThinkingStudioModal();
                      setOpen(false);
                    }}
                    title="Открыть Студию линз и архетипов (кастомные оптики, архетипы и плейбуки)"
                  >
                    <Sliders size={10} /> Студия
                  </button>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 5, marginTop: 4 }}>
              <button
                type="button"
                data-phase-btn="convergence"
                className={`popup-chip ${
                  state.fieldState.phase === 'convergence' ? 'active' : ''
                }`}
                style={{ flex: 1, fontSize: 11, justifyContent: 'center' }}
                onClick={() => collab.setFieldPhase('convergence', null)}
                title="Общий круг: завесы полян поднимаются, идеи связываются в единую модель"
              >
                Общий круг
              </button>
              <button
                type="button"
                data-phase-btn="divergence"
                className={`popup-chip ${
                  state.fieldState.phase === 'divergence' ? 'active' : ''
                }`}
                style={{ flex: 1, fontSize: 11, justifyContent: 'center' }}
                onClick={() => {
                  collab.setFieldPhase('divergence', 12 * 60);
                  collab.ensurePersonalGlade({ veiled: true });
                }}
                title="Тихое расхождение: 12-минутный спринт на орбитальных Личных полянах под завесой черновика"
              >
                Поляны · 12м
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 5 }}>
              <button
                type="button"
                data-testid="toggle-personal-glade-btn"
                className={`popup-chip ${localGlade ? 'active' : ''}`}
                style={{ fontSize: 11 }}
                onClick={() =>
                  collab.ensurePersonalGlade({
                    veiled: localGlade ? !localGlade.veiled : true,
                  })
                }
                title="Орбитальная Личная поляна и мягкая завеса черновика"
              >
                <Sprout size={11} />{' '}
                {localGlade
                  ? localGlade.veiled
                    ? 'Поляна: Завеса'
                    : 'Поляна: Открыта'
                  : 'Моя поляна'}
              </button>

              {isNetworkActive && (
                <button
                  type="button"
                  data-testid="share-my-spotlight-btn"
                  className={`popup-chip ${isSharingMySpotlight ? 'active' : ''}`}
                  style={{ fontSize: 11 }}
                  onClick={handleToggleShareMySpotlight}
                  title="Пригласить участников в семантический луч Spotlight на выбранных ветвях без перехвата их камеры"
                >
                  <Eye size={11} /> {isSharingMySpotlight ? 'В моём луче' : 'Позвать в луч'}
                </button>
              )}

              {isNetworkActive && (
                <button
                  type="button"
                  data-testid="toggle-presence-mode-btn"
                  className={`popup-chip ${
                    state.presenceDisplayMode === 'live-cursors' ? 'active' : ''
                  }`}
                  style={{ fontSize: 11 }}
                  onClick={() =>
                    collab.setPresenceDisplayMode(
                      state.presenceDisplayMode === 'biomorphic-locus'
                        ? 'live-cursors'
                        : 'biomorphic-locus',
                    )
                  }
                  title="По умолчанию включён спокойный биоморфный локус без мелькания стрелок мыши"
                >
                  {state.presenceDisplayMode === 'biomorphic-locus'
                    ? 'Локус: Тихий'
                    : 'Курсоры: Вкл'}
                </button>
              )}
            </div>

            {!primaryAgentProvider && studio.lenses.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 5 }}>
                {studio.lenses.map((lens) => {
                  const isActive = doc.settings.activeCustomOpticId === lens.id;
                  return (
                    <button
                      key={lens.id}
                      type="button"
                      data-collab-custom-lens={lens.id}
                      className={`popup-chip ${isActive ? 'active' : ''}`}
                      style={{ fontSize: 10.5, padding: '2px 7px' }}
                      title={`Методологическая оптика: ${lens.name}`}
                      onClick={() =>
                        collab.editor.updateSettings({
                          activeCustomOpticId: isActive ? null : lens.id,
                        })
                      }
                    >
                      {lens.badgeEmoji ?? '🧭'} {lens.shortLabel}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {!isNetworkActive ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label className="field-group">
                <span className="field-label">Где откроется приглашение</span>
                <select className="input-control" value={inviteMode}
                  onChange={e => updateNet({ inviteMode: e.target.value === 'ws' ? 'ws' : 'nostr' })}>
                  <option value="nostr">Через интернет · MindMapix</option>
                  <option value="ws">На этом сервере · LAN / VPN</option>
                </select>
              </label>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                {inviteMode === 'nostr'
                  ? <>Гость откроет {new URL(publicEditor).host}. Браузеры найдут друг друга через публичные реле Nostr. Оставьте карту открытой.</>
                  : <>Гостю нужен доступ к этому же серверу и WebSocket. Адрес localhost работает только на вашем устройстве.</>}
                {' '}Ссылка даёт доступ к редактированию карты.
              </div>

              {!isSecureCryptoAvailable && (
                <div
                  data-testid="collab-insecure-context-warning"
                  role="alert"
                  style={{
                    fontSize: 11.5,
                    lineHeight: 1.4,
                    padding: '7px 9px',
                    borderRadius: 8,
                    background: 'rgba(245, 158, 11, 0.12)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    color: 'var(--text-primary)',
                  }}
                >
                  ⚠ <strong>Незащищённый HTTP-контекст:</strong> браузер отключил{' '}
                  <code>crypto.subtle</code> (например, при открытии по LAN IP без HTTPS).
                  Сквозное P2P-шифрование доступно на <code>localhost</code> или по{' '}
                  <code>https://</code>.
                </div>
              )}

              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={!isSecureCryptoAvailable}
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
                  {state.status === 'timeout' && (state.transportKind
                    ? 'Пока не удалось получить карту'
                    : 'Не удалось запустить соединение. Завершите сессию и проверьте сеть.')}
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
              {state.shareUrl && <div className="field-group">
                <span className="field-label">Секретная ссылка для приглашения</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type="text"
                    className="input-control"
                    aria-label="Секретная ссылка для приглашения"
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
                <small>Передайте эту ссылку только соавторам. Оставьте карту открытой до подключения.</small>
              </div>}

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
                    const inPeerSpotlight = state.subscribedSpotlightUserId === peer.userId;
                    const peerOffersSpotlight = Boolean(peer.sharedSpotlightRootIds?.length);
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
                        {peerOffersSpotlight && (
                          <button
                            type="button"
                            className={`popup-chip ${inPeerSpotlight ? 'active' : ''}`}
                            style={{ fontSize: 10.5 }}
                            onClick={() =>
                              collab.setSubscribedSpotlightUser(
                                inPeerSpotlight ? null : peer.userId,
                              )
                            }
                            title="Семантический Со-фокус Spotlight по ветвям докладчика без перехвата камеры"
                          >
                            Луч
                          </button>
                        )}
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
                  title="Создать другую комнату с новым ключом. Участники сохранят свои копии."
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
                  disabled={isNetworkActive}
                  onChange={(e) => updateNet({ customSignalingUrl: e.target.value, inviteMode: 'ws' })}
                />
                <small>Адрес WS нужен только для режима «На этом сервере». Задайте его на обоих устройствах до подключения.</small>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
