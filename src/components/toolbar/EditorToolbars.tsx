import { useStore } from '@tanstack/react-store';
import {
  Check,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleDot,
  Download,
  FolderOpen,
  GitBranchPlus,
  Grid3X3,
  History,
  LayoutGrid,
  ListTree,
  Maximize2,
  Minus,
  Moon,
  Palette,
  PanelRight,
  Pin,
  PinOff,
  Play,
  Plus,
  Redo2,
  Settings,
  SlidersHorizontal,
  Spline,
  SquarePlus,
  Sun,
  Undo2,
  WandSparkles,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { estimateTextWidth } from '../../core/geometry/textLayout';
import { MAP_THEME_PRESETS, isDarkBackgroundColor, isDarkThemeId } from '../../core/model/palettes';
import type { WorkspaceViewMode } from '../../core/model/types';
import { useRegisteredToolbarControls } from '../../core/plugins/registry';
import type { ExporterContribution } from '../../core/plugins/types';
import {
  toggleUiDarkAppearance,
  updateAppSettings,
  useAppSettings,
  useResolvedUiDark,
} from '../../core/store/appSettingsStore';
import type { EditorController } from '../../core/store/editorStore';
import { FastToolbar } from './FastToolbar';

const MindMapixLogoGlyph: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    style={{ flexShrink: 0 }}
  >
    <rect
      x="1.5"
      y="1.5"
      width="61"
      height="61"
      rx="14"
      fill="#0f172a"
      stroke="rgba(148, 163, 184, 0.48)"
      strokeWidth="2.6"
    />
    <path d="M 32 32 C 40 32, 43 18, 52 16" stroke="#38bdf8" strokeWidth="4.5" strokeLinecap="round" />
    <path d="M 32 32 C 40 32, 43 46, 52 48" stroke="#34d399" strokeWidth="4.5" strokeLinecap="round" />
    <path d="M 32 32 C 24 32, 21 18, 12 16" stroke="#c084fc" strokeWidth="4.5" strokeLinecap="round" />
    <path d="M 32 32 C 24 32, 21 46, 12 48" stroke="#fb923c" strokeWidth="4.5" strokeLinecap="round" />
    <circle cx="52" cy="16" r="4.6" fill="#38bdf8" />
    <circle cx="52" cy="48" r="4.6" fill="#34d399" />
    <circle cx="12" cy="16" r="4.6" fill="#c084fc" />
    <circle cx="12" cy="48" r="4.6" fill="#fb923c" />
    <circle cx="32" cy="32" r="9.5" fill="#0f172a" stroke="#818cf8" strokeWidth="3.4" />
    <circle cx="32" cy="32" r="3.5" fill="#e0f2fe" />
  </svg>
);

interface EditorToolbarsProps {
  editor: EditorController;
  collabToolbarSlot?: React.ReactNode;
  contextStrip?: React.ReactNode;
  currentWorkspace?: { id: string; name: string; icon: string; color: string } | null;
  workspaceMaps?: Array<{ id: string; title: string; parentMapId?: string }>;
  currentMapId?: string;
  onSwitchWorkspaceMap?: (targetMapId: string) => void;
  pluginExporters?: ExporterContribution[];
  onRunPluginExporter?: (exporter: ExporterContribution) => void;
  inspectorOpen: boolean;
  outlineOpen: boolean;
  historyOpen?: boolean;
  onToggleInspector: () => void;
  onToggleOutline: () => void;
  onToggleHistory?: () => void;
  onStartPresentation: () => void;
  onNavigateDashboard: () => void;
  onCreateNewMap: () => void;
  onOpenFileDialog: () => void;
  onSaveOmx: () => void;
  onSaveOmxAs?: () => void;
  linkedDiskFileName?: string | null;
  diskSaveFeedback?: string | null;
  onExportWorkspaceBackup?: () => void;
  onExportPdf?: () => void;
  onPrintVectorPdf?: () => void;
  onExportSvg: () => void;
  onExportPng: () => void;
  onExportOpml: () => void;
  onFitScreen: () => void;
  onOpenSettings?: () => void;
}

