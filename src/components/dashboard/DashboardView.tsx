import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  Compass,
  CornerDownRight,
  Disc3,
  FileUp,
  FolderKanban,
  FolderPlus,
  Moon,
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
import React, { useMemo, useRef, useState } from 'react';
import { DEFAULT_WORKSPACE_ID } from '../../core/model/types';
import {
  useRegisteredTemplates,
  useSupportedImportAccept,
} from '../../core/plugins/registry';
import {
  toggleUiDarkAppearance,
  useResolvedUiDark,
} from '../../core/store/appSettingsStore';
import { AppSettingsModal } from '../settings/AppSettingsModal';
import productLaunchImxUrl from '../../../fixtures/imx/Product_Launch_v11.imx?url';
import systemArchImxUrl from '../../../fixtures/imx/System_Architecture_MultiMap_v10.imx?url';
import researchNotesImxUrl from '../../../fixtures/imx/Research_Notes_v7.imx?url';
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

const ACTIVE_WORKSPACE_STORAGE_KEY = 'mindmapix-active-workspace-v1';
const WORKSPACE_ICONS = ['📁', '🚀', '🧠', '💼', '🎓', '🏡', '🎨', '⚡'];
const WORKSPACE_COLORS = ['#0284c7', '#7c3aed', '#059669', '#ea580c', '#db2777', '#0f766e'];

interface BundledSample {
  label: string;
  fileName: string;
  badge: string;
  url: string;
}

const BUNDLED_IMX_SAMPLES: BundledSample[] = [
  {
    label: 'Open-Source Product Launch',
    fileName: 'Product_Launch_v11.imx',
    badge: 'v11 · Box + Tasks',
    url: productLaunchImxUrl,
  },
  {
    label: 'System Architecture (MultiMaps)',
    fileName: 'System_Architecture_MultiMap_v10.imx',
    badge: 'v10 · 2 центра + 6 PNG',
    url: systemArchImxUrl,
  },
  {
    label: 'Cognitive Systems Research',
    fileName: 'Research_Notes_v7.imx',
    badge: 'v7 · Заметки + Точки Безье',
    url: researchNotesImxUrl,
  },
];

