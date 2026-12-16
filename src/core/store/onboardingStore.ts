// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import { Store } from '@tanstack/store';
import { hasExplicitGrowthAngle } from '../geometry/bezier';
import { getFreeRootIds } from '../model/document';
import type { MapDocument } from '../model/types';
import type {
  CollabSessionSnapshot,
  OnboardingBaselineSnapshot,
  OnboardingBeaconTarget,
  OnboardingTrackContribution,
} from '../plugins/types';
import { coThinkingStudioStore } from './coThinkingStudioStore';

const ONBOARDING_STORAGE_KEY = 'mindmapix:onboarding:v1';

export interface OnboardingState {
  welcomeBannerDismissed: boolean;
  firstBlankMapQuestOffered: boolean;
  firstGuideMapId?: string;
  activeTrackId: string | null;
  hudMinimized: boolean;
  completedStepIdsByTrack: Record<string, string[]>;
  completedTrackIds: string[];
  seenWhisperIds: string[];
  soundChimeEnabled: boolean;
}

export const DEFAULT_ONBOARDING_STATE: OnboardingState = {
  welcomeBannerDismissed: false,
  firstBlankMapQuestOffered: false,
  activeTrackId: null,
  hudMinimized: false,
  completedStepIdsByTrack: {},
  completedTrackIds: [],
  seenWhisperIds: [],
  soundChimeEnabled: false,
};

function sanitizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)),
  );
}

function sanitizeOnboardingState(raw: Partial<OnboardingState> | null | undefined): OnboardingState {
  const s = raw ?? {};
  const completedStepIdsByTrack: Record<string, string[]> = {};
  if (s.completedStepIdsByTrack && typeof s.completedStepIdsByTrack === 'object') {
    for (const [trackId, arr] of Object.entries(s.completedStepIdsByTrack)) {
      if (trackId.trim()) {
        const ids = sanitizeStringArray(arr);
        // Older versions recorded both branch gestures as a single step.
        completedStepIdsByTrack[trackId] = trackId === 'core-basics-60s' && ids.includes('expand-branches')
          ? [...ids.filter((id) => id !== 'expand-branches'), 'add-sibling', 'add-child']
          : ids;
      }
    }
  }
  return {
    welcomeBannerDismissed: Boolean(s.welcomeBannerDismissed),
    firstGuideMapId: typeof s.firstGuideMapId === 'string' ? s.firstGuideMapId : undefined,
    firstBlankMapQuestOffered: Boolean(s.firstBlankMapQuestOffered),
    activeTrackId:
      typeof s.activeTrackId === 'string' && s.activeTrackId.trim().length > 0
        ? s.activeTrackId.trim()
        : null,
    hudMinimized: Boolean(s.hudMinimized),
    completedStepIdsByTrack,
    completedTrackIds: sanitizeStringArray(s.completedTrackIds),
    seenWhisperIds: sanitizeStringArray(s.seenWhisperIds),
    soundChimeEnabled: Boolean(s.soundChimeEnabled),
  };
}

function loadInitialOnboardingState(): OnboardingState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_ONBOARDING_STATE };
  }
  try {
    const raw = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ONBOARDING_STATE };
    return sanitizeOnboardingState(JSON.parse(raw) as Partial<OnboardingState>);
  } catch {
    return { ...DEFAULT_ONBOARDING_STATE };
  }
}

function persistOnboardingState(next: OnboardingState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore private browsing / quota errors
  }
}

export const onboardingStore = new Store<OnboardingState>(loadInitialOnboardingState());

/**
 * Невесомый счётчик внешних событий плагинов (открытие Диалога у ветви, Голосового посева,
 * изменения Эфирных ростков / Полян в CollabSession), пробуждающий реактивную проверку шага HUD
 * без нарушения границы Clean Architecture (Core не импортирует Plugins).
 */
export const onboardingSignalStore = new Store<number>(0);

export function bumpOnboardingSignal(): void {
  onboardingSignalStore.setState((n) => n + 1);
}

export function useOnboardingSignalTick(): number {
  return useStore(onboardingSignalStore, (n) => n);
}

