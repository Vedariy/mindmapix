// SPDX-License-Identifier: MIT

import type { Connection, IntegrationCapability } from '../model/integrations';
import type { Packet } from '../model/projections';
import type React from 'react';
import type {
  GizmoClickModifiers,
  GizmoIntentDescriptor,
  GizmoSemanticSlot,
  NodeGizmoOrbContext,
  NodeGizmoOrbLocalOffset,
  NodeGizmoRendererContribution,
  NodeGizmoRendererProps,
  NodeInteractionProfile,
  ResolvedNodeGizmoModel,
} from '../gizmo/types';
import type { GraftedProposalOutcome } from '../model/horizon';
import type { IdGeneratorFn } from '../model/idGenerator';
import type { UiLexiconDictionary } from '../model/uiLexicon';
import type {
  AgentInitiativeMode,
  AtomicVoiceSeedDraft,
  AttachedFile,
  BranchArtifactFormat,
  ContentPayload,
  CoThinkingAgentArchetype,
  CoThinkingFieldPhase,
  CoThinkingSharedFieldState,
  CustomCoThinkerArchetypePreset,
  CustomEpistemicLensPreset,
  FallbackRepresentation,
  FieldGhostProposal,
  FieldParticipantKind,
  MapAiAccessPolicy,
  MapDocument,
  MapSummary,
  MindNode,
  ParticipantFacet,
  PersonalGladeState,
  Point,
  Relationship,
  StreamSedimentationDraft,
  TensionPoleAxis,
  TensionPoleVector,
  WeIntentionCandidateDraft,
  WorkspaceViewMode,
} from '../model/types';
import type { EditorController } from '../store/editorStore';

export type PluginLicenseId = 'MIT' | 'Apache-2.0' | (string & {});

export interface GeneratedTemplateBundle {
  document: MapDocument;
  assetBlobs: Record<string, Uint8Array>;
}

export type TemplateCategory =
  | 'quickstart'
  | 'integrations'
  | 'learning'
  | 'life-and-family'
  | 'creativity-and-crafts'
  | 'work-and-business'
  | 'problem-and-conflict'
  | 'science-and-invention';

export type TemplateComplexityTier = 'beginner' | 'everyday' | 'professional' | 'research';

/**
 * Порт расширения шаблонов и методологических карт (Dashboard 1-Click Templates & Interactive Guides).
 * Ядро (MIT) вызывает фабрику шаблона через этот контракт, не зная деталей реализации плагина.
 */
export interface TemplateContribution {
  /** Уникальный идентификатор карточки шаблона (например, `aqal` или `guide-school-homework`) */
  id: string;
  /** Дополнительные псевдонимы ID для программного создания карты */
  aliases?: string[];
  /** Название кнопки на главной панели Dashboard */
  label: string;
  /** Краткий бейдж описания */
  badge: string;
  /** Акцентный цвет иконки */
  accentColor?: string;
  /** Семантический тип иконки */
  icon?: 'compass' | 'disc' | 'sparkles';
  /** Наглядный эмодзи-символ сценария (для детей, старшего поколения и бытовых рецептов) */
  emoji?: string;
  /** Тематическая рубрика витрины шаблонов и гайдов */
  category?: TemplateCategory;
  /** Показывать вводный маршрут первым при выборе его рубрики. */
  featuredInCategory?: boolean;
  /** Ступень когнитивной сложности (от интуитивного старта за 60 сек до научного исследования) */
  complexity?: TemplateComplexityTier;
  /** Короткая метка аудитории и времени (например, «1–4 класс · 5 мин» или «60+ · Крупно и просто») */
  audienceLabel?: string;
  /** Рекомендуется ли предложить «Крупный спокойный режим» при запуске этого сценария */
  recommendsComfortMode?: boolean;
  /** Заголовок встроенной Markdown-шпаргалки для чтения в Split-Screen без создания новой карты */
  guideTitle?: string;
  /** Текст пошаговой Markdown-шпаргалки сценария */
  guideMarkdown?: string;
  /** Автоматически открыть прикреплённый к корневому узлу файл-путеводитель в Split-Screen после создания карты */
  autoOpenRootAttachmentInSplit?: boolean;
  /** Опциональное имя файла сопутствующей книги (`docs/guides/*.md`) для открытия во второй вкладке Split-Screen */
  companionBookFile?: string;
  /** Опциональный ID связанного трека живого онбординга для быстрого запуска практики по сценарию */
  recommendedTrackId?: string;
  /** Начальный режим отображения после создания */
  initialViewMode?: WorkspaceViewMode;
  /** Сохранить авторскую палитру и тему шаблона вместо перезаписи глобальной темой по умолчанию */
  preserveTemplateTheme?: boolean;
  /** Фабрика документа и бинарных вложений */
  createBundle: () => GeneratedTemplateBundle;
}

/**
 * Порт справочных книг и тематических путеводителей (`docs/guides/*.md`),
 * доступных для чтения в правой панели `Split-Screen` прямо во время работы над картой.
 */
export interface GuideBookContribution {
  id: string;
  title: string;
  subtitle: string;
  emoji: string;
  category: TemplateCategory;
  audienceLabel: string;
  fileName: string;
  markdown: string;
}

export type OnboardingBeaconTarget =
  | 'central-node'
  | 'gizmo-add-organic'
  | 'branch-sibling'
  | 'note-format'
  | 'parallel-branch'
  | 'guides-menu'
  | 'gizmo-fold'
  | 'gizmo-rotate'
  | 'gizmo-menu'
  | 'view-switcher'
  | 'capture-mode'
  | 'capture-voice'
  | 'clean-up'
  | 'optics-trigger'
  | 'attention-cocoon'
  | 'horizon-compass'
  | 'presence-orbit';

export interface OnboardingBaselineSnapshot {
  rootId: string | null;
  rootInitialText: string;
  initialNodeCount: number;
  /** Immutable editor snapshot at the start of this step. */
  initialNodes: MapDocument['nodes'];
  initialSelectedNodeId: string | null;
  initialCollapsedCount: number;
  initialRelationshipCount: number;
  initialFreeNodeCount: number;
  initialRotatedNodeCount: number;
  initialViewMode: WorkspaceViewMode;
  initialCleanUpTick: number;
  initialAttachmentCount: number;
  initialHorizonIntention: string;
  initialHorizonFacetCount: number;
  initialPersonalGladeCount: number;
  initialProposalCount: number;
  initialFieldPhase: CoThinkingFieldPhase;
  initialActiveCustomOpticId: string | null;
  initialAiAccessPolicy: MapAiAccessPolicy;
  initialStudioLensCount: number;
  initialStudioArchetypeCount: number;
}

export interface OnboardingStepCheckContext {
  doc: MapDocument;
  baseline: OnboardingBaselineSnapshot;
  editingNodeId: string | null;
  selectedNodeId: string | null;
  hasOpenedSplitPreview: boolean;
  splitPreviewFile?: { assetId: string; name: string };
  visitedViewModes: ReadonlySet<WorkspaceViewMode>;
  cleanUpTick: number;
  activeAttentionSpotlight: boolean;
  collabSnapshot?: CollabSessionSnapshot | null;
  signalTick?: number;
}

export interface OnboardingStepDescriptor {
  id: string;
  title: string;
  /** Инструкция в стандартном режиме */
  instruction: string;
  /** Адаптированная тёплая инструкция при активном «👓 Крупном спокойном режиме» (детям и 60+) */
  comfortInstruction?: string;
  contextualInstruction?: (doc: MapDocument) => string | undefined;
  /** Целевой элемент для мягкого биоморфного маяка на холсте или в шапке (без затемнения экрана) */
  beacon?: OnboardingBeaconTarget;
  /** Опциональный ID плагина: если плагин выключен, шаг автоматически пропускается */
  requiredPluginId?: string;
  /** Реактивная проверка автоматического зачёта шага по реальному действию пользователя */
  isCompleted: (ctx: OnboardingStepCheckContext) => boolean;
}

