// SPDX-License-Identifier: Apache-2.0

import { useLanguage } from '../../../core/model/interfaceLanguage';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  Headphones,
  Link2,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  Sparkles,
  Target,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MapDocument, WorkspaceViewMode } from '../../../core/model/types';
import { updateAppSettings, useAppSettings } from '../../../core/store/appSettingsStore';
import type { EditorController } from '../../../core/store/editorStore';
import {
  COGNITIVE_VISUAL_OPTICS,
  clearIntentionAnchors,
  computeEffectivePeripheralOpacity,
  getAttentionFocusDocData,
  setMapIntentionNote,
  toggleIntentionAnchorNodes,
} from '../attentionOptics';
import {
  COGNITIVE_ATTENTION_MODES,
  COGNITIVE_MODES_ORDER,
  PULSE_BANDS_ORDER,
  PULSE_BAND_META,
  SOUND_COMPOSITION_PRESETS,
  findSoundCompositionPreset,
  toneWarmthToCutoffHz,
} from '../soundscapePresets';
import {
  attentionSoundscapeStore,
  getActiveSoundscapeEngine,
  formatFocusCountdown,
  pauseAttentionSoundscape,
  resetMixToActivePreset,
  selectCognitiveAttentionMode,
  selectSoundCompositionPreset,
  setAttentionMasterVolume,
  setAttentionMixerExpanded,
  setAttentionSpotlightEnabled,
  setAutoAdaptToViewMode,
  setCoupleSpotlightWithAudio,
  setEntrainmentDeliveryMode,
  setFocusTimerDuration,
  setHoverPeekEnabled,
  setSpotlightIntensity,
  setSpotlightScope,
  setSpotlightTargetMode,
  startAttentionSoundscape,
  syncAttentionModeWithWorkspaceView,
  toggleAttentionSoundscape,
  toggleAttentionSpotlight,
  updateAttentionLayerMix,
  useAttentionSoundscapeState,
} from '../soundscapeStore';
import type {
  FocusTimerDurationMinutes,
  SpectralNoiseColor,
  SpotlightTargetMode,
} from '../soundscapeTypes';
import { SpotlightLensGlyph } from './AttentionCanvasLayers';

export const AttentionWaveGlyph: React.FC<{
  size?: number;
  active?: boolean;
  accentColor?: string;
}> = ({ size = 16, active = false, accentColor }) => {
  const stroke = active && accentColor ? accentColor : 'currentColor';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <circle
        cx="10"
        cy="10"
        r={active ? 2.25 : 1.95}
        fill={active ? stroke : 'none'}
        stroke={stroke}
        strokeWidth="1.7"
      />
      <path
        d="M 6.2 6.7 C 4.6 8.4 4.6 11.6 6.2 13.3"
        stroke={stroke}
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M 13.8 6.7 C 15.4 8.4 15.4 11.6 13.8 13.3"
        stroke={stroke}
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M 3.3 4.6 C 1.1 7.6 1.1 12.4 3.3 15.4"
        stroke={stroke}
        strokeWidth="1.65"
        strokeLinecap="round"
        opacity={active ? 0.92 : 0.62}
      />
      <path
        d="M 16.7 4.6 C 18.9 7.6 18.9 12.4 16.7 15.4"
        stroke={stroke}
        strokeWidth="1.65"
        strokeLinecap="round"
        opacity={active ? 0.92 : 0.62}
      />
    </svg>
  );
};

const NOISE_COLOR_LABELS: Array<{ id: SpectralNoiseColor; label: string; hint: string }> = [
  { id: 'brown', label: 'Коричневый', hint: '1/f² глубокий' },
  { id: 'pink', label: 'Розовый', hint: '1/f природный' },
  { id: 'white', label: 'Белый', hint: 'мягкий спектр' },
];

const TIMER_OPTIONS: Array<{ minutes: FocusTimerDurationMinutes; label: string }> = [
  { minutes: 0, label: '∞' },
  { minutes: 15, label: '15м' },
  { minutes: 25, label: '25м' },
  { minutes: 45, label: '45м' },
  { minutes: 90, label: '90м' },
];

const SPOTLIGHT_TARGET_OPTIONS: Array<{
  id: SpotlightTargetMode;
  label: string;
  hint: string;
}> = [
  {
    id: 'selection',
    label: 'За выбором',
    hint: 'Фокус следует только за текущим выделенным поддеревом',
  },
  {
    id: 'hybrid',
    label: 'Якорь + выбор',
    hint: 'Удерживает в фокусе Якорь намерения карты и выделенную ветвь',
  },
  {
    id: 'anchor',
    label: 'Только якорь',
    hint: 'Удерживает луч строго на закреплённом Якоре намерения',
  },
];

function isTextInputElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

