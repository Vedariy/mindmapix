// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import {
  Check,
  Mic,
  Scissors,
  Sparkles,
  Square,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import React from 'react';
import { estimateTextWidth } from '../../../core/geometry/textLayout';
import { collectUngroupedCaptureBubbleIds } from '../../../core/model/horizon';
import {
  useAllowedCoThinkingProviders,
  useAllowedVoiceTranscribers,
} from '../../../core/plugins/registry';
import type {
  FastCaptureAddonContext,
  FastCaptureBubbleAnchorPoint,
  FastCaptureStageOverlayContext,
} from '../../../core/plugins/types';
import { useAppSettings } from '../../../core/store/appSettingsStore';
import { getCollabSessionForEditor } from '../collabSession';
import {
  DEFAULT_VOICE_CAPTURE_MAP_STATE,
  atomizeVoiceDraftWithAi,
  clearFastCaptureConstellations,
  fastCaptureWave3Store,
  graftActiveConstellations,
  plantPendingVoiceSeeds,
  proposeFastCaptureConstellations,
  removePendingVoiceSeed,
  renameConstellationDraft,
  setVoicePanelOpen,
  setVoicePlantingFlowMode,
  setVoiceTranscriptDraft,
  sliceVoiceTranscriptDraftOffline,
  startVoiceFastCapture,
  stopVoiceFastCapture,
  toggleConstellationEnabled,
  toggleConstellationMemberBubble,
} from '../fastCaptureWave3Store';

export const FastCaptureWave3DockControls: React.FC<FastCaptureAddonContext> = ({
  doc,
  editor,
  captureTargetId,
}) => {
  const settings = useAppSettings();
  const allowedProviders = useAllowedCoThinkingProviders(
    doc,
    settings.preferredAiProviderId,
  );
  const manager = getCollabSessionForEditor(editor);

  const busyConstellations = useStore(
    fastCaptureWave3Store,
    (s) => s.busyConstellationsByMapId[doc.id] ?? false,
  );
  const constellations = useStore(
    fastCaptureWave3Store,
    (s) => s.constellationsByMapId[doc.id] ?? [],
  );
  const voiceState = useStore(
    fastCaptureWave3Store,
    (s) => s.voiceByMapId[doc.id] ?? DEFAULT_VOICE_CAPTURE_MAP_STATE,
  );

  const isAirGapped = (doc.settings.aiAccessPolicy ?? 'enabled') === 'air-gapped';
  const hasAiProvider = !isAirGapped && allowedProviders.length > 0 && Boolean(manager);
  const { bubbleIds } = collectUngroupedCaptureBubbleIds(doc, captureTargetId);
  const effectiveTargetId = doc.nodes[captureTargetId]
    ? captureTargetId
    : (doc.rootIds[0] ?? '');

  return (
    <>
      {hasAiProvider && (
        <button
          type="button"
          data-testid="fast-capture-constellations-btn"
          className={`popup-chip ${constellations.length > 0 ? 'active' : ''}`}
          disabled={busyConstellations || bubbleIds.length < 2}
          onClick={() => {
            void proposeFastCaptureConstellations({
              editor,
              targetParentId: effectiveTargetId,
            });
          }}
          title={
            bubbleIds.length < 2
              ? 'Выстрелите хотя бы 2 сырых пузыря, чтобы наметить смысловые созвездия'
              : 'Наметить эфирные созвездия поверх сырых пузырей без их авто-перемещения'
          }
        >
          <Sparkles size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
          {busyConstellations
            ? 'Созвездия…'
            : constellations.length > 0
              ? `Созвездия · ${constellations.length}`
              : 'Созвездия'}
        </button>
      )}

      <button
        type="button"
        data-testid="fast-capture-voice-btn"
        className={`popup-chip ${voiceState.recording || voiceState.panelOpen ? 'active' : ''}`}
        style={
          voiceState.recording
            ? {
                borderColor: '#ef4444',
                background: 'rgba(239, 68, 68, 0.14)',
                color: '#ef4444',
              }
            : undefined
        }
        onClick={() => {
          if (voiceState.recording) {
            stopVoiceFastCapture(doc.id);
          } else if (voiceState.panelOpen) {
            setVoicePanelOpen(doc.id, false);
          } else {
            void startVoiceFastCapture({
              editor,
              targetParentId: effectiveTargetId,
            });
          }
        }}
        title="Голосовой посев и нарезка устного потока на атомарные пузыри"
      >
        {voiceState.recording ? (
          <>
            <Square size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Стоп голос
          </>
        ) : (
          <>
            <Mic size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Голос
            {voiceState.pendingSeeds.length > 0 ? ` · ${voiceState.pendingSeeds.length}` : ''}
          </>
        )}
      </button>
    </>
  );
};

