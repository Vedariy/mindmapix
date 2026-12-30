import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createRoute, useNavigate } from '@tanstack/react-router';
import { useStore } from '@tanstack/react-store';
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { KeyRound, LockKeyhole, LogOut, Save } from 'lucide-react';
import { remember, returning } from '../components/dashboard/universeModel';
import { CanvasMinimap } from '../components/canvas/CanvasMinimap';
import { MindMapCanvas } from '../components/canvas/MindMapCanvas';
import {
  NodeContentSplitPane,
  resolveDefaultNodeContentTab,
  type NodeContentTab,
} from '../components/viewer/NodeContentSplitPane';
import { WebResourcePane } from '../components/viewer/WebResourcePane';
import {
  WEB_RESOURCE_EVENT, resourceAddress, webAddress, type WebResourceRequest,
} from '../core/plugins/webResource';
import { QuickSeedDropOverlay } from '../components/common/QuickSeedDropOverlay';
import { ScenarioGuidesModal } from '../components/guides/ScenarioGuidesModal';
import { HistoryDrawer } from '../components/history/HistoryDrawer';
import { ContextualWhisperToast } from '../components/onboarding/ContextualWhisperToast';
import { enterGuideCanvas, onboardingStore } from '../core/store/onboardingStore';
import { useIdleGuide } from '../components/onboarding/useIdleGuide';
import { InteractiveOnboardingHud } from '../components/onboarding/InteractiveOnboardingHud';
import { HorizonSurfaceSheet } from '../components/horizon/HorizonSurfaceSheet';
import {
  type ReferenceMapSplitRequest,
  RootsPopover,
} from '../components/horizon/RootsPopover';
import { NodeInspector, type InspectorTab } from '../components/inspector/NodeInspector';
import { OutlineDrawer } from '../components/outline/OutlineDrawer';
import { PresentationOverlay } from '../components/presentation/PresentationOverlay';
import { AppSettingsModal } from '../components/settings/AppSettingsModal';
import { AdminWorkbenchModal } from '../components/settings/AdminWorkbenchModal';
import { EditorToolbars } from '../components/toolbar/EditorToolbars';
import { FastCaptureView } from '../components/views/FastCaptureView';
import { RadialMapView } from '../components/views/RadialMapView';
import {
  type FilePreviewRequest,
  FilePreviewSplitPane,
} from '../components/viewer/FilePreviewSplitPane';
import { NarrativeThreadSplitPane } from '../components/viewer/NarrativeThreadSplitPane';
import { ReferenceMapSplitPane } from '../components/viewer/ReferenceMapSplitPane';
import { SendToMapModal } from '../components/viewer/SendToMapModal';
import { extractSubtreePacket } from '../core/model/subtreeTransfer';
import {
  subscribeCrossMapClipboardChannel,
  writeSubtreeToCrossMapClipboard,
} from '../io/storage/crossMapClipboard';
import {
  doesMapOverflowViewport,
  resolveNextMinimapModeOnToggle,
  shouldShowMinimap,
} from '../core/geometry/minimap';
import {
  VISUAL_VIEWPORT_ZOOM_THRESHOLD,
  getBrowserVisualViewportScale,
  shouldAllowBrowserPinchZoomOut,
} from '../core/geometry/viewportZoomGuard';
import {
  createId,
  isFreeRootNode,
  resolveEffectiveMapTitle,
} from '../core/model/document';
import { isDarkBackgroundColor, isDarkThemeId } from '../core/model/palettes';
import { markdownSource } from '../core/model/markdownNote';
import { parseMarkdownToBranchTree } from '../core/model/noteBranchTransfer';
import { formatMessage, useLanguage } from '../core/model/interfaceLanguage';
import {
  buildMapBreadcrumbs,
  createForkSproutMap,
  resolvePortalOriginCrumb,
} from '../core/model/submap';
import {
  type AttachedFile,
  DEFAULT_WORKSPACE_ID,
  type HorizonPossibility,
  type MapSnapshot,
  type SeedPlantingMode,
} from '../core/model/types';
import {
  getRegisteredCanvasOverlays,
  isSupportedImportFileName,
  resolveActiveUiLexicon,
  useActiveCollabProvider,
  useRegisteredCanvasOverlays,
  useRegisteredExporters,
  useRegisteredToolbarControls,
  useSupportedImportAccept,
} from '../core/plugins/registry';
import type {
  CollabSessionPort,
  CollabSessionSnapshot,
  ExporterContribution,
  OnboardingBeaconTarget,
} from '../core/plugins/types';
import {
  useAdminWorkbenchGlobalShortcut,
} from '../core/store/adminTuningStore';
import {
  appSettingsStore,
  updateAppSettings,
  useAppSettings,
  useResolvedUiDark,
} from '../core/store/appSettingsStore';
import {
  createEditorStore,
  getVisibleMapPaneSize,
  resolveInheritedChildKind,
  resolveVisibleCanvasLocalCenter,
} from '../core/store/editorStore';
import { exportDocumentToOpml } from '../io/exporters/opmlExporter';
import { printVectorMapToPdf, renderMapPdfBlob } from '../io/exporters/pdfExporter';
import { renderHiDpiPngBlob, triggerFileDownload } from '../io/exporters/pngExporter';
import { renderStandaloneSvg } from '../io/exporters/svgExporter';
import { encodeOmxArchive } from '../io/omx/omxCodec';
import { isEncryptedOmx } from '../io/omx/encryptedOmx';
import { chooseMapImport } from '../components/dashboard/importConflict';
import { CopyWarning, BackupDialog, type BackupRequest } from '../components/dashboard/BackupDialog';
import { EncryptedMapDialog } from '../components/vault/EncryptedMapDialog';
import { VaultLockOverlay } from '../components/vault/VaultLockOverlay';
import { isWorkspaceBackupArchive, type BackupContents } from '../io/omx/workspaceBackupCodec';
import {
  mapDetailQueryOptions,
  mapQueryKeys,
  mapsListQueryOptions,
  useCreateMapMutation,
  useExtractSubtreeToSubmapMutation,
  useImportMapFileMutation,
  useSproutProjectedMapMutation,
  workspacesListQueryOptions,
} from '../io/queries/mapQueries';
import {
  closeEphemeralSession,
  getEphemeralPlainOmxZip,
  getEphemeralSnapshot,
  isEphemeralMap,
  loadEphemeralBundle,
  lockEphemeralSession,
  markEphemeralSaved,
  openEphemeralSession,
  prepareEphemeralSave,
  subscribeEphemeralSession,
  updateEphemeralDocument,
  updateEphemeralKeys,
} from '../io/storage/ephemeralVaultSession';
import {
  type WritableFileHandleLike,
  getLinkedLocalFileName,
  openLocalMapFileWithPicker,
  saveBytesWithEphemeralHandle,
  saveOmxToLocalFile,
} from '../io/storage/localFileSync';
import { getCachedAssetBytes, mapRepository } from '../io/storage/mapRepository';
import { rootRoute } from './__root';

export interface MapEditorSearch {
  overview?: string;
  focus?: string;
  panel?: 'style' | 'content';
  guide?: string;
  horizon?: string;
  from?: string;
  fromNode?: string;
}

