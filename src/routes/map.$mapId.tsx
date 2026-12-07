import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createRoute, useNavigate } from '@tanstack/react-router';
import { useStore } from '@tanstack/react-store';
import { Radio, RefreshCw } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CollabSessionManager } from '../collab/collabSession';
import { buildCollabHash, parseCollabHash } from '../collab/crypto';
import type { CustomNetworkSettings } from '../collab/iceConfig';
import { MindMapCanvas } from '../components/canvas/MindMapCanvas';
import { NodeInspector } from '../components/inspector/NodeInspector';
import { OutlineDrawer } from '../components/outline/OutlineDrawer';
import { PresentationOverlay } from '../components/presentation/PresentationOverlay';
import { AppSettingsModal } from '../components/settings/AppSettingsModal';
import { EditorToolbars } from '../components/toolbar/EditorToolbars';
import { FastCaptureView } from '../components/views/FastCaptureView';
import { RadialMapView } from '../components/views/RadialMapView';
import { isDarkBackgroundColor, isDarkThemeId } from '../core/model/palettes';
import { useAppSettings, useResolvedUiDark } from '../core/store/appSettingsStore';
import { createEditorStore } from '../core/store/editorStore';
import { exportDocumentToOpml } from '../io/exporters/opmlExporter';
import { renderHiDpiPngBlob, triggerFileDownload } from '../io/exporters/pngExporter';
import { renderStandaloneSvg } from '../io/exporters/svgExporter';
import { encodeOmxArchive } from '../io/omx/omxCodec';
import {
  mapDetailQueryOptions,
  mapQueryKeys,
  useCreateMapMutation,
  useImportMapFileMutation,
} from '../io/queries/mapQueries';
import { getCachedAssetBytes, mapRepository } from '../io/storage/mapRepository';
import { rootRoute } from './__root';

export interface MapEditorSearch {
  focus?: string;
  panel?: 'style' | 'content';
}

export const mapEditorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/map/$mapId',
  validateSearch: (search: Record<string, unknown>): MapEditorSearch => ({
    focus: typeof search.focus === 'string' ? search.focus : undefined,
    panel: search.panel === 'content' || search.panel === 'style' ? search.panel : undefined,
  }),
  component: MapEditorRoutePage,
});

function sanitizeFileSlug(title: string): string {
  return (
    title
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, '_') || 'mindmap'
  );
}

