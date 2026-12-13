import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  Check,
  ChevronUp,
  Compass,
  CornerDownRight,
  Disc3,
  Eye,
  FileUp,
  FolderPlus,
  Globe,
  GraduationCap,
  LayoutGrid,
  List,
  Moon,
  MoreHorizontal,
  Network,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import productLaunchImxUrl from '../../../fixtures/imx/Product_Launch_v11.imx?url';
import researchNotesImxUrl from '../../../fixtures/imx/Research_Notes_v7.imx?url';
import systemArchImxUrl from '../../../fixtures/imx/System_Architecture_MultiMap_v10.imx?url';
import { DEFAULT_WORKSPACE_ID } from '../../core/model/types';
import {
  useRegisteredTemplates,
  useSupportedImportAccept,
} from '../../core/plugins/registry';
import {
  isComfortErgonomicMode,
  toggleComfortErgonomicMode,
  toggleUiDarkAppearance,
  useAppSettings,
  useResolvedUiDark,
} from '../../core/store/appSettingsStore';
import {
  ARCHIVE_MIGRATION_TRACK_ID,
  CORE_BASICS_TRACK_ID,
  dismissOnboardingWelcomeBanner,
  markFirstBlankMapQuestOffered,
  startOnboardingTrack,
  useOnboardingState,
} from '../../core/store/onboardingStore';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
import { importImxArchive } from '../../io/imx/imxImporter';
import {
  buildWorkspaceBackupArchive,
  isWorkspaceBackupArchive,
  restoreWorkspaceBackupToRepository,
} from '../../io/omx/workspaceBackupCodec';
import {
  mapQueryKeys,
  mapsListQueryOptions,
  useCreateMapMutation,
  useCreateWorkspaceMutation,
  useDeleteMapMutation,
  useDeleteWorkspaceMutation,
  useImportMapFileMutation,
  useMoveMapToWorkspaceMutation,
  workspaceQueryKeys,
  workspacesListQueryOptions,
} from '../../io/queries/mapQueries';
import { mapRepository } from '../../io/storage/mapRepository';
import { MindMapixBrandMark } from '../common/MindMapixBrandMark';
import {
  GUIDE_CATEGORY_CHIPS,
  type GuideFilterCategoryId,
  formatComplexityBadge,
} from '../guides/guideCategories';
import { AppSettingsModal } from '../settings/AppSettingsModal';

const ACTIVE_WORKSPACE_STORAGE_KEY = 'mindmapix-active-workspace-v1';
const LIBRARY_LAYOUT_STORAGE_KEY = 'mindmapix-library-layout-v1';

const WORKSPACE_ICONS = ['📁', '🚀', '🧠', '💼', '🎓', '🏡', '🎨', '⚡'];
const WORKSPACE_COLORS = ['#0284c7', '#7c3aed', '#059669', '#ea580c', '#db2777', '#0f766e'];

type StarterTab = 'templates' | 'examples';
type LibraryLayout = 'grid' | 'list';
type LibrarySort = 'recent' | 'title' | 'nodes';

interface BundledSample {
  label: string;
  fileName: string;
  subtitle: string;
  url: string;
}

const BUNDLED_IMX_SAMPLES: BundledSample[] = [
  {
    label: 'Open-Source Product Launch',
    fileName: 'Product_Launch_v11.imx',
    subtitle: 'План запуска продукта · блоки и задачи',
    url: productLaunchImxUrl,
  },
  {
    label: 'System Architecture (MultiMaps)',
    fileName: 'System_Architecture_MultiMap_v10.imx',
    subtitle: 'Архитектура системы · 2 центра и схемы',
    url: systemArchImxUrl,
  },
  {
    label: 'Cognitive Systems Research',
    fileName: 'Research_Notes_v7.imx',
    subtitle: 'Конспект исследования · заметки и изгибы',
    url: researchNotesImxUrl,
  },
];