function searchText(value: unknown): string | undefined {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

export const mapEditorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/map/$mapId',
  validateSearch: (search: Record<string, unknown>): MapEditorSearch => ({
    overview: (search.overview === '1' || search.overview === 1) ? '1' : undefined,
    focus: searchText(search.focus),
    panel: search.panel === 'content' || search.panel === 'style' ? search.panel : undefined,
    guide: searchText(search.guide),
    horizon: searchText(search.horizon),
    from: searchText(search.from),
    fromNode: searchText(search.fromNode),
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

const IDLE_COLLAB_SNAPSHOT: CollabSessionSnapshot = {
  status: 'idle',
  syncedInitialDoc: false,
};

function MapEditorRoutePage(): React.ReactElement {
  const { mapId } = mapEditorRoute.useParams();
  // Dispose subscribers with their map instead of stopping a previous session during render.
  return <MapEditorInstance key={mapId} mapId={mapId} />;
}

function MapEditorInstance({ mapId }: { mapId: string }): React.ReactElement {
  const { t, format } = useLanguage();
  const search = mapEditorRoute.useSearch();
  const navigate = useNavigate();
  const returnHome = useCallback(() => {
    const view = returning();
    const rect = document.querySelector('.canvas-stage [data-map-center]')?.getBoundingClientRect();
    if (view && rect) {
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      if (x >= 0 && x <= innerWidth && y >= 0 && y <= innerHeight) {
        remember({ ...view, origin: { x, y } });
      }
    }
    void navigate({ to: '/', search: { view: search.view } });
  }, [navigate, search.view]);
  const queryClient = useQueryClient();
  const isSafeMode = isEphemeralMap(mapId);
  const subscribeSafe = useCallback(
    (listener: () => void) => (isSafeMode ? subscribeEphemeralSession(mapId, listener) : () => {}),
    [isSafeMode, mapId],
  );
  const getSafeSnap = useCallback(
    () => (isSafeMode ? getEphemeralSnapshot(mapId) : null),
    [isSafeMode, mapId],
  );
  const safeSession = useSyncExternalStore(subscribeSafe, getSafeSnap, () => null);
  const [vaultDialog, setVaultDialog] = useState<
    | null
    | { mode: 'encrypt' }
    | { mode: 'keys' }
    | {
        mode: 'unlock';
        fileName: string;
        encryptedBytes: Uint8Array;
        fileHandle: WritableFileHandleLike | null;
      }
  >(null);
  const pauseSafeAutoLockRef = useRef(false);

  const { data: bundle, isLoading } = useQuery(mapDetailQueryOptions(mapId));
  const { data: allMaps = [] } = useQuery(mapsListQueryOptions());
  const { data: allWorkspaces = [] } = useQuery(workspacesListQueryOptions());
  const createMapMutation = useCreateMapMutation();
  const importMapMutation = useImportMapFileMutation(chooseMapImport, mapId);
  const extractSubmapMutation = useExtractSubtreeToSubmapMutation();
  const sproutProjectedMapMutation = useSproutProjectedMapMutation();

  const [editor] = useState(() =>
    createEditorStore(bundle?.document, (count) =>
      window.confirm(
        formatMessage(
          'Сохранённых составов с этим материалом — {count}. После удаления подписи останутся в них. Убрать выдержки можно в панели «Мысли». Удалить выбранное?',
          { count },
        ),
      ),
    ),
  );

  const collabProvider = useActiveCollabProvider();
  const pluginExporters = useRegisteredExporters();
  const importAccept = useSupportedImportAccept();

  const collabRef = useRef<{
    providerId: string | null;
    mapId: string;
    session: CollabSessionPort | null;
  } | null>(null);

  if (
    !collabRef.current ||
    collabRef.current.providerId !== (isSafeMode ? null : collabProvider?.id ?? null) ||
    collabRef.current.mapId !== mapId
  ) {
    collabRef.current?.session?.stopSession();
    collabRef.current = {
      providerId: isSafeMode ? null : collabProvider?.id ?? null,
      mapId,
      session: !isSafeMode && collabProvider ? collabProvider.createSession({ mapId, editor }) : null,
    };
  }
  const collabSession = collabRef.current.session;

  const initializedMapIdRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [inspectorOpen, setInspectorOpen] = useState(search.overview !== '1' && onboardingStore.state.firstGuideMapId !== mapId);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(search.panel ?? 'style');
  const [filePreview, setFilePreview] = useState<
    (FilePreviewRequest & {
      noteId?: string;
      contentTab?: NodeContentTab;
      pinned?: boolean;
      initialEditMode?: boolean;
      openNonce?: number;
    }) | null
  >(null);
  const [webResource, setWebResource] = useState<WebResourceRequest | null>(null);
  const closeWebResource = useCallback(() => setWebResource(null), []);
  const [referenceSplit, setReferenceSplit] = useState<ReferenceMapSplitRequest | null>(null);
  const [sendToMapNodeIds, setSendToMapNodeIds] = useState<string[] | null>(null);
  const [splitWidthPct, setSplitWidthPct] = useState(46);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [horizonOpen, setHorizonOpen] = useState(false);
  const [rootsPopoverOpen, setRootsPopoverOpen] = useState(false);
  const [pickingRootNodes, setPickingRootNodes] = useState(false);
  const [pickedHorizonNodeIds, setPickedHorizonNodeIds] = useState<string[]>([]);
  const [snapshotsRevision, setSnapshotsRevision] = useState(0);
  const lastAutoSnapshotAtRef = useRef<number>(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [guidesOpen, setGuidesOpen] = useState(false);
  const [quickSeedDropOpen, setQuickSeedDropOpen] = useState(false);
  const [hasOpenedSplitPreview, setHasOpenedSplitPreview] = useState(false);
  const [onboardingNodeId, setOnboardingNodeId] = useState<string | null>(null);
  const [activeOnboardingBeacon, setActiveOnboardingBeacon] =
    useState<OnboardingBeaconTarget | null>(null);
  const [pulsedWhisperBeacon, setPulsedWhisperBeacon] =
    useState<OnboardingBeaconTarget | null>(null);
  const [presenting, setPresenting] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const [linkedDiskFileName, setLinkedDiskFileName] = useState<string | null>(null);
  const [diskSaveFeedback, setDiskSaveFeedback] = useState<string | null>(null);
  const diskFeedbackTimerRef = useRef<number | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const appSettings = useAppSettings();
  useAdminWorkbenchGlobalShortcut();
  const canvasOverlays = useRegisteredCanvasOverlays();
  const [browserPinchViewport, setBrowserPinchViewport] = useState<{
    scale: number;
    offsetLeft: number;
    offsetTop: number;
    height: number;
  } | null>(null);
  const [browserPinchHintDismissed, setBrowserPinchHintDismissed] = useState(false);

  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const syncVisualViewport = () => {
      const scale = getBrowserVisualViewportScale();
      if (scale > 1.04) {
        setBrowserPinchViewport({
          scale,
          offsetLeft: vv.offsetLeft,
          offsetTop: vv.offsetTop,
          height: vv.height,
        });
      } else {
        setBrowserPinchViewport(null);
        setBrowserPinchHintDismissed(false);
      }
    };
    syncVisualViewport();
    vv.addEventListener('resize', syncVisualViewport);
    vv.addEventListener('scroll', syncVisualViewport);
    return () => {
      vv.removeEventListener('resize', syncVisualViewport);
      vv.removeEventListener('scroll', syncVisualViewport);
    };
  }, []);

  const flashDiskFeedback = useCallback((message: string) => {
    setDiskSaveFeedback(message);
    if (diskFeedbackTimerRef.current) {
      window.clearTimeout(diskFeedbackTimerRef.current);
    }
    diskFeedbackTimerRef.current = window.setTimeout(() => {
      setDiskSaveFeedback(null);
    }, 2800);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getLinkedLocalFileName(mapId).then((name) => {
      if (!cancelled) setLinkedDiskFileName(name);
    });
    return () => {
      cancelled = true;
      if (diskFeedbackTimerRef.current) {
        window.clearTimeout(diskFeedbackTimerRef.current);
      }
    };
  }, [mapId]);

  const handleOpenAttachedFiles = useCallback(
    (files: AttachedFile[], activeIndex: number, sourceLabel?: string) => {
      if (files.length === 0) return;
      setInspectorOpen(false);
      setWebResource(null);
      setHasOpenedSplitPreview(true);
      const targetFile = files[activeIndex] ?? files[0];
      const ownerNode = targetFile
        ? Object.values(editor.store.state.doc.nodes).find((n) =>
            n.attachments.attachedFiles?.some(
              (f) => f.id === targetFile.id || f.assetId === targetFile.assetId,
            ),
          )
        : undefined;
      if (ownerNode && targetFile) {
        const matched =
          ownerNode.attachments.attachedFiles?.find(
            (f) => f.id === targetFile.id || f.assetId === targetFile.assetId,
          ) ?? targetFile;
        setFilePreview((prev) => ({
          noteId: ownerNode.id,
          contentTab: { kind: 'file', fileId: matched.id },
          files,
          activeIndex,
          sourceLabel: sourceLabel ?? ownerNode.text,
          pinned: true,
          initialEditMode: false,
          openNonce: (prev?.openNonce ?? 0) + 1,
        }));
        return;
      }
      setFilePreview({ files, activeIndex, sourceLabel });
    },
    [editor],
  );

  const handleExtractFileToCanvas = useCallback(
    async (entryFile: File) => {
      const curDoc = editor.store.state.doc;
      const localCenter = resolveVisibleCanvasLocalCenter();
      const worldPoint = {
        x: (localCenter.x - curDoc.viewport.x) / curDoc.viewport.zoom,
        y: (localCenter.y - curDoc.viewport.y) / curDoc.viewport.zoom,
      };
      const isDark =
        isDarkThemeId(curDoc.settings.themeId) ||
        isDarkBackgroundColor(curDoc.settings.backgroundColor);

      for (const ov of getRegisteredCanvasOverlays()) {
        if (ov.onCanvasExternalFiles) {
          const handled = await ov.onCanvasExternalFiles({
            doc: curDoc,
            editor,
            isDark,
            files: [entryFile],
            worldPoint,
            targetNodeId: null,
            source: 'drop',
            onOpenAttachedFiles: handleOpenAttachedFiles,
            onOpenInspectorTab: (tab) => {
              setFilePreview(null);
              setInspectorOpen(true);
              setInspectorTab(tab);
            },
          });
          if (handled) {
            flashDiskFeedback(format('На холсте: {name}', { name: entryFile.name }));
            return;
          }
        }
      }

      const bytes = new Uint8Array(await entryFile.arrayBuffer());
      const assetId = createId({ entity: 'asset', origin: 'manual', contentType: 'file' });
      const mimeType = entryFile.type || 'application/octet-stream';
      await mapRepository.saveSingleAsset(curDoc.id, assetId, bytes, mimeType);
      editor.addFreeNode({
        position: worldPoint,
        text: entryFile.name,
        content: {
          type: 'file',
          assetId,
          fileName: entryFile.name,
          mimeType,
          byteSize: bytes.byteLength,
        },
        presentation: 'glyph',
        assetMetas: [
          {
            id: assetId,
            mimeType,
            byteSize: bytes.byteLength,
            originalName: entryFile.name,
          },
        ],
        attachedFiles: [
          {
            id: createId({ entity: 'attachment', origin: 'manual' }),
            assetId,
            name: entryFile.name,
            mimeType,
            byteSize: bytes.byteLength,
          },
        ],
      });
      flashDiskFeedback(format('На холсте: {name}', { name: entryFile.name }));
    },
    [editor, flashDiskFeedback, format, handleOpenAttachedFiles],
  );

  // Закрытие сплит-просмотра файла по Esc (когда не редактируется текст)
  useEffect(() => {
    if (!filePreview) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !editor.store.state.editingNodeId) {
        setFilePreview(null);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [filePreview, editor]);

  const startSplitResize = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const container = splitContainerRef.current;
    if (!container) return;
    const onMove = (ev: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rightPct = ((rect.right - ev.clientX) / rect.width) * 100;
      setSplitWidthPct(Math.max(24, Math.min(74, Math.round(rightPct * 10) / 10)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, []);

  const revision = useStore(editor.store, (s) => s.revision);
  useIdleGuide(editor, revision, !bundle || presenting || settingsOpen || guidesOpen || horizonOpen || quickSeedDropOpen);
  const selectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const editingNodeId = useStore(editor.store, (s) => s.editingNodeId);
  const viewMode = useStore(editor.store, (s) => s.doc.settings.viewMode ?? 'organic');
  const narrativeSplitOpen = useStore(editor.store, (s) => s.narrativeSplitOpen);
  useEffect(() => {
    function openResource(event: Event) {
      const request = (event as CustomEvent<WebResourceRequest>).detail;
      if (request?.editor !== editor || request.mapId !== mapId) return;
      const { doc } = editor.store.state;
      const node = doc.nodes[request.nodeId];
      if (!node || !request.url || webAddress(resourceAddress(node) ?? '') !== request.url ||
          doc.settings.aiAccessPolicy === 'air-gapped') return;
      setInspectorOpen(false);
      setFilePreview(null);
      setReferenceSplit(null);
      editor.setNarrativeSplitOpen(false);
      // A native viewer can claim the same gesture before the web fallback.
      if (event.defaultPrevented) {
        setWebResource(null);
        return;
      }
      setWebResource(null);
      setHasOpenedSplitPreview(true);
      setFilePreview((prev) => ({
        noteId: request.nodeId,
        contentTab: { kind: 'link', url: request.url },
        files: [],
        activeIndex: 0,
        pinned: true,
        initialEditMode: false,
        openNonce: (prev?.openNonce ?? 0) + 1,
      }));
    }
    window.addEventListener(WEB_RESOURCE_EVENT, openResource);
    return () => window.removeEventListener(WEB_RESOURCE_EVENT, openResource);
  }, [editor, mapId]);
  const noteNode = filePreview?.noteId ? editor.store.state.doc.nodes[filePreview.noteId] : undefined;
  const openNodeNotePreview = useCallback(
    (noteId: string, opts?: { edit?: boolean }) => {
      const target = editor.store.state.doc.nodes[noteId];
      if (!target) return;
      setReferenceSplit(null);
      editor.setNarrativeSplitOpen(false);
      setInspectorOpen(false);
      setWebResource(null);
      setHasOpenedSplitPreview(true);
      const hasNote = Boolean(target.attachments.notesHtml?.trim());
      setFilePreview((prev) => {
        const sameNote = prev?.noteId === noteId;
        const nextEdit =
          opts?.edit ?? (sameNote ? !target.locked : !hasNote && !target.locked);
        return {
          noteId,
          contentTab: { kind: 'note' },
          files: [],
          activeIndex: 0,
          pinned: sameNote ? prev.pinned : false,
          initialEditMode: nextEdit,
          openNonce: (prev?.openNonce ?? 0) + 1,
        };
      });
    },
    [editor],
  );
  useEffect(() => {
    if (filePreview?.noteId && !noteNode) setFilePreview(null);
  }, [filePreview, noteNode]);
  useEffect(() => {
    if (!filePreview?.noteId || filePreview.pinned) return;
    if (!selectedNodeId || selectedNodeId === filePreview.noteId) return;
    const nextNode = editor.store.state.doc.nodes[selectedNodeId];
    if (!nextNode) return;
    setFilePreview((prev) => {
      if (!prev?.noteId || prev.pinned || prev.noteId === selectedNodeId) return prev;
      const nextTab = resolveDefaultNodeContentTab(nextNode);
      const nextFiles = nextTab.kind === 'file' ? (nextNode.attachments.attachedFiles ?? []) : [];
      const nextIdx =
        nextTab.kind === 'file'
          ? Math.max(0, nextFiles.findIndex((f) => f.id === nextTab.fileId))
          : 0;
      return {
        ...prev,
        noteId: selectedNodeId,
        contentTab: nextTab,
        files: nextFiles,
        activeIndex: nextIdx,
        initialEditMode: false,
      };
    });
  }, [selectedNodeId, filePreview?.noteId, filePreview?.pinned, editor]);
  const webNode = webResource && editor.store.state.doc.nodes[webResource.nodeId];
  const showWebResource = webResource && webResource.mapId === mapId && webNode &&
    !filePreview && !referenceSplit && !narrativeSplitOpen && !presenting && !inspectorOpen &&
    editor.store.state.doc.settings.aiAccessPolicy !== 'air-gapped' &&
    webAddress(resourceAddress(webNode) ?? '') === webResource.url;
  useEffect(() => {
    if (webResource && !showWebResource) closeWebResource();
  }, [webResource, showWebResource, closeWebResource]);
  const activeProjectionOpticId = useStore(editor.store, (s) => s.activeProjectionOpticId);
  const toolbarControls = useRegisteredToolbarControls();
  const activeProjectionStageOptic = React.useMemo(() => {
    void activeProjectionOpticId;
    for (const ctrl of toolbarControls) {
      const meta = ctrl.opticMeta;
      if (meta?.renderProjectionStage && meta.isActive(editor.store.state.doc, editor)) {
        return { id: ctrl.id, meta };
      }
    }
    return null;
  }, [toolbarControls, activeProjectionOpticId, editor]);
  const docBgColor = useStore(editor.store, (s) => s.doc.settings.backgroundColor);
  const docThemeId = useStore(editor.store, (s) => s.doc.settings.themeId);
  const docTitle = useStore(editor.store, (s) => s.doc.meta.title);
  const docWorkspaceId = useStore(
    editor.store,
    (s) => s.doc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID,
  );
  const uiIsDark = useResolvedUiDark();
  const shellIsDark =
    uiIsDark || isDarkThemeId(docThemeId) || isDarkBackgroundColor(docBgColor);

  const breadcrumbs = buildMapBreadcrumbs(mapId, allMaps, docTitle);
  const portalOrigin = resolvePortalOriginCrumb({
    currentMapId: mapId,
    currentWorkspaceId: docWorkspaceId,
    fromMapId: search.from,
    fromNodeId: search.fromNode,
    maps: allMaps,
    workspaces: allWorkspaces,
    breadcrumbs,
  });
  const currentWorkspace = allWorkspaces.find((w) => w.id === docWorkspaceId);
  const workspaceSiblingMaps = allMaps.filter(
    (m) => (m.workspaceId ?? DEFAULT_WORKSPACE_ID) === docWorkspaceId,
  );

  const subscribeCollab = useCallback(
    (listener: () => void) => (collabSession ? collabSession.subscribe(listener) : () => {}),
    [collabSession],
  );
  const getCollabSnapshot = useCallback(
    () => (collabSession ? collabSession.getSnapshot() : IDLE_COLLAB_SNAPSHOT),
    [collabSession],
  );
  const collabSnapshot = useSyncExternalStore(
    subscribeCollab,
    getCollabSnapshot,
    () => IDLE_COLLAB_SNAPSHOT,
  );
  const { status: collabStatus, syncedInitialDoc } = collabSnapshot;

  // Очистка сессии коллаборации при размонтировании экрана
  useEffect(() => {
    return () => {
      collabRef.current?.session?.stopSession();
    };
  }, []);

  // Загрузка локального документа в редактор
  useEffect(() => {
    if (!bundle || initializedMapIdRef.current === bundle.document.id) return;
    initializedMapIdRef.current = bundle.document.id;
    lastAutoSnapshotAtRef.current = 0;
    editor.loadDocument(bundle.document);
    const firstGuide = onboardingStore.state.firstGuideMapId === mapId;
    enterGuideCanvas(bundle.document);
    if ((search.overview || search.guide === '1') && !search.focus && !firstGuide) {
      editor.selectNode(null);
    }

    if (search.horizon === '1') {
      setHorizonOpen(true);
    }

    if (search.guide === '1') {
      const rootWithGuide = bundle.document.rootIds
        .map((rid) => bundle.document.nodes[rid])
        .find((n) => (n?.attachments.attachedFiles?.length ?? 0) > 0);
      if (rootWithGuide && rootWithGuide.attachments.attachedFiles) {
        setReferenceSplit(null);
        handleOpenAttachedFiles(rootWithGuide.attachments.attachedFiles, 0, rootWithGuide.text);
      }
      requestAnimationFrame(() => {
        const pane = splitContainerRef.current?.querySelector<HTMLElement>('.editor-map-pane');
        const leftPaneW =
          pane && pane.clientWidth > 0
            ? pane.clientWidth
            : Math.max(360, Math.round(window.innerWidth * (1 - splitWidthPct / 100)));
        const leftPaneH =
          pane && pane.clientHeight > 0 ? pane.clientHeight : window.innerHeight;
        editor.fitToViewport(leftPaneW, leftPaneH, 48);
        const uiScale = Math.max(0.85, Math.min(1.6, appSettingsStore.state.uiControlScale ?? 1));
        const minReadableGuideZoom = Math.min(0.85, Math.round(0.48 * uiScale * 100) / 100);
        const curVp = editor.store.state.doc.viewport;
        if (curVp.zoom < minReadableGuideZoom) {
          const rootNode = bundle.document.nodes[bundle.document.rootIds[0] ?? ''];
          const focusX = rootNode ? rootNode.geometry.x : 0;
          const focusY = rootNode ? rootNode.geometry.y : 0;
          editor.setViewport({
            x: Math.round(leftPaneW / 2 - focusX * minReadableGuideZoom),
            y: Math.round(leftPaneH / 2 - focusY * minReadableGuideZoom),
            zoom: minReadableGuideZoom,
          });
        }
      });
    } else if (search.focus && bundle.document.nodes[search.focus]) {
      const targetNode = bundle.document.nodes[search.focus]!;
      editor.selectNode(search.focus);
      requestAnimationFrame(() => {
        const pane = getVisibleMapPaneSize();
        const z = editor.store.state.doc.viewport.zoom || 1;
        editor.setViewport({
          x: Math.round(pane.width / 2 - targetNode.geometry.x * z),
          y: Math.round(pane.height / 2 - targetNode.geometry.y * z),
          zoom: z,
        });
      });
    } else if (search.overview || (bundle.document.viewport.x === 0 && bundle.document.viewport.y === 0)) {
      requestAnimationFrame(() => {
        editor.fitToViewport(window.innerWidth, window.innerHeight, search.overview ? 175 : 90);
      });
    } else {
      requestAnimationFrame(() => {
        if (editor.store.state.doc.id === mapId) editor.restoreOpeningViewport();
      });
    }
  }, [bundle, editor, handleOpenAttachedFiles, search.focus, search.guide, search.horizon, search.overview, splitWidthPct]);

  // Автоподключение к комнате совместной работы через порт плагина при наличии приглашения в URL
  useEffect(() => {
    if (isLoading || !collabSession || typeof window === 'undefined') return;
    const hash = window.location.hash;
    if (!collabSession.hasInviteInLocationHash(hash)) return;
    void collabSession.joinFromLocationHash({
      hash,
      hasLocalMap: Boolean(bundle),
    });
  }, [isLoading, bundle, collabSession, collabStatus]);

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

  // Трансляция локального выделения, редактирования и вида в Awareness
  useEffect(() => {
    if (collabStatus === 'idle' || !collabSession) return;
    collabSession.publishAwareness({});
  }, [collabSession, collabStatus, selectedNodeId, editingNodeId, viewMode]);

  // Отслеживаем сдвиги камеры (pan/zoom) напрямую через store.subscribe, чтобы не ререндерить всю страницу на каждый кадр
  useEffect(() => {
    let lastVp = editor.store.state.doc.viewport;
    let saveTimer: number | null = null;
    const canPersist = !isSafeMode && (Boolean(bundle) || syncedInitialDoc);

    const unsubscribe = editor.store.subscribe(() => {
      const nextVp = editor.store.state.doc.viewport;
      if (
        nextVp.x === lastVp.x &&
        nextVp.y === lastVp.y &&
        nextVp.zoom === lastVp.zoom
      ) {
        return;
      }
      lastVp = nextVp;

      if (collabStatus !== 'idle' && collabSession) {
        collabSession.publishAwareness({});
      }

      if (canPersist) {
        if (saveTimer !== null) window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => {
          saveTimer = null;
          const currentDoc = editor.store.state.doc;
          void mapRepository.saveMap(currentDoc);
        }, 900);
      }
    });

    return () => {
      unsubscribe();
      if (saveTimer !== null) window.clearTimeout(saveTimer);
    };
  }, [collabSession, collabStatus, bundle, syncedInitialDoc, editor, isSafeMode]);

  // Debounced автосохранение (400 мс) в IndexedDB (или только в RAM для Сейф-режима)
  useEffect(() => {
    if (isSafeMode) {
      if (!safeSession || safeSession.locked || revision === 0) return;
      updateEphemeralDocument(mapId, editor.store.state.doc, undefined, true);
      return;
    }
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

      // Периодический автоснимок версии (первая правка в сессии или раз в 4 минуты активной работы)
      const nowMs = Date.now();
      const AUTO_SNAPSHOT_INTERVAL_MS = 4 * 60 * 1000;
      if (
        lastAutoSnapshotAtRef.current === 0 ||
        nowMs - lastAutoSnapshotAtRef.current >= AUTO_SNAPSHOT_INTERVAL_MS
      ) {
        lastAutoSnapshotAtRef.current = nowMs;
        await mapRepository.saveSnapshot(currentDoc, {
          label: t('Автоснимок'),
          kind: 'auto',
        });
        setSnapshotsRevision((r) => r + 1);
      }
    }, appSettings.autoSaveDelayMs);

    return () => window.clearTimeout(timer);
  }, [revision, bundle, syncedInitialDoc, editor, queryClient, appSettings.autoSaveDelayMs, isSafeMode, safeSession, mapId]);

  const collectAllAssetBlobs = useCallback((): Record<string, Uint8Array> => {
    const currentDoc = editor.store.state.doc;
    const out: Record<string, Uint8Array> = { ...(bundle?.assetBlobs ?? {}) };
    for (const assetId of Object.keys(currentDoc.assets)) {
      const cached = getCachedAssetBytes(currentDoc.id, assetId);
      if (cached) out[assetId] = cached.bytes;
    }
    return out;
  }, [bundle, editor]);

  const handleForkSnapshotAsMap = useCallback(
    async (snapshot: MapSnapshot) => {
      if (isSafeMode) {
        flashDiskFeedback(
          t('Недоступно в Сейф-режиме (чтобы не создавать открытую копию в браузере)'),
        );
        return;
      }
      const blobs = collectAllAssetBlobs();
      const nowIso = new Date().toISOString();
      const forkedDoc = structuredClone(snapshot.document);
      const newMapId = createId();
      forkedDoc.id = newMapId;
      forkedDoc.meta = {
        ...forkedDoc.meta,
        title: `${resolveEffectiveMapTitle(snapshot.document)} (${snapshot.label})`,
        titleCustomized: true,
        createdAt: nowIso,
        updatedAt: nowIso,
        workspaceId: editor.store.state.doc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID,
        parentMapId: undefined,
        parentNodeId: undefined,
      };
      await mapRepository.saveMap(forkedDoc, blobs);
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
      setHistoryOpen(false);
      void navigate({
        to: '/map/$mapId',
        params: { mapId: newMapId },
        search: ({ view }) => ({ view }),
      });
    },
    [collectAllAssetBlobs, editor, navigate, queryClient],
  );

  const handleOpenLinkedMap = useCallback(
    async (
      targetMapId: string,
      focusNodeId?: string,
      options?: { isReturnJump?: boolean; recordPortalOrigin?: boolean },
    ) => {
      const currentDoc = editor.store.state.doc;
      if (currentDoc.id === targetMapId) {
        if (focusNodeId && currentDoc.nodes[focusNodeId]) {
          editor.selectNode(focusNodeId);
        }
        return;
      }
      // Сохраняем текущую карту перед переходом во вложенную/соседнюю/корневую
      if (isSafeMode) {
        if (
          safeSession?.dirty &&
          !window.confirm(t('Есть несохранённые правки в Сейф-режиме. Перейти к другой карте?'))
        ) {
          return;
        }
      } else {
        await mapRepository.saveMap(currentDoc);
        queryClient.setQueryData(
          mapQueryKeys.detail(currentDoc.id),
          (old: { document: typeof currentDoc; assetBlobs: Record<string, Uint8Array> } | undefined) =>
            old ? { ...old, document: currentDoc } : old,
        );
        void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
      }
      const shouldRecordOrigin =
        !options?.isReturnJump && options?.recordPortalOrigin !== false;
      const targetAlreadyHasCurrentInBreadcrumbs = shouldRecordOrigin
        ? buildMapBreadcrumbs(targetMapId, allMaps).some((b) => b.id === currentDoc.id)
        : true;
      const selectedId = editor.store.state.selectedNodeId;
      const portalNodeId =
        shouldRecordOrigin && !targetAlreadyHasCurrentInBreadcrumbs
          ? selectedId && currentDoc.nodes[selectedId]?.attachments.linkedMapId === targetMapId
            ? selectedId
            : Object.values(currentDoc.nodes).find(
                (n) => n.attachments.linkedMapId === targetMapId,
              )?.id
          : undefined;
      const nextFrom =
        shouldRecordOrigin && !targetAlreadyHasCurrentInBreadcrumbs ? currentDoc.id : undefined;

      setFilePreview(null);
      setReferenceSplit(null);
      setHorizonOpen(false);
      setRootsPopoverOpen(false);
      setPickingRootNodes(false);
      await navigate({
        to: '/map/$mapId',
        params: { mapId: targetMapId },
        search: ({ view }) => ({
          view,
          focus: focusNodeId,
          from: nextFrom,
          fromNode: nextFrom ? portalNodeId : undefined,
        }),
      });
    },
    [allMaps, editor, navigate, queryClient],
  );

  const handleSendNodesToHorizon = useCallback((nodeIds: string[]) => {
    setPickedHorizonNodeIds(Array.from(new Set(nodeIds.filter(Boolean))));
    setRootsPopoverOpen(false);
    setHorizonOpen(true);
  }, []);

  const handlePickHorizonRootNode = useCallback(
    (nodeId: string): boolean => {
      if (!horizonOpen || !pickingRootNodes) return false;
      setPickedHorizonNodeIds((prev) =>
        prev.includes(nodeId) ? prev.filter((id) => id !== nodeId) : [...prev, nodeId],
      );
      return true;
    },
    [horizonOpen, pickingRootNodes],
  );

  const handleSproutPossibility = useCallback(
    async (params: {
      possibility: HorizonPossibility;
      targetWorkspaceId: string;
      plantingMode: SeedPlantingMode;
    }) => {
      if (isSafeMode) {
        flashDiskFeedback(
          t('Недоступно в Сейф-режиме (чтобы не создавать открытую копию в браузере)'),
        );
        return;
      }
      const sourceDoc = editor.store.state.doc;
      const { document: sproutedDoc } = await sproutProjectedMapMutation.mutateAsync({
        sourceDoc,
        possibility: params.possibility,
        targetWorkspaceId: params.targetWorkspaceId,
        plantingMode: params.plantingMode,
      });
      editor.markHorizonPossibilitySprouted(
        params.possibility.id,
        sproutedDoc.id,
        sproutedDoc.meta.title,
      );
      await mapRepository.saveMap(editor.store.state.doc);
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
      setHorizonOpen(false);
      setRootsPopoverOpen(false);
      setPickingRootNodes(false);
      setFilePreview(null);
      setReferenceSplit(null);
      void navigate({
        to: '/map/$mapId',
        params: { mapId: sproutedDoc.id },
        search: ({ view }) => ({ view }),
      });
    },
    [editor, navigate, queryClient, sproutProjectedMapMutation],
  );

  const handleSproutForkVariant = useCallback(
    async (parentNodeId: string, variantId: string) => {
      if (isSafeMode) {
        flashDiskFeedback(
          t('Недоступно в Сейф-режиме (чтобы не создавать открытую копию в браузере)'),
        );
        return;
      }
      const sourceDoc = editor.store.state.doc;
      const sourceBlobs = collectAllAssetBlobs();
      const { document: sproutedDoc, assetBlobs } = createForkSproutMap({
        sourceDoc,
        parentNodeId,
        variantId,
        targetWorkspaceId: sourceDoc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID,
        sourceAssetBlobs: sourceBlobs,
      });
      await mapRepository.saveMap(sproutedDoc, assetBlobs);
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
      setHorizonOpen(false);
      setFilePreview(null);
      setReferenceSplit(null);
      void navigate({
        to: '/map/$mapId',
        params: { mapId: sproutedDoc.id },
        search: ({ view }) => ({ view }),
      });
    },
    [editor, navigate, queryClient],
  );

  const handleOpenReferenceSplit = useCallback(
    (req: ReferenceMapSplitRequest) => {
      setFilePreview(null);
      setWebResource(null);
      setInspectorOpen(false);
      editor.setNarrativeSplitOpen(false);
      setReferenceSplit(req);
    },
    [editor],
  );

  const handleOpenSendToMap = useCallback(
    (nodeIds: string[]) => {
      if (isSafeMode) {
        flashDiskFeedback(
          t('Недоступно в Сейф-режиме (чтобы не создавать открытую копию в браузере)'),
        );
        return;
      }
      const valid = Array.from(new Set(nodeIds)).filter((id) =>
        Boolean(editor.store.state.doc.nodes[id]),
      );
      if (valid.length === 0) return;
      setSendToMapNodeIds(valid);
    },
    [editor, flashDiskFeedback, isSafeMode, t],
  );

  const handleOpenArbitraryMapInSplit = useCallback(
    (targetMapId: string) => {
      const targetSummary = allMaps.find((m) => m.id === targetMapId);
      const targetWsId = targetSummary?.workspaceId ?? DEFAULT_WORKSPACE_ID;
      const targetWs =
        targetWsId !== docWorkspaceId
          ? allWorkspaces.find((w) => w.id === targetWsId)
          : undefined;
      handleOpenReferenceSplit({
        sourceMapId: targetMapId,
        sourceMapTitle: targetSummary?.title,
        highlightNodeIds: [],
        mode: 'transfer',
        workspaceName: targetWs?.name,
        workspaceColor: targetWs?.color,
      });
    },
    [allMaps, allWorkspaces, docWorkspaceId, handleOpenReferenceSplit],
  );

  useEffect(() => {
    if (isSafeMode) return;
    return subscribeCrossMapClipboardChannel({
      onRemoteCut: (msg) => {
        if (msg.sourceMapId === editor.store.state.doc.id) {
          editor.removeTransferredNodes(msg.rootOriginalIds, {
            includeSubtree: msg.includeSubtree,
          });
        }
      },
    });
  }, [editor, isSafeMode]);

  const handleOpenLinkedMapInSplit = useCallback(
    (params: { linkedMapId: string; linkedMapTitle?: string; portalNodeId: string }) => {
      const targetSummary = allMaps.find((m) => m.id === params.linkedMapId);
      const targetWsId = targetSummary?.workspaceId ?? DEFAULT_WORKSPACE_ID;
      const targetWs =
        targetWsId !== docWorkspaceId
          ? allWorkspaces.find((w) => w.id === targetWsId)
          : undefined;
      handleOpenReferenceSplit({
        sourceMapId: params.linkedMapId,
        sourceMapTitle: targetSummary?.title ?? params.linkedMapTitle ?? t('Подкарта'),
        highlightNodeIds: [],
        mode: 'portal',
        workspaceName: targetWs?.name,
        workspaceColor: targetWs?.color,
      });
    },
    [allMaps, allWorkspaces, docWorkspaceId, handleOpenReferenceSplit],
  );

  const handleExtractSubmap = useCallback(
    async (nodeId: string, clearChildren: boolean) => {
      if (isSafeMode) {
        flashDiskFeedback(
          t('Недоступно в Сейф-режиме (чтобы не создавать открытую копию в браузере)'),
        );
        return;
      }
      const sourceDoc = editor.store.state.doc;
      const sourceBlobs = collectAllAssetBlobs();
      const subDoc = await extractSubmapMutation.mutateAsync({
        sourceDoc,
        nodeId,
        sourceAssetBlobs: sourceBlobs,
      });
      editor.linkNodeToSubmap(nodeId, subDoc.id, subDoc.meta.title, { clearChildren });
      await mapRepository.saveMap(editor.store.state.doc);
      setFilePreview(null);
      void navigate({
        to: '/map/$mapId',
        params: { mapId: subDoc.id },
        search: ({ view }) => ({ view }),
      });
    },
    [collectAllAssetBlobs, editor, extractSubmapMutation, flashDiskFeedback, isSafeMode, navigate],
  );

  const handleNestCentralAsSubmap = useCallback(
    async (sourceCentralId: string, targetParentId: string) => {
      if (isSafeMode) {
        flashDiskFeedback(
          t('Недоступно в Сейф-режиме (чтобы не создавать открытую копию в браузере)'),
        );
        return;
      }
      const sourceDoc = editor.store.state.doc;
      if (
        sourceDoc.rootIds.length <= 1 ||
        !sourceDoc.rootIds.includes(sourceCentralId) ||
        !sourceDoc.nodes[targetParentId]
      ) {
        return;
      }
      const portalNodeId = createId({ entity: 'node', origin: 'submap', traits: ['box'] });
      const sourceBlobs = collectAllAssetBlobs();
      const subDoc = await extractSubmapMutation.mutateAsync({
        sourceDoc,
        nodeId: sourceCentralId,
        sourceAssetBlobs: sourceBlobs,
        parentNodeIdOverride: portalNodeId,
      });
      const createdPortalId = editor.replaceCentralIdeaWithSubmapPortal(
        sourceCentralId,
        targetParentId,
        subDoc.id,
        subDoc.meta.title,
        { portalNodeId },
      );
      if (createdPortalId) {
        await mapRepository.saveMap(editor.store.state.doc);
        flashDiskFeedback(format('Вложена подкарта «{title}»', { title: subDoc.meta.title }));
      }
    },
    [collectAllAssetBlobs, editor, extractSubmapMutation, flashDiskFeedback, isSafeMode],
  );

  const flushActiveEditAndGetDoc = useCallback(() => {
    if (
      (editor.store.state.editingNodeId || editor.store.state.editingRelId) &&
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement
    ) {
      document.activeElement.blur();
    }
    const rawDoc = editor.store.state.doc;
    const effectiveTitle = resolveEffectiveMapTitle(rawDoc);
    if (
      !rawDoc.meta.titleCustomized &&
      !rawDoc.meta.sourceImxVersion &&
      rawDoc.meta.title !== effectiveTitle
    ) {
      return { ...rawDoc, meta: { ...rawDoc.meta, title: effectiveTitle } };
    }
    return rawDoc;
  }, [editor]);

  const confirmPlainExport = useCallback(() => {
    if (!isSafeMode) return true;
    return window.confirm(
      t('Карта открыта в Сейф-режиме. Экспортируемый файл НЕ будет зашифрован. Продолжить?'),
    );
  }, [isSafeMode, t]);

  const handleLockSafeNow = useCallback(() => {
    if (!isSafeMode) return;
    const currentDoc = flushActiveEditAndGetDoc();
    const blobs = collectAllAssetBlobs();
    setFilePreview(null);
    setReferenceSplit(null);
    setWebResource(null);
    setVaultDialog(null);
    queryClient.removeQueries({ queryKey: mapQueryKeys.detail(mapId) });
    void lockEphemeralSession(mapId, currentDoc, blobs);
  }, [collectAllAssetBlobs, flushActiveEditAndGetDoc, isSafeMode, mapId, queryClient]);

  // Автоблокировка и защита вкладки в Сейф-режиме (таймер 5 мин, visibilitychange, beforeprint, present, pagehide)
  useEffect(() => {
    if (!isSafeMode || !safeSession || safeSession.locked) return;
    const prevTitle = document.title;
    document.title = t('MindMapix · Сейф');
    let idleTimer: number;
    const resetIdle = () => {
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        if (!pauseSafeAutoLockRef.current && !vaultDialog) {
          handleLockSafeNow();
        }
      }, 300_000);
    };
    resetIdle();
    const onVisibility = () => {
      if (document.hidden && !pauseSafeAutoLockRef.current && !vaultDialog) {
        handleLockSafeNow();
      }
    };
    const onForceLock = () => {
      handleLockSafeNow();
    };
    const onPageHide = () => {
      closeEphemeralSession(mapId);
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (getEphemeralSnapshot(mapId)?.dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('keydown', resetIdle, { passive: true });
    window.addEventListener('pointerdown', resetIdle, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeprint', onForceLock);
    window.addEventListener('mindmapix:present', onForceLock);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.title = prevTitle;
      window.clearTimeout(idleTimer);
      window.removeEventListener('keydown', resetIdle);
      window.removeEventListener('pointerdown', resetIdle);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeprint', onForceLock);
      window.removeEventListener('mindmapix:present', onForceLock);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [handleLockSafeNow, isSafeMode, mapId, safeSession, vaultDialog]);

  const handleSaveOmx = useCallback(
    async (forcePicker = false) => {
      const currentDoc = flushActiveEditAndGetDoc();
      if (isSafeMode) {
        const prepared = await prepareEphemeralSave(mapId, currentDoc, collectAllAssetBlobs());
        if (!prepared) return;
        pauseSafeAutoLockRef.current = true;
        try {
          const outcome = await saveBytesWithEphemeralHandle({
            bytes: prepared.bytes,
            suggestedFileName: prepared.fileName.endsWith('.omx')
              ? prepared.fileName
              : `${prepared.fileName}.omx`,
            handle: prepared.fileHandle,
            forcePicker,
          });
          if (outcome.mode === 'disk-handle') {
            markEphemeralSaved(mapId, { fileName: outcome.fileName, fileHandle: outcome.handle });
            flashDiskFeedback(format('Зашифровано и сохранено: {name}', { name: outcome.fileName }));
          } else if (outcome.mode === 'download') {
            markEphemeralSaved(mapId, { fileName: outcome.fileName });
            flashDiskFeedback(
              format('Зашифрованный файл скачан · {name}', { name: outcome.fileName }),
            );
          }
        } finally {
          pauseSafeAutoLockRef.current = false;
        }
        return;
      }
      await mapRepository.saveMap(currentDoc);
      const omxBytes = encodeOmxArchive(currentDoc, collectAllAssetBlobs());
      const suggestedFileName = `${sanitizeFileSlug(currentDoc.meta.title)}.omx`;
      const outcome = await saveOmxToLocalFile({
        mapId: currentDoc.id,
        omxBytes,
        documentUpdatedAt: currentDoc.meta.updatedAt,
        suggestedFileName,
        forcePicker,
      });
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
      if (outcome.mode === 'disk-handle') {
        setLinkedDiskFileName(outcome.fileName);
        flashDiskFeedback(format('Сохранено: {name}', { name: outcome.fileName }));
      } else if (outcome.mode === 'download') {
        setLinkedDiskFileName(await getLinkedLocalFileName(currentDoc.id));
        flashDiskFeedback(format('Отправлено на скачивание · {name}', { name: outcome.fileName }));
      }
    },
    [collectAllAssetBlobs, flashDiskFeedback, flushActiveEditAndGetDoc, isSafeMode, mapId, queryClient],
  );

  const handleExportPdf = useCallback(async () => {
    if (!confirmPlainExport()) return;
    const currentDoc = flushActiveEditAndGetDoc();
    const pdfBlob = await renderMapPdfBlob(currentDoc, collectAllAssetBlobs(), 3);
    triggerFileDownload(pdfBlob, `${sanitizeFileSlug(currentDoc.meta.title)}.pdf`);
    flashDiskFeedback(t('PDF готов'));
  }, [collectAllAssetBlobs, confirmPlainExport, flashDiskFeedback, flushActiveEditAndGetDoc, t]);

  const handlePrintVectorPdf = useCallback(() => {
    if (!confirmPlainExport()) return;
    const currentDoc = flushActiveEditAndGetDoc();
    printVectorMapToPdf(currentDoc, collectAllAssetBlobs());
  }, [collectAllAssetBlobs, confirmPlainExport, flushActiveEditAndGetDoc]);

  const [backup, setBackup] = useState<{
    request: BackupRequest;
    currentMap: BackupContents['maps'][number];
  } | null>(null);
  const openBackup = useCallback((request: BackupRequest = 'export') => {
    if (isSafeMode) {
      flashDiskFeedback(t('Резервные копии библиотеки отключены в Сейф-режиме'));
      return;
    }
    setBackup({
      request,
      currentMap: { document: flushActiveEditAndGetDoc(), assetBlobs: collectAllAssetBlobs() },
    });
  }, [flushActiveEditAndGetDoc, collectAllAssetBlobs, isSafeMode, flashDiskFeedback]);

  const handleOpenOrRestoreFile = useCallback(
    async (file: File, pickedHandle: WritableFileHandleLike | null = null) => {
      const name = file.name.toLowerCase();
      if (name.endsWith('.omx')) {
        const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
        if (isEncryptedOmx(head)) {
          const encryptedBytes = new Uint8Array(await file.arrayBuffer());
          setVaultDialog({
            mode: 'unlock',
            fileName: file.name,
            encryptedBytes,
            fileHandle: pickedHandle,
          });
          return;
        }
      }
      if (name.endsWith('.mindmapix.zip') ||
        (name.endsWith('.zip') && isWorkspaceBackupArchive(await file.arrayBuffer()))) {
        openBackup(file);
        return;
      }
      const imported = await importMapMutation.mutateAsync({
        file,
        workspaceId: docWorkspaceId,
      });
      if (!imported || imported.document.id === mapId) return;
      void navigate({
        to: '/map/$mapId',
        params: { mapId: imported.document.id },
        search: ({ view }) => ({ view }),
      });
    },
    [docWorkspaceId, importMapMutation, navigate, openBackup, mapId],
  );

  const handleOpenFileDialog = useCallback(async () => {
    pauseSafeAutoLockRef.current = true;
    try {
      const picked = await openLocalMapFileWithPicker();
      if (picked === 'cancelled') return;
      if (picked) {
        await handleOpenOrRestoreFile(picked.file, picked.handle);
        return;
      }
      fileInputRef.current?.click();
    } finally {
      pauseSafeAutoLockRef.current = false;
    }
  }, [handleOpenOrRestoreFile]);

  const handleExportSvg = useCallback(() => {
    if (!confirmPlainExport()) return;
    const currentDoc = flushActiveEditAndGetDoc();
    const svg = renderStandaloneSvg(currentDoc, collectAllAssetBlobs());
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    triggerFileDownload(blob, `${sanitizeFileSlug(currentDoc.meta.title)}.svg`);
  }, [collectAllAssetBlobs, confirmPlainExport, flushActiveEditAndGetDoc]);

  const handleExportPng = useCallback(async () => {
    if (!confirmPlainExport()) return;
    const currentDoc = flushActiveEditAndGetDoc();
    const pngBlob = await renderHiDpiPngBlob(currentDoc, collectAllAssetBlobs(), 2);
    triggerFileDownload(pngBlob, `${sanitizeFileSlug(currentDoc.meta.title)}.png`);
  }, [collectAllAssetBlobs, confirmPlainExport, flushActiveEditAndGetDoc]);

  const handleExportOpml = useCallback(() => {
    if (!confirmPlainExport()) return;
    const currentDoc = flushActiveEditAndGetDoc();
    const opml = exportDocumentToOpml(currentDoc);
    const blob = new Blob([opml], { type: 'text/x-opml;charset=utf-8' });
    triggerFileDownload(blob, `${sanitizeFileSlug(currentDoc.meta.title)}.opml`);
  }, [confirmPlainExport, flushActiveEditAndGetDoc]);

  const handleRunPluginExporter = useCallback(
    async (exporter: ExporterContribution) => {
      if (!confirmPlainExport()) return;
      const currentDoc = flushActiveEditAndGetDoc();
      const result = await exporter.exportMap({
        doc: currentDoc,
        assetBlobs: collectAllAssetBlobs(),
      });
      let blob: Blob;
      if (result instanceof Blob) {
        blob = result;
      } else if (result instanceof Uint8Array) {
        const copy = new Uint8Array(result.byteLength);
        copy.set(result);
        blob = new Blob([copy], { type: exporter.mimeType });
      } else {
        blob = new Blob([result], { type: exporter.mimeType });
      }
      const ext = exporter.fileExtension.replace(/^\./, '');
      triggerFileDownload(blob, `${sanitizeFileSlug(currentDoc.meta.title)}.${ext}`);
    },
    [collectAllAssetBlobs, flushActiveEditAndGetDoc],
  );

  useEffect(() => {
    const onCloseRightInspector = () => {
      setInspectorOpen(false);
    };
    const onCloseSettingsModal = () => {
      setSettingsOpen(false);
    };
    window.addEventListener('mindmapix:close-right-inspector', onCloseRightInspector);
    window.addEventListener('mindmapix:close-settings-modal', onCloseSettingsModal);
    return () => {
      window.removeEventListener('mindmapix:close-right-inspector', onCloseRightInspector);
      window.removeEventListener('mindmapix:close-settings-modal', onCloseSettingsModal);
    };
  }, []);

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

    const isInteractiveControlFocused = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      return (
        el.tagName === 'BUTTON' ||
        el.tagName === 'A' ||
        el.tagName === 'SUMMARY' ||
        el.getAttribute('role') === 'button' ||
        el.getAttribute('role') === 'menuitem' ||
        el.getAttribute('role') === 'tab'
      );
    };

    const hasBlockingModalDialogOpen = (): boolean => {
      if (settingsOpen || guidesOpen || horizonOpen || quickSeedDropOpen || vaultDialog !== null)
        return true;
      if (typeof document === 'undefined') return false;
      return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
    };

    const isNodeBusyByRemotePeer = (nodeId: string): boolean => {
      return collabSession?.isNodeBusyByRemotePeer(nodeId) ?? false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (presenting) return;
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.code === 'KeyS') {
        e.preventDefault();
        void handleSaveOmx(e.shiftKey);
        return;
      }

      if (mod && e.code === 'KeyO') {
        e.preventDefault();
        void handleOpenFileDialog();
        return;
      }

      if (mod && e.code === 'Comma') {
        e.preventDefault();
        setSettingsOpen((v) => !v);
        return;
      }

      if (!mod && e.altKey && e.shiftKey && e.code === 'KeyS') {
        e.preventDefault();
        setQuickSeedDropOpen((v) => !v);
        return;
      }

      if (
        isFormInputFocused(e.target) ||
        editor.store.state.editingNodeId ||
        editor.store.state.editingRelId
      ) {
        return;
      }

      if (mod && e.code === 'KeyK') {
        e.preventDefault();
        setOutlineOpen((v) => {
          const next = !v;
          if (next) setHistoryOpen(false);
          return next;
        });
        return;
      }

      if (!mod && e.altKey && !e.shiftKey && e.code === 'KeyH') {
        e.preventDefault();
        setHistoryOpen((v) => {
          const next = !v;
          if (next) setOutlineOpen(false);
          return next;
        });
        return;
      }

      if (!mod && e.altKey && !e.shiftKey && e.code === 'KeyG') {
        e.preventDefault();
        setGuidesOpen((v) => !v);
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

      // Не перехватываем хоткеи редактирования холста, пока открыт модальный диалог
      if (hasBlockingModalDialogOpen()) {
        return;
      }

      // Если фокус стоит на кнопке/ссылке/вкладке UI — Space и Enter должны активировать её, а не холст
      if (
        isInteractiveControlFocused(e.target) &&
        (e.code === 'Space' || e.key === 'Enter') &&
        !mod &&
        !e.altKey
      ) {
        return;
      }

      if (e.code === 'Space' && !mod && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyA') {
        e.preventDefault();
        editor.selectAllVisible();
        return;
      }

      if (!mod && e.altKey && !e.shiftKey && e.code === 'KeyV') {
        e.preventDefault();
        editor.setCanvasTool('select');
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

      if (mod && !e.altKey && (e.code === 'Equal' || e.code === 'NumpadAdd' || e.key === '+')) {
        e.preventDefault();
        const pane = splitContainerRef.current?.querySelector('.editor-map-pane');
        const cx = (pane ? pane.clientWidth : window.innerWidth) / 2;
        const cy = (pane ? pane.clientHeight : window.innerHeight) / 2;
        editor.zoomAtScreenPoint(1.18, cx, cy);
        return;
      }

      if (mod && !e.altKey && (e.code === 'Minus' || e.code === 'NumpadSubtract')) {
        e.preventDefault();
        const pane = splitContainerRef.current?.querySelector('.editor-map-pane');
        const cx = (pane ? pane.clientWidth : window.innerWidth) / 2;
        const cy = (pane ? pane.clientHeight : window.innerHeight) / 2;
        editor.zoomAtScreenPoint(0.84, cx, cy);
        return;
      }

      if ((mod && e.key === '0') || (!mod && !e.altKey && e.code === 'KeyF')) {
        e.preventDefault();
        const pane = splitContainerRef.current?.querySelector('.editor-map-pane');
        const w = pane ? pane.clientWidth : window.innerWidth;
        const h = pane ? pane.clientHeight : window.innerHeight;
        editor.fitToViewport(w, h);
        return;
      }

      if (!mod && !e.altKey && e.shiftKey && e.code === 'KeyM') {
        const curView = editor.store.state.doc.settings.viewMode ?? 'organic';
        if (curView !== 'radial' && curView !== 'capture') {
          e.preventDefault();
          const curDoc = editor.store.state.doc;
          const pane = getVisibleMapPaneSize();
          const curMode = appSettingsStore.state.minimapMode;
          const isOverflowing = doesMapOverflowViewport(curDoc, pane.width, pane.height);
          const isVisible = shouldShowMinimap(curMode, curDoc, pane.width, pane.height);
          updateAppSettings({
            minimapMode: resolveNextMinimapModeOnToggle(curMode, isVisible, isOverflowing),
          });
          return;
        }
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

      if (
        !mod &&
        e.altKey &&
        !e.shiftKey &&
        editor.store.state.doc.settings.viewMode !== 'capture'
      ) {
        if (e.code === 'Digit0') {
          e.preventDefault();
          editor.expandAll();
          return;
        }
        if (
          e.code === 'Digit1' ||
          e.code === 'Digit2' ||
          e.code === 'Digit3' ||
          e.code === 'Digit4'
        ) {
          e.preventDefault();
          const level = Number(e.code.replace('Digit', ''));
          editor.collapseToLevel(level);
          return;
        }
      }

      if (!selectedId) {
        if (selectedRelIds.length === 0 && !mod && !e.altKey) {
          if (e.key === 'Escape' && editor.store.state.canvasTool === 'select') {
            e.preventDefault();
            editor.setCanvasTool('pan');
            return;
          }
          if (e.code === 'KeyV' || e.code === 'KeyM') {
            e.preventDefault();
            editor.setCanvasTool('select');
            return;
          }
          if (e.code === 'KeyH') {
            e.preventDefault();
            editor.setCanvasTool('pan');
            return;
          }
        }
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

      if (!mod && e.altKey && activeIds.length >= 2) {
        if (e.code === 'BracketRight') {
          e.preventDefault();
          editor.reorderSiblingNodes(activeIds, e.shiftKey ? 'sort-cw' : 'rotate-cw');
          return;
        }
        if (e.code === 'BracketLeft') {
          e.preventDefault();
          editor.reorderSiblingNodes(activeIds, e.shiftKey ? 'sort-ccw' : 'rotate-ccw');
          return;
        }
      }

      if (mod && e.shiftKey && e.key === 'Enter') {
        e.preventDefault();
        editor.addChildNode(selectedId, 'box');
        return;
      }

      if (e.key === 'Tab' || e.key === 'Insert') {
        e.preventDefault();
        if (
          e.key === 'Tab' &&
          isFreeRootNode(editor.store.state.doc, selectedId) &&
          selectedNode.presentation === 'sticky-note'
        ) {
          editor.addSiblingNode(selectedId);
        } else {
          editor.addChildNode(selectedId, resolveInheritedChildKind(selectedNode), {
            inheritParentStyle: true,
          });
        }
        return;
      }

      if (!mod && e.altKey && e.shiftKey && e.code === 'KeyM') {
        e.preventDefault();
        handleOpenSendToMap(activeIds);
        return;
      }

      if (mod && e.shiftKey && !e.altKey && e.code === 'KeyC') {
        e.preventDefault();
        const packet = extractSubtreePacket(editor.store.state.doc, activeIds, {
          includeSubtree: false,
          mode: 'copy',
          recordLineage: true,
        });
        if (packet) {
          writeSubtreeToCrossMapClipboard(packet, { safeMode: isSafeMode });
          void navigator.clipboard?.writeText?.(packet.markdownPreview).catch(() => {});
          flashDiskFeedback(
            format('Скопировано узлов: {count}', { count: Object.keys(packet.nodes).length }),
          );
        }
        return;
      }

      if (!mod && e.altKey && !e.shiftKey && (e.key === 'Enter' || e.code === 'KeyN')) {
        e.preventDefault();
        openNodeNotePreview(selectedId);
        return;
      }

      const siblingShortcut = mod && !e.shiftKey && !e.altKey && e.code === 'KeyD' &&
        selectedNode.parentId && activeIds.length === 1;
      if ((e.key === 'Enter' && !mod && !e.altKey) || siblingShortcut) {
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
        editor.toggleCollapseNodes(activeIds, { recursive: e.shiftKey });
        return;
      }

      if (!mod && e.altKey && e.code === 'Minus') {
        e.preventDefault();
        const curNodes = editor.store.state.doc.nodes;
        const toCollapse = activeIds.filter(
          (id) => curNodes[id] && curNodes[id]!.childrenIds.length > 0 && !curNodes[id]!.collapsed,
        );
        if (toCollapse.length > 0) {
          editor.toggleCollapseNodes(toCollapse, { recursive: e.shiftKey });
        }
        return;
      }

      if (!mod && e.altKey && e.code === 'Equal') {
        e.preventDefault();
        const curNodes = editor.store.state.doc.nodes;
        const toExpand = activeIds.filter(
          (id) => curNodes[id] && curNodes[id]!.childrenIds.length > 0 && curNodes[id]!.collapsed,
        );
        if (toExpand.length > 0) {
          editor.toggleCollapseNodes(toExpand, { recursive: e.shiftKey });
        }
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
          e.preventDefault();
          editor.startEditing(selectedId, false, e.key);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };

    const onWindowBlur = () => {
      setSpacePressed(false);
    };

    // Блокируем случайный браузерный page-zoom (Ctrl/Cmd + wheel и pinch-to-zoom на трекпаде)
    // когда курсор находится над шапкой, доком или боковыми панелями — но пропускаем pinch-out,
    // если браузер уже увеличен через Visual Viewport zoom (иначе пользователь застрянет в нём).
    const onGlobalWheel = (e: WheelEvent) => {
      if (shouldAllowBrowserPinchZoomOut(e)) {
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    };

    const onGestureBlock = (e: Event) => {
      if (getBrowserVisualViewportScale() <= VISUAL_VIEWPORT_ZOOM_THRESHOLD) {
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('wheel', onGlobalWheel, { passive: false });
    window.addEventListener('gesturestart', onGestureBlock, { passive: false });
    window.addEventListener('gesturechange', onGestureBlock, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('wheel', onGlobalWheel);
      window.removeEventListener('gesturestart', onGestureBlock);
      window.removeEventListener('gesturechange', onGestureBlock);
    };
  }, [
    collabSession,
    editor,
    guidesOpen,
    handleOpenFileDialog,
    handleOpenSendToMap,
    handleSaveOmx,
    horizonOpen,
    isSafeMode,
    openNodeNotePreview,
    presenting,
    quickSeedDropOpen,
    settingsOpen,
    vaultDialog,
  ]);

  const hasInviteHash =
    typeof window !== 'undefined' && collabSession
      ? collabSession.hasInviteInLocationHash(window.location.hash)
      : false;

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
        {t('Загрузка карты…')}
      </div>
    );
  }

  // Гостевой экран рукопожатия из плагина коллаборации, пока первичная копия карты ещё скачивается
  if (!bundle && !syncedInitialDoc && hasInviteHash && collabSession) {
    return (
      <>
        {collabSession.renderGuestHandshakeScreen({
          onNavigateDashboard: returnHome,
          onRetryJoin: () => {
            if (typeof window !== 'undefined') {
              void collabSession.joinFromLocationHash({
                hash: window.location.hash,
                hasLocalMap: false,
              });
            }
          },
        })}
      </>
    );
  }

  if (isSafeMode && safeSession?.locked) {
    return (
      <VaultLockOverlay
        session={safeSession}
        dark={shellIsDark}
        onUnlocked={() => {
          const unlocked = loadEphemeralBundle(mapId);
          if (unlocked) {
            initializedMapIdRef.current = unlocked.document.id;
            editor.loadDocument(unlocked.document);
            queryClient.setQueryData(mapQueryKeys.detail(mapId), unlocked);
          }
        }}
        onCloseVault={() => {
          closeEphemeralSession(mapId);
          queryClient.removeQueries({ queryKey: mapQueryKeys.detail(mapId) });
          returnHome();
        }}
      />
    );
  }

  if (isSafeMode && !safeSession) {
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
          padding: 20,
          textAlign: 'center',
        }}
      >
        <LockKeyhole size={28} />
        <div style={{ fontSize: 17, fontWeight: 650 }}>{t('Сейф-сессия закрыта')}</div>
        <div style={{ fontSize: 13, maxWidth: 420, opacity: 0.78 }}>
          {t(
            'Зашифрованные карты живут только в оперативной памяти вкладки и автоматически очищаются при перезагрузке. Откройте защищённый .omx файл заново.',
          )}
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void navigate({ to: '/', search: { view: search.view } })}
          >
            {t('Вернуться в Мои карты')}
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
        <div style={{ fontSize: 17, fontWeight: 650 }}>
          {t('Карта не найдена в локальном хранилище')}
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void navigate({ to: '/', search: { view: search.view } })}
        >
          {t('Вернуться в Мои карты')}
        </button>
      </div>
    );
  }

  return (
    <div
      className="editor-shell"
      data-theme={shellIsDark ? 'dark' : undefined}
      data-onboarding-beacon={activeOnboardingBeacon ?? pulsedWhisperBeacon ?? undefined}
      onDragOver={(e) => e.preventDefault()}
      onDrop={async (e) => {
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (!file) return;
        if (isSupportedImportFileName(file.name)) {
          await handleOpenOrRestoreFile(file);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={importAccept}
        style={{ display: 'none' }}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          await handleOpenOrRestoreFile(file);
        }}
      />

      <div ref={splitContainerRef} className="editor-split-layout">
        <div className="editor-map-pane">
          {!presenting && (
            <EditorToolbars
              editor={editor}
              collabToolbarSlot={collabSession?.renderToolbarControl()}
              breadcrumbs={breadcrumbs}
              portalOrigin={portalOrigin}
              onReturnToPortalOrigin={
                portalOrigin
                  ? () =>
                      void handleOpenLinkedMap(portalOrigin.mapId, portalOrigin.nodeId, {
                        isReturnJump: true,
                      })
                  : undefined
              }
              currentWorkspace={currentWorkspace ?? null}
              workspaceMaps={workspaceSiblingMaps}
              currentMapId={mapId}
              onSwitchWorkspaceMap={(targetId) =>
                void handleOpenLinkedMap(targetId, undefined, { recordPortalOrigin: false })
              }
              onOpenMapInSplit={handleOpenArbitraryMapInSplit}
              pluginExporters={pluginExporters}
              onRunPluginExporter={(exporter) => void handleRunPluginExporter(exporter)}
              inspectorOpen={inspectorOpen}
              outlineOpen={outlineOpen}
              historyOpen={historyOpen}
              horizonOpen={horizonOpen}
              rootsPopoverOpen={rootsPopoverOpen}
              onToggleInspector={() =>
                setInspectorOpen((v) => {
                  const next = !v;
                  if (next) {
                    setFilePreview(null);
                    setReferenceSplit(null);
                    editor.setNarrativeSplitOpen(false);
                  }
                  return next;
                })
              }
              narrativeSplitOpen={narrativeSplitOpen}
              onToggleNarrativeSplit={() => {
                const next = !editor.store.state.narrativeSplitOpen;
                if (next) {
                  setInspectorOpen(false);
                  setFilePreview(null);
                  setReferenceSplit(null);
                }
                editor.setNarrativeSplitOpen(next);
              }}
              onToggleOutline={() =>
                setOutlineOpen((v) => {
                  const next = !v;
                  if (next) setHistoryOpen(false);
                  return next;
                })
              }
              onToggleHistory={
                isSafeMode
                  ? () =>
                      flashDiskFeedback(
                        t('Снимки истории отключены в Сейф-режиме (без записи в IndexedDB)'),
                      )
                  : () =>
                      setHistoryOpen((v) => {
                        const next = !v;
                        if (next) setOutlineOpen(false);
                        return next;
                      })
              }
              onToggleHorizon={() => {
                setRootsPopoverOpen(false);
                setHorizonOpen((v) => {
                  const next = !v;
                  if (next) {
                    const curSel = editor.store.state.selectedNodeIds;
                    setPickedHorizonNodeIds(curSel.length > 0 ? [...curSel] : []);
                  } else {
                    setPickingRootNodes(false);
                  }
                  return next;
                });
              }}
              onToggleRootsPopover={() => {
                setHorizonOpen(false);
                setPickingRootNodes(false);
                setRootsPopoverOpen((v) => !v);
              }}
              onSendNodesToHorizon={handleSendNodesToHorizon}
              onStartPresentation={() => setPresenting(true)}
              onNavigateDashboard={returnHome}
              onCreateNewMap={async () => {
                const doc = await createMapMutation.mutateAsync({
                  withStarterBranches: false,
                  workspaceId: docWorkspaceId,
                });
                void navigate({
                  to: '/map/$mapId',
                  params: { mapId: doc.id },
                  search: ({ view }) => ({ view }),
                });
              }}
              onOpenFileDialog={() => void handleOpenFileDialog()}
              onSaveOmx={() => void handleSaveOmx(false)}
              onSaveOmxAs={() => void handleSaveOmx(true)}
              onSaveEncryptedOmx={() => setVaultDialog({ mode: 'encrypt' })}
              isSafeMode={isSafeMode}
              onManageSafeKeys={() => setVaultDialog({ mode: 'keys' })}
              linkedDiskFileName={isSafeMode ? safeSession?.fileName ?? null : linkedDiskFileName}
              diskSaveFeedback={diskSaveFeedback}
              onExportWorkspaceBackup={isSafeMode ? undefined : () => openBackup()}
              onExportPdf={() => void handleExportPdf()}
              onPrintVectorPdf={handlePrintVectorPdf}
              onExportSvg={handleExportSvg}
              onExportPng={() => void handleExportPng()}
              onExportOpml={handleExportOpml}
              onFitScreen={() => {
                const pane = splitContainerRef.current?.querySelector('.editor-map-pane');
                const w = pane ? pane.clientWidth : window.innerWidth;
                const h = pane ? pane.clientHeight : window.innerHeight;
                editor.fitToViewport(w, h);
              }}
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenGuides={() => setGuidesOpen(true)}
            />
          )}

          {outlineOpen && !presenting && (
            <OutlineDrawer
              editor={editor}
              onClose={() => setOutlineOpen(false)}
              onSwitchToHistory={() => {
                setOutlineOpen(false);
                setHistoryOpen(true);
              }}
            />
          )}

          {historyOpen && !presenting && (
            <HistoryDrawer
              editor={editor}
              snapshotsRevision={snapshotsRevision}
              onClose={() => setHistoryOpen(false)}
              onSwitchToOutline={() => {
                setHistoryOpen(false);
                setOutlineOpen(true);
              }}
              onForkSnapshotAsMap={handleForkSnapshotAsMap}
            />
          )}

          {horizonOpen && !presenting && (
            <HorizonSurfaceSheet
              editor={editor}
              workspaces={allWorkspaces}
              currentWorkspaceId={docWorkspaceId}
              localParticipant={collabSnapshot.localParticipant}
              circleParticipants={collabSnapshot.participants}
              pickingRootNodes={pickingRootNodes}
              pickedNodeIds={pickedHorizonNodeIds}
              onTogglePickingRootNodes={() => setPickingRootNodes((v) => !v)}
              onChangePickedNodeIds={setPickedHorizonNodeIds}
              onSproutPossibility={handleSproutPossibility}
              onOpenSpawnedMap={(targetId) => void handleOpenLinkedMap(targetId)}
              onOpenRootsPopover={() => {
                setHorizonOpen(false);
                setPickingRootNodes(false);
                setRootsPopoverOpen(true);
              }}
              onPublishFieldProposals={(proposals) => {
                for (const p of proposals) {
                  collabSession?.upsertFieldProposal?.(p);
                }
              }}
              onClose={() => {
                setHorizonOpen(false);
                setPickingRootNodes(false);
              }}
            />
          )}

          {rootsPopoverOpen && !presenting && (
            <RootsPopover
              editor={editor}
              availableMaps={allMaps}
              onNavigateToRootMap={(srcMapId, focusNodeId) =>
                void handleOpenLinkedMap(srcMapId, focusNodeId)
              }
              onOpenReferenceSplit={handleOpenReferenceSplit}
              onClose={() => setRootsPopoverOpen(false)}
            />
          )}

          {activeProjectionStageOptic && !presenting ? (
            activeProjectionStageOptic.meta.renderProjectionStage?.({
              doc: editor.store.state.doc,
              editor,
              isDark: shellIsDark,
              collabSession,
              onSendNodesToHorizon: handleSendNodesToHorizon,
              onSproutForkVariant: handleSproutForkVariant,
              onExitProjection: () => editor.setActiveProjectionOptic(null),
            })
          ) : viewMode === 'radial' && !presenting ? (
            <RadialMapView editor={editor} availableMaps={allMaps} spacePressed={spacePressed} />
          ) : viewMode === 'capture' && !presenting ? (
            <FastCaptureView
              editor={editor}
              collabSession={collabSession}
              spacePressed={spacePressed}
            />
          ) : (
            <MindMapCanvas
              onboardingNodeId={onboardingNodeId}
              editor={editor}
              collabSession={collabSession}
              spacePressed={spacePressed}
              onOpenMarkdownNote={(noteId) => openNodeNotePreview(noteId, { edit: false })}
              onOpenInspectorTab={(tab) => {
                setFilePreview(null);
                setReferenceSplit(null);
                editor.setNarrativeSplitOpen(false);
                setInspectorOpen(true);
                setInspectorTab(tab);
              }}
              onOpenAttachedFiles={(files, activeIndex, sourceLabel) => {
                setReferenceSplit(null);
                editor.setNarrativeSplitOpen(false);
                handleOpenAttachedFiles(files, activeIndex, sourceLabel);
              }}
              onOpenLinkedMap={handleOpenLinkedMap}
              onOpenLinkedMapInSplit={handleOpenLinkedMapInSplit}
              onNestCentralAsSubmap={handleNestCentralAsSubmap}
              onPickHorizonRootNode={handlePickHorizonRootNode}
              onSproutForkVariant={handleSproutForkVariant}
              onSendNodesToHorizon={handleSendNodesToHorizon}
              onOpenSendToMap={handleOpenSendToMap}
              onTransferFeedback={flashDiskFeedback}
              referenceSplitActive={Boolean(!filePreview && referenceSplit && !presenting)}
              availableMaps={allMaps}
            />
          )}

          {!presenting &&
            !activeProjectionStageOptic &&
            viewMode !== 'radial' &&
            viewMode !== 'capture' && (
              <CanvasMinimap
                editor={editor}
                inspectorOpen={inspectorOpen}
                onFitScreen={() => {
                  const pane = splitContainerRef.current?.querySelector('.editor-map-pane');
                  const w = pane ? pane.clientWidth : window.innerWidth;
                  const h = pane ? pane.clientHeight : window.innerHeight;
                  editor.fitToViewport(w, h);
                }}
              />
            )}

          {!presenting &&
            (Boolean(activeProjectionStageOptic) ||
              viewMode === 'radial' ||
              viewMode === 'capture') &&
            canvasOverlays.map((ov) =>
              ov.renderHudOverlay ? (
                <React.Fragment key={`stage-hud-overlay-${ov.id}`}>
                  {ov.renderHudOverlay({
                    doc: editor.store.state.doc,
                    editor,
                    isDark: shellIsDark,
                    collabSession,
                    onOpenLinkedMap: handleOpenLinkedMap,
                    availableMaps: allMaps,
                    onOpenAttachedFiles: (files, activeIndex, sourceLabel) => {
                      setReferenceSplit(null);
                      editor.setNarrativeSplitOpen(false);
                      handleOpenAttachedFiles(files, activeIndex, sourceLabel);
                    },
                    onOpenInspectorTab: (tab) => {
                      setFilePreview(null);
                      setReferenceSplit(null);
                      editor.setNarrativeSplitOpen(false);
                      setInspectorOpen(true);
                      setInspectorTab(tab);
                    },
                    onSproutForkVariant: handleSproutForkVariant,
                    onSendNodesToHorizon: handleSendNodesToHorizon,
                  })}
                </React.Fragment>
              ) : null,
            )}

          {inspectorOpen && !presenting && (
            <NodeInspector
              editor={editor}
              activeTab={inspectorTab}
              onTabChange={setInspectorTab}
              onClose={() => setInspectorOpen(false)}
              onOpenAttachedFiles={(files, activeIndex, sourceLabel) => {
                setReferenceSplit(null);
                handleOpenAttachedFiles(files, activeIndex, sourceLabel);
              }}
              onOpenNodeContent={(nid) => openNodeNotePreview(nid, { edit: false })}
              availableMaps={allMaps}
              workspaces={allWorkspaces}
              onOpenLinkedMap={(targetId) => void handleOpenLinkedMap(targetId)}
              onExtractSubmap={(nid, clear) => void handleExtractSubmap(nid, clear)}
              onSendNodesToHorizon={handleSendNodesToHorizon}
              onOpenSendToMap={handleOpenSendToMap}
              onSproutForkVariant={handleSproutForkVariant}
            />
          )}

          {!presenting && (
            <>
              <InteractiveOnboardingHud
                editor={editor}
                hasOpenedSplitPreview={hasOpenedSplitPreview}
                collabSnapshot={collabSnapshot}
                onActiveBeaconChange={setActiveOnboardingBeacon}
                onTargetNodeChange={setOnboardingNodeId}
                splitPreviewFile={filePreview?.files[filePreview.activeIndex]}
                onOpenHorizon={() => setHorizonOpen(true)}
                onOpenGuides={() => setGuidesOpen(true)}
              />
              <ContextualWhisperToast
                editor={editor}
                hasOpenedSplitPreview={hasOpenedSplitPreview}
                onPulseBeacon={(beacon) => {
                  setPulsedWhisperBeacon(beacon);
                  window.setTimeout(() => {
                    setPulsedWhisperBeacon((cur) => (cur === beacon ? null : cur));
                  }, 4200);
                }}
              />
            </>
          )}
        </div>

        {webResource && showWebResource && (
          <>
            <div className="editor-split-resizer" role="separator" aria-orientation="vertical"
              aria-label={t('Изменить ширину веб-ресурса')} onPointerDown={startSplitResize} />
            <WebResourcePane request={webResource} widthPercent={splitWidthPct} onClose={closeWebResource} />
          </>
        )}
        {filePreview && !presenting && (
          <>
            <div
              className="editor-split-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label={t('Изменить ширину панели просмотра файла')}
              onPointerDown={startSplitResize}
            />
            {filePreview.noteId ? (
              <NodeContentSplitPane
                editor={editor}
                nodeId={filePreview.noteId}
                activeTab={filePreview.contentTab ?? { kind: 'note' }}
                pinned={Boolean(filePreview.pinned)}
                initialEditMode={filePreview.initialEditMode}
                openNonce={filePreview.openNonce}
                isDark={shellIsDark}
                widthPercent={splitWidthPct}
                collabSession={collabSession}
                onTabChange={(nextTab) =>
                  setFilePreview((prev) => {
                    if (!prev) return null;
                    const targetNode = prev.noteId
                      ? editor.store.state.doc.nodes[prev.noteId]
                      : undefined;
                    const nodeFiles = targetNode?.attachments.attachedFiles ?? [];
                    const idx =
                      nextTab.kind === 'file'
                        ? Math.max(0, nodeFiles.findIndex((f) => f.id === nextTab.fileId))
                        : 0;
                    return {
                      ...prev,
                      contentTab: nextTab,
                      files: nextTab.kind === 'file' ? nodeFiles : [],
                      activeIndex: idx,
                      initialEditMode: false,
                    };
                  })
                }
                onTogglePin={() =>
                  setFilePreview((prev) => (prev ? { ...prev, pinned: !prev.pinned } : null))
                }
                onOpenInspector={() => {
                  editor.selectNode(filePreview.noteId!);
                  setFilePreview(null);
                  setInspectorTab('content');
                  setInspectorOpen(true);
                }}
                onClose={() => setFilePreview(null)}
                onExtractFileToCanvas={handleExtractFileToCanvas}
                onExtractNoteToBranches={(nid, selectedText) => {
                  const target = editor.store.state.doc.nodes[nid];
                  if (!target || target.locked) return;
                  const source = selectedText ?? markdownSource(target.attachments.notesHtml);
                  const items = parseMarkdownToBranchTree(source);
                  if (items.length > 0) {
                    editor.sproutBranchesFromMarkdown(nid, items);
                  }
                }}
                onFoldChildrenIntoNote={(nid) => {
                  editor.foldChildrenIntoNote(nid);
                }}
                onCreateLinkedSubmap={async ({ ownerNodeId, submapDoc }) => {
                  const sourceDoc = editor.store.state.doc;
                  const activePreviewFile =
                    filePreview?.files[filePreview.activeIndex] ?? filePreview?.files[0];
                  const newAssets: Record<string, Uint8Array> = {};
                  if (activePreviewFile) {
                    const cached = getCachedAssetBytes(sourceDoc.id, activePreviewFile.assetId);
                    let fileBytes = cached?.bytes;
                    if (!fileBytes) {
                      const loaded = await mapRepository.loadMapWithAssets(sourceDoc.id);
                      fileBytes = loaded?.assetBlobs[activePreviewFile.assetId];
                    }
                    if (fileBytes && fileBytes.byteLength > 0) {
                      newAssets[activePreviewFile.assetId] = fileBytes;
                    }
                    if (sourceDoc.assets[activePreviewFile.assetId] && !submapDoc.assets[activePreviewFile.assetId]) {
                      submapDoc.assets[activePreviewFile.assetId] = structuredClone(
                        sourceDoc.assets[activePreviewFile.assetId]!,
                      );
                    }
                    const subRoot = submapDoc.nodes[submapDoc.rootIds[0] ?? ''];
                    if (subRoot) {
                      const existingFiles = subRoot.attachments.attachedFiles ?? [];
                      if (!existingFiles.some((f) => f.assetId === activePreviewFile.assetId)) {
                        subRoot.attachments.attachedFiles = [
                          ...existingFiles,
                          { ...activePreviewFile },
                        ];
                      }
                      for (const node of Object.values(submapDoc.nodes)) {
                        const anchor = node.pluginData?.sourceAnchor as
                          | { assetId?: string; ownerNodeId?: string }
                          | undefined;
                        if (anchor && anchor.assetId === activePreviewFile.assetId) {
                          anchor.ownerNodeId = subRoot.id;
                        }
                      }
                    }
                  }
                  await mapRepository.saveMap(submapDoc, newAssets);
                  editor.linkNodeToSubmap(ownerNodeId, submapDoc.id, submapDoc.meta.title);
                  await mapRepository.saveMap(editor.store.state.doc);
                  void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
                }}
              />
            ) : (
            <FilePreviewSplitPane
              docId={editor.store.state.doc.id}
              request={filePreview}
              isDark={shellIsDark}
              widthPercent={splitWidthPct}
              onSelectIndex={(idx) =>
                setFilePreview((prev) => (prev ? { ...prev, activeIndex: idx } : null))
              }
              onClose={() => setFilePreview(null)}
              onExtractFileToCanvas={handleExtractFileToCanvas}
              editor={editor}
              collabSession={collabSession}
              onCreateLinkedSubmap={async ({ ownerNodeId, submapDoc }) => {
                const sourceDoc = editor.store.state.doc;
                const activePreviewFile =
                  filePreview?.files[filePreview.activeIndex] ?? filePreview?.files[0];
                const newAssets: Record<string, Uint8Array> = {};
                if (activePreviewFile) {
                  const cached = getCachedAssetBytes(sourceDoc.id, activePreviewFile.assetId);
                  let fileBytes = cached?.bytes;
                  if (!fileBytes) {
                    const loaded = await mapRepository.loadMapWithAssets(sourceDoc.id);
                    fileBytes = loaded?.assetBlobs[activePreviewFile.assetId];
                  }
                  if (fileBytes && fileBytes.byteLength > 0) {
                    newAssets[activePreviewFile.assetId] = fileBytes;
                  }
                  if (sourceDoc.assets[activePreviewFile.assetId] && !submapDoc.assets[activePreviewFile.assetId]) {
                    submapDoc.assets[activePreviewFile.assetId] = structuredClone(
                      sourceDoc.assets[activePreviewFile.assetId]!,
                    );
                  }
                  const subRoot = submapDoc.nodes[submapDoc.rootIds[0] ?? ''];
                  if (subRoot) {
                    const existingFiles = subRoot.attachments.attachedFiles ?? [];
                    if (!existingFiles.some((f) => f.assetId === activePreviewFile.assetId)) {
                      subRoot.attachments.attachedFiles = [
                        ...existingFiles,
                        { ...activePreviewFile },
                      ];
                    }
                    // Перепривязываем sourceAnchor.ownerNodeId на корень подкарты, где теперь лежит файл
                    for (const node of Object.values(submapDoc.nodes)) {
                      const anchor = node.pluginData?.sourceAnchor as
                        | { assetId?: string; ownerNodeId?: string }
                        | undefined;
                      if (anchor && anchor.assetId === activePreviewFile.assetId) {
                        anchor.ownerNodeId = subRoot.id;
                      }
                    }
                  }
                }
                await mapRepository.saveMap(submapDoc, newAssets);
                editor.linkNodeToSubmap(ownerNodeId, submapDoc.id, submapDoc.meta.title);
                await mapRepository.saveMap(editor.store.state.doc);
                void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
              }}
            />
            )}
          </>
        )}

        {!filePreview && referenceSplit && !presenting && (
          <>
            <div
              className="editor-split-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label={t('Изменить ширину справочной панели корней')}
              onPointerDown={startSplitResize}
            />
            <ReferenceMapSplitPane
              request={referenceSplit}
              widthPercent={splitWidthPct}
              activeEditor={editor}
              availableMaps={allMaps}
              workspaces={allWorkspaces}
              onSwitchReferenceMap={handleOpenArbitraryMapInSplit}
              onSourceMapSaved={() => {
                void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
              }}
              onPlantNodeAsSeed={(seed) => {
                editor.plantExternalSeedNode({
                  text: seed.text,
                  notesHtml: seed.notesHtml,
                });
              }}
              onOpenFullMap={(srcMapId, focusId) =>
                void handleOpenLinkedMap(srcMapId, focusId)
              }
              onClose={() => setReferenceSplit(null)}
            />
          </>
        )}

        {!filePreview && !referenceSplit && narrativeSplitOpen && !presenting && (
          <>
            <div
              className="editor-split-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label={t('Изменить ширину панели маршрута рассказа')}
              onPointerDown={startSplitResize}
            />
            <NarrativeThreadSplitPane
              editor={editor}
              widthPercent={splitWidthPct}
              isDark={shellIsDark}
              onStartPresentation={() => {
                if (viewMode === 'radial' || viewMode === 'capture') {
                  editor.setViewMode('organic');
                }
                setPresenting(true);
              }}
              onOpenSourceAnchor={(anchor) => {
                const curDoc = editor.store.state.doc;
                const owner = anchor.ownerNodeId
                  ? curDoc.nodes[anchor.ownerNodeId]
                  : Object.values(curDoc.nodes).find((n) =>
                      (n.attachments.attachedFiles ?? []).some((f) => f.assetId === anchor.assetId),
                    );
                const files = owner?.attachments.attachedFiles ?? [];
                const idx = files.findIndex((f) => f.assetId === anchor.assetId);
                if (files.length > 0 && idx >= 0) {
                  editor.setNarrativeSplitOpen(false);
                  handleOpenAttachedFiles(files, idx, owner?.text);
                }
              }}
              onOpenLinkedMap={(targetId) => void handleOpenLinkedMap(targetId)}
              onClose={() => editor.setNarrativeSplitOpen(false)}
            />
          </>
        )}
      </div>

      {presenting && (
        <PresentationOverlay editor={editor} onExit={() => setPresenting(false)} />
      )}

      {browserPinchViewport && !browserPinchHintDismissed && (
        <div
          role="status"
          data-testid="browser-pinch-zoom-banner"
          style={{
            position: 'fixed',
            left: browserPinchViewport.offsetLeft + 12 / browserPinchViewport.scale,
            top:
              browserPinchViewport.offsetTop +
              browserPinchViewport.height -
              12 / browserPinchViewport.scale,
            transform: `translateY(-100%) scale(${1 / browserPinchViewport.scale})`,
            transformOrigin: 'bottom left',
            zIndex: 9999,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            maxWidth: 520,
            padding: '8px 12px',
            borderRadius: 12,
            background: shellIsDark ? 'rgba(30, 41, 59, 0.96)' : 'rgba(255, 251, 235, 0.96)',
            border: shellIsDark
              ? '1px solid rgba(250, 204, 21, 0.45)'
              : '1px solid rgba(217, 119, 6, 0.4)',
            color: shellIsDark ? '#fef3c7' : '#78350f',
            boxShadow: '0 10px 28px rgba(0, 0, 0, 0.32)',
            fontSize: 12.5,
            lineHeight: 1.35,
            backdropFilter: 'blur(12px)',
          }}
        >
          <span>
            <strong>
              {format('Браузерный pinch-zoom ({scale}%)', {
                scale: Math.round(browserPinchViewport.scale * 100),
              })}
            </strong>{' '}
            {t(
              '— в меню браузера остаётся 100%. Сведите 2 пальца на трекпаде или сделайте 2× тап 2 пальцами, чтобы вернуть масштаб.',
            )}
          </span>
          <button
            type="button"
            onClick={() => setBrowserPinchHintDismissed(true)}
            title={t('Скрыть подсказку')}
            style={{
              border: 'none',
              background: 'transparent',
              color: 'inherit',
              cursor: 'pointer',
              fontSize: 15,
              lineHeight: 1,
              padding: '2px 4px',
              opacity: 0.8,
              flexShrink: 0,
            }}
          >
            ×
          </button>
        </div>
      )}

      {!backup && !isSafeMode && <CopyWarning open={() => openBackup()} />}
      {isSafeMode && safeSession && !safeSession.locked && !presenting && (
        <div
          className={'mm-safe-banner' + (shellIsDark ? ' dark' : '')}
          role="region"
          aria-label={t('Статус Сейф-режима')}
        >
          <span className="mm-safe-banner-tag">
            <LockKeyhole size={13} />
            {t('Сейф (RAM)')}
          </span>
          <span
            className={'mm-safe-banner-status' + (safeSession.dirty ? ' dirty' : '')}
            title={safeSession.fileName}
          >
            {safeSession.fileName} · {safeSession.dirty ? t('не сохранено') : t('сохранено')}
          </span>
          <button
            type="button"
            className={'mm-safe-pill-btn' + (safeSession.dirty ? ' primary' : '')}
            onClick={() => void handleSaveOmx(false)}
          >
            <Save size={12} />
            ⌘S
          </button>
          <button
            type="button"
            className="mm-safe-pill-btn"
            onClick={() => setVaultDialog({ mode: 'keys' })}
          >
            <KeyRound size={12} />
            {t('Ключи')}
          </button>
          <button type="button" className="mm-safe-pill-btn" onClick={handleLockSafeNow}>
            <LockKeyhole size={12} />
            {t('Блок')}
          </button>
          <button
            type="button"
            className="mm-safe-pill-btn"
            title={t('Закрыть сейф и очистить память')}
            onClick={() => {
              if (
                safeSession.dirty &&
                !window.confirm(
                  t(
                    'Есть несохранённые правки в Сейф-режиме. Закрыть и очистить память без сохранения?',
                  ),
                )
              ) {
                return;
              }
              closeEphemeralSession(mapId);
              queryClient.removeQueries({ queryKey: mapQueryKeys.detail(mapId) });
              returnHome();
            }}
          >
            <LogOut size={12} />
          </button>
        </div>
      )}
      {vaultDialog?.mode === 'encrypt' && (
        <EncryptedMapDialog
          mode="encrypt"
          dark={shellIsDark}
          suggestedFileName={`${sanitizeFileSlug(flushActiveEditAndGetDoc().meta.title)}.omx`}
          getOmxZipBytes={() => encodeOmxArchive(flushActiveEditAndGetDoc(), collectAllAssetBlobs())}
          canOfferSafeMigration={!isSafeMode}
          onClose={() => setVaultDialog(null)}
          onEncryptedAndSaved={(saved) => {
            flashDiskFeedback(format('Зашифрованный файл сохранён: {name}', { name: saved.fileName }));
          }}
          onSwitchToSafeAndDeleteLocal={async (saved) => {
            const sessionId = openEphemeralSession({
              omxZipBytes: saved.omxZipBytes,
              header: saved.header,
              fileKey: saved.fileKey,
              lockedBytes: saved.bytes,
              fileName: saved.fileName,
              fileHandle: saved.fileHandle,
              dirty: false,
            });
            await mapRepository.deleteMap(mapId);
            queryClient.removeQueries({ queryKey: mapQueryKeys.detail(mapId) });
            void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
            void navigate({
              to: '/map/$mapId',
              params: { mapId: sessionId },
              search: ({ view }) => ({ view }),
            });
          }}
        />
      )}
      {vaultDialog?.mode === 'unlock' && (
        <EncryptedMapDialog
          mode="unlock"
          dark={shellIsDark}
          fileName={vaultDialog.fileName}
          encryptedBytes={vaultDialog.encryptedBytes}
          fileHandle={vaultDialog.fileHandle}
          onClose={() => setVaultDialog(null)}
          onUnlocked={(unlocked) => {
            const sessionId = openEphemeralSession({
              omxZipBytes: unlocked.omxZipBytes,
              header: unlocked.header,
              fileKey: unlocked.fileKey,
              lockedBytes: unlocked.lockedBytes,
              fileName: unlocked.fileName,
              fileHandle: unlocked.fileHandle,
              dirty: false,
            });
            setVaultDialog(null);
            void navigate({
              to: '/map/$mapId',
              params: { mapId: sessionId },
              search: ({ view }) => ({ view }),
            });
          }}
        />
      )}
      {vaultDialog?.mode === 'keys' && isSafeMode && safeSession && (
        <EncryptedMapDialog
          mode="keys"
          dark={shellIsDark}
          fileName={safeSession.fileName}
          header={safeSession.header}
          getOmxZipBytes={() =>
            getEphemeralPlainOmxZip(mapId, flushActiveEditAndGetDoc(), collectAllAssetBlobs())
          }
          onClose={() => setVaultDialog(null)}
          onKeysUpdated={async (next) => {
            updateEphemeralKeys(mapId, next);
            pauseSafeAutoLockRef.current = true;
            try {
              const prepared = await prepareEphemeralSave(mapId);
              if (prepared) {
                const outcome = await saveBytesWithEphemeralHandle({
                  bytes: prepared.bytes,
                  suggestedFileName: safeSession.fileName.endsWith('.omx')
                    ? safeSession.fileName
                    : `${safeSession.fileName}.omx`,
                  handle: prepared.fileHandle,
                  forcePicker: false,
                });
                if (outcome.mode === 'disk-handle') {
                  markEphemeralSaved(mapId, {
                    fileName: outcome.fileName,
                    fileHandle: outcome.handle,
                  });
                  flashDiskFeedback(
                    format('Ключи обновлены и сохранены: {name}', { name: outcome.fileName }),
                  );
                } else if (outcome.mode === 'download') {
                  markEphemeralSaved(mapId, { fileName: outcome.fileName });
                  flashDiskFeedback(
                    format('Скачана копия с новыми ключами · {name}', { name: outcome.fileName }),
                  );
                } else {
                  flashDiskFeedback(t('Ключи обновлены в памяти — нажмите ⌘S для записи на диск'));
                }
              }
            } finally {
              pauseSafeAutoLockRef.current = false;
            }
          }}
        />
      )}
      {backup && (
        <BackupDialog request={backup.request} currentMap={backup.currentMap} workspaceId={docWorkspaceId}
          maps={allMaps} workspaces={allWorkspaces} onClose={() => setBackup(null)} />
      )}
      <AppSettingsModal
        onBackups={() => openBackup()}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        editor={editor}
      />

      <AdminWorkbenchModal />

      <QuickSeedDropOverlay
        open={quickSeedDropOpen}
        onClose={() => setQuickSeedDropOpen(false)}
        workspaceId={docWorkspaceId}
        originMapId={editor.store.state.doc.id}
        originMapTitle={docTitle}
        onSeedDropped={() => {
          const lex = resolveActiveUiLexicon(appSettings.uiLexiconId);
          flashDiskFeedback(lex.quickDropSavedFeedback);
        }}
      />

      {sendToMapNodeIds && !isSafeMode && (
        <SendToMapModal
          editor={editor}
          nodeIds={sendToMapNodeIds}
          availableMaps={allMaps}
          workspaces={allWorkspaces}
          onClose={() => setSendToMapNodeIds(null)}
          onSent={({ targetMapId, targetMapTitle, graftedCount, openInSplit }) => {
            setSendToMapNodeIds(null);
            void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
            flashDiskFeedback(
              format('Отправлено в «{title}» ({count})', {
                title: targetMapTitle,
                count: graftedCount,
              }),
            );
            if (openInSplit) {
              handleOpenArbitraryMapInSplit(targetMapId);
            }
          }}
        />
      )}

      <ScenarioGuidesModal
        open={guidesOpen}
        highlightSplitGuide={activeOnboardingBeacon === 'guides-menu'}
        currentDocId={editor.store.state.doc.id}
        creatingMap={createMapMutation.isPending}
        onClose={() => setGuidesOpen(false)}
        onOpenFilesInSplit={(files, activeIndex = 0, sourceLabel) => {
          setReferenceSplit(null);
          handleOpenAttachedFiles(files, activeIndex, sourceLabel);
        }}
        onCreateMapFromGuide={async (tpl) => {
          const created = await createMapMutation.mutateAsync({
            template: tpl.id,
            initialViewMode: tpl.initialViewMode,
            workspaceId: docWorkspaceId,
          });
          void navigate({
            to: '/map/$mapId',
            params: { mapId: created.id },
            search: ({ view }) => ({ view, guide: tpl.autoOpenRootAttachmentInSplit ? '1' : undefined }),
          });
        }}
      />
    </div>
  );
}