export const FastCaptureConstellationsSvgOverlay: React.FC<
  FastCaptureStageOverlayContext
> = ({ doc, isDark, bubblesById }) => {
  const constellations = useStore(
    fastCaptureWave3Store,
    (s) => s.constellationsByMapId[doc.id] ?? [],
  );

  if (constellations.length === 0) return null;

  return (
    <g data-testid="fast-capture-constellations-svg-layer" pointerEvents="none">
      {constellations.map((item) => {
        if (!item.enabled || item.activeMemberIds.length === 0) return null;
        const memberAnchors = item.activeMemberIds
          .map((id) => bubblesById.get(id))
          .filter((b): b is FastCaptureBubbleAnchorPoint => Boolean(b));
        if (memberAnchors.length === 0) return null;

        const cx =
          memberAnchors.reduce((acc, b) => acc + b.x, 0) / memberAnchors.length;
        const cy =
          memberAnchors.reduce((acc, b) => acc + b.y, 0) / memberAnchors.length;
        const encloseRadius = Math.max(
          74,
          ...memberAnchors.map((b) => Math.hypot(b.x - cx, b.y - cy) + b.radius + 24),
        );

        const labelText = `✦ ${item.title || 'Созвездие'} (${memberAnchors.length})`;
        const pillW = Math.min(280, Math.max(96, estimateTextWidth(labelText, 11.5, 'Inter', true) + 22));
        const labelY = cy - encloseRadius - 14;

        return (
          <g key={`constellation-${item.id}`} data-constellation-svg-id={item.id}>
            {/* Эфирный пунктирный ореол созвездия (пузыри остаются на своих местах!) */}
            <circle
              cx={cx}
              cy={cy}
              r={encloseRadius}
              fill={item.color}
              fillOpacity={isDark ? 0.08 : 0.09}
              stroke={item.color}
              strokeOpacity={isDark ? 0.52 : 0.58}
              strokeWidth={1.8}
              strokeDasharray="8 6"
            />

            {/* Мягкие световые дуги созвездия к каждому пузырю-участнику */}
            {memberAnchors.map((b) => {
              const midX = (cx + b.x) * 0.5 - (b.y - cy) * 0.12;
              const midY = (cy + b.y) * 0.5 + (b.x - cx) * 0.12;
              return (
                <React.Fragment key={`star-${item.id}-${b.id}`}>
                  {memberAnchors.length > 1 && (
                    <path
                      d={`M ${cx} ${cy} Q ${midX} ${midY} ${b.x} ${b.y}`}
                      fill="none"
                      stroke={item.color}
                      strokeOpacity={isDark ? 0.45 : 0.5}
                      strokeWidth={1.6}
                      strokeDasharray="4 4"
                    />
                  )}
                  <circle
                    cx={b.x}
                    cy={b.y}
                    r={b.radius + 5}
                    fill="none"
                    stroke={item.color}
                    strokeOpacity={0.8}
                    strokeWidth={2.2}
                    strokeDasharray="5 3"
                  />
                </React.Fragment>
              );
            })}

            {/* Плавающая подпись эфирного созвездия */}
            <g transform={`translate(${cx}, ${labelY})`}>
              <rect
                x={-pillW / 2}
                y={-12}
                width={pillW}
                height={24}
                rx={12}
                fill={isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.94)'}
                stroke={item.color}
                strokeWidth={1.4}
              />
              <text
                x={0}
                y={1}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={11.5}
                fontWeight={650}
                fill={isDark ? '#f1f5f9' : '#0f172a'}
              >
                {labelText.length > 36 ? `${labelText.slice(0, 35)}…` : labelText}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
};

export const FastCaptureWave3FloatingHud: React.FC<FastCaptureAddonContext> = ({
  doc,
  editor,
  isDark,
  captureTargetId,
  focusInput,
}) => {
  const settings = useAppSettings();
  const allowedCoThinkers = useAllowedCoThinkingProviders(
    doc,
    settings.preferredAiProviderId,
  );
  const allowedTranscribers = useAllowedVoiceTranscribers(doc);
  const manager = getCollabSessionForEditor(editor);

  const constellations = useStore(
    fastCaptureWave3Store,
    (s) => s.constellationsByMapId[doc.id] ?? [],
  );
  const constellationError = useStore(
    fastCaptureWave3Store,
    (s) => s.constellationErrorByMapId[doc.id] ?? null,
  );
  const voiceState = useStore(
    fastCaptureWave3Store,
    (s) => s.voiceByMapId[doc.id] ?? DEFAULT_VOICE_CAPTURE_MAP_STATE,
  );

  const isAirGapped = (doc.settings.aiAccessPolicy ?? 'enabled') === 'air-gapped';
  const hasAiForVoice =
    !isAirGapped &&
    (allowedTranscribers.length > 0 || (allowedCoThinkers.length > 0 && Boolean(manager)));
  const effectiveTargetId = doc.nodes[captureTargetId]
    ? captureTargetId
    : (doc.rootIds[0] ?? '');

  const showConstellationTray = constellations.length > 0 || Boolean(constellationError);
  const showVoiceHud = voiceState.panelOpen;

  if (!showConstellationTray && !showVoiceHud) {
    return null;
  }

  const readyConstellationsCount = constellations.filter(
    (c) => c.enabled && c.activeMemberIds.length > 0,
  ).length;

  return (
    <div
      style={{
        position: 'absolute',
        left: '50%',
        bottom: 118,
        transform: 'translateX(-50%)',
        width: 'min(760px, calc(100vw - 32px))',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        zIndex: 26,
        pointerEvents: 'none',
      }}
    >
      {/* 1. Плавающий лоток предпросмотра и прививки Эфирных созвездий */}
      {showConstellationTray && (
        <div
          data-testid="fast-capture-constellations-tray"
          className="floating-panel"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            pointerEvents: 'auto',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            maxHeight: 250,
            overflowY: 'auto',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 650 }}>
              <Sparkles size={14} color="#a78bfa" />
              <span>
                Эфирные созвездия · пузыри остаются на местах до прививки
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {constellations.length > 0 && (
                <button
                  type="button"
                  data-testid="fast-capture-graft-constellations-btn"
                  className="btn btn-primary"
                  style={{ height: 28, fontSize: 11.5, padding: '0 10px' }}
                  disabled={readyConstellationsCount === 0}
                  onClick={() => {
                    graftActiveConstellations({ editor });
                    focusInput();
                  }}
                >
                  <Check size={13} />
                  <span>Привить кластеры ({readyConstellationsCount})</span>
                </button>
              )}
              <button
                type="button"
                data-testid="fast-capture-dismiss-constellations-btn"
                className="icon-btn"
                style={{ width: 26, height: 26 }}
                title="Растворить эфирные созвездия"
                onClick={() => clearFastCaptureConstellations(doc.id)}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {constellationError && (
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              {constellationError}
            </div>
          )}

          {constellations.map((item) => (
            <div
              key={item.id}
              data-constellation-id={item.id}
              style={{
                padding: '7px 9px',
                borderRadius: 10,
                border: `1px solid ${item.color}55`,
                background: isDark ? 'rgba(15, 23, 42, 0.55)' : 'rgba(248, 250, 252, 0.9)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                opacity: item.enabled ? 1 : 0.55,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  data-testid="constellation-toggle-checkbox"
                  checked={item.enabled}
                  onChange={() => toggleConstellationEnabled(doc.id, item.id)}
                  aria-label={`Включить созвездие ${item.title}`}
                />
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    backgroundColor: item.color,
                    flexShrink: 0,
                  }}
                />
                <input
                  type="text"
                  data-testid="constellation-title-input"
                  aria-label="Название кластера созвездия"
                  className="input-control"
                  style={{ flex: 1, height: 26, fontSize: 12, fontWeight: 600 }}
                  value={item.title}
                  onChange={(e) => renameConstellationDraft(doc.id, item.id, e.target.value)}
                />
                <button
                  type="button"
                  data-testid="constellation-graft-single-btn"
                  className="popup-chip"
                  style={{ fontSize: 11 }}
                  disabled={item.activeMemberIds.length === 0}
                  title="Привить только этот кластер"
                  onClick={() => {
                    graftActiveConstellations({ editor, onlyConstellationId: item.id });
                  }}
                >
                  <Check size={11} /> Привить
                </button>
              </div>

              {item.rationale && (
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  {item.rationale}
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {item.candidateMemberIds.map((bid) => {
                  const node = doc.nodes[bid];
                  if (!node) return null;
                  const included = item.activeMemberIds.includes(bid);
                  return (
                    <button
                      key={bid}
                      type="button"
                      data-testid="constellation-member-chip"
                      data-bubble-id={bid}
                      className={`popup-chip ${included ? 'active' : ''}`}
                      style={{
                        fontSize: 11,
                        opacity: included ? 1 : 0.5,
                      }}
                      onClick={() => toggleConstellationMemberBubble(doc.id, item.id, bid)}
                      title="Нажмите, чтобы включить или исключить пузырь из кластера"
                    >
                      {included ? '● ' : '○ '}
                      {node.text.length > 34 ? `${node.text.slice(0, 33)}…` : node.text}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 2. Панель голосового посева и нарезки устного потока («🎙 Голосовой посев») */}
      {showVoiceHud && (
        <div
          data-testid="fast-capture-voice-hud"
          className="floating-panel"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            pointerEvents: 'auto',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, fontWeight: 650 }}>
              <Mic size={14} color={voiceState.recording ? '#ef4444' : '#10b981'} />
              <span>
                {voiceState.recording
                  ? 'Слушаю поток речи… (паузы нарезают фразы на атомарные пузыри)'
                  : 'Голосовой посев и нарезка потока речи'}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <button
                type="button"
                data-testid="voice-mode-basket-btn"
                className={`popup-chip ${voiceState.flowMode === 'basket' ? 'active' : ''}`}
                style={{ fontSize: 11 }}
                onClick={() => setVoicePlantingFlowMode(doc.id, 'basket')}
                title="Сначала собирать атомарные семена в корзину предпросмотра перед посевом"
              >
                В корзину
              </button>
              <button
                type="button"
                data-testid="voice-mode-live-btn"
                className={`popup-chip ${voiceState.flowMode === 'live-pop' ? 'active' : ''}`}
                style={{ fontSize: 11 }}
                onClick={() => setVoicePlantingFlowMode(doc.id, 'live-pop')}
                title="Мгновенно выстреливать каждую распознанную фразу отдельным пузырём на холст"
              >
                <Zap size={11} /> Сразу в пузыри
              </button>
              <button
                type="button"
                data-testid="voice-record-toggle-btn"
                className="popup-chip"
                style={
                  voiceState.recording
                    ? { borderColor: '#ef4444', color: '#ef4444' }
                    : undefined
                }
                onClick={() => {
                  if (voiceState.recording) {
                    stopVoiceFastCapture(doc.id);
                  } else {
                    void startVoiceFastCapture({
                      editor,
                      targetParentId: effectiveTargetId,
                    });
                  }
                }}
              >
                {voiceState.recording ? '⏹ Пауза' : '🎙 Слушать'}
              </button>
              <button
                type="button"
                data-testid="voice-hud-close-btn"
                className="icon-btn"
                style={{ width: 26, height: 26 }}
                onClick={() => setVoicePanelOpen(doc.id, false)}
                title="Закрыть панель голосового посева"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {voiceState.interimText && (
            <div
              data-testid="voice-interim-ticker"
              style={{
                fontSize: 12,
                fontStyle: 'italic',
                color: '#10b981',
                padding: '4px 8px',
                borderRadius: 7,
                background: isDark ? 'rgba(16, 185, 129, 0.12)' : 'rgba(236, 253, 245, 0.9)',
              }}
            >
              «{voiceState.interimText}…»
            </div>
          )}

          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="text"
              data-testid="fast-capture-voice-transcript-input"
              aria-label="Устный поток или заметка для нарезки на пузыри"
              className="input-control"
              style={{ flex: 1, minWidth: 220, height: 30, fontSize: 12 }}
              placeholder="Надиктуйте (Fn Fn / Win+H) или вставьте монолог — точки и союзы нарежут его на пузыри…"
              value={voiceState.rawTranscriptDraft}
              onChange={(e) => setVoiceTranscriptDraft(doc.id, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && voiceState.rawTranscriptDraft.trim()) {
                  e.preventDefault();
                  sliceVoiceTranscriptDraftOffline(doc.id);
                }
              }}
            />

            <button
              type="button"
              data-testid="fast-capture-voice-slice-btn"
              className="popup-chip"
              style={{ fontSize: 11.5, height: 30 }}
              disabled={!voiceState.rawTranscriptDraft.trim()}
              onClick={() => sliceVoiceTranscriptDraftOffline(doc.id)}
              title="Мгновенно нарезать поток на атомарные пузыри офлайн (0 токенов)"
            >
              <Scissors size={12} /> Нарезать
            </button>

            {hasAiForVoice && (
              <button
                type="button"
                data-testid="fast-capture-voice-ai-atomize-btn"
                className="popup-chip"
                style={{ fontSize: 11.5, height: 30 }}
                disabled={
                  voiceState.busyAtomizing ||
                  (!voiceState.rawTranscriptDraft.trim() &&
                    voiceState.pendingSeeds.length === 0)
                }
                onClick={() => {
                  void atomizeVoiceDraftWithAi({
                    editor,
                    targetParentId: effectiveTargetId,
                  });
                }}
                title="Очистить слова-паразиты и огранить устный монолог в чистые атомарные пузыри с AI"
              >
                <Wand2 size={12} />{' '}
                {voiceState.busyAtomizing ? 'Огранка…' : 'Огранить с AI'}
              </button>
            )}
          </div>

          {voiceState.pendingSeeds.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {voiceState.pendingSeeds.map((seed, idx) => (
                  <span
                    key={`${seed.id ?? 'seed'}-${idx}`}
                    data-testid="voice-pending-seed-pill"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '3px 8px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      border: isDark
                        ? '1px solid rgba(52, 211, 153, 0.35)'
                        : '1px solid rgba(16, 185, 129, 0.35)',
                      background: isDark
                        ? 'rgba(6, 78, 59, 0.3)'
                        : 'rgba(236, 253, 245, 0.95)',
                    }}
                  >
                    <span>{seed.text}</span>
                    <button
                      type="button"
                      aria-label={`Удалить семя ${seed.text}`}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        cursor: 'pointer',
                        padding: 0,
                        color: 'inherit',
                        opacity: 0.7,
                        lineHeight: 1,
                      }}
                      onClick={() => removePendingVoiceSeed(doc.id, idx)}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  data-testid="fast-capture-voice-plant-btn"
                  className="btn btn-primary"
                  style={{ height: 30, fontSize: 12, padding: '0 12px' }}
                  onClick={() => {
                    plantPendingVoiceSeeds({
                      editor,
                      targetParentId: effectiveTargetId,
                    });
                    focusInput();
                  }}
                >
                  <Check size={13} />
                  <span>Засеять пузыри ({voiceState.pendingSeeds.length})</span>
                </button>
              </div>
            </div>
          )}

          {voiceState.error && (
            <div style={{ fontSize: 11.5, color: 'var(--danger)' }}>{voiceState.error}</div>
          )}
        </div>
      )}
    </div>
  );
};
