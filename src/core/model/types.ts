// SPDX-License-Identifier: MIT

import type {
  BuiltinFallbackIcon,
  ContentPayload,
  ContentUnit,
  CoreContentPayload,
  FallbackRepresentation,
  FallbackVisual,
  PluginContentPayload,
} from './content';

export type {
  BuiltinFallbackIcon,
  ContentPayload,
  ContentUnit,
  CoreContentPayload,
  FallbackRepresentation,
  FallbackVisual,
  PluginContentPayload,
};

export type NodeKind = 'central' | 'organic' | 'box';

export type NodePresentation =
  | 'auto'
  | 'frameless-media'
  | 'glyph'
  | 'sticky-note'
  | 'box'
  | 'organic';

export interface NodeProjection {
  /** ID узла дерева, к которому проекционно (по расстоянию) привязан свободный узел */
  anchorNodeId: string;
  /** Смещение центра свободного узла относительно anchorNode.geometry.{x, y} */
  offsetX: number;
  offsetY: number;
}

export type BoxShape =
  | 'rounded'
  | 'rect'
  | 'pill'
  | 'diamond'
  | 'hexagon'
  | 'parallelogram'
  | 'note'
  | 'cloud'
  | 'callout';

export type CentralShape =
  | 'ellipse'
  | 'rounded'
  | 'rect'
  | 'cloud'
  | 'hexagon'
  | 'diamond';

export type WorkspaceViewMode = 'organic' | 'speed' | 'radial' | 'capture';

export type QuadrantSlot = 'ne' | 'se' | 'sw' | 'nw';

export interface Point {
  x: number;
  y: number;
}

export interface ControlPointRel {
  t: number;
  offset: number;
}

export interface NodeLink {
  id: string;
  url: string;
  kind: 'WEB' | 'FILE';
}

export interface BranchImage {
  id: string;
  assetId: string;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  rotation?: number;
}

export interface AttachedFile {
  id: string;
  assetId: string;
  name: string;
  mimeType: string;
  byteSize: number;
}

export interface LegacyTaskMeta {
  startDate?: string;
  dueDate?: string;
  priority?: number;
  completion?: number;
}

export type RelationshipLineStyle = 'dashed' | 'dotted' | 'solid';
export type RelationshipArrowEnds = 'end' | 'both' | 'none';

export interface RelationshipStyle {
  lineStyle?: RelationshipLineStyle;
  strokeWidth?: number;
  arrowEnds?: RelationshipArrowEnds;
  fillColor?: string;
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  textColor?: string;
}

export interface RelationshipAttachments {
  notesHtml?: string;
  links: NodeLink[];
  attachedFiles?: AttachedFile[];
  branchImages: BranchImage[];
  icons?: string[];
}

export interface Relationship {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  label?: string;
  color: string;
  curvatureOffset?: number;
  style?: RelationshipStyle;
  attachments?: RelationshipAttachments;
  pluginData?: Record<string, unknown>;
}

export interface Boundary {
  id: string;
  nodeId: string;
  color: string;
  fillColor: string;
  style: 'cloud' | 'rounded';
}

export interface MindNode {
  id: string;
  parentId: string | null;
  childrenIds: string[];
  kind: NodeKind;
  /** Способ визуальной подачи узла на холсте (одинаково работает и для свободных узлов, и для прикреплённых к веткам) */
  presentation?: NodePresentation;
  /** Координатно-проекционная привязка для свободных узлов (parentId === null && id ∉ rootIds) */
  projection?: NodeProjection;

  text: string;
  /** Полиморфная единица контента узла (text, image, audio, video, link, plugin:*) */
  content?: ContentPayload;
  /** Визуальное и текстовое представление по умолчанию (иконка/эмодзи/превью при отсутствии плагина или текста) */
  fallbackRepresentation?: FallbackRepresentation;
  collapsed: boolean;
  pinned: boolean;
  locked?: boolean;
  /** Монотонный timestamp создания узла (Unix ms) для сохранения очерёдности создания и хронологической сортировки */
  createdAt?: number;
  /** Timestamp последнего редактирования содержимого узла (Unix ms) */
  updatedAt?: number;

