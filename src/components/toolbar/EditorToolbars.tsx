import { ViewHintButton } from './ViewHintButton';
import { useStore } from '@tanstack/react-store';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleDot,
  CircleHelp,
  Compass,
  CornerLeftUp,
  Disc3,
  Download,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  GraduationCap,
  Grid3X3,
  History,
  KeyRound,
  ListTree,
  LockKeyhole,
  Maximize2,
  Minus,
  Monitor,
  Moon,
  Palette,
  PanelRight,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Spline,
  Sprout,
  Sun,
  Zap,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { estimateTextWidth } from '../../core/geometry/textLayout';
import { applyAppUpdate, useAppUpdateState } from '../../io/appUpdate';
import { resolveActiveGoalLabel } from '../../core/model/horizon';
import {
  MAP_THEME_PRESETS,
  isDarkBackgroundColor,
  isDarkThemeId,
} from '../../core/model/palettes';
import type { WorkspaceViewMode } from '../../core/model/types';
import {
  useActiveUiLexicon,
  useRegisteredToolbarControls,
} from '../../core/plugins/registry';
import type { ExporterContribution } from '../../core/plugins/types';
import {
  openAdminWorkbench,
  useAdminTuningState,
} from '../../core/store/adminTuningStore';
import {
  type UiAppearanceMode,
  applyDocumentUiThemeAttribute,
  isComfortErgonomicMode,
  resolveUiIsDark,
  toggleComfortErgonomicMode,
  updateAppSettings,
  useAppSettings,
  useResolvedUiDark,
} from '../../core/store/appSettingsStore';
import {
  CORE_BASICS_TRACK_ID,
  openProductGuide,
  startOnboardingTrack,
} from '../../core/store/onboardingStore';
import { type EditorController, getVisibleMapPaneSize } from '../../core/store/editorStore';
import {
  EmergenceGlyph,
  HorizonCompassGlyph,
  PreserveProjectGlyph,
} from '../common/IntentionGlyphs';
import { MindMapixBrandMark } from '../common/MindMapixBrandMark';
import { FastToolbar } from './FastToolbar';

const VIEW_MODE_ITEMS: Array<{
  id: WorkspaceViewMode;
  label: string;
  instreamLabel: string;
  renderIcon: () => React.ReactNode;
}> = [
  {
    id: 'organic',
    label: 'Органика',
    instreamLabel: 'Органика',
    renderIcon: () => <Sparkles size={14} />,
  },
  {
    id: 'speed',
    label: 'Speed',
    instreamLabel: 'Капсулы',
    renderIcon: () => <Zap size={14} />,
  },
  {
    id: 'radial',
    label: 'Радиус',
    instreamLabel: 'Радиус',
    renderIcon: () => <Disc3 size={14} />,
  },
  {
    id: 'capture',
    label: 'Пузыри',
    instreamLabel: 'Поток',
    renderIcon: () => <CircleDot size={14} />,
  },
];

interface EditorToolbarsProps {
  editor: EditorController;
  collabToolbarSlot?: React.ReactNode;
  contextStrip?: React.ReactNode;
  breadcrumbs?: Array<{ id: string; title: string }>;
  currentWorkspace?: { id: string; name: string; icon: string; color: string } | null;
  workspaceMaps?: Array<{ id: string; title: string; parentMapId?: string }>;
  currentMapId?: string;
  onSwitchWorkspaceMap?: (targetMapId: string) => void;
  pluginExporters?: ExporterContribution[];
  onRunPluginExporter?: (exporter: ExporterContribution) => void;
  inspectorOpen: boolean;
  outlineOpen: boolean;
  historyOpen?: boolean;
  horizonOpen?: boolean;
  rootsPopoverOpen?: boolean;
  onToggleInspector: () => void;
  onToggleOutline: () => void;
  onToggleHistory?: () => void;
  onToggleHorizon?: () => void;
  onToggleRootsPopover?: () => void;
  onSendNodesToHorizon?: (nodeIds: string[]) => void;
  onToggleNarrativeSplit?: () => void;
  narrativeSplitOpen?: boolean;
  onStartPresentation: () => void;
  onNavigateDashboard: () => void;
  onCreateNewMap: () => void;
  onOpenFileDialog: () => void;
  onSaveOmx: () => void;
  onSaveOmxAs?: () => void;
  onSaveEncryptedOmx?: () => void;
  isSafeMode?: boolean;
  onManageSafeKeys?: () => void;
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
  onOpenGuides?: () => void;
}

