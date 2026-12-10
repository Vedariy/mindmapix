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
import { canReorderSiblingNodes } from '../../core/layout/smartLayout';
import { isDarkBackgroundColor, isDarkThemeId } from '../../core/model/palettes';
import {
  useRegisteredQuickActions,
  useRegisteredToolbarControls,
} from '../../core/plugins/registry';
import {
  DEFAULT_FAST_TOOLBAR_ACTIONS,
  type FastToolbarDock,
  toggleUiDarkAppearance,
  updateAppSettings,
  useAppSettings,
  useResolvedUiDark,
} from '../../core/store/appSettingsStore';
import type { EditorController } from '../../core/store/editorStore';

export interface FastActionItem {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  icon: React.ReactNode;
  active?: boolean;
  disabled?: boolean;
  onRun: () => void;
}

/**
 * Действия, которые уже постоянно присутствуют в базовом ядре нижнего дока созидания,
 * поэтому в режиме объединённого нижнего дока (`dock === 'bottom'`) не дублируются повторно.
 */
const CORE_BOTTOM_DOCK_ACTION_IDS = new Set<string>([
  'undo',
  'redo',
  'add-organic',
  'add-box',
  'add-central',
  'clean-up',
  'sticky-mode-toggle',
  'sticky-drop-leaflet',
]);