  geometry: {
    x: number;
    y: number;
    width?: number;
    height?: number;
    /** Угол поворота узла в градусах (-180..180) */
    rotation?: number;
    /** Угол направления роста дочерней кроны под-веток в радианах (-π..π]; undefined — классический горизонтальный выход 0 / π */
    growthAngle?: number;
    userSized?: boolean;
    controlPoints?: [ControlPointRel, ControlPointRel];
    capturePos?: Point;
    quadrantSlot?: QuadrantSlot;
  };

  style: {
    branchColor: string;
    fillColor?: string;
    boxShape?: BoxShape;
    centralShape?: CentralShape;
    fontFamily: string;
    fontSize: number;
    bold: boolean;
    italic: boolean;
    textColor: string;
  };

  attachments: {
    notesFormat?: 'markdown' | 'html';
    notesHtml?: string;
    links: NodeLink[];
    attachedFiles?: AttachedFile[];
    icons?: string[];
    centralImageAssetId?: string;
    branchImages: BranchImage[];
    legacyTask?: LegacyTaskMeta;
    /** Ссылка-портал на вложенную интеллект-карту (Sub-map) */
    linkedMapId?: string;
    /** Кэшированное название связанной подкарты для подсказки */
    linkedMapTitle?: string;
  };

  pluginData?: Record<string, unknown>;
}

export const DEFAULT_WORKSPACE_ID = 'default';