function MapEditorRoutePage(): React.ReactElement {
  const { mapId } = mapEditorRoute.useParams();
  const search = mapEditorRoute.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: bundle, isLoading } = useQuery(mapDetailQueryOptions(mapId));
  const createMapMutation = useCreateMapMutation();
  const importMapMutation = useImportMapFileMutation();

  const editorRef = useRef(createEditorStore());
  const editor = editorRef.current;

  const collabRef = useRef<CollabSessionManager | null>(null);
  if (!collabRef.current) {
    collabRef.current = new CollabSessionManager({ mapId, editor });
  }
  const collab = collabRef.current;

  const initializedMapIdRef = useRef<string | null>(null);
  const autoJoinedRoomRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<'style' | 'content'>(search.panel ?? 'style');
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const appSettings = useAppSettings();

  const revision = useStore(editor.store, (s) => s.revision);
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const editingNodeId = useStore(editor.store, (s) => s.editingNodeId);
  const viewport = useStore(editor.store, (s) => s.doc.viewport);
  const viewMode = useStore(editor.store, (s) => s.doc.settings.viewMode ?? 'organic');
  const docBgColor = useStore(editor.store, (s) => s.doc.settings.backgroundColor);
  const docThemeId = useStore(editor.store, (s) => s.doc.settings.themeId);
  const uiIsDark = useResolvedUiDark();
  const shellIsDark =
    uiIsDark || isDarkThemeId(docThemeId) || isDarkBackgroundColor(docBgColor);

  const collabStatus = useStore(collab.store, (s) => s.status);
  const syncedInitialDoc = useStore(collab.store, (s) => s.syncedInitialDoc);

  // Очистка P2P-соединения при размонтировании экрана
  useEffect(() => {
    return () => {
      collab.stopSession();
    };
  }, [collab]);

  // Загрузка локального документа в редактор
  useEffect(() => {
    if (!bundle || initializedMapIdRef.current === bundle.document.id) return;
    initializedMapIdRef.current = bundle.document.id;
    editor.loadDocument(bundle.document);

    if (search.focus && bundle.document.nodes[search.focus]) {
      editor.selectNode(search.focus);
    }

    if (bundle.document.viewport.x === 0 && bundle.document.viewport.y === 0) {
      requestAnimationFrame(() => {
        editor.fitToViewport(window.innerWidth, window.innerHeight);
      });
    }
  }, [bundle, editor, search.focus]);

  // Автоподключение к зашифрованной P2P-комнате при наличии #room=...&key=... в URL
  useEffect(() => {
    if (isLoading) return;
    const creds =
      typeof window !== 'undefined' ? parseCollabHash(window.location.hash) : null;
    if (!creds) return;

    const currentCollabState = collab.store.state;
    if (
      currentCollabState.status !== 'idle' &&
      currentCollabState.creds?.roomId === creds.roomId
    ) {
      return;
    }

    autoJoinedRoomRef.current = `${mapId}:${creds.roomId}`;
    void collab.startSession({
      creds,
      hasLocalMap: Boolean(bundle),
      role: 'editor',
    });
  }, [isLoading, bundle, mapId, collab, collabStatus]);

  // Когда гость впервые получил карту по P2P — вписываем её во вьюпорт и обновляем кэш каталога
  useEffect(() => {
    if (!bundle && syncedInitialDoc && initializedMapIdRef.current !== mapId) {
      initializedMapIdRef.current = mapId;
      requestAnimationFrame(() => {
        editor.fitToViewport(window.innerWidth, window.innerHeight);
      });
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
    }
  }, [bundle, syncedInitialDoc, mapId, editor, queryClient]);

  // Трансляция локального выделения, редактирования, вида и камеры в Awareness
  useEffect(() => {
    if (collabStatus === 'idle') return;
    collab.publishLocalAwareness({});
  }, [collab, collabStatus, selectedNodeId, editingNodeId, viewMode, viewport]);

  // Debounced автосохранение (400 мс) в IndexedDB (как для локальных, так и для входящих P2P правок)
  useEffect(() => {
    const canPersist = Boolean(bundle) || syncedInitialDoc;
    if (!canPersist || revision === 0) return;

    editor.setSaveStatus('saving');
    const timer = window.setTimeout(async () => {
      const currentDoc = editor.store.state.doc;
      await mapRepository.saveMap(currentDoc);
      queryClient.setQueryData<{
        document: typeof currentDoc;
        assetBlobs: Record<string, Uint8Array>;
      }>(mapQueryKeys.detail(currentDoc.id), (prev) => ({
        document: currentDoc,
        assetBlobs: prev?.assetBlobs ?? {},
      }));
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
      editor.setSaveStatus('saved');
    }, appSettings.autoSaveDelayMs);

    return () => window.clearTimeout(timer);
  }, [revision, bundle, syncedInitialDoc, editor, queryClient, appSettings.autoSaveDelayMs]);

  const handleStartCollabHosting = useCallback(
    async (net: CustomNetworkSettings) => {
      const creds = await collab.startSession({
        hasLocalMap: true,
        role: 'owner',
        networkSettings: net,
      });
      autoJoinedRoomRef.current = `${mapId}:${creds.roomId}`;
      if (typeof window !== 'undefined') {
        const nextUrl = `${window.location.pathname}${window.location.search}${buildCollabHash(creds)}`;
        window.history.replaceState(null, '', nextUrl);
      }
    },
    [collab, mapId],
  );

  const handleRegenerateCollabLink = useCallback(async () => {
    const creds = await collab.regenerateRoomCredentials();
    autoJoinedRoomRef.current = `${mapId}:${creds.roomId}`;
    if (typeof window !== 'undefined') {
      const nextUrl = `${window.location.pathname}${window.location.search}${buildCollabHash(creds)}`;
      window.history.replaceState(null, '', nextUrl);
    }
  }, [collab, mapId]);

  const handleStopCollabSession = useCallback(() => {
    autoJoinedRoomRef.current = null;
    if (typeof window !== 'undefined' && window.location.hash) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`,
      );
    }
    collab.stopSession();
  }, [collab]);

  const collectAllAssetBlobs = useCallback((): Record<string, Uint8Array> => {
    const currentDoc = editor.store.state.doc;
    const out: Record<string, Uint8Array> = { ...(bundle?.assetBlobs ?? {}) };
    for (const assetId of Object.keys(currentDoc.assets)) {
      const cached = getCachedAssetBytes(currentDoc.id, assetId);
      if (cached) out[assetId] = cached.bytes;
    }
    return out;
  }, [bundle, editor]);

  const handleSaveOmx = useCallback(() => {
    const currentDoc = editor.store.state.doc;
    const omxBytes = encodeOmxArchive(currentDoc, collectAllAssetBlobs());
    const copy = new Uint8Array(omxBytes.byteLength);
    copy.set(omxBytes);
    const blob = new Blob([copy], { type: 'application/octet-stream' });
    triggerFileDownload(blob, `${sanitizeFileSlug(currentDoc.meta.title)}.omx`);
  }, [collectAllAssetBlobs, editor]);

  const handleExportSvg = useCallback(() => {
    const currentDoc = editor.store.state.doc;
    const svg = renderStandaloneSvg(currentDoc, collectAllAssetBlobs());
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    triggerFileDownload(blob, `${sanitizeFileSlug(currentDoc.meta.title)}.svg`);
  }, [collectAllAssetBlobs, editor]);

  const handleExportPng = useCallback(async () => {
    const currentDoc = editor.store.state.doc;
    const pngBlob = await renderHiDpiPngBlob(currentDoc, collectAllAssetBlobs(), 2);
    triggerFileDownload(pngBlob, `${sanitizeFileSlug(currentDoc.meta.title)}.png`);
  }, [collectAllAssetBlobs, editor]);

  const handleExportOpml = useCallback(() => {
    const currentDoc = editor.store.state.doc;
    const opml = exportDocumentToOpml(currentDoc);
    const blob = new Blob([opml], { type: 'text/x-opml;charset=utf-8' });
    triggerFileDownload(blob, `${sanitizeFileSlug(currentDoc.meta.title)}.opml`);
  }, [editor]);

  useEffect(() => {
    const isFormInputFocused = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      return (
        el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable
      );
    };

    const isNodeBusyByRemotePeer = (nodeId: string): boolean => {
      if (collab.store.state.status === 'idle') return false;
      return collab.store.state.peers.some((p) => p.editingNodeId === nodeId);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (presenting) return;
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.code === 'KeyS') {
        e.preventDefault();
        handleSaveOmx();
        return;
      }

      if (mod && e.code === 'KeyO') {
        e.preventDefault();
        fileInputRef.current?.click();
        return;
      }

      if (mod && e.code === 'KeyK') {
        e.preventDefault();
        setOutlineOpen((v) => !v);
        return;
      }

      if (mod && e.code === 'Comma') {
        e.preventDefault();
        setSettingsOpen((v) => !v);
        return;
      }

      if (e.key === 'F5') {
        e.preventDefault();
        const curMode = editor.store.state.doc.settings.viewMode;
        if (curMode === 'radial' || curMode === 'capture') {
          editor.setViewMode('organic');
        }
        setPresenting(true);
        return;
      }

      if (
        isFormInputFocused(e.target) ||
        editor.store.state.editingNodeId ||
        editor.store.state.editingRelId
      ) {
        return;
      }

      if (e.code === 'Space') {
        setSpacePressed(true);
        return;
      }

      if (mod && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) editor.redo();
        else editor.undo();
        return;
      }
      if (mod && e.code === 'KeyY') {
        e.preventDefault();
        editor.redo();
        return;
      }

      if ((mod && e.key === '0') || (!mod && !e.altKey && e.code === 'KeyF')) {
        e.preventDefault();
        editor.fitToViewport(window.innerWidth, window.innerHeight);
        return;
      }

      const selectedId = editor.store.state.selectedNodeId;
      const selectedIds = editor.store.state.selectedNodeIds;
      const selectedRelIds = editor.store.state.selectedRelIds;

      if (e.key === 'Escape') {
        if (selectedIds.length > 1 || selectedRelIds.length > 0) {
          e.preventDefault();
          editor.selectNode(selectedId);
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length > 0 || selectedRelIds.length > 0) {
          e.preventDefault();
          if (selectedRelIds.length > 0) {
            editor.removeRelationships(selectedRelIds);
          }
          if (selectedIds.length > 1) {
            editor.deleteNodes(selectedIds);
          } else if (selectedIds.length === 1) {
            editor.deleteNode(selectedIds[0]!);
          }
        }
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        editor.navigateByArrow('up');
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        editor.navigateByArrow('down');
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        editor.navigateByArrow('left');
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        editor.navigateByArrow('right');
        return;
      }

      if (!selectedId) {
        if (selectedRelIds.length > 0) {
          const primaryRel = editor.store.state.doc.relationships?.find(
            (r) => r.id === selectedRelIds[selectedRelIds.length - 1],
          );
          if (!primaryRel) return;

          if (e.key === 'F2' || (e.key === 'Enter' && !mod)) {
            e.preventDefault();
            editor.startEditingRelationship(primaryRel.id);
            return;
          }
          if (mod && e.code === 'KeyB') {
            e.preventDefault();
            editor.updateRelationshipsStyle(selectedRelIds, {
              bold: !(primaryRel.style?.bold ?? true),
            });
            return;
          }
          if (mod && e.code === 'KeyI') {
            e.preventDefault();
            editor.updateRelationshipsStyle(selectedRelIds, {
              italic: !(primaryRel.style?.italic ?? false),
            });
            return;
          }
          if (mod && e.code === 'BracketRight') {
            e.preventDefault();
            editor.updateRelationshipsStyle(selectedRelIds, {
              fontSize: (primaryRel.style?.fontSize ?? 13) + 1,
            });
            return;
          }
          if (mod && e.code === 'BracketLeft') {
            e.preventDefault();
            editor.updateRelationshipsStyle(selectedRelIds, {
              fontSize: (primaryRel.style?.fontSize ?? 13) - 1,
            });
            return;
          }
          if (!mod && !e.altKey && e.key.length === 1 && e.key !== ' ') {
            editor.startEditingRelationship(primaryRel.id);
          }
        }
        return;
      }
      const selectedNode = editor.store.state.doc.nodes[selectedId];
      if (!selectedNode) return;
      const activeIds = selectedIds.length > 0 ? selectedIds : [selectedId];

      if (mod && e.shiftKey && e.key === 'Enter') {
        e.preventDefault();
        editor.addChildNode(selectedId, 'box');
        return;
      }

      if (e.key === 'Tab' || e.key === 'Insert') {
        e.preventDefault();
        editor.addChildNode(selectedId, 'organic');
        return;
      }

      if (e.key === 'Enter' && !mod) {
        e.preventDefault();
        editor.addSiblingNode(selectedId, e.shiftKey);
        return;
      }

      if (e.key === 'F2') {
        e.preventDefault();
        if (!isNodeBusyByRemotePeer(selectedId)) {
          editor.startEditing(selectedId);
        }
        return;
      }

      if (mod && e.code === 'Slash') {
        e.preventDefault();
        editor.toggleCollapseNodes(activeIds);
        return;
      }

      if (mod && e.code === 'KeyB') {
        e.preventDefault();
        editor.updateNodesStyle(activeIds, { bold: !selectedNode.style.bold });
        return;
      }
      if (mod && e.code === 'KeyI') {
        e.preventDefault();
        editor.updateNodesStyle(activeIds, { italic: !selectedNode.style.italic });
        return;
      }
      if (mod && e.code === 'BracketRight') {
        e.preventDefault();
        editor.updateNodesStyle(activeIds, { fontSize: selectedNode.style.fontSize + 2 });
        return;
      }
      if (mod && e.code === 'BracketLeft') {
        e.preventDefault();
        editor.updateNodesStyle(activeIds, { fontSize: selectedNode.style.fontSize - 2 });
        return;
      }

      if (e.altKey && e.code === 'KeyP') {
        e.preventDefault();
        editor.togglePinNodes(activeIds);
        return;
      }

      if (e.altKey && e.code === 'KeyL') {
        e.preventDefault();
        editor.toggleLockNodes(activeIds);
        return;
      }

      if (!mod && !e.altKey && e.key.length === 1 && e.key !== ' ') {
        if (!isNodeBusyByRemotePeer(selectedId)) {
          editor.startEditing(selectedId);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [collab, editor, handleSaveOmx, presenting]);

  const hashCreds =
    typeof window !== 'undefined' ? parseCollabHash(window.location.hash) : null;

  if (isLoading) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-secondary)',
        }}
      >
        Загрузка карты…
      </div>
    );
  }

  // Гостевой экран рукопожатия P2P, пока первичная копия карты ещё скачивается от пира
  if (!bundle && !syncedInitialDoc && hashCreds) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 14,
          padding: 24,
          textAlign: 'center',
        }}
      >
        <div className="brand-mark" style={{ width: 52, height: 52 }}>
          <Radio size={26} />
        </div>
        <div style={{ fontSize: 18, fontWeight: 700 }}>
          {collabStatus === 'timeout'
            ? 'Сейчас в P2P-комнате никого нет онлайн'
            : 'Подключение к зашифрованной P2P-комнате…'}
        </div>
        <div
          style={{
            maxWidth: 440,
            fontSize: 13.5,
            color: 'var(--text-secondary)',
            lineHeight: 1.5,
          }}
        >
          {collabStatus === 'timeout'
            ? 'В Local-First режиме без облака хотя бы у одного участника карта должна быть открыта в браузере для первичной передачи. Попросите автора открыть ссылку и нажмите «Повторить».'
            : 'Устанавливаем прямой зашифрованный канал WebRTC и синхронизируем граф Yjs…'}
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
          {collabStatus === 'timeout' && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                void collab.startSession({
                  creds: hashCreds,
                  hasLocalMap: false,
                  role: 'editor',
                });
              }}
            >
              <RefreshCw size={15} />
              <span>Повторить подключение</span>
            </button>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => void navigate({ to: '/' })}
          >
            Мои карты
          </button>
        </div>
      </div>
    );
  }

  if (!bundle && !syncedInitialDoc) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 14,
        }}
      >
        <div style={{ fontSize: 17, fontWeight: 650 }}>Карта не найдена в локальном хранилище</div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void navigate({ to: '/' })}
        >
          Вернуться в Мои карты
        </button>
      </div>
    );
  }

  return (
    <div
      className="editor-shell"
      data-theme={shellIsDark ? 'dark' : undefined}
      onDragOver={(e) => e.preventDefault()}
      onDrop={async (e) => {
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (!file) return;
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.imx') || lower.endsWith('.omx') || lower.endsWith('.json')) {
          const imported = await importMapMutation.mutateAsync(file);
          void navigate({
            to: '/map/$mapId',
            params: { mapId: imported.document.id },
            search: {},
          });
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".imx,.omx,.json"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const imported = await importMapMutation.mutateAsync(file);
          void navigate({
            to: '/map/$mapId',
            params: { mapId: imported.document.id },
            search: {},
          });
        }}
      />

      {!presenting && (
        <EditorToolbars
          editor={editor}
          collab={collab}
          onStartCollabHosting={(net) => void handleStartCollabHosting(net)}
          onRegenerateCollabLink={() => void handleRegenerateCollabLink()}
          onStopCollabSession={handleStopCollabSession}
          inspectorOpen={inspectorOpen}
          outlineOpen={outlineOpen}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          onToggleOutline={() => setOutlineOpen((v) => !v)}
          onStartPresentation={() => setPresenting(true)}
          onNavigateDashboard={() => void navigate({ to: '/' })}
          onCreateNewMap={async () => {
            const doc = await createMapMutation.mutateAsync({ withStarterBranches: false });
            void navigate({
              to: '/map/$mapId',
              params: { mapId: doc.id },
              search: {},
            });
          }}
          onOpenFileDialog={() => fileInputRef.current?.click()}
          onSaveOmx={handleSaveOmx}
          onExportSvg={handleExportSvg}
          onExportPng={() => void handleExportPng()}
          onExportOpml={handleExportOpml}
          onFitScreen={() => editor.fitToViewport(window.innerWidth, window.innerHeight)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      {outlineOpen && !presenting && (
        <OutlineDrawer editor={editor} onClose={() => setOutlineOpen(false)} />
      )}

      {viewMode === 'radial' && !presenting ? (
        <RadialMapView editor={editor} />
      ) : viewMode === 'capture' && !presenting ? (
        <FastCaptureView editor={editor} />
      ) : (
        <MindMapCanvas
          editor={editor}
          collab={collab}
          spacePressed={spacePressed}
          onOpenInspectorTab={(tab) => {
            setInspectorOpen(true);
            setInspectorTab(tab);
          }}
        />
      )}

      {inspectorOpen && !presenting && (
        <NodeInspector
          editor={editor}
          activeTab={inspectorTab}
          onTabChange={setInspectorTab}
          onClose={() => setInspectorOpen(false)}
        />
      )}

      {presenting && (
        <PresentationOverlay editor={editor} onExit={() => setPresenting(false)} />
      )}

      <AppSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
