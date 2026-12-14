// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import { Store } from '@tanstack/store';
import type { WorkspaceViewMode } from '../../core/model/types';
import { pluginRegistryStore } from '../../core/plugins/registry';
import { AttentionSoundscapeAudioEngine } from './soundscapeEngine';
import {
  COGNITIVE_ATTENTION_MODES,
  VIEW_MODE_TO_COGNITIVE_MODE,
  clamp01,
  findSoundCompositionPreset,
  sanitizeLayerMix,
} from './soundscapePresets';
import type {
  AttentionSoundscapeState,
  CognitiveAttentionModeId,
  EntrainmentDeliveryMode,
  FocusTimerDurationMinutes,
  SoundscapeLayerMix,
  SpotlightSubtreeScope,
  SpotlightTargetMode,
} from './soundscapeTypes';

export const ATTENTION_SOUNDSCAPES_PLUGIN_ID = 'attention-soundscapes';
const STORAGE_KEY = 'mindmapix:attentionSoundscapes:v1';

const VALID_TIMER_DURATIONS = new Set<FocusTimerDurationMinutes>([0, 15, 25, 45, 90]);

interface PersistedSoundscapePrefs {
  activeMode?: CognitiveAttentionModeId;
  activePresetId?: string;
  isCustomMix?: boolean;
  masterVolume?: number;
  deliveryMode?: EntrainmentDeliveryMode;
  mix?: Partial<SoundscapeLayerMix>;
  autoAdaptToViewMode?: boolean;
  timerDurationMinutes?: FocusTimerDurationMinutes;
  mixerExpanded?: boolean;
  spotlightTargetMode?: SpotlightTargetMode;
  spotlightScope?: SpotlightSubtreeScope;
  spotlightIntensity?: number;
  hoverPeekEnabled?: boolean;
  coupleSpotlightWithAudio?: boolean;
}

function buildDefaultState(): AttentionSoundscapeState {
  const defaultMode: CognitiveAttentionModeId = 'focused';
  const defaultPreset = findSoundCompositionPreset(
    COGNITIVE_ATTENTION_MODES[defaultMode].defaultPresetId,
  );
  return {
    isPlaying: false,
    activeMode: defaultMode,
    activePresetId: defaultPreset.id,
    isCustomMix: false,
    masterVolume: 0.45,
    deliveryMode: 'binaural',
    mix: { ...defaultPreset.mix },
    autoAdaptToViewMode: false,
    timerDurationMinutes: 0,
    timerEndsAtMs: null,
    timerRemainingSeconds: null,
    mixerExpanded: false,
    spotlightEnabled: false,
    spotlightTargetMode: 'hybrid',
    spotlightScope: 'subtree',
    spotlightIntensity: 0.75,
    hoverPeekEnabled: true,
    coupleSpotlightWithAudio: false,
  };
}

function sanitizeIntensity(raw: unknown, fallback = 0.75): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.max(0.2, Math.min(1, n)) * 100) / 100;
}

