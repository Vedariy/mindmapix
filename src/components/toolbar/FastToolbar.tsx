import { useStore } from '@tanstack/react-store';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleDot,
  Cloud,
  Disc3,
  Download,
  EyeOff,
  GitBranchPlus,
  Grid3X3,
  Hand,
  History,
  ListOrdered,
  ListTree,
  Lock,
  Maximize2,
  Moon,
  PanelRight,
  Pin,
  Play,
  Redo2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Spline,
  SquarePlus,
  Sun,
  Undo2,
  WandSparkles,
  X,
  Zap,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  canCleanUpMapLayout,
  canLockSelection,
  canNumberNodesInSelection,
  canPinSelection,
  canToggleBoundaryOnSelection,
  canToggleCollapseOnSelection,
  canUnnumberNodesInSelection,
  getEligibleBoundaryTargetIds,
  getNumberableRankGroups,
  hasAnyBranchesInMap,
  hasAnyCollapsedSubtrees,
  hasDepthBeyondLevel1,
  isNumberedNodeText,
} from '../../core/layout/actionApplicability';
import { canReorderSiblingNodes } from '../../core/layout/smartLayout';
import { isDarkBackgroundColor, isDarkThemeId } from '../../core/model/palettes';
import { useLanguage } from '../../core/model/interfaceLanguage';
import {
  useRegisteredQuickActions,
  useRegisteredToolbarControls,
} from '../../core/plugins/registry';
import type {
  CreationMenuItemDescriptor,
  DockContextShelfDescriptor,
} from '../../core/plugins/types';
import {
  DEFAULT_FAST_TOOLBAR_ACTIONS,
  type FastToolbarDock,
  toggleUiDarkAppearance,
  updateAppSettings,
  useAppSettings,
  useResolvedUiDark,
} from '../../core/store/appSettingsStore';
import type { EditorController } from '../../core/store/editorStore';
import { MindMapixCreatePlusMark } from '../common/MindMapixCreatePlusMark';
import { FusedDockShelf } from './fusedDockGeometry';

export interface FastActionItem {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  /** Пояснение в настройках Fast-панели, при каком условии контекстный инструмент появляется */
  whenHint?: string;
  icon: React.ReactNode;
  active?: boolean;
  /** Имеет ли инструмент бизнес-смысл в текущем контексте выделения и структуры карты (по умолчанию true) */
  applicable?: boolean;
  disabled?: boolean;
  onRun: () => void;
}

/**
 * Действия, которые уже постоянно присутствуют в базовом ядре нижнего дока созидания,
 * поэтому в режиме объединённого нижнего дока (`dock === 'bottom'`) не дублируются повторно.
 */
const CORE_BOTTOM_DOCK_ACTION_IDS = new Set<string>([
  'tool-select',
  'tool-pan',
  'undo',
  'redo',
  'tool-create',
  'clean-up',
]);

interface FastToolbarProps {
  editor: EditorController;
  inspectorOpen: boolean;
  outlineOpen: boolean;
  historyOpen?: boolean;
  onToggleInspector: () => void;
  onToggleOutline: () => void;
  onToggleHistory?: () => void;
  onSendNodesToHorizon?: (nodeIds: string[]) => void;
  onStartPresentation: () => void;
  onSaveOmx: () => void;
  onFitScreen: () => void;
}

