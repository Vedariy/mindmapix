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
import { useActiveUiLexicon } from '../../core/plugins/registry';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { isComfortErgonomicMode, useAppSettings } from '../../core/store/appSettingsStore';
import { useCoThinkingStudioState } from '../../core/store/coThinkingStudioStore';
import { getFreeRootIds, getTreeVisibleNodeIds } from '../../core/model/document';
import type { MapDocument } from '../../core/model/types';
import { type EditorController, getVisibleMapPaneSize } from '../../core/store/editorStore';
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

function resolvePracticeNode(
  doc: MapDocument,
  stepId: string,
  beacon: OnboardingBeaconTarget | undefined,
  initialSelection: string | null,
) {
  const root = doc.nodes[doc.rootIds[0] ?? ''];
  const start = initialSelection ? doc.nodes[initialSelection] : undefined;
  if (beacon === 'note-format') {
    const notes = getFreeRootIds(doc).filter((id) => doc.nodes[id]?.presentation === 'sticky-note');
    return doc.nodes[start && notes.includes(start.id) ? start.id : notes.at(-1) ?? ''];
  }
  if (beacon === 'branch-sibling' || stepId === 'add-child') {
    if (start && start.parentId === root?.id) return start;
    return doc.nodes[root?.childrenIds.at(-1) ?? ''];
  }
  if (beacon === 'central-node' || beacon === 'gizmo-add-organic') return root;
  if (beacon !== 'parallel-branch' && beacon !== 'gizmo-rotate' &&
      beacon !== 'gizmo-fold' && beacon !== 'gizmo-menu') return undefined;

  const branches = getTreeVisibleNodeIds(doc).map((id) => doc.nodes[id]!)
    .filter((node) => node.parentId && !node.locked);
  const parents = branches.filter((node) => !node.collapsed && node.childrenIds.length);
  if (beacon === 'parallel-branch') {
    // A collapsed branch opens automatically when Tab adds the second child.
    return branches.find((node) => {
      const parent = doc.nodes[node.parentId!];
      return parent?.parentId && !parent.locked;
    }) ??
      branches.find((node) => node.childrenIds.length) ?? branches[0] ?? root;
  }
  if (beacon === 'gizmo-rotate' || beacon === 'gizmo-fold') {
    return parents.find((node) => node.id === start?.parentId) ??
      parents.find((node) => node.childrenIds.length >= 2) ?? parents[0];
  }
  return branches[0] ?? root;
}

export interface InteractiveOnboardingHudProps {
  editor: EditorController;
  hasOpenedSplitPreview: boolean;
  collabSnapshot?: CollabSessionSnapshot | null;
  onTargetNodeChange?: (id: string | null) => void;
  onOpenGuides?: () => void;
  onOpenHorizon?: () => void;
  splitPreviewFile?: { assetId: string; name: string };
  onActiveBeaconChange?: (beacon: OnboardingBeaconTarget | null) => void;
}