interface DashboardViewProps {
  onOpenMap: (mapId: string, options?: { openRootGuideInSplit?: boolean }) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onOpenMap }) => {
  const queryClient = useQueryClient();
  const { data: maps = [], isLoading } = useQuery(mapsListQueryOptions());
  const { data: workspaces = [] } = useQuery(workspacesListQueryOptions());
  const createMapMutation = useCreateMapMutation();
  const importFileMutation = useImportMapFileMutation();
  const deleteMapMutation = useDeleteMapMutation();
  const createWorkspaceMutation = useCreateWorkspaceMutation();
  const deleteWorkspaceMutation = useDeleteWorkspaceMutation();
  const moveMapWorkspaceMutation = useMoveMapToWorkspaceMutation();

  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(() => {
    if (typeof window === 'undefined' || !window.localStorage) return 'all';
    return window.localStorage.getItem(ACTIVE_WORKSPACE_STORAGE_KEY) || 'all';
  });
  // По умолчанию: в пустой библиотеке шаблоны открыты, а при наличии своих карт — свёрнуты, чтобы «Мои карты» были первым экраном
  const [starterManualOpen, setStarterManualOpen] = useState<boolean | null>(null);
  const [starterTab, setStarterTab] = useState<StarterTab>('templates');
  const [libraryLayout, setLibraryLayout] = useState<LibraryLayout>(() => {
    if (typeof window === 'undefined' || !window.localStorage) return 'grid';
    return window.localStorage.getItem(LIBRARY_LAYOUT_STORAGE_KEY) === 'list' ? 'list' : 'grid';
  });
  const [librarySort, setLibrarySort] = useState<LibrarySort>('recent');
  const [openMenuMapId, setOpenMenuMapId] = useState<string | null>(null);

  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsIcon, setNewWsIcon] = useState('🚀');
  const [newWsColor, setNewWsColor] = useState('#7c3aed');
  const wsCreateCardRef = useRef<HTMLFormElement | null>(null);
  const wsDraftRef = useRef({ name: '', icon: '🚀', color: '#7c3aed' });
  wsDraftRef.current = { name: newWsName, icon: newWsIcon, color: newWsColor };

  const [search, setSearch] = useState('');
  const [dragging, setDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [loadingSample, setLoadingSample] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [guideCategory, setGuideCategory] = useState<GuideFilterCategoryId>('all');
  const migrationImportPendingRef = useRef(false);

  const appSettings = useAppSettings();
  const onboarding = useOnboardingState();
  const comfortActive = isComfortErgonomicMode(appSettings);
  const uiIsDark = useResolvedUiDark();
  const pluginTemplates = useRegisteredTemplates();
  const filteredPluginTemplates = useMemo(
    () =>
      guideCategory === 'all'
        ? pluginTemplates
        : pluginTemplates.filter((tpl) => tpl.category === guideCategory),
    [pluginTemplates, guideCategory],
  );
  const importAccept = useSupportedImportAccept();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const starterOpen = starterManualOpen ?? (!isLoading && maps.length === 0);

  // Быстрый фокус поиска по «/» и закрытие меню «⋯» по Esc или клику вне
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen) return;
      if (e.key === 'Escape' && openMenuMapId) {
        setOpenMenuMapId(null);
        return;
      }
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (!isEditable && e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!openMenuMapId) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest('.map-card-menu-wrap')) return;
      setOpenMenuMapId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [settingsOpen, openMenuMapId]);

  const changeLibraryLayout = (next: LibraryLayout) => {
    setLibraryLayout(next);
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(LIBRARY_LAYOUT_STORAGE_KEY, next);
      } catch {
        // ignore storage quota
      }
    }
  };

  const selectWorkspace = (wsId: string) => {
    setActiveWorkspaceId(wsId);
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(ACTIVE_WORKSPACE_STORAGE_KEY, wsId);
      } catch {
        // ignore storage quota
      }
    }
  };

  const activeWorkspace = useMemo(
    () =>
      activeWorkspaceId === 'all'
        ? null
        : workspaces.find((w) => w.id === activeWorkspaceId) ?? null,
    [activeWorkspaceId, workspaces],
  );

  const targetWorkspaceId = activeWorkspace ? activeWorkspace.id : DEFAULT_WORKSPACE_ID;

  const mapCountByWorkspace = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of maps) {
      const wsId = m.workspaceId ?? DEFAULT_WORKSPACE_ID;
      counts.set(wsId, (counts.get(wsId) ?? 0) + 1);
    }
    return counts;
  }, [maps]);

  const filteredMaps = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matching = maps.filter((m) => {
      const wsId = m.workspaceId ?? DEFAULT_WORKSPACE_ID;
      if (activeWorkspaceId !== 'all' && wsId !== activeWorkspaceId) return false;
      if (q && !m.title.toLowerCase().includes(q)) return false;
      return true;
    });

    if (librarySort === 'title') {
      return [...matching].sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    }
    if (librarySort === 'nodes') {
      return [...matching].sort((a, b) => b.nodeCount - a.nodeCount);
    }
    return [...matching].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  }, [maps, search, activeWorkspaceId, librarySort]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      let lastId: string | null = null;
      let restoredBackupSummary: string | null = null;

      for (const file of Array.from(files)) {
        if (file.name.toLowerCase().endsWith('.zip')) {
          const buf = await file.arrayBuffer();
          if (isWorkspaceBackupArchive(buf)) {
            const restored = await restoreWorkspaceBackupToRepository(buf);
            await queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
            await queryClient.invalidateQueries({ queryKey: workspaceQueryKeys.list() });
            if (restored.primaryWorkspaceId) {
              selectWorkspace(restored.primaryWorkspaceId);
            }
            restoredBackupSummary = `Восстановлено из резервной копии «${file.name}»: карт — ${restored.restoredMaps}, новых пространств — ${restored.restoredWorkspaces}.`;
            continue;
          }
        }
        const bundle = await importFileMutation.mutateAsync({
          file,
          workspaceId: targetWorkspaceId,
        });
        lastId = bundle.document.id;
      }

      if (restoredBackupSummary) {
        setStatusMsg(restoredBackupSummary);
      } else if (lastId) {
        if (migrationImportPendingRef.current) {
          migrationImportPendingRef.current = false;
          startOnboardingTrack(ARCHIVE_MIGRATION_TRACK_ID, { resetTrackSteps: true });
        }
        onOpenMap(lastId);
      }
    } catch (err) {
      migrationImportPendingRef.current = false;
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка импорта файла');
    }
  };

  const handleExportWorkspaceBackup = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setExportingBackup(true);
    try {
      const { bytes, fileName, mapCount, workspaceCount } = await buildWorkspaceBackupArchive({
        workspaceId: activeWorkspaceId,
      });
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      triggerFileDownload(new Blob([copy], { type: 'application/zip' }), fileName);
      setStatusMsg(
        `Резервная копия «${fileName}» сохранена (карт: ${mapCount}, пространств: ${workspaceCount}).`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось создать резервную копию');
    } finally {
      setExportingBackup(false);
    }
  };

  const handleOpenSample = async (sample: BundledSample) => {
    setErrorMsg(null);
    setLoadingSample(sample.fileName);
    try {
      const resp = await fetch(sample.url);
      if (!resp.ok) throw new Error(`Не удалось загрузить ${sample.fileName}`);
      const buffer = await resp.arrayBuffer();
      const bundle = importImxArchive(buffer, sample.fileName);
      bundle.document.meta.workspaceId = targetWorkspaceId;
      await mapRepository.saveMap(bundle.document, bundle.assetBlobs);
      queryClient.setQueryData(mapQueryKeys.detail(bundle.document.id), {
        document: bundle.document,
        assetBlobs: bundle.assetBlobs,
      });
      await queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
      onOpenMap(bundle.document.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка открытия примера');
    } finally {
      setLoadingSample(null);
    }
  };

  const handleCreateBlankMap = async () => {
    const isVeryFirstVisit =
      !isLoading &&
      maps.length === 0 &&
      !onboarding.firstBlankMapQuestOffered &&
      !onboarding.completedTrackIds.includes(CORE_BASICS_TRACK_ID);
    if (isVeryFirstVisit) {
      markFirstBlankMapQuestOffered();
      startOnboardingTrack(CORE_BASICS_TRACK_ID, { resetTrackSteps: true });
    }
    const doc = await createMapMutation.mutateAsync({
      withStarterBranches: false,
      workspaceId: targetWorkspaceId,
    });
    onOpenMap(doc.id);
  };

  const handleStartInteractivePractice = async () => {
    markFirstBlankMapQuestOffered();
    startOnboardingTrack(CORE_BASICS_TRACK_ID, { resetTrackSteps: true });
    const doc = await createMapMutation.mutateAsync({
      title: 'Моя первая живая карта',
      withStarterBranches: false,
      workspaceId: targetWorkspaceId,
    });
    onOpenMap(doc.id);
  };

  const handleCreateFastCapture = async () => {
    const doc = await createMapMutation.mutateAsync({
      title: 'Набросок идей',
      withStarterBranches: false,
      initialViewMode: 'capture',
      workspaceId: targetWorkspaceId,
    });
    onOpenMap(doc.id);
  };

  const handleCreateStarterMap = async () => {
    const doc = await createMapMutation.mutateAsync({
      withStarterBranches: true,
      workspaceId: targetWorkspaceId,
    });
    onOpenMap(doc.id);
  };

  const submitWorkspaceCreation = async () => {
    const cleaned = wsDraftRef.current.name.trim();
    if (!cleaned || createWorkspaceMutation.isPending) return;
    const created = await createWorkspaceMutation.mutateAsync({
      name: cleaned,
      icon: wsDraftRef.current.icon,
      color: wsDraftRef.current.color,
    });
    setNewWsName('');
    setCreatingWorkspace(false);
    selectWorkspace(created.id);
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitWorkspaceCreation();
  };

  useEffect(() => {
    if (!creatingWorkspace) return;
    const onPointerDownCapture = (ev: PointerEvent) => {
      if (ev.target instanceof Node && wsCreateCardRef.current?.contains(ev.target)) {
        return;
      }
      if (wsDraftRef.current.name.trim()) {
        void submitWorkspaceCreation();
      } else {
        setCreatingWorkspace(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDownCapture, true);
    return () => window.removeEventListener('pointerdown', onPointerDownCapture, true);
  }, [creatingWorkspace]);

  const renderCardMenu = (m: (typeof maps)[number]) => {
    const isMenuOpen = openMenuMapId === m.id;
    const currentWsId = m.workspaceId ?? DEFAULT_WORKSPACE_ID;

    return (
      <div
        className="map-card-menu-wrap"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className={`map-card-menu-btn ${isMenuOpen ? 'active' : ''}`}
          aria-label={`Действия для карты ${m.title}`}
          aria-expanded={isMenuOpen}
          title="Действия и сведения"
          onClick={() => setOpenMenuMapId((prev) => (prev === m.id ? null : m.id))}
        >
          <MoreHorizontal size={16} />
        </button>

        {isMenuOpen && (
          <div className="map-card-popover" role="menu">
            <div className="map-card-popover-info">
              <span>{m.nodeCount} узлов</span>
              {m.rootCount > 1 && <span>· {m.rootCount} центра</span>}
              {m.sourceImxVersion && <span>· IMX v{m.sourceImxVersion}</span>}
            </div>

            {workspaces.length > 1 && (
              <div className="map-card-popover-section">
                <div className="map-card-popover-label">Пространство</div>
                {workspaces.map((ws) => {
                  const active = currentWsId === ws.id;
                  return (
                    <button
                      key={ws.id}
                      type="button"
                      role="menuitem"
                      className={`map-card-popover-item ${active ? 'selected' : ''}`}
                      onClick={() => {
                        setOpenMenuMapId(null);
                        if (!active) {
                          void moveMapWorkspaceMutation.mutateAsync({
                            mapId: m.id,
                            workspaceId: ws.id,
                          });
                        }
                      }}
                    >
                      <span>
                        {ws.icon} {ws.name}
                      </span>
                      {active && <Check size={13} />}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="map-card-popover-section">
              <button
                type="button"
                role="menuitem"
                className="map-card-popover-item danger"
                onClick={() => {
                  setOpenMenuMapId(null);
                  void deleteMapMutation.mutateAsync(m.id);
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <Trash2 size={14} />
                  <span>Удалить карту</span>
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="dashboard-shell"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(e) => {
        const nextTarget = e.relatedTarget as Node | null;
        if (!nextTarget || !e.currentTarget.contains(nextTarget)) {
          setDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handleFiles(e.dataTransfer.files);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={importAccept}
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          void handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Подсветка окна при перетаскивании файла */}
      {dragging && (
        <div className="dashboard-drop-overlay" aria-live="polite">
          <div className="dashboard-drop-card">
            <FileUp size={32} />
            <div className="dashboard-drop-title">
              Отпустите файл, чтобы импортировать в библиотеку
            </div>
            <div className="dashboard-drop-sub">
              Поддерживаются <code>.imx</code>, <code>.omx</code>, <code>.mmap</code>,{' '}
              <code>.mytx</code> и резервные копии <code>.mindmapix.zip</code>
            </div>
          </div>
        </div>
      )}

      <div className="dashboard-layout">
        {/* ================= ЛЕВАЯ БОКОВАЯ ПАНЕЛЬ ================= */}
        <aside className="dashboard-sidebar" aria-label="Навигация и пространства">
          <div className="dash-sidebar-header">
            <div className="dash-brand">
              <MindMapixBrandMark size={34} />
              <div style={{ minWidth: 0 }}>
                <h1 className="brand-title">mindmapix</h1>
                <div className="brand-tag">Local-first · P2P</div>
              </div>
            </div>

            <div className="dash-utility-icons">
              <button
                type="button"
                className="dash-icon-btn"
                onClick={() => toggleUiDarkAppearance()}
                title={uiIsDark ? 'Включить светлую тему' : 'Включить тёмную тему'}
                aria-label="Переключить тему интерфейса"
              >
                {uiIsDark ? <Sun size={16} color="#fbbf24" /> : <Moon size={16} />}
              </button>
              <button
                type="button"
                className="dash-icon-btn"
                onClick={() => setSettingsOpen(true)}
                title="Настройки приложения"
                aria-label="Настройки приложения"
              >
                <Settings size={16} />
              </button>
            </div>
          </div>

          <div className="dash-sidebar-section">
            <div className="dash-section-heading">
              <span>Пространства</span>
              <button
                type="button"
                className="dash-section-add"
                title="Создать новое пространство"
                onClick={() => setCreatingWorkspace((v) => !v)}
              >
                <FolderPlus size={14} />
              </button>
            </div>

            <nav className="dash-ws-nav" aria-label="Пространства (Workspaces)">
              <button
                type="button"
                className={`dash-ws-item ${activeWorkspaceId === 'all' ? 'active' : ''}`}
                onClick={() => selectWorkspace('all')}
              >
                <Globe size={15} className="dash-ws-icon-svg" />
                <span className="dash-ws-name">Все карты</span>
                <span className="dash-ws-count">{maps.length}</span>
              </button>

              {workspaces.map((ws) => {
                const isActive = activeWorkspaceId === ws.id;
                const count = mapCountByWorkspace.get(ws.id) ?? 0;
                return (
                  <div
                    key={ws.id}
                    className={`dash-ws-item-wrap ${isActive ? 'active' : ''}`}
                  >
                    <button
                      type="button"
                      className={`dash-ws-item ${isActive ? 'active' : ''}`}
                      onClick={() => selectWorkspace(ws.id)}
                    >
                      <span
                        className="workspace-color-dot"
                        style={{ background: ws.color }}
                      />
                      <span className="dash-ws-emoji">{ws.icon}</span>
                      <span className="dash-ws-name">{ws.name}</span>
                      <span className="dash-ws-count">{count}</span>
                    </button>
                    {ws.id !== DEFAULT_WORKSPACE_ID && (
                      <button
                        type="button"
                        className="dash-ws-del"
                        title="Удалить пространство (карты перейдут в основное)"
                        onClick={() => {
                          if (activeWorkspaceId === ws.id) selectWorkspace('all');
                          void deleteWorkspaceMutation.mutateAsync(ws.id);
                        }}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                );
              })}

              {!creatingWorkspace && (
                <button
                  type="button"
                  className="dash-ws-create-trigger"
                  onClick={() => setCreatingWorkspace(true)}
                >
                  <Plus size={14} />
                  <span>Новое пространство</span>
                </button>
              )}
            </nav>

            {creatingWorkspace && (
              <form
                ref={wsCreateCardRef}
                className="dash-ws-create-card"
                onSubmit={(e) => void handleCreateWorkspace(e)}
              >
                <input
                  type="text"
                  className="input-control"
                  style={{ height: 32, fontSize: 12.5 }}
                  placeholder="Название (Работа, Идеи)…"
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setNewWsName('');
                      setCreatingWorkspace(false);
                    }
                  }}
                  autoFocus
                />
                <div className="dash-ws-picker-row">
                  {WORKSPACE_ICONS.map((ic) => (
                    <button
                      key={ic}
                      type="button"
                      className={`dash-ws-emoji-btn ${newWsIcon === ic ? 'active' : ''}`}
                      onClick={() => setNewWsIcon(ic)}
                    >
                      {ic}
                    </button>
                  ))}
                </div>
                <div className="dash-ws-picker-row" style={{ justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {WORKSPACE_COLORS.map((col) => (
                      <button
                        key={col}
                        type="button"
                        aria-label={`Цвет ${col}`}
                        className="dash-ws-color-btn"
                        style={{
                          background: col,
                          outline:
                            newWsColor === col ? '2px solid var(--text-primary)' : 'none',
                          outlineOffset: 2,
                        }}
                        onClick={() => setNewWsColor(col)}
                      />
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ height: 28, padding: '0 8px', fontSize: 12 }}
                      onClick={() => setCreatingWorkspace(false)}
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      style={{ height: 28, padding: '0 10px', fontSize: 12 }}
                      disabled={!newWsName.trim() || createWorkspaceMutation.isPending}
                    >
                      Создать
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>

          <div className="dash-sidebar-footer">
            <button
              type="button"
              className="dash-footer-action"
              onClick={() => fileInputRef.current?.click()}
              disabled={importFileMutation.isPending}
              title="Поддерживаются форматы .imx (v7–11), .omx, .mmap, .mytx и архивы резервных копий .mindmapix.zip"
            >
              <FileUp size={15} />
              <span>Импорт файла…</span>
            </button>

            <button
              type="button"
              className="dash-footer-action"
              disabled={exportingBackup || maps.length === 0}
              onClick={() => void handleExportWorkspaceBackup()}
              title="Сохранить .zip копию текущего пространства или всей библиотеки со вложенными подкартами и файлами"
            >
              <Archive size={15} />
              <span>
                {exportingBackup ? 'Сборка архива…' : 'Скачать резервную копию'}
              </span>
            </button>

            <div className="dash-privacy-note">
              Карты хранятся в этом браузере. Перетащите файл в окно для импорта.
            </div>
          </div>
        </aside>

        {/* ================= ГЛАВНАЯ СЦЕНА ================= */}
        <main className="dashboard-main">
          <header className="dash-main-topbar">
            <div className="dash-workspace-heading">
              {activeWorkspace ? (
                <>
                  <span className="dash-heading-emoji">{activeWorkspace.icon}</span>
                  <h2 className="dash-heading-title">{activeWorkspace.name}</h2>
                </>
              ) : (
                <h2 className="dash-heading-title">Мои карты</h2>
              )}
              <span className="dash-heading-count">{filteredMaps.length}</span>
            </div>

            <div className="dash-topbar-controls">
              {maps.length > 0 && (
                <div className="dash-search-box">
                  <Search size={15} className="dash-search-icon" />
                  <input
                    ref={searchInputRef}
                    type="search"
                    className="dash-search-input"
                    placeholder="Найти карту…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && search) {
                        e.stopPropagation();
                        setSearch('');
                      }
                    }}
                  />
                  {!search && <kbd className="dash-search-kbd">/</kbd>}
                </div>
              )}

              <button
                type="button"
                data-testid="dashboard-comfort-mode-toggle"
                className={`btn comfort-mode-pill ${comfortActive ? 'btn-primary' : ''}`}
                style={{ height: 36, padding: '0 11px', fontSize: 12.5 }}
                onClick={() => toggleComfortErgonomicMode()}
                aria-pressed={comfortActive}
                title="Укрупнить элементы управления и включить текстовые подписи кнопок (удобно детям и старшему поколению 60+)"
              >
                <Eye size={15} />
                <span>👓 Крупный режим</span>
              </button>

              <button
                type="button"
                className="btn"
                style={{ height: 36, padding: '0 12px', fontSize: 13 }}
                onClick={() => fileInputRef.current?.click()}
                disabled={importFileMutation.isPending}
                title="Открыть файл .imx, .omx, .mmap, .mytx или восстановить бэкап .mindmapix.zip"
              >
                <FileUp size={15} />
                <span>Импорт</span>
              </button>

              <button
                type="button"
                className={`btn ${starterOpen ? 'dash-shelf-toggle-active' : ''}`}
                style={{ height: 36, padding: '0 12px', fontSize: 13 }}
                onClick={() => setStarterManualOpen(!starterOpen)}
                aria-expanded={starterOpen}
                title={
                  starterOpen
                    ? 'Скрыть шаблоны, гайды и примеры'
                    : 'Открыть жизненные гайды, шаблоны и примеры'
                }
              >
                <Sparkles size={15} />
                <span>Шаблоны и гайды</span>
              </button>

              <button
                type="button"
                className="btn btn-primary"
                style={{ height: 36, padding: '0 15px', fontSize: 13.5 }}
                disabled={createMapMutation.isPending}
                onClick={() => void handleCreateBlankMap()}
              >
                <Plus size={17} />
                <span>Новая карта</span>
              </button>
            </div>
          </header>

          {errorMsg && (
            <div className="dash-alert dash-alert-error">
              <span>{errorMsg}</span>
              <button
                type="button"
                className="dash-icon-btn"
                onClick={() => setErrorMsg(null)}
                aria-label="Закрыть сообщение об ошибке"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {statusMsg && (
            <div className="dash-alert dash-alert-ok">
              <span>{statusMsg}</span>
              <button
                type="button"
                className="dash-icon-btn"
                onClick={() => setStatusMsg(null)}
                aria-label="Закрыть уведомление"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Спокойная полоса первого входа (без блокирующих модалок): выбор комфортного ритма + живая практика за 60 сек */}
          {!isLoading &&
            maps.length === 0 &&
            !onboarding.welcomeBannerDismissed &&
            !onboarding.completedTrackIds.includes(CORE_BASICS_TRACK_ID) && (
              <section
                className="dash-welcome-strip"
                data-testid="dashboard-welcome-onboarding-strip"
                aria-label="Быстрый старт и настройка комфорта"
              >
                <div className="dash-welcome-copy">
                  <div className="dash-welcome-title">
                    🌱 Добро пожаловать в живой сад мыслей (без аккаунтов и облаков)
                  </div>
                  <div className="dash-welcome-desc">
                    Выберите удобный масштаб экрана или пройдите 5 базовых движений руками на своей
                    первой карте за одну минуту.
                  </div>
                </div>

                <div className="dash-welcome-actions">
                  <button
                    type="button"
                    data-testid="welcome-comfort-toggle-btn"
                    className={`btn ${comfortActive ? 'btn-primary' : ''}`}
                    style={{ height: 34, padding: '0 11px', fontSize: 12.5 }}
                    onClick={() => toggleComfortErgonomicMode()}
                  >
                    <Eye size={14} />
                    <span>
                      {comfortActive
                        ? '👓 Крупный режим включён'
                        : '👓 Крупно и просто (детям и 60+)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="welcome-migration-import-btn"
                    className="btn"
                    style={{ height: 34, padding: '0 11px', fontSize: 12.5 }}
                    onClick={() => {
                      migrationImportPendingRef.current = true;
                      fileInputRef.current?.click();
                    }}
                    title="Импортировать архивы iMindMap (.imx), MindManager (.mmap) или ThinkIt (.mytx) с коротким туром адаптации"
                  >
                    <FileUp size={14} />
                    <span>Перевезти архив (.imx / .mmap)</span>
                  </button>

                  <button
                    type="button"
                    data-testid="welcome-start-practice-btn"
                    className="btn btn-primary"
                    style={{ height: 34, padding: '0 14px', fontSize: 13 }}
                    disabled={createMapMutation.isPending}
                    onClick={() => void handleStartInteractivePractice()}
                  >
                    <GraduationCap size={15} />
                    <span>Живая практика за 60 сек</span>
                  </button>

                  <button
                    type="button"
                    data-testid="welcome-dismiss-btn"
                    className="dash-icon-btn"
                    onClick={() => dismissOnboardingWelcomeBanner()}
                    title="Скрыть приветственную полосу"
                    aria-label="Скрыть приветственную полосу"
                  >
                    <X size={14} />
                  </button>
                </div>
              </section>
            )}

          {/* Сворачиваемая галерея: по умолчанию открыта только при первом визите, а при наличии карт вызывается по кнопке «Шаблоны» */}
          {starterOpen && (
            <section className="dash-starter-shelf" aria-label="Шаблоны и примеры">
              <div className="dash-starter-header">
                <div className="dash-starter-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={starterTab === 'templates'}
                    className={`dash-starter-tab ${starterTab === 'templates' ? 'active' : ''}`}
                    onClick={() => setStarterTab('templates')}
                  >
                    Создать по шаблону и гайду ({pluginTemplates.length + 2})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={starterTab === 'examples'}
                    className={`dash-starter-tab ${starterTab === 'examples' ? 'active' : ''}`}
                    onClick={() => setStarterTab('examples')}
                  >
                    Открыть пример ({BUNDLED_IMX_SAMPLES.length + 1})
                  </button>
                </div>

                {maps.length > 0 && (
                  <button
                    type="button"
                    className="dash-shelf-collapse-btn"
                    onClick={() => setStarterManualOpen(false)}
                    title="Скрыть галерею шаблонов"
                  >
                    <span>Скрыть</span>
                    <ChevronUp size={14} />
                  </button>
                )}
              </div>

              {starterTab === 'templates' ? (
                <>
                  {pluginTemplates.length > 0 && (
                    <div
                      className="guide-category-chip-bar"
                      role="group"
                      aria-label="Фильтр гайдов по жизненным задачам"
                      style={{ marginBottom: 10 }}
                    >
                      {GUIDE_CATEGORY_CHIPS.map((chip) => (
                        <button
                          key={chip.id}
                          type="button"
                          data-dashboard-guide-category={chip.id}
                          className={`popup-chip guide-category-chip ${
                            guideCategory === chip.id ? 'active' : ''
                          }`}
                          onClick={() => setGuideCategory(chip.id)}
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="dash-starter-grid">
                    {guideCategory === 'all' && (
                      <>
                        <button
                          type="button"
                          className="dash-starter-card"
                          disabled={createMapMutation.isPending}
                          onClick={() => void handleCreateBlankMap()}
                        >
                          <div
                            className="dash-starter-icon"
                            style={{ background: 'rgba(2, 132, 199, 0.14)', color: '#0284c7' }}
                          >
                            <Plus size={18} />
                          </div>
                          <div className="dash-starter-meta">
                            <div className="dash-starter-title">Чистый холст</div>
                            <div className="dash-starter-desc">Органическая карта с нуля</div>
                          </div>
                          <span className="dash-starter-verb">Создать</span>
                        </button>

                        <button
                          type="button"
                          className="dash-starter-card"
                          disabled={createMapMutation.isPending}
                          onClick={() => void handleCreateFastCapture()}
                        >
                          <div
                            className="dash-starter-icon"
                            style={{ background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b' }}
                          >
                            <Zap size={17} />
                          </div>
                          <div className="dash-starter-meta">
                            <div className="dash-starter-title">Набросать идеи</div>
                            <div className="dash-starter-desc">Быстрый сбор мыслей · Fast Capture</div>
                          </div>
                          <span className="dash-starter-verb">Создать</span>
                        </button>
                      </>
                    )}

                    {filteredPluginTemplates.map((tpl) => {
                      const IconComponent =
                        tpl.icon === 'disc' ? Disc3 : tpl.icon === 'sparkles' ? Sparkles : Compass;
                      const accent = tpl.accentColor ?? '#0284c7';
                      const complexityMeta = formatComplexityBadge(tpl.complexity);
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          data-template-card={tpl.id}
                          className="dash-starter-card"
                          disabled={createMapMutation.isPending}
                          onClick={async () => {
                            const doc = await createMapMutation.mutateAsync({
                              template: tpl.id,
                              initialViewMode: tpl.initialViewMode,
                              workspaceId: targetWorkspaceId,
                            });
                            onOpenMap(doc.id, {
                              openRootGuideInSplit: Boolean(tpl.autoOpenRootAttachmentInSplit),
                            });
                          }}
                        >
                          <div
                            className="dash-starter-icon"
                            style={{
                              background: 'var(--surface-muted)',
                              color: accent,
                              fontSize: tpl.emoji ? 18 : undefined,
                            }}
                          >
                            {tpl.emoji ? (
                              <span aria-hidden="true">{tpl.emoji}</span>
                            ) : (
                              <IconComponent size={17} />
                            )}
                          </div>
                          <div className="dash-starter-meta">
                            <div className="dash-starter-title">{tpl.label}</div>
                            <div className="dash-starter-desc">{tpl.badge}</div>
                            {(tpl.audienceLabel || complexityMeta) && (
                              <div className="dash-starter-subpill">
                                {complexityMeta ? `${complexityMeta.dot} ` : ''}
                                {tpl.audienceLabel ?? complexityMeta?.label}
                              </div>
                            )}
                          </div>
                          <span className="dash-starter-verb">
                            {tpl.autoOpenRootAttachmentInSplit ? 'Гайд →' : 'Создать'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="dash-starter-grid">
                  <button
                    type="button"
                    className="dash-starter-card"
                    disabled={createMapMutation.isPending}
                    onClick={() => void handleCreateStarterMap()}
                  >
                    <div
                      className="dash-starter-icon"
                      style={{ background: 'rgba(16, 185, 129, 0.14)', color: '#10b981' }}
                    >
                      <Sparkles size={17} />
                    </div>
                    <div className="dash-starter-meta">
                      <div className="dash-starter-title">Стартовый пример</div>
                      <div className="dash-starter-desc">Простая карта с готовыми ветками</div>
                    </div>
                    <span className="dash-starter-verb">Открыть</span>
                  </button>

                  {BUNDLED_IMX_SAMPLES.map((sample) => (
                    <button
                      key={sample.fileName}
                      type="button"
                      className="dash-starter-card"
                      disabled={loadingSample !== null}
                      onClick={() => void handleOpenSample(sample)}
                    >
                      <div
                        className="dash-starter-icon"
                        style={{ background: 'var(--surface-muted)', color: 'var(--accent)' }}
                      >
                        <Network size={17} />
                      </div>
                      <div className="dash-starter-meta">
                        <div className="dash-starter-title">
                          {loadingSample === sample.fileName ? 'Открытие…' : sample.label}
                        </div>
                        <div className="dash-starter-desc">{sample.subtitle}</div>
                      </div>
                      <span className="dash-starter-verb">Открыть</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Панель сортировки и переключения вида — сразу над карточками пользователя */}
          {maps.length > 0 && (
            <div className="dash-library-bar">
              <div className="dash-library-label">
                {search.trim()
                  ? `Найдено: ${filteredMaps.length}`
                  : 'Недавние карты'}
              </div>

              <div className="dash-library-controls">
                <select
                  aria-label="Сортировка карт"
                  className="dash-sort-select"
                  value={librarySort}
                  onChange={(e) => setLibrarySort(e.target.value as LibrarySort)}
                >
                  <option value="recent">По дате изменения</option>
                  <option value="title">По названию</option>
                  <option value="nodes">По размеру карты</option>
                </select>

                <div className="dash-view-switch" role="group" aria-label="Вид библиотеки">
                  <button
                    type="button"
                    className={`dash-view-btn ${libraryLayout === 'grid' ? 'active' : ''}`}
                    onClick={() => changeLibraryLayout('grid')}
                    title="Карточки с обложкой"
                    aria-pressed={libraryLayout === 'grid'}
                  >
                    <LayoutGrid size={15} />
                  </button>
                  <button
                    type="button"
                    className={`dash-view-btn ${libraryLayout === 'list' ? 'active' : ''}`}
                    onClick={() => changeLibraryLayout('list')}
                    title="Компактный список"
                    aria-pressed={libraryLayout === 'list'}
                  >
                    <List size={15} />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Контент: первый визит vs повторный визит */}
          {isLoading ? (
            <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
              Загрузка локальной библиотеки…
            </div>
          ) : filteredMaps.length === 0 ? (
            <div className="dashboard-empty-card">
              <div className="dash-empty-icon">
                <Network size={24} />
              </div>
              <div style={{ fontSize: 17, fontWeight: 650, marginBottom: 6 }}>
                {search.trim()
                  ? 'По запросу ничего не найдено'
                  : maps.length === 0
                    ? 'Добро пожаловать в mindmapix'
                    : 'В этом пространстве пока нет карт'}
              </div>
              <div
                style={{
                  fontSize: 13.5,
                  color: 'var(--text-secondary)',
                  maxWidth: 460,
                  margin: '0 auto 20px',
                  lineHeight: 1.5,
                }}
              >
                {search.trim()
                  ? 'Проверьте запрос или переключитесь на «Все карты» в панели слева.'
                  : 'Карты хранятся прямо в этом браузере без отправки на сервер. Начните с чистого листа, готового примера или своего файла.'}
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
                {search.trim() ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setSearch('')}
                  >
                    Сбросить поиск
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleCreateBlankMap()}
                    >
                      <Plus size={16} />
                      <span>Создать карту</span>
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setStarterManualOpen(true);
                        setStarterTab('examples');
                        void handleOpenSample(BUNDLED_IMX_SAMPLES[0]!);
                      }}
                    >
                      <Sparkles size={16} />
                      <span>Открыть пример</span>
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <FileUp size={16} />
                      <span>Импортировать файл</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : libraryLayout === 'grid' ? (
            <div className="maps-grid">
              {filteredMaps.map((m) => (
                <article
                  key={m.id}
                  className="map-card"
                  onClick={() => onOpenMap(m.id)}
                >
                  <div
                    className="map-card-preview"
                    dangerouslySetInnerHTML={{
                      __html: m.previewSvg ?? '',
                    }}
                  />
                  <div className="map-card-body">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <h3 className="map-card-title">{m.title}</h3>
                      <div className="map-card-subline">
                        <span className="map-card-date">
                          {new Date(m.updatedAt).toLocaleString('ru-RU', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {m.parentMapId && (
                          <span className="dash-quiet-tag">
                            <CornerDownRight size={10} /> Подкарта
                          </span>
                        )}
                        {(m.rootSourceMapIds?.length ?? 0) > 0 && (
                          <span
                            className="dash-quiet-tag"
                            title="Питающие корни из других интеллектуальных пространств"
                          >
                            Корни: {m.rootSourceMapIds!.length}
                          </span>
                        )}
                        {(m.sproutedMapIds?.length ?? 0) > 0 && (
                          <span
                            className="dash-quiet-tag"
                            title="Отпочкованные пространства-ростки из Горизонта этой карты"
                          >
                            Ростки: {m.sproutedMapIds!.length}
                          </span>
                        )}
                      </div>
                      {m.activeFocusLabel && (
                        <div
                          style={{
                            fontSize: 11,
                            color: 'var(--text-secondary)',
                            marginTop: 3,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={`Цель: ${m.activeFocusLabel}`}
                        >
                          ✧ {m.activeFocusLabel}
                        </div>
                      )}
                    </div>

                    {renderCardMenu(m)}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="maps-list-table" role="list">
              {filteredMaps.map((m) => (
                <div
                  key={m.id}
                  role="listitem"
                  className="maps-list-row"
                  onClick={() => onOpenMap(m.id)}
                >
                  <div
                    className="maps-list-thumb"
                    dangerouslySetInnerHTML={{ __html: m.previewSvg ?? '' }}
                  />
                  <div className="maps-list-main">
                    <div className="maps-list-title">{m.title}</div>
                    {(m.parentMapId ||
                      m.activeFocusLabel ||
                      (m.rootSourceMapIds?.length ?? 0) > 0 ||
                      (m.sproutedMapIds?.length ?? 0) > 0) && (
                      <div className="maps-list-sub" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {m.parentMapId && (
                          <span className="dash-quiet-tag">
                            <CornerDownRight size={10} /> Подкарта
                          </span>
                        )}
                        {m.activeFocusLabel && (
                          <span className="dash-quiet-tag" title={`Цель: ${m.activeFocusLabel}`}>
                            ✧ {m.activeFocusLabel}
                          </span>
                        )}
                        {(m.rootSourceMapIds?.length ?? 0) > 0 && (
                          <span className="dash-quiet-tag">
                            Корни: {m.rootSourceMapIds!.length}
                          </span>
                        )}
                        {(m.sproutedMapIds?.length ?? 0) > 0 && (
                          <span className="dash-quiet-tag">
                            Ростки: {m.sproutedMapIds!.length}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <span className="maps-list-date">
                    {new Date(m.updatedAt).toLocaleString('ru-RU', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>

                  {renderCardMenu(m)}
                </div>
              ))}
            </div>
          )}
        </main>
      </div>

      <AppSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
};