export interface Workspace {
  id: string;
  name: string;
  color: string;
  icon: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssetMeta {
  id: string;
  mimeType: string;
  byteSize: number;
  width?: number;
  height?: number;
  originalName?: string;
}

export type HorizonPossibilityState = 'latent' | 'focused' | 'sprouted' | 'dormant';

export type SeedPlantingMode = 'soil-leaflets' | 'initial-branches' | 'roots-only';

export type FieldParticipantKind = 'human' | 'agent';

export type CoThinkingAgentArchetype =
  | 'synthesizer'
  | 'optic-holder'
  | 'source-scout'
  | 'horizon-projector';

export type AgentInitiativeMode = 'on-beacon' | 'reflective' | 'sparring';

export type CoThinkingFieldPhase = 'convergence' | 'divergence';

/**
 * Политика приватности и доступа когнитивных AI-провайдеров на уровне конкретной карты:
 * - `'enabled'` — разрешены активные сконфигурированные провайдеры (локальные и удалённые);
 * - `'local-only'` — разрешены строго петлевые локальные провайдеры (`localhost` / `127.0.0.1`), облако заблокировано;
 * - `'air-gapped'` — полная блокировка сериализации топологии и AI-вызовов для данной карты.
 */
export type MapAiAccessPolicy = 'enabled' | 'local-only' | 'air-gapped';

/**
 * Личная грань (ракурс внимания) субъекта внутри Призмы Мы-Намерения.
 */
export interface ParticipantFacet {
  participantId: string;
  participantName: string;
  participantKind: FieldParticipantKind;
  color: string;
  /** Краткая формулировка личного ракурса («С какой гранью вопроса я работаю?») */
  lensNote?: string;
  /** Привязанная эпистемическая оптика (например, 'aqal', 'triz', 'liminal', 'six-hats') */
  opticId?: string;
  updatedAt: string;
}

/**
 * Состояние орбитальной Личной поляны участника на бесконечном холсте.
 */
export interface PersonalGladeState {
  participantId: string;
  participantName: string;
  color: string;
  /** Угловой сектор поляны в радианах (-PI..PI] вокруг центрального сада */
  sectorAngleRad: number;
  /** Опущена ли мягкая завеса черновика для остальных участников до фазы Схождения */
  veiled: boolean;
  /** ID узлов, выращиваемых сейчас на данной поляне */
  memberNodeIds: string[];
  updatedAt: string;
}

export type GhostProposalMorphology =
  | 'branch-sprout'
  | 'soil-seed'
  | 'cross-bridge'
  | 'horizon-whisper';

/**
 * Обратный якорь на прикреплённый первоисточник (`.md / .docx / .pdf / .txt`),
 * из которого вырос Эфирный побег или узел карты.
 */
export interface DocumentSourceAnchor {
  assetId: string;
  fileName: string;
  ownerNodeId?: string;
  quoteExcerpt?: string;
}

/**
 * Эфирный побег (деликатное предложение ветви, семени, перекрёстного моста или сдвига Горизонта),
 * изолированный от `doc.nodes`, `SmartLayout` и финитных экспортов до момента Прививки (`Graft`).
 */
export interface FieldGhostProposal {
  /** Идентификатор будущей сущности (при прививке переходит в doc.nodes / relationships / horizon БЕЗ изменения!) */
  id: string;
  morphology: GhostProposalMorphology;
  authorId: string;
  authorName: string;
  authorKind: FieldParticipantKind;
  authorArchetype?: CoThinkingAgentArchetype;
  authorColor?: string;
  opticId?: string;
  /** Родительский или опорный узел для 'branch-sprout', 'soil-seed' и начала 'cross-bridge' */
  anchorNodeId?: string;
  /** Целевой второй узел для 'cross-bridge' */
  secondaryNodeId?: string;
  /** Питающие узлы карты, на которые опирается инсайт (подсвечиваются при наведении) */
  sourceNodeIds?: string[];
  title: string;
  rationale?: string;
  /** Опциональные дочерние под-ростки или вопросы-семена */
  childSeeds?: string[];
  /** Для 'horizon-whisper': целевая поверхность контекста */
  contextSurface?: string;
  /** Обратный якорь на прикреплённый файл-первоисточник */
  sourceAnchor?: DocumentSourceAnchor;
  createdAt: string;
}

/**
 * Эфирное созвездие для бережной семантической группировки сырых пузырей в режиме `Поток / Пузыри` (`FastCaptureView`).
 * Не перемещает и не переподвешивает узлы пользователя до явного нажатия «Привить кластеры».
 */
export interface BubbleConstellationDraft {
  /** Идентификатор будущего родительского узла кластера (сохраняется при прививке, включая Authority ProID) */
  id: string;
  /** Идентификатор родительского узла, под которым вырастет кластер */
  parentId: string;
  title: string;
  rationale?: string;
  color?: string;
  /** Реальные идентификаторы существующих пузырей карты, входящих в данное созвездие */
  memberNodeIds: string[];
}

/**
 * Атомарное семя мысли из голосового или текстового потока (`Voice Fast Capture`).
 */
export interface AtomicVoiceSeedDraft {
  /** Опциональный предварительно выданный ID (например, серверный Authority ProID) */
  id?: string;
  text: string;
}

/**
 * Четыре природных оператора сдвига мысли при седиментации непрерывного потока (Волна I Когнитивной физики).
 */
export type StreamShiftKind = 'cause' | 'tension' | 'conclusion' | 'question';

/**
 * Одна из граней формулировки смыслового ядра, накопившаяся при повторах в потоке.
 */
export interface StreamOriginFacet {
  text: string;
  excerpt?: string;
  seq: number;
  addedAt: string;
}

/**
 * Метаданные «Истока фразы» и гравитации повторов в `node.pluginData.streamOrigin`.
 * Не засоряет пользовательскую текстовую заметку `notesHtml` и сохраняется при любых переходах узла.
 */
export interface NodeStreamOriginMeta {
  /** Дословная исходная фраза / контекст рождения узла */
  excerpt: string;
  /** Монотонный порядковый шаг рассуждения в карте (основа для Хроно-прошивки) */
  seq: number;
  /** Масса повторов ядра (1 = первичное, 2+ = усилено смысловыми повторами) */
  mass: number;
  /** Слой укоренения: 'core' (ветвь кроны) или 'ambient' (тихое семя в почве холста) */
  tier: 'core' | 'ambient';
  /** Все накопленные формулировки-грани одного ядра */
  facets: StreamOriginFacet[];
  /** Контур, выполнивший разбор авторской речи */
  assistedBy?: 'deterministic' | 'system1';
}

export interface StreamSedimentSeedDraft {
  tempId: string;
  text: string;
  excerpt: string;
  seq: number;
  isQuestion?: boolean;
  /** Слой назначения при укоренении: 'core' (крона) или 'ambient' (свободное семя в почве) */
  tier: 'core' | 'ambient';
  /** Если мысль повторила уже существующий узел карты — ID этого узла для набора массы вместо дубля */
  matchedExistingNodeId?: string;
  matchedExistingNodeText?: string;
  /** Склеенные формулировки-повторы внутри одного потока */
  mergedFacets?: string[];
}

export interface StreamSedimentLinkDraft {
  fromTempId: string;
  toTempId: string;
  kind: StreamShiftKind;
  operatorLabel?: string;
}

export interface StreamSedimentationDraft {
  rawStream: string;
  seeds: StreamSedimentSeedDraft[];
  links: StreamSedimentLinkDraft[];
  assistedBy: 'deterministic' | 'system1';
}

/**
 * Статус эпистемической опоры узла (Волна II Когнитивной физики: Шаг 4 «Опора / Допущение»).
 */
export type NodeGroundingStatus = 'pillar' | 'assumption';

export type NodeGroundingSourceKind =
  | 'document-anchor'
  | 'author-guarantee'
  | 'manual-assumption'
  | 'system1-candidate';

/**
 * Метаданные опоры / допущения в `node.pluginData.grounding`.
 * Узлы с верифицированной цитатой (`node.pluginData.sourceAnchor`) автоматически признаются
 * твёрдой опорой (`sourceKind: 'document-anchor'`) даже без ручной записи `grounding`.
 */
export interface NodeGroundingMeta {
  status: NodeGroundingStatus;
  sourceKind: NodeGroundingSourceKind;
  /** Краткое обоснование владельца карты для внешней гарантии ('author-guarantee') */
  authorGroundingNote?: string;
  /** Краткое пояснение System 1 или автора, почему узел является допущением */
  rationale?: string;
  updatedAt?: string;
}

export interface AssumptionStressImpact {
  testedNodeId: string;
  /** Все узлы, теряющие опору при отказе от `testedNodeId` (включая сам `testedNodeId`) */
  affectedNodeIds: string[];
  /** Связи, по которым распространяется потеря опоры */
  affectedRelationshipIds: string[];
  /** Карточки Горизонта (`HorizonPossibility`), опирающиеся на затронутые узлы */
  affectedPossibilityIds: string[];
  /** Падает ли текущая выбранная ✧ Цель карты */
  breaksFocusedGoal: boolean;
  /** Является ли допущение критической «слепой льдиной» (Keystone Assumption) */
  isKeystoneAssumption: boolean;
}

/**
 * Одна альтернативная грань развилки `⑂ [ А | Б ]` на родительском узле.
 * Дети грани остаются реальными узлами в `parent.childrenIds` без теневых копий документа.
 */
export interface NodeForkVariantMeta {
  id: string;
  label: string;
  /** Реальные ID прямых детей родительского узла, принадлежащих этой грани */
  rootChildIds: string[];
  createdAt?: string;
}

/**
 * Метаданные развилки `⑂ [ А | Б ]` в `node.pluginData.fork`.
 * `committedVariantId` синхронизируется по Yjs; быстрый просмотр и режим «Сравнить» живут строго локально в UI.
 */
export interface NodeForkGroupMeta {
  committedVariantId: string;
  variants: NodeForkVariantMeta[];
  createdAt?: string;
}

/**
 * Конкурирующий императив на ободе арены силового поля `⚖ Полюса` (Шаг 2).
 */
export interface TensionPoleAxis {
  id: string;
  label: string;
  color: string;
  /** Вес (масса) полюса для интерактивного стресс-теста приоритетов [0.35 .. 2.5] */
  weight: number;
  /** Опциональный исходный узел карты, из которого зажжён полюс */
  sourceNodeId?: string;
  /** Опциональный participantId из `ParticipantFacet[]`, если полюса взяты из граней Круга */
  sourceFacetParticipantId?: string;
}

export type TensionVectorPolarity = 'attract' | 'repel';
export type TensionVectorSource = 'manual' | 'inherited' | 'system1-draft';

export interface TensionPoleVector {
  poleId: string;
  polarity: TensionVectorPolarity;
  /** Сила натяжения [0.2 .. 1.0] */
  strength: number;
  source: TensionVectorSource;
}

/**
 * Разделяемая конфигурация арены `⚖ Полюса` в `doc.pluginData['tension-poles']`.
 * Сам факт «открыта ли сейчас арена Полюсов на моём экране» хранится строго локально в EditorState.
 */
export interface TensionPolesDocMeta {
  poles: TensionPoleAxis[];
  nodeVectors: Record<string, TensionPoleVector[]>;
  updatedAt?: string;
}

/**
 * Сигнал дрейфа заголовка родительской ветки («Трещина тезиса», Волна III):
 * дочерние узлы внутри ветки переросли или опровергли старый заголовок родителя.
 * Обновляется строго через `Edit-before-Graft` в 1 клик.
 */
export interface NodeThesisDriftDraft {
  suggestedTitle: string;
  rationale: string;
  digest: string;
}

/**
 * Восходящий эпистемический пульс узла (`Пульс сада`, Шаг 3 Волны III).
 */
export interface NodePulseSignal {
  nodeId: string;
  directTensions: number;
  subtreeTensions: number;
  directQuestions: number;
  subtreeQuestions: number;
  directAssumptions: number;
  subtreeAssumptions: number;
  /** Свежие побеги круга / недавнего потока внутри поддерева */
  recentSprouts: number;
  /** Суммарный вес тепла ветки для приоритета анти-перекрытия капсул LOD и радара 360° */
  heatScore: number;
  thesisDrift?: NodeThesisDriftDraft | null;
}

/**
 * Именованный линейный маршрут сквозь пространственный Сад (`Маршрут рассказа`, Шаг 5 Волны III).
 * Синхронизируется гранулярно по `thread.id` в отдельном `Y.Map` (`narrativeThreads`),
 * сохраняя инвариант единой правды: каждый абзац жёстко сцеплен со своим узлом-станцией.
 */
export interface NarrativeThread {
  id: string;
  title: string;
  /** Упорядоченные ID узлов-станций маршрута */
  stationNodeIds: string[];
  /** Бессубъектные языковые связки переходов к станции (`stationNodeId -> фраза-переход`) */
  transitionsByNodeId?: Record<string, string>;
  sourceKind?: 'manual' | 'stream-chronology' | 'horizon-goal';
  sourcePossibilityId?: string;
  createdAt: string;
  updatedAt: string;
}

export type BranchArtifactFormat =
  | 'executive-brief'
  | 'rfc-spec'
  | 'adr-decision'
  | 'action-plan';

export interface WeIntentionCandidateDraft {
  /** Опциональный серверный ID кандидата (включая Authority ProID) */
  id?: string;
  intention: string;
  rationale?: string;
  /** Опорные узлы карты, питающие данную формулировку Мы-Намерения */
  sourceNodeIds?: string[];
}

/**
 * Разделяемое состояние поля со-мышления (фаза Расхождение/Схождение, такт таймера и орбитальные Личные поляны).
 */
export interface CoThinkingSharedFieldState {
  phase: CoThinkingFieldPhase;
  /** Опциональный синхронный такт спринта фазы (Unix timestamp окончания в мс) */
  phaseEndsAtMs?: number | null;
  phaseDurationSec?: number | null;
  /** Орбитальные Личные поляны участников по participantId */
  glades: Record<string, PersonalGladeState>;
}

/**
 * Возможность, проступившая при проекции знаний карты на некоторый контекст (поверхность Горизонта).
 */
export interface HorizonPossibility {
  id: string;
  /** Поверхность контекста проекции (например, «Повседневность», «Доход», «Садовое сообщество») */
  contextSurface: string;
  /** Образ возможного будущего / направления */
  title: string;
  /** Краткое раскрытие смысла или гипотезы */
  summary?: string;
  /** ID узлов текущей карты, питающих эту возможность (подсвечиваются на холсте при наведении) */
  sourceNodeIds: string[];
  /** Опциональные вопросы-семена или опорные тезисы для будущего дочернего пространства */
  suggestedSeeds?: string[];
  /** ID участников круга, чьи орбиты находятся в резонансе с данной возможностью (без числовых лайков/баллов) */
  resonatingParticipantIds?: string[];
  /** Органическое состояние проявленности */
  state: HorizonPossibilityState;
  /** ID отпочкованной карты, если возможность проросла в самостоятельное пространство */
  spawnedMapId?: string;
  /** Кэшированное название отпочкованной карты (для автономного отображения в одиночном .omx) */
  spawnedMapTitle?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Намерение, активная цель и поверхность Горизонта конкретного интеллектуального пространства.
 */
export interface MapHorizonMeta {
  /** Исходный вектор внимания («С каким вопросом или интересом я здесь?»; в круге — общее ядро Мы-Намерения) */
  intention?: string;
  /** Личные грани / ракурсы субъектов круга, преломляющие общее ядро намерения */
  facets?: ParticipantFacet[];
  /** Прямая формулировка текущей Цели, если она задана вне карточек Горизонта */
  customGoal?: string;
  /** ID возможности из `possibilities`, выбранной текущей активной Целью этого пространства */
  focusedPossibilityId?: string;
  /** Свёрнута ли невесомая строка-ориентир Цели под шапкой */
  focusStripCollapsed?: boolean;
  /** Накопленный спектр возможностей на Горизонте карты */
  possibilities: HorizonPossibility[];
}

/**
 * Слепок одного питающего узла из карты-источника (сохраняет читаемость корней даже вне исходной библиотеки).
 */
export interface RootNodeAnchor {
  sourceNodeId: string;
  snapshotText: string;
  branchColor?: string;
}

/**
 * Корневая связь пространства с картой-источником знаний (микориза знаний M <-> N).
 */
export interface MapRootOriginLink {
  id: string;
  sourceMapId: string;
  /** Кэшированное название карты-источника на случай автономной передачи файла .omx */
  sourceMapTitle: string;
  /** Контекст проекции, через который родилась связь */
  contextSurface?: string;
  /** Ссылка на конкретную карточку Горизонта в исходной карте */
  sourcePossibilityId?: string;
  /** Конкретные узлы-корни исходной карты, питающие данное пространство */
  rootNodes: RootNodeAnchor[];
  createdAt: string;
}

/**
 * Пользовательская или библиотечная методологическая оптика из `Lens & Archetype Studio` (Волна 5).
 */
export interface CustomEpistemicLensPreset {
  id: string;
  name: string;
  shortLabel: string;
  badgeEmoji?: string;
  accentColor: string;
  /** Системная эпистемическая рамка: под каким углом оптика разбирает ветвь и ищет слепые пятна */
  anglePrompt: string;
  /** Опциональные стартовые импульсы для шторки «✦ Диалог у ветви» */
  starterPrompts?: string[];
  /** Опциональный идентификатор библиотечного плейбука-источника */
  sourcePackId?: string;
  updatedAt: string;
}

/**
 * Пользовательский или библиотечный архетип сомыслителя из `Lens & Archetype Studio` (Волна 5).
 */
export interface CustomCoThinkerArchetypePreset {
  id: string;
  name: string;
  shortLabel: string;
  badgeEmoji?: string;
  color: string;
  /** Базовый когнитивный класс для совместимости с морфологией и провайдерами */
  baseArchetype: CoThinkingAgentArchetype;
  /** Опциональная сцепленная методологическая оптика (встроенная или кастомная) */
  preferredOpticId?: string;
  /** Системный характер, критерии синтеза/критики и правила формулирования побегов */
  personaPrompt: string;
  /** Темперамент по умолчанию при приглашении в Круг */
  defaultInitiativeMode?: AgentInitiativeMode;
  /** Опциональный идентификатор библиотечного плейбука-источника */
  sourcePackId?: string;
  updatedAt: string;
}

/**
 * Портативный JSON-пакет пресетов оптик и архетипов (`schemaVersion: 1`) для экспорта/импорта и обмена плейбуками.
 */
export interface CoThinkingStudioPresetBundle {
  schemaVersion: 1;
  bundleTitle: string;
  description?: string;
  exportedAt: string;
  lenses: CustomEpistemicLensPreset[];
  archetypes: CustomCoThinkerArchetypePreset[];
}

export interface MapDocument {
  schemaVersion: 1;
  id: string;
  meta: {
    title: string;
    /** Признак того, что название карты задано вручную отдельно от текста первой центральной ноды */
    titleCustomized?: boolean;
    author?: string;
    createdAt: string;
    updatedAt: string;
    importHash?: string;
    sourceImxVersion?: string;
    workspaceId?: string;
    additionalWorkspaceIds?: string[];
    parentMapId?: string;
    parentNodeId?: string;
    /** Намерение, активная Цель и Горизонт возможностей данного пространства */
    horizon?: MapHorizonMeta;
    /** Питающие корни из других интеллектуальных пространств (микориза знаний) */
    rootOrigins?: MapRootOriginLink[];
    /** Множественные именованные маршруты рассказа поверх Сада (Волна III, гранулярный CRDT) */
    narrativeThreads?: NarrativeThread[];
    /** Текущий активный маршрут рассказа для Split-Screen и облёта F5 */
    activeNarrativeThreadId?: string | null;
  };
  settings: {
    backgroundColor: string;
    palette: string[];
    branchThickness: [number, number, number];
    levelFontSizes: number[];
    gridVisible: boolean;
    controlPointsVisible: boolean;
    organicness: number;
    /** Крутизна S-колена органических под-веток: 0 = пологий изгиб, 0.45 = баланс, 1 = крутое классическое колено */
    branchSteepness?: number;
    viewMode?: WorkspaceViewMode;
    themeId?: string;
    /** Политика приватности AI для конкретной карты ('enabled' | 'local-only' | 'air-gapped') */
    aiAccessPolicy?: MapAiAccessPolicy;
    /** Активная пользовательская или библиотечная оптика из Lens & Archetype Studio для данной карты */
    activeCustomOpticId?: string | null;
  };
  viewport: {
    x: number;
    y: number;
    zoom: number;
  };
  rootIds: string[];
  nodes: Record<string, MindNode>;
  relationships?: Relationship[];
  boundaries?: Boundary[];
  assets: Record<string, AssetMeta>;
  pluginData?: Record<string, unknown>;
}

export interface MapSummary {
  /** Local evidence of an OMX write. Never serialized into the map document. */
  localFile?: {
    state: 'saved' | 'changed' | 'linked' | 'download' | 'unknown' | 'found';
    name?: string;
    path?: string;
    savedAt?: string;
  };
  id: string;
  title: string;
  updatedAt: string;
  createdAt: string;
  nodeCount: number;
  rootCount: number;
  importHash?: string;
  sourceImxVersion?: string;
  workspaceId?: string;
  additionalWorkspaceIds?: string[];
  parentMapId?: string;
  parentNodeId?: string;
  /** Текущий активный ориентир (выбранная Цель с Горизонта либо customGoal) */
  activeFocusLabel?: string;
  /** Исходное намерение карты, если задано */
  intentionLabel?: string;
  /** Количество активных возможностей на Горизонте */
  horizonCount?: number;
  /** ID карт-источников, питающих эту карту корнями */
  rootSourceMapIds?: string[];
  /** ID карт, проросших из Горизонта этой карты */
  sproutedMapIds?: string[];
  /** Прямые локальные счётчики эпистемического пульса своей карты (без каскадных чтений БД) */
  tensionCount?: number;
  openQuestionCount?: number;
  unverifiedAssumptionCount?: number;
  /** Прямые порталы `Sub-maps 🗺️` из узлов этой карты для рекурсивного `rollupSubmapPulse` */
  linkedSubmapIds?: string[];
  /** Идентификатор визуальной темы карты для атмосферного превью на домашнем экране */
  themeId?: string;
  /** Цвет фона холста карты для органической преемственности карточки */
  backgroundColor?: string;
  /** Последняя активная живая поверхность карты */
  viewMode?: WorkspaceViewMode;
  previewSvg?: string;
}

export type SoilSeedState = 'active' | 'grafted' | 'composted';

export type SoilValenceReactionKind = 'supports' | 'counterexample' | 'bridge';

/**
 * Семя мысли в поисковом слое «Почва» (Zero-Guilt: без счётчиков долга и дедлайнов).
 * Включается в библиотечный бэкап `.mindmapix.zip` (контур Preserve).
 */
export interface SoilSeed {
  id: string;
  text: string;
  createdAt: string;
  updatedAt: string;
  /** Активное пространство в момент сброса (не запирает семя в жёсткой папке) */
  workspaceId?: string;
  /** ID карты, поверх которой семя было сброшено по ⌥⇧S (для авто-сшивки 🌱 Корней) */
  originMapId?: string;
  /** Кэшированное имя карты-источника */
  originMapTitle?: string;
  sourceKind?: 'typed' | 'voice' | 'stream';
  state: SoilSeedState;
  graftedToMapId?: string;
  graftedNodeId?: string;
}

export interface SoilValenceHook {
  hookId: string;
  mapId: string;
  mapTitle: string;
  workspaceId: string;
  nodeId?: string;
  kind: 'goal' | 'intention' | 'question' | 'assumption' | 'topic';
  text: string;
  aiAccessPolicy?: MapAiAccessPolicy;
}

export interface SoilValenceMatch {
  seedId: string;
  mapId: string;
  mapTitle: string;
  workspaceId: string;
  targetNodeId?: string;
  hookKind: SoilValenceHook['kind'];
  hookText: string;
  reaction: SoilValenceReactionKind;
  score: number;
}

export type MapSnapshotKind = 'manual' | 'auto';

export interface MapSnapshot {
  id: string;
  mapId: string;
  label: string;
  kind: MapSnapshotKind;
  createdAt: string;
  nodeCount: number;
  relCount: number;
  previewSvg?: string;
  document: MapDocument;
}