export const AttentionToolbarControl: React.FC<{
  doc: MapDocument;
  editor?: EditorController;
  isDark: boolean;
}> = ({ doc, editor, isDark }) => {
  const state = useAttentionSoundscapeState();
  const [open, setOpen] = useState(false);
  const [lastNonZeroVolume, setLastNonZeroVolume] = useState(0.45);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const prevViewModeRef = useRef<WorkspaceViewMode | null>(null);

  const viewMode: WorkspaceViewMode = doc.settings.viewMode ?? 'organic';

  useEffect(() => {
    if (prevViewModeRef.current !== null && prevViewModeRef.current !== viewMode) {
      syncAttentionModeWithWorkspaceView(viewMode);
    }
    prevViewModeRef.current = viewMode;
  }, [viewMode]);

  useEffect(() => {
    if (state.masterVolume > 0.02) {
      setLastNonZeroVolume(state.masterVolume);
    }
  }, [state.masterVolume]);

  // Горячие клавиши: ⌥F (Alt+F) — визуальный луч Spotlight, ⌥⇧F (Alt+Shift+F) — Якорь намерения
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || !e.altKey || e.code !== 'KeyF') return;
      if (isTextInputElement(e.target)) return;
      if (editor?.store.state.editingNodeId || editor?.store.state.editingRelId) return;

      e.preventDefault();
      if (e.shiftKey) {
        if (!editor) return;
        const sel = editor.store.state.selectedNodeIds;
        if (sel.length > 0) {
          const added = toggleIntentionAnchorNodes(editor, sel);
          if (added && !attentionSoundscapeStore.state.spotlightEnabled) {
            setAttentionSpotlightEnabled(true);
          }
        }
      } else {
        toggleAttentionSpotlight();
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [editor]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const activeModeMeta = COGNITIVE_ATTENTION_MODES[state.activeMode];
  const activeOptics = COGNITIVE_VISUAL_OPTICS[state.activeMode];
  const activePreset = findSoundCompositionPreset(state.activePresetId);
  const countdownText = formatFocusCountdown(state.timerRemainingSeconds);

  const focusDoc = getAttentionFocusDocData(doc);
  const anchorIds = focusDoc.anchorNodeIds ?? [];
  const selectedIds = editor?.store.state.selectedNodeIds ?? [];

  const noisePresets = useMemo(
    () => SOUND_COMPOSITION_PRESETS.filter((p) => p.category === 'noise'),
    [],
  );
  const compositionPresets = useMemo(
    () => SOUND_COMPOSITION_PRESETS.filter((p) => p.category !== 'noise'),
    [],
  );

  const cutoffHz = toneWarmthToCutoffHz(state.mix.toneWarmth);
  const cutoffLabel =
    cutoffHz >= 1000 ? `${(cutoffHz / 1000).toFixed(1)} кГц` : `${cutoffHz} Гц`;

  const effectivePeripheralPct = Math.round(
    computeEffectivePeripheralOpacity(
      activeOptics.basePeripheralOpacity,
      state.spotlightIntensity,
    ) * 100,
  );

  const activePulseMeta = PULSE_BAND_META[state.mix.pulseBand];
  const anyAttentionActive = state.isPlaying || state.spotlightEnabled;
  const appSettings = useAppSettings();
  const isInStream = appSettings.headerUxParadigm === 'instream';
  const deepFlowZenActive =
    state.isPlaying && state.spotlightEnabled && appSettings.mainToolbarAutoHide;

  const handleToggleDeepFlowZen = () => {
    if (deepFlowZenActive) {
      pauseAttentionSoundscape();
      setAttentionSpotlightEnabled(false);
      updateAppSettings({ mainToolbarAutoHide: false });
      setOpen(false);
    } else {
      startAttentionSoundscape();
      setAttentionSpotlightEnabled(true);
      updateAppSettings({ mainToolbarAutoHide: true });
      setOpen(false);
    }
  };

  return (
    <div
      ref={wrapRef}
      className={isInStream ? 'instream-attention-cocoon' : undefined}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        gap: isInStream ? 1 : 2,
      }}
    >
      {/* Быстрый 1-клик переключатель визуальной фокусировки на холсте (Spotlight · ⌥F) */}
      <button
        type="button"
        className={`icon-btn attention-spotlight-trigger ${state.spotlightEnabled ? 'active' : ''}`}
        aria-label="Визуальный фокус на холсте"
        aria-pressed={state.spotlightEnabled}
        onClick={() => toggleAttentionSpotlight()}
        title={
          state.spotlightEnabled
            ? `Визуальный фокус активен (${activeOptics.opticsLabel}) · Нажмите, чтобы снять приглушение (⌥F)`
            : 'Включить визуальную фокусировку внимания на холсте — Spotlight (⌥F)'
        }
        style={
          state.spotlightEnabled
            ? {
                borderColor: `${activeModeMeta.accentColor}55`,
                background: isDark
                  ? `${activeModeMeta.accentColor}24`
                  : `${activeModeMeta.accentColor}14`,
                color: isDark ? '#f8fafc' : activeModeMeta.accentColor,
              }
            : undefined
        }
      >
        <SpotlightLensGlyph
          size={16}
          active={state.spotlightEnabled}
          accentColor={activeModeMeta.accentColor}
        />
      </button>

      {/* Основной пульт когнитивных режимов и звуковой среды */}
      <button
        type="button"
        className={`icon-btn attention-sound-trigger ${open || anyAttentionActive ? 'active' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-label="Звуковые режимы внимания"
        aria-expanded={open}
        title={
          anyAttentionActive
            ? `Режим внимания: ${activeModeMeta.label} (${
                state.isPlaying ? activePreset.title : 'без звука'
              }${state.spotlightEnabled ? ` · ${activeOptics.opticsLabel}` : ''})`
            : 'Управление вниманием: когнитивные режимы, визуальный луч Spotlight и звуковая среда'
        }
        style={
          state.isPlaying
            ? {
                borderColor: `${activeModeMeta.accentColor}55`,
                background: isDark
                  ? `${activeModeMeta.accentColor}24`
                  : `${activeModeMeta.accentColor}14`,
              }
            : undefined
        }
      >
        {isInStream ? (
          <Headphones
            size={15}
            color={state.isPlaying ? activeModeMeta.accentColor : undefined}
          />
        ) : (
          <AttentionWaveGlyph
            size={16}
            active={state.isPlaying}
            accentColor={activeModeMeta.accentColor}
          />
        )}
        {(!isInStream || anyAttentionActive) && (
          <span
            className="toolbar-plugin-label"
            style={
              anyAttentionActive
                ? { color: isDark ? '#f8fafc' : activeModeMeta.accentColor, fontWeight: 650 }
                : undefined
            }
          >
            {anyAttentionActive ? activeModeMeta.shortLabel : 'Звук'}
          </span>
        )}
        {countdownText && (
          <span
            style={{
              fontSize: 10.5,
              fontVariantNumeric: 'tabular-nums',
              fontWeight: 700,
              padding: '1px 5px',
              borderRadius: 999,
              background: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)',
            }}
          >
            {countdownText}
          </span>
        )}
        {(!isInStream || anyAttentionActive || open) && (
          <ChevronDown size={11} style={{ opacity: 0.65 }} />
        )}
      </button>

      {state.isPlaying && (
        <button
          type="button"
          className="icon-btn"
          onClick={(e) => {
            e.stopPropagation();
            pauseAttentionSoundscape();
          }}
          aria-label="Приостановить звуковую среду"
          title="Приостановить звук (1 клик)"
          style={{
            padding: '0 6px',
            minWidth: 26,
            color: activeModeMeta.accentColor,
          }}
        >
          <Pause size={13} />
        </button>
      )}

      {open && (
        <div
          className="floating-panel dropdown-menu dropdown-align-right attention-soundscape-popover"
          role="dialog"
          aria-label="Настройка звуковой среды внимания"
          style={{
            width: 356,
            maxWidth: 'calc(100vw - 24px)',
            maxHeight: 'min(82vh, 690px)',
            overflowY: 'auto',
            padding: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {/* Шапка плеер-пульта: Текущая композиция + Play/Pause + Мастер-громкость */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: '9px 10px',
              borderRadius: 10,
              border: `1px solid ${
                state.isPlaying ? `${activeModeMeta.accentColor}55` : 'var(--border-subtle)'
              }`,
              background: state.isPlaying
                ? isDark
                  ? `${activeModeMeta.accentColor}1c`
                  : `${activeModeMeta.accentColor}0e`
                : 'var(--surface-muted)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: activeModeMeta.accentColor,
                      boxShadow: anyAttentionActive
                        ? `0 0 8px ${activeModeMeta.accentColor}`
                        : 'none',
                      flexShrink: 0,
                    }}
                  />
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {state.isCustomMix ? `${activePreset.title} · Микс` : activePreset.title}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: 11,
                    color: 'var(--text-secondary)',
                    marginTop: 1,
                  }}
                >
                  {activeModeMeta.label} · {activePulseMeta.shortLabel}
                </div>
              </div>

              <button
                type="button"
                className="btn"
                aria-label={
                  state.isPlaying ? 'Поставить звук на паузу' : 'Включить звуковой режим'
                }
                onClick={() => toggleAttentionSoundscape()}
                style={{
                  height: 32,
                  padding: '0 12px',
                  fontSize: 12,
                  fontWeight: 650,
                  borderRadius: 999,
                  border: 'none',
                  background: activeModeMeta.accentColor,
                  color: '#ffffff',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  flexShrink: 0,
                  cursor: 'pointer',
                }}
              >
                {state.isPlaying ? <Pause size={13} /> : <Play size={13} />}
                <span>{state.isPlaying ? 'Пауза' : 'Включить'}</span>
              </button>
            </div>

            {/* Мастер-громкость */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 24, height: 24, minWidth: 24, padding: 0 }}
                aria-label={state.masterVolume === 0 ? 'Вернуть громкость' : 'Приглушить звук'}
                title={state.masterVolume === 0 ? 'Вернуть громкость' : 'Приглушить до 0%'}
                onClick={() =>
                  setAttentionMasterVolume(
                    state.masterVolume === 0 ? lastNonZeroVolume || 0.45 : 0,
                  )
                }
              >
                {state.masterVolume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
              <input
                type="range"
                aria-label="Громкость звуковой среды"
                min={0}
                max={100}
                step={1}
                value={Math.round(state.masterVolume * 100)}
                onChange={(e) =>
                  setAttentionMasterVolume(Number.parseInt(e.target.value, 10) / 100)
                }
                style={{ flex: 1, accentColor: activeModeMeta.accentColor }}
              />
              <span
                style={{
                  fontSize: 11,
                  fontVariantNumeric: 'tabular-nums',
                  color: 'var(--text-secondary)',
                  minWidth: 32,
                  textAlign: 'right',
                }}
              >
                {Math.round(state.masterVolume * 100)}%
              </span>
            </div>
          </div>

          {/* Секция 1: 4 Когнитивных режима (управляют и звуком, и визуальной оптикой Spotlight) */}
          <div>
            <div className="popover-section-caption" style={{ padding: '0 2px 5px' }}>
              Когнитивный режим работы внимания
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 6,
              }}
            >
              {COGNITIVE_MODES_ORDER.map((modeId) => {
                const m = COGNITIVE_ATTENTION_MODES[modeId];
                const opt = COGNITIVE_VISUAL_OPTICS[modeId];
                const isSelected = state.activeMode === modeId;
                return (
                  <button
                    key={modeId}
                    type="button"
                    data-attention-mode={modeId}
                    onClick={() =>
                      selectCognitiveAttentionMode(modeId, {
                        // Если пользователь работает в тишине только с визуальным Spotlight — не запускаем звук принудительно
                        autoPlay: state.spotlightEnabled && !state.isPlaying ? false : true,
                      })
                    }
                    aria-pressed={isSelected}
                    style={{
                      textAlign: 'left',
                      padding: '7px 9px',
                      borderRadius: 9,
                      border: `1.5px solid ${
                        isSelected ? m.accentColor : 'var(--border-subtle)'
                      }`,
                      background: isSelected
                        ? isDark
                          ? `${m.accentColor}22`
                          : `${m.accentColor}11`
                        : 'var(--surface-solid)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                      transition: 'border-color 0.14s ease, background 0.14s ease',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 4,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: isSelected
                            ? isDark
                              ? '#ffffff'
                              : m.accentColor
                            : 'var(--text-primary)',
                        }}
                      >
                        {m.label}
                      </span>
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: '50%',
                          background: m.accentColor,
                          opacity: isSelected ? 1 : 0.45,
                          flexShrink: 0,
                        }}
                      />
                    </div>
                    <span
                      style={{
                        fontSize: 10.5,
                        color: 'var(--text-secondary)',
                        lineHeight: 1.25,
                      }}
                    >
                      {opt.opticsLabel}
                    </span>
                  </button>
                );
              })}
            </div>

            <div
              style={{
                marginTop: 6,
                padding: '6px 8px',
                borderRadius: 8,
                background: 'var(--surface-muted)',
                fontSize: 11,
                lineHeight: 1.38,
                color: 'var(--text-secondary)',
              }}
            >
              <div>{activeModeMeta.description}</div>
              <div style={{ marginTop: 3, opacity: 0.9 }}>
                <strong>Оптика холста:</strong> {activeOptics.opticsSummary}
              </div>
            </div>
          </div>

          <div className="dropdown-divider" style={{ margin: 0 }} />

          {/* Секция 1.5: Визуальная фокусировка на холсте (Spotlight & Якорь намерения) */}
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 10,
              border: `1px solid ${
                state.spotlightEnabled
                  ? `${activeModeMeta.accentColor}55`
                  : 'var(--border-subtle)'
              }`,
              background: state.spotlightEnabled
                ? isDark
                  ? `${activeModeMeta.accentColor}16`
                  : `${activeModeMeta.accentColor}09`
                : 'var(--surface-muted)',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <SpotlightLensGlyph
                  size={14}
                  active={state.spotlightEnabled}
                  accentColor={activeModeMeta.accentColor}
                />
                <span>Визуальный луч (Spotlight)</span>
              </span>

              <button
                type="button"
                data-testid="spotlight-popover-toggle"
                className={`popup-chip ${state.spotlightEnabled ? 'active' : ''}`}
                onClick={() => toggleAttentionSpotlight()}
                style={{
                  fontSize: 11,
                  padding: '2px 9px',
                  borderColor: state.spotlightEnabled ? activeModeMeta.accentColor : undefined,
                }}
              >
                <span>{state.spotlightEnabled ? 'Вкл · ⌥F' : 'Включить · ⌥F'}</span>
              </button>
            </div>

            {/* Выбор цели луча: За выбором / Якорь + выбор / Только якорь */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
              {SPOTLIGHT_TARGET_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-spotlight-target={opt.id}
                  className={`popup-chip ${state.spotlightTargetMode === opt.id ? 'active' : ''}`}
                  style={{ fontSize: 10.5, padding: '3px 4px', justifyContent: 'center' }}
                  title={opt.hint}
                  onClick={() => setSpotlightTargetMode(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Охват глубины + Интенсивность приглушения периферии */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                fontSize: 11,
              }}
            >
              <span style={{ color: 'var(--text-secondary)' }}>
                Периферия: {effectivePeripheralPct}% видимости
              </span>
              <div style={{ display: 'inline-flex', gap: 3 }}>
                <button
                  type="button"
                  className={`popup-chip ${state.spotlightScope === 'subtree' ? 'active' : ''}`}
                  style={{ fontSize: 10, padding: '1px 6px' }}
                  title="Подсвечивать всё развёрнутое поддерево ветви"
                  onClick={() => setSpotlightScope('subtree')}
                >
                  Вся ветвь
                </button>
                <button
                  type="button"
                  className={`popup-chip ${state.spotlightScope === 'immediate' ? 'active' : ''}`}
                  style={{ fontSize: 10, padding: '1px 6px' }}
                  title="Подсвечивать только сам узел и его ближайший 1-й уровень"
                  onClick={() => setSpotlightScope('immediate')}
                >
                  1 шаг
                </button>
              </div>
            </div>

            <input
              type="range"
              aria-label="Глубина приглушения периферии"
              min={20}
              max={100}
              step={5}
              value={Math.round(state.spotlightIntensity * 100)}
              onChange={(e) =>
                setSpotlightIntensity(Number.parseInt(e.target.value, 10) / 100)
              }
              style={{ width: '100%', accentColor: activeModeMeta.accentColor }}
            />

            {/* Якорь намерения текущей карты */}
            {editor && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button
                    type="button"
                    className={`popup-chip ${anchorIds.length > 0 ? 'active' : ''}`}
                    disabled={selectedIds.length === 0 && anchorIds.length === 0}
                    onClick={() => {
                      if (selectedIds.length > 0) {
                        const added = toggleIntentionAnchorNodes(editor, selectedIds);
                        if (added && !state.spotlightEnabled) {
                          setAttentionSpotlightEnabled(true);
                        }
                      } else if (anchorIds[0] && doc.nodes[anchorIds[0]]) {
                        const n = doc.nodes[anchorIds[0]]!;
                        editor.selectNode(n.id);
                        editor.centerOnWorldPoint({ x: n.geometry.x, y: n.geometry.y });
                      }
                    }}
                    title="Закрепить или снять выбранную ветвь как Якорь текущего намерения карты (⌥⇧F)"
                    style={{ flex: 1, fontSize: 11, padding: '3px 8px', justifyContent: 'center' }}
                  >
                    <Target size={11} color={activeModeMeta.accentColor} />
                    <span>
                      {selectedIds.length > 0
                        ? selectedIds.every((id) => anchorIds.includes(id))
                          ? 'Снять якорь с ветви'
                          : 'Закрепить ветвь как якорь'
                        : anchorIds.length > 0
                          ? `К якорю (${anchorIds.length})`
                          : 'Выберите ветвь для якоря'}
                    </span>
                  </button>

                  {anchorIds.length > 0 && (
                    <button
                      type="button"
                      className="popup-chip"
                      style={{ fontSize: 10.5, padding: '3px 7px' }}
                      onClick={() => clearIntentionAnchors(editor)}
                      title="Сбросить все якоря намерения на этой карте"
                    >
                      Сброс
                    </button>
                  )}
                </div>

                <input
                  type="text"
                  aria-label="Намерение текущей карты"
                  placeholder="Краткое намерение или вопрос фокуса…"
                  value={focusDoc.intentionNote ?? ''}
                  onChange={(e) => setMapIntentionNote(editor, e.target.value)}
                  style={{
                    width: '100%',
                    height: 27,
                    fontSize: 11,
                    padding: '0 8px',
                    borderRadius: 7,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--surface-input)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            )}

            {/* Быстрые переключатели Hover Peek и связки со звуком */}
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className={`popup-chip ${state.hoverPeekEnabled ? 'active' : ''}`}
                style={{ flex: 1, fontSize: 10.5, padding: '2px 6px', justifyContent: 'center' }}
                onClick={() => setHoverPeekEnabled(!state.hoverPeekEnabled)}
                title="Мягко проявлять приглушённые ветви при наведении курсора"
              >
                <Eye size={11} />
                <span>Просвет при наведении</span>
              </button>

              <button
                type="button"
                className={`popup-chip ${state.coupleSpotlightWithAudio ? 'active' : ''}`}
                style={{ flex: 1, fontSize: 10.5, padding: '2px 6px', justifyContent: 'center' }}
                onClick={() => setCoupleSpotlightWithAudio(!state.coupleSpotlightWithAudio)}
                title="Автоматически включать и выключать визуальный луч Spotlight вместе со звуком"
              >
                <Link2 size={11} />
                <span>Вместе со звуком</span>
              </button>
            </div>
          </div>

          <div className="dropdown-divider" style={{ margin: 0 }} />

          {/* Секция 2: Эталонные спектральные шумы (Коричневый, Розовый, Белый) */}
          <div>
            <div className="popover-section-caption" style={{ padding: '0 2px 5px' }}>
              Чистые спектральные шумы
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
              {noisePresets.map((preset) => {
                const isSelected = !state.isCustomMix && state.activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-sound-preset={preset.id}
                    className={`popup-chip ${isSelected ? 'active' : ''}`}
                    onClick={() =>
                      selectSoundCompositionPreset(preset.id, {
                        autoPlay: true,
                        syncCognitiveMode: false,
                      })
                    }
                    title={preset.description}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '6px 4px',
                      height: 'auto',
                      gap: 1,
                    }}
                  >
                    <span style={{ fontSize: 11.5, fontWeight: 650 }}>{preset.shortLabel}</span>
                    <span style={{ fontSize: 9.5, opacity: 0.72 }}>{preset.badge}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Секция 3: Психоактивные и природные звуковые композиции */}
          <div>
            <div className="popover-section-caption" style={{ padding: '0 2px 5px' }}>
              Психоактивные и природные композиции
            </div>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 3,
                maxHeight: 156,
                overflowY: 'auto',
                paddingRight: 2,
              }}
            >
              {compositionPresets.map((preset) => {
                const isSelected = !state.isCustomMix && state.activePresetId === preset.id;
                const presetModeColor =
                  COGNITIVE_ATTENTION_MODES[preset.recommendedMode].accentColor;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-sound-preset={preset.id}
                    onClick={() => selectSoundCompositionPreset(preset.id, { autoPlay: true })}
                    title={preset.description}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '6px 8px',
                      borderRadius: 8,
                      border: `1px solid ${
                        isSelected ? `${presetModeColor}66` : 'transparent'
                      }`,
                      background: isSelected ? 'var(--surface-muted)' : 'transparent',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 7,
                        minWidth: 0,
                      }}
                    >
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: '50%',
                          background: presetModeColor,
                          flexShrink: 0,
                        }}
                      />
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: isSelected ? 700 : 500,
                          color: 'var(--text-primary)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {preset.title}
                      </span>
                    </span>

                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        flexShrink: 0,
                      }}
                    >
                      <span
                        className="badge"
                        style={{
                          fontSize: 10,
                          padding: '1px 6px',
                        }}
                      >
                        {preset.badge}
                      </span>
                      {isSelected && <Check size={12} color={presetModeColor} />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="dropdown-divider" style={{ margin: 0 }} />

          {/* Секция 4: Сворачиваемый 4-канальный микшер и тембр */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
              }}
            >
              <button
                type="button"
                onClick={() => setAttentionMixerExpanded(!state.mixerExpanded)}
                aria-expanded={state.mixerExpanded}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: '2px 2px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: 'var(--text-secondary)',
                }}
              >
                {state.mixerExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <Sliders size={12} />
                <span>Микшер слоёв и тембр</span>
                {state.isCustomMix && (
                  <span className="badge" style={{ fontSize: 9.5 }}>
                    Свой микс
                  </span>
                )}
              </button>

              {state.isCustomMix && (
                <button
                  type="button"
                  className="popup-chip"
                  style={{ fontSize: 10.5, padding: '2px 7px' }}
                  onClick={() => resetMixToActivePreset()}
                  title="Вернуть баланс слоёв выбранной композиции"
                >
                  <RotateCcw size={11} />
                  <span>Сброс</span>
                </button>
              )}
            </div>

            {state.mixerExpanded && (
              <div
                style={{
                  marginTop: 8,
                  padding: '9px 10px',
                  borderRadius: 9,
                  background: 'var(--surface-muted)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 9,
                }}
              >
                {/* Канал 1: Спектральный шум */}
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 11,
                      marginBottom: 4,
                    }}
                  >
                    <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                      Спектральный шум
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {Math.round(state.mix.noiseLevel * 100)}%
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 4, marginBottom: 5 }}>
                    {NOISE_COLOR_LABELS.map((nc) => (
                      <button
                        key={nc.id}
                        type="button"
                        className={`popup-chip ${state.mix.noiseColor === nc.id ? 'active' : ''}`}
                        style={{ flex: 1, fontSize: 10.5, padding: '2px 5px' }}
                        title={nc.hint}
                        onClick={() => updateAttentionLayerMix({ noiseColor: nc.id })}
                      >
                        {nc.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    aria-label="Уровень спектрального шума"
                    min={0}
                    max={100}
                    value={Math.round(state.mix.noiseLevel * 100)}
                    onChange={(e) =>
                      updateAttentionLayerMix({
                        noiseLevel: Number.parseInt(e.target.value, 10) / 100,
                      })
                    }
                    style={{ width: '100%', accentColor: activeModeMeta.accentColor }}
                  />
                </div>

                {/* Канал 2: Дождь и листва */}
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 11,
                      marginBottom: 2,
                    }}
                  >
                    <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                      Дождь и дыхание листвы
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {Math.round(state.mix.rainCanopyLevel * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Уровень дождя и листвы"
                    min={0}
                    max={100}
                    value={Math.round(state.mix.rainCanopyLevel * 100)}
                    onChange={(e) =>
                      updateAttentionLayerMix({
                        rainCanopyLevel: Number.parseInt(e.target.value, 10) / 100,
                      })
                    }
                    style={{ width: '100%', accentColor: activeModeMeta.accentColor }}
                  />
                </div>

                {/* Канал 3: Консонансный гармонический дрон */}
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 11,
                      marginBottom: 2,
                    }}
                  >
                    <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                      Гармонический дрон ({Math.round(state.mix.carrierHz)} Гц)
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {Math.round(state.mix.harmonicPadLevel * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Уровень гармонического дрона"
                    min={0}
                    max={100}
                    value={Math.round(state.mix.harmonicPadLevel * 100)}
                    onChange={(e) =>
                      updateAttentionLayerMix({
                        harmonicPadLevel: Number.parseInt(e.target.value, 10) / 100,
                      })
                    }
                    style={{ width: '100%', accentColor: activeModeMeta.accentColor }}
                  />
                </div>

                {/* Канал 4: Нейро-ритм (Бинауральный / Изохронный) */}
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 11,
                      marginBottom: 4,
                    }}
                  >
                    <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                      Нейро-ритм ({activePulseMeta.shortLabel})
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {Math.round(state.mix.pulseLevel * 100)}%
                    </span>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 4,
                      marginBottom: 5,
                    }}
                  >
                    {PULSE_BANDS_ORDER.map((bandId) => {
                      const bm = PULSE_BAND_META[bandId];
                      return (
                        <button
                          key={bandId}
                          type="button"
                          className={`popup-chip ${state.mix.pulseBand === bandId ? 'active' : ''}`}
                          style={{ fontSize: 10, padding: '2px 6px' }}
                          title={bm.cognitiveStateHint}
                          onClick={() => updateAttentionLayerMix({ pulseBand: bandId })}
                        >
                          {bm.shortLabel}
                        </button>
                      );
                    })}
                  </div>

                  <input
                    type="range"
                    aria-label="Уровень нейро-ритма"
                    min={0}
                    max={100}
                    value={Math.round(state.mix.pulseLevel * 100)}
                    onChange={(e) =>
                      updateAttentionLayerMix({
                        pulseLevel: Number.parseInt(e.target.value, 10) / 100,
                      })
                    }
                    style={{ width: '100%', accentColor: activeModeMeta.accentColor }}
                  />

                  <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                    <button
                      type="button"
                      className={`popup-chip ${state.deliveryMode === 'binaural' ? 'active' : ''}`}
                      style={{ flex: 1, fontSize: 10.5, padding: '3px 6px' }}
                      onClick={() => setEntrainmentDeliveryMode('binaural')}
                      title="Бинауральное разведение частот для левого и правого уха (рекомендуется в наушниках)"
                    >
                      <Headphones size={11} />
                      <span>Наушники (Бинаурал)</span>
                    </button>
                    <button
                      type="button"
                      className={`popup-chip ${
                        state.deliveryMode === 'isochronic' ? 'active' : ''
                      }`}
                      style={{ flex: 1, fontSize: 10.5, padding: '3px 6px' }}
                      onClick={() => setEntrainmentDeliveryMode('isochronic')}
                      title="Мягкая изохронная амплитудная пульсация (работает и на динамиках ноутбука)"
                    >
                      <Volume2 size={11} />
                      <span>Динамики (Пульс)</span>
                    </button>
                  </div>
                </div>

                {/* Мягкость спектра (ФНЧ Тембр) */}
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 11,
                      marginBottom: 2,
                    }}
                  >
                    <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                      Мягкость тембра (срез {cutoffLabel})
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {Math.round(state.mix.toneWarmth * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Мягкость тембра"
                    min={0}
                    max={100}
                    value={Math.round(state.mix.toneWarmth * 100)}
                    onChange={(e) =>
                      updateAttentionLayerMix({
                        toneWarmth: Number.parseInt(e.target.value, 10) / 100,
                      })
                    }
                    style={{ width: '100%', accentColor: activeModeMeta.accentColor }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="dropdown-divider" style={{ margin: 0 }} />

          {/* Секция 5: Таймер цикла внимания и авто-адаптация к поверхности карты */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
              }}
            >
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Clock size={12} />
                <span>Цикл{countdownText ? ` (${countdownText})` : ''}:</span>
              </span>
              <div style={{ display: 'inline-flex', gap: 3 }}>
                {TIMER_OPTIONS.map((opt) => (
                  <button
                    key={opt.minutes}
                    type="button"
                    className={`popup-chip ${
                      state.timerDurationMinutes === opt.minutes ? 'active' : ''
                    }`}
                    style={{ fontSize: 10.5, padding: '2px 7px' }}
                    onClick={() => setFocusTimerDuration(opt.minutes)}
                    title={
                      opt.minutes === 0
                        ? 'Непрерывное звучание без таймера'
                        : `Мягкое завершение цикла с колокольчиком через ${opt.minutes} мин`
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              className={`popup-chip ${state.autoAdaptToViewMode ? 'active' : ''}`}
              onClick={() => setAutoAdaptToViewMode(!state.autoAdaptToViewMode)}
              aria-pressed={state.autoAdaptToViewMode}
              title="Автоматически переключать когнитивный режим (звук и оптику Spotlight) при смене поверхности: Органика → Фокус, Speed → Синтез, Пузыри → Поиск, Радиус → Творчество"
              style={{
                justifyContent: 'space-between',
                width: '100%',
                padding: '5px 9px',
                fontSize: 11,
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={12} color={activeModeMeta.accentColor} />
                <span>Авто-режим при смене вида карты</span>
              </span>
              <span style={{ fontWeight: 700, opacity: 0.85 }}>
                {state.autoAdaptToViewMode ? 'Вкл' : 'Выкл'}
              </span>
            </button>

            <button
              type="button"
              data-testid="attention-deep-flow-zen-btn"
              className={`popup-chip ${deepFlowZenActive ? 'active' : ''}`}
              onClick={handleToggleDeepFlowZen}
              title="Единый кокон глубокого погружения: включает визуальный луч Spotlight, психоакустику и автоскрытие шапки (Дзен)"
              style={{
                justifyContent: 'space-between',
                width: '100%',
                padding: '6px 9px',
                fontSize: 11,
                borderColor: deepFlowZenActive ? activeModeMeta.accentColor : undefined,
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Headphones size={12} color={activeModeMeta.accentColor} />
                <span>Глубокий поток (Оптика + Звук + Дзен)</span>
              </span>
              <span style={{ fontWeight: 700, opacity: 0.9 }}>
                {deepFlowZenActive ? 'Активен' : 'Войти'}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Компактный чип звуковой среды в нижней панели режима «Пузыри» (Fast Capture),
 * позволяющий одним кликом включить акустический поток во время скоростного мозгового штурма.
 */
export const AttentionFastCaptureDockChip: React.FC = () => {
  const state = useAttentionSoundscapeState();
  const modeMeta = COGNITIVE_ATTENTION_MODES[state.activeMode];

  return (
    <button
      type="button"
      className={`popup-chip ${state.isPlaying ? 'active' : ''}`}
      onClick={() => {
        if (state.isPlaying) {
          pauseAttentionSoundscape();
        } else if (state.autoAdaptToViewMode) {
          selectCognitiveAttentionMode('divergent', { autoPlay: true });
        } else {
          startAttentionSoundscape();
        }
      }}
      title={
        state.isPlaying
          ? `Звуковая среда: ${modeMeta.label} (нажмите для паузы)`
          : 'Включить звуковую среду внимания для потока идей'
      }
      style={
        state.isPlaying
          ? {
              borderColor: modeMeta.accentColor,
            }
          : undefined
      }
    >
      <AttentionWaveGlyph
        size={13}
        active={state.isPlaying}
        accentColor={modeMeta.accentColor}
      />
      <span>{state.isPlaying ? `Звук: ${modeMeta.shortLabel}` : 'Звук потока'}</span>
    </button>
  );
};

const shoreNames = { rhythm: 'Накат', rest: 'Отлив', score: 'Партитура' };
export function AttentionHomeControl({
  shorePhase,
}: {
  shorePhase: keyof typeof shoreNames | null;
}) {
  const { t } = useLanguage();
  const state = useAttentionSoundscapeState();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  const [sea, setSea] = useState(false);
  const startedHere = useRef(false);
  const [unavailable, setUnavailable] = useState(false);
  const phase = sea ? shorePhase : null;
  const title = phase
    ? shoreNames[phase]
    : state.isCustomMix
      ? 'Мой микс'
      : findSoundCompositionPreset(state.activePresetId).title;

  function leaveSea() {
    if (startedHere.current && attentionSoundscapeStore.state.isPlaying) pauseAttentionSoundscape();
    startedHere.current = false;
    getActiveSoundscapeEngine().setShore(null);
  }

  useEffect(() => () => leaveSea(), []);
  useEffect(() => {
    if (!shorePhase && sea) {
      leaveSea();
      setSea(false);
    } else if (phase && state.isPlaying) {
      getActiveSoundscapeEngine().setShore(phase);
    }
  }, [phase, shorePhase, sea, state.isPlaying]);

  function listenToSea() {
    const engine = getActiveSoundscapeEngine();
    if (!engine.isSupported()) {
      setUnavailable(true);
      return;
    }
    if (!sea) startedHere.current = !state.isPlaying;
    engine.setShore(shorePhase, !state.isPlaying);
    if (!state.isPlaying) startAttentionSoundscape();
    setSea(true);
  }
  const play = () => {
    if (!state.isPlaying && shorePhase) listenToSea();
    else toggleAttentionSoundscape();
  };
  return (
    <div
      className="thought-audio"
      ref={wrap}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.preventDefault();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      {unavailable && <span role="alert">{t('Звук недоступен')}</span>}
      {shorePhase && state.isPlaying && !sea && (
        <button onClick={listenToSea}>{t('Послушать море')}</button>
      )}
      <button
        aria-label={
          state.isPlaying ? t('Остановить звук') : shorePhase ? t('Послушать море') : t('Включить звук')
        }
        onClick={play}
      >
        {state.isPlaying ? <Pause /> : <Play />}
        {shorePhase && !state.isPlaying && t('Слушать')}
      </button>
      <button ref={trigger} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Headphones />
        {shorePhase && (sea || !state.isPlaying)
          ? t('Море') + ' · ' + t(shoreNames[shorePhase])
          : state.isPlaying
            ? t(title)
            : t('Звуки')}
        <ChevronDown />
      </button>
      {open && (
        <div className="thought-mix" role="group" aria-label={t('Звуковая среда')}>
          {shorePhase && (
            <button aria-pressed={sea} onClick={listenToSea}>
              {t('Слушать море')} · {t(shoreNames[shorePhase])}
            </button>
          )}
          {COGNITIVE_MODES_ORDER.map((id) => {
            const mode = COGNITIVE_ATTENTION_MODES[id];
            return (
              <button
                key={id}
                aria-pressed={
                  !sea && !state.isCustomMix && state.activePresetId === mode.defaultPresetId
                }
                onClick={() => {
                  startedHere.current = false;
                  setSea(false);
                  getActiveSoundscapeEngine().setShore(null);
                  selectSoundCompositionPreset(mode.defaultPresetId, {
                    syncCognitiveMode: false,
                    autoPlay: true,
                  });
                }}
              >
                {t(findSoundCompositionPreset(mode.defaultPresetId).title)}
              </button>
            );
          })}
          <label>
            <Volume2 />
            <input
              aria-label={t('Громкость')}
              type="range"
              min="0"
              max="1"
              step=".01"
              value={state.masterVolume}
              onChange={(e) => setAttentionMasterVolume(Number(e.target.value))}
            />
          </label>
          <button onClick={play}>
            {state.isPlaying ? t('Пауза') : t('Слушать')} ·{' '}
            {shorePhase && !state.isPlaying ? t(shoreNames[shorePhase]) : t(title)}
          </button>
        </div>
      )}
    </div>
  );
}
