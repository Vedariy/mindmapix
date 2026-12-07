// SPDX-License-Identifier: MIT

import type React from 'react';
import type { AttachedFile, MapDocument, Point, WorkspaceViewMode } from '../model/types';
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
  templates?: TemplateContribution[];
  exporters?: ExporterContribution[];
  importers?: MapImporterContribution[];
  fileViewers?: FileViewerContribution[];
  collabProvider?: CollabProviderContribution;
}
