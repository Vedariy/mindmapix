// SPDX-License-Identifier: MIT
import { Layers } from 'lucide-react';
import { mapSpaces } from '../../core/model/mapSpaces';
import { MapSpacesDialog } from './MapSpacesDialog';
import { LanguageMenu, SpaceMenu } from './SpaceMenu';
import { libraryChanged } from '../../io/storage/libraryChanges';

import { translate, useLanguage } from '../../core/model/interfaceLanguage';
import { MapStorage } from './MapStorage';
import { lastSearch } from '../../io/storage/discoverySnapshot';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUp,
  ArrowRight,

  ChevronDown,
  ChevronUp,
  CircleDot,
  Compass,
  CornerDownRight,
  Disc3,
  Eye,
  FileUp,
  Globe,
  GraduationCap,
  LayoutGrid,
  List,
  Mic,
  MicOff,
  Moon,
  MoreHorizontal,
  Network,
  Plus,
  RefreshCw,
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
import { rollupSubmapPulse } from '../../core/model/gardenPulseAndLod';
import { isDarkBackgroundColor, isDarkThemeId } from '../../core/model/palettes';
import {
  extractSummaryValenceHooks,
  matchSoilSeedsToHooks,
  parseEmergenceMouthInput,
} from '../../core/model/soilAndValences';
import {
  DEFAULT_WORKSPACE_ID,
  type MapSummary,
  type WorkspaceViewMode,
} from '../../core/model/types';
import { formatLexiconString } from '../../core/model/uiLexicon';
import {
  useActiveUiLexicon,
  useRegisteredOnboardingTracks,
  useRegisteredTemplates,
  useSupportedImportAccept,
} from '../../core/plugins/registry';
import type { OnboardingTrackContribution } from '../../core/plugins/types';
import {
  openAdminWorkbench,
  useAdminTuningState,
  useAdminWorkbenchGlobalShortcut,
} from '../../core/store/adminTuningStore';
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
  CORE_ONBOARDING_TRACKS,
  dismissOnboardingWelcomeBanner,
  markFirstBlankMapQuestOffered,
  startOnboardingTrack,
  useOnboardingState,
} from '../../core/store/onboardingStore';
import { importImxArchive } from '../../io/imx/imxImporter';
import { DiscoveryDialog } from './DiscoveryDialog';
import { chooseMapImport } from './importConflict';
import { BackupDialog, type BackupRequest } from './BackupDialog';
import { isWorkspaceBackupArchive } from '../../io/omx/workspaceBackupCodec';
import { isEncryptedOmx } from '../../io/omx/encryptedOmx';
import { openEphemeralSession } from '../../io/storage/ephemeralVaultSession';
import {
  type WritableFileHandleLike,
  openLocalMapFileWithPicker,
} from '../../io/storage/localFileSync';
import { EncryptedMapDialog } from '../vault/EncryptedMapDialog';
import {
  parseAnyMapFile,
  mapQueryKeys,
  mapsListQueryOptions,
  soilSeedsListQueryOptions,
  useCreateMapMutation,
  useCreateWorkspaceMutation,
  useDeleteMapMutation,
  useDeleteWorkspaceMutation,
  useDropSoilSeedMutation,
  useUpdateSoilSeedMutation,
  useImportMapFileMutation,
  useMoveMapToWorkspaceMutation,
  workspacesListQueryOptions,
} from '../../io/queries/mapQueries';
import { mapRepository } from '../../io/storage/mapRepository';
import {
  EmergenceGlyph,
  HorizonCompassGlyph,
  MycorrhizaGlyph,
  PreserveProjectGlyph,
  SoilSeedGlyph,
} from '../common/IntentionGlyphs';
import { useStarArchive } from './useStarArchive';
import { Universe } from './Universe';
import { createId } from '../../core/model/document';
import { placeDiscoveries, readLayout, layoutKey, remember, returning } from './universeModel';
import { entryVariants, useEntryVariant } from './entryVariant';
import { useEntryStudy } from './EntryStudy';
import { ThoughtPortal } from './ThoughtPortal';
import { MindMapixBrandMark } from '../common/MindMapixBrandMark';
import {
  GUIDE_CATEGORY_CHIPS,
  type GuideFilterCategoryId,
  formatComplexityBadge,
  templatesInCategory,
} from '../guides/guideCategories';
import { AdminWorkbenchModal } from '../settings/AdminWorkbenchModal';
import { AppSettingsModal } from '../settings/AppSettingsModal';
import { applyAppUpdate, useAppUpdateState } from '../../io/appUpdate';
import { MycorrhizaConstellationView } from './MycorrhizaConstellationView';
import { SoilDrawerSheet } from './SoilDrawerSheet';

const ACTIVE_WORKSPACE_STORAGE_KEY = 'mindmapix-active-workspace-v1';
const LIBRARY_LAYOUT_STORAGE_KEY = 'mindmapix-library-layout-v1';

// Смысловые символы пространств (без канцелярских бумажных папок 90-х)
const WORKSPACE_ICONS = ['🧭', '🧠', '🚀', '🔬', '📐', '🎓', '🏡', '⚡'];
const WORKSPACE_COLORS = ['#0284c7', '#7c3aed', '#059669', '#ea580c', '#db2777', '#0f766e'];
const LEGACY_CLERICAL_ICONS = new Set(['📁', '📂', '🗂️', '🗂']);

type StarterTab = 'templates' | 'tracks' | 'examples';
type LibraryLayout = 'grid' | 'mycorrhiza' | 'list';
type LibrarySort = 'recent' | 'title' | 'nodes';
type GardenFilterLens = 'all' | 'horizon' | 'lineage' | 'pulse';

const LIVING_SURFACES: ReadonlyArray<{
  id: WorkspaceViewMode;
  label: string;
  hint: string;
  renderIcon: () => React.ReactNode;
}> = [
  {
    id: 'organic',
    label: 'Органика',
    hint: 'Живые кривые Безье для развития глубокой структуры',
    renderIcon: () => <Sparkles size={13} />,
  },
  {
    id: 'speed',
    label: 'Капсулы',
    hint: 'Быстрая структурная сборка (Speed Map)',
    renderIcon: () => <Zap size={13} />,
  },
  {
    id: 'radial',
    label: 'Радиус',
    hint: 'Кольцевой обзор баланса системы 360°',
    renderIcon: () => <Disc3 size={13} />,
  },
  {
    id: 'capture',
    label: 'Поток',
    hint: 'Запись мыслей и речи без преждевременной иерархии (Fast Capture)',
    renderIcon: () => <CircleDot size={13} />,
  },
];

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