function updateOnboardingState(updater: (prev: OnboardingState) => OnboardingState): void {
  onboardingStore.setState((prev) => {
    const next = sanitizeOnboardingState(updater(prev));
    persistOnboardingState(next);
    return next;
  });
}

export function useOnboardingState(): OnboardingState {
  return useStore(onboardingStore, (s) => s);
}

export function dismissOnboardingWelcomeBanner(): void {
  updateOnboardingState((prev) => ({
    ...prev,
    welcomeBannerDismissed: true,
  }));
}

export function markFirstBlankMapQuestOffered(): void {
  updateOnboardingState((prev) => ({
    ...prev,
    firstBlankMapQuestOffered: true,
  }));
}

// Reserve the first canvas only after a successful save. The actual guide
// starts in the editor, so neither previews nor failed creations consume it.
export function reserveFirstGuide(mapId: string): void {
  const state = onboardingStore.state;
  if (state.firstGuideMapId || state.firstBlankMapQuestOffered || state.activeTrackId ||
      state.completedTrackIds.includes(CORE_BASICS_TRACK_ID)) return;
  updateOnboardingState(prev => ({ ...prev, firstGuideMapId: mapId }));
}

export function enterGuideCanvas(doc: MapDocument): void {
  const state = onboardingStore.state;
  if (!state.firstGuideMapId) return;
  if (state.firstGuideMapId !== doc.id) {
    if (state.firstBlankMapQuestOffered) dismissActiveOnboardingTrack();
    return;
  }
  if (state.firstBlankMapQuestOffered || state.activeTrackId) return;
  openProductGuide(doc);
}

export function openProductGuide(doc: MapDocument): void {
  if (onboardingStore.state.activeTrackId) {
    setOnboardingHudMinimized(false);
    return;
  }
  const root = doc.nodes[doc.rootIds[0]];
  if (!root) return;
  const steps: string[] = [];
  if (root.text.trim() && root.text !== 'Новая интеллект-карта') {
    steps.push('rename-center');
    if (root.childrenIds.length) steps.push('grow-first-branch');
    if (root.childrenIds.length > 1) {
      steps.push('add-sibling');
      if (root.childrenIds.some(id => doc.nodes[id]?.childrenIds.length)) steps.push('add-child');
    }
  }
  updateOnboardingState(prev => ({
    ...prev,
    firstBlankMapQuestOffered: true,
    firstGuideMapId: doc.id,
    activeTrackId: CORE_BASICS_TRACK_ID,
    hudMinimized: false,
    completedStepIdsByTrack: { ...prev.completedStepIdsByTrack, [CORE_BASICS_TRACK_ID]: steps },
  }));
}

export function startOnboardingTrack(trackId: string, options?: { resetTrackSteps?: boolean }): void {
  const cleanId = trackId.trim();
  if (!cleanId) return;
  const reset = options?.resetTrackSteps !== false;
  updateOnboardingState((prev) => {
    const nextStepsByTrack = { ...prev.completedStepIdsByTrack };
    if (reset) {
      nextStepsByTrack[cleanId] = [];
    }
    return {
      ...prev,
      firstGuideMapId: undefined,
      activeTrackId: cleanId,
      hudMinimized: false,
      completedStepIdsByTrack: nextStepsByTrack,
    };
  });
}

export function setOnboardingHudMinimized(minimized: boolean): void {
  updateOnboardingState((prev) => ({
    ...prev,
    hudMinimized: minimized,
  }));
}

export function dismissActiveOnboardingTrack(): void {
  updateOnboardingState((prev) => ({
    ...prev,
    firstGuideMapId: undefined,
    activeTrackId: null,
    hudMinimized: false,
  }));
}

export function completeOnboardingStep(
  trackId: string,
  stepId: string,
  totalTrackStepIds: string[],
): void {
  updateOnboardingState((prev) => {
    const existing = prev.completedStepIdsByTrack[trackId] ?? [];
    if (existing.includes(stepId)) return prev;
    const nextSteps = [...existing, stepId];
    const allDone =
      totalTrackStepIds.length > 0 &&
      totalTrackStepIds.every((sid) => nextSteps.includes(sid));
    const nextCompletedTracks =
      allDone && !prev.completedTrackIds.includes(trackId)
        ? [...prev.completedTrackIds, trackId]
        : prev.completedTrackIds;

    return {
      ...prev,
      completedStepIdsByTrack: {
        ...prev.completedStepIdsByTrack,
        [trackId]: nextSteps,
      },
      completedTrackIds: nextCompletedTracks,
    };
  });
}