/**
 * 20-й порт расширения треков интерактивного онбординга (Clean Architecture Port).
 * Позволяет плагинам подключать обучающие мини-квесты с реактивным авто-зачётом живых действий.
 */
export interface OnboardingTrackContribution {
  guideTemplateId?: string;
  id: string;
  title: string;
  subtitle: string;
  emoji: string;
  estimatedDurationLabel: string;
  order?: number;
  steps: OnboardingStepDescriptor[];
}

/**
 * Порт расширения форматов экспорта в меню «Файл ▾».
 */
export interface ExporterContribution {
  id: string;
  menuLabel: string;
  fileExtension: string;
  mimeType: string;
  exportMap: (ctx: {
    doc: MapDocument;
    assetBlobs: Record<string, Uint8Array>;
  }) => Promise<Blob | Uint8Array | string> | Blob | Uint8Array | string;
}

export type CollabConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'waiting-for-peers'
  | 'connected'
  | 'synced'
  | 'timeout'
  | 'error';

export interface LocalParticipantIdentity {
  participantId: string;
  name: string;
  color: string;
}

export interface FieldParticipantPresence {
  participantId: string;
  kind: FieldParticipantKind;
  name: string;
  color: string;
  archetype?: CoThinkingAgentArchetype;
  opticId?: string;
  initiativeMode?: AgentInitiativeMode;
  /** Локус внимания субъекта на графе (активный узел/кластер без мелькания стрелки мыши) */
  locusNodeId: string | null;
  editingNodeId: string | null;
  viewMode?: WorkspaceViewMode;
  /** Временный осознанный жест «Маяк / Показать сюда» */
  activeBeacon?: {
    worldPoint?: Point;
    nodeId?: string;
    emittedAtMs: number;
  } | null;
  /** Корни активного ведущего луча, если участник пригласил круг в свой Spotlight */
  sharedSpotlightRootIds?: string[] | null;
  /** Количество готовых ненавязчивых наблюдений у агента в режиме 'reflective' */
  pendingObservationCount?: number;
}

export interface CollabSessionSnapshot {
  /** All peers support independent thought-space records and local user can write. */
  canEditThoughtSpace?: boolean;
  status: CollabConnectionStatus;
  syncedInitialDoc: boolean;
  /** Локальный профиль субъекта (доступен даже в одиночном режиме до открытия комнаты) */
  localParticipant?: LocalParticipantIdentity;
  /** Все активные участники круга (люди и подключённые когнитивные агенты) */
  participants?: FieldParticipantPresence[];
  /** Изолированный слой ожидающих Эфирных побегов */
  proposals?: FieldGhostProposal[];
  /** Разделяемое состояние фазы поля и орбитальных Личных полян */
  fieldState?: CoThinkingSharedFieldState;
}

/**
 * Абстрактный порт сессии совместного редактирования и круга со-мышления (Clean Architecture Outbound Port).
 * Слой UI и роутинга (`MIT`) работает исключительно с этим интерфейсом и не зависит от WebRTC/Yjs/Trystero.
 */
export interface CollabSessionPort {
  /** Подписка для React 19 `useSyncExternalStore` без привязки плагина к конкретному стейт-менеджеру */
  subscribe(listener: () => void): () => void;
  /** Текущий иммутабельный снимок статуса синхронизации и участников круга */
  getSnapshot(): CollabSessionSnapshot;
  /** Содержит ли `window.location.hash` приглашение в комнату */
  hasInviteInLocationHash(hash: string): boolean;
  /** Автоматический вход или повторное подключение по URL-хэшу */
  joinFromLocationHash(params: { hash: string; hasLocalMap: boolean }): Promise<boolean>;
  /** Завершение сессии и освобождение сетевых каналов */
  stopSession(): void;
  /** Проверка мягкой блокировки узла удалённым соавтором */
  isNodeBusyByRemotePeer(nodeId: string): boolean;
  /** Сброс следования за чужой камерой при ручном панорамировании/зуме */
  onManualViewportInteraction(): void;
  /** Публикация локального курсора, выделения и камеры */
  publishAwareness(patch?: { cursorWorld?: Point | null }): void;
  /** Слот кнопки/поповера в верхней панели редактора */
  renderToolbarControl(): React.ReactNode;
  /** Слот оверлея курсоров и бейджей поверх SVG-холста */
  renderCanvasOverlay(doc: MapDocument): React.ReactNode;
  /** Экран ожидания первичной синхронизации для гостя без локальной копии карты */
  renderGuestHandshakeScreen(params: {
    onNavigateDashboard: () => void;
    onRetryJoin: () => void;
  }): React.ReactNode;
  /** Опубликовать или обновить Эфирный побег в изолированном слое предложений */
  upsertFieldProposal?(proposal: FieldGhostProposal): void;
  /** Растворить (удалить) Эфирный побег без следа в истории основного графа */
  dissolveFieldProposal?(proposalId: string): void;
  /** Привить Эфирный побег в основной граф с сохранением его исходного id и удалить из слоя предложений */
  graftFieldProposal?(
    proposalId: string,
    options?: { mode?: 'default' | 'plant-as-seed' },
  ): GraftedProposalOutcome | null;
  /** Переключить фазу поля ('convergence' | 'divergence') и опциональный такт таймера */
  setFieldPhase?(phase: CoThinkingFieldPhase, durationSec?: number | null): void;
  /** Обновить состояние орбитальной Личной поляны участника */
  upsertPersonalGlade?(glade: Omit<PersonalGladeState, 'updatedAt'>): void;
  /** Послать осознанный жест «Маяк внимания / Показать сюда» на узел или точку холста */
  emitAttentionBeacon?(target: { nodeId?: string; worldPoint?: Point }): void;
  /** Опубликовать или снять приглашение круга в свой семантический луч Spotlight */
  setLocalSharedSpotlight?(rootNodeIds: string[] | null): void;
  /** Добровольно войти в луч докладчика или вернуться в личный луч (null) */
  setSubscribedSpotlightUser?(userId: string | null): void;
}

export interface CollabProviderContribution {
  id: string;
  hasInviteInLocationHash(hash: string): boolean;
  createSession(params: { mapId: string; editor: EditorController }): CollabSessionPort;
}

export interface FileViewerRenderContext {
  file: AttachedFile;
  bytes: Uint8Array;
  objectUrl: string | null;
  isDark: boolean;
  onDownload: () => void;
  onClose: () => void;
  /** Извлечь вложенный файл (например, из ZIP-архива) прямо на холст активной карты как Свободный узел */
  onExtractFileToCanvas?: (entryFile: File) => Promise<void> | void;
}

export interface MarkdownCodeBlockRenderContext {
  /** Нормализованное имя языка fenced-блока Markdown в нижнем регистре (например, 'mermaid') */
  language: string;
  /** Исходный текст внутри fenced-блока */
  code: string;
  /** Активна ли тёмная тема интерфейса */
  isDark: boolean;
  /** Имя исходного документа или заметки (если известно) */
  sourceFileName?: string;
  /** Извлечь артефакт/файл блока прямо на холст активной карты */
  onExtractFileToCanvas?: (entryFile: File) => Promise<void> | void;
}

/**
 * Порт расширения рендеринга fenced-блоков кода внутри Markdown-документов и заметок.
 * Позволяет плагинам превращать языковые блоки в интерактивные виджеты без зависимости
 * ядра или просмотрщика Markdown от конкретных плагинов.
 */
export interface MarkdownCodeBlockContribution {
  id: string;
  /** Список поддерживаемых идентификаторов языков без учёта регистра */
  languages: string[];
  /** Чем выше приоритет, тем раньше выбирается рендерер при совпадении языка */
  priority?: number;
  canHandle?: (language: string, code: string) => boolean;
  renderBlock: (ctx: MarkdownCodeBlockRenderContext) => React.ReactNode;
}

