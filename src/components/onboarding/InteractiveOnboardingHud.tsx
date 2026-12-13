// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import {
  Check,
  ChevronDown,
  Compass,
  GraduationCap,
  Minimize2,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  usePluginCatalog,
  useRegisteredOnboardingTracks,
  useResolvedCanvasAttentionMask,
} from '../../core/plugins/registry';
import type {
  CollabSessionSnapshot,
  OnboardingBaselineSnapshot,
  OnboardingBeaconTarget,
  OnboardingTrackContribution,
} from '../../core/plugins/types';
import { isComfortErgonomicMode, useAppSettings } from '../../core/store/appSettingsStore';
import { useCoThinkingStudioState } from '../../core/store/coThinkingStudioStore';
import type { EditorController } from '../../core/store/editorStore';
import {
  ARCHIVE_MIGRATION_TRACK_ID,
  CORE_BASICS_TRACK_ID,
  CORE_ONBOARDING_TRACKS,
  SPATIAL_SUPERPOWERS_TRACK_ID,
  captureOnboardingBaseline,
  completeOnboardingStep,
  dismissActiveOnboardingTrack,
  playGentleOnboardingStepChime,
  setOnboardingHudMinimized,
  startOnboardingTrack,
  toggleOnboardingSoundChime,
  useOnboardingSignalTick,
  useOnboardingState,
} from '../../core/store/onboardingStore';

export interface InteractiveOnboardingHudProps {
  editor: EditorController;
  hasOpenedSplitPreview: boolean;
  collabSnapshot?: CollabSessionSnapshot | null;
  onActiveBeaconChange?: (beacon: OnboardingBeaconTarget | null) => void;
}