export const EditorToolbars: React.FC<EditorToolbarsProps> = ({
  editor,
  collabToolbarSlot,
  contextStrip,
  breadcrumbs = [],
  currentWorkspace,
  workspaceMaps = [],
  currentMapId,
  onSwitchWorkspaceMap,
  pluginExporters,
  onRunPluginExporter,
  inspectorOpen,
  outlineOpen,
  historyOpen = false,
  horizonOpen = false,
  rootsPopoverOpen = false,
  onToggleInspector,
  onToggleOutline,
  onToggleHistory,
  onToggleHorizon,
  onToggleRootsPopover,
  onSendNodesToHorizon,
  onToggleNarrativeSplit,
  narrativeSplitOpen = false,
  onStartPresentation,
  onNavigateDashboard,
  onCreateNewMap,
  onSaveOmx,
  onSaveOmxAs,
  onSaveEncryptedOmx,
  isSafeMode = false,
  onManageSafeKeys,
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
  onOpenGuides,
}) => {
  const appUpdate = useAppUpdateState();
  const [emergenceMenuOpen, setEmergenceMenuOpen] = useState(false);
  const [manifestMenuOpen, setManifestMenuOpen] = useState(false);
  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [viewModeMenuOpen, setViewModeMenuOpen] = useState(false);
  const [opticsMenuOpen, setOpticsMenuOpen] = useState(false);
  const [appearanceMenuOpen, setAppearanceMenuOpen] = useState(false);
  const [foldMenuOpen, setFoldMenuOpen] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  const initialTitleOnFocusRef = useRef('');
  const titleEscapedRef = useRef(false);
  const [hoverRevealed, setHoverRevealed] = useState(false);
  const lastMemoryTabRef = useRef<'outline' | 'history'>('outline');

  const emergenceMenuRef = useRef<HTMLDivElement | null>(null);
  const manifestMenuRef = useRef<HTMLDivElement | null>(null);
  const wsMenuRef = useRef<HTMLDivElement | null>(null);
  const viewModeMenuRef = useRef<HTMLDivElement | null>(null);
  const opticsMenuRef = useRef<HTMLDivElement | null>(null);

  const appearanceRef = useRef<HTMLDivElement | null>(null);
  const foldMenuRef = useRef<HTMLDivElement | null>(null);
  const hudStackRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const appSettings = useAppSettings();
  const lex = useActiveUiLexicon();
  const adminTuning = useAdminTuningState();
  const isInStream = appSettings.headerUxParadigm === 'instream';

  const resolveInstreamSurfaceLabel = useCallback(
    (modeId: WorkspaceViewMode, fallback: string) => {
      if (modeId === 'organic') return lex.surfaceOrganicLabel;
      if (modeId === 'speed') return lex.surfaceSpeedLabel;
      if (modeId === 'radial') return lex.surfaceRadialLabel;
      if (modeId === 'capture') return lex.surfaceCaptureLabel;
      return fallback;
    },
    [
      lex.surfaceOrganicLabel,
      lex.surfaceSpeedLabel,
      lex.surfaceRadialLabel,
      lex.surfaceCaptureLabel,
    ],
  );

  useEffect(() => {
    if (outlineOpen) {
      lastMemoryTabRef.current = 'outline';
    } else if (historyOpen) {
      lastMemoryTabRef.current = 'history';
    }
  }, [outlineOpen, historyOpen]);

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
      hideTimerRef.current = null;
      // Не скрываем шапку, если внутри неё открыт любой поповер (включая плагин Live P2P) или активен фокус ввода
      const stackEl = hudStackRef.current;
      if (stackEl) {
        const hasOpenPopover = Boolean(
          stackEl.querySelector('.dropdown-menu, .collab-popover-card'),
        );
        const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
        const hasInputFocus =
          activeEl instanceof HTMLElement &&
          stackEl.contains(activeEl) &&
          (activeEl.tagName === 'INPUT' ||
            activeEl.tagName === 'TEXTAREA' ||
            activeEl.tagName === 'SELECT');
        if (hasOpenPopover || hasInputFocus) {
          return;
        }
      }
      setHoverRevealed(false);
    }, 420);
  }, [clearHideTimer]);

  useEffect(() => clearHideTimer, [clearHideTimer]);

  const title = useStore(editor.store, (s) => s.doc.meta.title);
  const saveStatus = useStore(editor.store, (s) => s.saveStatus);
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const selectedRelIds = useStore(editor.store, (s) => s.selectedRelIds);
  const isCanvasKineticActive = useStore(
    editor.store,
    (s) => Boolean(s.editingNodeId || s.editingRelId || s.activeTransaction),
  );
  const hasInspectorTarget =
    Boolean(selectedNodeId) || selectedNodeIds.length > 0 || selectedRelIds.length > 0;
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
  const activeProjectionOpticId = useStore(editor.store, (s) => s.activeProjectionOpticId);
  const groundingOpticActive = useStore(editor.store, (s) => s.groundingOpticActive);
  const gardenPulseOpticActive = useStore(editor.store, (s) => s.gardenPulseOpticActive);
  const uiIsDark = useResolvedUiDark();
  const toolbarControls = useRegisteredToolbarControls();
  const headerLensControls = useMemo(
    () => toolbarControls.filter((c) => c.placement !== 'creation-dock'),
    [toolbarControls],
  );
  const epistemicOpticControls = useMemo(
    () =>
      headerLensControls.filter(
        (c) => c.placement === 'epistemic-optic' || Boolean(c.opticMeta),
      ),
    [headerLensControls],
  );
  const instreamRightControls = useMemo(
    () =>
      headerLensControls.filter(
        (c) => c.placement !== 'epistemic-optic' && !c.opticMeta,
      ),
    [headerLensControls],
  );
  const activeEpistemicOptics = useMemo(
    () => epistemicOpticControls.filter((c) => c.opticMeta?.isActive(doc, editor)),
    [
      epistemicOpticControls,
      doc,
      editor,
      activeProjectionOpticId,
      groundingOpticActive,
      gardenPulseOpticActive,
    ],
  );
  const effectiveDark =
    uiIsDark ||
    isDarkThemeId(doc.settings.themeId) ||
    isDarkBackgroundColor(doc.settings.backgroundColor);

  useEffect(() => {
    if (
      !emergenceMenuOpen &&
      !manifestMenuOpen &&
      !appearanceMenuOpen &&
      !wsMenuOpen &&
      !foldMenuOpen &&
      !viewModeMenuOpen &&
      !opticsMenuOpen
    ) {
      return;
    }
    const close = (e: MouseEvent) => {
      const target = e.target as Node;
      if (emergenceMenuRef.current && !emergenceMenuRef.current.contains(target)) {
        setEmergenceMenuOpen(false);
      }
      if (manifestMenuRef.current && !manifestMenuRef.current.contains(target)) {
        setManifestMenuOpen(false);
      }
      if (wsMenuRef.current && !wsMenuRef.current.contains(target)) {
        setWsMenuOpen(false);
      }
      if (viewModeMenuRef.current && !viewModeMenuRef.current.contains(target)) {
        setViewModeMenuOpen(false);
      }
      if (opticsMenuRef.current && !opticsMenuRef.current.contains(target)) {
        setOpticsMenuOpen(false);
      }
      if (appearanceRef.current && !appearanceRef.current.contains(target)) {
        setAppearanceMenuOpen(false);
      }
      if (foldMenuRef.current && !foldMenuRef.current.contains(target)) {
        setFoldMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [
    emergenceMenuOpen,
    manifestMenuOpen,
    appearanceMenuOpen,
    wsMenuOpen,
    foldMenuOpen,
    viewModeMenuOpen,
    opticsMenuOpen,
  ]);

  const selectedNode = selectedNodeId ? doc.nodes[selectedNodeId] : undefined;
  const hasAnyCollapsedNodes = useMemo(
    () => Object.values(doc.nodes).some((n) => n.collapsed && n.childrenIds.length > 0),
    [doc.nodes],
  );

  // Автоматическая ширина поля заголовка карты (с плавным сжатием через CSS flex при нехватке места)
  const titleWidthPx = useMemo(() => {
    const measured = estimateTextWidth(title || 'Без названия', 14, 'Inter', true);
    return Math.max(112, Math.min(330, Math.ceil(measured + 24)));
  }, [title]);

  const saveTooltip =
    saveStatus === 'saving'
      ? 'Сохранение изменений в локальную базу IndexedDB…'
      : saveStatus === 'unsaved'
        ? 'Есть несохранённые изменения…'
        : 'Все изменения сохранены локально в браузере';

  const autoHideEnabled = appSettings.mainToolbarAutoHide;
  const keepOpenForInteraction =
    emergenceMenuOpen ||
    manifestMenuOpen ||
    horizonOpen ||
    rootsPopoverOpen ||
    appearanceMenuOpen ||
    wsMenuOpen ||
    viewModeMenuOpen ||
    opticsMenuOpen ||
    titleFocused;
  const mainToolbarVisible = !autoHideEnabled || hoverRevealed || keepOpenForInteraction;
  const kineticallyQuieted =
    isInStream && isCanvasKineticActive && !keepOpenForInteraction;

  const activeGoal = useMemo(() => resolveActiveGoalLabel(doc), [doc]);
  const activeHorizonCount = useMemo(
    () => (doc.meta.horizon?.possibilities ?? []).filter((p) => p.state !== 'dormant').length,
    [doc.meta.horizon?.possibilities],
  );
  const hasHorizonActivity = Boolean(
    activeGoal || doc.meta.horizon?.intention?.trim() || activeHorizonCount > 0,
  );
  const rootOriginsCount = doc.meta.rootOrigins?.length ?? 0;
  const showFloatingFocusStrip = Boolean(activeGoal && !doc.meta.horizon?.focusStripCollapsed);

  React.useLayoutEffect(() => {
    if (!opticsMenuOpen) return;
    const host = opticsMenuRef.current;
    const menu = host?.querySelector<HTMLElement>('.epistemic-optics-popover');
    if (!host || !menu) return;
    const position = () => {
      const { left, width } = host.getBoundingClientRect();
      const desired = left + (width - menu.offsetWidth) / 2;
      const edge = window.innerWidth - menu.offsetWidth - 10;
      menu.style.left = Math.max(10, Math.min(desired, edge)) - left + 'px';
    };
    position();
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [opticsMenuOpen, activeEpistemicOptics.length]);

  const activeViewMeta =
    VIEW_MODE_ITEMS.find((item) => item.id === viewMode) ?? VIEW_MODE_ITEMS[0]!;
  const modeLabel = (item: typeof activeViewMeta) =>
    isInStream ? resolveInstreamSurfaceLabel(item.id, item.instreamLabel) : item.label;
  const parentBreadcrumb =
    breadcrumbs.length > 1 ? breadcrumbs[breadcrumbs.length - 2] : undefined;
  const fullBreadcrumbPath =
    breadcrumbs.length > 1 ? breadcrumbs.map((b) => b.title).join(' / ') : undefined;

  const setUiAppearance = (nextMode: UiAppearanceMode) => {
    updateAppSettings({ uiAppearance: nextMode });
    applyDocumentUiThemeAttribute(resolveUiIsDark(nextMode));
  };

  // Синхронизируем CSS-отступы безопасной зоны HUD для боковых панелей и левых виджетов (Радар AQAL, левая Fast-панель)
  useEffect(() => {
    const el = hudStackRef.current;
    if (!el || typeof window === 'undefined') return;
    const host = (el.closest('.editor-map-pane') ?? el.parentElement) as HTMLElement | null;
    if (!host) return;

    const leftOffsetPx = outlineOpen || historyOpen ? 324 : 16;
    host.style.setProperty('--editor-left-hud-offset', `${leftOffsetPx}px`);

    const syncHudOffset = () => {
      const h = el.offsetHeight;
      const offsetPx =
        mainToolbarVisible || contextStrip ? Math.max(56, Math.ceil(12 + h + 8)) : 54;
      host.style.setProperty('--editor-hud-bottom', `${offsetPx}px`);
    };

    syncHudOffset();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncHudOffset);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mainToolbarVisible, contextStrip, outlineOpen, historyOpen]);

  return (
    <>
      {/* Полоса-сенсор у верхнего края экрана и угловой триггер Дзен-режима, когда шапка свёрнута */}
      {autoHideEnabled && !mainToolbarVisible && (
        <>
          <div
            className="top-edge-autohide-sensor"
            onPointerEnter={revealMainToolbar}
            aria-hidden="true"
          />
          <div
            className="floating-panel brand-autohide-trigger"
            onPointerEnter={revealMainToolbar}
            onFocus={revealMainToolbar}
          >
            <button
              type="button"
              className="brand-logo-btn"
              onClick={() => updateAppSettings({ mainToolbarAutoHide: false })}
              title="Наведите, чтобы показать шапку · Кликните, чтобы закрепить шапку постоянно"
              aria-label="Показать или закрепить основной тулбар"
            >
              <Pin size={13} style={{ color: 'var(--accent)' }} />
              <MindMapixBrandMark size={23} />
            </button>
            <span
              className={`save-status-badge ${saveStatus}`}
              title={diskSaveFeedback ?? saveTooltip}
            >
              {saveStatus === 'saved' ? <Check size={12} strokeWidth={2.6} /> : '●'}
            </span>
            {!appSettings.fastToolbarVisible && (
              <button
                type="button"
                className="icon-btn"
                style={{ height: 28, minWidth: 28, padding: '0 6px' }}
                onClick={() => updateAppSettings({ fastToolbarVisible: true })}
                title="Показать Fast-панель инструментов"
              >
                <SlidersHorizontal size={14} />
              </button>
            )}
          </div>
        </>
      )}

      <div ref={hudStackRef} className="editor-top-hud-stack">
        <div
          data-header-paradigm={isInStream ? 'instream' : 'classic'}
          data-view-phase={isInStream ? viewMode : undefined}
          className={`editor-top-rail ${mainToolbarVisible ? 'is-visible' : 'is-autohidden'} ${
            autoHideEnabled ? 'is-autohide-corridor' : ''
          } ${isInStream ? 'is-instream' : 'is-classic'} ${
            kineticallyQuieted ? 'is-kinetically-quieted' : ''
          }`}
          onPointerEnter={autoHideEnabled ? revealMainToolbar : undefined}
          onPointerMove={autoHideEnabled ? revealMainToolbar : undefined}
          onPointerLeave={autoHideEnabled ? scheduleHideMainToolbar : undefined}
        >
          {/* ЗОНА 1 (ЛЕВАЯ): В режиме InStream — Смысловой позвоночник (Пространство / Карта + Корни + Горизонт + Память); в Classic — развёрнутый ряд */}
          <div className={`floating-panel topbar-left ${isInStream ? 'is-instream' : ''}`}>
            {autoHideEnabled && (
              <>
                <button
                  type="button"
                  className="icon-btn active header-pin-restore-btn"
                  onClick={() => updateAppSettings({ mainToolbarAutoHide: false })}
                  title="Закрепить верхнюю панель постоянно (выйти из режима автоскрытия)"
                  aria-label="Закрепить верхнюю панель"
                >
                  <Pin size={15} />
                  {!isInStream && <span className="toolbar-btn-label">Закрепить</span>}
                </button>
                <div className="toolbar-divider" />
              </>
            )}

            <button
              type="button"
              className="brand-home-btn"
              onClick={onNavigateDashboard}
              title="Мои карты (библиотека в браузере)"
              aria-label="Мои карты"
            >
              <MindMapixBrandMark size={isInStream ? 24 : 26} />
            </button>

            {!isInStream && (
              <>
                <div className="toolbar-divider" />

                <button
                  type="button"
                  className={`icon-btn ${outlineOpen ? 'active' : ''}`}
                  onClick={onToggleOutline}
                  title="Структура карты и живой поиск (Cmd/Ctrl + K)"
                >
                  <ListTree size={16} />
                  <span className="toolbar-btn-label">Структура</span>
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
                    <History size={16} />
                  </button>
                )}

                <div className="toolbar-divider" />
              </>
            )}

            {/* В InStream — единая хлебная крошка Пространства и Истока перед именем карты; в Classic — переключатель пространства */}
            {(isInStream || currentWorkspace) && (
              <div ref={wsMenuRef} style={{ position: 'relative', flexShrink: 0 }}>
                <button
                  type="button"
                  className={`icon-btn workspace-inline-pill ${
                    isInStream ? 'instream-space-trigger' : ''
                  } ${wsMenuOpen ? 'active' : ''}`}
                  onClick={() => {
                    if (isInStream) {
                      setManifestMenuOpen(false);
                      setOpticsMenuOpen(false);
                      setWsMenuOpen((v) => !v);
                    } else if (workspaceMaps.length > 1) {
                      setWsMenuOpen((v) => !v);
                    } else {
                      onNavigateDashboard();
                    }
                  }}
                  title={
                    isInStream
                      ? currentWorkspace
                        ? `Пространство «${currentWorkspace.name}» — переключить карту, создать новую или открыть файл`
                        : 'Пространство, создание новой карты и открытие файла (.omx / .imx)'
                      : workspaceMaps.length > 1
                        ? `Пространство «${currentWorkspace?.name ?? ''}» — переключить карту (${workspaceMaps.length})`
                        : `Пространство «${currentWorkspace?.name ?? ''}»`
                  }
                  aria-label={
                    isInStream
                      ? 'Пространство и создание карт'
                      : 'Переключить карту в пространстве'
                  }
                  aria-expanded={wsMenuOpen}
                >
                  {isInStream ? (
                    currentWorkspace ? (
                      <>
                        <span
                          className="workspace-color-dot"
                          style={{ background: currentWorkspace.color, opacity: 0.85 }}
                        />
                        <span className="instream-space-name">{currentWorkspace.name}</span>
                        <ChevronDown size={11} style={{ opacity: 0.55 }} />
                      </>
                    ) : (
                      <>
                        <EmergenceGlyph
                          size={16}
                          family={appSettings.intentionGlyphFamily}
                          className="intention-glyph-svg"
                        />
                        <ChevronDown size={11} style={{ opacity: 0.55 }} />
                      </>
                    )
                  ) : (
                    currentWorkspace && (
                      <>
                        <span
                          className="workspace-color-dot"
                          style={{ background: currentWorkspace.color }}
                        />
                        <span style={{ fontSize: 13 }}>{currentWorkspace.icon}</span>
                        {workspaceMaps.length > 1 && (
                          <ChevronDown size={11} style={{ opacity: 0.65 }} />
                        )}
                      </>
                    )
                  )}
                </button>

                {wsMenuOpen && (isInStream || workspaceMaps.length > 1) && (
                  <div
                    className="floating-panel dropdown-menu"
                    style={{ minWidth: 268, maxHeight: 380, overflowY: 'auto' }}
                  >
                    {currentWorkspace && workspaceMaps.length > 0 && (
                      <>
                        <div className="dropdown-section-caption">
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
                        {isInStream && <div className="dropdown-divider" />}
                      </>
                    )}

                    {isInStream && (
                      <>
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setWsMenuOpen(false);
                            onCreateNewMap();
                          }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <Plus size={15} style={{ flexShrink: 0 }} /> Новая карта
                          </span>
                        </button>
                        {onOpenGuides && (
                          <button
                            type="button"
                            className="dropdown-item onboarding-guides-item"
                            onClick={() => {
                              setWsMenuOpen(false);
                              onOpenGuides();
                            }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <BookOpen size={15} style={{ flexShrink: 0 }} /> Гайды и жизненные
                              рецепты…
                            </span>
                            <span className="dropdown-shortcut">⌥G</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setWsMenuOpen(false);
                            startOnboardingTrack(CORE_BASICS_TRACK_ID, { resetTrackSteps: true });
                          }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <GraduationCap size={15} style={{ flexShrink: 0 }} /> Живая практика
                            (60 сек)…
                          </span>
                        </button>
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setWsMenuOpen(false);
                            onOpenFileDialog();
                          }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <FolderOpen size={15} style={{ flexShrink: 0 }} /> Открыть .imx / .mmap / .mytx / .omx…
                          </span>
                          <span className="dropdown-shortcut">⌘O</span>
                        </button>
                        <div className="dropdown-divider" />
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setWsMenuOpen(false);
                            onNavigateDashboard();
                          }}
                        >
                          <span>Мои карты и пространства…</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {isInStream && currentWorkspace && (
              <span className="instream-crumb-slash" aria-hidden="true">
                /
              </span>
            )}

            {parentBreadcrumb && (
              <button
                type="button"
                className="inline-parent-crumb-btn"
                onClick={() => onSwitchWorkspaceMap?.(parentBreadcrumb.id)}
                title={`Вернуться в родительскую карту: ${fullBreadcrumbPath ?? parentBreadcrumb.title}`}
              >
                <CornerLeftUp size={12} />
                <span className="inline-parent-crumb-text">{parentBreadcrumb.title}</span>
                <span style={{ opacity: 0.45 }}>/</span>
              </button>
            )}

            <div className="map-title-wrap">
              <input
                type="text"
                className="map-title-input"
                style={{ width: `${titleWidthPx}px` }}
                value={title}
                title={fullBreadcrumbPath ?? title}
                placeholder="Название карты…"
                aria-label="Название карты"
                onFocus={() => {
                  initialTitleOnFocusRef.current = title;
                  titleEscapedRef.current = false;
                  setTitleFocused(true);
                }}
                onChange={(e) => editor.setMapTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    titleEscapedRef.current = true;
                    editor.setMapTitle(initialTitleOnFocusRef.current);
                    e.currentTarget.blur();
                  }
                }}
                onBlur={(e) => {
                  setTitleFocused(false);
                  if (titleEscapedRef.current) {
                    titleEscapedRef.current = false;
                    return;
                  }
                  editor.setMapTitle(e.target.value.trim());
                }}
              />
            </div>

            {/* В InStream действует физика тишины: зелёная галочка «сохранено» не создаёт шума, индикатор проявляется только при записи */}
            {(!isInStream || saveStatus !== 'saved') && (
              <span
                className={`save-status-badge ${saveStatus}`}
                title={diskSaveFeedback ?? saveTooltip}
                aria-label={diskSaveFeedback ?? saveTooltip}
              >
                {saveStatus === 'saved' ? <Check size={12} strokeWidth={2.6} /> : '●'}
              </span>
            )}

            {rootOriginsCount > 0 && onToggleRootsPopover && (
              <button
                type="button"
                className={`icon-btn roots-lineage-pill ${
                  isInStream ? 'is-instream' : ''
                } ${rootsPopoverOpen ? 'active' : ''}`}
                onClick={() => {
                  setEmergenceMenuOpen(false);
                  setManifestMenuOpen(false);
                  setWsMenuOpen(false);
                  onToggleRootsPopover();
                }}
                title={`Питающие корни пространства (${rootOriginsCount})`}
                aria-label="Корни пространства"
                aria-expanded={rootsPopoverOpen}
              >
                <Sprout
                  size={14}
                  style={{ color: isInStream && !rootsPopoverOpen ? undefined : '#10b981' }}
                />
                <span className="roots-pill-label">
                  {isInStream ? rootOriginsCount : `Корни (${rootOriginsCount})`}
                </span>
              </button>
            )}

            {appSettings.showHorizonCompass && onToggleHorizon && (
              isInStream && showFloatingFocusStrip && activeGoal ? (
                <div
                  className={`instream-inline-horizon-pill ${horizonOpen ? 'active' : ''}`}
                  role="status"
                  aria-label="Текущая цель карты"
                >
                  <button
                    type="button"
                    className="instream-inline-horizon-main horizon-compass-trigger"
                    onClick={() => {
                      setWsMenuOpen(false);
                      setManifestMenuOpen(false);
                      onToggleHorizon();
                    }}
                    title={`Горизонт · Активная цель: ${activeGoal.label} (кликните, чтобы открыть Горизонт)`}
                    aria-label="Намерение и Горизонт"
                    aria-expanded={horizonOpen}
                  >
                    <HorizonCompassGlyph
                      size={15}
                      family={appSettings.intentionGlyphFamily}
                      className="intention-glyph-svg"
                    />
                    <span className="instream-horizon-goal-text">{activeGoal.label}</span>
                  </button>
                  <button
                    type="button"
                    className="instream-inline-horizon-collapse horizon-focus-collapse-btn"
                    onClick={() => editor.setHorizonFocusStripCollapsed(true)}
                    title="Свернуть ориентир цели в тихий компас"
                    aria-label="Свернуть строку ориентира"
                  >
                    ×
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className={`icon-btn intention-menu-trigger horizon-compass-trigger ${
                    horizonOpen ? 'active' : ''
                  } ${hasHorizonActivity ? 'has-horizon-activity' : ''}`}
                  onClick={() => {
                    setEmergenceMenuOpen(false);
                    setManifestMenuOpen(false);
                    setWsMenuOpen(false);
                    if (activeGoal && doc.meta.horizon?.focusStripCollapsed && !horizonOpen) {
                      editor.setHorizonFocusStripCollapsed(false);
                    }
                    onToggleHorizon();
                  }}
                  title={
                    activeGoal
                      ? `Горизонт · Цель: ${activeGoal.label}`
                      : doc.meta.horizon?.intention
                        ? `Горизонт · Намерение: ${doc.meta.horizon.intention}`
                        : 'Намерение и Горизонт возможностей'
                  }
                  aria-label="Намерение и Горизонт"
                  aria-expanded={horizonOpen}
                >
                  <HorizonCompassGlyph
                    family={appSettings.intentionGlyphFamily}
                    className="intention-glyph-svg"
                  />
                  {hasHorizonActivity && (
                    <span className="horizon-activity-dot" aria-hidden="true" />
                  )}
                </button>
              )
            )}

            {diskSaveFeedback && (
              <span
                className="badge hide-on-narrow-pane"
                style={{
                  background: 'rgba(16, 185, 129, 0.14)',
                  color: '#059669',
                  maxWidth: 168,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={diskSaveFeedback}
              >
                {diskSaveFeedback}
              </span>
            )}

            {isInStream ? (
              <>
                <div className="toolbar-divider" />
                <button
                  type="button"
                  className={`icon-btn instream-memory-trigger ${
                    outlineOpen || historyOpen ? 'active' : ''
                  }`}
                  onClick={() => {
                    if (outlineOpen) {
                      onToggleOutline();
                    } else if (historyOpen && onToggleHistory) {
                      onToggleHistory();
                    } else if (lastMemoryTabRef.current === 'history' && onToggleHistory) {
                      onToggleHistory();
                    } else {
                      onToggleOutline();
                    }
                  }}
                  title="Пространственная память: Структура и поиск (⌘K) · История и снимки версий (⌥H)"
                  aria-label="Пространственная память: Структура и История"
                  aria-pressed={outlineOpen || historyOpen}
                >
                  {historyOpen ? <History size={15} /> : <ListTree size={15} />}
                </button>
              </>
            ) : (
              <>
                <div className="toolbar-divider" />

                {/* ИНТЕНЦИЯ 1 (Classic): Исток / Привнесение */}
                <div ref={emergenceMenuRef} style={{ position: 'relative', flexShrink: 0 }}>
                  <button
                    type="button"
                    className={`icon-btn intention-menu-trigger emergence-menu-trigger ${
                      emergenceMenuOpen ? 'active' : ''
                    }`}
                    onClick={() => {
                      setManifestMenuOpen(false);
                      setEmergenceMenuOpen((v) => !v);
                    }}
                    title="Создать новую карту, открыть или импортировать материал"
                    aria-label="Меню создания и открытия карт"
                    aria-expanded={emergenceMenuOpen}
                  >
                    <EmergenceGlyph
                      family={appSettings.intentionGlyphFamily}
                      className="intention-glyph-svg"
                    />
                    {appSettings.intentionGlyphLabelMode !== 'glyph-only' && (
                      <span className="intention-menu-label">
                        {appSettings.intentionGlyphLabelMode === 'narrative'
                          ? lex.editorEmergenceNarrativeLabel
                          : lex.editorEmergenceFunctionalLabel}
                      </span>
                    )}
                    <ChevronDown size={11} className="intention-chevron-svg" />
                  </button>

                  {emergenceMenuOpen && (
                    <div className="floating-panel dropdown-menu" style={{ minWidth: 282 }}>
                      <button
                        type="button"
                        className="dropdown-item"
                        onClick={() => {
                          setEmergenceMenuOpen(false);
                          onCreateNewMap();
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Plus size={15} style={{ flexShrink: 0 }} /> Новая карта
                        </span>
                      </button>
                      {onOpenGuides && (
                        <button
                          type="button"
                          className="dropdown-item onboarding-guides-item"
                          onClick={() => {
                            setEmergenceMenuOpen(false);
                            onOpenGuides();
                          }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <BookOpen size={15} style={{ flexShrink: 0 }} /> Гайды и жизненные
                            рецепты…
                          </span>
                          <span className="dropdown-shortcut">⌥G</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="dropdown-item"
                        onClick={() => {
                          setEmergenceMenuOpen(false);
                          startOnboardingTrack(CORE_BASICS_TRACK_ID, { resetTrackSteps: true });
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <GraduationCap size={15} style={{ flexShrink: 0 }} /> Живая практика
                          (60 сек)…
                        </span>
                      </button>
                      <button
                        type="button"
                        className="dropdown-item"
                        onClick={() => {
                          setEmergenceMenuOpen(false);
                          onOpenFileDialog();
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <FolderOpen size={15} style={{ flexShrink: 0 }} /> Открыть .imx / .mmap / .mytx / .omx…
                        </span>
                        <span className="dropdown-shortcut">⌘O</span>
                      </button>
                      <div className="dropdown-divider" />
                      <button
                        type="button"
                        className="dropdown-item"
                        onClick={() => {
                          setEmergenceMenuOpen(false);
                          onNavigateDashboard();
                        }}
                      >
                        <span>Мои карты и пространства…</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* ИНТЕНЦИЯ 2 (Classic): Сохранение среды и Внешние представления */}
                <div ref={manifestMenuRef} style={{ position: 'relative', flexShrink: 0 }}>
                  <button
                    type="button"
                    className={`icon-btn intention-menu-trigger manifest-menu-trigger ${
                      manifestMenuOpen ? 'active' : ''
                    }`}
                    onClick={() => {
                      setEmergenceMenuOpen(false);
                      setManifestMenuOpen((v) => !v);
                    }}
                    title="Сохранить среду (.omx, .zip) или экспортировать внешнее представление (PDF, SVG, PNG, OPML, MD)"
                    aria-label="Меню сохранения и экспорта"
                    aria-expanded={manifestMenuOpen}
                  >
                    <PreserveProjectGlyph
                      family={appSettings.intentionGlyphFamily}
                      className="intention-glyph-svg"
                    />
                    {appSettings.intentionGlyphLabelMode !== 'glyph-only' && (
                      <span className="intention-menu-label">
                        {appSettings.intentionGlyphLabelMode === 'narrative'
                          ? lex.editorProjectionNarrativeLabel
                          : lex.editorProjectionFunctionalLabel}
                      </span>
                    )}
                    <ChevronDown size={11} className="intention-chevron-svg" />
                  </button>

                  {manifestMenuOpen && (
                    <div className="floating-panel dropdown-menu" style={{ minWidth: 300 }}>
                      <div className="dropdown-section-caption">
                        {isSafeMode ? 'Сейф-режим (зашифрованный .omx)' : 'Сохранение среды'}
                      </div>
                      <button
                        type="button"
                        className="dropdown-item"
                        onClick={() => {
                          setManifestMenuOpen(false);
                          onSaveOmx();
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          {isSafeMode ? (
                            <LockKeyhole size={15} style={{ flexShrink: 0 }} />
                          ) : (
                            <Download size={15} style={{ flexShrink: 0 }} />
                          )}{' '}
                          {isSafeMode
                            ? linkedDiskFileName
                              ? `Сохранить зашифрованный ${linkedDiskFileName}`
                              : 'Сохранить зашифрованный .omx'
                            : linkedDiskFileName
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
                            setManifestMenuOpen(false);
                            onSaveOmxAs();
                          }}
                        >
                          <span>
                            {isSafeMode ? 'Сохранить зашифрованный как…' : 'Сохранить как (.omx)…'}
                          </span>
                          <span className="dropdown-shortcut">⇧⌘S</span>
                        </button>
                      )}
                      {!isSafeMode && onSaveEncryptedOmx && (
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setManifestMenuOpen(false);
                            onSaveEncryptedOmx();
                          }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <LockKeyhole size={15} style={{ flexShrink: 0 }} />
                            Сохранить с шифрованием (.omx)…
                          </span>
                        </button>
                      )}
                      {isSafeMode && onManageSafeKeys && (
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setManifestMenuOpen(false);
                            onManageSafeKeys();
                          }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <KeyRound size={15} style={{ flexShrink: 0 }} />
                            Ключи шифрования и Passkey…
                          </span>
                        </button>
                      )}
                      {!isSafeMode && onExportWorkspaceBackup && (
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setManifestMenuOpen(false);
                            onExportWorkspaceBackup();
                          }}
                        >
                          <span>Резервные копии</span>
                        </button>
                      )}

                      <div className="dropdown-divider" />
                      <div className="dropdown-section-caption">Внешние представления</div>

                      {onExportPdf && (
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setManifestMenuOpen(false);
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
                            setManifestMenuOpen(false);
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
                          setManifestMenuOpen(false);
                          onExportSvg();
                        }}
                      >
                        <span>Экспорт в SVG (вектор)</span>
                      </button>
                      <button
                        type="button"
                        className="dropdown-item"
                        onClick={() => {
                          setManifestMenuOpen(false);
                          onExportPng();
                        }}
                      >
                        <span>Экспорт в PNG (HiDPI 2x)</span>
                      </button>
                      <button
                        type="button"
                        className="dropdown-item"
                        onClick={() => {
                          setManifestMenuOpen(false);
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
                              setManifestMenuOpen(false);
                              onRunPluginExporter(exporter);
                            }}
                          >
                            <span>{exporter.menuLabel}</span>
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* ЗОНА 1 (ЦЕНТР): Пластика поверхности + (в режиме InStream) O(1) мультиплексор методологических оптик */}
          <div
            className={`floating-panel topbar-center ${isInStream ? 'is-instream' : ''}`}
            ref={viewModeMenuRef}
            onKeyDown={(event) => {
              // Keep native tab navigation here instead of adding a canvas branch.
              if (event.key === 'Tab') event.stopPropagation();
            }}
          >
            <div className="view-switcher-pills" role="tablist" aria-label="Режим отображения">
              {VIEW_MODE_ITEMS.map((item) => (
                <ViewHintButton
                  dark={effectiveDark}
                  mode={item.id}
                  heading={modeLabel(item)}
                  key={item.id}
                  type="button"
                  data-view-mode={item.id}
                  className={`view-pill ${viewMode === item.id ? 'active' : ''}`}
                  onClick={() => editor.setViewMode(item.id)}
                >
                  {modeLabel(item)}
                </ViewHintButton>
              ))}
            </div>

            {/* Компактный Priority+ селектор для узких окон и Split-Screen */}
            <div className="view-switcher-compact-wrap">
              <ViewHintButton
                dark={effectiveDark}
                mode={activeViewMeta.id}
                heading={modeLabel(activeViewMeta)}
                type="button"
                className={`icon-btn view-switcher-compact-btn ${viewModeMenuOpen ? 'active' : ''}`}
                onClick={() => setViewModeMenuOpen((v) => !v)}
                aria-expanded={viewModeMenuOpen}
                aria-label="Выбрать режим отображения"
              >
                {activeViewMeta.renderIcon()}
                <span>
                  {modeLabel(activeViewMeta)}
                </span>
                <ChevronDown size={13} style={{ opacity: 0.7 }} />
              </ViewHintButton>

              {viewModeMenuOpen && (
                <div
                  className="floating-panel dropdown-menu"
                  style={{ left: '50%', transform: 'translateX(-50%)', minWidth: 215 }}
                >
                  {VIEW_MODE_ITEMS.map((item) => {
                    const isCurrent = viewMode === item.id;
                    return (
                      <ViewHintButton
                        dark={effectiveDark}
                        mode={item.id}
                        heading={modeLabel(item)}
                        key={item.id}
                        data-view-mode={item.id}
                        type="button"
                        className="dropdown-item"
                        onClick={() => {
                          editor.setViewMode(item.id);
                          setViewModeMenuOpen(false);
                        }}
                      >
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 8,
                            fontWeight: isCurrent ? 700 : 500,
                          }}
                        >
                          {item.renderIcon()}
                          <span>
                            {modeLabel(item)}
                          </span>
                        </span>
                        {isCurrent && <span className="badge">✓</span>}
                      </ViewHintButton>
                    );
                  })}
                </div>
              )}
            </div>

            {epistemicOpticControls.length > 0 && (
              <>
                <div className="toolbar-divider" />
                <div ref={opticsMenuRef} style={{ position: 'relative', flexShrink: 0 }}>
                  <ViewHintButton
                    dark={effectiveDark}
                    mode="optics"
                    heading={lex.editorOpticsLabel}
                    type="button"
                    data-testid="epistemic-optics-trigger"
                    className={`icon-btn epistemic-optics-trigger ${
                      opticsMenuOpen || activeEpistemicOptics.length > 0 ? 'active' : ''
                    }`}
                    onClick={() => {
                      setViewModeMenuOpen(false);
                      setOpticsMenuOpen((v) => !v);
                    }}
                    detail={
                      activeEpistemicOptics.length > 0
                        ? `Активные оптики мышления: ${activeEpistemicOptics
                            .map((c) => c.opticMeta?.shortLabel ?? c.id)
                            .join(', ')}`
                        : undefined
                    }
                    aria-label="Методологические оптики мышления"
                    aria-expanded={opticsMenuOpen}
                  >
                    <Compass
                      size={14}
                      color={
                        activeEpistemicOptics[0]?.opticMeta?.accentColor &&
                        activeEpistemicOptics.length > 0
                          ? activeEpistemicOptics[0].opticMeta.accentColor
                          : undefined
                      }
                    />
                    <span className="toolbar-plugin-label">
                      {activeEpistemicOptics.length === 0
                        ? lex.editorOpticsLabel
                        : activeEpistemicOptics.length === 1
                          ? activeEpistemicOptics[0]!.opticMeta?.shortLabel ??
                            lex.editorOpticsLabel
                          : `${
                              activeEpistemicOptics[0]!.opticMeta?.shortLabel ??
                              lex.editorOpticsLabel
                            } +${activeEpistemicOptics.length - 1}`}
                    </span>
                    <ChevronDown size={11} style={{ opacity: 0.6 }} />
                  </ViewHintButton>

                  {opticsMenuOpen && (
                    <div
                      className="floating-panel dropdown-menu epistemic-optics-popover"
                    >
                      <div className="dropdown-section-caption">
                        Методологические оптики мышления
                      </div>
                      {epistemicOpticControls.map((ctrl) => {
                        const meta = ctrl.opticMeta;
                        if (!meta) {
                          return (
                            <div key={ctrl.id} style={{ padding: '4px 8px' }}>
                              {ctrl.render({ doc, editor, isDark: effectiveDark })}
                            </div>
                          );
                        }
                        const active = meta.isActive(doc, editor);
                        return (
                          <ViewHintButton
                            mode="optics"
                            optic={meta}
                            dark={effectiveDark}
                            heading={meta.hint?.question ?? meta.title}
                            aria-pressed={active}
                            key={ctrl.id}
                            type="button"
                            data-optic-id={ctrl.id}
                            className={`dropdown-item epistemic-optic-item ${
                              active ? 'is-active-optic' : ''
                            }`}
                            onClick={() => {
                              meta.onToggle({
                                doc,
                                editor,
                                isDark: effectiveDark,
                                onSendNodesToHorizon,
                              });
                            }}
                          >
                            <span
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'flex-start',
                                gap: 2,
                                textAlign: 'left',
                                minWidth: 0,
                              }}
                            >
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 7,
                                  fontWeight: active ? 700 : 600,
                                }}
                              >
                                {meta.icon ?? (
                                  <Compass
                                    size={14}
                                    color={active ? meta.accentColor : undefined}
                                  />
                                )}
                                <span>{meta.title}</span>
                              </span>
                              {meta.description && (
                                <span className="optic-summary"
                                  style={{
                                    fontSize: 11,
                                    color: 'var(--text-secondary)',
                                    lineHeight: 1.32,
                                    whiteSpace: 'normal',
                                  }}
                                >
                                  {meta.description}
                                </span>
                              )}
                            </span>
                            <span
                              className="badge"
                              style={
                                active && meta.accentColor
                                  ? {
                                      background: `${meta.accentColor}22`,
                                      color: effectiveDark ? '#f8fafc' : meta.accentColor,
                                    }
                                  : undefined
                              }
                            >
                              {active ? 'Вкл' : 'Выкл'}
                            </span>
                          </ViewHintButton>
                        );
                      })}
                      {onOpenGuides && (
                        <>
                          <div className="dropdown-divider" />
                          <button
                            type="button"
                            data-testid="optics-open-guides-btn"
                            className="dropdown-item"
                            onClick={() => {
                              setOpticsMenuOpen(false);
                              onOpenGuides();
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                              <BookOpen size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                              <span>Подобрать рецепт под жизненную задачу…</span>
                            </span>
                            <span className="dropdown-shortcut">⌥G</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* ЗОНА 1 (ПРАВЫЙ КОНТУР): В режиме InStream — изолированная круглая Орбита Соприсутствия (⚭) + Правый остров (Кокон Внимания · Среда · Проекция) */}
          <div className="topbar-right-cluster">
            {isInStream && collabToolbarSlot && (
              <div
                className="floating-panel topbar-presence-orbit"
                data-testid="topbar-presence-orbit"
              >
                {collabToolbarSlot}
              </div>
            )}

            <div className={`floating-panel topbar-right ${isInStream ? 'is-instream' : ''}`}>
              {(isInStream ? instreamRightControls : headerLensControls).map((ctrl) => {
                const rendered = ctrl.render({
                  doc,
                  editor,
                  isDark: effectiveDark,
                });
                if (!rendered) return null;
                return (
                  <React.Fragment key={ctrl.id}>
                    {rendered}
                    {!isInStream && <div className="toolbar-divider" />}
                  </React.Fragment>
                );
              })}

              {!isInStream && collabToolbarSlot && (
                <>
                  <span
                    data-testid="topbar-presence-orbit"
                    style={{ display: 'inline-flex', alignItems: 'center' }}
                  >
                    {collabToolbarSlot}
                  </span>
                  <div className="toolbar-divider" />
                </>
              )}

              {!isInStream && (
                <>
                  <button
                    type="button"
                    className="icon-btn hide-on-ultra-narrow"
                    onClick={() => {
                      if (viewMode === 'radial' || viewMode === 'capture') {
                        editor.setViewMode('organic');
                      }
                      onStartPresentation();
                    }}
                    title="Запустить режим Презентации с облётом веток (F5)"
                    aria-label="Слайд-шоу"
                  >
                    <Play size={15} />
                    <span className="toolbar-label-wide">Слайд-шоу</span>
                  </button>
                  {onToggleNarrativeSplit && (
                    <button
                      type="button"
                      data-testid="open-narrative-split-btn"
                      className={`icon-btn hide-on-narrow-pane ${narrativeSplitOpen ? 'active' : ''}`}
                      onClick={onToggleNarrativeSplit}
                      title="Открыть Маршрут рассказа (линейная нить в Split-Screen)"
                      aria-label="Маршрут рассказа"
                    >
                      <FileText size={15} />
                      <span className="toolbar-label-wide">Маршрут</span>
                    </button>
                  )}
                </>
              )}

              {/* Единое меню «Вид и оформление»: Тема UI + Палитра карты + Сетка + Точки Безье + Дзен */}
              <div style={{ position: 'relative' }} ref={appearanceRef}>
                <button
                  type="button"
                  className={`icon-btn ${appearanceMenuOpen ? 'active' : ''}`}
                  onClick={() => setAppearanceMenuOpen((v) => !v)}
                  title="Вид, тема интерфейса, палитра карты, сетка и все настройки (⌘,)"
                  aria-label="Вид и оформление"
                  aria-expanded={appearanceMenuOpen}
                >
                  <Palette size={16} />
                  {!isInStream && (
                    <>
                      <span className="toolbar-plugin-label">Вид</span>
                      <ChevronDown size={12} style={{ opacity: 0.65 }} />
                    </>
                  )}
                </button>

                {appearanceMenuOpen && (
                  <div
                    className="floating-panel dropdown-menu dropdown-align-right view-appearance-popover"
                    style={{ minWidth: 268 }}
                  >
                    <div className="popover-section-caption">Оболочка интерфейса</div>
                    <div className="appearance-mode-pills">
                      {(
                        [
                          { id: 'light', label: 'Светлая', Icon: Sun },
                          { id: 'dark', label: 'Тёмная', Icon: Moon },
                          { id: 'system', label: 'Авто', Icon: Monitor },
                        ] as Array<{ id: UiAppearanceMode; label: string; Icon: typeof Sun }>
                      ).map(({ id, label, Icon }) => (
                        <button
                          key={id}
                          type="button"
                          className={`appearance-mode-pill ${
                            appSettings.uiAppearance === id ? 'active' : ''
                          }`}
                          onClick={() => setUiAppearance(id)}
                        >
                          <Icon size={13} />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>

                    <div className="dropdown-divider" />

                    <div className="popover-section-caption">Палитра самой карты</div>
                    <div className="map-presets-compact-list">
                      {MAP_THEME_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            editor.applyThemePreset(preset.id);
                            setAppearanceMenuOpen(false);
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
                                flexShrink: 0,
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

                    <div className="dropdown-divider" />

                    <div className="popover-section-caption">Холст и концентрация</div>
                    {viewMode !== 'radial' && viewMode !== 'capture' && (
                      <>
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => editor.updateSettings({ gridVisible: !gridVisible })}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <Grid3X3 size={15} />
                            <span>Сетка холста</span>
                          </span>
                          {gridVisible && <span className="badge">Вкл</span>}
                        </button>

                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() =>
                            editor.updateSettings({ controlPointsVisible: !controlPointsVisible })
                          }
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <Spline size={15} />
                            <span>Точки кривых Безье</span>
                          </span>
                          {controlPointsVisible && <span className="badge">Вкл</span>}
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      data-testid="toolbar-comfort-mode-item"
                      className="dropdown-item"
                      onClick={() => {
                        toggleComfortErgonomicMode();
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <Eye size={15} />
                        <span>Крупный спокойный режим (детям и 60+)</span>
                      </span>
                      {isComfortErgonomicMode(appSettings) && <span className="badge">Вкл</span>}
                    </button>

                    <button
                      type="button"
                      className="dropdown-item zen-autohide-toggle-item"
                      onClick={() => {
                        const next = !autoHideEnabled;
                        updateAppSettings({ mainToolbarAutoHide: next });
                        setAppearanceMenuOpen(false);
                        if (next) {
                          setHoverRevealed(false);
                        }
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <EyeOff size={15} />
                        <span>Режим Дзен (автоскрытие шапки)</span>
                      </span>
                      {autoHideEnabled && <span className="badge">Вкл</span>}
                    </button>

                    {onOpenGuides && (
                      <>
                        <div className="dropdown-divider" />
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setAppearanceMenuOpen(false);
                            onOpenGuides();
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <BookOpen size={15} />
                            <span>Гайды и жизненные рецепты…</span>
                          </span>
                          <span className="dropdown-shortcut">⌥G</span>
                        </button>
                      </>
                    )}

                    <div className="dropdown-divider" />
                    <button
                      type="button"
                      data-testid="toolbar-update-app-item"
                      className="dropdown-item"
                      disabled={appUpdate.updating}
                      onClick={() => {
                        setAppearanceMenuOpen(false);
                        void applyAppUpdate({ editor });
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <RefreshCw size={15} />
                        <span>
                          {appUpdate.updating ? 'Обновление…' : 'Обновить приложение'}
                        </span>
                      </span>
                      {appUpdate.updateAvailable && <span className="badge">Новое</span>}
                    </button>

                    {onOpenSettings && (
                      <>
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setAppearanceMenuOpen(false);
                            onOpenSettings();
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <Settings size={15} />
                            <span>Все настройки…</span>
                          </span>
                          <span className="dropdown-shortcut">⌘,</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {appUpdate.updateAvailable && (
                <button
                  type="button"
                  data-testid="topbar-update-available-btn"
                  className="icon-btn active"
                  disabled={appUpdate.updating}
                  onClick={() => void applyAppUpdate({ editor })}
                  title="Доступна новая версия MindMapix — нажмите, чтобы обновить без потери данных"
                  aria-label="Обновить приложение"
                >
                  <RefreshCw size={15} />
                  <span className="toolbar-btn-label">Обновить</span>
                </button>
              )}

              {adminTuning.adminModeEnabled && (
                <button
                  type="button"
                  data-testid="editor-open-admin-workbench-btn"
                  className="admin-pill-trigger"
                  onClick={() => openAdminWorkbench()}
                  title="Открыть Лабораторию Admin: онтология и fine-tuning (⌘⌥⇧A)"
                >
                  Admin
                </button>
              )}

              {!isInStream && onOpenSettings && (
                <button
                  type="button"
                  className="icon-btn hide-on-narrow-pane"
                  onClick={onOpenSettings}
                  title="Настройки приложения (Cmd/Ctrl + ,)"
                  aria-label="Настройки приложения"
                >
                  <Settings size={16} />
                </button>
              )}

              {(!isInStream || hasInspectorTarget) && (
                <>
                  {!isInStream && <div className="toolbar-divider" />}
                  <button
                    type="button"
                    className={`icon-btn ${
                      inspectorOpen && hasInspectorTarget ? 'active' : ''
                    }`}
                    onClick={onToggleInspector}
                    title={
                      !hasInspectorTarget
                        ? 'Выберите узел или связь для открытия инспектора свойств'
                        : inspectorOpen
                          ? 'Скрыть инспектор свойств'
                          : 'Открыть инспектор свойств'
                    }
                    aria-label="Инспектор свойств"
                  >
                    <PanelRight size={17} />
                  </button>
                </>
              )}

              {isInStream && (
                <>
                  <div className="toolbar-divider" />
                  <div ref={manifestMenuRef} style={{ position: 'relative', flexShrink: 0 }}>
                    <button
                      type="button"
                      className={`icon-btn intention-menu-trigger manifest-menu-trigger instream-projection-trigger ${
                        manifestMenuOpen ? 'active' : ''
                      }`}
                      onClick={() => {
                        setWsMenuOpen(false);
                        setOpticsMenuOpen(false);
                        setAppearanceMenuOpen(false);
                        setManifestMenuOpen((v) => !v);
                      }}
                      title="Проекция, показ (Слайд-шоу F5), сохранение среды (.omx, .zip) и экспорт (PDF, SVG, PNG, OPML, MD)"
                      aria-label="Проекция, показ и сохранение"
                      aria-expanded={manifestMenuOpen}
                    >
                      <PreserveProjectGlyph
                        family={appSettings.intentionGlyphFamily}
                        className="intention-glyph-svg"
                      />
                      {appSettings.intentionGlyphLabelMode !== 'glyph-only' && (
                        <span className="intention-menu-label">
                          {lex.editorProjectionNarrativeLabel}
                        </span>
                      )}
                      <ChevronDown size={11} className="intention-chevron-svg" />
                    </button>

                    {manifestMenuOpen && (
                      <div
                        className="floating-panel dropdown-menu dropdown-align-right"
                        style={{ minWidth: 304 }}
                      >
                        <div className="dropdown-section-caption">Живой показ</div>
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setManifestMenuOpen(false);
                            if (viewMode === 'radial' || viewMode === 'capture') {
                              editor.setViewMode('organic');
                            }
                            onStartPresentation();
                          }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <Play size={15} style={{ flexShrink: 0 }} /> Слайд-шоу с облётом веток
                          </span>
                          <span className="dropdown-shortcut">F5</span>
                        </button>

                        {onToggleNarrativeSplit && (
                          <button
                            type="button"
                            data-testid="open-narrative-split-btn"
                            className={`dropdown-item ${narrativeSplitOpen ? 'is-active-optic' : ''}`}
                            onClick={() => {
                              setManifestMenuOpen(false);
                              onToggleNarrativeSplit();
                            }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <FileText size={15} style={{ flexShrink: 0 }} /> Маршрут рассказа (Split-Screen)
                            </span>
                            <span className="dropdown-shortcut">Нить</span>
                          </button>
                        )}

                        <div className="dropdown-divider" />
                        <div className="dropdown-section-caption">
                          {isSafeMode ? 'Сейф-режим (зашифрованный .omx)' : 'Сохранение среды'}
                        </div>
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setManifestMenuOpen(false);
                            onSaveOmx();
                          }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            {isSafeMode ? (
                              <LockKeyhole size={15} style={{ flexShrink: 0 }} />
                            ) : (
                              <Download size={15} style={{ flexShrink: 0 }} />
                            )}{' '}
                            {isSafeMode
                              ? linkedDiskFileName
                                ? `Сохранить зашифрованный ${linkedDiskFileName}`
                                : 'Сохранить зашифрованный .omx'
                              : linkedDiskFileName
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
                              setManifestMenuOpen(false);
                              onSaveOmxAs();
                            }}
                          >
                            <span>
                              {isSafeMode
                                ? 'Сохранить зашифрованный как…'
                                : 'Сохранить как (.omx)…'}
                            </span>
                            <span className="dropdown-shortcut">⇧⌘S</span>
                          </button>
                        )}
                        {!isSafeMode && onSaveEncryptedOmx && (
                          <button
                            type="button"
                            className="dropdown-item"
                            onClick={() => {
                              setManifestMenuOpen(false);
                              onSaveEncryptedOmx();
                            }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <LockKeyhole size={15} style={{ flexShrink: 0 }} />
                              Сохранить с шифрованием (.omx)…
                            </span>
                          </button>
                        )}
                        {isSafeMode && onManageSafeKeys && (
                          <button
                            type="button"
                            className="dropdown-item"
                            onClick={() => {
                              setManifestMenuOpen(false);
                              onManageSafeKeys();
                            }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <KeyRound size={15} style={{ flexShrink: 0 }} />
                              Ключи шифрования и Passkey…
                            </span>
                          </button>
                        )}
                        {!isSafeMode && onExportWorkspaceBackup && (
                          <button
                            type="button"
                            className="dropdown-item"
                            onClick={() => {
                              setManifestMenuOpen(false);
                              onExportWorkspaceBackup();
                            }}
                          >
                            <span>Резервные копии</span>
                          </button>
                        )}

                        <div className="dropdown-divider" />
                        <div className="dropdown-section-caption">Внешние представления</div>

                        {onExportPdf && (
                          <button
                            type="button"
                            className="dropdown-item"
                            onClick={() => {
                              setManifestMenuOpen(false);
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
                              setManifestMenuOpen(false);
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
                            setManifestMenuOpen(false);
                            onExportSvg();
                          }}
                        >
                          <span>Экспорт в SVG (вектор)</span>
                        </button>
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setManifestMenuOpen(false);
                            onExportPng();
                          }}
                        >
                          <span>Экспорт в PNG (HiDPI 2x)</span>
                        </button>
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setManifestMenuOpen(false);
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
                                setManifestMenuOpen(false);
                                onRunPluginExporter(exporter);
                              }}
                            >
                              <span>{exporter.menuLabel}</span>
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              <button
                type="button"
                className={`icon-btn header-pin-toggle-btn ${autoHideEnabled ? 'active' : ''}`}
                onClick={() => {
                  const next = !autoHideEnabled;
                  updateAppSettings({ mainToolbarAutoHide: next });
                  if (next) {
                    setHoverRevealed(false);
                  }
                }}
                title={
                  autoHideEnabled
                    ? 'Верхняя панель в режиме автоскрытия — кликните, чтобы закрепить постоянно'
                    : 'Свернуть верхнюю панель в режим автоскрытия (Дзен)'
                }
                aria-label={
                  autoHideEnabled
                    ? 'Закрепить верхнюю панель постоянно'
                    : 'Включить автоскрытие верхней панели'
                }
                aria-pressed={!autoHideEnabled}
              >
                {autoHideEnabled ? (
                  <Pin size={15} />
                ) : (
                  <PinOff size={15} style={{ opacity: 0.58 }} />
                )}
              </button>
            </div>
          </div>
        </div>

        {!isInStream && showFloatingFocusStrip && activeGoal && (
          <div className="horizon-focus-strip" role="status" aria-label="Текущая цель карты">
            <button
              type="button"
              className="horizon-focus-strip-main"
              onClick={onToggleHorizon}
              title={`Активный ориентир пространства: ${activeGoal.label} (кликните, чтобы открыть Горизонт)`}
            >
              <span className="horizon-focus-spark" aria-hidden="true">
                ✧
              </span>
              <span className="horizon-focus-prefix">Цель:</span>
              <span className="horizon-focus-label">{activeGoal.label}</span>
            </button>
            <button
              type="button"
              className="horizon-focus-collapse-btn"
              onClick={() => editor.setHorizonFocusStripCollapsed(true)}
              title="Свернуть строку ориентира в компас"
              aria-label="Свернуть строку ориентира"
            >
              ×
            </button>
          </div>
        )}

        {contextStrip}
      </div>

      {/* ЗОНА 2: Единый Док созидания + Пользовательская Fast-панель инструментов */}
      <FastToolbar
        editor={editor}
        inspectorOpen={inspectorOpen}
        outlineOpen={outlineOpen}
        historyOpen={historyOpen}
        onToggleInspector={onToggleInspector}
        onToggleOutline={onToggleOutline}
        onToggleHistory={onToggleHistory}
        onSendNodesToHorizon={onSendNodesToHorizon}
        onStartPresentation={onStartPresentation}
        onSaveOmx={onSaveOmx}
        onFitScreen={onFitScreen}
      />

      {/* ЗОНА 3: Нижняя правая капсула камеры и уровней дерева */}
      <div className="floating-panel zoom-bar">
        {viewMode !== 'radial' && viewMode !== 'capture' && (
          <>
          <div style={{ position: 'relative' }} ref={foldMenuRef}>
            <button
              type="button"
              className={`icon-btn ${foldMenuOpen || hasAnyCollapsedNodes ? 'active' : ''}`}
              aria-label="Сворачивание и уровни дерева"
              onClick={() => setFoldMenuOpen((v) => !v)}
              title="Свернуть / развернуть ветви и уровни дерева (⌘/ · ⌥0..⌥3)"
            >
              {hasAnyCollapsedNodes ? <ChevronsUpDown size={15} /> : <ChevronsDownUp size={15} />}
            </button>

            {foldMenuOpen && (
              <div
                className="floating-panel dropdown-menu dropdown-upward dropdown-align-right"
                style={{ minWidth: 256 }}
              >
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
                    {selectedNode?.collapsed
                      ? 'Развернуть выбранный узел'
                      : 'Свернуть выбранный узел'}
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

          <div className="toolbar-divider" />

          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              const pane = getVisibleMapPaneSize();
              editor.zoomAtScreenPoint(0.84, pane.width / 2, pane.height / 2);
            }}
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
            style={{ minWidth: 52 }}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              const pane = getVisibleMapPaneSize();
              editor.zoomAtScreenPoint(1.18, pane.width / 2, pane.height / 2);
            }}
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
          <div className="toolbar-divider" />
          </>
        )}
        <button
          type="button"
          className="icon-btn product-guide-trigger"
          aria-label="Гид по продукту"
          title="Гид по продукту"
          onClick={() => openProductGuide(editor.store.state.doc)}
        >
          <CircleHelp size={18} />
        </button>
      </div>
    </>
  );
};