export const EditorToolbars: React.FC<EditorToolbarsProps> = ({
  editor,
  collabToolbarSlot,
  contextStrip,
  currentWorkspace,
  workspaceMaps = [],
  currentMapId,
  onSwitchWorkspaceMap,
  pluginExporters,
  onRunPluginExporter,
  inspectorOpen,
  outlineOpen,
  historyOpen = false,
  onToggleInspector,
  onToggleOutline,
  onToggleHistory,
  onStartPresentation,
  onNavigateDashboard,
  onCreateNewMap,
  onSaveOmx,
  onSaveOmxAs,
  linkedDiskFileName,
  diskSaveFeedback,
  onExportWorkspaceBackup,
  onExportPdf,
  onPrintVectorPdf,
  onOpenFileDialog,
  onExportSvg,
  onExportPng,
  onExportOpml,
  onFitScreen,
  onOpenSettings,
}) => {
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [foldMenuOpen, setFoldMenuOpen] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  const [hoverRevealed, setHoverRevealed] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const wsMenuRef = useRef<HTMLDivElement | null>(null);
  const themeRef = useRef<HTMLDivElement | null>(null);
  const foldMenuRef = useRef<HTMLDivElement | null>(null);
  const hudStackRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const appSettings = useAppSettings();

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const revealMainToolbar = useCallback(() => {
    clearHideTimer();
    setHoverRevealed(true);
  }, [clearHideTimer]);

  const scheduleHideMainToolbar = useCallback(() => {
    clearHideTimer();
    if (typeof window === 'undefined') {
      setHoverRevealed(false);
      return;
    }
    hideTimerRef.current = window.setTimeout(() => {
      setHoverRevealed(false);
      hideTimerRef.current = null;
    }, 280);
  }, [clearHideTimer]);

  useEffect(() => clearHideTimer, [clearHideTimer]);

  const title = useStore(editor.store, (s) => s.doc.meta.title);
  const saveStatus = useStore(editor.store, (s) => s.saveStatus);
  const canUndo = useStore(editor.store, (s) =>
    s.collabActive ? s.collabCanUndo : s.past.length > 0,
  );
  const canRedo = useStore(editor.store, (s) =>
    s.collabActive ? s.collabCanRedo : s.future.length > 0,
  );
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const rootIds = useStore(editor.store, (s) => s.doc.rootIds);
  const gridVisible = useStore(editor.store, (s) => s.doc.settings.gridVisible);
  const controlPointsVisible = useStore(
    editor.store,
    (s) => s.doc.settings.controlPointsVisible,
  );
  const viewMode: WorkspaceViewMode = useStore(
    editor.store,
    (s) => s.doc.settings.viewMode ?? 'organic',
  );
  const activeThemeId = useStore(
    editor.store,
    (s) => s.doc.settings.themeId ?? 'clean-v4',
  );
  const doc = useStore(editor.store, (s) => s.doc);
  const zoom = useStore(editor.store, (s) => s.doc.viewport.zoom);
  const uiIsDark = useResolvedUiDark();
  const toolbarControls = useRegisteredToolbarControls();
  const effectiveDark =
    uiIsDark || isDarkThemeId(doc.settings.themeId) || isDarkBackgroundColor(doc.settings.backgroundColor);

  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);

  useEffect(() => {
    if (!fileMenuOpen && !themeMenuOpen && !wsMenuOpen && !foldMenuOpen) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setFileMenuOpen(false);
      }
      if (wsMenuRef.current && !wsMenuRef.current.contains(e.target as Node)) {
        setWsMenuOpen(false);
      }
      if (themeRef.current && !themeRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
      if (foldMenuRef.current && !foldMenuRef.current.contains(e.target as Node)) {
        setFoldMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [fileMenuOpen, themeMenuOpen, wsMenuOpen, foldMenuOpen]);

  const targetParentId = selectedNodeId ?? rootIds[0] ?? null;
  const selectedNode = selectedNodeId ? doc.nodes[selectedNodeId] : undefined;
  const hasAnyCollapsedNodes = useMemo(
    () => Object.values(doc.nodes).some((n) => n.collapsed && n.childrenIds.length > 0),
    [doc.nodes],
  );

  // Автоматическая ширина поля заголовка карты по реальной длине текста (сжатие через CSS flex при нехватке места)
  const titleWidthPx = useMemo(() => {
    const measured = estimateTextWidth(title || 'Без названия', 14.5, 'Inter', true);
    return Math.max(120, Math.min(340, Math.ceil(measured + 24)));
  }, [title]);

  const saveTooltip =
    saveStatus === 'saving'
      ? 'Сохранение изменений в локальную базу IndexedDB…'
      : saveStatus === 'unsaved'
        ? 'Есть несохранённые изменения…'
        : 'Все изменения сохранены локально в браузере';

  const autoHideEnabled = appSettings.mainToolbarAutoHide;
  const keepOpenForInteraction =
    fileMenuOpen || themeMenuOpen || wsMenuOpen || foldMenuOpen || titleFocused;
  const mainToolbarVisible = !autoHideEnabled || hoverRevealed || keepOpenForInteraction;

  // Динамически измеряем реальную высоту верхнего стека HUD, чтобы боковые панели (Инспектор / Структура)
  // никогда не перекрывались перенесённым вторым рядом тулбара даже на узком Split-Screen
  useEffect(() => {
    const el = hudStackRef.current;
    if (!el || typeof window === 'undefined') return;
    const host = (el.closest('.editor-map-pane') ?? el.parentElement) as HTMLElement | null;
    if (!host) return;

    const syncHudOffset = () => {
      const h = el.offsetHeight;
      const offsetPx = mainToolbarVisible || contextStrip ? Math.max(58, Math.ceil(12 + h + 10)) : 56;
      host.style.setProperty('--editor-hud-bottom', `${offsetPx}px`);
    };

    syncHudOffset();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncHudOffset);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mainToolbarVisible, contextStrip]);

  return (
    <>
      {/* Компактный угловой триггер логотипа справа, когда основной тулбар скрыт в авто-режиме */}
      {autoHideEnabled && !mainToolbarVisible && (
        <div
          className="floating-panel brand-autohide-trigger"
          onPointerEnter={revealMainToolbar}
          onFocus={revealMainToolbar}
        >
          {!appSettings.fastToolbarVisible && (
            <button
              type="button"
              className="icon-btn"
              style={{ height: 30, minWidth: 30, padding: '0 6px' }}
              onClick={() => updateAppSettings({ fastToolbarVisible: true })}
              title="Показать быструю Fast-панель инструментов"
            >
              <SlidersHorizontal size={14} />
            </button>
          )}
          <span
            className={`save-status-badge ${saveStatus}`}
            title={diskSaveFeedback ?? saveTooltip}
          >
            {saveStatus === 'saved' ? <Check size={12} strokeWidth={2.6} /> : '●'}
          </span>
          <button
            type="button"
            className="brand-logo-btn"
            onClick={() => updateAppSettings({ mainToolbarAutoHide: false })}
            title="Наведите, чтобы показать основной тулбар · Кликните, чтобы закрепить его постоянно"
            aria-label="Показать или закрепить основной тулбар"
          >
            <MindMapixLogoGlyph size={22} />
            <Pin size={12} style={{ opacity: 0.72 }} />
          </button>
        </div>
      )}

      <div ref={hudStackRef} className="editor-top-hud-stack">
        <div
          className={`editor-top-rail ${mainToolbarVisible ? 'is-visible' : 'is-autohidden'}`}
          onPointerEnter={autoHideEnabled ? revealMainToolbar : undefined}
          onPointerLeave={autoHideEnabled ? scheduleHideMainToolbar : undefined}
        >
          {/* Левый остров: Мои карты + Структура + Пространство + авто-раскрывающийся заголовок + Файл */}
          <div className="floating-panel topbar-left" ref={menuRef}>
          <button
            type="button"
            className="icon-btn"
            onClick={onNavigateDashboard}
            title="Мои карты (библиотека в браузере)"
          >
            <LayoutGrid size={17} />
          </button>

          <button
            type="button"
            className={`icon-btn ${outlineOpen ? 'active' : ''}`}
            onClick={onToggleOutline}
            title="Структура карты и живой поиск (Cmd/Ctrl + K)"
          >
            <ListTree size={17} />
            <span className="toolbar-btn-label">Структура</span>
          </button>

          <div className="toolbar-divider" />

          {currentWorkspace && (
            <div ref={wsMenuRef} style={{ position: 'relative', flexShrink: 0 }}>
              <button
                type="button"
                className={`icon-btn workspace-inline-pill ${wsMenuOpen ? 'active' : ''}`}
                onClick={() => {
                  if (workspaceMaps.length > 1) {
                    setWsMenuOpen((v) => !v);
                  } else {
                    onNavigateDashboard();
                  }
                }}
                title={
                  workspaceMaps.length > 1
                    ? `Пространство «${currentWorkspace.name}» — переключить карту (${workspaceMaps.length})`
                    : `Пространство «${currentWorkspace.name}»`
                }
                aria-label="Переключить карту в пространстве"
              >
                <span
                  className="workspace-color-dot"
                  style={{ background: currentWorkspace.color }}
                />
                <span style={{ fontSize: 13 }}>{currentWorkspace.icon}</span>
                {workspaceMaps.length > 1 && <ChevronDown size={12} style={{ opacity: 0.65 }} />}
              </button>

              {wsMenuOpen && workspaceMaps.length > 1 && (
                <div
                  className="floating-panel dropdown-menu"
                  style={{ minWidth: 240, maxHeight: 320, overflowY: 'auto' }}
                >
                  <div
                    style={{
                      padding: '5px 10px 6px',
                      fontSize: 11,
                      fontWeight: 700,
                      color: 'var(--text-muted)',
                      borderBottom: '1px solid var(--border-subtle)',
                      marginBottom: 4,
                    }}
                  >
                    {currentWorkspace.icon} {currentWorkspace.name}
                  </div>
                  {workspaceMaps.map((m) => {
                    const isCurrent = m.id === currentMapId;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        className="dropdown-item"
                        style={{ fontWeight: isCurrent ? 700 : 500 }}
                        onClick={() => {
                          setWsMenuOpen(false);
                          if (!isCurrent) {
                            onSwitchWorkspaceMap?.(m.id);
                          }
                        }}
                      >
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {m.parentMapId ? `↳ ${m.title}` : m.title}
                        </span>
                        {isCurrent && <span className="badge">✓</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="map-title-wrap">
            <input
              type="text"
              className="map-title-input"
              style={{ width: `${titleWidthPx}px` }}
              value={title}
              title={title}
              placeholder="Название карты…"
              aria-label="Название карты"
              onFocus={() => setTitleFocused(true)}
              onChange={(e) => editor.setMapTitle(e.target.value)}
              onBlur={(e) => {
                setTitleFocused(false);
                editor.setMapTitle(e.target.value.trim());
              }}
            />
          </div>

          <span
            className={`save-status-badge ${saveStatus}`}
            title={diskSaveFeedback ?? saveTooltip}
            aria-label={diskSaveFeedback ?? saveTooltip}
          >
            {saveStatus === 'saved' ? <Check size={13} strokeWidth={2.6} /> : '●'}
          </span>

          {diskSaveFeedback && (
            <span
              className="badge"
              style={{
                background: 'rgba(16, 185, 129, 0.14)',
                color: '#059669',
                maxWidth: 200,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={diskSaveFeedback}
            >
              {diskSaveFeedback}
            </span>
          )}

          <div className="toolbar-divider" />

          <div style={{ position: 'relative', flexShrink: 0 }}>
            <button
              type="button"
              className={`icon-btn ${fileMenuOpen ? 'active' : ''}`}
              onClick={() => setFileMenuOpen((v) => !v)}
            >
              <span>Файл</span>
              <ChevronDown size={14} />
            </button>

            {fileMenuOpen && (
              <div className="floating-panel dropdown-menu">
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={() => {
                    setFileMenuOpen(false);
                    onCreateNewMap();
                  }}
                >
                  <span>Новая карта</span>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={() => {
                    setFileMenuOpen(false);
                    onOpenFileDialog();
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <FolderOpen size={15} /> Открыть .imx / .mmap / .mytx / .omx…
                  </span>
                  <span className="dropdown-shortcut">⌘O</span>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={() => {
                    setFileMenuOpen(false);
                    onSaveOmx();
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Download size={15} />{' '}
                    {linkedDiskFileName
                      ? `Сохранить в ${linkedDiskFileName}`
                      : 'Сохранить на диск (.omx)'}
                  </span>
                  <span className="dropdown-shortcut">⌘S</span>
                </button>
                {onSaveOmxAs && (
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      setFileMenuOpen(false);
                      onSaveOmxAs();
                    }}
                  >
                    <span>Сохранить как (.omx)…</span>
                    <span className="dropdown-shortcut">⇧⌘S</span>
                  </button>
                )}
                {onExportWorkspaceBackup && (
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      setFileMenuOpen(false);
                      onExportWorkspaceBackup();
                    }}
                  >
                    <span>Бэкап пространства + подкарты (.zip)</span>
                  </button>
                )}

                <div
                  style={{
                    height: 1,
                    background: 'var(--border-subtle)',
                    margin: '4px 0',
                  }}
                />

                {onExportPdf && (
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      setFileMenuOpen(false);
                      onExportPdf();
                    }}
                  >
                    <span>Экспорт в PDF (.pdf)</span>
                  </button>
                )}
                {onPrintVectorPdf && (
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      setFileMenuOpen(false);
                      onPrintVectorPdf();
                    }}
                  >
                    <span>Печать / Векторный PDF…</span>
                  </button>
                )}
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={() => {
                    setFileMenuOpen(false);
                    onExportSvg();
                  }}
                >
                  <span>Экспорт в SVG (вектор)</span>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={() => {
                    setFileMenuOpen(false);
                    onExportPng();
                  }}
                >
                  <span>Экспорт в PNG (HiDPI 2x)</span>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={() => {
                    setFileMenuOpen(false);
                    onExportOpml();
                  }}
                >
                  <span>Экспорт структуры в OPML</span>
                </button>
                {onRunPluginExporter &&
                  (pluginExporters ?? []).map((exporter) => (
                    <button
                      key={exporter.id}
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        setFileMenuOpen(false);
                        onRunPluginExporter(exporter);
                      }}
                    >
                      <span>{exporter.menuLabel}</span>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>

        {/* Центральный остров: Режимы Ayoa + Инструменты редактирования + Темы карты + Презентация */}
        <div className="floating-panel topbar-center">
          <div className="view-switcher-pills" role="tablist" aria-label="Режим отображения">
            <button
              type="button"
              className={`view-pill ${viewMode === 'organic' ? 'active' : ''}`}
              onClick={() => editor.setViewMode('organic')}
              title="Классическая органическая карта (iMindMap)"
            >
              Органика
            </button>
            <button
              type="button"
              className={`view-pill ${viewMode === 'speed' ? 'active' : ''}`}
              onClick={() => editor.setViewMode('speed')}
              title="Компактные современные капсулы (Ayoa Speed Map)"
            >
              Speed
            </button>
            <button
              type="button"
              className={`view-pill ${viewMode === 'radial' ? 'active' : ''}`}
              onClick={() => editor.setViewMode('radial')}
              title="Кольцевая диаграмма 360° (Radial Map)"
            >
              Радиус
            </button>
            <button
              type="button"
              className={`view-pill ${viewMode === 'capture' ? 'active' : ''}`}
              onClick={() => editor.setViewMode('capture')}
              title="Быстрый сбор пузырей идей на скорости мысли (Fast Capture)"
            >
              Пузыри
            </button>
          </div>

          <div className="toolbar-divider" />

          <button
            type="button"
            className="icon-btn"
            disabled={!canUndo}
            onClick={() => editor.undo()}
            title="Отменить (Cmd/Ctrl + Z)"
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={!canRedo}
            onClick={() => editor.redo()}
            title="Повторить (Cmd/Ctrl + Shift + Z)"
          >
            <Redo2 size={17} />
          </button>
          {onToggleHistory && (
            <button
              type="button"
              className={`icon-btn ${historyOpen ? 'active' : ''}`}
              aria-label="История изменений"
              aria-pressed={historyOpen}
              onClick={onToggleHistory}
              title="История действий и снимки версий (⌥H)"
            >
              <History size={17} />
            </button>
          )}

          <div className="toolbar-divider" />

          <button
            type="button"
            className="icon-btn"
            disabled={!targetParentId}
            onClick={() => {
              if (targetParentId) editor.addChildNode(targetParentId, 'organic');
            }}
            title="Добавить органическую ветку (Tab)"
          >
            <GitBranchPlus size={17} />
            <span className="toolbar-label-wide">Ветка</span>
          </button>

          <button
            type="button"
            className="icon-btn"
            disabled={!targetParentId}
            onClick={() => {
              if (targetParentId) editor.addChildNode(targetParentId, 'box');
            }}
            title="Добавить ветку-блок (Cmd/Ctrl + Shift + Enter)"
          >
            <SquarePlus size={17} />
            <span className="toolbar-label-wide">Блок</span>
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={() => editor.addCentralIdea()}
            title="Добавить ещё одну Центральную идею на холст (MultiMaps)"
          >
            <CircleDot size={17} />
          </button>

          <div className="toolbar-divider" />

          <button
            type="button"
            className="icon-btn"
            onClick={() => editor.cleanUpLayout()}
            title="Авто-выравнивание раскладки (SmartLayout / Clean Up)"
          >
            <WandSparkles size={17} />
          </button>

          {/* Сворачивание и разворачивание уровней дерева */}
          <div style={{ position: 'relative' }} ref={foldMenuRef}>
            <button
              type="button"
              className={`icon-btn ${foldMenuOpen || hasAnyCollapsedNodes ? 'active' : ''}`}
              aria-label="Сворачивание и уровни дерева"
              onClick={() => setFoldMenuOpen((v) => !v)}
              title="Свернуть / развернуть ветви и уровни дерева (⌘/ · ⌥0..⌥3)"
            >
              {hasAnyCollapsedNodes ? <ChevronsUpDown size={17} /> : <ChevronsDownUp size={17} />}
            </button>

            {foldMenuOpen && (
              <div className="floating-panel dropdown-menu" style={{ minWidth: 256 }}>
                <button
                  type="button"
                  className="dropdown-item"
                  disabled={!selectedNode || selectedNode.childrenIds.length === 0}
                  onClick={() => {
                    const ids =
                      selectedNodeIds.length > 0
                        ? selectedNodeIds
                        : selectedNodeId
                          ? [selectedNodeId]
                          : [];
                    if (ids.length > 0) editor.toggleCollapseNodes(ids);
                    setFoldMenuOpen(false);
                  }}
                >
                  <span>
                    {selectedNode?.collapsed ? 'Развернуть выбранный узел' : 'Свернуть выбранный узел'}
                  </span>
                  <span className="shortcut-hint">⌘/</span>
                </button>

                {selectedNode && selectedNode.childrenIds.length > 0 && (
                  <>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        editor.setSubtreeCollapsed(selectedNode.id, false);
                        setFoldMenuOpen(false);
                      }}
                    >
                      <span>Развернуть всё поддерево</span>
                      <span className="shortcut-hint">⌥Клик</span>
                    </button>
                    <button
                      type="button"
                      className="dropdown-item"
                      onClick={() => {
                        editor.setSubtreeCollapsed(selectedNode.id, true);
                        setFoldMenuOpen(false);
                      }}
                    >
                      <span>Свернуть всё поддерево</span>
                      <span className="shortcut-hint">⇧⌘/</span>
                    </button>
                  </>
                )}

                <div className="dropdown-divider" />

                <button
                  type="button"
                  className="dropdown-item"
                  disabled={!hasAnyCollapsedNodes}
                  onClick={() => {
                    editor.expandAll();
                    setFoldMenuOpen(false);
                  }}
                >
                  <span>Развернуть всю карту</span>
                  <span className="shortcut-hint">⌥0</span>
                </button>

                <button
                  type="button"
                  className="dropdown-item"
                  onClick={() => {
                    editor.collapseToLevel(1);
                    setFoldMenuOpen(false);
                  }}
                >
                  <span>Уровень 1 (главные ветви)</span>
                  <span className="shortcut-hint">⌥1</span>
                </button>

                <button
                  type="button"
                  className="dropdown-item"
                  onClick={() => {
                    editor.collapseToLevel(2);
                    setFoldMenuOpen(false);
                  }}
                >
                  <span>Уровень 2</span>
                  <span className="shortcut-hint">⌥2</span>
                </button>

                <button
                  type="button"
                  className="dropdown-item"
                  onClick={() => {
                    editor.collapseToLevel(3);
                    setFoldMenuOpen(false);
                  }}
                >
                  <span>Уровень 3</span>
                  <span className="shortcut-hint">⌥3</span>
                </button>
              </div>
            )}
          </div>

          {viewMode !== 'radial' && viewMode !== 'capture' && (
            <>
              <button
                type="button"
                className={`icon-btn ${controlPointsVisible ? 'active' : ''}`}
                onClick={() =>
                  editor.updateSettings({ controlPointsVisible: !controlPointsVisible })
                }
                title="Показать / скрыть контрольные точки кривых Безье"
              >
                <Spline size={17} />
              </button>

              <button
                type="button"
                className={`icon-btn ${gridVisible ? 'active' : ''}`}
                onClick={() => editor.updateSettings({ gridVisible: !gridVisible })}
                title="Показать / скрыть сетку"
              >
                <Grid3X3 size={17} />
              </button>
            </>
          )}

          <div className="toolbar-divider" />

          {/* Выбор темы оформления карты */}
          <div style={{ position: 'relative' }} ref={themeRef}>
            <button
              type="button"
              className={`icon-btn ${themeMenuOpen ? 'active' : ''}`}
              onClick={() => setThemeMenuOpen((v) => !v)}
              title="Тема оформления карты"
            >
              <Palette size={17} />
            </button>

            {themeMenuOpen && (
              <div className="floating-panel dropdown-menu" style={{ minWidth: 218 }}>
                {MAP_THEME_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="dropdown-item"
                    onClick={() => {
                      editor.applyThemePreset(preset.id);
                      setThemeMenuOpen(false);
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span
                        style={{
                          width: 14,
                          height: 14,
                          borderRadius: '50%',
                          background: preset.backgroundColor,
                          border: `3px solid ${preset.palette[0]}`,
                          display: 'inline-block',
                        }}
                      />
                      <span style={{ fontWeight: activeThemeId === preset.id ? 700 : 500 }}>
                        {preset.name}
                      </span>
                    </span>
                    {activeThemeId === preset.id && <span className="badge">✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              if (viewMode === 'radial' || viewMode === 'capture') editor.setViewMode('organic');
              onStartPresentation();
            }}
            title="Запустить режим Презентации с облётом веток (F5)"
          >
            <Play size={16} />
            <span className="toolbar-label-wide">Слайд-шоу</span>
          </button>
        </div>

        {/* Правый остров: Слоты плагинов + Тёмная тема + Настройки + Инспектор */}
        <div className="floating-panel topbar-right">
          {toolbarControls.map((ctrl) => {
            const rendered = ctrl.render({
              doc,
              editor,
              isDark: effectiveDark,
            });
            if (!rendered) return null;
            return (
              <React.Fragment key={ctrl.id}>
                {rendered}
                <div className="toolbar-divider" />
              </React.Fragment>
            );
          })}

          {collabToolbarSlot && (
            <>
              {collabToolbarSlot}
              <div className="toolbar-divider" />
            </>
          )}

          <button
            type="button"
            className={`icon-btn ${uiIsDark ? 'active' : ''}`}
            onClick={() => toggleUiDarkAppearance()}
            title={
              uiIsDark
                ? 'Тёмная тема активна — переключить на светлую'
                : 'Включить тёмную тему интерфейса и холста'
            }
            aria-label="Переключить тёмную тему"
          >
            {uiIsDark ? <Sun size={17} color="#fbbf24" /> : <Moon size={17} />}
          </button>

          {onOpenSettings && (
            <button
              type="button"
              className="icon-btn"
              onClick={onOpenSettings}
              title="Настройки приложения (Cmd/Ctrl + ,)"
            >
              <Settings size={17} />
            </button>
          )}

          <div className="toolbar-divider" />

          <button
            type="button"
            className={`icon-btn ${inspectorOpen ? 'active' : ''}`}
            onClick={onToggleInspector}
            title={inspectorOpen ? 'Скрыть инспектор свойств' : 'Открыть инспектор свойств'}
          >
            <PanelRight size={18} />
          </button>

          <div className="toolbar-divider" />

          <button
            type="button"
            className={`brand-logo-btn ${autoHideEnabled ? 'autohide-active' : ''}`}
            onClick={() => {
              const next = !autoHideEnabled;
              updateAppSettings({ mainToolbarAutoHide: next });
              if (next) {
                setHoverRevealed(false);
              }
            }}
            title={
              autoHideEnabled
                ? 'Режим автоскрытия активен — кликните по логотипу, чтобы снова закрепить основной тулбар'
                : 'Скрыть основной тулбар в режим Дзен (будет появляться при наведении на этот логотип справа)'
            }
            aria-label="Переключить автоскрытие основного тулбара"
            aria-pressed={autoHideEnabled}
          >
            <MindMapixLogoGlyph size={21} />
            {autoHideEnabled ? (
              <Pin size={13} color="var(--accent)" />
            ) : (
              <PinOff size={13} style={{ opacity: 0.65 }} />
            )}
          </button>
        </div>
      </div>

      {contextStrip}
      </div>

      {/* Кастомизируемая быстрая панель инструментов (Fast Toolbar) */}
      <FastToolbar
        editor={editor}
        inspectorOpen={inspectorOpen}
        outlineOpen={outlineOpen}
        historyOpen={historyOpen}
        mainToolbarVisible={mainToolbarVisible}
        hasContextStrip={Boolean(contextStrip)}
        onToggleInspector={onToggleInspector}
        onToggleOutline={onToggleOutline}
        onToggleHistory={onToggleHistory}
        onStartPresentation={onStartPresentation}
        onSaveOmx={onSaveOmx}
        onFitScreen={onFitScreen}
      />

      {/* Нижняя правая панель масштаба */}
      {viewMode !== 'radial' && viewMode !== 'capture' && (
        <div className="floating-panel zoom-bar">
          <button
            type="button"
            className="icon-btn"
            onClick={() =>
              editor.zoomAtScreenPoint(0.84, window.innerWidth / 2, window.innerHeight / 2)
            }
            title="Уменьшить масштаб"
          >
            <Minus size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() =>
              editor.setViewport({
                x: editor.store.state.doc.viewport.x,
                y: editor.store.state.doc.viewport.y,
                zoom: 1,
              })
            }
            title="Масштаб 100%"
            style={{ minWidth: 54 }}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() =>
              editor.zoomAtScreenPoint(1.18, window.innerWidth / 2, window.innerHeight / 2)
            }
            title="Увеличить масштаб"
          >
            <Plus size={15} />
          </button>
          <div className="toolbar-divider" />
          <button
            type="button"
            className="icon-btn"
            onClick={onFitScreen}
            title="Вписать всю карту в экран (F)"
          >
            <Maximize2 size={15} />
          </button>
        </div>
      )}
    </>
  );
};