export const InteractiveOnboardingHud: React.FC<InteractiveOnboardingHudProps> = ({
  editor,
  hasOpenedSplitPreview,
  collabSnapshot,
  onActiveBeaconChange,
}) => {
  const onboarding = useOnboardingState();
  const signalTick = useOnboardingSignalTick();
  const studioState = useCoThinkingStudioState();
  const appSettings = useAppSettings();
  const comfortMode = isComfortErgonomicMode(appSettings);
  const pluginTracks = useRegisteredOnboardingTracks();
  const pluginCatalog = usePluginCatalog();

  const doc = useStore(editor.store, (s) => s.doc);
  const editingNodeId = useStore(editor.store, (s) => s.editingNodeId);
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const pastHistory = useStore(editor.store, (s) => s.past);
  const viewMode = doc.settings.viewMode ?? 'organic';

  const attentionMask = useResolvedCanvasAttentionMask({
    doc,
    selectedNodeIds,
    hoveredNodeId: null,
    editingNodeId,
    viewMode,
    captureTargetId: null,
  });
  const activeAttentionSpotlight = Boolean(attentionMask);

  const enabledPluginIds = useMemo(() => {
    const set = new Set<string>();
    for (const entry of pluginCatalog) {
      if (entry.enabled) set.add(entry.plugin.id);
    }
    return set;
  }, [pluginCatalog]);

  const allTracks = useMemo<OnboardingTrackContribution[]>(() => {
    const merged = [...CORE_ONBOARDING_TRACKS, ...pluginTracks];
    return merged.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
  }, [pluginTracks]);

  const activeTrack = useMemo(
    () => allTracks.find((t) => t.id === onboarding.activeTrackId) ?? null,
    [allTracks, onboarding.activeTrackId],
  );

  const effectiveSteps = useMemo(() => {
    if (!activeTrack) return [];
    return activeTrack.steps.filter(
      (step) => !step.requiredPluginId || enabledPluginIds.has(step.requiredPluginId),
    );
  }, [activeTrack, enabledPluginIds]);

  const completedIds = useMemo(
    () =>
      activeTrack
        ? new Set(onboarding.completedStepIdsByTrack[activeTrack.id] ?? [])
        : new Set<string>(),
    [activeTrack, onboarding.completedStepIdsByTrack],
  );

  const currentStep = useMemo(
    () => effectiveSteps.find((s) => !completedIds.has(s.id)) ?? null,
    [effectiveSteps, completedIds],
  );

  const cleanUpTick = useMemo(
    () =>
      pastHistory.filter(
        (h) =>
          h.label.toLowerCase().includes('выравнивание') ||
          h.label.toLowerCase().includes('clean up'),
      ).length,
    [pastHistory],
  );

  const baselineRef = useRef<{
    key: string;
    snapshot: OnboardingBaselineSnapshot;
  } | null>(null);
  const visitedViewsRef = useRef<{ key: string; modes: Set<typeof viewMode> }>({
    key: '',
    modes: new Set([viewMode]),
  });

  const sessionKey = `${doc.id}::${activeTrack?.id ?? 'none'}`;
  if (!baselineRef.current || baselineRef.current.key !== sessionKey) {
    baselineRef.current = {
      key: sessionKey,
      snapshot: captureOnboardingBaseline(doc, cleanUpTick, collabSnapshot),
    };
    visitedViewsRef.current = {
      key: sessionKey,
      modes: new Set([viewMode]),
    };
  }
  visitedViewsRef.current.modes.add(viewMode);

  useEffect(() => {
    return editor.store.subscribe(() => {
      const m = editor.store.state.doc.settings.viewMode ?? 'organic';
      visitedViewsRef.current.modes.add(m);
    });
  }, [editor]);

  const [celebratingTitle, setCelebratingTitle] = useState<string | null>(null);
  const [trackPickerOpen, setTrackPickerOpen] = useState(false);

  // Реактивная проверка завершения текущего шага от живого действия пользователя на холсте
  useEffect(() => {
    void studioState;
    if (!activeTrack || !currentStep || !baselineRef.current) return;
    const done = currentStep.isCompleted({
      doc,
      baseline: baselineRef.current.snapshot,
      editingNodeId,
      selectedNodeId,
      hasOpenedSplitPreview,
      visitedViewModes: visitedViewsRef.current.modes,
      cleanUpTick,
      activeAttentionSpotlight,
      collabSnapshot,
      signalTick,
    });
    if (!done) return;

    const allStepIds = effectiveSteps.map((s) => s.id);
    if (onboarding.soundChimeEnabled) {
      playGentleOnboardingStepChime();
    }
    setCelebratingTitle(currentStep.title);
    completeOnboardingStep(activeTrack.id, currentStep.id, allStepIds);

    // Обновляем базовый снимок под следующий шаг, чтобы приращения считались честно и последовательно
    baselineRef.current = {
      key: sessionKey,
      snapshot: captureOnboardingBaseline(doc, cleanUpTick, collabSnapshot),
    };

    const timer = window.setTimeout(() => {
      setCelebratingTitle(null);
    }, 620);
    return () => window.clearTimeout(timer);
  }, [
    activeAttentionSpotlight,
    activeTrack,
    cleanUpTick,
    collabSnapshot,
    currentStep,
    doc,
    editingNodeId,
    effectiveSteps,
    hasOpenedSplitPreview,
    onboarding.soundChimeEnabled,
    selectedNodeId,
    sessionKey,
    signalTick,
    studioState,
  ]);

  const activeBeacon: OnboardingBeaconTarget | null =
    activeTrack && !onboarding.hudMinimized && currentStep?.beacon ? currentStep.beacon : null;

  useEffect(() => {
    onActiveBeaconChange?.(activeBeacon);
    return () => {
      onActiveBeaconChange?.(null);
    };
  }, [activeBeacon, onActiveBeaconChange]);

  if (!activeTrack) return null;

  const doneCount = effectiveSteps.filter((s) => completedIds.has(s.id)).length;
  const totalCount = effectiveSteps.length;
  const isTrackFinished = totalCount > 0 && doneCount >= totalCount;

  const handleFocusStepTarget = () => {
    if (!currentStep) return;
    const beacon = currentStep.beacon;
    let focusNodeId: string | null = null;

    if (beacon === 'central-node' || beacon === 'gizmo-add-organic') {
      focusNodeId = doc.rootIds[0] ?? null;
    } else if (beacon === 'gizmo-fold' || beacon === 'gizmo-rotate') {
      const parentCandidate =
        Object.values(doc.nodes).find(
          (n) => n.kind !== 'central' && !n.collapsed && n.childrenIds.length > 0,
        ) ??
        Object.values(doc.nodes).find((n) => n.childrenIds.length > 0) ??
        null;
      focusNodeId = parentCandidate?.id ?? doc.rootIds[0] ?? null;
    } else if (beacon === 'gizmo-menu') {
      const branchCandidate =
        Object.values(doc.nodes).find((n) => n.kind !== 'central') ??
        (doc.rootIds[0] ? doc.nodes[doc.rootIds[0]] : undefined);
      focusNodeId = branchCandidate?.id ?? null;
    }

    if (focusNodeId && doc.nodes[focusNodeId]) {
      if ((doc.settings.viewMode ?? 'organic') === 'radial' || doc.settings.viewMode === 'capture') {
        editor.setViewMode('organic');
      }
      editor.selectNode(focusNodeId);
      const target = doc.nodes[focusNodeId]!;
      const z = doc.viewport.zoom || 1;
      if (typeof window !== 'undefined' && window.innerWidth > 0) {
        editor.setViewport({
          x: Math.round(window.innerWidth / 2 - target.geometry.x * z),
          y: Math.round(window.innerHeight / 2 - target.geometry.y * z),
          zoom: z,
        });
      }
    }
  };

  if (onboarding.hudMinimized) {
    return (
      <div className="onboarding-hud-minimized-wrap" data-testid="onboarding-hud-minimized">
        <button
          type="button"
          className="floating-panel onboarding-hud-pill"
          onClick={() => setOnboardingHudMinimized(false)}
          title="Развернуть карточку живой практики"
        >
          <GraduationCap size={15} style={{ color: 'var(--accent)' }} />
          <span>
            {activeTrack.emoji} Практика {doneCount}/{totalCount}
          </span>
        </button>
      </div>
    );
  }

  const nextSuperpowersAvailable =
    activeTrack.id === CORE_BASICS_TRACK_ID &&
    !onboarding.completedTrackIds.includes(SPATIAL_SUPERPOWERS_TRACK_ID);

  const nextRecommendedTrack = nextSuperpowersAvailable
    ? (allTracks.find((t) => t.id === SPATIAL_SUPERPOWERS_TRACK_ID) ?? null)
    : (allTracks.find(
        (t) =>
          t.id !== activeTrack.id &&
          t.id !== ARCHIVE_MIGRATION_TRACK_ID &&
          (t.order ?? 100) > (activeTrack.order ?? 100) &&
          !onboarding.completedTrackIds.includes(t.id),
      ) ?? null);

  return (
    <aside
      className={`floating-panel onboarding-hud-card ${comfortMode ? 'is-comfort' : ''}`}
      data-testid="interactive-onboarding-hud"
      aria-live="polite"
      aria-label="Интерактивное обучение на живом холсте"
    >
      <div className="onboarding-hud-header">
        <div style={{ position: 'relative', minWidth: 0, flex: 1 }}>
          <button
            type="button"
            data-testid="onboarding-track-switcher"
            className="onboarding-track-picker-btn"
            onClick={() => setTrackPickerOpen((v) => !v)}
            title="Переключить трек интерактивного обучения"
          >
            <span>{activeTrack.emoji}</span>
            <span className="onboarding-track-name">{activeTrack.title}</span>
            <ChevronDown size={13} style={{ opacity: 0.65, flexShrink: 0 }} />
          </button>

          {trackPickerOpen && (
            <div className="floating-panel dropdown-menu onboarding-track-dropdown">
              <div className="dropdown-section-caption">Треки живой практики</div>
              {allTracks.map((tr) => {
                const isDone = onboarding.completedTrackIds.includes(tr.id);
                const isCurrent = tr.id === activeTrack.id;
                return (
                  <button
                    key={tr.id}
                    type="button"
                    data-onboarding-track-option={tr.id}
                    className="dropdown-item"
                    onClick={() => {
                      setTrackPickerOpen(false);
                      startOnboardingTrack(tr.id, { resetTrackSteps: true });
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 7,
                        fontWeight: isCurrent ? 700 : 500,
                      }}
                    >
                      <span>{tr.emoji}</span>
                      <span>{tr.title}</span>
                    </span>
                    <span className="badge">{isDone ? '✓' : tr.estimatedDurationLabel}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="onboarding-hud-top-actions">
          <button
            type="button"
            className="icon-btn"
            style={{ width: 26, height: 26 }}
            onClick={() => toggleOnboardingSoundChime()}
            title={
              onboarding.soundChimeEnabled
                ? 'Выключить мягкий звуковой сигнал шага'
                : 'Включить мягкий звуковой сигнал при выполнении шага'
            }
            aria-label="Звуковой отклик шагов"
          >
            {onboarding.soundChimeEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 26, height: 26 }}
            onClick={() => setOnboardingHudMinimized(true)}
            title="Свернуть в компактную пилюлю"
            aria-label="Свернуть обучение"
          >
            <Minimize2 size={13} />
          </button>
          <button
            type="button"
            data-testid="onboarding-dismiss-btn"
            className="icon-btn"
            style={{ width: 26, height: 26 }}
            onClick={() => dismissActiveOnboardingTrack()}
            title="Закрыть интерактивное обучение (можно запустить снова через Alt+G или Настройки)"
            aria-label="Закрыть интерактивное обучение"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Полоса прогресса шагов */}
      <div className="onboarding-progress-row">
        <div className="onboarding-progress-dots" role="progressbar" aria-valuenow={doneCount} aria-valuemax={totalCount}>
          {effectiveSteps.map((step) => {
            const done = completedIds.has(step.id);
            const active = currentStep?.id === step.id;
            return (
              <span
                key={step.id}
                className={`onboarding-progress-segment ${
                  done ? 'is-done' : active ? 'is-active' : ''
                }`}
              />
            );
          })}
        </div>
        <span className="onboarding-progress-counter">
          {doneCount}/{totalCount}
        </span>
      </div>

      {celebratingTitle && (
        <div className="onboarding-step-celebrate" data-testid="onboarding-step-celebrate">
          <Check size={14} strokeWidth={2.8} />
          <span>Готово: {celebratingTitle}</span>
        </div>
      )}

      {isTrackFinished ? (
        <div className="onboarding-finish-body" data-testid="onboarding-track-completed">
          <div className="onboarding-step-title">🎉 Отлично! Руки запомнили ритм сада</div>
          <div className="onboarding-step-desc">
            {nextSuperpowersAvailable
              ? 'Базовые движения освоены. Хотите за полторы минуты попробовать уникальные суперсилы (листки, вращение крон ↺, связи и Split-Screen)?'
              : nextRecommendedTrack
                ? `Все шаги выполнены! Следующий живой практикум: «${nextRecommendedTrack.emoji} ${nextRecommendedTrack.title}» (${nextRecommendedTrack.estimatedDurationLabel}).`
                : 'Все шаги этого трека выполнены. Продолжайте выращивать свою карту или откройте каталог жизненных рецептов по Alt + G.'}
          </div>
          <div className="onboarding-hud-footer">
            <button
              type="button"
              className="btn"
              style={{ height: 30, fontSize: 12, padding: '0 10px' }}
              onClick={() => dismissActiveOnboardingTrack()}
            >
              Завершить
            </button>
            {nextRecommendedTrack && (
              <button
                type="button"
                data-testid={
                  nextSuperpowersAvailable
                    ? 'onboarding-start-superpowers-btn'
                    : 'onboarding-next-track-btn'
                }
                data-next-track-id={nextRecommendedTrack.id}
                className="btn btn-primary"
                style={{ height: 30, fontSize: 12, padding: '0 12px' }}
                onClick={() =>
                  startOnboardingTrack(nextRecommendedTrack.id, { resetTrackSteps: true })
                }
              >
                <Sparkles size={13} />
                <span>
                  {nextSuperpowersAvailable
                    ? 'Суперсилы (90 сек) →'
                    : `${nextRecommendedTrack.emoji} Далее (${nextRecommendedTrack.estimatedDurationLabel}) →`}
                </span>
              </button>
            )}
          </div>
        </div>
      ) : (
        currentStep && (
          <div className="onboarding-step-body">
            <div className="onboarding-step-title" data-testid="onboarding-current-step-title">
              {currentStep.title}
            </div>
            <div className="onboarding-step-desc" data-testid="onboarding-current-step-desc">
              {comfortMode && currentStep.comfortInstruction
                ? currentStep.comfortInstruction
                : currentStep.instruction}
            </div>

            <div className="onboarding-hud-footer">
              {currentStep.beacon ? (
                <button
                  type="button"
                  data-testid="onboarding-show-where-btn"
                  className="btn btn-ghost"
                  style={{ height: 28, fontSize: 11.5, padding: '0 8px' }}
                  onClick={handleFocusStepTarget}
                >
                  <Compass size={13} />
                  <span>Показать где</span>
                </button>
              ) : (
                <span />
              )}

              <button
                type="button"
                data-testid="onboarding-skip-step-btn"
                className="btn btn-ghost"
                style={{ height: 28, fontSize: 11.5, padding: '0 8px' }}
                onClick={() => {
                  const allStepIds = effectiveSteps.map((s) => s.id);
                  completeOnboardingStep(activeTrack.id, currentStep.id, allStepIds);
                  baselineRef.current = {
                    key: sessionKey,
                    snapshot: captureOnboardingBaseline(doc, cleanUpTick, collabSnapshot),
                  };
                }}
                title="Пропустить этот жест и перейти к следующему"
              >
                <span>Пропустить шаг</span>
                <SkipForward size={12} />
              </button>
            </div>
          </div>
        )
      )}
    </aside>
  );
};