function loadInitialSoundscapeState(): AttentionSoundscapeState {
  const base = buildDefaultState();
  if (typeof window === 'undefined' || !window.localStorage) {
    return base;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as PersistedSoundscapePrefs;

    const activeMode: CognitiveAttentionModeId =
      parsed.activeMode && parsed.activeMode in COGNITIVE_ATTENTION_MODES
        ? parsed.activeMode
        : base.activeMode;

    const fallbackPreset = findSoundCompositionPreset(
      typeof parsed.activePresetId === 'string'
        ? parsed.activePresetId
        : COGNITIVE_ATTENTION_MODES[activeMode].defaultPresetId,
    );

    const deliveryMode: EntrainmentDeliveryMode =
      parsed.deliveryMode === 'binaural' || parsed.deliveryMode === 'isochronic'
        ? parsed.deliveryMode
        : base.deliveryMode;

    const timerMin = Number(parsed.timerDurationMinutes) as FocusTimerDurationMinutes;
    const timerDurationMinutes: FocusTimerDurationMinutes = VALID_TIMER_DURATIONS.has(timerMin)
      ? timerMin
      : 0;

    const isCustomMix = Boolean(parsed.isCustomMix);
    const mix = isCustomMix
      ? sanitizeLayerMix(parsed.mix, fallbackPreset.mix)
      : { ...fallbackPreset.mix };

    const spotlightTargetMode: SpotlightTargetMode =
      parsed.spotlightTargetMode === 'selection' ||
      parsed.spotlightTargetMode === 'hybrid' ||
      parsed.spotlightTargetMode === 'anchor'
        ? parsed.spotlightTargetMode
        : base.spotlightTargetMode;

    const spotlightScope: SpotlightSubtreeScope =
      parsed.spotlightScope === 'subtree' || parsed.spotlightScope === 'immediate'
        ? parsed.spotlightScope
        : base.spotlightScope;

    return {
      ...base,
      activeMode,
      activePresetId: fallbackPreset.id,
      isCustomMix,
      masterVolume:
        Math.round(clamp01(Number(parsed.masterVolume), base.masterVolume) * 100) / 100,
      deliveryMode,
      mix,
      autoAdaptToViewMode: Boolean(parsed.autoAdaptToViewMode),
      timerDurationMinutes,
      mixerExpanded: Boolean(parsed.mixerExpanded),
      spotlightTargetMode,
      spotlightScope,
      spotlightIntensity: sanitizeIntensity(parsed.spotlightIntensity, base.spotlightIntensity),
      hoverPeekEnabled:
        typeof parsed.hoverPeekEnabled === 'boolean'
          ? parsed.hoverPeekEnabled
          : base.hoverPeekEnabled,
      coupleSpotlightWithAudio: Boolean(parsed.coupleSpotlightWithAudio),
    };
  } catch {
    return base;
  }
}