export interface MarkdownNoteRenderOptions {
  isDark?: boolean;
  sourceFileName?: string;
  onExtractFileToCanvas?: (entryFile: File) => Promise<void> | void;
  /** Если передан, кнопка «Правка» переключает заметку в режим редактирования вместо показа исходника */
  onChange?: (source: string) => void;
  /** Открыть сразу в режиме редактирования (например, для новой пустой заметки) */
  initialEditMode?: boolean;
  /** Вынести выделенный фрагмент или списки из заметки в дочерние ветки узла */
  onExtractToBranches?: (selectedText?: string) => void;
}

export interface HtmlNoteRenderOptions {
  isDark?: boolean;
  sourceFileName?: string;
  /** Если передан, кнопка «Правка» переключает HTML-контент в режим редактирования вместо просмотра кода */
  onChange?: (source: string) => void;
  /** Открыть сразу в режиме редактирования (например, для пустого HTML-узла) */
  initialEditMode?: boolean;
}

/**
 * Порт расширения просмотрщиков прикреплённых файлов (Split-Screen Preview).
 * Плагины регистрируют обработчики для .md, .docx/.docs, .txt, .pdf и любых кастомных форматов.
 */
export interface FileViewerContribution {
  renderMarkdownNote?: (source: string, options?: MarkdownNoteRenderOptions) => React.ReactNode;
  renderHtmlNote?: (source: string, options?: HtmlNoteRenderOptions) => React.ReactNode;
  id: string;
  label: string;
  /** Чем выше приоритет, тем раньше выбирается вьюер при совпадении */
  priority?: number;
  canHandle: (file: AttachedFile) => boolean;
  renderViewer: (ctx: FileViewerRenderContext) => React.ReactNode;
}

/**
 * Порт расширения форматов импорта карт (.mmap, .mytx, .mm, .xmind и др.).
 */
export interface MapImporterContribution {
  id: string;
  label: string;
  /** Расширения файлов с точкой в нижнем регистре (например, ['.mmap']) */
  extensions: string[];
  canImport: (fileName: string) => boolean;
  importBuffer: (buffer: ArrayBuffer | Uint8Array, fileName: string) => GeneratedTemplateBundle;
}

/**
 * Контекст редактора, передаваемый UI-расширениям плагинов (Toolbar, Canvas, Inspector).
 */
export interface CanvasFoldView {
  /** Maps hidden members to the visible representative on this canvas. */
  hidden: ReadonlyMap<string, string>;
  expanded: ReadonlySet<string>;
  toggle: (id: string) => void;
  visible: ReadonlySet<string>;
}

export interface PluginEditorContext {
  canvasFolds?: CanvasFoldView;
  collabSession?: CollabSessionPort | null;
  onOpenLinkedMap?: (mapId: string, focusNodeId?: string) => void | Promise<void>;
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  onOpenAttachedFiles?: (
    files: AttachedFile[],
    activeIndex: number,
    sourceLabel?: string,
  ) => void;
  onOpenInspectorTab?: (tab: 'style' | 'content') => void;
  /** Высадить грань развилки `⑂ [ А | Б ]` в новое дочернее пространство (`Sprout Space ✧`) */
  onSproutForkVariant?: (parentNodeId: string, variantId: string) => Promise<void> | void;
  /** Передать набор узлов карты в поверхность Горизонта (`✧ Горизонт`) */
  onSendNodesToHorizon?: (nodeIds: string[]) => void;
  /** Список сводок локальных карт пространства для многоуровневого `rollupSubmapPulse` */
  availableMaps?: MapSummary[];
}

export type ToolbarControlPlacement = 'header-lens' | 'epistemic-optic' | 'creation-dock';

export interface EpistemicOpticProjectionContext extends PluginEditorContext {
  collabSession?: CollabSessionPort | null;
  onExitProjection: () => void;
}

/**
 * Декларативный паспорт методологической оптики мышления (AQAL, Проверка опор, ⚖ Полюса, ТРИЗ,
 * 6 шляп де Боно и др.), позволяющий сворачивать произвольное число оптик в единый O(1)
 * мультиплексор «Оптика ▾» на центральном острове шапки в режиме InStream.
 */
export interface EpistemicOpticDescriptor {
  /** Пример для подсказки. Графика внутри SVG с viewBox 0 0 280 112. */
  hint?: { question: string; explanation: string; art: React.ReactNode };
  /** Краткое имя для активной пилюли в центре шапки (например, 'AQAL', 'Опоры', '⚖ Полюса') */
  shortLabel: string;
  /** Полное название методологической оптики для каталога */
  title: string;
  /** Пояснение, что именно подсвечивает или структурирует эта оптика */
  description?: string;
  /** Фирменный акцентный цвет активной оптики */
  accentColor?: string;
  /** Опциональная кастомная иконка (14–16px) */
  icon?: React.ReactNode;
  /** Активна ли данная оптика на текущем документе (или в локальном UI-состоянии зрителя) */
  isActive: (doc: MapDocument, editor?: EditorController) => boolean;
  /** Переключить активность оптики */
  onToggle: (ctx: PluginEditorContext) => void;
  /**
   * Опциональный слот полноэкранной проекционной сцены (например, силовая арена `⚖ Полюса`),
   * делегируемый из `map.$mapId.tsx` без мутации 4 канонических `WorkspaceViewMode` и без влияния на Yjs.
   */
  renderProjectionStage?: (ctx: EpistemicOpticProjectionContext) => React.ReactNode;
}

/**
 * Описание контекстной панели инструмента в нижнем доке:
 * визуально вырастает непосредственно над иконкой активного инструмента (`anchorToolId`)
 * и сливается с ней единым силуэтом.
 */
export interface DockContextShelfDescriptor {
  id: string;
  /** Значение `data-dock-tool-id` кнопки-источника в доке, с которой сливается панель */
  anchorToolId: string;
  /** Акцентный цвет подсветки и контура перетекания (например, '#38bdf8' или '#eab308') */
  accentColor?: string;
  /** Приоритет отображения при нескольких активных контекстах (выше — важнее) */
  priority?: number;
  /** Дополнительные CSS-классы контейнера панели */
  className?: string;
  /** ARIA-метка контекстной панели */
  ariaLabel: string;
  /** Обработчики удержания hover-моста для раскрывающихся при наведении дочерних панелей */
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  /** Содержимое контекстной панели */
  content: React.ReactNode;
}

/**
 * Элемент объединённого меню создания («+») в нижнем доке, предоставляемый плагином
 * (например, «Заметка» из плагина заметок-листков).
 */
export interface CreationMenuItemDescriptor {
  id: string;
  label: string;
  title?: string;
  shortcut?: string;
  badge?: string | number;
  accentColor?: string;
  disabled?: boolean;
  icon: React.ReactNode;
  /** Создаёт сущность на холсте и возвращает её мировые координаты для центрирования камеры */
  onCreate: () => Point | null | void;
}

export type CanvasCreateItemCategory =
  | 'thought'
  | 'media'
  | 'capture'
  | 'plugin';

export interface CanvasCreateCapabilityStatus {
  /** Доступно ли создание данного вида узла в текущем браузере / окружении / режиме карты */
  available: boolean;
  /** Причина недоступности для подсказки (например, 'Микрофон недоступен') */
  reason?: string;
  /** Скрывать элемент целиком, если возможность не поддерживается (по умолчанию false — disabled) */
  hideWhenUnavailable?: boolean;
}

export interface CanvasCreateActionContext extends PluginEditorContext {
  /** Мировые координаты точки на холсте, куда должен быть помещён создаваемый узел */
  worldPoint: Point;
  /** Экранные координаты точки удержания (для позиционирования дочерних рекордеров/окон) */
  clientPoint: Point;
  /** Закрыть Пульт Создания */
  closePad: () => void;
}