export function markWhisperSeen(whisperId: string): void {
  if (!whisperId.trim()) return;
  updateOnboardingState((prev) => {
    if (prev.seenWhisperIds.includes(whisperId)) return prev;
    return {
      ...prev,
      seenWhisperIds: [...prev.seenWhisperIds, whisperId],
    };
  });
}

export function toggleOnboardingSoundChime(): void {
  updateOnboardingState((prev) => ({
    ...prev,
    soundChimeEnabled: !prev.soundChimeEnabled,
  }));
}

export function resetAllOnboardingProgress(): void {
  const fresh: OnboardingState = {
    ...DEFAULT_ONBOARDING_STATE,
    soundChimeEnabled: onboardingStore.state.soundChimeEnabled,
  };
  persistOnboardingState(fresh);
  onboardingStore.setState(() => fresh);
}

/* ================= СНИМОК БАЗОВОЙ ТОПОЛОГИИ И МЕТРИКИ ГРАФА ================= */

export function countCollapsedNodes(doc: MapDocument): number {
  let count = 0;
  for (const node of Object.values(doc.nodes)) {
    if (node.collapsed) count += 1;
  }
  return count;
}

export function countCustomRotatedNodes(doc: MapDocument): number {
  let count = 0;
  for (const node of Object.values(doc.nodes)) {
    if (hasExplicitGrowthAngle(node.geometry.growthAngle)) count += 1;
  }
  return count;
}

export function countDocAttachedFiles(doc: MapDocument): number {
  let count = 0;
  for (const node of Object.values(doc.nodes)) {
    count += node.attachments.attachedFiles?.length ?? 0;
  }
  return count;
}

export function countActivePersonalGlades(
  collabSnapshot?: CollabSessionSnapshot | null,
): number {
  const gladesMap = collabSnapshot?.fieldState?.glades;
  if (!gladesMap) return 0;
  return Object.keys(gladesMap).length;
}

export function captureOnboardingBaseline(
  doc: MapDocument,
  cleanUpTick = 0,
  collabSnapshot?: CollabSessionSnapshot | null,
  selectedNodeId: string | null = null,
): OnboardingBaselineSnapshot {
  const rootId = doc.rootIds[0] ?? null;
  const rootNode = rootId ? doc.nodes[rootId] : undefined;
  return {
    rootId,
    rootInitialText: rootNode?.text?.trim() ?? '',
    initialNodeCount: Object.keys(doc.nodes).length,
    initialNodes: doc.nodes,
    initialSelectedNodeId: selectedNodeId,
    initialCollapsedCount: countCollapsedNodes(doc),
    initialRelationshipCount: doc.relationships?.length ?? 0,
    initialFreeNodeCount: getFreeRootIds(doc).length,
    initialRotatedNodeCount: countCustomRotatedNodes(doc),
    initialViewMode: doc.settings.viewMode ?? 'organic',
    initialCleanUpTick: cleanUpTick,
    initialAttachmentCount: countDocAttachedFiles(doc),
    initialHorizonIntention: doc.meta.horizon?.intention?.trim() ?? '',
    initialHorizonFacetCount: doc.meta.horizon?.facets?.length ?? 0,
    initialPersonalGladeCount: countActivePersonalGlades(collabSnapshot),
    initialProposalCount: collabSnapshot?.proposals?.length ?? 0,
    initialFieldPhase: collabSnapshot?.fieldState?.phase ?? 'convergence',
    initialActiveCustomOpticId: doc.settings.activeCustomOpticId ?? null,
    initialAiAccessPolicy: doc.settings.aiAccessPolicy ?? 'enabled',
    initialStudioLensCount: coThinkingStudioStore.state.lenses.length,
    initialStudioArchetypeCount: coThinkingStudioStore.state.archetypes.length,
  };
}

/* ================= КАНОНИЧЕСКИЕ ТРЕКИ ЯДРА (MIT) ================= */