interface FastToolbarProps {
  editor: EditorController;
  inspectorOpen: boolean;
  outlineOpen: boolean;
  historyOpen?: boolean;
  onToggleInspector: () => void;
  onToggleOutline: () => void;
  onToggleHistory?: () => void;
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
  onStartPresentation,
  onSaveOmx,
  onFitScreen,
}) => {
  const settings = useAppSettings();
  const uiIsDark = useResolvedUiDark();
  const doc = useStore(editor.store, (s) => s.doc);
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const selectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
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

  const [customizerOpen, setCustomizerOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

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

  const hasNumberedSelection =
    activeIds.length > 0 &&
    activeIds.every((id) => /^\s*\d+[.)]\s+/.test(doc.nodes[id]?.text ?? ''));

  const catalog: FastActionItem[] = useMemo(() => {
    const core: FastActionItem[] = [
      // Правка и холст
      {
        id: 'undo',
        label: 'Отменить',
        category: 'Правка и холст',
        shortcut: '⌘Z',
        icon: <Undo2 size={16} />,
        disabled: !canUndo,
        onRun: () => editor.undo(),
      },
      {
        id: 'redo',
        label: 'Повторить',
        category: 'Правка и холст',
        shortcut: '⇧⌘Z',
        icon: <Redo2 size={16} />,
        disabled: !canRedo,
        onRun: () => editor.redo(),
      },
      {
        id: 'fit-screen',
        label: 'В экран',
        category: 'Правка и холст',
        shortcut: 'F',
        icon: <Maximize2 size={16} />,
        onRun: onFitScreen,
      },
      {
        id: 'save-omx',
        label: 'Сохранить',
        category: 'Правка и холст',
        shortcut: '⌘S',
        icon: <Download size={16} />,
        onRun: onSaveOmx,
      },
      {
        id: 'toggle-bezier',
        label: 'Точки Безье',
        category: 'Правка и холст',
        icon: <Spline size={16} />,
        active: doc.settings.controlPointsVisible,
        onRun: () =>
          editor.updateSettings({
            controlPointsVisible: !doc.settings.controlPointsVisible,
          }),
      },
      {
        id: 'toggle-grid',
        label: 'Сетка',
        category: 'Правка и холст',
        icon: <Grid3X3 size={16} />,
        active: doc.settings.gridVisible,
        onRun: () => editor.updateSettings({ gridVisible: !doc.settings.gridVisible }),
      },

      // Ветки и структура
      {
        id: 'add-organic',
        label: 'Ветка',
        category: 'Ветки и структура',
        shortcut: 'Tab',
        icon: <GitBranchPlus size={16} />,
        disabled: !targetParentId,
        onRun: () => {
          if (targetParentId) editor.addChildNode(targetParentId, 'organic');
        },
      },
      {
        id: 'add-box',
        label: 'Блок',
        category: 'Ветки и структура',
        shortcut: '⇧⌘↵',
        icon: <SquarePlus size={16} />,
        disabled: !targetParentId,
        onRun: () => {
          if (targetParentId) editor.addChildNode(targetParentId, 'box');
        },
      },
      {
        id: 'add-central',
        label: 'Центр',
        category: 'Ветки и структура',
        icon: <CircleDot size={16} />,
        onRun: () => editor.addCentralIdea(),
      },
      {
        id: 'clean-up',
        label: 'Выровнять',
        category: 'Ветки и структура',
        icon: <WandSparkles size={16} />,
        onRun: () => editor.cleanUpLayout(),
      },
      {
        id: 'number-nodes',
        label: '1. 2. 3.',
        category: 'Ветки и структура',
        icon: <ListOrdered size={16} />,
        active: hasNumberedSelection,
        disabled: activeIds.length === 0,
        onRun: () => {
          if (activeIds.length === 0) return;
          if (hasNumberedSelection) editor.unnumberNodes(activeIds);
          else editor.numberNodes(activeIds);
        },
      },
      {
        id: 'toggle-boundary',
        label: 'Облако',
        category: 'Ветки и структура',
        icon: <Cloud size={16} />,
        active: Boolean(
          selectedNodeId && doc.boundaries?.some((b) => b.nodeId === selectedNodeId),
        ),
        disabled: !selectedNodeId,
        onRun: () => {
          if (selectedNodeId) editor.toggleBoundary(selectedNodeId);
        },
      },
      {
        id: 'toggle-collapse',
        label: selectedNode?.collapsed ? 'Развернуть' : 'Свернуть',
        category: 'Ветки и структура',
        shortcut: '⌘/',
        icon: selectedNode?.collapsed ? <ChevronsUpDown size={16} /> : <ChevronsDownUp size={16} />,
        active: Boolean(selectedNode?.collapsed),
        disabled: !selectedNode || selectedNode.childrenIds.length === 0,
        onRun: () => {
          if (activeIds.length > 0) editor.toggleCollapseNodes(activeIds);
        },
      },
      {
        id: 'expand-all',
        label: 'Развернуть всё',
        category: 'Ветки и структура',
        shortcut: '⌥0',
        icon: <ChevronsUpDown size={16} />,
        disabled: !Object.values(doc.nodes).some((n) => n.collapsed && n.childrenIds.length > 0),
        onRun: () => editor.expandAll(),
      },
      {
        id: 'collapse-level-1',
        label: 'Уровень 1',
        category: 'Ветки и структура',
        shortcut: '⌥1',
        icon: <ChevronsDownUp size={16} />,
        onRun: () => editor.collapseToLevel(1),
      },
      {
        id: 'toggle-pin',
        label: 'Закрепить',
        category: 'Ветки и структура',
        shortcut: '⌥P',
        icon: <Pin size={16} />,
        active: Boolean(selectedNode?.pinned),
        disabled: activeIds.length === 0,
        onRun: () => {
          if (activeIds.length > 0) editor.togglePinNodes(activeIds);
        },
      },
      {
        id: 'toggle-lock',
        label: 'Lock',
        category: 'Ветки и структура',
        shortcut: '⌥L',
        icon: <Lock size={16} />,
        active: Boolean(selectedNode?.locked),
        disabled: activeIds.length === 0,
        onRun: () => {
          if (activeIds.length > 0) editor.toggleLockNodes(activeIds);
        },
      },
      {
        id: 'sibling-rotate-cw',
        label: 'Сдвиг ↻',
        category: 'Ветки и структура',
        shortcut: '⌥]',
        icon: <RotateCw size={16} />,
        disabled: !canReorderSiblingNodes(doc, activeIds),
        onRun: () => {
          editor.reorderSiblingNodes(activeIds, 'rotate-cw');
        },
      },
      {
        id: 'sibling-rotate-ccw',
        label: 'Сдвиг ↺',
        category: 'Ветки и структура',
        shortcut: '⌥[',
        icon: <RotateCcw size={16} />,
        disabled: !canReorderSiblingNodes(doc, activeIds),
        onRun: () => {
          editor.reorderSiblingNodes(activeIds, 'rotate-ccw');
        },
      },
      {
        id: 'sibling-sort-cw',
        label: 'Сорт. А→Я ↻',
        category: 'Ветки и структура',
        shortcut: '⌥⇧]',
        icon: <RotateCw size={16} />,
        disabled: !canReorderSiblingNodes(doc, activeIds),
        onRun: () => {
          editor.reorderSiblingNodes(activeIds, 'sort-cw');
        },
      },
      {
        id: 'sibling-sort-ccw',
        label: 'Сорт. А→Я ↺',
        category: 'Ветки и структура',
        shortcut: '⌥⇧[',
        icon: <RotateCcw size={16} />,
        disabled: !canReorderSiblingNodes(doc, activeIds),
        onRun: () => {
          editor.reorderSiblingNodes(activeIds, 'sort-ccw');
        },
      },

      // Режимы и панели
      {
        id: 'view-organic',
        label: 'Органика',
        category: 'Режимы и панели',
        icon: <Sparkles size={16} />,
        active: viewMode === 'organic',
        onRun: () => editor.setViewMode('organic'),
      },
      {
        id: 'view-speed',
        label: 'Speed',
        category: 'Режимы и панели',
        icon: <Zap size={16} />,
        active: viewMode === 'speed',
        onRun: () => editor.setViewMode('speed'),
      },
      {
        id: 'view-radial',
        label: 'Радиус',
        category: 'Режимы и панели',
        icon: <Disc3 size={16} />,
        active: viewMode === 'radial',
        onRun: () => editor.setViewMode('radial'),
      },
      {
        id: 'view-capture',
        label: 'Пузыри',
        category: 'Режимы и панели',
        icon: <CircleDot size={16} color="#f59e0b" />,
        active: viewMode === 'capture',
        onRun: () => editor.setViewMode('capture'),
      },
      {
        id: 'toggle-outline',
        label: 'Структура',
        category: 'Режимы и панели',
        shortcut: '⌘K',
        icon: <ListTree size={16} />,
        active: outlineOpen,
        onRun: onToggleOutline,
      },
      ...(onToggleHistory
        ? [
            {
              id: 'toggle-history',
              label: 'История',
              category: 'Режимы и панели',
              shortcut: '⌥H',
              icon: <History size={16} />,
              active: historyOpen,
              onRun: onToggleHistory,
            },
          ]
        : []),
      {
        id: 'toggle-inspector',
        label: 'Инспектор',
        category: 'Режимы и панели',
        icon: <PanelRight size={16} />,
        active: inspectorOpen,
        onRun: onToggleInspector,
      },
      {
        id: 'presentation',
        label: 'Слайд-шоу',
        category: 'Режимы и панели',
        shortcut: 'F5',
        icon: <Play size={16} />,
        onRun: () => {
          if (viewMode === 'radial' || viewMode === 'capture') editor.setViewMode('organic');
          onStartPresentation();
        },
      },
      {
        id: 'toggle-dark',
        label: uiIsDark ? 'Светлая' : 'Тёмная',
        category: 'Режимы и панели',
        icon: uiIsDark ? <Sun size={16} color="#fbbf24" /> : <Moon size={16} />,
        active: uiIsDark,
        onRun: () => toggleUiDarkAppearance(),
      },
    ];

    const fromPlugins: FastActionItem[] = pluginQuickActions.map((qa) => ({
      id: qa.id,
      label: qa.label,
      category: qa.category,
      shortcut: qa.shortcut,
      icon: qa.renderIcon(),
      active: qa.isActive ? qa.isActive(doc) : false,
      disabled: qa.isDisabled ? qa.isDisabled(doc, activeIds) : false,
      onRun: () =>
        qa.run({
          doc,
          editor,
          isDark: effectiveDark,
          selectedNodeIds: activeIds,
        }),
    }));

    return [...core, ...fromPlugins];
  }, [
    activeIds,
    canRedo,
    canUndo,
    doc,
    editor,
    effectiveDark,
    hasNumberedSelection,
    historyOpen,
    inspectorOpen,
    onFitScreen,
    onSaveOmx,
    onStartPresentation,
    onToggleHistory,
    onToggleInspector,
    onToggleOutline,
    outlineOpen,
    pluginQuickActions,
    selectedNode,
    selectedNodeId,
    targetParentId,
    uiIsDark,
    viewMode,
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

  const renderCoreCreationButtons = () => {
    if (!showCoreStudioDock) return null;
    return (
      <>
        <button
          type="button"
          className="icon-btn fast-toolbar-btn"
          disabled={!canUndo}
          onClick={() => editor.undo()}
          title="Отменить (Cmd/Ctrl + Z)"
        >
          <Undo2 size={16} />
        </button>
        <button
          type="button"
          className="icon-btn fast-toolbar-btn"
          disabled={!canRedo}
          onClick={() => editor.redo()}
          title="Повторить (Cmd/Ctrl + Shift + Z)"
        >
          <Redo2 size={16} />
        </button>

        <div className="toolbar-divider" />

        <button
          type="button"
          className="icon-btn fast-toolbar-btn"
          disabled={!targetParentId}
          onClick={() => {
            if (targetParentId) editor.addChildNode(targetParentId, 'organic');
          }}
          title="Добавить органическую ветку (Tab)"
        >
          <GitBranchPlus size={16} />
          <span className="dock-tool-label">Ветка</span>
        </button>

        {viewMode !== 'radial' && (
          <>
            <button
              type="button"
              className="icon-btn fast-toolbar-btn"
              disabled={!targetParentId}
              onClick={() => {
                if (targetParentId) editor.addChildNode(targetParentId, 'box');
              }}
              title="Добавить ветку-блок (Cmd/Ctrl + Shift + Enter)"
            >
              <SquarePlus size={16} />
              <span className="dock-tool-label">Блок</span>
            </button>

            <button
              type="button"
              className="icon-btn fast-toolbar-btn"
              onClick={() => editor.addCentralIdea()}
              title="Добавить ещё одну Центральную идею на холст (MultiMaps)"
            >
              <CircleDot size={16} />
            </button>

            {creationPluginControls.map((ctrl) => {
              const rendered = ctrl.render({
                doc,
                editor,
                isDark: effectiveDark,
              });
              if (!rendered) return null;
              return <React.Fragment key={ctrl.id}>{rendered}</React.Fragment>;
            })}

            <div className="toolbar-divider" />

            <button
              type="button"
              className="icon-btn fast-toolbar-btn"
              onClick={() => editor.cleanUpLayout()}
              title="Авто-выравнивание раскладки (SmartLayout / Clean Up)"
            >
              <WandSparkles size={16} />
            </button>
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
        aria-label="Настройка Fast-панели инструментов"
      >
        <div className="fast-customizer-header">
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 750 }}>Fast-панель инструментов</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              Персональные ускорители: встроены в нижний док без дублей или вынесены влево
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28, minWidth: 28, padding: 0 }}
            onClick={() => setCustomizerOpen(false)}
            title="Закрыть"
          >
            <X size={15} />
          </button>
        </div>

        {/* Позиция панели, подписи и сброс */}
        <div className="fast-customizer-controls-row">
          <div style={{ display: 'inline-flex', gap: 4 }}>
            {(
              [
                { id: 'bottom', label: 'В нижнем доке', Icon: ArrowDown },
                { id: 'left', label: 'Слева отдельно', Icon: ArrowLeft },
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
              title="Дзен-режим: скрыть верхнюю шапку документа (показывается при наведении на угловой логотип)"
            >
              Дзен
            </button>
            <button
              type="button"
              className={`popup-chip ${settings.fastToolbarShowLabels ? 'active' : ''}`}
              style={{ fontSize: 11.5 }}
              onClick={() =>
                updateAppSettings({ fastToolbarShowLabels: !settings.fastToolbarShowLabels })
              }
              title="Показывать текстовые подписи у быстрых действий"
            >
              Подписи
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
              title="Вернуть стандартный набор быстрых действий"
            >
              <RotateCcw size={11} style={{ marginRight: 3 }} />
              Сброс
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
                title="Скрыть пользовательские Fast-кнопки (основные инструменты создания останутся в доке)"
              >
                <EyeOff size={11} style={{ marginRight: 3 }} />
                Скрыть
              </button>
            )}
          </div>
        </div>

        {/* Текущий порядок закреплённых кнопок */}
        {pinnedItems.length > 0 && (
          <div className="fast-customizer-order-box">
            <div className="fast-customizer-cat-title">
              Закреплено в Fast-панели ({pinnedItems.length}) — порядок кнопок
            </div>
            <div className="fast-customizer-pinned-strip">
              {pinnedItems.map((item, idx) => (
                <div key={item.id} className="fast-pinned-pill">
                  <button
                    type="button"
                    className="fast-order-arrow"
                    disabled={idx === 0}
                    onClick={() => movePinnedAction(item.id, -1)}
                    title="Сдвинуть раньше"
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
                    title="Сдвинуть позже"
                  >
                    <ArrowRight size={11} />
                  </button>
                  <button
                    type="button"
                    className="fast-order-remove"
                    onClick={() => togglePinnedAction(item.id)}
                    title="Убрать с панели"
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
                            ? `${item.label} — уже есть в основном нижнем доке (отобразится отдельно при выносе Fast-панели влево)`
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

  const showFastAnchor =
    isLeftDetached
      ? settings.fastToolbarVisible
      : showCoreStudioDock ||
        (settings.fastToolbarVisible && inlineBottomFastItems.length > 0) ||
        customizerOpen;

  const bottomOffset = viewMode === 'capture' ? 116 : 14;

  return (
    <div ref={rootRef} className="canvas-dock-system">
      {/* Когда пользовательская Fast-панель отстёгнута влево, базовое ядро создания остаётся снизу по центру */}
      {isLeftDetached && showCoreStudioDock && (
        <div
          className="canvas-core-dock-anchor"
          style={{ bottom: '14px' }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            className="floating-panel fast-toolbar-bar horizontal"
            role="toolbar"
            aria-label="Основные инструменты создания на холсте"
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
                  title="Показать и настроить пользовательскую Fast-панель инструментов"
                  aria-label="Настроить Fast-панель"
                >
                  <SlidersHorizontal size={15} />
                </button>
              </>
            )}
          </div>
          {!settings.fastToolbarVisible && renderCustomizerPopover('bottom')}
        </div>
      )}

      {/* Постоянный DOM-узел fast-toolbar-anchor (бесшовно переключается между dock-bottom и dock-left) */}
      {showFastAnchor && (
        <div
          className={`fast-toolbar-anchor dock-${dock} ${isLeftDetached ? 'vertical' : 'horizontal'}`}
          style={{
            bottom: !isLeftDetached ? `${bottomOffset}px` : undefined,
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            className={`floating-panel fast-toolbar-bar ${isLeftDetached ? 'vertical' : 'horizontal'}`}
            role="toolbar"
            aria-label="Быстрая панель инструментов (Fast Toolbar)"
          >
            {!isLeftDetached && renderCoreCreationButtons()}

            {!isLeftDetached && showCoreStudioDock && inlineBottomFastItems.length > 0 && (
              <div
                className="toolbar-divider fast-section-divider"
                title="Ваши закреплённые Fast-инструменты"
              />
            )}

            {(isLeftDetached ? pinnedItems : inlineBottomFastItems).map((item) => (
              <button
                key={item.id}
                type="button"
                className={`icon-btn fast-toolbar-btn ${item.active ? 'active' : ''}`}
                disabled={item.disabled}
                onClick={item.onRun}
                title={item.shortcut ? `${item.label} (${item.shortcut})` : item.label}
              >
                {item.icon}
                {settings.fastToolbarShowLabels && (
                  <span className="fast-toolbar-btn-label">{item.label}</span>
                )}
              </button>
            ))}

            {(isLeftDetached
              ? pinnedItems.length > 0
              : showCoreStudioDock || inlineBottomFastItems.length > 0) && (
              <div className={isLeftDetached ? 'toolbar-divider-h' : 'toolbar-divider'} />
            )}

            <button
              type="button"
              className={`icon-btn fast-toolbar-customize-trigger ${customizerOpen ? 'active' : ''}`}
              onClick={() => setCustomizerOpen((v) => !v)}
              title="Настроить Fast-панель инструментов (закрепить ускорители или вынести влево)"
              aria-label="Настроить Fast-панель"
              aria-expanded={customizerOpen}
            >
              <SlidersHorizontal size={15} />
              {(isLeftDetached
                ? pinnedItems.length === 0
                : !showCoreStudioDock && inlineBottomFastItems.length === 0) && (
                <span style={{ fontSize: 12 }}>Fast-панель</span>
              )}
            </button>
          </div>

          {renderCustomizerPopover(dock)}
        </div>
      )}
    </div>
  );
};