/**
 * Декларативный элемент «Пульта Создания» при удержании на пустом пространстве холста.
 * Позволяет плагинам добавлять новые виды создаваемых узлов (Фото, Файловый ресурс,
 * Аудиозапись, Видеозапись, AI-узлы, Коннекторы) с учётом возможностей браузера/устройства.
 */
export interface CanvasCreateItemContribution {
  id: string;
  label: string;
  subtitle?: string;
  category?: CanvasCreateItemCategory;
  /** Порядок отображения в пульте (Core: 10..20, Фото/Файл: 30..40, Запись: 50..60, Прочее: 70+) */
  order?: number;
  accentColor?: string;
  icon: React.ReactNode;
  /** Динамическая проверка возможностей браузера/устройства/режима карты */
  resolveCapability?: (ctx: { doc: MapDocument }) => CanvasCreateCapabilityStatus;
  /** Декларативный системный выбор файлов с диска / галереи (100% совместимость с User Activation) */
  filePicker?: {
    accept?: string;
    multiple?: boolean;
    capture?: 'user' | 'environment';
    onFilesSelected: (files: File[], ctx: CanvasCreateActionContext) => Promise<void> | void;
  };
  /** Императивное действие (мгновенное создание узла, запуск рекордера аудио/видео и т.п.) */
  onSelect?: (ctx: CanvasCreateActionContext) => Promise<void> | void;
}

/**
 * Порт расширения кнопок/переключателей панелей редактора:
 * - `'header-lens'` (по умолчанию) — переключатель режима/линзы документа в правой части шапки.
 * - `'creation-dock'` — инструмент создания сущностей на холсте в основном доке созидания.
 */
export interface ToolbarControlContribution {
  renderHome?: (context: { shorePhase: 'rhythm' | 'rest' | 'score' | null }) => React.ReactNode;
  id: string;
  placement?: ToolbarControlPlacement;
  /** Декларативное описание методологической оптики для мультиплексора центрального острова */
  opticMeta?: EpistemicOpticDescriptor;
  render: (ctx: PluginEditorContext) => React.ReactNode;
  /** Элементы создания для объединённой брендированной кнопки «+» в нижнем доке */
  getCreationMenuItems?: (ctx: PluginEditorContext) => CreationMenuItemDescriptor[];
  /** Подписка на внешнее UI-состояние плагина для реактивного обновления контекстной полки */
  subscribeContextShelf?: (listener: () => void) => () => void;
  /** Возвращает описание контекстной панели над кнопкой инструмента, если контекст активен */
  resolveContextShelf?: (ctx: PluginEditorContext) => DockContextShelfDescriptor | null;
}