interface DashboardViewProps {
  onOpenMap: (mapId: string) => void;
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
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsIcon, setNewWsIcon] = useState('🚀');
  const [newWsColor, setNewWsColor] = useState('#7c3aed');

  const [search, setSearch] = useState('');
  const [dragging, setDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [loadingSample, setLoadingSample] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const uiIsDark = useResolvedUiDark();
  const pluginTemplates = useRegisteredTemplates();
  const importAccept = useSupportedImportAccept();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const targetWorkspaceId =
    activeWorkspaceId !== 'all' && workspaces.some((w) => w.id === activeWorkspaceId)
      ? activeWorkspaceId
      : DEFAULT_WORKSPACE_ID;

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
    return maps.filter((m) => {
      const wsId = m.workspaceId ?? DEFAULT_WORKSPACE_ID;
      if (activeWorkspaceId !== 'all' && wsId !== activeWorkspaceId) return false;
      if (q && !m.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [maps, search, activeWorkspaceId]);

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
            restoredBackupSummary = `Восстановлено из бэкапа «${file.name}»: карт — ${restored.restoredMaps}, новых пространств — ${restored.restoredWorkspaces}.`;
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
        onOpenMap(lastId);
      }
    } catch (err) {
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
        `Бэкап «${fileName}» создан (карт с подкартами: ${mapCount}, пространств: ${workspaceCount}).`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось создать бэкап');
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
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка открытия эталонной карты');
    } finally {
      setLoadingSample(null);
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    const created = await createWorkspaceMutation.mutateAsync({
      name: newWsName.trim(),
      icon: newWsIcon,
      color: newWsColor,
    });
    setNewWsName('');
    setCreatingWorkspace(false);
    selectWorkspace(created.id);
  };

  return (
    <div
      className="dashboard-shell"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handleFiles(e.dataTransfer.files);
      }}
    >
      <div className="dashboard-container">
        <header className="dashboard-header">
          <div className="brand-block">
            <div className="brand-mark">
              <Network size={24} />
            </div>
            <div>
              <h1 className="brand-title">mindmapix</h1>
              <p className="brand-subtitle">
                Local-first редактор органических интеллект-карт с поддержкой архивов .imx (v7–11) и P2P E2EE
              </p>
            </div>
          </div>

          <div className="dashboard-actions">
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

            <button
              type="button"
              className="btn"
              onClick={() => toggleUiDarkAppearance()}
              title={uiIsDark ? 'Переключить на светлую тему' : 'Переключить на тёмную тему'}
              aria-label="Переключить тёмную тему"
            >
              {uiIsDark ? <Sun size={16} color="#fbbf24" /> : <Moon size={16} />}
              <span>{uiIsDark ? 'Светлая' : 'Тёмная'}</span>
            </button>

            <button
              type="button"
              className="btn"
              onClick={() => setSettingsOpen(true)}
              title="Настройки приложения"
            >
              <Settings size={16} />
              <span>Настройки</span>
            </button>

            <button
              type="button"
              className="btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={importFileMutation.isPending}
            >
              <FileUp size={16} />
              <span>Импорт карт</span>
            </button>

            <button
              type="button"
              className="btn"
              disabled={createMapMutation.isPending}
              onClick={async () => {
                const doc = await createMapMutation.mutateAsync({
                  title: 'Мозговой штурм',
                  withStarterBranches: false,
                  initialViewMode: 'capture',
                  workspaceId: targetWorkspaceId,
                });
                onOpenMap(doc.id);
              }}
            >
              <Zap size={16} color="#f59e0b" />
              <span>Fast Capture</span>
            </button>

            <button
              type="button"
              className="btn"
              disabled={createMapMutation.isPending}
              onClick={async () => {
                const doc = await createMapMutation.mutateAsync({
                  withStarterBranches: true,
                  workspaceId: targetWorkspaceId,
                });
                onOpenMap(doc.id);
              }}
            >
              <Sparkles size={16} />
              <span>Карта с примером</span>
            </button>

            <button
              type="button"
              className="btn btn-primary"
              disabled={createMapMutation.isPending}
              onClick={async () => {
                const doc = await createMapMutation.mutateAsync({
                  withStarterBranches: false,
                  workspaceId: targetWorkspaceId,
                });
                onOpenMap(doc.id);
              }}
            >
              <Plus size={17} />
              <span>Новая карта</span>
            </button>
          </div>
        </header>

        {errorMsg && (
          <div
            style={{
              background: 'var(--danger-soft)',
              border: '1px solid var(--danger-border)',
              color: 'var(--danger)',
              padding: '10px 14px',
              borderRadius: 'var(--radius-md)',
              marginBottom: 18,
              fontSize: 13.5,
            }}
          >
            {errorMsg}
          </div>
        )}

        {statusMsg && (
          <div
            style={{
              background: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid rgba(16, 185, 129, 0.38)',
              color: 'var(--text-primary)',
              padding: '10px 14px',
              borderRadius: 'var(--radius-md)',
              marginBottom: 18,
              fontSize: 13.5,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <span>{statusMsg}</span>
            <button
              type="button"
              className="icon-btn"
              style={{ height: 24, minWidth: 24, padding: 0 }}
              onClick={() => setStatusMsg(null)}
            >
              <X size={13} />
            </button>
          </div>
        )}

        {/* Drag & Drop баннер */}
        <div className={`dropzone-banner ${dragging ? 'dragging' : ''}`}>
          <div>
            <div style={{ fontWeight: 650, fontSize: 15, marginBottom: 4 }}>
              Перетащите сюда архивы карт (<code>.imx</code>, <code>.mmap</code>, <code>.mytx</code>), проекты <code>.omx</code> или бэкап <code>.mindmapix.zip</code>
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Все данные, заметки и изображения распаковываются локально в браузере (IndexedDB) без
              отправки на сервер.
            </div>
          </div>
          <button
            type="button"
            className="btn"
            onClick={() => fileInputRef.current?.click()}
            style={{ flexShrink: 0 }}
          >
            Выбрать файл…
          </button>
        </div>

        {/* Методологические карты-шаблоны из подключённых плагинов */}
        {pluginTemplates.length > 0 && (
          <section style={{ marginBottom: 22 }}>
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--text-secondary)',
                marginBottom: 10,
              }}
            >
              Методологические карты · Плагины (создание в 1 клик)
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {pluginTemplates.map((tpl) => {
                const IconComponent =
                  tpl.icon === 'disc' ? Disc3 : tpl.icon === 'sparkles' ? Sparkles : Compass;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    className="btn"
                    style={{ height: 36, fontSize: 13 }}
                    disabled={createMapMutation.isPending}
                    onClick={async () => {
                      const doc = await createMapMutation.mutateAsync({
                        template: tpl.id,
                        initialViewMode: tpl.initialViewMode,
                        workspaceId: targetWorkspaceId,
                      });
                      onOpenMap(doc.id);
                    }}
                  >
                    <IconComponent size={15} color={tpl.accentColor ?? 'var(--accent)'} />
                    <span>{tpl.label}</span>
                    <span className="badge">{tpl.badge}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Быстрый запуск эталонного корпуса .imx */}
        <section style={{ marginBottom: 30 }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              color: 'var(--text-secondary)',
              marginBottom: 10,
            }}
          >
            Эталонные карты .imx (открытие в 1 клик)
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {BUNDLED_IMX_SAMPLES.map((s) => (
              <button
                key={s.fileName}
                type="button"
                className="btn"
                style={{ height: 34, fontSize: 12.5 }}
                disabled={loadingSample !== null}
                onClick={() => void handleOpenSample(s)}
              >
                <span>{loadingSample === s.fileName ? 'Загрузка…' : s.label}</span>
                <span className="badge">{s.badge}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Пространства (Workspaces) */}
        <section className="workspaces-bar" aria-label="Пространства (Workspaces)">
          <div className="workspaces-pills">
            <button
              type="button"
              className={`workspace-pill ${activeWorkspaceId === 'all' ? 'active' : ''}`}
              onClick={() => selectWorkspace('all')}
            >
              <span>🌐</span>
              <span>Все карты</span>
              <span className="workspace-pill-count">{maps.length}</span>
            </button>

            {workspaces.map((ws) => (
              <div
                key={ws.id}
                className={`workspace-pill ${activeWorkspaceId === ws.id ? 'active' : ''}`}
                style={{
                  borderColor: activeWorkspaceId === ws.id ? ws.color : undefined,
                }}
              >
                <button
                  type="button"
                  className="workspace-pill-main"
                  onClick={() => selectWorkspace(ws.id)}
                >
                  <span
                    className="workspace-color-dot"
                    style={{ background: ws.color }}
                  />
                  <span>{ws.icon}</span>
                  <span>{ws.name}</span>
                  <span className="workspace-pill-count">
                    {mapCountByWorkspace.get(ws.id) ?? 0}
                  </span>
                </button>
                {ws.id !== DEFAULT_WORKSPACE_ID && (
                  <button
                    type="button"
                    className="workspace-pill-del"
                    title="Удалить пространство (карты перейдут в основное)"
                    onClick={() => {
                      if (activeWorkspaceId === ws.id) selectWorkspace('all');
                      void deleteWorkspaceMutation.mutateAsync(ws.id);
                    }}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            ))}

            <button
              type="button"
              className="btn"
              style={{ height: 32, padding: '0 11px', fontSize: 12.5, borderRadius: 999 }}
              onClick={() => setCreatingWorkspace((v) => !v)}
            >
              <FolderPlus size={14} />
              <span>Новое пространство</span>
            </button>

            <button
              type="button"
              className="btn"
              style={{ height: 32, padding: '0 11px', fontSize: 12.5, borderRadius: 999 }}
              disabled={exportingBackup || maps.length === 0}
              onClick={() => void handleExportWorkspaceBackup()}
              title="Скачать единый .zip бэкап текущего пространства (или всей библиотеки) вместе со всеми вложенными подкартами и файлами"
            >
              <Archive size={14} />
              <span>
                {exportingBackup
                  ? 'Сборка бэкапа…'
                  : activeWorkspaceId === 'all'
                    ? 'Бэкап библиотеки (.zip)'
                    : 'Бэкап пространства (.zip)'}
              </span>
            </button>
          </div>

          {creatingWorkspace && (
            <form className="workspace-create-form" onSubmit={(e) => void handleCreateWorkspace(e)}>
              <input
                type="text"
                className="input-control"
                style={{ flex: 1, minWidth: 180, height: 32 }}
                placeholder="Название пространства (например: Работа, Учёба)…"
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                autoFocus
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                {WORKSPACE_ICONS.map((ic) => (
                  <button
                    key={ic}
                    type="button"
                    className={`icon-btn ${newWsIcon === ic ? 'active' : ''}`}
                    style={{ height: 28, minWidth: 28, padding: 0, fontSize: 14 }}
                    onClick={() => setNewWsIcon(ic)}
                  >
                    {ic}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                {WORKSPACE_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    aria-label={`Цвет ${col}`}
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: '50%',
                      border:
                        newWsColor === col
                          ? '2px solid var(--text-primary)'
                          : '1px solid transparent',
                      background: col,
                      cursor: 'pointer',
                    }}
                    onClick={() => setNewWsColor(col)}
                  />
                ))}
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ height: 32, padding: '0 12px', fontSize: 12.5 }}
                disabled={!newWsName.trim() || createWorkspaceMutation.isPending}
              >
                Создать
              </button>
            </form>
          )}
        </section>

        {/* Поиск и сетка сохранённых карт */}
        <div className="search-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 650 }}>
            <FolderKanban size={18} color="var(--accent)" />
            <span>
              {activeWorkspaceId === 'all'
                ? `Мои карты (${filteredMaps.length})`
                : `${workspaces.find((w) => w.id === activeWorkspaceId)?.name ?? 'Пространство'} (${filteredMaps.length})`}
            </span>
          </div>

          <div className="search-input-wrap">
            <Search size={15} />
            <input
              type="search"
              className="search-input"
              placeholder="Поиск по названию карты…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {isLoading ? (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)' }}>
            Загрузка локальной библиотеки…
          </div>
        ) : filteredMaps.length === 0 ? (
          <div className="dashboard-empty-card">
            <div style={{ fontSize: 16, fontWeight: 650, marginBottom: 6 }}>
              {maps.length === 0 ? 'Библиотека пока пуста' : 'В этом пространстве пока нет карт'}
            </div>
            <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginBottom: 18 }}>
              Создайте новую интеллект-карту с нуля, откройте демонстрационный шаблон или
              импортируйте файл <code>.imx</code> / <code>.mmap</code> / <code>.mytx</code>.
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                const doc = await createMapMutation.mutateAsync({
                  withStarterBranches: true,
                  workspaceId: targetWorkspaceId,
                });
                onOpenMap(doc.id);
              }}
            >
              <Sparkles size={16} />
              <span>Создать первую карту</span>
            </button>
          </div>
        ) : (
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
                    <div className="map-card-meta">
                      <span>{m.nodeCount} узлов</span>
                      {m.rootCount > 1 && <span>· {m.rootCount} центра</span>}
                      {m.parentMapId && (
                        <span
                          className="badge"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}
                        >
                          <CornerDownRight size={10} /> Подкарта
                        </span>
                      )}
                      {m.sourceImxVersion && (
                        <span className="badge">.{m.sourceImxVersion}</span>
                      )}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        marginTop: 6,
                      }}
                    >
                      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {new Date(m.updatedAt).toLocaleString('ru-RU', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {workspaces.length > 1 && (
                        <select
                          aria-label={`Пространство для карты ${m.title}`}
                          className="map-card-ws-select"
                          value={m.workspaceId ?? DEFAULT_WORKSPACE_ID}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            e.stopPropagation();
                            void moveMapWorkspaceMutation.mutateAsync({
                              mapId: m.id,
                              workspaceId: e.target.value,
                            });
                          }}
                        >
                          {workspaces.map((ws) => (
                            <option key={ws.id} value={ws.id}>
                              {ws.icon} {ws.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="icon-btn"
                    title="Удалить карту"
                    onClick={(e) => {
                      e.stopPropagation();
                      void deleteMapMutation.mutateAsync(m.id);
                    }}
                  >
                    <Trash2 size={15} color="var(--text-muted)" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <AppSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
};