interface BrowserSpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getBrowserSpeechRecognitionCtor(): (new () => BrowserSpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognitionLike;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function isPlaceholderBlankMap(m: MapSummary): boolean {
  return (
    m.nodeCount <= 1 &&
    !m.activeFocusLabel &&
    !m.intentionLabel &&
    /^(?:новая\s+(?:интеллект-)?карта|центральная\s+идея|untitled)$/i.test(m.title.trim())
  );
}

function formatSurfaceLabel(mode?: WorkspaceViewMode): string {
  if (mode === 'speed') return translate('Капсулы');
  if (mode === 'radial') return translate('Радиус 360°');
  if (mode === 'capture') return translate('Поток');
  return translate('Органика');
}

function resolveCardPreviewStyle(
  m: MapSummary,
  uiIsDark: boolean,
): React.CSSProperties | undefined {
  if (!m.backgroundColor && !m.themeId) return undefined;
  const mapIsDark =
    isDarkThemeId(m.themeId) ||
    (m.backgroundColor ? isDarkBackgroundColor(m.backgroundColor) : false);
  if (uiIsDark) {
    if (mapIsDark && m.backgroundColor && m.backgroundColor.toLowerCase() !== '#ffffff') {
      return {
        background: `radial-gradient(circle at 50% 45%, ${m.backgroundColor} 0%, #0e1420 100%)`,
      };
    }
    return undefined;
  }
  if (!mapIsDark && m.backgroundColor && m.backgroundColor.toLowerCase() !== '#ffffff') {
    return {
      background: m.backgroundColor,
    };
  }
  return undefined;
}

export interface DashboardOpenMapOptions {
  fromPortal?: boolean;
  fromUniverse?: boolean;
  showWholeMap?: boolean;
  openRootGuideInSplit?: boolean;
  openHorizonOnEntry?: boolean;
  focusNodeId?: string;
}

export type DashboardSurface = 'home' | 'sky' | 'library';

export interface DashboardViewProps {
  surface?: DashboardSurface;
  onSurfaceChange?: (surface: DashboardSurface) => void;
  onOpenMap: (mapId: string, options?: DashboardOpenMapOptions) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onOpenMap, surface: routedSurface, onSurfaceChange }) => {
  const { lang, t, format, locale } = useLanguage();
  const queryClient = useQueryClient();
  const { data: summaries = [], isLoading } = useQuery(mapsListQueryOptions());
  const [foundFiles, setFoundFiles] = useState<Map<string, { name: string; path: string }>>(() => {
    const initial = new Map<string, { name: string; path: string }>();
    const snap = lastSearch();
    if (snap) {
      for (const file of snap.files) {
        if (file.id) initial.set(file.id, { name: file.name, path: file.path });
      }
    }
    return initial;
  });
  const maps = useMemo(() => summaries.map((map): MapSummary => {
    const found = foundFiles.get(map.id);
    if (!found) return map;
    if (map.localFile && map.localFile.state !== 'download') {
      if (!map.localFile.path && found.path && (!map.localFile.name || found.name === map.localFile.name)) {
        return { ...map, localFile: { ...map.localFile, path: found.path } };
      }
      return map;
    }
    return { ...map, localFile: { state: 'found', name: found.name, path: found.path } };
  }), [summaries, foundFiles]);
  const { data: workspaces = [] } = useQuery(workspacesListQueryOptions());
  const { data: soilSeeds = [], isLoading: loadingNotes } = useQuery(soilSeedsListQueryOptions());

  const createMapMutation = useCreateMapMutation();
  const importFileMutation = useImportMapFileMutation(chooseMapImport);
  const deleteMapMutation = useDeleteMapMutation();
  const createWorkspaceMutation = useCreateWorkspaceMutation();
  const deleteWorkspaceMutation = useDeleteWorkspaceMutation();
  const [projection, setProjection] = useState<MapSummary | null>(null);
  const moveMapWorkspaceMutation = useMoveMapToWorkspaceMutation();
  const dropSoilSeedMutation = useDropSoilSeedMutation();
  const updateNote = useUpdateSoilSeedMutation();

  const appSettings = useAppSettings();
  const appUpdate = useAppUpdateState();
  const lex = useActiveUiLexicon();
  const adminTuning = useAdminTuningState();
  useAdminWorkbenchGlobalShortcut();
  const onboarding = useOnboardingState();
  const comfortActive = isComfortErgonomicMode(appSettings);
  const uiIsDark = useResolvedUiDark();
  const isInStream = appSettings.headerUxParadigm === 'instream';
  const libraryIsDark = isInStream || uiIsDark;
  const glyphFamily = appSettings.intentionGlyphFamily;
  const glyphLabelMode = appSettings.intentionGlyphLabelMode;

  const pluginTemplates = useRegisteredTemplates();
  const pluginTracks = useRegisteredOnboardingTracks();
  const importAccept = useSupportedImportAccept();

  const allOnboardingTracks = useMemo<OnboardingTrackContribution[]>(() => {
    return [...CORE_ONBOARDING_TRACKS, ...pluginTracks].sort(
      (a, b) => (a.order ?? 100) - (b.order ?? 100),
    );
  }, [pluginTracks]);

  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(() => {
    if (typeof window === 'undefined' || !window.localStorage) return 'all';
    return window.localStorage.getItem(ACTIVE_WORKSPACE_STORAGE_KEY) || 'all';
  });

  const [starterManualOpen, setStarterManualOpen] = useState<boolean | null>(null);
  const [starterTab, setStarterTab] = useState<StarterTab>('templates');
  const [libraryLayout, setLibraryLayout] = useState<LibraryLayout>(() => {
    if (typeof window === 'undefined' || !window.localStorage) return 'grid';
    const saved = window.localStorage.getItem(LIBRARY_LAYOUT_STORAGE_KEY);
    if (saved === 'list' || saved === 'mycorrhiza') return saved;
    return 'grid';
  });
  const [librarySort, setLibrarySort] = useState<LibrarySort>('recent');
  const [gardenFilterLens, setGardenFilterLens] = useState<GardenFilterLens>('all');
  const [flattenSubmaps, setFlattenSubmaps] = useState(false);
  const [expandedSubmapParentId, setExpandedSubmapParentId] = useState<string | null>(null);
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);
  const [openMenuMapId, setOpenMenuMapId] = useState<string | null>(null);

  // Устье зарождения и потока (Emergence & Seed Mouth)
  const [fieldIds, setFieldIds] = useState<string[]>([]);
  const [emergenceText, setEmergenceText] = useState('');
  const [emergenceFocused, setEmergenceFocused] = useState(false);
  const [emergenceSurface, setEmergenceSurface] = useState<WorkspaceViewMode>(
    () => appSettings.defaultViewMode ?? 'organic',
  );
  const [emergenceVoiceListening, setEmergenceVoiceListening] = useState(false);
  const [emergenceUsedVoice, setEmergenceUsedVoice] = useState(false);
  const [seedWhisper, setSeedWhisper] = useState<{
    text: string;
    matchedMapTitle?: string;
  } | null>(null);

  // Панели и меню верхней среды
  const [soilOpen, setSoilOpen] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [backupQueue, setBackupQueue] = useState<BackupRequest[]>([]);
  const [pendingUnlock, setPendingUnlock] = useState<{
    fileName: string;
    encryptedBytes: Uint8Array;
    fileHandle: WritableFileHandleLike | null;
  } | null>(null);
  const backup = backupQueue[0];
  const [highlight, setHighlight] = useState<Set<string> | null>(null);
  const [backupFocus, setBackupFocus] = useState<string | null>(null);
  const openBackup = () => setBackupQueue(['export']);
  const [wsOverflowOpen, setWsOverflowOpen] = useState(false);

  // Создание территории (Workspace)
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsIcon, setNewWsIcon] = useState('🧭');
  const [newWsColor, setNewWsColor] = useState('#7c3aed');
  const wsCreateCardRef = useRef<HTMLFormElement | null>(null);
  const wsDraftRef = useRef({ name: '', icon: '🧭', color: '#7c3aed' });
  wsDraftRef.current = { name: newWsName, icon: newWsIcon, color: newWsColor };

  const [search, setSearch] = useState('');
  const [dragging, setDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadingSample, setLoadingSample] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [guideCategory, setGuideCategory] = useState<GuideFilterCategoryId>('all');
  const migrationInputRef = useRef<HTMLInputElement>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const emergenceInputRef = useRef<HTMLTextAreaElement | null>(null);
  const wsOverflowRef = useRef<HTMLDivElement | null>(null);
  const speechRecRef = useRef<BrowserSpeechRecognitionLike | null>(null);
  const whisperTimerRef = useRef<number | null>(null);

  const [localSurface, setLocalSurface] = useState<DashboardSurface>(() =>
    isInStream && returning()?.expanded ? 'sky' : 'home'
  );
  const surface = routedSurface ?? localSurface;
  const setSurface = onSurfaceChange ?? setLocalSurface;
  const homeReady = isInStream && surface === 'home' && !isLoading && !loadingNotes;
  useEffect(() => {
    if (homeReady) emergenceInputRef.current?.focus({ preventScroll: true });
  }, [homeReady]);
  const newcomer = maps.length === 0 && soilSeeds.length === 0;
  const firstVisit = isInStream && newcomer && !isLoading && !loadingNotes && surface === 'home';
  const entry = useEntryVariant(firstVisit);
  const study = useEntryStudy(
    isInStream && (import.meta.env.DEV || adminTuning.adminModeEnabled),
    firstVisit ? entry : undefined,
  );
  const [seedMode, setSeedMode] = useState(false);
  const [exampleIndex, setExampleIndex] = useState<number | null>(null);
  const [showSurfaces, setShowSurfaces] = useState(false);
  const libraryRef = useRef<HTMLDivElement>(null);
  const [discoveryVersion, setDiscoveryVersion] = useState(0);
  const focusLibrary = (search: boolean) => {
    const target = search ? searchInputRef.current : libraryRef.current;
    target?.focus({ preventScroll: true });
  };
  const searchRequested = useRef(false);
  const showLibrary = (view: 'search' | 'maps' | 'guides') => {
    setSurface('library');
    setStarterManualOpen(view === 'guides');
    if (view === 'guides') setStarterTab('templates');
    searchRequested.current = view === 'search';
    if (surface === 'library') focusLibrary(searchRequested.current);
  };
  const focusThought = () => {
    setSeedMode(false);
    setSurface('home');
    setExampleIndex(null);
    requestAnimationFrame(() => emergenceInputRef.current?.focus({ preventScroll: true }));
  };
  useEffect(() => {
    if (surface === 'library') focusLibrary(searchRequested.current);
    if (libraryRef.current?.parentElement) libraryRef.current.parentElement.scrollTop = 0;
  }, [surface]);
  const speechSupported = Boolean(getBrowserSpeechRecognitionCtor());
  const starterOpen = starterManualOpen ?? (!isInStream && !isLoading && maps.length === 0);

  const filteredPluginTemplates = useMemo(
    () => templatesInCategory(pluginTemplates, guideCategory),
    [pluginTemplates, guideCategory],
  );

  // Сводный словарь всех карт для `rollupSubmapPulse` и резонанса корней
  const allMapsById = useMemo(() => {
    const m = new Map<string, MapSummary>();
    for (const item of maps) m.set(item.id, item);
    return m;
  }, [maps]);

  const wsById = useMemo(() => {
    const m = new Map<string, (typeof workspaces)[number]>();
    for (const ws of workspaces) m.set(ws.id, ws);
    return m;
  }, [workspaces]);

  // Мгновенный лёгкий индекс резонансов `Почвы` для тихого биоморфного маяка (без счётчиков долга!)
  const activeSoilSeeds = useMemo(
    () => soilSeeds.filter((s) => s.state === 'active'),
    [soilSeeds],
  );

  const quickSoilMatches = useMemo(() => {
    if (activeSoilSeeds.length === 0 || maps.length === 0) return [];
    const hooks = maps.flatMap((m) => extractSummaryValenceHooks(m));
    return matchSoilSeedsToHooks(activeSoilSeeds, hooks);
  }, [activeSoilSeeds, maps]);

  const hasSoilResonance = quickSoilMatches.length > 0;

  useEffect(() => {
    return () => {
      if (whisperTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(whisperTimerRef.current);
      }
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  // Глобальные клавиши домашнего экрана: `/` — поиск, `⌥⇧S` — фокус на Устье/Почву, `Esc` — закрытие поповеров
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen || soilOpen || backup || discovering) return;

      if (e.altKey && e.shiftKey && e.code === 'KeyS') {
        e.preventDefault();
        focusThought();
        return;
      }

      if (e.key === 'Escape') {
        if (openMenuMapId) {
          setOpenMenuMapId(null);
          return;
        }
        if (wsOverflowOpen) {
          setWsOverflowOpen(false);
          return;
        }
        if (expandedSubmapParentId) {
          setExpandedSubmapParentId(null);
          return;
        }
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
        if (isInStream && surface === 'sky') document.querySelector<HTMLInputElement>('.uni-search input')?.focus();
        else if (isInStream) showLibrary('search');
        else searchInputRef.current?.focus();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null;
      if (openMenuMapId && !el?.closest('.map-card-menu-wrap')) {
        setOpenMenuMapId(null);
      }
      if (wsOverflowOpen && wsOverflowRef.current && !wsOverflowRef.current.contains(e.target as Node)) {
        setWsOverflowOpen(false);
      }
      if (expandedSubmapParentId && !el?.closest('.map-card-submaps-wrap')) {
        setExpandedSubmapParentId(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [surface, exampleIndex, isInStream, settingsOpen, soilOpen, openMenuMapId, backup, discovering, wsOverflowOpen, expandedSubmapParentId]);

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
    setWsOverflowOpen(false);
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
      for (const id of mapSpaces(m)) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }, [maps]);

  // Вычисляем восходящий пульс (включая вложенные подкарты) за O(M)
  const rolledPulseByMapId = useMemo(() => {
    const out = new Map<string, ReturnType<typeof rollupSubmapPulse>>();
    for (const m of maps) {
      out.set(m.id, rollupSubmapPulse(m.id, allMapsById));
    }
    return out;
  }, [maps, allMapsById]);

  const workspaceScopedMaps = useMemo(() => {
    return maps.filter((m) => {
      return activeWorkspaceId === 'all' || mapSpaces(m).includes(activeWorkspaceId);
    });
  }, [maps, activeWorkspaceId]);

  const stars = useStarArchive(workspaceScopedMaps);
  const emptyWorkspace = activeWorkspace && maps.length > 0 && workspaceScopedMaps.length === 0;
  const gardenSignals = useMemo(() => {
    let horizonMaps = 0;
    let lineageMaps = 0;
    let pulseMaps = 0;
    let nestedSubmaps = 0;
    const scopedIds = new Set(workspaceScopedMaps.map((m) => m.id));

    for (const m of workspaceScopedMaps) {
      if (m.activeFocusLabel || m.intentionLabel || (m.horizonCount ?? 0) > 0) {
        horizonMaps += 1;
      }
      if (
        (m.rootSourceMapIds?.length ?? 0) > 0 ||
        (m.sproutedMapIds?.length ?? 0) > 0 ||
        (m.linkedSubmapIds?.length ?? 0) > 0 ||
        Boolean(m.parentMapId)
      ) {
        lineageMaps += 1;
      }
      const p = rolledPulseByMapId.get(m.id);
      if (
        p &&
        (p.openQuestionCount > 0 || p.tensionCount > 0 || p.unverifiedAssumptionCount > 0)
      ) {
        pulseMaps += 1;
      }
      if (m.parentMapId && scopedIds.has(m.parentMapId)) {
        nestedSubmaps += 1;
      }
    }
    return { horizonMaps, lineageMaps, pulseMaps, nestedSubmaps };
  }, [workspaceScopedMaps, rolledPulseByMapId]);

  const filteredMaps = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matching = workspaceScopedMaps.filter((m) => {
      if (q) {
        const hay = `${m.title} ${m.activeFocusLabel ?? ''} ${m.intentionLabel ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (gardenFilterLens === 'horizon') {
        return Boolean(m.activeFocusLabel || m.intentionLabel || (m.horizonCount ?? 0) > 0);
      }
      if (gardenFilterLens === 'lineage') {
        return (
          (m.rootSourceMapIds?.length ?? 0) > 0 ||
          (m.sproutedMapIds?.length ?? 0) > 0 ||
          (m.linkedSubmapIds?.length ?? 0) > 0 ||
          Boolean(m.parentMapId)
        );
      }
      if (gardenFilterLens === 'pulse') {
        const p = rolledPulseByMapId.get(m.id);
        return Boolean(
          p &&
            (p.openQuestionCount > 0 ||
              p.tensionCount > 0 ||
              p.unverifiedAssumptionCount > 0),
        );
      }
      return true;
    });

    if (librarySort === 'title') {
      return [...matching].sort((a, b) => a.title.localeCompare(b.title, locale));
    }
    if (librarySort === 'nodes') {
      return [...matching].sort((a, b) => b.nodeCount - a.nodeCount);
    }
    return [...matching].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  }, [workspaceScopedMaps, search, gardenFilterLens, librarySort, rolledPulseByMapId]);

  // Поиск совпавших семян в `Почве`, когда пользователь ищет через `/`
  const matchingSoilSeedsForSearch = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return activeSoilSeeds.filter((s) => s.text.toLowerCase().includes(q)).slice(0, 4);
  }, [search, activeSoilSeeds]);

  // Укладка вертикальных Sub-maps под родительские карты в сетке `Сад`
  const { visibleRootOrFlatMaps, childSubmapsByParentId } = useMemo(() => {
    const subByParent = new Map<string, MapSummary[]>();
    if (flattenSubmaps || search.trim() !== '' || gardenFilterLens !== 'all') {
      return {
        visibleRootOrFlatMaps: filteredMaps,
        childSubmapsByParentId: subByParent,
      };
    }

    const filteredIdSet = new Set(filteredMaps.map((m) => m.id));
    const roots: MapSummary[] = [];
    for (const m of filteredMaps) {
      if (m.parentMapId && filteredIdSet.has(m.parentMapId)) {
        const list = subByParent.get(m.parentMapId) ?? [];
        list.push(m);
        subByParent.set(m.parentMapId, list);
      } else {
        roots.push(m);
      }
    }
    return {
      visibleRootOrFlatMaps: roots,
      childSubmapsByParentId: subByParent,
    };
  }, [filteredMaps, flattenSubmaps, search, gardenFilterLens]);

  // Фокусная карточка «В потоке» (самая свежая содержательно культивируемая карта)
  const continueHeroMap = useMemo<MapSummary | null>(() => {
    if (
      libraryLayout !== 'grid' ||
      search.trim() !== '' ||
      gardenFilterLens !== 'all' ||
      librarySort !== 'recent' ||
      visibleRootOrFlatMaps.length < 2
    ) {
      return null;
    }
    const cultivated = visibleRootOrFlatMaps.find((m) => !isPlaceholderBlankMap(m));
    return cultivated ?? null;
  }, [libraryLayout, search, gardenFilterLens, librarySort, visibleRootOrFlatMaps]);

  const gridMaps = useMemo(() => {
    if (!continueHeroMap) return visibleRootOrFlatMaps;
    return visibleRootOrFlatMaps.filter((m) => m.id !== continueHeroMap.id);
  }, [visibleRootOrFlatMaps, continueHeroMap]);

  // Взаимная подсветка микоризы (`🌱 Корни` / `✧ Ростки`) при наведении на карточку в сетке
  const hoveredCardRelations = useMemo(() => {
    const rel = new Map<string, 'root' | 'sprout'>();
    if (!hoveredCardId) return rel;
    const hovered = allMapsById.get(hoveredCardId);
    if (!hovered) return rel;

    for (const rootId of hovered.rootSourceMapIds ?? []) {
      rel.set(rootId, 'root');
    }
    for (const sproutId of hovered.sproutedMapIds ?? []) {
      rel.set(sproutId, 'sprout');
    }
    // Проверяем и обратные ссылки, если hovered сама является корнем или ростком соседней карточки
    for (const candidate of workspaceScopedMaps) {
      if (candidate.id === hoveredCardId) continue;
      if (candidate.sproutedMapIds?.includes(hoveredCardId)) {
        rel.set(candidate.id, 'root');
      } else if (candidate.rootSourceMapIds?.includes(hoveredCardId)) {
        rel.set(candidate.id, 'sprout');
      }
    }
    return rel;
  }, [hoveredCardId, allMapsById, workspaceScopedMaps]);

  const parsedEmergence = useMemo(
    () => parseEmergenceMouthInput(emergenceText),
    [emergenceText],
  );

  const fieldNotes = useMemo(() => {
    const byId = new Map(activeSoilSeeds.map(seed => [seed.id, seed]));
    return fieldIds.flatMap(id => {
      const note = byId.get(id);
      return note && (note.workspaceId ?? DEFAULT_WORKSPACE_ID) === targetWorkspaceId ? [note] : [];
    });
  }, [activeSoilSeeds, fieldIds, targetWorkspaceId]);
  const workspaceNotes = useMemo(() => soilSeeds.filter(seed =>
    (seed.workspaceId ?? DEFAULT_WORKSPACE_ID) === targetWorkspaceId && seed.state !== 'grafted'
  ), [soilSeeds, targetWorkspaceId]);
  const expandNotes = isInStream && fieldNotes.length >= 3;
  const isHomeKineticTyping = emergenceFocused && emergenceText.trim().length > 0;

  const openMapFilePicker = async () => {
    const picked = await openLocalMapFileWithPicker();
    if (picked === 'cancelled') return;
    if (picked) {
      await handleFiles([picked.file], 'open', picked.handle);
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFiles = async (
    files: FileList | File[] | null,
    mode: 'open' | 'migration' = 'open',
    pickedHandle: WritableFileHandleLike | null = null,
  ) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    try {
      const batch = Array.from(files);
      const archives: File[] = [];
      let lastId: string | null = null;
      for (const file of batch) {
        const name = file.name.toLowerCase();
        if (name.endsWith('.omx')) {
          const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
          if (isEncryptedOmx(head)) {
            const encryptedBytes = new Uint8Array(await file.arrayBuffer());
            setPendingUnlock({
              fileName: file.name,
              encryptedBytes,
              fileHandle: batch.length === 1 ? pickedHandle : null,
            });
            return;
          }
        }
        if (name.endsWith('.mindmapix.zip') ||
          (name.endsWith('.zip') && isWorkspaceBackupArchive(await file.arrayBuffer()))) {
          archives.push(file);
          continue;
        }
        const bundle = await importFileMutation.mutateAsync({
          file,
          workspaceId: targetWorkspaceId,
        });
        if (bundle) {
          lastId = bundle.document.id;
          if (batch.length === 1 && pickedHandle && name.endsWith('.omx')) {
            try {
              await mapRepository.saveFileHandle(
                bundle.document.id,
                pickedHandle,
                pickedHandle.name || file.name,
                bundle.document.meta.updatedAt,
              );
              await queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
            } catch {
              /* optional disk handle link */
            }
          }
        }
      }

      if (archives.length) {
        setBackupQueue(archives);
      } else if (lastId) {
        if (mode === 'migration') {
          startOnboardingTrack(ARCHIVE_MIGRATION_TRACK_ID, { resetTrackSteps: true });
        }
        onOpenMap(lastId);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Ошибка импорта файла'));
    }
  };

  const handleOpenSample = async (sample: BundledSample) => {
    setErrorMsg(null);
    setLoadingSample(sample.fileName);
    try {
      const resp = await fetch(sample.url);
      if (!resp.ok) throw new Error(format('Не удалось загрузить {name}', { name: sample.fileName }));
      const buffer = await resp.arrayBuffer();
      const bundle = importImxArchive(buffer, sample.fileName);
      bundle.document.meta.workspaceId = targetWorkspaceId;
      delete bundle.document.meta.additionalWorkspaceIds;
      await mapRepository.saveMap(bundle.document, bundle.assetBlobs);
      queryClient.setQueryData(mapQueryKeys.detail(bundle.document.id), {
        document: bundle.document,
        assetBlobs: bundle.assetBlobs,
      });
      await queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
      onOpenMap(bundle.document.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Ошибка открытия примера'));
    } finally {
      setLoadingSample(null);
    }
  };

  const handleCreateMapFromEmergence = async (overrideSurface?: WorkspaceViewMode) => {
    if (createMapMutation.isPending) return;

    const chosenSurface =
      overrideSurface ??
      (!expandNotes && parsedEmergence.mode === 'stream' ? 'capture' : emergenceSurface);

    setErrorMsg(null);
    const doc = await createMapMutation.mutateAsync({
      title: expandNotes ? emergenceText.trim() || t('Мои мысли') : parsedEmergence.isEmpty ? undefined : parsedEmergence.title,
      initialBranches: expandNotes ? fieldNotes.map(({text}, index) => ({
        name: text,
        color: ['#97e8d8', '#a7c0fe', '#cab2fa'][index % 3],
        caption: '',
        observation: '',
      })) : undefined,
      intention: parsedEmergence.intention,
      initialStreamLines: expandNotes ? undefined : parsedEmergence.streamLines,
      withStarterBranches: false,
      initialViewMode: chosenSurface,
      fromPortal: isInStream,
      workspaceId: targetWorkspaceId,
    }).catch(() => {
      setErrorMsg(t('Не удалось создать карту. Текст остался в поле ввода.'));
      focusThought();
      return null;
    });
    if (!doc) return;
    if (!isInStream) setEmergenceText('');
    setEmergenceUsedVoice(false);
    if (isInStream) {
      remember({ id: doc.id, expanded: false });
      study.record('intention', 'created');
    }
    onOpenMap(doc.id, isInStream ? { fromPortal: true, ...(expandNotes && { showWholeMap: true }) } : undefined);
  };

  const handleDropSeedFromEmergence = async () => {
    const cleaned = emergenceText.trim();
    if (!cleaned || dropSoilSeedMutation.isPending) return;
    setErrorMsg(null);
    const saved = await dropSoilSeedMutation.mutateAsync({
      text: cleaned,
      workspaceId: targetWorkspaceId,
      sourceKind: emergenceUsedVoice ? 'voice' : 'typed',
    }).catch(() => {
      setErrorMsg(t('Не удалось сохранить запись. Текст остался в поле ввода.'));
      return null;
    });
    if (!saved) return;
    if (isInStream) {
      setFieldIds(ids => [...ids, saved.id]);
      emergenceInputRef.current?.focus({ preventScroll: true });
    }
    setEmergenceText(prev => prev === emergenceText ? '' : prev);
    setEmergenceUsedVoice(false);

    // Проверяем мгновенный отклик валентностей и показываем тихий шёпот без модалок
    const hooks = maps.flatMap((m) => extractSummaryValenceHooks(m));
    const immediateMatches = matchSoilSeedsToHooks([saved], hooks);
    setSeedWhisper({
      text: saved.text,
      matchedMapTitle: immediateMatches[0]?.mapTitle,
    });
    if (typeof window !== 'undefined') {
      if (whisperTimerRef.current !== null) {
        window.clearTimeout(whisperTimerRef.current);
      }
      whisperTimerRef.current = window.setTimeout(() => {
        setSeedWhisper(null);
      }, 5500);
    }
  };

  const toggleEmergenceDictation = () => {
    const Ctor = getBrowserSpeechRecognitionCtor();
    if (!Ctor) return;
    if (emergenceVoiceListening && speechRecRef.current) {
      speechRecRef.current.stop();
      setEmergenceVoiceListening(false);
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = lang === 'zh-CN' ? 'zh-CN' : lang === 'en' ? 'en-US' : 'ru-RU';
      rec.interimResults = true;
      rec.continuous = false;
      const prefix = emergenceText.trim() ? `${emergenceText.trim()} ` : '';
      rec.onresult = (ev) => {
        let chunk = '';
        for (let i = 0; i < ev.results.length; i += 1) {
          const item = ev.results[i]?.[0];
          if (item?.transcript) chunk += item.transcript;
        }
        if (chunk.trim()) {
          setEmergenceUsedVoice(true);
          if (isInStream) study.record('intention', 'content');
          setEmergenceText(`${prefix}${chunk.trim()}`);
        }
      };
      rec.onerror = () => setEmergenceVoiceListening(false);
      rec.onend = () => setEmergenceVoiceListening(false);
      speechRecRef.current = rec;
      setEmergenceVoiceListening(true);
      rec.start();
    } catch {
      setEmergenceVoiceListening(false);
    }
  };

  const handleStartOnboardingPracticeTrack = async (track: OnboardingTrackContribution) => {
    if (createMapMutation.isPending) return;
    markFirstBlankMapQuestOffered();
    startOnboardingTrack(track.id, { resetTrackSteps: true });
    const isStarterNeeded = track.id !== CORE_BASICS_TRACK_ID;
    const doc = await createMapMutation.mutateAsync({
      title:
        track.id === CORE_BASICS_TRACK_ID
          ? t('Моя первая живая карта')
          : format('Практика: {title}', { title: t(track.title) }),
      withStarterBranches: isStarterNeeded,
      workspaceId: targetWorkspaceId,
    });
    onOpenMap(doc.id);
  };

  const handleStartInteractivePractice = async () => {
    if (createMapMutation.isPending) return;
    setErrorMsg(null);
    const doc = await createMapMutation.mutateAsync({
      title: t('Моя первая живая карта'),
      withStarterBranches: false,
      workspaceId: targetWorkspaceId,
      initialViewMode: 'organic',
      fromPortal: isInStream,
    }).catch(() => null);
    if (!doc) {
      setErrorMsg(t('Не удалось создать карту для гида. Попробуйте ещё раз.'));
      return;
    }
    markFirstBlankMapQuestOffered();
    startOnboardingTrack(CORE_BASICS_TRACK_ID, { resetTrackSteps: true });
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

  const spaceDialog = useRef<HTMLDialogElement>(null);
  const skyCreation = creatingWorkspace && isInStream && surface !== 'library';
  useEffect(() => {
    const dialog = spaceDialog.current;
    if (!skyCreation || !dialog) return;
    if (dialog.showModal) dialog.showModal();
    else dialog.open = true;
    dialog.querySelector('input')?.focus();
    return () => dialog.close?.();
  }, [skyCreation]);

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
    if (!creatingWorkspace || skyCreation) return;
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
  }, [creatingWorkspace, skyCreation]);

  const renderWorkspaceCreationForm = (floating = false) => (
    <form
      ref={wsCreateCardRef}
      className={`dash-ws-create-card ${floating ? 'is-floating-popover' : ''}`}
      onSubmit={(e) => void handleCreateWorkspace(e)}
    >
      <input
        type="text"
        className="input-control"
        style={{ height: 32, fontSize: 12.5 }}
        aria-label={t('Название пространства')}
        placeholder={t('Название пространства (Исследования, Работа, Идеи)…')}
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
                outline: newWsColor === col ? '2px solid var(--text-primary)' : 'none',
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
            {t('Отмена')}
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            style={{ height: 28, padding: '0 10px', fontSize: 12 }}
            disabled={!newWsName.trim() || createWorkspaceMutation.isPending}
          >
            {t('Создать')}
          </button>
        </div>
      </div>
    </form>
  );

  const renderCardMenu = (m: MapSummary) => {
    const isMenuOpen = openMenuMapId === m.id;


    return (
      <div className="map-card-menu-wrap" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className={`map-card-menu-btn ${isMenuOpen ? 'active' : ''}`}
          aria-label={format('Действия для карты {title}', { title: m.title })}
          aria-expanded={isMenuOpen}
          title={t('Действия и сведения')}
          onClick={() => setOpenMenuMapId((prev) => (prev === m.id ? null : m.id))}
        >
          <MoreHorizontal size={16} />
        </button>

        {isMenuOpen && (
          <div className="map-card-popover" role="menu">
            <div className="map-card-popover-info">
              <span>{format('{count} узлов', { count: m.nodeCount })}</span>
              {m.rootCount > 1 && <span>· {format('{count} центра', { count: m.rootCount })}</span>}
              <span>· {t(formatSurfaceLabel(m.viewMode))}</span>
              {m.sourceImxVersion && <span>· IMX v{m.sourceImxVersion}</span>}
            </div>

            <div className="map-card-popover-section">
              <button
                type="button"
                role="menuitem"
                className="map-card-popover-item"
                onClick={() => {
                  setOpenMenuMapId(null);
                  onOpenMap(m.id, { openHorizonOnEntry: true });
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <HorizonCompassGlyph size={14} family={glyphFamily} />
                  <span>{t('Открыть Горизонт карты')}</span>
                </span>
              </button>
            </div>

            <div className="map-card-popover-section">
              <button type="button" role="menuitem" className="map-card-popover-item"
                onClick={() => { setOpenMenuMapId(null); setProjection(m); }}>
                {t('Показать в…')}
              </button>
            </div>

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
                  <span>{t('Удалить карту')}</span>
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  // Определение видимых пилюль территорий в левом острове InStream
  const inlineWorkspaces = useMemo(() => {
    if (workspaces.length <= 5) return { visible: workspaces, overflow: [] as typeof workspaces };
    const head = workspaces.slice(0, 4);
    if (
      activeWorkspace &&
      !head.some((w) => w.id === activeWorkspace.id)
    ) {
      head[3] = activeWorkspace;
    }
    const visibleSet = new Set(head.map((w) => w.id));
    return {
      visible: head,
      overflow: workspaces.filter((w) => !visibleSet.has(w.id)),
    };
  }, [workspaces, activeWorkspace]);

  const recent = useMemo(() => stars.visible
    .filter(m => !isPlaceholderBlankMap(m))
    .sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))[0], [stars.visible]);

  const universe = (expanded: boolean) => (
    <Universe
      key={discoveryVersion + ':' + activeWorkspaceId}
      spaceAction={map => <button aria-label={t('Показать в…')} onClick={() => setProjection(map)}><Layers /></button>}
      workspaceTools={expanded && !backup ? (
        <span className="sky-spaces">
          <SpaceMenu
            variant="sky"
            value={activeWorkspaceId}
            workspaces={workspaces}
            counts={mapCountByWorkspace}
            totalCount={maps.length}
            onSelect={selectWorkspace}
            onCreate={() => { setNewWsName(''); setCreatingWorkspace(true); }}
          />
          <button type="button" className="sky-spaces-add" aria-label={t('Создать пространство')} title={t('Создать пространство')}
            aria-haspopup="dialog" onClick={() => { setNewWsName(''); setCreatingWorkspace(true); }}>
            <Plus size={16} />
          </button>
        </span>
      ) : undefined}
      maps={backup && expanded ? maps : stars.visible}
      stars={backup && expanded ? undefined : stars}
      backupIds={highlight}
      backupFocus={backupFocus}
      backups={openBackup}
      discover={() => setDiscovering(true)}
      all={maps}
      expanded={expanded}
      remove={id => deleteMapMutation.mutateAsync(id)}
      workspace={backup && expanded ? undefined : activeWorkspace?.name}
      home={() => setSurface('home')}
      library={() => showLibrary('maps')}
      open={id => onOpenMap(id, { fromUniverse: true })}
      create={async title => {
        const doc = await createMapMutation.mutateAsync({
          title, fromPortal: true, workspaceId: targetWorkspaceId, initialViewMode: 'organic',
        });
        return doc.id;
      }}
    />
  );
  const composer = (
    <section
      className={`instream-emergence-mouth ${
        emergenceFocused ? 'is-focused' : ''
      } ${!parsedEmergence.isEmpty ? 'has-content' : ''}`}
      data-expand-notes={expandNotes || undefined}
      data-testid="instream-emergence-mouth"
      aria-label={lang === 'ru' ? lex.emergenceMouthAria : t('Тема карты или текст заметки')}
    >
      <div className="emergence-mouth-main">
        <div className="emergence-mouth-glyph" aria-hidden="true">
          <EmergenceGlyph size={20} family={glyphFamily} />
        </div>

        <textarea
          ref={emergenceInputRef}
          rows={emergenceText.includes('\n') ? 3 : 1}
          data-testid="emergence-mouth-input"
          className="emergence-mouth-input"
          aria-label={t('Тема карты или текст заметки')}
          placeholder={isInStream ? (fieldNotes.length ? t('Следующая мысль…') : newcomer ? t(entryVariants[entry.variant]) : t('Своя мысль или задача…')) : lex.emergencePlaceholder}
          value={emergenceText}
          onFocus={() => setEmergenceFocused(true)}
          onBlur={() => setEmergenceFocused(false)}
          onChange={(e) => setEmergenceText(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Escape' && isInStream) {
              setShowSurfaces(false);
              e.currentTarget.blur();
              return;
            }
            if (e.key === 'Escape' && emergenceText) {
              e.preventDefault();
              setEmergenceText('');
              return;
            }
            if (e.key !== 'Enter' || e.shiftKey) return;
            e.preventDefault();
            if (e.repeat || createMapMutation.isPending || dropSoilSeedMutation.isPending) return;
            if (e.altKey) {
              void handleDropSeedFromEmergence();
            } else {
              void handleCreateMapFromEmergence();
            }
          }}
        />

        {speechSupported && (
          <button
            type="button"
            data-testid="emergence-voice-btn"
            className={`emergence-voice-btn ${
              emergenceVoiceListening ? 'is-recording-voice' : ''
            }`}
            onClick={toggleEmergenceDictation}
            title={
              emergenceVoiceListening
                ? t('Остановить голосовой ввод')
                : t('Надиктовать мысль или импульс голосом')
            }
            aria-label={t('Голосовой ввод мысли')}
          >
            {emergenceVoiceListening ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
        )}

        <div className="emergence-mouth-actions">
          {!parsedEmergence.isEmpty && (
            <button
              type="button"
              data-testid="emergence-drop-seed-btn"
              className="btn emergence-seed-btn"
              aria-label={isInStream ? t('Сохранить в записи') : undefined}
              aria-keyshortcuts="Alt+Enter"
              disabled={dropSoilSeedMutation.isPending || createMapMutation.isPending}
              onClick={() => void handleDropSeedFromEmergence()}
              title={isInStream ? t('Сохранить в записи (Alt+Enter)') : lex.bufferDropActionHint}
            >
              <SoilSeedGlyph size={16} family={glyphFamily} />
              <span>{isInStream ? t('В записи') : lex.bufferDropActionShort}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="emergence-create-map-btn"
            className="btn btn-primary emergence-create-btn"
            aria-keyshortcuts="Enter Control+Enter Meta+Enter"
            disabled={createMapMutation.isPending || dropSoilSeedMutation.isPending}
            onClick={() => void handleCreateMapFromEmergence()}
            title={
              expandNotes ? t('Раскрыть все заметки в карту (Enter)') : parsedEmergence.isEmpty
                ? lang !== 'ru' ? t('Новая карта') : `Создать чистую карту в поверхности «${t(formatSurfaceLabel(emergenceSurface))}»`
                : parsedEmergence.mode === 'stream'
                  ? t('Раскрыть поток мыслей в новой карте (Enter)')
                  : t('Создать карту с этой темой и намерением (Enter)')
            }
          >
            {isInStream ? <ArrowRight size={20} /> : <Plus size={16} />}
            <span>
              {expandNotes ? t('Раскрыть в карту →') : parsedEmergence.isEmpty
                ? t('Новая карта')
                : parsedEmergence.mode === 'stream'
                  ? t('Раскрыть в Поток →')
                  : t('Раскрыть в карту →')}
            </span>
          </button>
        </div>
      </div>

      {/* Нижняя микро-полоса выбора живой поверхности и тихого отклика буфера импульсов */}
      <div className={`emergence-mouth-subbar ${showSurfaces ? "expanded" : ""}`} aria-live="polite">
        {isInStream && (
          <button className="thought-surface" type="button" aria-expanded={showSurfaces}
            onClick={() => setShowSurfaces(!showSurfaces)}>
            {emergenceSurface === 'organic' ? t('Вид карты') : t(formatSurfaceLabel(emergenceSurface))} <ChevronDown/>
          </button>
        )}
        <div
          hidden={isInStream && !showSurfaces}
          className="emergence-surfaces-row"
          role="radiogroup"
          aria-label={t('Стартовая живая поверхность новой карты')}
        >
          <span className="emergence-surfaces-caption">{t('Поверхность:')}</span>
          {LIVING_SURFACES.map((surf) => {
            const effectiveActive =
              parsedEmergence.mode === 'stream'
                ? surf.id === 'capture'
                : emergenceSurface === surf.id;
            const surfLabel =
              surf.id === 'organic'
                ? lex.surfaceOrganicLabel
                : surf.id === 'speed'
                  ? lex.surfaceSpeedLabel
                  : surf.id === 'radial'
                    ? lex.surfaceRadialLabel
                    : lex.surfaceCaptureLabel;
            return (
              <button
                key={surf.id}
                type="button"
                role="radio"
                aria-checked={effectiveActive}
                data-testid={`emergence-surface-${surf.id}`}
                className={`emergence-surface-chip ${effectiveActive ? 'active' : ''}`}
                title={t(surf.hint)}
                onClick={() => {
                  setEmergenceSurface(surf.id);
                  if (isInStream) {
                    setShowSurfaces(false);
                    emergenceInputRef.current?.focus({ preventScroll: true });
                  }
                }}
              >
                {surf.renderIcon()}
                <span>{t(surfLabel)}</span>
              </button>
            );
          })}
        </div>

        {seedWhisper ? (
          <button
            type="button"
            data-testid="emergence-seed-whisper"
            className="emergence-seed-whisper"
            onClick={() => {
              setSeedWhisper(null);
              setSoilOpen(true);
            }}
          >
            <SoilSeedGlyph size={13} family={glyphFamily} resonating />
            <span>
              {seedWhisper.matchedMapTitle
                ? formatLexiconString(lex.emergenceWhisperMatched, {
                    title: seedWhisper.matchedMapTitle,
                  })
                : isInStream ? t('Запись сохранена') : lex.emergenceWhisperSaved}
            </span>
          </button>
        ) : (
          <div className="emergence-mouth-hint">
            {isInStream
              ? (parsedEmergence.isEmpty ? t('Enter — новая карта') : t('Enter — создать карту · Alt+Enter — в записи'))
              : parsedEmergence.isEmpty
              ? lex.emergenceIdleHint
              : parsedEmergence.intention
                ? t('Enter — создать карту с вопросом · Alt+Enter — сохранить запись')
                : lex.emergenceActiveHint}
          </div>
        )}
      </div>
    </section>
  );
  const messages = (
    <>
      {errorMsg && (
        <div className="dash-alert dash-alert-error">
          <span>{errorMsg}</span>
          <button
            type="button"
            className="dash-icon-btn"
            onClick={() => setErrorMsg(null)}
            aria-label={t('Закрыть сообщение об ошибке')}
          >
            <X size={14} />
          </button>
        </div>
      )}

    </>
  );

  return (
    <div
      className={`dashboard-shell ${isInStream ? 'is-instream' : 'is-classic'}`}
      data-home-paradigm={isInStream ? 'instream' : 'classic'}
      data-home-kinetic={isHomeKineticTyping ? 'typing' : 'calm'}
      onDragOver={(e) => {
        e.preventDefault();
        if (!e.dataTransfer.types.includes('Files')) return;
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
        if (!e.dataTransfer.files.length) return;
        setExampleIndex(null);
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

      <input ref={migrationInputRef} type="file" accept={importAccept} hidden multiple
        onChange={e => {
          void handleFiles(e.currentTarget.files, 'migration');
          e.currentTarget.value = '';
        }} />
      {/* Подсветка окна при перетаскивании файла */}
      {dragging && (
        <div className="dashboard-drop-overlay" aria-live="polite">
          <div className="dashboard-drop-card">
            <EmergenceGlyph size={32} family={glyphFamily} />
            <div className="dashboard-drop-title">{lex.dropOverlayTitle}</div>
            <div className="dashboard-drop-sub">
              {t('Поддерживаются .omx, .imx, .mmap, .mytx и резервные копии среды .mindmapix.zip')}
            </div>
          </div>
        </div>
      )}

      <div className={`dashboard-layout ${isInStream ? 'is-instream-layout' : ''}`}>
        {/* ================= РЕЖИМ CLASSIC: ЛЕВАЯ БОКОВАЯ КОЛОНКА ================= */}
        {!isInStream && (
          <aside className="dashboard-sidebar" aria-label={t('Навигация и пространства')}>
            <div className="dash-sidebar-header">
              <div className="dash-brand">
                <MindMapixBrandMark size={32} />
                <div style={{ minWidth: 0 }}>
                  <h1 className="brand-title">mindmapix</h1>
                </div>
              </div>

              <div className="dash-utility-icons">
                <LanguageMenu value={lang} variant="toolbar" />
                <button
                  type="button"
                  className="dash-icon-btn"
                  onClick={() => toggleUiDarkAppearance()}
                  title={uiIsDark ? t('Включить светлую тему') : t('Включить тёмную тему')}
                  aria-label={t('Переключить тему интерфейса')}
                >
                  {uiIsDark ? <Sun size={16} color="#fbbf24" /> : <Moon size={16} />}
                </button>
                <button
                  type="button"
                  className={`dash-icon-btn ${appUpdate.updateAvailable ? 'active' : ''}`}
                  disabled={appUpdate.updating}
                  onClick={() => void applyAppUpdate()}
                  title={
                    appUpdate.updateAvailable
                      ? t('Доступна новая версия — обновить приложение')
                      : t('Обновить приложение (сбросить кэш PWA и загрузить свежую версию)')
                  }
                  aria-label={t('Обновить приложение')}
                >
                  <RefreshCw size={16} />
                </button>
                <button
                  type="button"
                  className="dash-icon-btn"
                  onClick={() => setSettingsOpen(true)}
                  title={t('Настройки приложения')}
                  aria-label={t('Настройки приложения')}
                >
                  <Settings size={16} />
                </button>
              </div>
            </div>

            <div className="dash-sidebar-section">
              <div className="dash-section-heading">
                <span>{t('Пространства')}</span>
                <button
                  type="button"
                  className="dash-section-add"
                  title={t('Создать новое пространство')}
                  onClick={() => setCreatingWorkspace((v) => !v)}
                >
                  <Plus size={14} />
                </button>
              </div>

              <nav className="dash-ws-nav" aria-label={t('Пространства (Workspaces)')}>
                <button
                  type="button"
                  className={`dash-ws-item ${activeWorkspaceId === 'all' ? 'active' : ''}`}
                  onClick={() => selectWorkspace('all')}
                >
                  <Globe size={15} className="dash-ws-icon-svg" />
                  <span className="dash-ws-name">{t('Все карты')}</span>
                  <span className="dash-ws-count">{maps.length}</span>
                </button>

                {workspaces.map((ws) => {
                  const isActive = activeWorkspaceId === ws.id;
                  const count = mapCountByWorkspace.get(ws.id) ?? 0;
                  const showEmoji = !LEGACY_CLERICAL_ICONS.has(ws.icon);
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
                        {showEmoji && <span className="dash-ws-emoji">{ws.icon}</span>}
                        <span className="dash-ws-name">{ws.name}</span>
                        <span className="dash-ws-count">{count}</span>
                      </button>
                      {ws.id !== DEFAULT_WORKSPACE_ID && (
                        <button
                          type="button"
                          className="dash-ws-del"
                          title={t('Удалить пространство (карты перейдут в основное)')}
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
                    <span>{t('Новое пространство')}</span>
                  </button>
                )}
              </nav>

              {creatingWorkspace && renderWorkspaceCreationForm(false)}
            </div>

            <div className="dash-sidebar-footer">
              <button
                type="button"
                className="dash-footer-action"
                onClick={() => setSoilOpen(true)}
              >
                <SoilSeedGlyph size={15} family={glyphFamily} resonating={hasSoilResonance} />
                <span>{lex.bufferSidebarLabel}</span>
                {hasSoilResonance && <span className="instream-soil-resonance-dot" />}
              </button>

              <button
                type="button"
                className="dash-footer-action"
                onClick={() => void openMapFilePicker()}
                disabled={importFileMutation.isPending}
              >
                <EmergenceGlyph size={15} family={glyphFamily} />
                <span>{t('Импорт файла…')}</span>
              </button>

              <button type="button" className="dash-footer-action" onClick={() => setDiscovering(true)}>
                <Search size={15} /> {t('Найти карты на диске')}
              </button>
              <button
                type="button"
                className="dash-footer-action"
                onClick={openBackup}
              >
                <PreserveProjectGlyph size={15} family={glyphFamily} />
                <span>{t('Резервные копии')}</span>
              </button>

              <div className="dash-privacy-note">
                {t('Карты хранятся в этом браузере. Перетащите файл в окно для импорта.')}
              </div>
            </div>
          </aside>
        )}

        {/* ================= ГЛАВНАЯ ПРОСТРАНСТВЕННАЯ СЦЕНА ================= */}
        <main className="dashboard-main" data-surface={isInStream ? surface : undefined} data-theme={isInStream ? 'dark' : undefined}>
          {isInStream && surface === 'sky' && !isLoading && universe(true)}
          {projection && <MapSpacesDialog map={projection} spaces={workspaces}
            create={name => createWorkspaceMutation.mutateAsync({ name })}
            save={async ([workspaceId, ...additional]) => {
              await moveMapWorkspaceMutation.mutateAsync({ mapId: projection.id, workspaceId, additional });
            }}
            close={() => setProjection(null)} />}
          {skyCreation && (
            <dialog ref={spaceDialog} className="sky-create" aria-labelledby="sky-create-heading"
              onCancel={() => setCreatingWorkspace(false)}>
              <strong id="sky-create-heading">{t('Новое пространство')}</strong>
              {renderWorkspaceCreationForm()}
            </dialog>
          )}
          {isInStream && !isLoading && !loadingNotes && (
            <ThoughtPortal
              backups={openBackup}
              newcomer={newcomer}
              variant={entry.variant}
              focusThought={() => emergenceInputRef.current?.focus()}
              study={study}
              stars={stars}
              sky={surface === 'sky'}
              previewBackup={!!backup}
              seedMode={seedMode}
              setSeedMode={setSeedMode}
              expand={() => setSurface('sky')}
              compact={surface === 'home' && (stars.visible.length > 0 || emptyWorkspace) ? universe(false) : null}
              glyphFamily={glyphFamily}
              workspace={activeWorkspace ?? undefined}
              workspaces={workspaces}
              workspaceMapCounts={mapCountByWorkspace}
              totalMapCount={maps.length}
              selectWorkspace={selectWorkspace}
              createWorkspace={() => { setNewWsName(''); setCreatingWorkspace(true); }}
              recent={recent}
              openMap={id => { remember({ id, expanded: false }); onOpenMap(id); }}
              library={showLibrary}
              settings={() => setSettingsOpen(true)}
              importFile={() => void openMapFilePicker()}
              recordCount={activeSoilSeeds.length}
              records={() => setSoilOpen(true)}
              notes={fieldNotes}
              workspaceNotes={workspaceNotes}
              putAside={id => setFieldIds(ids => ids.filter(item => item !== id))}
              bringNote={id => setFieldIds(ids => ids.includes(id) ? ids : [...ids, id])}
              updateNote={async (id, changes) => {
                const seed = workspaceNotes.find(item => item.id === id);
                if (!seed) throw new Error('Запись недоступна');
                await updateNote.mutateAsync({...seed, ...changes});
              }}
              makeMap={async (id, text) => {
                const seed = workspaceNotes.find(item => item.id === id && item.state === 'active');
                if (!seed || createMapMutation.isPending) throw new Error('Запись недоступна');
                const doc = await createMapMutation.mutateAsync({
                  title: text,
                  intention: text,
                  workspaceId: seed.workspaceId ?? targetWorkspaceId,
                  withStarterBranches: false,
                  initialViewMode: 'organic',
                  fromPortal: true,
                });
                try {
                  await updateNote.mutateAsync({
                    ...seed, text, state: 'grafted', graftedToMapId: doc.id, graftedNodeId: doc.rootIds[0],
                  });
                  setFieldIds(ids => ids.filter(item => item !== id));
                } catch {
                  setErrorMsg('Карта создана. Не удалось связать с ней запись, поэтому она осталась на поле.');
                }
                remember({ id: doc.id, expanded: false });
                onOpenMap(doc.id, { showWholeMap: true, fromPortal: true });
              }}
              leaveField={() => setFieldIds([])}
              growMap={async (title, initialBranches, projectionText) => {
                const doc = await createMapMutation.mutateAsync({
                  title,
                  initialBranches,
                  fromPortal: true,
                  projectionText,
                  workspaceId: targetWorkspaceId,
                  initialViewMode: 'organic',
                });
                remember({ id: doc.id, expanded: false });
                onOpenMap(doc.id, { showWholeMap: true, fromPortal: true });
              }}
              selected={exampleIndex}
              setSelected={setExampleIndex}
              useIdea={idea => {
                setEmergenceText(prev => prev ? prev + '\n' + idea : idea);
                focusThought();
              }}
            >
              {composer}
              {messages}
            </ThoughtPortal>
          )}
          <div className="thought-library" ref={libraryRef} tabIndex={-1}>
          {isInStream && messages}
          {isInStream ? (
            /* -------- ВЕРХНЯЯ ПАРЯЩАЯ ТРИАДА ОСТРОВОВ INSTREAM -------- */
            <header className="instream-home-rail" aria-label={t('Верхняя среда InStream')}>
              {/* ОСТРОВ 1: БРЕНД И ТЕРРИТОРИИ (ПРОСТРАНСТВА) */}
              <div className="instream-home-island instream-territory-island">
                <button type="button" className="instream-rail-btn" onClick={focusThought}>
                  <ArrowUp size={16} /> {t('К началу')}
                </button>
                <button type="button" className="instream-rail-btn" onClick={() => setSurface('sky')}>
                  {t('На карте')}
                </button>

                <span className="instream-island-sep" aria-hidden="true" />

                <nav
                  className="instream-territory-pills"
                  aria-label={t('Пространства (Workspaces)')}
                >
                  <button
                    type="button"
                    className={`instream-territory-pill ${
                      activeWorkspaceId === 'all' ? 'active' : ''
                    }`}
                    onClick={() => selectWorkspace('all')}
                  >
                    <span>{t('Все')}</span>
                    {maps.length > 0 && (
                      <span className="instream-territory-count">{maps.length}</span>
                    )}
                  </button>

                  {inlineWorkspaces.visible.map((ws) => {
                    const isActive = activeWorkspaceId === ws.id;
                    const count = mapCountByWorkspace.get(ws.id) ?? 0;
                    const showIcon = !LEGACY_CLERICAL_ICONS.has(ws.icon);
                    return (
                      <div
                        key={ws.id}
                        className={`instream-territory-pill-wrap ${isActive ? 'active' : ''}`}
                      >
                        <button
                          type="button"
                          className={`instream-territory-pill ${isActive ? 'active' : ''}`}
                          onClick={() => selectWorkspace(ws.id)}
                          title={`${ws.name} (${count})`}
                        >
                          <span
                            className="workspace-color-dot"
                            style={{ background: ws.color }}
                          />
                          {showIcon && (
                            <span className="instream-territory-emoji">{ws.icon}</span>
                          )}
                          <span className="instream-territory-name">{ws.name}</span>
                          {count > 0 && (
                            <span className="instream-territory-count">{count}</span>
                          )}
                        </button>
                        {isActive && ws.id !== DEFAULT_WORKSPACE_ID && (
                          <button
                            type="button"
                            className="instream-territory-del"
                            title={t('Удалить пространство (карты перейдут в основное)')}
                            aria-label={format('Удалить пространство {name}', { name: ws.name })}
                            onClick={() => {
                              selectWorkspace('all');
                              void deleteWorkspaceMutation.mutateAsync(ws.id);
                            }}
                          >
                            <X size={11} />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {inlineWorkspaces.overflow.length > 0 && (
                    <div className="instream-popover-anchor" ref={wsOverflowRef}>
                      <button
                        type="button"
                        className="instream-territory-pill"
                        onClick={() => setWsOverflowOpen((v) => !v)}
                        aria-expanded={wsOverflowOpen}
                      >
                        <span>+{inlineWorkspaces.overflow.length}</span>
                        <ChevronDown size={12} />
                      </button>
                      {wsOverflowOpen && (
                        <div className="instream-home-dropdown" role="menu">
                          {inlineWorkspaces.overflow.map((ws) => {
                            const count = mapCountByWorkspace.get(ws.id) ?? 0;
                            return (
                              <button
                                key={ws.id}
                                type="button"
                                role="menuitem"
                                className="map-card-popover-item"
                                onClick={() => selectWorkspace(ws.id)}
                              >
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                                  <span
                                    className="workspace-color-dot"
                                    style={{ background: ws.color }}
                                  />
                                  <span>{ws.name}</span>
                                </span>
                                <span className="dash-ws-count">{count}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="instream-popover-anchor">
                    <button
                      type="button"
                      className={`instream-territory-add-btn ${creatingWorkspace ? 'active' : ''}`}
                      title={t('Создать новое пространство')}
                      aria-label={t('Создать новое пространство')}
                      onClick={() => setCreatingWorkspace((v) => !v)}
                    >
                      <Plus size={14} />
                    </button>
                    {creatingWorkspace && !skyCreation && renderWorkspaceCreationForm(true)}
                  </div>
                </nav>
              </div>

              {/* ОСТРОВ 2: ПОИСК `/` И 3 РЕЖИМА ОБЗОРА БИБЛИОТЕКИ */}
              <div className="instream-home-island instream-center-island">
                <div className="instream-home-search">
                  <Search size={14} className="dash-search-icon" />
                  <input
                    ref={searchInputRef}
                    type="search"
                    className="dash-search-input instream-search-input"
                    aria-label={lex.searchPlaceholder}
                    placeholder={lex.searchPlaceholder}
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

                {maps.length > 0 && (
                  <>
                    <span className="instream-island-sep" aria-hidden="true" />
                    <div
                      className="dash-view-switch instream-optic-switch"
                      role="group"
                      aria-label={lex.opticSwitcherAria}
                    >
                      <button
                        type="button"
                        data-testid="garden-view-grid"
                        className={`dash-view-btn ${libraryLayout === 'grid' ? 'active' : ''}`}
                        onClick={() => changeLibraryLayout('grid')}
                        title={lex.libraryGridHint}
                        aria-pressed={libraryLayout === 'grid'}
                      >
                        <LayoutGrid size={14} />
                        <span>{lex.libraryGridLabel}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="garden-view-mycorrhiza"
                        className={`dash-view-btn ${
                          libraryLayout === 'mycorrhiza' ? 'active' : ''
                        }`}
                        onClick={() => changeLibraryLayout('mycorrhiza')}
                        title={lex.libraryTopologyHint}
                        aria-pressed={libraryLayout === 'mycorrhiza'}
                      >
                        <MycorrhizaGlyph size={14} family={glyphFamily} />
                        <span>{lex.libraryTopologyLabel}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="garden-view-list"
                        className={`dash-view-btn ${libraryLayout === 'list' ? 'active' : ''}`}
                        onClick={() => changeLibraryLayout('list')}
                        title={lex.libraryListHint}
                        aria-pressed={libraryLayout === 'list'}
                      >
                        <List size={14} />
                        <span>{lex.libraryListLabel}</span>
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* ОСТРОВ 3: БУФЕР ИМПУЛЬСОВ, ПУТЕВОДИТЕЛИ, СРЕДА/АРХИВ И ЛИЧНЫЙ КОКОН */}
              <div className="instream-home-island instream-right-island">
                <button
                  type="button"
                  data-testid="home-soil-trigger"
                  className={`instream-rail-btn ${soilOpen ? 'active' : ''} ${
                    hasSoilResonance ? 'has-resonance' : ''
                  }`}
                  onClick={() => setSoilOpen(true)}
                  title={
                    hasSoilResonance
                      ? lex.bufferTriggerResonanceHint
                      : lex.bufferTriggerCalmHint
                  }
                >
                  <SoilSeedGlyph
                    size={16}
                    family={glyphFamily}
                    resonating={hasSoilResonance}
                  />
                  <span>{lex.bufferName}</span>
                  {hasSoilResonance && (
                    <span
                      className="instream-soil-resonance-dot"
                      data-testid="home-soil-resonance-dot"
                      aria-label={lex.bufferResonanceAria}
                    />
                  )}
                </button>

                <button
                  type="button"
                  data-testid="home-guides-trigger"
                  className={`instream-rail-btn ${starterOpen ? 'active' : ''}`}
                  onClick={() => setStarterManualOpen(!starterOpen)}
                  aria-expanded={starterOpen}
                  title={t('Жизненные путеводители, шаблоны, практики «Руки помнят» и примеры')}
                >
                  <Compass size={15} />
                  <span>{t('Шаблоны и гайды')}</span>
                </button>

                <button type="button" className="instream-rail-btn" onClick={() => fileInputRef.current?.click()}
                  aria-label={t('Открыть файл')} title={t('Открыть файл')}>
                  <EmergenceGlyph size={17} family={glyphFamily} />
                  {glyphLabelMode !== 'glyph-only' && <span>{t('Открыть')}</span>}
                </button>
                <button type="button" className="instream-rail-btn" data-testid="home-preserve-menu-trigger"
                  onClick={openBackup} aria-haspopup="dialog">
                  <PreserveProjectGlyph size={17} family={glyphFamily} />
                  <span>{t('Резервные копии')}</span>
                </button>

                <span className="instream-island-sep" aria-hidden="true" />

                <div className="instream-cocoon-icons">
                  {!isLoading && !loadingNotes && <LanguageMenu value={lang} variant="toolbar" />}
                  <button
                    type="button"
                    data-testid="dashboard-comfort-mode-toggle"
                    className={`instream-cocoon-btn ${comfortActive ? 'active' : ''}`}
                    onClick={() => toggleComfortErgonomicMode()}
                    aria-pressed={comfortActive}
                    title={t('Крупный спокойный режим (удобно детям и старшему поколению 60+)')}
                    aria-label={t('Крупный спокойный режим')}
                  >
                    <Eye size={15} />
                    {comfortActive && <span>{t('Крупно')}</span>}
                  </button>

                  <button
                    type="button"
                    className="instream-cocoon-btn"
                    onClick={() => toggleUiDarkAppearance()}
                    title={uiIsDark ? t('Светлая тема приложения за пределами Home') : t('Тёмная тема приложения за пределами Home')}
                    aria-label={t('Переключить тему интерфейса')}
                  >
                    {uiIsDark ? <Sun size={15} /> : <Moon size={15} />}
                  </button>

                  <button
                    type="button"
                    className={`instream-cocoon-btn ${appUpdate.updateAvailable ? 'is-active' : ''}`}
                    disabled={appUpdate.updating}
                    onClick={() => void applyAppUpdate()}
                    title={
                      appUpdate.updateAvailable
                        ? t('Доступна новая версия — обновить приложение')
                        : t('Обновить приложение (сбросить кэш PWA и загрузить свежую версию)')
                    }
                    aria-label={t('Обновить приложение')}
                  >
                    <RefreshCw size={15} />
                    {appUpdate.updateAvailable && <span>{t('Обновить')}</span>}
                  </button>

                  <button
                    type="button"
                    className="instream-cocoon-btn"
                    onClick={() => setSettingsOpen(true)}
                    title={t('Настройки приложения')}
                    aria-label={t('Настройки приложения')}
                  >
                    <Settings size={15} />
                  </button>

                  {adminTuning.adminModeEnabled && (
                    <button
                      type="button"
                      data-testid="open-admin-workbench-btn"
                      className="admin-pill-trigger"
                      onClick={() => openAdminWorkbench()}
                      title={t('Открыть Лабораторию Admin: онтология и fine-tuning терминологии (⌘⌥⇧A)')}
                    >
                      Admin
                    </button>
                  )}
                </div>
              </div>
            </header>
          ) : (
            /* -------- CLASSIC TOPBAR -------- */
            <header className="dash-main-topbar">
              <div className="dash-workspace-heading">
                {activeWorkspace ? (
                  <>
                    {!LEGACY_CLERICAL_ICONS.has(activeWorkspace.icon) && (
                      <span className="dash-heading-emoji">{activeWorkspace.icon}</span>
                    )}
                    <h2 className="dash-heading-title">{activeWorkspace.name}</h2>
                  </>
                ) : (
                  <h2 className="dash-heading-title">{t('Мои карты')}</h2>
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
                      placeholder={t('Найти карту…')}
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
                >
                  <Eye size={15} />
                  <span>{t('Крупный режим')}</span>
                </button>

                <button
                  type="button"
                  className="btn"
                  style={{ height: 36, padding: '0 12px', fontSize: 13 }}
                  onClick={() => setSoilOpen(true)}
                >
                  <SoilSeedGlyph size={15} family={glyphFamily} resonating={hasSoilResonance} />
                  <span>{lex.bufferName}</span>
                </button>

                <button
                  type="button"
                  className={`btn ${starterOpen ? 'dash-shelf-toggle-active' : ''}`}
                  style={{ height: 36, padding: '0 12px', fontSize: 13 }}
                  onClick={() => setStarterManualOpen(!starterOpen)}
                  aria-expanded={starterOpen}
                >
                  <Compass size={15} />
                  <span>{t('Шаблоны и гайды')}</span>
                </button>

                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ height: 36, padding: '0 15px', fontSize: 13.5 }}
                  disabled={createMapMutation.isPending}
                  onClick={() => void handleCreateMapFromEmergence()}
                >
                  <EmergenceGlyph size={17} family={glyphFamily} />
                  <span>{t('Новая карта')}</span>
                </button>
              </div>
            </header>
          )}

          {!isInStream && composer}
          {!isInStream && messages}

          {/* Спокойная полоса первого входа (без блокирующих модалок) */}
          {!isInStream && !isLoading &&
            maps.length === 0 &&
            !onboarding.welcomeBannerDismissed &&
            !onboarding.completedTrackIds.includes(CORE_BASICS_TRACK_ID) && (
              <section
                className="dash-welcome-strip"
                data-testid="dashboard-welcome-onboarding-strip"
                aria-label={t('Быстрый старт и настройка комфорта')}
              >
                <div className="dash-welcome-copy">
                  <div className="dash-welcome-title">{lex.welcomeBannerTitle}</div>
                  <div className="dash-welcome-desc">
                    {t('Выберите комфортный масштаб или пройдите 6 шагов на своей первой карте за одну минуту.')}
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
                        ? t('Крупный режим включён')
                        : t('Крупно и просто (детям и 60+)')}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="welcome-migration-import-btn"
                    className="btn"
                    style={{ height: 34, padding: '0 11px', fontSize: 12.5 }}
                    onClick={() => {
                      migrationInputRef.current?.click();
                    }}
                    title={t('Импортировать архивы iMindMap (.imx), MindManager (.mmap) или ThinkIt (.mytx) с коротким туром адаптации')}
                  >
                    <FileUp size={14} />
                    <span>{t('Перевезти архив (.imx / .mmap)')}</span>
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
                    <span>{t('Живая практика за 60 сек')}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="welcome-dismiss-btn"
                    className="dash-icon-btn"
                    onClick={() => dismissOnboardingWelcomeBanner()}
                    title={t('Скрыть приветственную полосу')}
                    aria-label={t('Скрыть приветственную полосу')}
                  >
                    <X size={14} />
                  </button>
                </div>
              </section>
            )}

          {/* ================= ТРЁХКОНТУРНАЯ ПОЛКА: ПУТЕВОДИТЕЛИ, ПРАКТИКИ И ПРИМЕРЫ ================= */}
          {starterOpen && (
            <section className="dash-starter-shelf" aria-label={t('Путеводители, практики и примеры')}>
              <div className="dash-starter-header">
                <div className="dash-starter-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={starterTab === 'templates'}
                    className={`dash-starter-tab ${starterTab === 'templates' ? 'active' : ''}`}
                    onClick={() => setStarterTab('templates')}
                  >
                    {format('Создать по шаблону и гайду ({count})', { count: pluginTemplates.length + 2 })}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="starter-tab-tracks"
                    aria-selected={starterTab === 'tracks'}
                    className={`dash-starter-tab ${starterTab === 'tracks' ? 'active' : ''}`}
                    onClick={() => setStarterTab('tracks')}
                  >
                    {format('Практики «Руки помнят» ({count})', { count: allOnboardingTracks.length })}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={starterTab === 'examples'}
                    className={`dash-starter-tab ${starterTab === 'examples' ? 'active' : ''}`}
                    onClick={() => setStarterTab('examples')}
                  >
                    {format('Открыть пример ({count})', { count: BUNDLED_IMX_SAMPLES.length + 1 })}
                  </button>
                </div>

                {maps.length > 0 && (
                  <button
                    type="button"
                    className="dash-shelf-collapse-btn"
                    onClick={() => setStarterManualOpen(false)}
                    title={t('Скрыть галерею путеводителей')}
                  >
                    <span>{t('Скрыть')}</span>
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
                      aria-label={t('Фильтр гайдов по жизненным задачам')}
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
                          {t(chip.label)}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="dash-starter-grid" data-category={guideCategory}>
                    {guideCategory === 'all' && (
                      <>
                        <button
                          type="button"
                          className="dash-starter-card"
                          disabled={createMapMutation.isPending}
                          onClick={() => void handleCreateMapFromEmergence('organic')}
                        >
                          <div
                            className="dash-starter-icon"
                            style={{ background: 'rgba(2, 132, 199, 0.14)', color: '#0284c7' }}
                          >
                            <EmergenceGlyph size={18} family={glyphFamily} />
                          </div>
                          <div className="dash-starter-meta">
                            <div className="dash-starter-title">{t('Чистый холст')}</div>
                            <div className="dash-starter-desc">{t('Органическая карта с нуля')}</div>
                          </div>
                          <span className="dash-starter-verb">{t('Создать')}</span>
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
                            <CircleDot size={17} />
                          </div>
                          <div className="dash-starter-meta">
                            <div className="dash-starter-title">{t('Набросать идеи')}</div>
                            <div className="dash-starter-desc">{t('Поток мыслей · Седиментация')}</div>
                          </div>
                          <span className="dash-starter-verb">{t('Поток →')}</span>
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
                          data-template-category={tpl.category}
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
                                {tpl.audienceLabel ?? (complexityMeta ? t(complexityMeta.label) : '')}
                              </div>
                            )}
                          </div>
                          <span className="dash-starter-verb">
                            {tpl.autoOpenRootAttachmentInSplit ? t('Гайд →') : t('Создать')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : starterTab === 'tracks' ? (
                <div className="dash-starter-grid">
                  {allOnboardingTracks.map((track) => {
                    const completed = onboarding.completedTrackIds.includes(track.id);
                    return (
                      <button
                        key={track.id}
                        type="button"
                        data-onboarding-track-card={track.id}
                        className="dash-starter-card"
                        disabled={createMapMutation.isPending}
                        onClick={() => void handleStartOnboardingPracticeTrack(track)}
                      >
                        <div
                          className="dash-starter-icon"
                          style={{
                            background: completed
                              ? 'rgba(16, 185, 129, 0.14)'
                              : 'rgba(56, 189, 248, 0.14)',
                            color: completed ? '#10b981' : '#0284c7',
                            fontSize: 17,
                          }}
                        >
                          <span aria-hidden="true">{track.emoji || '🧭'}</span>
                        </div>
                        <div className="dash-starter-meta">
                          <div className="dash-starter-title">{track.title}</div>
                          <div className="dash-starter-desc">{track.subtitle}</div>
                          <div className="dash-starter-subpill">
                            {format('{duration} · {steps} шагов', { duration: track.estimatedDurationLabel, steps: track.steps.length })}
                            {completed ? ` · ${t('✓ Пройдено')}` : ''}
                          </div>
                        </div>
                        <span className="dash-starter-verb">
                          {completed ? t('Повторить') : t('Практика →')}
                        </span>
                      </button>
                    );
                  })}
                </div>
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
                      <div className="dash-starter-title">{t('Стартовый пример')}</div>
                      <div className="dash-starter-desc">{t('Живая карта с готовыми ветками')}</div>
                    </div>
                    <span className="dash-starter-verb">{t('Открыть')}</span>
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
                          {loadingSample === sample.fileName ? t('Открытие…') : sample.label}
                        </div>
                        <div className="dash-starter-desc">{t(sample.subtitle)}</div>
                      </div>
                      <span className="dash-starter-verb">{t('Открыть')}</span>
                    </button>
                  ))}

                  <button
                    type="button"
                    className="dash-starter-card"
                    disabled={importFileMutation.isPending}
                    onClick={() => {
                      migrationInputRef.current?.click();
                    }}
                  >
                    <div
                      className="dash-starter-icon"
                      style={{ background: 'rgba(124, 58, 237, 0.14)', color: '#8b5cf6' }}
                    >
                      <FileUp size={17} />
                    </div>
                    <div className="dash-starter-meta">
                      <div className="dash-starter-title">{t('Перевезти свой архив')}</div>
                      <div className="dash-starter-desc">
                        {t('Импорт .imx, .mmap, .mytx с туром адаптации')}
                      </div>
                    </div>
                    <span className="dash-starter-verb">{t('Импорт →')}</span>
                  </button>
                </div>
              )}
            </section>
          )}

          {/* Совпадения в буфере импульсов при глобальном поиске `/` */}
          {matchingSoilSeedsForSearch.length > 0 && (
            <section
              className="instream-soil-search-hits"
              data-testid="home-soil-search-hits"
              aria-label={lex.bufferSearchHitsPrefix}
            >
              <div className="instream-soil-hits-label">
                <SoilSeedGlyph size={14} family={glyphFamily} />
                <span>
                  {lex.bufferSearchHitsPrefix} ({matchingSoilSeedsForSearch.length}):
                </span>
              </div>
              <div className="instream-soil-hits-list">
                {matchingSoilSeedsForSearch.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="instream-soil-hit-chip"
                    onClick={() => setSoilOpen(true)}
                  >
                    «{s.text.length > 64 ? `${s.text.slice(0, 61)}…` : s.text}»
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* ================= ФОКУСНЫЙ ВОЗВРАТ «В ПОТОКЕ» (CONTINUE FLOW HERO) ================= */}
          {continueHeroMap && (() => {
            const heroPulse = rolledPulseByMapId.get(continueHeroMap.id);
            const heroSubmaps = childSubmapsByParentId.get(continueHeroMap.id) ?? [];
            const heroWs = wsById.get(continueHeroMap.workspaceId ?? DEFAULT_WORKSPACE_ID);
            return (
              <section
                className="instream-continue-hero"
                data-testid="instream-continue-hero"
                onClick={() => onOpenMap(continueHeroMap.id)}
                onMouseEnter={() => setHoveredCardId(continueHeroMap.id)}
                onMouseLeave={() =>
                  setHoveredCardId((prev) => (prev === continueHeroMap.id ? null : prev))
                }
              >
                <div
                  className="instream-hero-preview"
                  style={resolveCardPreviewStyle(continueHeroMap, libraryIsDark)}
                  dangerouslySetInnerHTML={{
                    __html: continueHeroMap.previewSvg ?? '',
                  }}
                />

                <div className="instream-hero-content">
                  <div className="instream-hero-eyebrow">
                    <span className="instream-hero-live-pill">{t('В потоке')}</span>
                    <span className="dash-quiet-tag">
                      {t(formatSurfaceLabel(continueHeroMap.viewMode))}
                    </span>
                    {activeWorkspaceId === 'all' && heroWs && (
                      <span className="dash-quiet-tag">
                        <span
                          className="workspace-color-dot"
                          style={{ background: heroWs.color, width: 7, height: 7 }}
                        />
                        {heroWs.name}
                      </span>
                    )}
                    <span className="map-card-date">
                      {new Date(continueHeroMap.updatedAt).toLocaleString(locale, {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  <h2 className="instream-hero-title">{continueHeroMap.title}</h2>

                  {(continueHeroMap.activeFocusLabel || continueHeroMap.intentionLabel) && (
                    <div className="instream-hero-horizon-callout">
                      <HorizonCompassGlyph size={15} family={glyphFamily} />
                      <span>
                        {continueHeroMap.activeFocusLabel
                          ? format('Цель: {label}', { label: continueHeroMap.activeFocusLabel })
                          : format('Намерение: {label}', { label: continueHeroMap.intentionLabel! })}
                      </span>
                    </div>
                  )}

                  <div className="instream-hero-signals">
                    <span className="dash-quiet-tag">{format('{count} узлов', { count: continueHeroMap.nodeCount })}</span>
                    {(continueHeroMap.rootSourceMapIds?.length ?? 0) > 0 && (
                      <span className="dash-quiet-tag" title={lex.sourcesTooltip}>
                        ↗ {lex.sourcesLabel}: {continueHeroMap.rootSourceMapIds!.length}
                      </span>
                    )}
                    {(continueHeroMap.sproutedMapIds?.length ?? 0) > 0 && (
                      <span className="dash-quiet-tag" title={lex.projectionsTooltip}>
                        ✧ {lex.projectionsLabel}: {continueHeroMap.sproutedMapIds!.length}
                      </span>
                    )}
                    {(continueHeroMap.horizonCount ?? 0) > 0 && (
                      <span className="dash-quiet-tag">
                        {format('Горизонт: {count}', { count: continueHeroMap.horizonCount! })}
                      </span>
                    )}
                    {heroPulse && heroPulse.openQuestionCount > 0 && (
                      <span className="dash-quiet-tag" title={t('Открытые вопросы в карте и подкартах')}>
                        {format('? Вопросы: {count}', { count: heroPulse.openQuestionCount })}
                      </span>
                    )}
                    {heroPulse && heroPulse.tensionCount > 0 && (
                      <span className="dash-quiet-tag" title={t('Точки трения и компромиссов')}>
                        {format('⚡ Трения: {count}', { count: heroPulse.tensionCount })}
                      </span>
                    )}
                    {heroPulse && heroPulse.unverifiedAssumptionCount > 0 && (
                      <span className="dash-quiet-tag" title={t('Допущения для проверки опор')}>
                        {format('Опоры: {count}', { count: heroPulse.unverifiedAssumptionCount })}
                      </span>
                    )}
                  </div>

                  {heroSubmaps.length > 0 && (
                    <div
                      className="instream-hero-submaps"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="instream-hero-submaps-label">{t('Подкарты:')}</span>
                      {heroSubmaps.slice(0, 4).map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          className="instream-submap-jump-chip"
                          onClick={() => onOpenMap(sub.id)}
                        >
                          <CornerDownRight size={11} />
                          <span>{sub.title}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div
                    className="instream-hero-actions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className="btn btn-primary instream-hero-open-btn"
                      onClick={() => onOpenMap(continueHeroMap.id)}
                    >
                      <span>{t('Продолжить поток →')}</span>
                    </button>

                    <button
                      type="button"
                      className="btn instream-hero-horizon-btn"
                      onClick={() =>
                        onOpenMap(continueHeroMap.id, { openHorizonOnEntry: true })
                      }
                      title={t('Открыть карту сразу на поверхности ✧ Горизонт')}
                    >
                      <HorizonCompassGlyph size={15} family={glyphFamily} />
                      <span>{t('Горизонт')}</span>
                    </button>

                    {renderCardMenu(continueHeroMap)}
                  </div>
                </div>
              </section>
            );
          })()}

          {/* ================= ПАНЕЛЬ ЛИНЗ ОТБОРА И СОРТИРОВКИ БИБЛИОТЕКИ ================= */}
          {maps.length > 0 && (
            <div className="dash-library-bar instream-garden-bar">
              <div className="instream-garden-bar-left">
                <div className="dash-library-label">
                  {search.trim()
                    ? format('Найдено: {count}', { count: filteredMaps.length })
                    : activeWorkspace
                      ? activeWorkspace.name
                      : continueHeroMap
                        ? lex.librarySectionAllHeading
                        : t('Недавние карты')}
                </div>

                {(gardenSignals.horizonMaps > 0 ||
                  gardenSignals.lineageMaps > 0 ||
                  gardenSignals.pulseMaps > 0) && (
                  <div
                    className="instream-garden-lenses"
                    role="group"
                    aria-label={t('Линзы отбора пространств')}
                  >
                    <button
                      type="button"
                      data-testid="garden-lens-all"
                      className={`instream-lens-chip ${gardenFilterLens === 'all' ? 'active' : ''}`}
                      onClick={() => setGardenFilterLens('all')}
                    >
                      {t('Все')}
                    </button>
                    {gardenSignals.horizonMaps > 0 && (
                      <button
                        type="button"
                        data-testid="garden-lens-horizon"
                        className={`instream-lens-chip ${
                          gardenFilterLens === 'horizon' ? 'active' : ''
                        }`}
                        onClick={() =>
                          setGardenFilterLens((prev) => (prev === 'horizon' ? 'all' : 'horizon'))
                        }
                      >
                        {lex.lensHorizonLabel}
                      </button>
                    )}
                    {gardenSignals.lineageMaps > 0 && (
                      <button
                        type="button"
                        data-testid="garden-lens-lineage"
                        className={`instream-lens-chip ${
                          gardenFilterLens === 'lineage' ? 'active' : ''
                        }`}
                        onClick={() =>
                          setGardenFilterLens((prev) => (prev === 'lineage' ? 'all' : 'lineage'))
                        }
                      >
                        {lex.lensLineageLabel}
                      </button>
                    )}
                    {gardenSignals.pulseMaps > 0 && (
                      <button
                        type="button"
                        data-testid="garden-lens-pulse"
                        className={`instream-lens-chip ${
                          gardenFilterLens === 'pulse' ? 'active' : ''
                        }`}
                        onClick={() =>
                          setGardenFilterLens((prev) => (prev === 'pulse' ? 'all' : 'pulse'))
                        }
                        title={lex.lensPulseTooltip}
                      >
                        {lex.lensPulseLabel}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="dash-library-controls">
                {libraryLayout === 'grid' &&
                  gardenSignals.nestedSubmaps > 0 &&
                  !search.trim() && (
                    <button
                      type="button"
                      data-testid="toggle-submap-stacking"
                      className={`instream-lens-chip ${flattenSubmaps ? 'active' : ''}`}
                      onClick={() => setFlattenSubmaps((v) => !v)}
                      title={
                        flattenSubmaps
                          ? t('Собрать вложенные подкарты обратно под родительские карты')
                          : t('Развернуть все вложенные подкарты отдельными карточками')
                      }
                    >
                      {flattenSubmaps
                        ? t('Свернуть подкарты')
                        : format('Подкарты в стеке ({count})', { count: gardenSignals.nestedSubmaps })}
                    </button>
                  )}

                {filteredMaps.length > 0 && libraryLayout !== 'mycorrhiza' && (
                  <select
                    aria-label={t('Сортировка карт')}
                    className="dash-sort-select"
                    value={librarySort}
                    onChange={(e) => setLibrarySort(e.target.value as LibrarySort)}
                  >
                    <option value="recent">{t('По дате изменения')}</option>
                    <option value="title">{t('По названию')}</option>
                    <option value="nodes">{t('По глубине карты')}</option>
                  </select>
                )}

                {!isInStream && (
                  <div className="dash-view-switch" role="group" aria-label={t('Вид библиотеки')}>
                    <button
                      type="button"
                      className={`dash-view-btn ${libraryLayout === 'grid' ? 'active' : ''}`}
                      onClick={() => changeLibraryLayout('grid')}
                      title={t('Карточки с обложкой')}
                      aria-pressed={libraryLayout === 'grid'}
                    >
                      <LayoutGrid size={15} />
                    </button>
                    <button
                      type="button"
                      className={`dash-view-btn ${libraryLayout === 'mycorrhiza' ? 'active' : ''}`}
                      onClick={() => changeLibraryLayout('mycorrhiza')}
                      title={lex.libraryTopologyHint}
                      aria-pressed={libraryLayout === 'mycorrhiza'}
                    >
                      <MycorrhizaGlyph size={15} family={glyphFamily} />
                    </button>
                    <button
                      type="button"
                      className={`dash-view-btn ${libraryLayout === 'list' ? 'active' : ''}`}
                      onClick={() => changeLibraryLayout('list')}
                      title={t('Компактный список')}
                      aria-pressed={libraryLayout === 'list'}
                    >
                      <List size={15} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= СЦЕНА ПРОСТРАНСТВ: КАРТЫ / ТОПОЛОГИЯ / СПИСОК ================= */}
          {isLoading ? (
            <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
              {lex.libraryLoadingLabel}
            </div>
          ) : filteredMaps.length === 0 ? (
            <div className="dashboard-empty-card">
              <div className="dash-empty-icon">
                <EmergenceGlyph size={24} family={glyphFamily} />
              </div>
              <div style={{ fontSize: 17, fontWeight: 650, marginBottom: 6 }}>
                {search.trim()
                  ? t('По запросу ничего не найдено')
                  : gardenFilterLens !== 'all'
                    ? t('В выбранном фильтре пока нет карт')
                    : maps.length === 0
                      ? lex.emptyLibraryTitle
                      : lex.emptyTerritoryTitle}
              </div>
              <div
                style={{
                  fontSize: 13.5,
                  color: 'var(--text-secondary)',
                  maxWidth: 470,
                  margin: '0 auto 20px',
                  lineHeight: 1.5,
                }}
              >
                {search.trim() || gardenFilterLens !== 'all'
                  ? t('Сбросьте фильтр или переключитесь на «Все» для обзора всей библиотеки.')
                  : emptyWorkspace
                    ? format('Создайте первую карту в «{name}» или откройте карты из других пространств.', { name: activeWorkspace.name })
                    : lex.emptyLibraryDesc}
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
                {search.trim() || gardenFilterLens !== 'all' ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setSearch('');
                      setGardenFilterLens('all');
                    }}
                  >
                    {t('Показать все карты')}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleCreateMapFromEmergence()}
                    >
                      <EmergenceGlyph size={16} family={glyphFamily} />
                      <span>{t('Создать карту')}</span>
                    </button>
                    {emptyWorkspace && (
                      <button type="button" className="btn" onClick={() => selectWorkspace('all')}>
                        <LayoutGrid size={16} />
                        <span>{format('Все карты ({count})', { count: maps.length })}</span>
                      </button>
                    )}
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
                      <span>{t('Открыть пример')}</span>
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void openMapFilePicker()}
                    >
                      <FileUp size={16} />
                      <span>{t('Импортировать файл')}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : libraryLayout === 'mycorrhiza' ? (
            <MycorrhizaConstellationView
              maps={filteredMaps}
              allMaps={maps}
              workspaces={workspaces}
              activeWorkspaceId={activeWorkspaceId}
              isDark={libraryIsDark}
              onOpenMap={onOpenMap}
            />
          ) : libraryLayout === 'grid' ? (
            gridMaps.length > 0 && (
              <div className="maps-grid">
                {gridMaps.map((m) => {
                  const childSubmaps = childSubmapsByParentId.get(m.id) ?? [];
                  const isSubmapsExpanded = expandedSubmapParentId === m.id;
                  const lineageRel = hoveredCardRelations.get(m.id);
                  const rolledPulse = rolledPulseByMapId.get(m.id);
                  const parentTitle = m.parentMapId ? allMapsById.get(m.parentMapId)?.title : undefined;
                  const mapWs =
                    activeWorkspaceId === 'all'
                      ? wsById.get(m.workspaceId ?? DEFAULT_WORKSPACE_ID)
                      : undefined;

                  return (
                    <article
                      key={m.id}
                      data-map-card-id={m.id}
                      data-in-backup={highlight?.has(m.id)}
                      data-lineage-relation={lineageRel}
                      className={`map-card ${lineageRel ? `is-lineage-${lineageRel}` : ''}`}
                      onClick={() => onOpenMap(m.id)}
                      onMouseEnter={() => setHoveredCardId(m.id)}
                      onMouseLeave={() =>
                        setHoveredCardId((prev) => (prev === m.id ? null : prev))
                      }
                    >
                      <div
                        className="map-card-preview"
                        style={resolveCardPreviewStyle(m, libraryIsDark)}
                        dangerouslySetInnerHTML={{
                          __html: m.previewSvg ?? '',
                        }}
                      />

                      {lineageRel && (
                        <div className={`map-card-lineage-whisper is-${lineageRel}`}>
                          {lineageRel === 'root'
                            ? lex.hoverSourceBadge
                            : lex.hoverProjectionBadge}
                        </div>
                      )}

                      <div className="map-card-body">
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <h3 className="map-card-title">{m.title}</h3>
                          <div className="map-card-subline">
                            <MapStorage map={m} view="path" />
                            <span className="map-card-date">
                              {new Date(m.updatedAt).toLocaleString(locale, {
                                day: '2-digit',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>

                            {mapWs && workspaces.length > 1 && (
                              <span
                                className="dash-quiet-tag"
                                title={format('Территория: {name}', { name: mapWs.name })}
                              >
                                <span
                                  className="workspace-color-dot"
                                  style={{ background: mapWs.color, width: 6, height: 6 }}
                                />
                                {mapWs.name}
                              </span>
                            )}

                            {m.parentMapId && (
                              <span
                                className="dash-quiet-tag"
                                title={
                                  parentTitle
                                    ? format('Подкарта пространства «{title}»', { title: parentTitle })
                                    : t('Вложенная подкарта')
                                }
                              >
                                <CornerDownRight size={10} />{' '}
                                {parentTitle ? `${parentTitle}` : t('Подкарта')}
                              </span>
                            )}

                            {(m.rootSourceMapIds?.length ?? 0) > 0 && (
                              <span
                                className="dash-quiet-tag"
                                title={lex.sourcesTooltip}
                              >
                                ↗ {lex.sourcesLabel}: {m.rootSourceMapIds!.length}
                              </span>
                            )}

                            {(m.sproutedMapIds?.length ?? 0) > 0 && (
                              <span
                                className="dash-quiet-tag"
                                title={lex.projectionsTooltip}
                              >
                                ✧ {lex.projectionsLabel}: {m.sproutedMapIds!.length}
                              </span>
                            )}

                            {rolledPulse &&
                              (rolledPulse.openQuestionCount > 0 ||
                                rolledPulse.tensionCount > 0) && (
                                <span
                                  className="dash-quiet-tag"
                                  title={lex.pulseBadgeTooltip}
                                >
                                  {rolledPulse.openQuestionCount > 0
                                    ? `?${rolledPulse.openQuestionCount}`
                                    : ''}
                                  {rolledPulse.openQuestionCount > 0 &&
                                  rolledPulse.tensionCount > 0
                                    ? ' · '
                                    : ''}
                                  {rolledPulse.tensionCount > 0
                                    ? `⚡${rolledPulse.tensionCount}`
                                    : ''}
                                </span>
                              )}

                            {/* Свёрнутый стек вложенных вертикальных подкарт */}
                            {childSubmaps.length > 0 && (
                              <div
                                className="map-card-submaps-wrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  data-testid={`submaps-stack-btn-${m.id}`}
                                  className={`map-card-submaps-pill ${
                                    isSubmapsExpanded ? 'active' : ''
                                  }`}
                                  onClick={() =>
                                    setExpandedSubmapParentId((prev) =>
                                      prev === m.id ? null : m.id,
                                    )
                                  }
                                  aria-expanded={isSubmapsExpanded}
                                >
                                  <CornerDownRight size={10} />
                                  <span>{format('Подкарты: {count}', { count: childSubmaps.length })}</span>
                                  <ChevronDown size={11} />
                                </button>

                                {isSubmapsExpanded && (
                                  <div
                                    className="map-card-submaps-popover"
                                    data-testid={`submaps-popover-${m.id}`}
                                    role="menu"
                                  >
                                    <div className="map-card-popover-label">
                                      {format('Вложенные подкарты ({count})', { count: childSubmaps.length })}
                                    </div>
                                    {childSubmaps.map((sub) => (
                                      <button
                                        key={sub.id}
                                        type="button"
                                        role="menuitem"
                                        className="map-card-popover-item"
                                        onClick={() => {
                                          setExpandedSubmapParentId(null);
                                          onOpenMap(sub.id);
                                        }}
                                      >
                                        <span
                                          style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: 6,
                                            minWidth: 0,
                                          }}
                                        >
                                          <CornerDownRight size={12} />
                                          <span
                                            style={{
                                              overflow: 'hidden',
                                              textOverflow: 'ellipsis',
                                              whiteSpace: 'nowrap',
                                            }}
                                          >
                                            {sub.title}
                                          </span>
                                        </span>
                                        <span className="dash-ws-count">{sub.nodeCount}</span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          {(m.activeFocusLabel || m.intentionLabel) && (
                            <div
                              className="map-card-horizon-line"
                              title={
                                m.activeFocusLabel
                                  ? format('Цель: {label}', { label: m.activeFocusLabel })
                                  : format('Намерение: {label}', { label: m.intentionLabel! })
                              }
                            >
                              <HorizonCompassGlyph size={12} family={glyphFamily} />
                              <span>{m.activeFocusLabel ?? m.intentionLabel}</span>
                            </div>
                          )}
                        </div>

                        {renderCardMenu(m)}
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : (
            <div className="maps-list-table" role="list">
              {filteredMaps.map((m) => (
                <div
                  key={m.id}
                  role="listitem"
                  className="maps-list-row"
                  data-in-backup={highlight?.has(m.id)}
                  onClick={() => onOpenMap(m.id)}
                >
                  <div
                    className="maps-list-thumb"
                    style={resolveCardPreviewStyle(m, libraryIsDark)}
                    dangerouslySetInnerHTML={{ __html: m.previewSvg ?? '' }}
                  />
                  <div className="maps-list-main">
                    <div className="maps-list-title">{m.title}</div>
                    <MapStorage map={m} view="path" />
                    {(m.parentMapId ||
                      m.activeFocusLabel ||
                      m.intentionLabel ||
                      (m.rootSourceMapIds?.length ?? 0) > 0 ||
                      (m.sproutedMapIds?.length ?? 0) > 0) && (
                      <div
                        className="maps-list-sub"
                        style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}
                      >
                        {m.parentMapId && (
                          <span className="dash-quiet-tag">
                            <CornerDownRight size={10} /> {t('Подкарта')}
                          </span>
                        )}
                        {(m.activeFocusLabel || m.intentionLabel) && (
                          <span
                            className="dash-quiet-tag"
                            title={format('Ориентир: {label}', { label: m.activeFocusLabel ?? m.intentionLabel! })}
                          >
                            ✧ {m.activeFocusLabel ?? m.intentionLabel}
                          </span>
                        )}
                        {(m.rootSourceMapIds?.length ?? 0) > 0 && (
                          <span className="dash-quiet-tag" title={lex.sourcesTooltip}>
                            ↗ {lex.sourcesLabel}: {m.rootSourceMapIds!.length}
                          </span>
                        )}
                        {(m.sproutedMapIds?.length ?? 0) > 0 && (
                          <span className="dash-quiet-tag" title={lex.projectionsTooltip}>
                            ✧ {lex.projectionsLabel}: {m.sproutedMapIds!.length}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <span className="maps-list-date">
                    {new Date(m.updatedAt).toLocaleString(locale, {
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
          </div>
        </main>
      </div>

      <SoilDrawerSheet
        open={soilOpen}
        onClose={() => setSoilOpen(false)}
        seeds={soilSeeds.filter(seed => seed.state !== 'composted')}
        maps={maps}
        targetWorkspaceId={targetWorkspaceId}
        onOpenMap={onOpenMap}
      />

      <AppSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} onBackups={openBackup} />
      {pendingUnlock && (
        <EncryptedMapDialog
          mode="unlock"
          dark={uiIsDark}
          fileName={pendingUnlock.fileName}
          encryptedBytes={pendingUnlock.encryptedBytes}
          fileHandle={pendingUnlock.fileHandle}
          onClose={() => setPendingUnlock(null)}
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
            setPendingUnlock(null);
            onOpenMap(sessionId);
          }}
        />
      )}
      {discovering && (
        <DiscoveryDialog
          maps={maps}
          accept={importAccept}
          matches={files => {
            const matches = new Map<string, { name: string; path: string }>();
            for (const file of files) if (file.id) matches.set(file.id, { name: file.name, path: file.path });
            setFoundFiles(matches);
          }}
          close={() => setDiscovering(false)}
          open={id => { setDiscovering(false); onOpenMap(id); }}
          saveCopy={async (file, meta) => {
            const bundle = await parseAnyMapFile(file, true);
            bundle.document.id = createId({ entity: 'map', origin: 'import' });
            bundle.document.meta.workspaceId = targetWorkspaceId;
            delete bundle.document.meta.additionalWorkspaceIds;
            await mapRepository.insertBackup([], [bundle], []);
            if (
              file.name.toLowerCase().endsWith('.omx') &&
              meta?.handle &&
              typeof meta.handle.createWritable === 'function'
            ) {
              try {
                await mapRepository.saveFileHandle(
                  bundle.document.id,
                  meta.handle,
                  meta.handle.name || file.name,
                  bundle.document.meta.updatedAt,
                  meta.path,
                );
              } catch {
                /* optional disk handle link */
              }
            }
            return bundle.document.id;
          }}
          showCopies={async added => {
            await queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
            const { layout } = placeDiscoveries(readLayout(), added);
            localStorage.setItem(layoutKey, JSON.stringify(layout));
            libraryChanged();
            setDiscoveryVersion(v => v + 1);
          }}
          add={async (file, meta) => {
            const writableHandle =
              meta?.handle && typeof meta.handle.createWritable === 'function'
                ? (meta.handle as WritableFileHandleLike)
                : null;
            if (file.name.toLowerCase().endsWith('.omx')) {
              const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
              if (isEncryptedOmx(head)) {
                const encryptedBytes = new Uint8Array(await file.arrayBuffer());
                setDiscovering(false);
                setPendingUnlock({
                  fileName: file.name,
                  encryptedBytes,
                  fileHandle: writableHandle,
                });
                return;
              }
            }
            const result = await importFileMutation.mutateAsync({ file, workspaceId: targetWorkspaceId });
            if (!result) return;
            const { document } = result;
            if (file.name.toLowerCase().endsWith('.omx') && writableHandle) {
              try {
                await mapRepository.saveFileHandle(
                  document.id,
                  writableHandle,
                  writableHandle.name || file.name,
                  document.meta.updatedAt,
                  meta?.path,
                );
                await queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
              } catch {
                /* optional disk handle link */
              }
            }
            setDiscovering(false);
            if (isInStream) remember({ id: document.id, expanded: true });
            onOpenMap(document.id);
          }}
        />
      )}
      {backup && (
        <BackupDialog
          key={backupQueue.length}
          request={backup}
          workspaceId={activeWorkspaceId}
          maps={maps}
          workspaces={workspaces}
          onHighlight={setHighlight}
          onLocate={isInStream && surface === 'sky' ? setBackupFocus : undefined}
          onClose={() => setBackupQueue(queue => queue.slice(1))}
          onRestored={() => {
            selectWorkspace('all');
            setSearch('');
            showLibrary('maps');
          }}
        />
      )}

      <AdminWorkbenchModal />
    </div>
  );
};