export interface StandaloneSvgOverlayLayer {
  underlaySvg?: string;
  overlaySvg?: string;
  bounds?: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

/**
 * Порт расширения слоёв холста (подложка/верхний слой в мировых координатах SVG и плавающие HUD-виджеты).
 */
export interface CanvasOverlayContribution {
  id: string;
  nodeCompositions?: (doc: MapDocument) => ReadonlyMap<string, readonly string[]>;
  renderWorldUnderlay?: (
    ctx: PluginEditorContext & { zoom: number; spacePressed?: boolean },
  ) => React.ReactNode;
  renderWorldOverlay?: (
    ctx: PluginEditorContext & { zoom: number; spacePressed?: boolean },
  ) => React.ReactNode;
  renderHudOverlay?: (ctx: PluginEditorContext) => React.ReactNode;
  onCanvasBackgroundDoubleClick?: (
    ctx: PluginEditorContext & {
      worldPoint: Point;
      event: React.MouseEvent<SVGSVGElement>;
    },
  ) => boolean | void;
  /**
   * Сброс плагинного выделения объектов на холсте при клике на пустой фон или выборе ветки.
   */
  onCanvasBackgroundClearSelection?: () => void;
  /**
   * Перехват клика по значку портала подкарты на узле холста.
   * Возврат `true` означает, что плагин обработал клик самостоятельно (например, показал пульт
   * выбора «Перейти в карту» / «Открыть справа»); иначе ядро выполняет стандартный переход.
   */
  onSubmapPortalClick?: (
    ctx: PluginEditorContext & {
      nodeId: string;
      linkedMapId: string;
      linkedMapTitle?: string;
      clientPoint: Point;
      modifiers: {
        altKey: boolean;
        metaKey: boolean;
        ctrlKey: boolean;
        shiftKey: boolean;
      };
      onNavigate: () => void;
      onOpenInSplit?: () => void;
    },
  ) => boolean | void;
  /**
   * Обработка выделения прямоугольной рамкой (marquee) на холсте для объектов плагина.
   */
  onCanvasMarqueeSelect?: (ctx: {
    doc: MapDocument;
    editor: EditorController;
    worldRect: { minX: number; minY: number; maxX: number; maxY: number };
    mode: 'replace' | 'add' | 'toggle';
    phase: 'start' | 'move' | 'end';
  }) => void;
  /**
   * Перехват брошенных (Drag & Drop) или вставленных из буфера (Paste) медиа/файлов на холст.
   */
  onCanvasExternalFiles?: (
    ctx: PluginEditorContext & {
      files: File[];
      worldPoint: Point;
      targetNodeId: string | null;
      /** Если задан — первый вставленный файл заменяет контент этого узла (например, при Ctrl/Cmd+V во время инлайн-редактирования). */
      replaceNodeId?: string | null;
      /** Пользовательская подпись из черновика инлайн-редактора (если это не текст-заглушка). */
      captionOverride?: string;
      source: 'drop' | 'paste';
    },
  ) => Promise<boolean> | boolean;
  /**
   * Вставка текстового или ссылочного контента из буфера обмена на свободное место холста
   * (когда в дереве карты не выделен целевой узел).
   */
  onCanvasPasteContent?: (
    ctx: PluginEditorContext & {
      content: ContentPayload;
      fallbackRepresentation?: FallbackRepresentation;
      worldPoint: Point;
    },
  ) => boolean;
  /**
   * Проверяет, может ли плагин превратить отсоединённые крайние листья дерева в свободные заметки на холсте.
   */
  canConvertDetachedLeafToNote?: (ctx: {
    doc: MapDocument;
    nodeIds: string[];
  }) => boolean;
  /**
   * Превращает отсоединённые с зажатым модификатором крайние листья дерева в заметки на холсте.
   */
  onConvertDetachedLeafToNote?: (ctx: {
    doc: MapDocument;
    editor: EditorController;
    items: Array<{ nodeId: string; worldPoint: Point }>;
    inTransaction?: boolean;
  }) => boolean;
  renderStandaloneSvgLayer?: (ctx: {
    doc: MapDocument;
    isDarkTheme: boolean;
    resolveAssetDataUrl?: (assetId?: string) => string | null;
  }) => StandaloneSvgOverlayLayer | null;
}

/**
 * Порт расширения секций инспектора свойств и контекстного меню узла.
 */
export interface InspectorSectionContribution {
  id: string;
  nodeTab?: 'content' | 'thinking';
  renderNodeSection?: (
    ctx: PluginEditorContext & { node: MindNode; selectedNodeIds: string[] },
  ) => React.ReactNode;
  renderRelationshipSection?: (
    ctx: PluginEditorContext & { relationship: Relationship; selectedRelIds: string[] },
  ) => React.ReactNode;
  renderNodePopupStrip?: (
    ctx: PluginEditorContext & { node: MindNode; onClosePopup: () => void },
  ) => React.ReactNode;
}

export type {
  GizmoClickModifiers,
  GizmoIntentDescriptor,
  GizmoSemanticSlot,
  NodeGizmoOrbContext,
  NodeGizmoOrbLocalOffset,
  NodeGizmoRendererContribution,
  NodeGizmoRendererProps,
  NodeInteractionProfile,
  ResolvedNodeGizmoModel,
};

/**
 * Порт расширения сценариев контекстного пульта узла на холсте.
 * Поддерживает как декларативное описание сценария (`resolveIntent` с семантическим слотом, тоном и пиктограммой `renderGlyph`,
 * совместимое с любыми сменными UI-скинами пульта и автоматическим перетеканием в меню «•••»),
 * так и низкоуровневый SVG-рендеринг `renderOrb`.
 */
export interface NodeGizmoContribution {
  id: string;
  label?: string;
  /** Приоритет попадания в бюджет видимых сфер пульта (выше — важнее) */
  priority?: number;
  /** Предпочитаемый адаптивный слот пульта ('inner-upper' | 'inner-lower' | 'outward-aux') */
  preferredSlot?: GizmoSemanticSlot;
  /** Радиус кнопки в локальных единицах пульта для расчёта бесшовного hover hit-bridge */
  hitRadius?: number;
  /** Определяет, осмысленен ли данный сценарий для текущего узла и его контекстного профиля */
  isApplicable: (ctx: {
    doc: MapDocument;
    node: MindNode;
    profile: NodeInteractionProfile;
  }) => boolean;
  /**
   * Декларативный резолвер интента (рекомендуемый способ): отделяет сценарий и жесты от раскладки и UI-скина пульта.
   */
  resolveIntent?: (
    ctx: NodeGizmoOrbContext,
  ) => Omit<GizmoIntentDescriptor, 'id' | 'reservedCore'> | null;
  /**
   * Опциональная подписка на активную drag-сессию плагина + возврат ID удерживаемого узла,
   * чтобы пульт оставался видимым на узле во время выноса курсора далеко по дуге.
   */
  subscribePinnedNodeId?: (listener: () => void) => () => void;
  getPinnedNodeId?: () => string | null;
  /** Выполнение действия одним кликом (для низкоуровневого режима и overflow-полосы меню «•••») */
  onExecute?: (ctx: NodeGizmoOrbContext, modifiers: GizmoClickModifiers) => void;
  /** Низкоуровневое переопределение локального смещения (для обратной совместимости с renderOrb) */
  resolveLocalOffset?: (ctx: NodeGizmoOrbContext) => NodeGizmoOrbLocalOffset;
  /** Низкоуровневый SVG-рендеринг кнопки в локальных координатах (0, 0) */
  renderOrb?: (ctx: NodeGizmoOrbContext) => React.ReactNode;
}

/**
 * Динамический чип фильтрации в панели «Структура и поиск» (OutlineDrawer).
 */
export interface OutlineFilterChip {
  id: string;
  label: string;
  activeColor?: string;
  matchesNode: (doc: MapDocument, node: MindNode) => boolean;
  matchesRelationship?: (doc: MapDocument, rel: Relationship) => boolean;
}

export interface OutlineFilterContribution {
  id: string;
  getFilterChips: (doc: MapDocument) => OutlineFilterChip[];
}

export interface FastCaptureBubbleAnchorPoint {
  id: string;
  x: number;
  y: number;
  radius: number;
  depth: number;
  groupRootId: string;
}

export interface FastCaptureAddonContext {
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  captureTargetId: string;
  setCaptureTargetId: (nodeId: string) => void;
  focusInput: () => void;
}

export interface FastCaptureStageOverlayContext extends FastCaptureAddonContext {
  bubbles: readonly FastCaptureBubbleAnchorPoint[];
  bubblesById: ReadonlyMap<string, FastCaptureBubbleAnchorPoint>;
}

/**
 * Порт расширения режима скоростного сбора мыслей (`Поток / Пузыри` `FastCaptureView`):
 * контрол в нижнем пульте, опциональный SVG-слой внутри облака пузырей (например, ореолы Эфирных созвездий)
 * и опциональная плавающая HUD-панель над пультом ввода.
 */
export interface FastCaptureAddonContribution {
  id: string;
  renderDockControl: (ctx: FastCaptureAddonContext) => React.ReactNode;
  /** Действие рядом с полем ввода, доступное и при закрытых инструментах. */
  renderInputControl?: (ctx: FastCaptureAddonContext) => React.ReactNode;
  renderStageSvgOverlay?: (ctx: FastCaptureStageOverlayContext) => React.ReactNode;
  renderDockPanel?: (ctx: FastCaptureAddonContext) => React.ReactNode;
  renderFloatingHud?: (ctx: FastCaptureAddonContext) => React.ReactNode;
}

/**
 * Порт расширения закрепляемых действий для пользовательской Fast-панели инструментов.
 */
export interface QuickActionContribution {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  /** Краткое пояснение в каталоге настройки: при каком условии контекстный инструмент появляется на панели */
  whenHint?: string;
  renderIcon: () => React.ReactNode;
  isActive?: (doc: MapDocument, selectedNodeIds?: string[]) => boolean;
  /** Определяет, имеет ли инструмент бизнес-смысл в текущем состоянии карты и выделения (если false — скрывается с панели) */
  isApplicable?: (doc: MapDocument, selectedNodeIds: string[]) => boolean;
  isDisabled?: (doc: MapDocument, selectedNodeIds: string[]) => boolean;
  run: (ctx: PluginEditorContext & { selectedNodeIds: string[] }) => void;
}

export type ContentRenderSurface = 'node-box' | 'node-central' | 'node-organic' | 'sticky-leaflet';

export interface ContentTextStyle {
  fontSize?: number;
  fontFamily?: string;
  bold?: boolean;
  italic?: boolean;
  /** Мягкое оптическое приглушение подписи на дальнем масштабе (не затрагивает само изображение) */
  opacity?: number;
}

/**
 * Порт расширения рендереров и обработчиков полиморфного контента (`ContentPayload`) для узлов и заметок-листков.
 * Если плагин отключён или не найден, ядро автоматически рисует `FallbackRepresentation`.
 */
export interface ContentHandlerContribution {
  id: string;
  /** Поддерживаемые типы контента (например, ['audio', 'video'] или ['plugin:diagram']) */
  contentTypes: string[];
  canHandle?: (content: ContentPayload) => boolean;
  measure?: (ctx: {
    doc: MapDocument;
    content: ContentPayload;
    fallback: FallbackRepresentation;
    surface: ContentRenderSurface;
    textStyle?: ContentTextStyle;
  }) => { width: number; height: number } | null;
  renderWorldSvg?: (ctx: {
    doc: MapDocument;
    editor: EditorController;
    ownerId: string;
    ownerKind: 'node' | 'leaflet';
    content: ContentPayload;
    fallback: FallbackRepresentation;
    width: number;
    height: number;
    accentColor: string;
    textColor: string;
    textStyle?: ContentTextStyle;
    isDark: boolean;
    surface: ContentRenderSurface;
    onOpenAttachedFiles?: (
      files: AttachedFile[],
      activeIndex: number,
      sourceLabel?: string,
    ) => void;
  }) => React.ReactNode;
  renderStandaloneSvg?: (ctx: {
    doc: MapDocument;
    content: ContentPayload;
    fallback: FallbackRepresentation;
    width: number;
    height: number;
    accentColor: string;
    textColor: string;
    textStyle?: ContentTextStyle;
    isDark: boolean;
    resolveAssetDataUrl: (assetId?: string) => string | null;
    surface: ContentRenderSurface;
  }) => string | null;
}

export interface CanvasAttentionMaskInput {
  doc: MapDocument;
  selectedNodeIds: string[];
  hoveredNodeId?: string | null;
  editingNodeId?: string | null;
  viewMode: WorkspaceViewMode;
  captureTargetId?: string | null;
}

/**
 * Результат расчёта визуальной маски внимания (Spotlight / Subtree Dimming) для активного холста.
 * Значения прозрачности лежат в диапазоне (0..1], где 1 — полный фокус, < 1 — мягкое периферийное приглушение.
 */
export interface ResolvedCanvasAttentionMask {
  /** Семантический идентификатор активного оптического профиля */
  profileId: string;
  /** Акцентный цвет ореола и маркеров фокуса */
  accentColor: string;
  /** Базовый уровень прозрачности дальней периферии */
  peripheralOpacity: number;
  /** Узлы-якоря текущего намерения карты */
  anchorNodeIds: ReadonlySet<string>;
  /** Корневые узлы активного луча фокуса */
  focusRootIds: ReadonlySet<string>;
  /** Возвращает целевую прозрачность (0..1] для узла дерева или свободного узла холста */
  getNodeOpacity: (nodeId: string) => number;
  /** Возвращает целевую прозрачность (0..1] для входящей ветви узла `parent -> nodeId` */
  getBranchOpacity: (nodeId: string) => number;
  /** Возвращает целевую прозрачность (0..1] для перекрёстной связи `Relationship` */
  getRelationshipOpacity: (rel: Relationship) => number;
  /** Возвращает целевую прозрачность (0..1] для облачной границы поддерева `Boundary` */
  getBoundaryOpacity: (nodeId: string) => number;
  /**
   * Если `true`, маска не перекрывает нижележащие линзы меньшего приоритета, а композируется с ними
   * через покомпонентный минимум прозрачности (например, мягкая завеса чужой поляны поверх личного Spotlight).
   */
  composeWithLowerPriority?: boolean;
}

/**
 * Порт расширения визуальной фокусировки внимания на холсте (Spotlight / Subtree & Intention Lens).
 * Позволяет плагинам управлять оптикой внимания на всех живых поверхностях (Organic, Speed, Radial, Fast Capture)
 * без нарушения правила зависимостей Clean Architecture (MIT Core не зависит от плагинов).
 */
export interface CanvasAttentionLensContribution {
  id: string;
  priority?: number;
  /** Подписка на внешнее реактивное состояние линзы внимания */
  subscribe: (listener: () => void) => () => void;
  /** Ревизия/снимок внешнего состояния для `useSyncExternalStore` */
  getRevision: () => string | number;
  /** Вычисляет маску внимания для текущего состояния документа и выделения, либо `null`, если приглушение выключено */
  resolveAttentionMask: (ctx: CanvasAttentionMaskInput) => ResolvedCanvasAttentionMask | null;
}

export interface HorizonContextSuggestion {
  contextSurface: string;
  rationale?: string;
}

export interface HorizonProjectionDraft {
  contextSurface: string;
  title: string;
  summary?: string;
  /** ID узлов исходной карты, питающих данную возможность */
  sourceNodeIds: string[];
  /** Вопросы-семена или опорные концепты для посева при проращивании новой карты */
  suggestedSeeds?: string[];
}

/**
 * Абстрактный порт провайдера контекстных проекций и синтеза Горизонта (Clean Architecture Port).
 * Позволяет подключать внешние аналитические или когнитивные движки без зависимости ядра от их реализации.
 */
export interface HorizonProjectorContribution {
  id: string;
  label: string;
  locality?: CoThinkingProviderLocality;
  isConfigured?: () => boolean;
  suggestContextSurfaces?: (ctx: {
    doc: MapDocument;
    focusNodeIds?: string[];
    signal?: AbortSignal;
  }) => Promise<HorizonContextSuggestion[]>;
  projectKnowledgeToContext: (ctx: {
    doc: MapDocument;
    targetContext: string;
    focusNodeIds?: string[];
    signal?: AbortSignal;
  }) => Promise<HorizonProjectionDraft[]>;
  /** 1-клик кристаллизация общего Мы-Намерения из личных граней участников круга и ветвей карты */
  crystallizeWeIntention?: (ctx: {
    doc: MapDocument;
    facets?: ParticipantFacet[];
    focusNodeIds?: string[];
    stylePolicy?: CoThinkingStylePolicy;
    signal?: AbortSignal;
  }) => Promise<WeIntentionCandidateDraft[]>;
}

export type CoThinkingSpatialIntent =
  | 'unfold'
  | 'optic-challenge'
  | 'soil-questions'
  | 'bridge-selection'
  | 'synthesize-cluster'
  | 'custom-question'
  | 'free-observation'
  | 'document-extract'
  | 'document-verify'
  | 'quote-crystallize'
  | 'document-submap'
  | 'fast-capture-constellations'
  | 'voice-stream-atomize'
  | 'crystallize-intention'
  | 'red-team-assumptions'
  | 'triz-split';

export type CoThinkingProviderLocality = 'loopback' | 'remote';

export interface ActiveDocumentPromptContext {
  assetId: string;
  fileName: string;
  ownerNodeId?: string | null;
  textExcerpt: string;
  selectedQuote?: string;
}

export interface CoThinkingContextPolicy {
  scope: 'focus-subtree' | 'neighborhood';
  includeNotes: boolean;
  includeDocuments: boolean;
}

export interface CoThinkingStylePolicy {
  language: 'auto' | 'ru' | 'en';
  density: 'concise' | 'detailed';
}

/**
 * Кастомные директивы из `Lens & Archetype Studio` (Волна 5), передаваемые провайдеру
 * при активной пользовательской оптике и/или пользовательском архетипе сомыслителя.
 */
export interface CoThinkingCustomPromptDirectives {
  customOpticId?: string;
  customOpticName?: string;
  customOpticAnglePrompt?: string;
  customArchetypeId?: string;
  customArchetypeName?: string;
  customArchetypePersonaPrompt?: string;
}

export interface CoThinkingBeaconRequest {
  doc: MapDocument;
  archetype: CoThinkingAgentArchetype;
  opticId?: string;
  focusNodeIds: string[];
  facets?: ParticipantFacet[];
  fieldPhase: CoThinkingFieldPhase;
  intent?: CoThinkingSpatialIntent;
  promptNote?: string;
  activeDocument?: ActiveDocumentPromptContext;
  contextPolicy?: CoThinkingContextPolicy;
  stylePolicy?: CoThinkingStylePolicy;
  customDirectives?: CoThinkingCustomPromptDirectives;
  signal?: AbortSignal;
}

export interface CoThinkingDialogueTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface CoThinkingDialogueRequest {
  doc: MapDocument;
  archetype: CoThinkingAgentArchetype;
  opticId?: string;
  focusNodeIds: string[];
  facets?: ParticipantFacet[];
  messages: CoThinkingDialogueTurn[];
  activeDocument?: ActiveDocumentPromptContext;
  contextPolicy?: CoThinkingContextPolicy;
  stylePolicy?: CoThinkingStylePolicy;
  customDirectives?: CoThinkingCustomPromptDirectives;
  signal?: AbortSignal;
}

export interface CoThinkingDialogueReply {
  replyText: string;
  referencedNodeIds: string[];
  crystallizedProposals: FieldGhostProposal[];
}

/**
 * Абстрактный порт провайдера когнитивных агентов-сомыслителей для оси Круга со-мышления (Clean Architecture Port).
 * Позволяет подключать локальные или удалённые аналитические движки в одиночном и групповом поле без зависимости ядра от их реализации.
 */
export interface CoThinkingAgentContribution {
  id: string;
  label: string;
  /** Контур провайдера: `'loopback'` (`localhost` / `127.0.0.1`) или `'remote'` (внешний/Edge узел) */
  locality?: CoThinkingProviderLocality;
  /** Готов ли провайдер к работе с текущими настройками пользователя */
  isConfigured?: () => boolean;
  supportedArchetypes: CoThinkingAgentArchetype[];
  invokeOnField: (req: CoThinkingBeaconRequest) => Promise<FieldGhostProposal[]>;
  /** Опциональный режим контекстного диалога у ветви («✦ Диалог у ветви») с кристаллизацией выжимок в побеги */
  converseOnField?: (req: CoThinkingDialogueRequest) => Promise<CoThinkingDialogueReply>;
}

export type SettingsSectionPlacement = 'intelligence' | 'general';

export interface SettingsSectionRenderContext {
  isDark: boolean;
  editor?: EditorController;
}

/**
 * 19-й порт расширения секций глобального окна настроек `AppSettingsModal` (Clean Architecture Port).
 * Позволяет плагинам подключать карточки настроек провайдеров (например, `localhost Ollama` или коммерческий контур)
 * без знания MIT-ядра о деталях их транспорта или авторизации.
 */
export interface SettingsSectionContribution {
  id: string;
  title: string;
  placement?: SettingsSectionPlacement;
  order?: number;
  render: (ctx: SettingsSectionRenderContext) => React.ReactNode;
}

export interface FilePreviewAssistantContext {
  doc: MapDocument;
  editor: EditorController;
  collabSession?: CollabSessionPort | null;
  file: AttachedFile;
  ownerNodeId: string | null;
  extractedText: string;
  hasTextLayer: boolean;
  selectedQuote: string;
  onChangeSelectedQuote: (quote: string) => void;
  isDark: boolean;
  onCreateLinkedSubmap?: (params: {
    ownerNodeId: string;
    submapDoc: MapDocument;
  }) => Promise<void> | void;
}

/**
 * 20-й порт расширения панели действий `Split-Screen` ридера документов (`FilePreviewSplitPane`),
 * позволяющий связывать открытый `.md / .docx / .pdf / .txt` с живым графом без импорта плагинов в MIT Core.
 */
export interface FilePreviewAssistantContribution {
  id: string;
  order?: number;
  renderSplitPaneBar: (ctx: FilePreviewAssistantContext) => React.ReactNode;
}

export interface VoiceTranscriberRequest {
  doc: MapDocument;
  targetNodeId: string;
  /** Сырой аудио-фрагмент (например, `audio/webm` из `MediaRecorder`), если запись шла через микрофон */
  audioBytes?: Uint8Array;
  mimeType?: string;
  /** Либо уже распознанный браузером черновой текст речи для умной нарезки на атомарные пузыри */
  rawTranscript?: string;
  language?: 'auto' | 'ru' | 'en';
  signal?: AbortSignal;
}

export interface VoiceTranscriberResult {
  transcript: string;
  seeds: AtomicVoiceSeedDraft[];
}

/**
 * 21-й порт расширения голосового посева идей (`Voice Fast Capture`) в режиме `Поток / Пузыри`.
 * Поддерживает как локальные петлевые движки (`locality: 'loopback'`), так и внешние STT-контуры (`locality: 'remote'`),
 * строго подчиняясь политике приватности карты `doc.settings.aiAccessPolicy`.
 */
export interface VoiceTranscriberContribution {
  id: string;
  label: string;
  locality?: CoThinkingProviderLocality;
  isConfigured?: () => boolean;
  /** Способен ли провайдер принимать бинарный аудио-чанк `audioBytes` (STT), а не только текст */
  acceptsAudioBytes?: boolean;
  transcribeAndAtomize: (req: VoiceTranscriberRequest) => Promise<VoiceTranscriberResult>;
}

export interface BranchArtifactSynthesisRequest {
  doc: MapDocument;
  focusNodeIds: string[];
  format: BranchArtifactFormat;
  opticId?: string;
  customInstruction?: string;
  contextPolicy?: CoThinkingContextPolicy;
  stylePolicy?: CoThinkingStylePolicy;
  customDirectives?: CoThinkingCustomPromptDirectives;
  signal?: AbortSignal;
}

export interface BranchArtifactSynthesisResult {
  /** Опциональный предварительно выданный ID артефакта (например, серверный Authority ProID) */
  id?: string;
  title: string;
  fileName: string;
  markdown: string;
  referencedNodeIds: string[];
}

/**
 * 22-й порт расширения сборки чистового документа из ветви или группы ветвей (`Branch -> Document`:
 * `RFC`, `ADR`, `Резюме сессии`, `План действий`), строго подчиняющийся политике приватности карты `doc.settings.aiAccessPolicy`.
 */
export interface ArtifactSynthesizerContribution {
  id: string;
  label: string;
  locality?: CoThinkingProviderLocality;
  isConfigured?: () => boolean;
  synthesizeBranchArtifact: (
    req: BranchArtifactSynthesisRequest,
  ) => Promise<BranchArtifactSynthesisResult>;
}

/**
 * 23-й порт расширения библиотечных методологических плейбуков (`Lens & Archetype Playbooks`)
 * для `Lens & Archetype Studio` (Clean Architecture Port).
 */
export interface CoThinkingPlaybookPackContribution {
  id: string;
  title: string;
  subtitle: string;
  categoryLabel?: string;
  accentColor?: string;
  lenses: CustomEpistemicLensPreset[];
  archetypes: CustomCoThinkerArchetypePreset[];
}

export type SystemOneProviderLocality = 'loopback' | 'in-browser' | 'remote';

export interface SystemOneStreamSedimentRequest {
  doc: MapDocument;
  rawStream: string;
  targetParentId?: string;
  language?: 'auto' | 'ru' | 'en';
  signal?: AbortSignal;
}

export interface SystemOneEmbedTextsRequest {
  texts: string[];
  signal?: AbortSignal;
}

export interface SystemOneDetectAssumptionsRequest {
  doc: MapDocument;
  focusNodeIds?: string[];
  language?: 'auto' | 'ru' | 'en';
  signal?: AbortSignal;
}

export interface SystemOneAssumptionCandidate {
  nodeId: string;
  rationale: string;
  confidence?: number;
}

export interface SystemOneTensionVectorsRequest {
  doc: MapDocument;
  poles: TensionPoleAxis[];
  nodeIds?: string[];
  language?: 'auto' | 'ru' | 'en';
  signal?: AbortSignal;
}

export interface SystemOneCanopyTrunkInput {
  trunkNodeId: string;
  trunkTitle: string;
  digest: string;
  childTexts: string[];
  hasTensionWithParent?: boolean;
}

export interface SystemOneCanopyDriftRequest {
  doc: MapDocument;
  trunks: SystemOneCanopyTrunkInput[];
  language?: 'auto' | 'ru' | 'en';
  signal?: AbortSignal;
}

export interface SystemOneCanopyDriftItem {
  trunkNodeId: string;
  digest: string;
  /** 1-фразовая сжатая сводка кроны для спутникового Semantic LOD (< 0.40x) */
  canopySummary: string;
  /** Опциональная «Трещина тезиса»: если дети переросли или опровергли старый заголовок */
  driftedSuggestedTitle?: string;
  driftRationale?: string;
}

export interface SystemOneNarrativeGlueRequest {
  doc: MapDocument;
  threadTitle: string;
  stations: Array<{
    nodeId: string;
    headline: string;
    relationFromPrev?: string;
  }>;
  language?: 'auto' | 'ru' | 'en';
  signal?: AbortSignal;
}

/**
 * 24-й порт перцептивно-языкового контура `System 1` (Clean Architecture Port).
 * Качественно отделён от рефлексивных диалоговых агентов `System 2` (`CoThinkingAgentContribution`):
 * не придумывает идей от себя, а выполняет быстрый разбор живой речи, полевых связок,
 * семантической гравитации повторов, пред-подсветку допущений, пред-разметку векторов Полюсов,
 * сводки кроны на высоте зума, детекцию дрейфа заголовка, бессубъектную склейку переходов рассказа
 * и векторных представлений с соблюдением `doc.settings.aiAccessPolicy`.
 */
export interface SystemOneContribution {
  id: string;
  label: string;
  locality?: SystemOneProviderLocality;
  isConfigured?: () => boolean;
  /** Перцептивный разбор непрерывной фразы/потока на ядра, полевые связки и повторы */
  sedimentThoughtStream?: (
    req: SystemOneStreamSedimentRequest,
  ) => Promise<StreamSedimentationDraft>;
  /** Компактные семантические векторы текстов для гравитации повторов и валентностей */
  embedTexts?: (req: SystemOneEmbedTextsRequest) => Promise<number[][]>;
  /** Перцептивная пред-подсветка неподтверждённых допущений для оптики `Проверка опор` (Волна II) */
  detectAssumptions?: (
    req: SystemOneDetectAssumptionsRequest,
  ) => Promise<SystemOneAssumptionCandidate[]>;
  /** Быстрая пред-разметка эфирных векторов `+ / −` узлов к полюсам арены `⚖ Полюса` (Волна II) */
  estimateTensionVectors?: (
    req: SystemOneTensionVectorsRequest,
  ) => Promise<Record<string, TensionPoleVector[]>>;
  /** Сжатие 1-фразовых сводок крон для Semantic LOD и детектор дрейфа заголовка родителя (Волна III) */
  summarizeCanopiesAndDrift?: (
    req: SystemOneCanopyDriftRequest,
  ) => Promise<SystemOneCanopyDriftItem[]>;
  /** Бессубъектная языковая склейка переходов между станциями `Маршрута рассказа` (Волна III) */
  glueNarrativeThread?: (
    req: SystemOneNarrativeGlueRequest,
  ) => Promise<Record<string, string>>;
}

/**
 * 25-й порт сменных терминологических профилей интерфейса (Clean Architecture Port).
 * Позволяет внешним модулям регистрировать альтернативные нарративные или предметные словари UI
 * поверх базового культурно-нейтрального когнитивного словаря ядра.
 */
export interface UiLexiconContribution {
  id: string;
  label: string;
  hint?: string;
  dictionary: Partial<UiLexiconDictionary>;
}

/**
 * 26-й порт вкладок и панелей калибровки Лаборатории Admin (Clean Architecture Port).
 * Позволяет внешним модулям встраивать собственные инструменты тонкой настройки, диагностики и калибровки
 * внутрь авторской панели `Admin Workbench` без модификации ядра.
 */
export interface AdminWorkbenchPanelContribution {
  id: string;
  label: string;
  badge?: string;
  order?: number;
  render: () => React.ReactNode;
}

export type { IntegrationCapability } from '../model/integrations';

/** Card extensions receive a narrow view, never the editor or the whole document. */
export interface TaskPanelProps {
  scope: string;
  items: readonly { id: string; title: string; done: boolean }[];
  disabled: boolean;
  accept: (id: string, done: boolean) => void;
  notice: (text: string) => void;
}
export interface FramePanelProps {
  file: string;
  node: string;
  disabled: boolean;
  receive: (
    image: Blob,
    version: string,
    title?: string,
    layers?: unknown,
    at?: string,
  ) => Promise<void>;
  annotate: (text: string) => void;
  notice: (text: string) => void;
}

export interface ExchangePanelProps {
  text: string;
  snapshot?: string;
  review: (packet: Packet, received?: string) => React.ReactNode;
}

/** An adapter receives only the fields approved for one invocation. */
export interface IntegrationContribution extends Connection {
  label: string;
  locality: 'in-browser' | 'loopback' | 'remote';
  exchange?: React.ComponentType<ExchangePanelProps>;
  localExchange?: React.ComponentType<ExchangePanelProps>;
  snapshotProvider?: string;
  tasks?: React.ComponentType<TaskPanelProps>;
  frame?: React.ComponentType<FramePanelProps>;
  watch?: React.ComponentType<{
    fields: string[];
    credential: string;
    disabled: boolean;
    receive: (value: Record<string, unknown>, fields: string[], at: string) => void | Promise<void>;
  }>;
  unavailable?: () => string | undefined;
  expiresAt?: number;
  form?: {
    fields: readonly string[];
    operation: 'read' | 'project';
    credential?: boolean;
    table?: boolean;
  };
  invoke: (
    operation: IntegrationCapability,
    input: Record<string, unknown>,
    signal: AbortSignal,
  ) => Promise<Record<string, unknown>>;
  disconnect?: () => void;
}

/**
 * Декларативный манифест плагина mindmapix.
 * Позволяет сочетать MIT-ядро с плагинами под Apache-2.0 (или сторонними лицензиями).
 */
export type NoteBox = { x: number; y: number; width: number; height: number };
export interface NoteClusterShape {
  members: NoteBox[];
  edges: [number, number][];
  centroid: { x: number; y: number };
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface MindMapixPlugin {
  noteContour?: (shape: NoteClusterShape) => string | undefined;
  integrations?: IntegrationContribution[];
  id: string;
  name: string;
  version: string;
  license: PluginLicenseId;
  description: string;
  enabledByDefault?: boolean;
  /** Опциональный провайдер генерации идентификаторов сущностей */
  idGenerator?: IdGeneratorFn;
  templates?: TemplateContribution[];
  /** Полнотекстовые справочные книги и сценарные путеводители для чтения в Split-Screen */
  guideBooks?: GuideBookContribution[];
  /** Интерактивные треки обучения живым действием (Learning-by-Doing) */
  onboardingTracks?: OnboardingTrackContribution[];
  exporters?: ExporterContribution[];
  importers?: MapImporterContribution[];
  fileViewers?: FileViewerContribution[];
  markdownCodeBlocks?: MarkdownCodeBlockContribution[];
  filePreviewAssistants?: FilePreviewAssistantContribution[];
  contentHandlers?: ContentHandlerContribution[];
  collabProvider?: CollabProviderContribution;
  toolbarControls?: ToolbarControlContribution[];
  /** Элементы «Пульта Создания» при удержании на пустом пространстве холста */
  canvasCreateItems?: CanvasCreateItemContribution[];
  canvasOverlays?: CanvasOverlayContribution[];
  attentionLenses?: CanvasAttentionLensContribution[];
  inspectorSections?: InspectorSectionContribution[];
  outlineFilters?: OutlineFilterContribution[];
  fastCaptureAddons?: FastCaptureAddonContribution[];
  quickActions?: QuickActionContribution[];
  nodeGizmos?: NodeGizmoContribution[];
  /** Сменные UI/UX-рендереры (скины/раскладки) контекстного пульта узла */
  nodeGizmoRenderers?: NodeGizmoRendererContribution[];
  /** Провайдеры контекстной проекции знаний на поверхность Горизонта */
  horizonProjectors?: HorizonProjectorContribution[];
  /** Провайдеры агентов-сомыслителей для одиночного и группового Круга со-мышления */
  coThinkingAgents?: CoThinkingAgentContribution[];
  /** Провайдеры распознавания и атомизации голосового посева (Voice Fast Capture) */
  voiceTranscribers?: VoiceTranscriberContribution[];
  /** Провайдеры сборки чистовых документов из ветвей карты (Branch -> Document) */
  artifactSynthesizers?: ArtifactSynthesizerContribution[];
  /** Библиотечные методологические плейбуки (наборы оптик и архетипов) для Lens & Archetype Studio */
  coThinkingPlaybooks?: CoThinkingPlaybookPackContribution[];
  /** Декларативные карточки настроек плагинов в окне Настроек приложения */
  settingsSections?: SettingsSectionContribution[];
  /** Перцептивно-языковые провайдеры контура `System 1` (седиментация речи, эмбеддинги, физика смысла) */
  systemOne?: SystemOneContribution[];
  /** Опциональные терминологические профили интерфейса (нарративные или отраслевые словари) */
  uiLexicons?: UiLexiconContribution[];
  /** Дополнительные панели тонкой настройки и диагностики в Лаборатории Admin */
  adminPanels?: AdminWorkbenchPanelContribution[];
}