function persistSoundscapePrefs(state: AttentionSoundscapeState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const payload: PersistedSoundscapePrefs = {
      activeMode: state.activeMode,
      activePresetId: state.activePresetId,
      isCustomMix: state.isCustomMix,
      masterVolume: state.masterVolume,
      deliveryMode: state.deliveryMode,
      mix: state.mix,
      autoAdaptToViewMode: state.autoAdaptToViewMode,
      timerDurationMinutes: state.timerDurationMinutes,
      mixerExpanded: state.mixerExpanded,
      spotlightTargetMode: state.spotlightTargetMode,
      spotlightScope: state.spotlightScope,
      spotlightIntensity: state.spotlightIntensity,
      hoverPeekEnabled: state.hoverPeekEnabled,
      coupleSpotlightWithAudio: state.coupleSpotlightWithAudio,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

export const attentionSoundscapeStore = new Store<AttentionSoundscapeState>(
  loadInitialSoundscapeState(),
);

let activeEngine = new AttentionSoundscapeAudioEngine();
let timerIntervalId: ReturnType<typeof setInterval> | null = null;

function clearCountdownInterval(): void {
  if (timerIntervalId !== null) {
    clearInterval(timerIntervalId);
    timerIntervalId = null;
  }
}

function syncAudioEngine(
  state: AttentionSoundscapeState,
  options?: { suspendDelayMs?: number },
): void {
  activeEngine.applyState({
    isPlaying: state.isPlaying,
    masterVolume: state.masterVolume,
    deliveryMode: state.deliveryMode,
    mix: state.mix,
    suspendDelayMs: options?.suspendDelayMs,
  });
}

function ensureCountdownInterval(): void {
  clearCountdownInterval();
  const cur = attentionSoundscapeStore.state;
  if (!cur.isPlaying || cur.timerEndsAtMs === null) {
    return;
  }

  timerIntervalId = setInterval(() => {
    const nowState = attentionSoundscapeStore.state;
    if (!nowState.isPlaying || nowState.timerEndsAtMs === null) {
      clearCountdownInterval();
      return;
    }
    const remaining = Math.max(0, Math.ceil((nowState.timerEndsAtMs - Date.now()) / 1000));
    if (remaining <= 0) {
      clearCountdownInterval();
      activeEngine.playGentleCompletionChime(nowState.masterVolume);
      attentionSoundscapeStore.setState((prev) => {
        const next: AttentionSoundscapeState = {
          ...prev,
          isPlaying: false,
          spotlightEnabled: prev.coupleSpotlightWithAudio ? false : prev.spotlightEnabled,
          timerEndsAtMs: null,
          timerRemainingSeconds: null,
        };
        // Даём колокольчику (2.44с) полностью дозвучать до suspend() AudioContext
        syncAudioEngine(next, { suspendDelayMs: 2650 });
        return next;
      });
    } else if (remaining !== nowState.timerRemainingSeconds) {
      attentionSoundscapeStore.setState((prev) => ({
        ...prev,
        timerRemainingSeconds: remaining,
      }));
    }
  }, 1000);
}

function commitState(
  updater: (prev: AttentionSoundscapeState) => AttentionSoundscapeState,
  options?: { persist?: boolean; syncAudio?: boolean },
): void {
  let nextSnapshot: AttentionSoundscapeState | null = null;
  attentionSoundscapeStore.setState((prev) => {
    const next = updater(prev);
    nextSnapshot = next;
    return next;
  });
  if (!nextSnapshot) return;
  if (options?.persist !== false) {
    persistSoundscapePrefs(nextSnapshot);
  }
  if (options?.syncAudio !== false) {
    syncAudioEngine(nextSnapshot);
  }
}

export function useAttentionSoundscapeState(): AttentionSoundscapeState {
  return useStore(attentionSoundscapeStore, (s) => s);
}

export function getSpotlightLensRevision(): string {
  const s = attentionSoundscapeStore.state;
  if (!s.spotlightEnabled) return 'off';
  return `${s.activeMode}:${s.spotlightTargetMode}:${s.spotlightScope}:${s.spotlightIntensity}:${s.hoverPeekEnabled ? 1 : 0}`;
}

export function startAttentionSoundscape(): void {
  commitState((prev) => {
    const resumeSec =
      prev.timerRemainingSeconds !== null && prev.timerRemainingSeconds > 0
        ? prev.timerRemainingSeconds
        : prev.timerDurationMinutes > 0
          ? prev.timerDurationMinutes * 60
          : null;
    return {
      ...prev,
      isPlaying: true,
      spotlightEnabled: prev.coupleSpotlightWithAudio ? true : prev.spotlightEnabled,
      timerRemainingSeconds: resumeSec,
      timerEndsAtMs: resumeSec !== null ? Date.now() + resumeSec * 1000 : null,
    };
  });
  ensureCountdownInterval();
}

export function pauseAttentionSoundscape(): void {
  clearCountdownInterval();
  commitState((prev) => {
    const frozenRemaining =
      prev.timerEndsAtMs !== null
        ? Math.max(0, Math.ceil((prev.timerEndsAtMs - Date.now()) / 1000))
        : prev.timerRemainingSeconds;
    return {
      ...prev,
      isPlaying: false,
      spotlightEnabled: prev.coupleSpotlightWithAudio ? false : prev.spotlightEnabled,
      timerEndsAtMs: null,
      timerRemainingSeconds:
        frozenRemaining !== null && frozenRemaining > 0 ? frozenRemaining : null,
    };
  });
}

export function toggleAttentionSoundscape(): void {
  if (attentionSoundscapeStore.state.isPlaying) {
    pauseAttentionSoundscape();
  } else {
    startAttentionSoundscape();
  }
}

export function setAttentionSpotlightEnabled(enabled: boolean): void {
  commitState(
    (prev) => ({
      ...prev,
      spotlightEnabled: Boolean(enabled),
    }),
    { syncAudio: false },
  );
}

export function toggleAttentionSpotlight(): void {
  setAttentionSpotlightEnabled(!attentionSoundscapeStore.state.spotlightEnabled);
}

export function setSpotlightTargetMode(targetMode: SpotlightTargetMode): void {
  commitState(
    (prev) => ({
      ...prev,
      spotlightTargetMode: targetMode,
    }),
    { syncAudio: false },
  );
}

export function setSpotlightScope(scope: SpotlightSubtreeScope): void {
  commitState(
    (prev) => ({
      ...prev,
      spotlightScope: scope,
    }),
    { syncAudio: false },
  );
}

export function setSpotlightIntensity(intensity: number): void {
  commitState(
    (prev) => ({
      ...prev,
      spotlightIntensity: sanitizeIntensity(intensity, prev.spotlightIntensity),
    }),
    { syncAudio: false },
  );
}

export function setHoverPeekEnabled(enabled: boolean): void {
  commitState(
    (prev) => ({
      ...prev,
      hoverPeekEnabled: Boolean(enabled),
    }),
    { syncAudio: false },
  );
}

export function setCoupleSpotlightWithAudio(enabled: boolean): void {
  const flag = Boolean(enabled);
  commitState(
    (prev) => ({
      ...prev,
      coupleSpotlightWithAudio: flag,
      spotlightEnabled: flag && prev.isPlaying ? true : prev.spotlightEnabled,
    }),
    { syncAudio: false },
  );
}

export function selectCognitiveAttentionMode(
  modeId: CognitiveAttentionModeId,
  options?: { autoPlay?: boolean },
): void {
  const modeMeta = COGNITIVE_ATTENTION_MODES[modeId];
  if (!modeMeta) return;
  const preset = findSoundCompositionPreset(modeMeta.defaultPresetId);
  const shouldPlay = options?.autoPlay ?? attentionSoundscapeStore.state.isPlaying;

  commitState((prev) => {
    const startingFresh = shouldPlay && !prev.isPlaying;
    const resumeSec = startingFresh
      ? prev.timerRemainingSeconds ??
        (prev.timerDurationMinutes > 0 ? prev.timerDurationMinutes * 60 : null)
      : prev.timerRemainingSeconds;

    return {
      ...prev,
      isPlaying: shouldPlay,
      spotlightEnabled:
        shouldPlay && prev.coupleSpotlightWithAudio ? true : prev.spotlightEnabled,
      activeMode: modeId,
      activePresetId: preset.id,
      isCustomMix: false,
      mix: { ...preset.mix },
      timerRemainingSeconds: resumeSec,
      timerEndsAtMs:
        shouldPlay && resumeSec !== null
          ? prev.timerEndsAtMs ?? Date.now() + resumeSec * 1000
          : prev.timerEndsAtMs,
    };
  });
  if (shouldPlay) {
    ensureCountdownInterval();
  }
}

export function selectSoundCompositionPreset(
  presetId: string,
  options?: { autoPlay?: boolean; syncCognitiveMode?: boolean },
): void {
  const preset = findSoundCompositionPreset(presetId);
  const shouldPlay = options?.autoPlay ?? attentionSoundscapeStore.state.isPlaying;

  commitState((prev) => {
    const startingFresh = shouldPlay && !prev.isPlaying;
    const resumeSec = startingFresh
      ? prev.timerRemainingSeconds ??
        (prev.timerDurationMinutes > 0 ? prev.timerDurationMinutes * 60 : null)
      : prev.timerRemainingSeconds;

    const nextMode =
      options?.syncCognitiveMode === false ? prev.activeMode : preset.recommendedMode;

    return {
      ...prev,
      isPlaying: shouldPlay,
      spotlightEnabled:
        shouldPlay && prev.coupleSpotlightWithAudio ? true : prev.spotlightEnabled,
      activeMode: nextMode,
      activePresetId: preset.id,
      isCustomMix: false,
      mix: { ...preset.mix },
      timerRemainingSeconds: resumeSec,
      timerEndsAtMs:
        shouldPlay && resumeSec !== null
          ? prev.timerEndsAtMs ?? Date.now() + resumeSec * 1000
          : prev.timerEndsAtMs,
    };
  });
  if (shouldPlay) {
    ensureCountdownInterval();
  }
}

export function setAttentionMasterVolume(volume: number): void {
  const safe = Math.round(clamp01(volume, 0.45) * 100) / 100;
  commitState((prev) => ({
    ...prev,
    masterVolume: safe,
  }));
}

export function updateAttentionLayerMix(patch: Partial<SoundscapeLayerMix>): void {
  commitState((prev) => ({
    ...prev,
    isCustomMix: true,
    mix: sanitizeLayerMix({ ...prev.mix, ...patch }, prev.mix),
  }));
}

export function resetMixToActivePreset(): void {
  commitState((prev) => {
    const preset = findSoundCompositionPreset(prev.activePresetId);
    return {
      ...prev,
      isCustomMix: false,
      mix: { ...preset.mix },
    };
  });
}

export function setEntrainmentDeliveryMode(deliveryMode: EntrainmentDeliveryMode): void {
  commitState((prev) => ({
    ...prev,
    deliveryMode,
  }));
}

export function setAutoAdaptToViewMode(enabled: boolean): void {
  commitState((prev) => ({
    ...prev,
    autoAdaptToViewMode: Boolean(enabled),
  }));
}

export function setAttentionMixerExpanded(expanded: boolean): void {
  commitState(
    (prev) => ({
      ...prev,
      mixerExpanded: Boolean(expanded),
    }),
    { syncAudio: false },
  );
}

export function setFocusTimerDuration(minutes: FocusTimerDurationMinutes): void {
  if (!VALID_TIMER_DURATIONS.has(minutes)) return;
  clearCountdownInterval();

  commitState(
    (prev) => {
      if (minutes === 0) {
        return {
          ...prev,
          timerDurationMinutes: 0,
          timerEndsAtMs: null,
          timerRemainingSeconds: null,
        };
      }
      const totalSeconds = minutes * 60;
      return {
        ...prev,
        timerDurationMinutes: minutes,
        timerRemainingSeconds: prev.isPlaying ? totalSeconds : null,
        timerEndsAtMs: prev.isPlaying ? Date.now() + totalSeconds * 1000 : null,
      };
    },
    { syncAudio: false },
  );

  if (attentionSoundscapeStore.state.isPlaying && minutes > 0) {
    ensureCountdownInterval();
  }
}

/**
 * Вызывается реактивно при смене представления карты (Органика / Speed / Радиус / Пузыри).
 * Меняет когнитивный режим только если пользователь включил `autoAdaptToViewMode`
 * и активна звуковая среда либо визуальный луч Spotlight (не запуская звук самопроизвольно).
 */
export function syncAttentionModeWithWorkspaceView(viewMode: WorkspaceViewMode): void {
  const cur = attentionSoundscapeStore.state;
  if (!cur.autoAdaptToViewMode || (!cur.isPlaying && !cur.spotlightEnabled)) return;
  const targetMode = VIEW_MODE_TO_COGNITIVE_MODE[viewMode] ?? 'focused';
  if (cur.activeMode === targetMode) return;
  selectCognitiveAttentionMode(targetMode, { autoPlay: cur.isPlaying });
}

export function formatFocusCountdown(totalSeconds: number | null): string | null {
  if (totalSeconds === null || totalSeconds <= 0) return null;
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getActiveSoundscapeEngine(): AttentionSoundscapeAudioEngine {
  return activeEngine;
}

export function replaceSoundscapeEngineForTests(
  nextEngine: AttentionSoundscapeAudioEngine,
): void {
  clearCountdownInterval();
  activeEngine.dispose();
  activeEngine = nextEngine;
  attentionSoundscapeStore.setState(() => buildDefaultState());
}

// Автоматическая остановка звука и визуального луча при отключении плагина в «Настройках приложения»
pluginRegistryStore.subscribe(() => {
  const disabled = pluginRegistryStore.state.disabledPluginIds.includes(
    ATTENTION_SOUNDSCAPES_PLUGIN_ID,
  );
  if (disabled) {
    if (attentionSoundscapeStore.state.isPlaying) {
      pauseAttentionSoundscape();
    }
    if (attentionSoundscapeStore.state.spotlightEnabled) {
      setAttentionSpotlightEnabled(false);
    }
  }
});
