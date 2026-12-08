import { useStore } from '@tanstack/react-store';
import {
  Check,
  ChevronDown,
  CircleDot,
  Download,
  FolderOpen,
  GitBranchPlus,
  Grid3X3,
  LayoutGrid,
  ListTree,
  Maximize2,
  Minus,
  Moon,
  Palette,
  PanelRight,
  Play,
  Plus,
  Redo2,
  Settings,
  Spline,
  SquarePlus,
  Sun,
  Undo2,
  WandSparkles,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { estimateTextWidth } from '../../core/geometry/textLayout';
import { MAP_THEME_PRESETS, isDarkBackgroundColor, isDarkThemeId } from '../../core/model/palettes';
import type { WorkspaceViewMode } from '../../core/model/types';
import { useRegisteredToolbarControls } from '../../core/plugins/registry';
import type { ExporterContribution } from '../../core/plugins/types';
import {
  toggleUiDarkAppearance,
  useResolvedUiDark,
} from '../../core/store/appSettingsStore';
import type { EditorController } from '../../core/store/editorStore';

interface EditorToolbarsProps {
  editor: EditorController;
  collabToolbarSlot?: React.ReactNode;
  pluginExporters?: ExporterContribution[];
  onRunPluginExporter?: (exporter: ExporterContribution) => void;
  inspectorOpen: boolean;
  outlineOpen: boolean;
  onToggleInspector: () => void;
  onToggleOutline: () => void;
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
  pluginExporters,
  onRunPluginExporter,
  inspectorOpen,
  outlineOpen,
  onToggleInspector,
  onToggleOutline,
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
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const themeRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    if (!fileMenuOpen && !themeMenuOpen) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setFileMenuOpen(false);
      }
      if (themeRef.current && !themeRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [fileMenuOpen, themeMenuOpen]);

  const targetParentId = selectedNodeId ?? rootIds[0] ?? null;

  // Автоматическая ширина поля заголовка карты по реальной длине текста (сжатие через CSS flex при нехватке места)
  const titleWidthPx = useMemo(() => {
    const measured = estimateTextWidth(title || 'Без названия', 14.5, 'Inter', true);
    return Math.max(140, Math.min(480, Math.ceil(measured + 26)));
  }, [title]);

  const saveTooltip =
    saveStatus === 'saving'
      ? 'Сохранение изменений в локальную базу IndexedDB…'
      : saveStatus === 'unsaved'
        ? 'Есть несохранённые изменения…'
        : 'Все изменения сохранены локально в браузере';

  return (
    <>
      <div className="editor-top-rail">
        {/* Левый остров: Мои карты + Структура + авто-раскрывающийся заголовок + Файл */}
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

          <div className="map-title-wrap">
            <input
              type="text"
              className="map-title-input"
              style={{ width: `${titleWidthPx}px` }}
              value={title}
              title={title}
              placeholder="Название карты…"
              aria-label="Название карты"
              onChange={(e) => editor.setMapTitle(e.target.value)}
              onBlur={(e) => editor.setMapTitle(e.target.value.trim())}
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
        </div>
      </div>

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