export const InteractiveOnboardingHud: React.FC<InteractiveOnboardingHudProps> = ({
  editor,
  hasOpenedSplitPreview,
  collabSnapshot,
  onTargetNodeChange,
  onOpenGuides,
  onOpenHorizon,
  splitPreviewFile,
  onActiveBeaconChange,
}) => {
  const { t, format } = useLanguage();
  const onboarding = useOnboardingState();
  const signalTick = useOnboardingSignalTick();
  const studioState = useCoThinkingStudioState();
  const appSettings = useAppSettings();
  const lex = useActiveUiLexicon();
  const comfortMode = isComfortErgonomicMode(appSettings);
  const pluginTracks = useRegisteredOnboardingTracks();
  const pluginCatalog = usePluginCatalog();

  const docId = useStore(editor.store, (s) => s.doc.id);
  const revision = useStore(editor.store, (s) => s.revision);
  const docSettings = useStore(editor.store, (s) => s.doc.settings);
  const doc = useMemo(() => editor.store.state.doc, [docId, revision, docSettings, editor]);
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
    const steps = activeTrack.steps.filter(
      (step) => !step.requiredPluginId || enabledPluginIds.has(step.requiredPluginId),
    );
    return activeTrack.id === SPATIAL_SUPERPOWERS_TRACK_ID
      ? steps.map((step, i) => ({ ...step, title: step.title.replace(/^\d+\./, `${i + 1}.`) }))
      : steps;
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
      snapshot: captureOnboardingBaseline(doc, cleanUpTick, collabSnapshot, selectedNodeId),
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
  useEffect(() => setCelebratingTitle(null), [activeTrack?.id]);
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
      splitPreviewFile,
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

    const snapshot = captureOnboardingBaseline(doc, cleanUpTick, collabSnapshot, selectedNodeId);
    // Tab can commit the sibling and open its child before React checks either step.
    if (activeTrack.id === CORE_BASICS_TRACK_ID && currentStep.id === 'add-sibling') {
      snapshot.initialNodes = baselineRef.current.snapshot.initialNodes;
    }
    baselineRef.current = { key: sessionKey, snapshot };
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
    splitPreviewFile,
    onboarding.soundChimeEnabled,
    selectedNodeId,
    sessionKey,
    signalTick,
    studioState,
  ]);

  useEffect(() => {
    if (!celebratingTitle) return;
    const timer = window.setTimeout(() => setCelebratingTitle(null), 1200);
    return () => window.clearTimeout(timer);
  }, [celebratingTitle]);

  const beacon = activeTrack && !onboarding.hudMinimized ? currentStep?.beacon : null;
  const activeBeacon: OnboardingBeaconTarget | null =
    beacon === 'capture-mode' && viewMode === 'capture' ? 'capture-voice' : beacon ?? null;

  useEffect(() => {
    onActiveBeaconChange?.(activeBeacon);
    return () => {
      onActiveBeaconChange?.(null);
    };
  }, [activeBeacon, onActiveBeaconChange]);

  const initialSelection = baselineRef.current.snapshot.initialSelectedNodeId;
  const target = useMemo(() => currentStep && activeBeacon
    ? resolvePracticeNode(doc, currentStep.id, activeBeacon, initialSelection)
    : undefined, [doc, currentStep, activeBeacon, initialSelection]);

  useEffect(() => {
    onTargetNodeChange?.(target?.id ?? null);
    return () => onTargetNodeChange?.(null);
  }, [target?.id, onTargetNodeChange]);

  useEffect(() => {
    if (!target || editingNodeId || activeTrack?.id !== SPATIAL_SUPERPOWERS_TRACK_ID) return;
    if (activeBeacon === 'parallel-branch' || activeBeacon === 'gizmo-rotate') {
      editor.ensureNodeVisible(target.id, { requireMountedCanvas: true, animate: false });
    }
  }, [editor, activeTrack?.id, activeBeacon, target?.id, editingNodeId]);

  if (!activeTrack) return null;

  const doneCount = effectiveSteps.filter((s) => completedIds.has(s.id)).length;
  const totalCount = effectiveSteps.length;
  const isTrackFinished = totalCount > 0 && doneCount >= totalCount;

  const handleFocusStepTarget = () => {
    if (activeBeacon === 'capture-mode') {
      editor.setViewMode('capture');
      return;
    }
    if (activeBeacon === 'horizon-compass') {
      onOpenHorizon?.();
      return;
    }
    if (activeBeacon === 'guides-menu') {
      onOpenGuides?.();
      return;
    }
    if (!target) return;
    if (viewMode === 'radial' || viewMode === 'capture') editor.setViewMode('organic');
    const pane = getVisibleMapPaneSize();
    editor.focusNodeInViewport(target.id, pane.width, pane.height, doc.viewport.zoom);
  };

  let instruction = comfortMode && currentStep?.comfortInstruction
    ? t(currentStep.comfortInstruction) : currentStep ? t(currentStep.instruction) : undefined;
  const ctxInstr = currentStep?.contextualInstruction?.(doc);
  if (ctxInstr) instruction = t(ctxInstr);
  const firstGuide = onboarding.firstGuideMapId === doc.id && activeTrack.id === CORE_BASICS_TRACK_ID;
  if (firstGuide && currentStep && (viewMode === 'capture' || viewMode === 'radial') &&
      currentStep.id !== 'switch-projection') {
    instruction = t('Для работы с ветками выберите «Органика» вверху или нажмите «Показать где».');
  } else if (firstGuide && currentStep?.id === 'grow-first-branch') {
    instruction = t('Нажмите оранжевый «+» у центра или Tab. Назовите ветку и нажмите Enter.');
  }
  if (activeBeacon === 'capture-mode') {
    const label = appSettings.headerUxParadigm === 'instream' ? lex.surfaceCaptureLabel : t('Пузыри');
    instruction = format(
      'Выберите «{label}» в переключателе режимов сверху (подсвечен синим — в узком окне он свёрнут в кнопку) или нажмите «Показать где». Мысли появятся в виде пузырей, а внизу откроется панель с кнопкой «Голос».',
      { label },
    );
  }
  if (activeBeacon === 'parallel-branch' && target) {
    if (!target.parentId) {
      instruction = t('Выберите центр, нажмите Tab, назовите ветку и нажмите Enter. Затем добавим к ней два подпункта.');
    } else if (target.collapsed && target.childrenIds.length) {
      instruction = t('Выберите подсвеченную ветку и нажмите Tab. Она раскроется. Назовите новый подпункт рядом с прежним и нажмите Enter.');
    } else if (target.parentId === doc.rootIds[0]) {
      instruction = t('Нажмите на подсвеченную ветку, затем Tab. Введите первый подпункт и нажмите Enter. Теперь можно добавить соседний.');
    }
  }
  if (currentStep?.id === 'open-split-screen' && appSettings.headerUxParadigm === 'instream') {
    instruction = t('Слева вверху нажмите название пространства со стрелкой ▾ → «Гайды и жизненные рецепты» (Alt+G). В карточке сценария нажмите «Шпаргалка сбоку».');
  }
  if (!firstGuide && target && (viewMode === 'radial' || viewMode === 'capture')) {
    instruction = format('Вернитесь в «Органику» кнопкой «Показать где». {instruction}', {
      instruction: instruction ?? '',
    });
  }

  if (onboarding.hudMinimized) {
    return (
      <div className="onboarding-hud-minimized-wrap" data-testid="onboarding-hud-minimized">
        <button
          type="button"
          className="floating-panel onboarding-hud-pill"
          onClick={() => setOnboardingHudMinimized(false)}
          title={t('Развернуть карточку живой практики')}
        >
          <GraduationCap size={15} style={{ color: 'var(--accent)' }} />
          <span>
            {activeTrack.emoji}{' '}
            {format('Практика {done}/{total}', { done: doneCount, total: totalCount })}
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
      data-first-guide={firstGuide || (activeTrack.id === CORE_BASICS_TRACK_ID && currentStep?.id === 'rename-center') || undefined}
      aria-live="polite"
      aria-label={t('Интерактивное обучение на живом холсте')}
    >
      <div className="onboarding-hud-header">
        <div style={{ position: 'relative', minWidth: 0, flex: 1 }}>
          <button
            type="button"
            data-testid="onboarding-track-switcher"
            className="onboarding-track-picker-btn"
            onClick={() => setTrackPickerOpen((v) => !v)}
            title={t('Переключить трек интерактивного обучения')}
          >
            <span>{activeTrack.emoji}</span>
            <span className="onboarding-track-name">
              {firstGuide ? t('Гид по продукту') : t(activeTrack.title)}
            </span>
            <ChevronDown size={13} style={{ opacity: 0.65, flexShrink: 0 }} />
          </button>

          {trackPickerOpen && (
            <div className="floating-panel dropdown-menu onboarding-track-dropdown">
              <div className="dropdown-section-caption">{t('Треки живой практики')}</div>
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
                      <span>{t(tr.title)}</span>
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
                ? t('Выключить мягкий звуковой сигнал шага')
                : t('Включить мягкий звуковой сигнал при выполнении шага')
            }
            aria-label={t('Звуковой отклик шагов')}
          >
            {onboarding.soundChimeEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 26, height: 26 }}
            onClick={() => setOnboardingHudMinimized(true)}
            title={t('Свернуть в компактную пилюлю')}
            aria-label={t('Свернуть обучение')}
          >
            <Minimize2 size={13} />
          </button>
          <button
            type="button"
            data-testid="onboarding-dismiss-btn"
            className="icon-btn"
            style={{ width: 26, height: 26 }}
            onClick={() => dismissActiveOnboardingTrack()}
            title={t('Закрыть интерактивное обучение (можно запустить снова через Alt+G или Настройки)')}
            aria-label={t('Закрыть интерактивное обучение')}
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
          <span>{format('Готово: {title}', { title: t(celebratingTitle) })}</span>
        </div>
      )}

      {isTrackFinished ? (
        <div className="onboarding-finish-body" data-testid="onboarding-track-completed">
          <div className="onboarding-step-title">{t('🎉 Отлично! Руки запомнили ритм сада')}</div>
          <div className="onboarding-step-desc">
            {nextSuperpowersAvailable
              ? t(
                  'Базовые движения освоены. Хотите за полторы минуты попробовать уникальные суперсилы (листки, вращение крон ↺, связи и Split-Screen)?',
                )
              : nextRecommendedTrack
                ? format(
                    'Все шаги выполнены! Следующий живой практикум: «{emoji} {title}» ({duration}).',
                    {
                      emoji: nextRecommendedTrack.emoji,
                      title: t(nextRecommendedTrack.title),
                      duration: nextRecommendedTrack.estimatedDurationLabel,
                    },
                  )
                : t(
                    'Все шаги этого трека выполнены. Продолжайте выращивать свою карту или откройте каталог жизненных рецептов по Alt + G.',
                  )}
          </div>
          <div className="onboarding-hud-footer">
            <button
              type="button"
              className="btn"
              style={{ height: 30, fontSize: 12, padding: '0 10px' }}
              onClick={() => dismissActiveOnboardingTrack()}
            >
              {t('Завершить')}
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
                    ? t('Суперсилы (90 сек) →')
                    : format('{emoji} Далее ({duration}) →', {
                        emoji: nextRecommendedTrack.emoji,
                        duration: nextRecommendedTrack.estimatedDurationLabel,
                      })}
                </span>
              </button>
            )}
          </div>
        </div>
      ) : (
        currentStep && (
          <div className="onboarding-step-body">
            <div className="onboarding-step-title" data-testid="onboarding-current-step-title">
              {t(currentStep.title)}
            </div>
            <div className="onboarding-step-desc" data-testid="onboarding-current-step-desc">
              {instruction}
            </div>

            <div className="onboarding-hud-footer">
              {target || activeBeacon === 'capture-mode' || (activeBeacon === 'guides-menu' && onOpenGuides) || (activeBeacon === 'horizon-compass' && onOpenHorizon) ? (
                <button
                  type="button"
                  data-testid="onboarding-show-where-btn"
                  className="btn btn-ghost"
                  style={{ height: 28, fontSize: 11.5, padding: '0 8px' }}
                  onClick={handleFocusStepTarget}
                >
                  <Compass size={13} />
                  <span>{t('Показать где')}</span>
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
                    snapshot: captureOnboardingBaseline(doc, cleanUpTick, collabSnapshot, selectedNodeId),
                  };
                }}
                title={t('Пропустить этот жест и перейти к следующему')}
              >
                <span>{t('Пропустить шаг')}</span>
                <SkipForward size={12} />
              </button>
            </div>
          </div>
        )
      )}
    </aside>
  );
};