export const FastToolbar: React.FC<FastToolbarProps> = ({
  editor,
  inspectorOpen,
  outlineOpen,
  historyOpen = false,
  onToggleInspector,
  onToggleOutline,
  onToggleHistory,
  onSendNodesToHorizon,
  onStartPresentation,
  onSaveOmx,
  onFitScreen,
}) => {
  const { t, format } = useLanguage();
  const settings = useAppSettings();
  const uiIsDark = useResolvedUiDark();
  const doc = useStore(editor.store, (s) => s.doc);
  const canvasTool = useStore(editor.store, (s) => s.canvasTool);
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const selectedRelIds = useStore(editor.store, (s) => s.selectedRelIds);
  const editingNodeId = useStore(editor.store, (s) => s.editingNodeId);
  const canUndo = useStore(editor.store, (s) =>
    s.collabActive ? s.collabCanUndo : s.past.length > 0,
  );
  const canRedo = useStore(editor.store, (s) =>
    s.collabActive ? s.collabCanRedo : s.future.length > 0,
  );

  const pluginQuickActions = useRegisteredQuickActions();
  const toolbarControls = useRegisteredToolbarControls();
  const creationPluginControls = useMemo(
    () => toolbarControls.filter((c) => c.placement === 'creation-dock'),
    [toolbarControls],
  );

  const [pluginShelfRevision, setPluginShelfRevision] = useState(0);
  useEffect(() => {
    const unsubs = creationPluginControls
      .map((c) => c.subscribeContextShelf?.(() => setPluginShelfRevision((r) => r + 1)))
      .filter((u): u is () => void => Boolean(u));
    return () => {
      for (const u of unsubs) u();
    };
  }, [creationPluginControls]);

  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const createHoverTimerRef = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const horizontalBarRef = useRef<HTMLDivElement | null>(null);

  const openCreateMenu = () => {
    if (createHoverTimerRef.current !== null) {
      window.clearTimeout(createHoverTimerRef.current);
      createHoverTimerRef.current = null;
    }
    setCreateMenuOpen(true);
  };

  const scheduleCloseCreateMenu = (delayMs = 170) => {
    if (createHoverTimerRef.current !== null) {
      window.clearTimeout(createHoverTimerRef.current);
    }
    createHoverTimerRef.current = window.setTimeout(() => {
      createHoverTimerRef.current = null;
      setCreateMenuOpen(false);
    }, delayMs);
  };

  const closeCreateMenuNow = () => {
    if (createHoverTimerRef.current !== null) {
      window.clearTimeout(createHoverTimerRef.current);
      createHoverTimerRef.current = null;
    }
    setCreateMenuOpen(false);
  };

  useEffect(() => {
    return () => {
      if (createHoverTimerRef.current !== null) {
        window.clearTimeout(createHoverTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!createMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeCreateMenuNow();
      }
    };
    const onOutsideDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        closeCreateMenuNow();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onOutsideDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onOutsideDown);
    };
  }, [createMenuOpen]);

  useEffect(() => {
    if (!customizerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setCustomizerOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [customizerOpen]);

  const effectiveDark =
    uiIsDark ||
    isDarkThemeId(doc.settings.themeId) ||
    isDarkBackgroundColor(doc.settings.backgroundColor);

  const viewMode = doc.settings.viewMode ?? 'organic';
  const targetParentId = selectedNodeId ?? doc.rootIds[0] ?? null;
  const activeIds =
    selectedNodeIds.length > 0 ? selectedNodeIds : selectedNodeId ? [selectedNodeId] : [];
  const selectedNode = selectedNodeId ? doc.nodes[selectedNodeId] : undefined;

  const canNumberActive = useMemo(
    () => canNumberNodesInSelection(doc, activeIds),
    [doc, activeIds],
  );
  const canUnnumberActive = useMemo(
    () => canUnnumberNodesInSelection(doc, activeIds),
    [doc, activeIds],
  );
  const allActiveNumbered = useMemo(() => {
    const editable = activeIds
      .map((id) => doc.nodes[id])
      .filter((n): n is NonNullable<typeof n> => Boolean(n && !n.locked));
    return editable.length > 0 && editable.every((n) => isNumberedNodeText(n.text));
  }, [doc, activeIds]);
  const eligibleBoundaryIds = useMemo(
    () => getEligibleBoundaryTargetIds(doc, activeIds),
    [doc, activeIds],
  );
  const canCleanUp = useMemo(() => canCleanUpMapLayout(doc), [doc]);
  const mapHasBranches = useMemo(() => hasAnyBranchesInMap(doc), [doc]);
  const mapHasCollapsed = useMemo(() => hasAnyCollapsedSubtrees(doc), [doc]);
  const mapHasDepth2 = useMemo(() => hasDepthBeyondLevel1(doc), [doc]);

  const catalog: FastActionItem[] = useMemo(() => {
    const core: FastActionItem[] = [
      // Правка и холст
      {
        id: 'tool-pan',
        label: t('Панорама'),
        category: t('Правка и холст'),
        shortcut: 'H',
        icon: <Hand size={16} />,
        active: canvasTool === 'pan',
        onRun: () => editor.setCanvasTool('pan'),
      },
      {
        id: 'tool-select',
        label: t('Рамка выделения'),
        category: t('Правка и холст'),
        shortcut: 'V',
        icon: (
          <svg
            width={16}
            height={16}
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.55}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="2.25" y="2.25" width="11.5" height="11.5" rx="2.2" strokeDasharray="2.4 2.1" />
          </svg>
        ),
        active: canvasTool === 'select',
        onRun: () => editor.setCanvasTool(canvasTool === 'select' ? 'pan' : 'select'),
      },
      {
        id: 'undo',
        label: t('Отменить'),
        category: t('Правка и холст'),
        shortcut: '⌘Z',
        whenHint: t('Появляется при наличии шагов для отмены'),
        icon: <Undo2 size={16} />,
        applicable: canUndo,
        disabled: !canUndo,
        onRun: () => editor.undo(),
      },
      {
        id: 'redo',
        label: t('Повторить'),
        category: t('Правка и холст'),
        shortcut: '⇧⌘Z',
        whenHint: t('Появляется после отмены действия'),
        icon: <Redo2 size={16} />,
        applicable: canRedo,
        disabled: !canRedo,
        onRun: () => editor.redo(),
      },
      {
        id: 'fit-screen',
        label: t('В экран'),
        category: t('Правка и холст'),
        shortcut: 'F',
        icon: <Maximize2 size={16} />,
        onRun: onFitScreen,
      },
      {
        id: 'save-omx',
        label: t('Сохранить'),
        category: t('Правка и холст'),
        shortcut: '⌘S',
        icon: <Download size={16} />,
        onRun: onSaveOmx,
      },
      {
        id: 'toggle-bezier',
        label: t('Точки Безье'),
        category: t('Правка и холст'),
        whenHint: t('Появляется при наличии ветвей в режимах Органика / Speed'),
        icon: <Spline size={16} />,
        active: doc.settings.controlPointsVisible,
        applicable:
          (viewMode === 'organic' || viewMode === 'speed') &&
          (doc.settings.controlPointsVisible || mapHasBranches),
        onRun: () =>
          editor.updateSettings({
            controlPointsVisible: !doc.settings.controlPointsVisible,
          }),
      },
      {
        id: 'toggle-grid',
        label: t('Сетка'),
        category: t('Правка и холст'),
        icon: <Grid3X3 size={16} />,
        active: doc.settings.gridVisible,
        onRun: () => editor.updateSettings({ gridVisible: !doc.settings.gridVisible }),
      },

      // Ветки и структура
      {
        id: 'add-organic',
        label: t('Ветка'),
        category: t('Ветки и структура'),
        shortcut: 'Tab',
        icon: <GitBranchPlus size={16} />,
        disabled: !targetParentId,
        onRun: () => {
          if (targetParentId) {
            const createdId = editor.addChildNode(targetParentId, 'organic');
            if (createdId) editor.centerOnNode(createdId);
          }
        },
      },
      {
        id: 'add-box',
        label: t('Блок'),
        category: t('Ветки и структура'),
        shortcut: '⇧⌘↵',
        icon: <SquarePlus size={16} />,
        disabled: !targetParentId,
        onRun: () => {
          if (targetParentId) {
            const createdId = editor.addChildNode(targetParentId, 'box');
            if (createdId) editor.centerOnNode(createdId);
          }
        },
      },
      {
        id: 'add-central',
        label: t('Центр'),
        category: t('Ветки и структура'),
        icon: <CircleDot size={16} />,
        onRun: () => {
          const createdId = editor.addCentralIdea();
          if (createdId) editor.centerOnNode(createdId);
        },
      },
      {
        id: 'clean-up',
        label: t('Выровнять'),
        category: t('Ветки и структура'),
        whenHint: t('Появляется, когда на карте есть незакреплённые ветви'),
        icon: <WandSparkles size={16} />,
        applicable: canCleanUp,
        disabled: !canCleanUp,
        onRun: () => editor.cleanUpLayout(),
      },
      {
        id: 'number-nodes',
        label: '1. 2. 3.',
        category: t('Ветки и структура'),
        whenHint: t('Появляется при выделении 2+ узлов одного ранга'),
        icon: <ListOrdered size={16} />,
        active: allActiveNumbered,
        applicable: canNumberActive,
        disabled: !canNumberActive,
        onRun: () => {
          if (!canNumberActive) return;
          if (allActiveNumbered || (!getNumberableRankGroups(doc, activeIds).length && canUnnumberActive)) {
            editor.unnumberNodes(activeIds);
          } else {
            editor.numberNodes(activeIds);
          }
        },
      },
      {
        id: 'toggle-boundary',
        label: t('Облако'),
        category: t('Ветки и структура'),
        whenHint: t('Появляется при выделении ветви / поддерева'),
        icon: <Cloud size={16} />,
        active:
          eligibleBoundaryIds.length > 0 &&
          eligibleBoundaryIds.every((id) => doc.boundaries?.some((b) => b.nodeId === id)),
        applicable: canToggleBoundaryOnSelection(doc, activeIds),
        disabled: !canToggleBoundaryOnSelection(doc, activeIds),
        onRun: () => {
          editor.toggleBoundaries(activeIds);
        },
      },
      {
        id: 'toggle-collapse',
        label: selectedNode?.collapsed ? t('Развернуть') : t('Свернуть'),
        category: t('Ветки и структура'),
        shortcut: '⌘/',
        whenHint: t('Появляется при выделении узла с дочерними ветвями'),
        icon: selectedNode?.collapsed ? <ChevronsUpDown size={16} /> : <ChevronsDownUp size={16} />,
        active:
          activeIds.length > 0 &&
          activeIds
            .filter((id) => (doc.nodes[id]?.childrenIds.length ?? 0) > 0)
            .every((id) => Boolean(doc.nodes[id]?.collapsed)),
        applicable: canToggleCollapseOnSelection(doc, activeIds),
        disabled: !canToggleCollapseOnSelection(doc, activeIds),
        onRun: () => {
          if (activeIds.length > 0) editor.toggleCollapseNodes(activeIds);
        },
      },
      {
        id: 'expand-all',
        label: t('Развернуть всё'),
        category: t('Ветки и структура'),
        shortcut: '⌥0',
        whenHint: t('Появляется, когда на карте есть свёрнутые ветви'),
        icon: <ChevronsUpDown size={16} />,
        applicable: mapHasCollapsed,
        disabled: !mapHasCollapsed,
        onRun: () => editor.expandAll(),
      },
      {
        id: 'collapse-level-1',
        label: t('Уровень 1'),
        category: t('Ветки и структура'),
        shortcut: '⌥1',
        whenHint: t('Появляется при глубине дерева от 2 уровней'),
        icon: <ChevronsDownUp size={16} />,
        applicable: mapHasDepth2,
        disabled: !mapHasDepth2,
        onRun: () => editor.collapseToLevel(1),
      },
      {
        id: 'toggle-pin',
        label: t('Закрепить'),
        category: t('Ветки и структура'),
        shortcut: '⌥P',
        whenHint: t('Появляется при выделении хотя бы одного разблокированного узла'),
        icon: <Pin size={16} />,
        active:
          activeIds.length > 0 &&
          activeIds.every((id) => Boolean(doc.nodes[id]?.pinned)),
        applicable: canPinSelection(doc, activeIds),
        disabled: !canPinSelection(doc, activeIds),
        onRun: () => {
          if (activeIds.length > 0) editor.togglePinNodes(activeIds);
        },
      },
      {
        id: 'toggle-lock',
        label: 'Lock',
        category: t('Ветки и структура'),
        shortcut: '⌥L',
        whenHint: t('Появляется при выделении хотя бы одного узла'),
        icon: <Lock size={16} />,
        active:
          activeIds.length > 0 &&
          activeIds.every((id) => Boolean(doc.nodes[id]?.locked)),
        applicable: canLockSelection(doc, activeIds),
        disabled: !canLockSelection(doc, activeIds),
        onRun: () => {
          if (activeIds.length > 0) editor.toggleLockNodes(activeIds);
        },
      },
      {
        id: 'sibling-rotate-cw',
        label: t('Сдвиг ↻'),
        category: t('Ветки и структура'),
        shortcut: '⌥]',
        whenHint: t('Появляется при выделении 2+ одноранговых сиблингов'),
        icon: <RotateCw size={16} />,
        applicable: canReorderSiblingNodes(doc, activeIds),
        disabled: !canReorderSiblingNodes(doc, activeIds),
        onRun: () => {
          editor.reorderSiblingNodes(activeIds, 'rotate-cw');
        },
      },
      {
        id: 'sibling-rotate-ccw',
        label: t('Сдвиг ↺'),
        category: t('Ветки и структура'),
        shortcut: '⌥[',
        whenHint: t('Появляется при выделении 2+ одноранговых сиблингов'),
        icon: <RotateCcw size={16} />,
        applicable: canReorderSiblingNodes(doc, activeIds),
        disabled: !canReorderSiblingNodes(doc, activeIds),
        onRun: () => {
          editor.reorderSiblingNodes(activeIds, 'rotate-ccw');
        },
      },
      {
        id: 'sibling-sort-cw',
        label: t('Сорт. А→Я ↻'),
        category: t('Ветки и структура'),
        shortcut: '⌥⇧]',
        whenHint: t('Появляется при выделении 2+ одноранговых сиблингов'),
        icon: <RotateCw size={16} />,
        applicable: canReorderSiblingNodes(doc, activeIds),
        disabled: !canReorderSiblingNodes(doc, activeIds),
        onRun: () => {
          editor.reorderSiblingNodes(activeIds, 'sort-cw');
        },
      },
      {
        id: 'sibling-sort-ccw',
        label: t('Сорт. А→Я ↺'),
        category: t('Ветки и структура'),
        shortcut: '⌥⇧[',
        whenHint: t('Появляется при выделении 2+ одноранговых сиблингов'),
        icon: <RotateCcw size={16} />,
        applicable: canReorderSiblingNodes(doc, activeIds),
        disabled: !canReorderSiblingNodes(doc, activeIds),
        onRun: () => {
          editor.reorderSiblingNodes(activeIds, 'sort-ccw');
        },
      },
      {
        id: 'sibling-sort-created-cw',
        label: t('По созданию ↻'),
        category: t('Ветки и структура'),
        whenHint: t('Появляется при выделении 2+ одноранговых сиблингов'),
        icon: <RotateCw size={16} />,
        applicable: canReorderSiblingNodes(doc, activeIds),
        disabled: !canReorderSiblingNodes(doc, activeIds),
        onRun: () => {
          editor.reorderSiblingNodes(activeIds, 'sort-created-cw');
        },
      },
      {
        id: 'sibling-sort-created-ccw',
        label: t('По созданию ↺'),
        category: t('Ветки и структура'),
        whenHint: t('Появляется при выделении 2+ одноранговых сиблингов'),
        icon: <RotateCcw size={16} />,
        applicable: canReorderSiblingNodes(doc, activeIds),
        disabled: !canReorderSiblingNodes(doc, activeIds),
        onRun: () => {
          editor.reorderSiblingNodes(activeIds, 'sort-created-ccw');
        },
      },

      // Режимы и панели
      {
        id: 'view-organic',
        label: t('Органика'),
        category: t('Режимы и панели'),
        icon: <Sparkles size={16} />,
        active: viewMode === 'organic',
        onRun: () => editor.setViewMode('organic'),
      },
      {
        id: 'view-speed',
        label: 'Speed',
        category: t('Режимы и панели'),
        icon: <Zap size={16} />,
        active: viewMode === 'speed',
        onRun: () => editor.setViewMode('speed'),
      },
      {
        id: 'view-radial',
        label: t('Радиус'),
        category: t('Режимы и панели'),
        icon: <Disc3 size={16} />,
        active: viewMode === 'radial',
        onRun: () => editor.setViewMode('radial'),
      },
      {
        id: 'view-capture',
        label: t('Пузыри'),
        category: t('Режимы и панели'),
        icon: <CircleDot size={16} color="#f59e0b" />,
        active: viewMode === 'capture',
        onRun: () => editor.setViewMode('capture'),
      },
      {
        id: 'toggle-outline',
        label: t('Структура'),
        category: t('Режимы и панели'),
        shortcut: '⌘K',
        icon: <ListTree size={16} />,
        active: outlineOpen,
        onRun: onToggleOutline,
      },
      ...(onToggleHistory
        ? [
            {
              id: 'toggle-history',
              label: t('История'),
              category: t('Режимы и панели'),
              shortcut: '⌥H',
              icon: <History size={16} />,
              active: historyOpen,
              onRun: onToggleHistory,
            },
          ]
        : []),
      {
        id: 'toggle-inspector',
        label: t('Инспектор'),
        category: t('Режимы и панели'),
        icon: <PanelRight size={16} />,
        active: inspectorOpen,
        onRun: onToggleInspector,
      },
      {
        id: 'presentation',
        label: t('Слайд-шоу'),
        category: t('Режимы и панели'),
        shortcut: 'F5',
        icon: <Play size={16} />,
        onRun: () => {
          if (viewMode === 'radial' || viewMode === 'capture') editor.setViewMode('organic');
          onStartPresentation();
        },
      },
      {
        id: 'toggle-dark',
        label: uiIsDark ? t('Светлая') : t('Тёмная'),
        category: t('Режимы и панели'),
        icon: uiIsDark ? <Sun size={16} color="#fbbf24" /> : <Moon size={16} />,
        active: uiIsDark,
        onRun: () => toggleUiDarkAppearance(),
      },
    ];

    const fromPlugins: FastActionItem[] = pluginQuickActions.map((qa) => {
      const applicable = qa.isApplicable ? qa.isApplicable(doc, activeIds) : true;
      return {
        id: qa.id,
        label: t(qa.label),
        category: t(qa.category),
        shortcut: qa.shortcut,
        whenHint: qa.whenHint ? t(qa.whenHint) : undefined,
        icon: qa.renderIcon(),
        active: qa.isActive ? qa.isActive(doc, activeIds) : false,
        applicable,
        disabled: !applicable || (qa.isDisabled ? qa.isDisabled(doc, activeIds) : false),
        onRun: () =>
          qa.run({
            doc,
            editor,
            isDark: effectiveDark,
            selectedNodeIds: activeIds,
          }),
      };
    });

    return [...core, ...fromPlugins];
  }, [
    activeIds,
    allActiveNumbered,
    canCleanUp,
    canNumberActive,
    canRedo,
    canUndo,
    canUnnumberActive,
    doc,
    editor,
    effectiveDark,
    eligibleBoundaryIds,
    historyOpen,
    inspectorOpen,
    mapHasBranches,
    mapHasCollapsed,
    mapHasDepth2,
    onFitScreen,
    onSaveOmx,
    onStartPresentation,
    onToggleHistory,
    onToggleInspector,
    onToggleOutline,
    outlineOpen,
    pluginQuickActions,
    selectedNode,
    t,
    targetParentId,
    uiIsDark,
    viewMode,
    canvasTool,
  ]);

  const byId = new Map(catalog.map((item) => [item.id, item]));
  const pinnedItems = settings.fastToolbarActions
    .map((id) => byId.get(id))
    .filter((item): item is FastActionItem => Boolean(item));
  const pinnedSet = new Set(settings.fastToolbarActions);

  const togglePinnedAction = (actionId: string) => {
    const next = pinnedSet.has(actionId)
      ? settings.fastToolbarActions.filter((id) => id !== actionId)
      : [...settings.fastToolbarActions, actionId];
    updateAppSettings({ fastToolbarActions: next });
  };

  const movePinnedAction = (actionId: string, delta: -1 | 1) => {
    const list = [...settings.fastToolbarActions];
    const idx = list.indexOf(actionId);
    if (idx < 0) return;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const [removed] = list.splice(idx, 1);
    list.splice(targetIdx, 0, removed!);
    updateAppSettings({ fastToolbarActions: list });
  };

  const dock: FastToolbarDock = settings.fastToolbarDock;
  const isLeftDetached = dock === 'left';
  const showCoreStudioDock = viewMode !== 'capture';

  // В режиме объединённого нижнего дока не дублируем кнопки, уже стоящие левее в ядре дока
  const inlineBottomFastItems = useMemo(
    () =>
      settings.fastToolbarVisible
        ? pinnedItems.filter((item) =>
            showCoreStudioDock ? !CORE_BOTTOM_DOCK_ACTION_IDS.has(item.id) : true,
          )
        : [],
    [pinnedItems, settings.fastToolbarVisible, showCoreStudioDock],
  );

  const categories = Array.from(new Set(catalog.map((c) => c.category)));
  const totalSelectedObjects = selectedNodeIds.length + selectedRelIds.length;
  const isMultiNodeSelection = selectedNodeIds.length > 1;

  const pluginCreationItems = useMemo((): CreationMenuItemDescriptor[] => {
    if (viewMode === 'radial') return [];
    const items: CreationMenuItemDescriptor[] = [];
    for (const ctrl of creationPluginControls) {
      if (ctrl.getCreationMenuItems) {
        items.push(
          ...ctrl.getCreationMenuItems({
            doc,
            editor,
            isDark: effectiveDark,
          }),
        );
      }
    }
    return items;
  }, [creationPluginControls, doc, editor, effectiveDark, viewMode]);

  const inlineDockPluginControls = useMemo(
    () => creationPluginControls.filter((c) => !c.getCreationMenuItems),
    [creationPluginControls],
  );

  const activeContextShelf = useMemo((): DockContextShelfDescriptor | null => {
    if (!showCoreStudioDock || editingNodeId) return null;

    const candidates: DockContextShelfDescriptor[] = [];

    if (createMenuOpen) {
      const creationEntries: CreationMenuItemDescriptor[] = [
        {
          id: 'create-organic-branch',
          label: t('Ветка'),
          shortcut: 'Tab',
          accentColor: '#38bdf8',
          disabled: !targetParentId,
          title: t('Добавить органическую ветку (Tab)'),
          icon: <GitBranchPlus size={16} color="#38bdf8" />,
          onCreate: () => {
            if (!targetParentId) return null;
            const createdId = editor.addChildNode(targetParentId, 'organic');
            if (createdId) editor.centerOnNode(createdId);
            return null;
          },
        },
        ...(viewMode !== 'radial'
          ? ([
              {
                id: 'create-box-branch',
                label: t('Блок'),
                shortcut: '⇧⌘↵',
                accentColor: '#818cf8',
                disabled: !targetParentId,
                title: t('Добавить ветку-блок (Cmd/Ctrl + Shift + Enter)'),
                icon: <SquarePlus size={16} color="#818cf8" />,
                onCreate: () => {
                  if (!targetParentId) return null;
                  const createdId = editor.addChildNode(targetParentId, 'box');
                  if (createdId) editor.centerOnNode(createdId);
                  return null;
                },
              },
              {
                id: 'create-central-idea',
                label: t('Центральная идея'),
                accentColor: '#34d399',
                title: t('Добавить новую Центральную идею на холст (MultiMaps)'),
                icon: <CircleDot size={16} color="#34d399" />,
                onCreate: () => {
                  const createdId = editor.addCentralIdea();
                  if (createdId) editor.centerOnNode(createdId);
                  return null;
                },
              },
              ...pluginCreationItems,
            ] as CreationMenuItemDescriptor[])
          : []),
      ];

      candidates.push({
        id: 'create-hub-context',
        anchorToolId: 'tool-create',
        accentColor: '#38bdf8',
        priority: 130,
        className: 'create-hub-shelf',
        ariaLabel: t('Дочерняя панель создания объектов'),
        onPointerEnter: openCreateMenu,
        onPointerLeave: () => scheduleCloseCreateMenu(170),
        content: (
          <>
            {creationEntries.map((entry) => (
              <button
                key={entry.id}
                type="button"
                data-create-item={entry.id}
                className="btn dock-create-shelf-item"
                disabled={entry.disabled}
                title={t(entry.title ?? entry.label)}
                onClick={() => {
                  closeCreateMenuNow();
                  const worldPt = entry.onCreate();
                  if (worldPt) {
                    editor.centerOnWorldPoint(worldPt);
                  }
                }}
              >
                <span className="dock-create-item-icon">{entry.icon}</span>
                <span className="dock-create-item-label">{t(entry.label)}</span>
                {entry.badge !== undefined && (
                  <span className="dock-create-item-badge">{entry.badge}</span>
                )}
              </button>
            ))}
          </>
        ),
      });
    }

    if (canvasTool === 'select' && viewMode !== 'radial') {
      candidates.push({
        id: 'select-tool-context',
        anchorToolId: 'tool-select',
        accentColor: '#38bdf8',
        priority: 90,
        ariaLabel: t('Контекст режима выделения рамкой'),
        content: (
          <>
            <span className="dock-shelf-title">{t('Рамка выделения')}</span>
            <div className="toolbar-divider" />
            <button
              type="button"
              className="btn btn-primary dock-shelf-chip"
              onClick={() => editor.setCanvasTool('pan')}
              title={t('Вернуться к панораме по пустому фону (H / Esc)')}
            >
              <span>{t('Панорама по фону (H)')}</span>
            </button>
          </>
        ),
      });
    }

    if (totalSelectedObjects > 1) {
      const countLabel =
        isMultiNodeSelection && selectedRelIds.length === 0
          ? format('Выбрано узлов: {count}', { count: selectedNodeIds.length })
          : selectedNodeIds.length === 0
            ? format('Выбрано связей: {count}', { count: selectedRelIds.length })
            : format('Выделено объектов: {count}', { count: totalSelectedObjects });
      const canReorder = isMultiNodeSelection && canReorderSiblingNodes(doc, selectedNodeIds);
      const canNumberMulti =
        isMultiNodeSelection && getNumberableRankGroups(doc, selectedNodeIds).length > 0;
      const anyNumbered =
        isMultiNodeSelection && canUnnumberNodesInSelection(doc, selectedNodeIds);

      candidates.push({
        id: 'multi-select-context',
        anchorToolId: 'tool-select',
        accentColor: '#38bdf8',
        priority: 100,
        className: 'multi-select-floating-bar multi-select-banner',
        ariaLabel: t('Контекстная панель выбранных объектов'),
        content: (
          <>
            <span className="dock-shelf-title">{countLabel}</span>

            {canReorder && (
              <>
                <div className="toolbar-divider" />
                <button
                  type="button"
                  className="btn dock-shelf-chip"
                  onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'rotate-ccw')}
                  title={t('Сдвинуть одноранговые ветки на шаг против часовой стрелки (Alt + [)')}
                >
                  <span>{t('↺ Против час.')}</span>
                </button>
                <button
                  type="button"
                  className="btn dock-shelf-chip"
                  onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'rotate-cw')}
                  title={t('Сдвинуть одноранговые ветки на шаг по часовой стрелке (Alt + ])')}
                >
                  <span>{t('↻ По часовой')}</span>
                </button>
                <button
                  type="button"
                  className="btn dock-shelf-chip"
                  onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'sort-cw')}
                  title={t(
                    'Отсортировать одноранговые ветки (А→Я / 1→9) по часовой стрелке (Alt + Shift + ])',
                  )}
                >
                  <span>{t('А→Я ↻')}</span>
                </button>
                <button
                  type="button"
                  className="btn dock-shelf-chip"
                  onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'sort-ccw')}
                  title={t(
                    'Отсортировать одноранговые ветки (А→Я / 1→9) против часовой стрелки (Alt + Shift + [)',
                  )}
                >
                  <span>{t('А→Я ↺')}</span>
                </button>
                <button
                  type="button"
                  className="btn dock-shelf-chip"
                  onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'sort-created-cw')}
                  title={t(
                    'Отсортировать одноранговые ветки по очерёдности создания (по часовой стрелке)',
                  )}
                >
                  <span>{t('По созданию ↻')}</span>
                </button>
                <button
                  type="button"
                  className="btn dock-shelf-chip"
                  onClick={() => editor.reorderSiblingNodes(selectedNodeIds, 'sort-created-ccw')}
                  title={t(
                    'Отсортировать одноранговые ветки по очерёдности создания (против часовой стрелки)',
                  )}
                >
                  <span>{t('По созданию ↺')}</span>
                </button>
              </>
            )}

            {(canNumberMulti || anyNumbered) && (
              <>
                <div className="toolbar-divider" />
                {canNumberMulti && (
                  <button
                    type="button"
                    className="btn btn-primary dock-shelf-chip"
                    onClick={() => editor.numberNodes(selectedNodeIds)}
                    title={t('Пронумеровать одноранговые выбранные узлы сверху вниз (1. 2. 3.)')}
                  >
                    <span>{t('1. 2. 3. Пронумеровать')}</span>
                  </button>
                )}
                {anyNumbered && (
                  <button
                    type="button"
                    className="btn dock-shelf-chip"
                    onClick={() => editor.unnumberNodes(selectedNodeIds)}
                    title={t('Убрать нумерацию с выбранных узлов')}
                  >
                    <span>{t('Снять нумерацию')}</span>
                  </button>
                )}
              </>
            )}

            {isMultiNodeSelection && onSendNodesToHorizon && (
              <>
                <div className="toolbar-divider" />
                <button
                  type="button"
                  className="btn dock-shelf-chip"
                  onClick={() => onSendNodesToHorizon(selectedNodeIds)}
                  title={t(
                    'Спроецировать выбранные ветки на новый контекст на Поверхности Горизонта',
                  )}
                >
                  <span>{t('✧ На Горизонт')}</span>
                </button>
              </>
            )}

            <button
              type="button"
              className="icon-btn dock-shelf-dismiss"
              onClick={() => editor.selectNode(null)}
              aria-label={t('Сбросить выделение (Esc)')}
              title={t('Сбросить групповое выделение (Esc)')}
            >
              <X size={14} />
            </button>
          </>
        ),
      });
    }

    for (const ctrl of creationPluginControls) {
      const shelf = ctrl.resolveContextShelf?.({
        doc,
        editor,
        isDark: effectiveDark,
      });
      if (shelf) {
        candidates.push(shelf);
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => (b.priority ?? 50) - (a.priority ?? 50));
    return candidates[0] ?? null;
  }, [
    showCoreStudioDock,
    editingNodeId,
    createMenuOpen,
    targetParentId,
    pluginCreationItems,
    canvasTool,
    viewMode,
    onFitScreen,
    editor,
    totalSelectedObjects,
    isMultiNodeSelection,
    selectedRelIds.length,
    selectedNodeIds,
    doc,
    creationPluginControls,
    effectiveDark,
    pluginShelfRevision,
    onSendNodesToHorizon,
    t,
    format,
  ]);

  const renderCoreCreationButtons = () => {
    if (!showCoreStudioDock) return null;
    const activeOriginId = activeContextShelf?.anchorToolId;
    return (
      <>
        {viewMode !== 'radial' && (
          <>
            <button
              type="button"
              data-dock-tool-id="tool-pan"
              data-has-context-shelf={activeOriginId === 'tool-pan' ? 'true' : undefined}
              className={`icon-btn fast-toolbar-btn ${canvasTool === 'pan' ? 'active' : ''} ${
                activeOriginId === 'tool-pan' ? 'is-shelf-origin' : ''
              }`}
              aria-label={t('Режим панорамирования холста')}
              aria-pressed={canvasTool === 'pan'}
              onClick={() => editor.setCanvasTool('pan')}
              title={t(
                'Свободный холст (по умолчанию · H): таскание / 3 пальца по пустому фону двигают холст, по узлам — правка · Shift + таскание — рамка выделения',
              )}
            >
              <Hand size={16} />
            </button>
            <button
              type="button"
              data-dock-tool-id="tool-select"
              data-has-context-shelf={activeOriginId === 'tool-select' ? 'true' : undefined}
              className={`icon-btn fast-toolbar-btn ${canvasTool === 'select' ? 'active' : ''} ${
                activeOriginId === 'tool-select' ? 'is-shelf-origin' : ''
              }`}
              aria-label={t('Режим выделения ветвей')}
              aria-pressed={canvasTool === 'select'}
              onClick={() => editor.setCanvasTool(canvasTool === 'select' ? 'pan' : 'select')}
              title={t(
                'Инструмент «Рамка выделения» (V · или зажмите Shift при таскании по пустому фону)',
              )}
            >
              <svg
                width={16}
                height={16}
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="2.25" y="2.25" width="11.5" height="11.5" rx="2.2" strokeDasharray="2.4 2.1" />
              </svg>
            </button>

            <div className="toolbar-divider" />
          </>
        )}

        <button
          type="button"
          className="icon-btn fast-toolbar-btn"
          disabled={!canUndo}
          onClick={() => editor.undo()}
          title={t('Отменить (Cmd/Ctrl + Z)')}
        >
          <Undo2 size={16} />
        </button>
        <button
          type="button"
          className="icon-btn fast-toolbar-btn"
          disabled={!canRedo}
          onClick={() => editor.redo()}
          title={t('Повторить (Cmd/Ctrl + Shift + Z)')}
        >
          <Redo2 size={16} />
        </button>

        <div className="toolbar-divider" />

        <button
          type="button"
          data-dock-tool-id="tool-create"
          data-has-context-shelf={activeOriginId === 'tool-create' ? 'true' : undefined}
          className={`icon-btn fast-toolbar-btn branded-create-plus-btn ${
            createMenuOpen ? 'active' : ''
          } ${activeOriginId === 'tool-create' ? 'is-shelf-origin' : ''}`}
          aria-label={t('Создать объект на холсте')}
          aria-haspopup="true"
          aria-expanded={createMenuOpen}
          onPointerEnter={openCreateMenu}
          onPointerLeave={() => scheduleCloseCreateMenu(170)}
          onFocus={openCreateMenu}
          onClick={() => setCreateMenuOpen((v) => !v)}
          title={t('Создать на холсте: Ветка, Блок, Центральная идея, Заметка')}
        >
          <MindMapixCreatePlusMark size={24} active={createMenuOpen || activeOriginId === 'tool-create'} />
        </button>

        {viewMode !== 'radial' && (
          <>
            {inlineDockPluginControls.map((ctrl) => {
              const rendered = ctrl.render({
                doc,
                editor,
                isDark: effectiveDark,
              });
              if (!rendered) return null;
              return <React.Fragment key={ctrl.id}>{rendered}</React.Fragment>;
            })}

            {canCleanUp && (
              <>
                <div className="toolbar-divider" />

                <button
                  type="button"
                  data-dock-tool-id="clean-up"
                  className="icon-btn fast-toolbar-btn"
                  onClick={() => editor.cleanUpLayout()}
                  title={t('Авто-выравнивание раскладки (SmartLayout / Clean Up)')}
                >
                  <WandSparkles size={16} />
                </button>
              </>
            )}
          </>
        )}
      </>
    );
  };

  const renderCustomizerPopover = (popoverDock: FastToolbarDock) => {
    if (!customizerOpen) return null;
    return (
      <div
        className={`floating-panel fast-toolbar-customizer-popover dock-${popoverDock}`}
        role="dialog"
        aria-label={t('Настройка Fast-панели инструментов')}
      >
        <div className="fast-customizer-header">
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 750 }}>{t('Fast-панель инструментов')}</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              {t('Персональные ускорители: встроены в нижний док без дублей или вынесены влево')}
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28, minWidth: 28, padding: 0 }}
            onClick={() => setCustomizerOpen(false)}
            title={t('Закрыть')}
          >
            <X size={15} />
          </button>
        </div>

        {/* Позиция панели, подписи и сброс */}
        <div className="fast-customizer-controls-row">
          <div style={{ display: 'inline-flex', gap: 4 }}>
            {(
              [
                { id: 'bottom', label: t('В нижнем доке'), Icon: ArrowDown },
                { id: 'left', label: t('Слева отдельно'), Icon: ArrowLeft },
              ] as Array<{ id: FastToolbarDock; label: string; Icon: typeof ArrowDown }>
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                className={`popup-chip ${dock === id && settings.fastToolbarVisible ? 'active' : ''}`}
                style={{ fontSize: 11.5 }}
                onClick={() =>
                  updateAppSettings({ fastToolbarDock: id, fastToolbarVisible: true })
                }
              >
                <Icon size={11} style={{ marginRight: 3 }} />
                {label}
              </button>
            ))}
          </div>

          <div style={{ display: 'inline-flex', gap: 4, marginLeft: 'auto' }}>
            <button
              type="button"
              className={`popup-chip ${settings.mainToolbarAutoHide ? 'active' : ''}`}
              style={{ fontSize: 11.5 }}
              onClick={() =>
                updateAppSettings({ mainToolbarAutoHide: !settings.mainToolbarAutoHide })
              }
              title={t(
                'Дзен-режим: скрыть верхнюю шапку документа (показывается при наведении на угловой логотип)',
              )}
            >
              {t('Дзен')}
            </button>
            <button
              type="button"
              className={`popup-chip ${settings.fastToolbarShowLabels ? 'active' : ''}`}
              style={{ fontSize: 11.5 }}
              onClick={() =>
                updateAppSettings({ fastToolbarShowLabels: !settings.fastToolbarShowLabels })
              }
              title={t('Показывать текстовые подписи у быстрых действий')}
            >
              {t('Подписи')}
            </button>
            <button
              type="button"
              className="popup-chip"
              style={{ fontSize: 11.5 }}
              onClick={() =>
                updateAppSettings({
                  fastToolbarActions: [...DEFAULT_FAST_TOOLBAR_ACTIONS],
                  fastToolbarDock: 'bottom',
                  fastToolbarVisible: true,
                  fastToolbarShowLabels: false,
                })
              }
              title={t('Вернуть стандартный набор быстрых действий')}
            >
              <RotateCcw size={11} style={{ marginRight: 3 }} />
              {t('Сброс')}
            </button>
            {settings.fastToolbarVisible && (
              <button
                type="button"
                className="popup-chip"
                style={{ fontSize: 11.5 }}
                onClick={() => {
                  setCustomizerOpen(false);
                  updateAppSettings({ fastToolbarVisible: false });
                }}
                title={t(
                  'Скрыть пользовательские Fast-кнопки (основные инструменты создания останутся в доке)',
                )}
              >
                <EyeOff size={11} style={{ marginRight: 3 }} />
                {t('Скрыть')}
              </button>
            )}
          </div>
        </div>

        {/* Текущий порядок закреплённых кнопок */}
        {pinnedItems.length > 0 && (
          <div className="fast-customizer-order-box">
            <div className="fast-customizer-cat-title">
              {format('Закреплено в Fast-панели ({count}) — порядок кнопок', {
                count: pinnedItems.length,
              })}
            </div>
            <div className="fast-customizer-pinned-strip">
              {pinnedItems.map((item, idx) => (
                <div key={item.id} className="fast-pinned-pill">
                  <button
                    type="button"
                    className="fast-order-arrow"
                    disabled={idx === 0}
                    onClick={() => movePinnedAction(item.id, -1)}
                    title={t('Сдвинуть раньше')}
                  >
                    <ArrowLeft size={11} />
                  </button>
                  <span className="fast-pinned-pill-label">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  <button
                    type="button"
                    className="fast-order-arrow"
                    disabled={idx === pinnedItems.length - 1}
                    onClick={() => movePinnedAction(item.id, 1)}
                    title={t('Сдвинуть позже')}
                  >
                    <ArrowRight size={11} />
                  </button>
                  <button
                    type="button"
                    className="fast-order-remove"
                    onClick={() => togglePinnedAction(item.id)}
                    title={t('Убрать с панели')}
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Каталог всех доступных действий по категориям */}
        <div className="fast-customizer-catalog">
          {categories.map((cat) => (
            <div key={cat} style={{ marginBottom: 10 }}>
              <div className="fast-customizer-cat-title">{cat}</div>
              <div className="fast-customizer-grid">
                {catalog
                  .filter((item) => item.category === cat)
                  .map((item) => {
                    const isPinned = pinnedSet.has(item.id);
                    const inCoreDock = !isLeftDetached && CORE_BOTTOM_DOCK_ACTION_IDS.has(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`fast-catalog-item ${isPinned ? 'pinned' : ''}`}
                        onClick={() => togglePinnedAction(item.id)}
                        title={
                          inCoreDock
                            ? format(
                                '{label} — уже есть в основном нижнем доке (отобразится отдельно при выносе Fast-панели влево)',
                                { label: item.label },
                              )
                            : item.label
                        }
                      >
                        <span className="fast-catalog-icon">{item.icon}</span>
                        <span className="fast-catalog-text">{item.label}</span>
                        {item.shortcut && (
                          <span className="fast-catalog-shortcut">{item.shortcut}</span>
                        )}
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const candidateFastItems = isLeftDetached ? pinnedItems : inlineBottomFastItems;
  const renderedFastItems = useMemo(
    () =>
      customizerOpen
        ? candidateFastItems
        : candidateFastItems.filter((item) => item.applicable !== false),
    [candidateFastItems, customizerOpen],
  );

  const showFastAnchor =
    isLeftDetached
      ? settings.fastToolbarVisible && (renderedFastItems.length > 0 || customizerOpen)
      : showCoreStudioDock ||
        (settings.fastToolbarVisible && renderedFastItems.length > 0) ||
        customizerOpen;

  const bottomOffset = viewMode === 'capture'
    ? 'calc(max(16px, env(safe-area-inset-bottom)) + 118px)'
    : '14px';

  return (
    <div ref={rootRef} className="canvas-dock-system">
      {/* Когда пользовательская Fast-панель отстёгнута влево, базовое ядро создания остаётся снизу по центру */}
      {isLeftDetached && showCoreStudioDock && (
        <div
          className="canvas-core-dock-anchor"
          style={{ '--dock-bottom-offset': '14px' } as React.CSSProperties}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="dock-bar-with-shelf">
            {activeContextShelf && (
              <FusedDockShelf
                shelf={activeContextShelf}
                barRef={horizontalBarRef}
                isDark={effectiveDark}
              />
            )}
            <div
              ref={horizontalBarRef}
              className={`floating-panel fast-toolbar-bar horizontal ${
                activeContextShelf ? 'has-fused-shelf' : ''
              }`}
              role="toolbar"
              aria-label={t('Основные инструменты создания на холсте')}
            >
              {renderCoreCreationButtons()}
              {!settings.fastToolbarVisible && (
                <>
                  <div className="toolbar-divider" />
                  <button
                    type="button"
                    className={`icon-btn fast-toolbar-customize-trigger ${customizerOpen ? 'active' : ''}`}
                    onClick={() => {
                      updateAppSettings({ fastToolbarVisible: true });
                      setCustomizerOpen(true);
                    }}
                    title={t('Показать и настроить пользовательскую Fast-панель инструментов')}
                    aria-label={t('Настроить Fast-панель')}
                  >
                    <SlidersHorizontal size={15} />
                  </button>
                </>
              )}
            </div>
          </div>
          {!settings.fastToolbarVisible && renderCustomizerPopover('bottom')}
        </div>
      )}

      {/* Постоянный DOM-узел fast-toolbar-anchor (бесшовно переключается между dock-bottom и dock-left) */}
      {showFastAnchor && (
        <div
          className={`fast-toolbar-anchor dock-${dock} ${isLeftDetached ? 'vertical' : 'horizontal'} ${
            viewMode === 'capture' ? 'in-capture-mode' : ''
          }`}
          style={
            !isLeftDetached
              ? ({ '--dock-bottom-offset': bottomOffset } as React.CSSProperties)
              : undefined
          }
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className={!isLeftDetached ? 'dock-bar-with-shelf' : undefined}>
            {!isLeftDetached && activeContextShelf && (
              <FusedDockShelf
                shelf={activeContextShelf}
                barRef={horizontalBarRef}
                isDark={effectiveDark}
              />
            )}
            <div
              ref={!isLeftDetached ? horizontalBarRef : undefined}
              className={`floating-panel fast-toolbar-bar ${isLeftDetached ? 'vertical' : 'horizontal'} ${
                !isLeftDetached && activeContextShelf ? 'has-fused-shelf' : ''
              }`}
              role="toolbar"
              aria-label={t('Быстрая панель инструментов (Fast Toolbar)')}
            >
              {!isLeftDetached && renderCoreCreationButtons()}

              {!isLeftDetached && showCoreStudioDock && renderedFastItems.length > 0 && (
                <div
                  className="toolbar-divider fast-section-divider"
                  title={t('Контекстные и закреплённые Fast-инструменты')}
                />
              )}

              {renderedFastItems.map((item) => {
                const isPreviewOnly = customizerOpen && item.applicable === false;
                const baseTitle = item.shortcut ? `${item.label} (${item.shortcut})` : item.label;
                const fullTitle =
                  item.whenHint && isPreviewOnly ? `${baseTitle} · ${item.whenHint}` : baseTitle;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-dock-tool-id={item.id}
                    className={`icon-btn fast-toolbar-btn ${item.active ? 'active' : ''} ${
                      isPreviewOnly ? 'is-context-preview' : ''
                    }`}
                    disabled={item.disabled}
                    onClick={item.onRun}
                    title={fullTitle}
                  >
                    {item.icon}
                    {settings.fastToolbarShowLabels && (
                      <span className="fast-toolbar-btn-label">{item.label}</span>
                    )}
                  </button>
                );
              })}

              {(isLeftDetached
                ? renderedFastItems.length > 0
                : showCoreStudioDock || renderedFastItems.length > 0) && (
                <div className={isLeftDetached ? 'toolbar-divider-h' : 'toolbar-divider'} />
              )}

              <button
                type="button"
                className={`icon-btn fast-toolbar-customize-trigger ${customizerOpen ? 'active' : ''}`}
                onClick={() => setCustomizerOpen((v) => !v)}
                title={t('Настроить Fast-панель инструментов (закрепить ускорители или вынести влево)')}
                aria-label={t('Настроить Fast-панель')}
                aria-expanded={customizerOpen}
              >
                <SlidersHorizontal size={15} />
                {(isLeftDetached
                  ? renderedFastItems.length === 0
                  : !showCoreStudioDock && renderedFastItems.length === 0) && (
                  <span style={{ fontSize: 12 }}>{t('Fast-панель')}</span>
                )}
              </button>
            </div>
          </div>

          {renderCustomizerPopover(dock)}
        </div>
      )}
    </div>
  );
};
