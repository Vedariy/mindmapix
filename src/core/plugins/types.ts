// SPDX-License-Identifier: MIT

import type React from 'react';
import type { IdGeneratorFn } from '../model/idGenerator';
import type {
  AttachedFile,
  ContentPayload,
  FallbackRepresentation,
  MapDocument,
  MindNode,
  Point,
  Relationship,
  WorkspaceViewMode,
} from '../model/types';
import type { EditorController } from '../store/editorStore';

export type PluginLicenseId = 'MIT' | 'Apache-2.0' | (string & {});

export interface GeneratedTemplateBundle {
  document: MapDocument;
  assetBlobs: Record<string, Uint8Array>;
}

/**
 * Порт расширения шаблонов и методологических карт (Dashboard 1-Click Templates).
 * Ядро (MIT) вызывает фабрику шаблона через этот контракт, не зная деталей реализации плагина.
 */
export interface TemplateContribution {
  /** Уникальный идентификатор карточки шаблона (например, `aqal` или `aqal-radial`) */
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
  /** Начальный режим отображения после создания */
  initialViewMode?: WorkspaceViewMode;
  /** Сохранить авторскую палитру и тему шаблона вместо перезаписи глобальной темой по умолчанию */
  preserveTemplateTheme?: boolean;
  /** Фабрика документа и бинарных вложений */
  createBundle: () => GeneratedTemplateBundle;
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

export interface CollabSessionSnapshot {
  status: CollabConnectionStatus;
  syncedInitialDoc: boolean;
}

/**
 * Абстрактный порт сессии совместного редактирования (Clean Architecture Outbound Port).
 * Слой UI и роутинга (`MIT`) работает исключительно с этим интерфейсом и не зависит от WebRTC/Yjs/Trystero.
 */
export interface CollabSessionPort {
  /** Подписка для React 19 `useSyncExternalStore` без привязки плагина к конкретному стейт-менеджеру */
  subscribe(listener: () => void): () => void;
  /** Текущий иммутабельный снимок статуса синхронизации */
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

/**
 * Порт расширения просмотрщиков прикреплённых файлов (Split-Screen Preview).
 * Плагины регистрируют обработчики для .md, .docx/.docs, .txt, .pdf и любых кастомных форматов.
 */
export interface FileViewerContribution {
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
export interface PluginEditorContext {
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  onOpenAttachedFiles?: (
    files: AttachedFile[],
    activeIndex: number,
    sourceLabel?: string,
  ) => void;
  onOpenInspectorTab?: (tab: 'style' | 'content') => void;
}

export type ToolbarControlPlacement = 'header-lens' | 'creation-dock';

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

/**
 * Порт расширения кнопок/переключателей панелей редактора:
 * - `'header-lens'` (по умолчанию) — переключатель режима/линзы документа в правой части шапки.
 * - `'creation-dock'` — инструмент создания сущностей на холсте в основном доке созидания.
 */
export interface ToolbarControlContribution {
  id: string;
  placement?: ToolbarControlPlacement;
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

/**
 * Порт расширения нижней панели режима скоростного сбора мыслей (Fast Capture).
 */
export interface FastCaptureAddonContribution {
  id: string;
  renderDockControl: (ctx: {
    doc: MapDocument;
    editor: EditorController;
    isDark: boolean;
    captureTargetId: string;
    setCaptureTargetId: (nodeId: string) => void;
    focusInput: () => void;
  }) => React.ReactNode;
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
    isDark: boolean;
    resolveAssetDataUrl: (assetId?: string) => string | null;
    surface: ContentRenderSurface;
  }) => string | null;
}

/**
 * Декларативный манифест плагина mindmapix.
 * Позволяет сочетать MIT-ядро с плагинами под Apache-2.0 (или сторонними лицензиями).
 */
export interface MindMapixPlugin {
  id: string;
  name: string;
  version: string;
  license: PluginLicenseId;
  description: string;
  enabledByDefault?: boolean;
  /** Опциональный провайдер генерации идентификаторов сущностей */
  idGenerator?: IdGeneratorFn;
  templates?: TemplateContribution[];
  exporters?: ExporterContribution[];
  importers?: MapImporterContribution[];
  fileViewers?: FileViewerContribution[];
  contentHandlers?: ContentHandlerContribution[];
  collabProvider?: CollabProviderContribution;
  toolbarControls?: ToolbarControlContribution[];
  canvasOverlays?: CanvasOverlayContribution[];
  inspectorSections?: InspectorSectionContribution[];
  outlineFilters?: OutlineFilterContribution[];
  fastCaptureAddons?: FastCaptureAddonContribution[];
  quickActions?: QuickActionContribution[];
}