export const CORE_BASICS_TRACK_ID = 'core-basics-60s';
export const SPATIAL_SUPERPOWERS_TRACK_ID = 'spatial-superpowers';
export const ARCHIVE_MIGRATION_TRACK_ID = 'archive-migration';

export const CORE_ONBOARDING_TRACKS: OnboardingTrackContribution[] = [
  {
    id: CORE_BASICS_TRACK_ID,
    title: 'Первые 60 секунд: Вырасти свою мысль',
    subtitle: '6 шагов на вашей карте — от первой мысли до сворачивания веток',
    emoji: '🌱',
    estimatedDurationLabel: '60 сек',
    order: 10,
    steps: [
      {
        id: 'rename-center',
        title: '1. Назовите зерно мысли',
        instruction:
          'Дважды кликните по центральному узлу (или нажмите F2), введите свою тему и нажмите Enter.',
        comfortInstruction:
          'Дважды щёлкните мышкой по овалу в центре экрана, напишите свою тему (например, «Мои планы») и нажмите клавишу Enter.',
        beacon: 'central-node',
        isCompleted: ({ doc, baseline, editingNodeId }) => {
          const rid = baseline.rootId ?? doc.rootIds[0];
          if (!rid || !doc.nodes[rid]) return false;
          if (editingNodeId === rid) return false;
          const curText = doc.nodes[rid]!.text.trim();
          return curText.length > 0 && curText !== baseline.rootInitialText;
        },
      },
      {
        id: 'grow-first-branch',
        title: '2. Вырастите первую ветку',
        instruction:
          'Нажмите клавишу Tab или кликните по красно-оранжевому кружку «+» у центра, введите слово и нажмите Enter.',
        comfortInstruction:
          'Нажмите на яркий оранжевый кружок «+» рядом с центром (или клавишу Tab), напишите короткое слово и нажмите Enter.',
        beacon: 'gizmo-add-organic',
        isCompleted: ({ doc, baseline, editingNodeId }) =>
          !editingNodeId && Boolean(baseline.rootId && doc.nodes[baseline.rootId]?.childrenIds.some(
            (id) => !baseline.initialNodes[id],
          )),
      },
      {
        id: 'add-sibling',
        title: '3. Добавьте ветку рядом',
        instruction:
          'Выберите первую ветку и нажмите Enter или Ctrl+D (на Mac — Cmd+D). Введите название и нажмите Enter. Обе ветки выйдут из центра.',
        beacon: 'branch-sibling',
        isCompleted: ({ doc, baseline, editingNodeId }) => {
          const root = baseline.rootId && doc.nodes[baseline.rootId];
          return !editingNodeId && Boolean(root && root.childrenIds.length > 1 &&
            root.childrenIds.some((id) => !baseline.initialNodes[id]));
        },
      },
      {
        id: 'add-child',
        title: '4. Добавьте ветку вглубь',
        instruction:
          'Выберите одну из двух веток и нажмите Tab. Введите подпункт и нажмите Enter. На пульте красно-оранжевый «+» добавляет ветку вглубь, жёлтый «+» — блок.',
        beacon: 'gizmo-add-organic',
        isCompleted: ({ doc, baseline, editingNodeId }) =>
          !editingNodeId && Boolean(baseline.rootId && doc.nodes[baseline.rootId]?.childrenIds.some(
            (id) => doc.nodes[id]?.childrenIds.some((childId) => !baseline.initialNodes[childId]),
          )),
      },
      {
        id: 'switch-projection',
        title: '5. Почувствуйте живые проекции',
        instruction:
          'В верхнем центральном переключателе попробуйте режим «Капсулы», «Радиус» или «Пузыри» — это тот же самый живой граф!',
        comfortInstruction:
          'Нажмите сверху по центру на кнопку «Радиус» или «Капсулы», чтобы увидеть свою карту с нового ракурса (потом можно сразу вернуться в «Органику»).',
        beacon: 'view-switcher',
        isCompleted: ({ doc, baseline, visitedViewModes }) =>
          visitedViewModes.size >= 2 ||
          (doc.settings.viewMode ?? 'organic') !== baseline.initialViewMode,
      },
      {
        id: 'focus-or-cleanup',
        title: '6. Сверните подпункты',
        instruction:
          'Нажмите «−» на пульте родительской ветки. Или удерживайте Alt (⌥) и нажмите «−», который появится вместо точек на развилке. Для выравнивания карты можно нажать волшебную палочку внизу.',
        beacon: 'gizmo-fold',
        isCompleted: ({ doc, baseline, cleanUpTick }) =>
          countCollapsedNodes(doc) > baseline.initialCollapsedCount ||
          cleanUpTick > baseline.initialCleanUpTick,
      },
    ],
  },
  {
    id: SPATIAL_SUPERPOWERS_TRACK_ID,
    title: 'Суперсилы живого сада',
    subtitle: 'Оформление заметки, поворот веток, связи, шпаргалка и фокус',
    emoji: '✨',
    estimatedDurationLabel: '90 сек',
    order: 20,
    steps: [
      {
        id: 'free-leaflet',
        title: '1. Создайте заметку',
        instruction:
          'Удерживайте кнопку мыши на пустом месте карты и выберите «Заметка». Введите мысль и нажмите Enter. Можно также дважды щёлкнуть по фону с зажатой Alt (⌥).',
        isCompleted: ({ doc, baseline, editingNodeId }) =>
          !editingNodeId && getFreeRootIds(doc).some((id) =>
            !baseline.initialNodes[id] && doc.nodes[id]?.presentation === 'sticky-note',
          ),
      },
      {
        id: 'format-leaflet',
        title: '2. Оформите заметку',
        instruction:
          'На панели над заметкой выберите другой цветной кружок. Если панель скрыта, щёлкните по заметке.',
        requiredPluginId: 'sticky-clusters',
        beacon: 'note-format',
        isCompleted: ({ doc, baseline }) => getFreeRootIds(doc).some((id) => {
          const before = baseline.initialNodes[id];
          const note = doc.nodes[id];
          return before?.presentation === 'sticky-note' && note?.presentation === 'sticky-note' &&
            (before.style.branchColor !== note.style.branchColor ||
              before.style.fillColor !== note.style.fillColor);
        }),
      },
      {
        id: 'parallel-branch',
        title: '3. Добавьте параллельную ветку',
        instruction:
          'Выберите подсвеченный подпункт и нажмите Enter или Ctrl+D (на Mac — Cmd+D). Назовите соседний подпункт и нажмите Enter.',
        beacon: 'parallel-branch',
        requiredPluginId: 'branch-rotation',
        isCompleted: ({ doc, baseline, editingNodeId }) =>
          !editingNodeId && Object.values(doc.nodes).some((parent) =>
            parent.parentId && !parent.collapsed && !parent.locked && parent.childrenIds.length >= 2 &&
            parent.childrenIds.some((id) => !baseline.initialNodes[id]),
          ),
      },
      {
        id: 'rotate-canopy',
        title: '4. Поверните ветки вместе',
        instruction:
          'Нажмите на подсвеченную родительскую ветку, из которой выходят оба подпункта. На её пульте нажмите или потяните бирюзовую стрелку «↺».',
        beacon: 'gizmo-rotate',
        requiredPluginId: 'branch-rotation',
        isCompleted: ({ doc, baseline }) => Object.values(doc.nodes).some((node) =>
          node.parentId && node.childrenIds.length > 0 && baseline.initialNodes[node.id] &&
          node.geometry.growthAngle !== baseline.initialNodes[node.id]!.geometry.growthAngle,
        ),
      },
      {
        id: 'draw-relationship',
        title: '5. Смысловой мост между ветками',
        instruction:
          'Нажмите серый кружок с тремя точками «•••» на ветке, выберите зелёную кнопку со стрелкой и щёлкните по другой ветке.',
        beacon: 'gizmo-menu',
        isCompleted: ({ doc, baseline }) =>
          (doc.relationships?.length ?? 0) > baseline.initialRelationshipCount,
      },
      {
        id: 'open-split-screen',
        title: '6. Откройте шпаргалку сбоку',
        instruction:
          'Нажмите подсвеченную кнопку слева вверху → «Гайды и жизненные рецепты» (Alt+G). В карточке сценария выберите «Шпаргалка сбоку».',
        beacon: 'guides-menu',
        isCompleted: ({ hasOpenedSplitPreview }) => hasOpenedSplitPreview,
      },
      {
        id: 'horizon-or-spotlight',
        title: '7. Намерение на Горизонте или Луч фокуса',
        instruction:
          'Откройте «Намерение и Горизонт» подсвеченной кнопкой справа от названия карты. Запишите намерение и нажмите Enter или включите луч фокуса через Alt+F.',
        comfortInstruction:
          'Нажмите «Показать где» или подсвеченную кнопку справа от названия карты. Запишите цель карты в первом поле и нажмите Enter.',
        beacon: 'horizon-compass',
        isCompleted: ({ doc, activeAttentionSpotlight }) =>
          Boolean(doc.meta.horizon?.intention?.trim()) || activeAttentionSpotlight,
      },
    ],
  },
  {
    id: ARCHIVE_MIGRATION_TRACK_ID,
    title: 'После переезда с iMindMap / MindManager',
    subtitle: 'Как освоиться со своим импортированным архивом за 45 секунд',
    emoji: '📦',
    estimatedDurationLabel: '45 сек',
    order: 30,
    steps: [
      {
        id: 'migration-fold',
        title: '1. Спокойный обзор большой карты',
        instruction:
          'Нажмите Alt + 1 или Alt + 2 (либо кружок «−» на крупной ветви), чтобы свернуть глубокие этажи и окинуть взглядом структуру.',
        beacon: 'gizmo-fold',
        isCompleted: ({ doc, baseline }) =>
          countCollapsedNodes(doc) > baseline.initialCollapsedCount,
      },
      {
        id: 'migration-view',
        title: '2. Посмотрите на архив в 360° и Капсулах',
        instruction:
          'Переключите вид сверху в «Капсулы» или «Радиус» — вся история вашего архива мгновенно перестроится без потери кривых.',
        beacon: 'view-switcher',
        isCompleted: ({ doc, baseline, visitedViewModes }) =>
          visitedViewModes.size >= 2 ||
          (doc.settings.viewMode ?? 'organic') !== baseline.initialViewMode,
      },
      {
        id: 'migration-grow',
        title: '3. Продолжите живой рост',
        instruction:
          'Выделите любую ветку и нажмите Tab (или кружок «+»), чтобы добавить новую мысль в привезённый архив.',
        beacon: 'gizmo-add-organic',
        isCompleted: ({ doc, baseline, editingNodeId }) =>
          editingNodeId === null && Object.keys(doc.nodes).length >= baseline.initialNodeCount + 1,
      },
    ],
  },
];

