import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Compass,
  Disc3,
  FileUp,
  FolderKanban,
  Moon,
  Network,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  Zap,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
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
import { importImxArchive } from '../../io/imx/imxImporter';
import {
  mapQueryKeys,
  mapsListQueryOptions,
  useCreateMapMutation,
  useDeleteMapMutation,
  useImportMapFileMutation,
} from '../../io/queries/mapQueries';
import { mapRepository } from '../../io/storage/mapRepository';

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
  const createMapMutation = useCreateMapMutation();
  const importFileMutation = useImportMapFileMutation();
  const deleteMapMutation = useDeleteMapMutation();

  const [search, setSearch] = useState('');
  const [dragging, setDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadingSample, setLoadingSample] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const uiIsDark = useResolvedUiDark();
  const pluginTemplates = useRegisteredTemplates();
  const importAccept = useSupportedImportAccept();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredMaps = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return maps;
    return maps.filter((m) => m.title.toLowerCase().includes(q));
  }, [maps, search]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    try {
      let lastId: string | null = null;
      for (const file of Array.from(files)) {
        const bundle = await importFileMutation.mutateAsync(file);
        lastId = bundle.document.id;
      }
      if (lastId) onOpenMap(lastId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка импорта файла');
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
                const doc = await createMapMutation.mutateAsync({ withStarterBranches: true });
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
                const doc = await createMapMutation.mutateAsync({ withStarterBranches: false });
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

        {/* Drag & Drop баннер */}
        <div className={`dropzone-banner ${dragging ? 'dragging' : ''}`}>
          <div>
            <div style={{ fontWeight: 650, fontSize: 15, marginBottom: 4 }}>
              Перетащите сюда архивы карт (<code>.imx</code>, <code>.mmap</code>, <code>.mytx</code>) или проекты <code>.omx</code>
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

        {/* Поиск и сетка сохранённых карт */}
        <div className="search-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 650 }}>
            <FolderKanban size={18} color="var(--accent)" />
            <span>Мои карты ({maps.length})</span>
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
              {maps.length === 0 ? 'Библиотека пока пуста' : 'Ничего не найдено'}
            </div>
            <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginBottom: 18 }}>
              Создайте новую интеллект-карту с нуля, откройте демонстрационный шаблон или
              импортируйте файл <code>.imx</code>.
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                const doc = await createMapMutation.mutateAsync({ withStarterBranches: true });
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
                      {m.sourceImxVersion && (
                        <span className="badge">.imx v{m.sourceImxVersion}</span>
                      )}
                    </div>
                    <div
                      style={{
                        fontSize: 11.5,
                        color: 'var(--text-muted)',
                        marginTop: 4,
                      }}
                    >
                      {new Date(m.updatedAt).toLocaleString('ru-RU', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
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