/* ================= ОДНОКРАТНЫЕ КОНТЕКСТНЫЕ ОТКРЫТИЯ (JUST-IN-TIME WHISPERS) ================= */

export interface ContextualWhisperDescriptor {
  id: string;
  title: string;
  message: string;
  beacon?: OnboardingBeaconTarget;
  shouldTrigger: (params: {
    doc: MapDocument;
    hasOpenedSplitPreview: boolean;
    enabledPluginIds: ReadonlySet<string>;
  }) => boolean;
}

export const CONTEXTUAL_WHISPERS: ContextualWhisperDescriptor[] = [
  {
    id: 'whisper-canopy-rotation',
    title: 'Вееру веток стало тесно по горизонтали?',
    message:
      'Потяните бирюзовую сферу «↺» на кончике родительской ветки, чтобы плавно развернуть всю дочернюю крону вверх или вниз.',
    beacon: 'gizmo-rotate',
    shouldTrigger: ({ doc, enabledPluginIds }) => {
      if (!enabledPluginIds.has('branch-rotation')) return false;
      if ( (doc.settings.viewMode ?? 'organic') !== 'organic' && doc.settings.viewMode !== 'speed') {
        return false;
      }
      if (countCustomRotatedNodes(doc) > 0) return false;
      return Object.values(doc.nodes).some(
        (n) => n.kind !== 'central' && !n.collapsed && n.childrenIds.length >= 5,
      );
    },
  },
  {
    id: 'whisper-split-screen',
    title: 'Документ прикреплён к ветке!',
    message:
      'Кликните прямо по фиолетовому значку «📎» на ветке, чтобы читать документ в режиме Split-Screen рядом с живой картой.',
    shouldTrigger: ({ doc, hasOpenedSplitPreview }) => {
      if (hasOpenedSplitPreview) return false;
      return Object.values(doc.nodes).some(
        (n) => (n.attachments.attachedFiles?.length ?? 0) > 0,
      );
    },
  },
  {
    id: 'whisper-folding-and-spotlight',
    title: 'Карта разрослась — включите фокус!',
    message:
      'Нажмите Alt + 2 для быстрого обзора верхних уровней дерева или Alt + F (Spotlight), чтобы подсветить лучом только текущую ветвь.',
    beacon: 'attention-cocoon',
    shouldTrigger: ({ doc }) => {
      if (Object.keys(doc.nodes).length < 18) return false;
      return countCollapsedNodes(doc) === 0;
    },
  },
  {
    id: 'whisper-bubbles-cluster',
    title: 'Много быстрых мыслей в Пузырях!',
    message:
      'Перетащите любой пузырь на другой пузырь, чтобы собрать смысловую гроздь, а по завершении нажмите «В карту →».',
    shouldTrigger: ({ doc }) =>
      doc.settings.viewMode === 'capture' && Object.keys(doc.nodes).length >= 8,
  },
  {
    id: 'whisper-split-quote-and-submap',
    title: 'Читаете первоисточник в Split-Screen?',
    message:
      'Выделите важную фразу справа и нажмите «В побег» — цитата ляжет на холст с точным якорем файла, а кнопка «🗺 В подкарту» соберёт структуру документа.',
    shouldTrigger: ({ doc, hasOpenedSplitPreview, enabledPluginIds }) =>
      enabledPluginIds.has('p2p-collab') &&
      hasOpenedSplitPreview &&
      countDocAttachedFiles(doc) > 0,
  },
  {
    id: 'whisper-voice-and-constellations',
    title: 'Как собрать и сгруппировать мысли',
    message:
      'Нажмите на микрофон, чтобы надиктовать мысли. Если подключён ИИ, в «Инструментах» можно выбрать «Созвездия» и увидеть, какие мысли связаны.',
    shouldTrigger: ({ doc, enabledPluginIds }) => {
      if (!enabledPluginIds.has('p2p-collab')) return false;
      if (doc.settings.viewMode !== 'capture') return false;
      const count = Object.keys(doc.nodes).length;
      return count >= 4 && count < 8;
    },
  },
  {
    id: 'whisper-cothinking-and-branch-doc',
    title: 'От живой ветви — к Кругу со-мышления и документу',
    message:
      'Через «••• → В документ» любую ветвь со связями можно за секунду собрать в чистовой RFC, резюме или план действий, а в «⚭ Круге» — включить оптику из «🎛 Студии».',
    beacon: 'presence-orbit',
    shouldTrigger: ({ doc, enabledPluginIds }) =>
      enabledPluginIds.has('p2p-collab') &&
      (doc.relationships?.length ?? 0) >= 2 &&
      Object.keys(doc.nodes).length >= 10,
  },
];

export function resolveNextContextualWhisper(params: {
  doc: MapDocument;
  seenWhisperIds: readonly string[];
  hasOpenedSplitPreview: boolean;
  enabledPluginIds: ReadonlySet<string>;
}): ContextualWhisperDescriptor | null {
  const seen = new Set(params.seenWhisperIds);
  for (const w of CONTEXTUAL_WHISPERS) {
    if (seen.has(w.id)) continue;
    if (
      w.shouldTrigger({
        doc: params.doc,
        hasOpenedSplitPreview: params.hasOpenedSplitPreview,
        enabledPluginIds: params.enabledPluginIds,
      })
    ) {
      return w;
    }
  }
  return null;
}

/**
 * Опциональный деликатный биоморфный аккорд Web Audio при завершении шага (только если пользователь сам включил звук в карточке квеста).
 */
export function playGentleOnboardingStepChime(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, now); // C5
    osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.14); // E5
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.045, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 380);
  } catch {
    // ignore Web Audio autoplay restrictions
  }
}
