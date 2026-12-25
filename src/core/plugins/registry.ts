// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import { Store } from '@tanstack/store';
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { computeRootLineageHighlightSet } from '../model/horizon';
import { setPluginIdGeneratorResolver } from '../model/idGenerator';
import { translate, useLanguage } from '../model/interfaceLanguage';
import type { AttachedFile, ContentPayload, MapDocument } from '../model/types';
import {
  DEFAULT_NEUTRAL_UI_LEXICON,
  NEUTRAL_UI_LEXICON_ID,
  type UiLexiconDictionary,
} from '../model/uiLexicon';
import {
  adminTuningStore,
  resolveReferenceLexiconById,
  type AdminTuningState,
} from '../store/adminTuningStore';
import { appSettingsStore } from '../store/appSettingsStore';
import {
  OPEN_STARTER_STUDIO_PACK,
  coThinkingStudioStore,
  findStudioLensPresetById,
} from '../store/coThinkingStudioStore';
import type {
  AdminWorkbenchPanelContribution,
  ArtifactSynthesizerContribution,
  CanvasAttentionLensContribution,
  CanvasAttentionMaskInput,
  CanvasCreateItemContribution,
  CanvasOverlayContribution,
  CollabProviderContribution,
  ContentHandlerContribution,
  CoThinkingAgentContribution,
  CoThinkingPlaybookPackContribution,
  ExporterContribution,
  FastCaptureAddonContribution,
  FilePreviewAssistantContribution,
  FileViewerContribution,
  GuideBookContribution,
  HorizonProjectorContribution,
  InspectorSectionContribution,
  MapImporterContribution,
  MarkdownCodeBlockContribution,
  MindMapixPlugin,
  NodeGizmoContribution,
  NodeGizmoRendererContribution,
  OnboardingTrackContribution,
  OutlineFilterContribution,
  QuickActionContribution,
  ResolvedCanvasAttentionMask,
  SettingsSectionContribution,
  SettingsSectionPlacement,
  SystemOneContribution,
  TemplateContribution,
  ToolbarControlContribution,
  UiLexiconContribution,
  VoiceTranscriberContribution,
} from './types';

const DISABLED_PLUGINS_STORAGE_KEY = 'mindmapix-disabled-plugins-v1';

export interface PluginRegistryState {
  plugins: MindMapixPlugin[];
  disabledPluginIds: string[];
  configRevision?: number;
}

function loadDisabledPluginIds(): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(DISABLED_PLUGINS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

function persistDisabledPluginIds(ids: string[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(DISABLED_PLUGINS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage quota errors
  }
}

export const pluginRegistryStore = new Store<PluginRegistryState>({
  plugins: [],
  disabledPluginIds: loadDisabledPluginIds(),
  configRevision: 0,
});

export function notifyPluginConfigChanged(): void {
  pluginRegistryStore.setState((prev) => ({
    ...prev,
    configRevision: (prev.configRevision ?? 0) + 1,
  }));
}

setPluginIdGeneratorResolver(() => {
  for (const plugin of getEnabledPlugins(pluginRegistryStore.state)) {
    if (plugin.idGenerator) {
      return plugin.idGenerator;
    }
  }
  return null;
});

export function isPluginEnabledInState(
  state: PluginRegistryState,
  plugin: MindMapixPlugin,
): boolean {
  if (state.disabledPluginIds.includes(plugin.id)) {
    return false;
  }
  return plugin.enabledByDefault !== false;
}

export function registerPlugin(plugin: MindMapixPlugin): void {
  pluginRegistryStore.setState((prev) => {
    const existingIdx = prev.plugins.findIndex((p) => p.id === plugin.id);
    if (existingIdx >= 0) {
      const nextPlugins = [...prev.plugins];
      nextPlugins[existingIdx] = plugin;
      return { ...prev, plugins: nextPlugins };
    }
    return {
      ...prev,
      plugins: [...prev.plugins, plugin],
    };
  });
}

export function registerPlugins(plugins: MindMapixPlugin[]): void {
  for (const plugin of plugins) {
    registerPlugin(plugin);
  }
}

export function unregisterPlugin(pluginId: string): void {
  pluginRegistryStore.setState((prev) => ({
    ...prev,
    plugins: prev.plugins.filter((p) => p.id !== pluginId),
  }));
}

export function setPluginEnabled(pluginId: string, enabled: boolean): void {
  pluginRegistryStore.setState((prev) => {
    const set = new Set(prev.disabledPluginIds);
    if (enabled) {
      set.delete(pluginId);
    } else {
      set.add(pluginId);
    }
    const disabledPluginIds = Array.from(set);
    persistDisabledPluginIds(disabledPluginIds);
    return {
      ...prev,
      disabledPluginIds,
    };
  });
}

export function getEnabledPlugins(
  state: PluginRegistryState = pluginRegistryStore.state,
): MindMapixPlugin[] {
  return state.plugins.filter((plugin) => isPluginEnabledInState(state, plugin));
}

export function getRegisteredTemplates(
  state: PluginRegistryState = pluginRegistryStore.state,
): TemplateContribution[] {
  const out: TemplateContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.templates) {
      out.push(...plugin.templates);
    }
  }
  return out;
}

export function findRegisteredTemplate(
  templateId: string,
  state: PluginRegistryState = pluginRegistryStore.state,
): TemplateContribution | undefined {
  return getRegisteredTemplates(state).find(
    (tpl) => tpl.id === templateId || tpl.aliases?.includes(templateId),
  );
}

export function getRegisteredGuideBooks(
  state: PluginRegistryState = pluginRegistryStore.state,
): GuideBookContribution[] {
  const out: GuideBookContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.guideBooks) {
      out.push(...plugin.guideBooks);
    }
  }
  return out;
}

export function getRegisteredOnboardingTracks(
  state: PluginRegistryState = pluginRegistryStore.state,
): OnboardingTrackContribution[] {
  const out: OnboardingTrackContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.onboardingTracks) {
      out.push(...plugin.onboardingTracks);
    }
  }
  return out.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

export function getRegisteredExporters(
  state: PluginRegistryState = pluginRegistryStore.state,
): ExporterContribution[] {
  const out: ExporterContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.exporters) {
      out.push(...plugin.exporters);
    }
  }
  return out;
}

export function getRegisteredImporters(
  state: PluginRegistryState = pluginRegistryStore.state,
): MapImporterContribution[] {
  const out: MapImporterContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.importers) {
      out.push(...plugin.importers);
    }
  }
  return out;
}

export function findMapImporterFor(
  fileName: string,
  state: PluginRegistryState = pluginRegistryStore.state,
): MapImporterContribution | undefined {
  return getRegisteredImporters(state).find((imp) => imp.canImport(fileName));
}

export function getSupportedImportAccept(
  state: PluginRegistryState = pluginRegistryStore.state,
): string {
  const base = ['.imx', '.omx', '.json', '.zip'];
  const extra = getRegisteredImporters(state).flatMap((imp) => imp.extensions);
  return Array.from(new Set([...base, ...extra])).join(',');
}

export function isSupportedImportFileName(
  fileName: string,
  state: PluginRegistryState = pluginRegistryStore.state,
): boolean {
  const lower = fileName.toLowerCase();
  if (
    lower.endsWith('.imx') ||
    lower.endsWith('.omx') ||
    lower.endsWith('.json') ||
    lower.endsWith('.zip')
  ) {
    return true;
  }
  return Boolean(findMapImporterFor(fileName, state));
}

/**
 * Распознаёт однозначные архивы карт ума (`.imx`, `.omx`, `.mindmapix.zip` и форматы плагинов-импортёров),
 * чтобы обычные `.zip`-архивы и `.json`-файлы при Paste / Drag&Drop на холст вставлялись как свободные узлы.
 */
export function isDedicatedMapArchiveFileName(
  fileName: string,
  state: PluginRegistryState = pluginRegistryStore.state,
): boolean {
  const lower = fileName.toLowerCase();
  if (
    lower.endsWith('.imx') ||
    lower.endsWith('.omx') ||
    lower.endsWith('.mindmapix.zip')
  ) {
    return true;
  }
  return Boolean(findMapImporterFor(fileName, state));
}

export function getRegisteredFileViewers(
  state: PluginRegistryState = pluginRegistryStore.state,
): FileViewerContribution[] {
  const out: FileViewerContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.fileViewers) {
      out.push(...plugin.fileViewers);
    }
  }
  return out.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
}

export function findFileViewerFor(
  file: AttachedFile,
  state: PluginRegistryState = pluginRegistryStore.state,
): FileViewerContribution | undefined {
  return getRegisteredFileViewers(state).find((viewer) => viewer.canHandle(file));
}

export function getRegisteredMarkdownCodeBlocks(
  state: PluginRegistryState = pluginRegistryStore.state,
): MarkdownCodeBlockContribution[] {
  const out: MarkdownCodeBlockContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.markdownCodeBlocks) {
      out.push(...plugin.markdownCodeBlocks);
    }
  }
  return out.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
}

export function findMarkdownCodeBlockRenderer(
  language: string,
  code = '',
  state: PluginRegistryState = pluginRegistryStore.state,
): MarkdownCodeBlockContribution | undefined {
  const normalized = language.trim().toLowerCase();
  return getRegisteredMarkdownCodeBlocks(state).find(
    (renderer) =>
      (normalized.length > 0 &&
        renderer.languages.some((lang) => lang.trim().toLowerCase() === normalized)) ||
      Boolean(renderer.canHandle?.(normalized, code)),
  );
}

export function getActiveCollabProvider(
  state: PluginRegistryState = pluginRegistryStore.state,
): CollabProviderContribution | null {
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.collabProvider) {
      return plugin.collabProvider;
    }
  }
  return null;
}

export interface PluginCatalogEntry {
  plugin: MindMapixPlugin;
  enabled: boolean;
}

export function usePluginCatalog(): PluginCatalogEntry[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () =>
      plugins.map((plugin) => ({
        plugin,
        enabled: !disabledIds.includes(plugin.id) && plugin.enabledByDefault !== false,
      })),
    [plugins, disabledIds],
  );
}

export function useRegisteredTemplates(): TemplateContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredTemplates({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function useRegisteredGuideBooks(): GuideBookContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredGuideBooks({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function useRegisteredOnboardingTracks(): OnboardingTrackContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredOnboardingTracks({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function useRegisteredExporters(): ExporterContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredExporters({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function useSupportedImportAccept(): string {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getSupportedImportAccept({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function useRegisteredFileViewers(): FileViewerContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredFileViewers({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function useRegisteredMarkdownCodeBlocks(): MarkdownCodeBlockContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredMarkdownCodeBlocks({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function useActiveCollabProvider(): CollabProviderContribution | null {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getActiveCollabProvider({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function getRegisteredToolbarControls(
  state: PluginRegistryState = pluginRegistryStore.state,
): ToolbarControlContribution[] {
  const out: ToolbarControlContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.toolbarControls) out.push(...plugin.toolbarControls);
  }
  return out;
}

export function getRegisteredCanvasOverlays(
  state: PluginRegistryState = pluginRegistryStore.state,
): CanvasOverlayContribution[] {
  const out: CanvasOverlayContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.canvasOverlays) out.push(...plugin.canvasOverlays);
  }
  return out;
}

export function getRegisteredInspectorSections(
  state: PluginRegistryState = pluginRegistryStore.state,
): InspectorSectionContribution[] {
  const out: InspectorSectionContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.inspectorSections) out.push(...plugin.inspectorSections);
  }
  return out;
}

export function getRegisteredOutlineFilters(
  state: PluginRegistryState = pluginRegistryStore.state,
): OutlineFilterContribution[] {
  const out: OutlineFilterContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.outlineFilters) out.push(...plugin.outlineFilters);
  }
  return out;
}

export function getRegisteredFastCaptureAddons(
  state: PluginRegistryState = pluginRegistryStore.state,
): FastCaptureAddonContribution[] {
  const out: FastCaptureAddonContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.fastCaptureAddons) out.push(...plugin.fastCaptureAddons);
  }
  return out;
}

export function getRegisteredIntegrations(state = pluginRegistryStore.state) {
  return getEnabledPlugins(state).flatMap((p) => p.integrations ?? []);
}

export function useRegisteredToolbarControls(): ToolbarControlContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredToolbarControls({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function useRegisteredCanvasOverlays(): CanvasOverlayContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredCanvasOverlays({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function useRegisteredInspectorSections(): InspectorSectionContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredInspectorSections({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function useRegisteredOutlineFilters(): OutlineFilterContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredOutlineFilters({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function useRegisteredFastCaptureAddons(): FastCaptureAddonContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredFastCaptureAddons({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function getRegisteredQuickActions(
  state: PluginRegistryState = pluginRegistryStore.state,
): QuickActionContribution[] {
  const out: QuickActionContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.quickActions) out.push(...plugin.quickActions);
  }
  return out;
}

export function useRegisteredQuickActions(): QuickActionContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredQuickActions({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function getRegisteredNodeGizmos(
  state: PluginRegistryState = pluginRegistryStore.state,
): NodeGizmoContribution[] {
  const out: NodeGizmoContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.nodeGizmos) {
      out.push(...plugin.nodeGizmos);
    }
  }
  return out.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
}

export function useRegisteredNodeGizmos(): NodeGizmoContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredNodeGizmos({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function getRegisteredNodeGizmoRenderers(
  state: PluginRegistryState = pluginRegistryStore.state,
): NodeGizmoRendererContribution[] {
  const out: NodeGizmoRendererContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.nodeGizmoRenderers) {
      out.push(...plugin.nodeGizmoRenderers);
    }
  }
  return out.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
}

export function useRegisteredNodeGizmoRenderers(): NodeGizmoRendererContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredNodeGizmoRenderers({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function getRegisteredContentHandlers(
  state: PluginRegistryState = pluginRegistryStore.state,
): ContentHandlerContribution[] {
  const out: ContentHandlerContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.contentHandlers) {
      out.push(...plugin.contentHandlers);
    }
  }
  return out;
}

export function findContentHandlerFor(
  content: ContentPayload,
  state: PluginRegistryState = pluginRegistryStore.state,
): ContentHandlerContribution | undefined {
  return getRegisteredContentHandlers(state).find(
    (handler) =>
      handler.contentTypes.includes(content.type) ||
      Boolean(handler.canHandle?.(content)),
  );
}

export function useRegisteredContentHandlers(): ContentHandlerContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredContentHandlers({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function getRegisteredAttentionLenses(
  state: PluginRegistryState = pluginRegistryStore.state,
): CanvasAttentionLensContribution[] {
  const out: CanvasAttentionLensContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.attentionLenses) {
      out.push(...plugin.attentionLenses);
    }
  }
  return out.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
}

export function useRegisteredAttentionLenses(): CanvasAttentionLensContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredAttentionLenses({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export const horizonSpotlightStore = new Store<{ nodeIds: string[] }>({
  nodeIds: [],
});

export function setHorizonSpotlightNodeIds(nodeIds: readonly string[] | null): void {
  const next = nodeIds ? Array.from(new Set(nodeIds.filter(Boolean))) : [];
  const prev = horizonSpotlightStore.state.nodeIds;
  if (prev.length === next.length && prev.every((id, i) => id === next[i])) {
    return;
  }
  horizonSpotlightStore.setState(() => ({ nodeIds: next }));
}

export function getHorizonSpotlightNodeIds(): string[] {
  return horizonSpotlightStore.state.nodeIds;
}

export function useHorizonSpotlightNodeIds(): string[] {
  return useStore(horizonSpotlightStore, (s) => s.nodeIds);
}

export function getRegisteredHorizonProjectors(
  state: PluginRegistryState = pluginRegistryStore.state,
): HorizonProjectorContribution[] {
  const out: HorizonProjectorContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.horizonProjectors) {
      out.push(...plugin.horizonProjectors);
    }
  }
  return out;
}

export function useRegisteredHorizonProjectors(): HorizonProjectorContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredHorizonProjectors({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function getRegisteredCoThinkingAgents(
  state: PluginRegistryState = pluginRegistryStore.state,
): CoThinkingAgentContribution[] {
  const out: CoThinkingAgentContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.coThinkingAgents) {
      out.push(...plugin.coThinkingAgents);
    }
  }
  return out;
}

export function useRegisteredCoThinkingAgents(): CoThinkingAgentContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredCoThinkingAgents({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

/**
 * Фильтрует и упорядочивает зарегистрированных провайдеров AI-сомыслителя
 * строго по политике приватности конкретной карты (`doc.settings.aiAccessPolicy`) и предпочтению пользователя.
 */
export function resolveAllowedCoThinkingProviders(
  doc: MapDocument,
  preferredProviderId = '',
  state: PluginRegistryState = pluginRegistryStore.state,
): CoThinkingAgentContribution[] {
  const policy = doc.settings.aiAccessPolicy ?? 'enabled';
  if (policy === 'air-gapped') {
    return [];
  }

  const all = getRegisteredCoThinkingAgents(state).filter((provider) =>
    provider.isConfigured ? provider.isConfigured() : true,
  );
  const filtered =
    policy === 'local-only'
      ? all.filter((provider) => provider.locality === 'loopback')
      : all;

  const cleanPreferred = preferredProviderId.trim();
  return [...filtered].sort((a, b) => {
    const aPref = cleanPreferred && a.id === cleanPreferred ? 1 : 0;
    const bPref = cleanPreferred && b.id === cleanPreferred ? 1 : 0;
    if (aPref !== bPref) return bPref - aPref;

    const aRemote = a.locality === 'remote' ? 1 : 0;
    const bRemote = b.locality === 'remote' ? 1 : 0;
    return bRemote - aRemote;
  });
}

export function useAllowedCoThinkingProviders(
  doc: MapDocument,
  preferredProviderId = '',
): CoThinkingAgentContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  const configRevision = useStore(pluginRegistryStore, (s) => s.configRevision ?? 0);
  const policy = doc.settings.aiAccessPolicy ?? 'enabled';
  return useMemo(() => {
    void configRevision;
    return resolveAllowedCoThinkingProviders(doc, preferredProviderId, {
      plugins,
      disabledPluginIds: disabledIds,
      configRevision,
    });
  }, [doc, policy, preferredProviderId, plugins, disabledIds, configRevision]);
}

export interface ActiveEpistemicOpticInfo {
  opticId: string;
  controlId: string;
  shortLabel: string;
  title: string;
  accentColor?: string;
  isCustomStudioLens?: boolean;
  anglePrompt?: string;
  starterPrompts?: string[];
}

function normalizeOpticId(controlId: string, shortLabel: string): string {
  const probe = `${controlId} ${shortLabel}`.toLowerCase();
  if (probe.includes('aqal')) return 'aqal';
  if (probe.includes('triz') || probe.includes('триз')) return 'triz';
  if (probe.includes('liminal') || probe.includes('лиминал')) return 'liminal';
  if (probe.includes('six-hats') || probe.includes('шляп')) return 'six-hats';
  return shortLabel.trim().toLowerCase() || controlId;
}

export function getRegisteredCoThinkingPlaybooks(
  state: PluginRegistryState = pluginRegistryStore.state,
): CoThinkingPlaybookPackContribution[] {
  const out: CoThinkingPlaybookPackContribution[] = [OPEN_STARTER_STUDIO_PACK];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.coThinkingPlaybooks) {
      out.push(...plugin.coThinkingPlaybooks);
    }
  }
  return out;
}

export function useRegisteredCoThinkingPlaybooks(): CoThinkingPlaybookPackContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredCoThinkingPlaybooks({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

/**
 * Определяет текущую активную на документе эпистемическую оптику:
 * 1) если на карте выбрана кастомная оптика из `Lens & Archetype Studio` (`doc.settings.activeCustomOpticId`), возвращает её;
 * 2) иначе проверяет активные методологические плагины из мультиплексора «🧭 Оптика ▾».
 */
export function resolveActiveEpistemicOptic(
  doc: MapDocument,
  state: PluginRegistryState = pluginRegistryStore.state,
): ActiveEpistemicOpticInfo | null {
  const customOpticId = doc.settings.activeCustomOpticId?.trim();
  if (customOpticId) {
    void coThinkingStudioStore.state;
    const customLens = findStudioLensPresetById(
      customOpticId,
      getRegisteredCoThinkingPlaybooks(state),
    );
    if (customLens) {
      return {
        opticId: customLens.id,
        controlId: 'studio-custom-optic',
        shortLabel: customLens.badgeEmoji
          ? `${customLens.badgeEmoji} ${customLens.shortLabel}`
          : customLens.shortLabel,
        title: customLens.name,
        accentColor: customLens.accentColor,
        isCustomStudioLens: true,
        anglePrompt: customLens.anglePrompt,
        ...(customLens.starterPrompts ? { starterPrompts: customLens.starterPrompts } : {}),
      };
    }
  }

  for (const ctrl of getRegisteredToolbarControls(state)) {
    if (ctrl.opticMeta && ctrl.opticMeta.isActive(doc)) {
      return {
        opticId: normalizeOpticId(ctrl.id, ctrl.opticMeta.shortLabel),
        controlId: ctrl.id,
        shortLabel: ctrl.opticMeta.shortLabel,
        title: ctrl.opticMeta.title,
        accentColor: ctrl.opticMeta.accentColor,
      };
    }
  }
  return null;
}

export function getRegisteredSettingsSections(
  placement?: SettingsSectionPlacement,
  state: PluginRegistryState = pluginRegistryStore.state,
): SettingsSectionContribution[] {
  const out: SettingsSectionContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.settingsSections) {
      for (const section of plugin.settingsSections) {
        if (!placement || (section.placement ?? 'general') === placement) {
          out.push(section);
        }
      }
    }
  }
  return out.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

export function useRegisteredSettingsSections(
  placement?: SettingsSectionPlacement,
): SettingsSectionContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () =>
      getRegisteredSettingsSections(placement, {
        plugins,
        disabledPluginIds: disabledIds,
      }),
    [placement, plugins, disabledIds],
  );
}

export function getRegisteredFilePreviewAssistants(
  state: PluginRegistryState = pluginRegistryStore.state,
): FilePreviewAssistantContribution[] {
  const out: FilePreviewAssistantContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.filePreviewAssistants) {
      out.push(...plugin.filePreviewAssistants);
    }
  }
  return out.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

export function useRegisteredFilePreviewAssistants(): FilePreviewAssistantContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () =>
      getRegisteredFilePreviewAssistants({
        plugins,
        disabledPluginIds: disabledIds,
      }),
    [plugins, disabledIds],
  );
}

export function getRegisteredVoiceTranscribers(
  state: PluginRegistryState = pluginRegistryStore.state,
): VoiceTranscriberContribution[] {
  const out: VoiceTranscriberContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.voiceTranscribers) {
      out.push(...plugin.voiceTranscribers);
    }
  }
  return out;
}

function resolvePreferredAiPluginId(
  preferredProviderId: string,
  state: PluginRegistryState,
): string {
  const clean = preferredProviderId.trim();
  if (!clean) return '';
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.id === clean) return plugin.id;
    const matches =
      plugin.coThinkingAgents?.some((p) => p.id === clean) ||
      plugin.voiceTranscribers?.some((p) => p.id === clean) ||
      plugin.horizonProjectors?.some((p) => p.id === clean) ||
      plugin.artifactSynthesizers?.some((p) => p.id === clean) ||
      plugin.systemOne?.some((p) => p.id === clean);
    if (matches) return plugin.id;
  }
  return '';
}

function getContributionPluginId(
  contributionId: string,
  selector: (plugin: MindMapixPlugin) => Array<{ id: string }> | undefined,
  state: PluginRegistryState,
): string {
  for (const plugin of getEnabledPlugins(state)) {
    if (selector(plugin)?.some((item) => item.id === contributionId)) {
      return plugin.id;
    }
  }
  return '';
}

function isPreferredAiContribution(
  contributionId: string,
  preferredProviderId: string,
  preferredPluginId: string,
  selector: (plugin: MindMapixPlugin) => Array<{ id: string }> | undefined,
  state: PluginRegistryState,
): boolean {
  const clean = preferredProviderId.trim();
  if (!clean) return false;
  if (contributionId === clean) return true;
  if (!preferredPluginId) return false;
  return getContributionPluginId(contributionId, selector, state) === preferredPluginId;
}

export function resolveAllowedVoiceTranscribers(
  doc: MapDocument,
  state: PluginRegistryState = pluginRegistryStore.state,
  preferredProviderId: string = appSettingsStore.state.preferredAiProviderId,
): VoiceTranscriberContribution[] {
  const policy = doc.settings.aiAccessPolicy ?? 'enabled';
  if (policy === 'air-gapped') {
    return [];
  }
  const all = getRegisteredVoiceTranscribers(state).filter((provider) =>
    provider.isConfigured ? provider.isConfigured() : true,
  );
  const filtered =
    policy === 'local-only'
      ? all.filter((provider) => provider.locality === 'loopback')
      : all;

  const preferredPluginId = resolvePreferredAiPluginId(preferredProviderId, state);
  return [...filtered].sort((a, b) => {
    const aPref = isPreferredAiContribution(
      a.id,
      preferredProviderId,
      preferredPluginId,
      (p) => p.voiceTranscribers,
      state,
    )
      ? 1
      : 0;
    const bPref = isPreferredAiContribution(
      b.id,
      preferredProviderId,
      preferredPluginId,
      (p) => p.voiceTranscribers,
      state,
    )
      ? 1
      : 0;
    if (aPref !== bPref) return bPref - aPref;

    const aRemote = a.locality === 'remote' ? 1 : 0;
    const bRemote = b.locality === 'remote' ? 1 : 0;
    return bRemote - aRemote;
  });
}

export function useAllowedVoiceTranscribers(
  doc: MapDocument,
): VoiceTranscriberContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  const configRevision = useStore(pluginRegistryStore, (s) => s.configRevision ?? 0);
  const preferredProviderId = useStore(appSettingsStore, (s) => s.preferredAiProviderId);
  const policy = doc.settings.aiAccessPolicy ?? 'enabled';
  return useMemo(() => {
    void configRevision;
    return resolveAllowedVoiceTranscribers(
      doc,
      {
        plugins,
        disabledPluginIds: disabledIds,
        configRevision,
      },
      preferredProviderId,
    );
  }, [doc, policy, preferredProviderId, plugins, disabledIds, configRevision]);
}

export function resolveAllowedHorizonProjectors(
  doc: MapDocument,
  state: PluginRegistryState = pluginRegistryStore.state,
  preferredProviderId: string = appSettingsStore.state.preferredAiProviderId,
): HorizonProjectorContribution[] {
  const policy = doc.settings.aiAccessPolicy ?? 'enabled';
  if (policy === 'air-gapped') {
    return [];
  }
  const all = getRegisteredHorizonProjectors(state).filter((provider) =>
    provider.isConfigured ? provider.isConfigured() : true,
  );
  const filtered =
    policy === 'local-only'
      ? all.filter((provider) => provider.locality === 'loopback')
      : all;

  const preferredPluginId = resolvePreferredAiPluginId(preferredProviderId, state);
  return [...filtered].sort((a, b) => {
    const aPref = isPreferredAiContribution(
      a.id,
      preferredProviderId,
      preferredPluginId,
      (p) => p.horizonProjectors,
      state,
    )
      ? 1
      : 0;
    const bPref = isPreferredAiContribution(
      b.id,
      preferredProviderId,
      preferredPluginId,
      (p) => p.horizonProjectors,
      state,
    )
      ? 1
      : 0;
    if (aPref !== bPref) return bPref - aPref;

    const aRemote = a.locality === 'remote' ? 1 : 0;
    const bRemote = b.locality === 'remote' ? 1 : 0;
    return bRemote - aRemote;
  });
}

export function useAllowedHorizonProjectors(
  doc: MapDocument,
): HorizonProjectorContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  const configRevision = useStore(pluginRegistryStore, (s) => s.configRevision ?? 0);
  const preferredProviderId = useStore(appSettingsStore, (s) => s.preferredAiProviderId);
  const policy = doc.settings.aiAccessPolicy ?? 'enabled';
  return useMemo(() => {
    void configRevision;
    return resolveAllowedHorizonProjectors(
      doc,
      {
        plugins,
        disabledPluginIds: disabledIds,
        configRevision,
      },
      preferredProviderId,
    );
  }, [doc, policy, preferredProviderId, plugins, disabledIds, configRevision]);
}

export function getRegisteredArtifactSynthesizers(
  state: PluginRegistryState = pluginRegistryStore.state,
): ArtifactSynthesizerContribution[] {
  const out: ArtifactSynthesizerContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.artifactSynthesizers) {
      out.push(...plugin.artifactSynthesizers);
    }
  }
  return out;
}

export function resolveAllowedArtifactSynthesizers(
  doc: MapDocument,
  state: PluginRegistryState = pluginRegistryStore.state,
  preferredProviderId: string = appSettingsStore.state.preferredAiProviderId,
): ArtifactSynthesizerContribution[] {
  const policy = doc.settings.aiAccessPolicy ?? 'enabled';
  if (policy === 'air-gapped') {
    return [];
  }
  const all = getRegisteredArtifactSynthesizers(state).filter((provider) =>
    provider.isConfigured ? provider.isConfigured() : true,
  );
  const filtered =
    policy === 'local-only'
      ? all.filter((provider) => provider.locality === 'loopback')
      : all;

  const preferredPluginId = resolvePreferredAiPluginId(preferredProviderId, state);
  return [...filtered].sort((a, b) => {
    const aPref = isPreferredAiContribution(
      a.id,
      preferredProviderId,
      preferredPluginId,
      (p) => p.artifactSynthesizers,
      state,
    )
      ? 1
      : 0;
    const bPref = isPreferredAiContribution(
      b.id,
      preferredProviderId,
      preferredPluginId,
      (p) => p.artifactSynthesizers,
      state,
    )
      ? 1
      : 0;
    if (aPref !== bPref) return bPref - aPref;

    const aRemote = a.locality === 'remote' ? 1 : 0;
    const bRemote = b.locality === 'remote' ? 1 : 0;
    return bRemote - aRemote;
  });
}

export function useAllowedArtifactSynthesizers(
  doc: MapDocument,
): ArtifactSynthesizerContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  const configRevision = useStore(pluginRegistryStore, (s) => s.configRevision ?? 0);
  const preferredProviderId = useStore(appSettingsStore, (s) => s.preferredAiProviderId);
  const policy = doc.settings.aiAccessPolicy ?? 'enabled';
  return useMemo(() => {
    void configRevision;
    return resolveAllowedArtifactSynthesizers(
      doc,
      {
        plugins,
        disabledPluginIds: disabledIds,
        configRevision,
      },
      preferredProviderId,
    );
  }, [doc, policy, preferredProviderId, plugins, disabledIds, configRevision]);
}

export function getRegisteredSystemOneProviders(
  state: PluginRegistryState = pluginRegistryStore.state,
): SystemOneContribution[] {
  const out: SystemOneContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.systemOne) {
      out.push(...plugin.systemOne);
    }
  }
  return out;
}

export function resolveAllowedSystemOneProviders(
  doc: MapDocument,
  state: PluginRegistryState = pluginRegistryStore.state,
  preferredProviderId: string = appSettingsStore.state.preferredAiProviderId,
): SystemOneContribution[] {
  const policy = doc.settings.aiAccessPolicy ?? 'enabled';
  if (policy === 'air-gapped') {
    return [];
  }
  const all = getRegisteredSystemOneProviders(state).filter((provider) =>
    provider.isConfigured ? provider.isConfigured() : true,
  );
  const filtered =
    policy === 'local-only'
      ? all.filter(
          (provider) => provider.locality === 'loopback' || provider.locality === 'in-browser',
        )
      : all;

  const preferredPluginId = resolvePreferredAiPluginId(preferredProviderId, state);
  const localityRank = (loc: SystemOneContribution['locality']): number => {
    if (loc === 'remote') return 3;
    if (loc === 'loopback') return 2;
    return 1;
  };

  return [...filtered].sort((a, b) => {
    const aPref = isPreferredAiContribution(
      a.id,
      preferredProviderId,
      preferredPluginId,
      (p) => p.systemOne,
      state,
    )
      ? 1
      : 0;
    const bPref = isPreferredAiContribution(
      b.id,
      preferredProviderId,
      preferredPluginId,
      (p) => p.systemOne,
      state,
    )
      ? 1
      : 0;
    if (aPref !== bPref) return bPref - aPref;

    return localityRank(b.locality) - localityRank(a.locality);
  });
}

export function useAllowedSystemOneProviders(doc: MapDocument): SystemOneContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  const configRevision = useStore(pluginRegistryStore, (s) => s.configRevision ?? 0);
  const preferredProviderId = useStore(appSettingsStore, (s) => s.preferredAiProviderId);
  const policy = doc.settings.aiAccessPolicy ?? 'enabled';
  return useMemo(() => {
    void configRevision;
    return resolveAllowedSystemOneProviders(
      doc,
      {
        plugins,
        disabledPluginIds: disabledIds,
        configRevision,
      },
      preferredProviderId,
    );
  }, [doc, policy, preferredProviderId, plugins, disabledIds, configRevision]);
}

export function getRegisteredCanvasCreateItems(
  state: PluginRegistryState = pluginRegistryStore.state,
): CanvasCreateItemContribution[] {
  const out: CanvasCreateItemContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.canvasCreateItems) {
      out.push(...plugin.canvasCreateItems);
    }
  }
  return out.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

export function useRegisteredCanvasCreateItems(): CanvasCreateItemContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredCanvasCreateItems({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function resolveCanvasAttentionMaskFromLenses(
  input: CanvasAttentionMaskInput,
  lenses: readonly CanvasAttentionLensContribution[],
  horizonSpotlightIds: readonly string[],
): ResolvedCanvasAttentionMask | null {
  const activeMasks: ResolvedCanvasAttentionMask[] = [];

  // 1. Сначала применяем защитные/приватные линзы высшего приоритета (например, cothinking-glade-veil >= 150),
  // чтобы скрытые чужие поляны никогда не «протекали» сквозь Горизонт.
  let blockedLower = false;
  for (const lens of lenses) {
    if ((lens.priority ?? 0) < 150) break;
    const mask = lens.resolveAttentionMask(input);
    if (!mask) continue;
    activeMasks.push(mask);
    if (!mask.composeWithLowerPriority) {
      blockedLower = true;
      break;
    }
  }

  if (!blockedLower && horizonSpotlightIds.length > 0) {
    const { anchorSet, lineageSet } = computeRootLineageHighlightSet(
      input.doc,
      horizonSpotlightIds,
    );
    if (anchorSet.size > 0) {
      const peripheralOpacity = 0.24;
      activeMasks.push({
        profileId: 'horizon-root-spotlight',
        accentColor: '#38bdf8',
        peripheralOpacity,
        anchorNodeIds: anchorSet,
        focusRootIds: anchorSet,
        getNodeOpacity: (nodeId: string) =>
          anchorSet.has(nodeId) ? 1 : lineageSet.has(nodeId) ? 0.88 : peripheralOpacity,
        getBranchOpacity: (nodeId: string) =>
          anchorSet.has(nodeId) ? 1 : lineageSet.has(nodeId) ? 0.84 : peripheralOpacity,
        getRelationshipOpacity: (rel) =>
          lineageSet.has(rel.sourceNodeId) && lineageSet.has(rel.targetNodeId)
            ? 0.96
            : peripheralOpacity * 0.75,
        getBoundaryOpacity: (nodeId: string) =>
          lineageSet.has(nodeId) ? 0.9 : peripheralOpacity * 0.8,
      });
      blockedLower = true;
    }
  }

  if (!blockedLower) {
    for (const lens of lenses) {
      if ((lens.priority ?? 0) >= 150) continue;
      const mask = lens.resolveAttentionMask(input);
      if (!mask) continue;
      activeMasks.push(mask);
      if (!mask.composeWithLowerPriority) {
        break;
      }
    }
  }

  if (activeMasks.length === 0) return null;
  if (activeMasks.length === 1) return activeMasks[0]!;

  const primary = activeMasks[activeMasks.length - 1]!;
  return {
    profileId: primary.profileId,
    accentColor: primary.accentColor,
    peripheralOpacity: Math.min(...activeMasks.map((m) => m.peripheralOpacity)),
    anchorNodeIds: primary.anchorNodeIds,
    focusRootIds: primary.focusRootIds,
    getNodeOpacity: (nodeId) =>
      Math.min(...activeMasks.map((m) => m.getNodeOpacity(nodeId))),
    getBranchOpacity: (nodeId) =>
      Math.min(...activeMasks.map((m) => m.getBranchOpacity(nodeId))),
    getRelationshipOpacity: (rel) =>
      Math.min(...activeMasks.map((m) => m.getRelationshipOpacity(rel))),
    getBoundaryOpacity: (nodeId) =>
      Math.min(...activeMasks.map((m) => m.getBoundaryOpacity(nodeId))),
  };
}

export function useResolvedCanvasAttentionMask(
  input: CanvasAttentionMaskInput,
): ResolvedCanvasAttentionMask | null {
  const lenses = useRegisteredAttentionLenses();
  const horizonSpotlightIds = useHorizonSpotlightNodeIds();

  const subscribe = useCallback(
    (listener: () => void) => {
      if (lenses.length === 0) return () => {};
      const unsubs = lenses.map((lens) => lens.subscribe(listener));
      return () => {
        for (const unsub of unsubs) {
          unsub();
        }
      };
    },
    [lenses],
  );

  const getSnapshot = useCallback(() => {
    if (lenses.length === 0) return '';
    return lenses.map((lens) => `${lens.id}:${lens.getRevision()}`).join('|');
  }, [lenses]);

  const revision = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  return useMemo(() => {
    void revision;
    return resolveCanvasAttentionMaskFromLenses(input, lenses, horizonSpotlightIds);
  }, [
    horizonSpotlightIds,
    lenses,
    revision,
    input.doc,
    input.selectedNodeIds,
    input.hoveredNodeId,
    input.editingNodeId,
    input.viewMode,
    input.captureTargetId,
  ]);
}

export function getRegisteredUiLexicons(
  state: PluginRegistryState = pluginRegistryStore.state,
): UiLexiconContribution[] {
  const out: UiLexiconContribution[] = [];
  const seen = new Set<string>([NEUTRAL_UI_LEXICON_ID]);
  for (const plugin of getEnabledPlugins(state)) {
    for (const lex of plugin.uiLexicons ?? []) {
      const id = lex.id.trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(lex);
    }
  }
  return out;
}

export function useRegisteredUiLexicons(): UiLexiconContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredUiLexicons({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}

export function resolveConsumerUiLexicon(
  uiLexiconId: string | undefined,
  state: PluginRegistryState = pluginRegistryStore.state,
): UiLexiconDictionary {
  if (!uiLexiconId || uiLexiconId === NEUTRAL_UI_LEXICON_ID) {
    return DEFAULT_NEUTRAL_UI_LEXICON;
  }
  const found = getRegisteredUiLexicons(state).find((l) => l.id === uiLexiconId);
  if (!found) {
    return DEFAULT_NEUTRAL_UI_LEXICON;
  }
  return {
    ...DEFAULT_NEUTRAL_UI_LEXICON,
    ...found.dictionary,
  };
}

export function resolveActiveUiLexicon(
  uiLexiconId: string | undefined,
  state: PluginRegistryState = pluginRegistryStore.state,
  adminState: AdminTuningState = adminTuningStore.state,
): UiLexiconDictionary {
  const consumerLexicon = resolveConsumerUiLexicon(uiLexiconId, state);
  if (!adminState.adminModeEnabled || !adminState.applyLiveTuning) {
    return consumerLexicon;
  }

  let baseDictionary: UiLexiconDictionary;
  if (adminState.previewBaseLexiconId === 'active-consumer') {
    baseDictionary = consumerLexicon;
  } else {
    const pluginMatch = getRegisteredUiLexicons(state).find(
      (l) => l.id === adminState.previewBaseLexiconId,
    );
    if (pluginMatch) {
      baseDictionary = {
        ...DEFAULT_NEUTRAL_UI_LEXICON,
        ...pluginMatch.dictionary,
      };
    } else {
      baseDictionary = resolveReferenceLexiconById(
        adminState.previewBaseLexiconId,
        consumerLexicon,
      );
    }
  }

  if (Object.keys(adminState.lexiconOverrides).length === 0) {
    return baseDictionary;
  }
  return {
    ...baseDictionary,
    ...adminState.lexiconOverrides,
  };
}

export function useActiveUiLexicon(): UiLexiconDictionary {
  const { lang, ready, version } = useLanguage();
  const uiLexiconId = useStore(appSettingsStore, (s) => s.uiLexiconId);
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  const adminModeEnabled = useStore(adminTuningStore, (s) => s.adminModeEnabled);
  const applyLiveTuning = useStore(adminTuningStore, (s) => s.applyLiveTuning);
  const previewBaseLexiconId = useStore(adminTuningStore, (s) => s.previewBaseLexiconId);
  const lexiconOverrides = useStore(adminTuningStore, (s) => s.lexiconOverrides);

  return useMemo(() => {
    const resolved = resolveActiveUiLexicon(
      uiLexiconId,
      {
        plugins,
        disabledPluginIds: disabledIds,
      },
      {
        adminModeEnabled,
        applyLiveTuning,
        previewBaseLexiconId,
        lexiconOverrides,
        workbenchOpen: false,
      },
    );
    if (lang === 'ru') return resolved;
    const translated = {} as Record<string, string>;
    for (const [k, v] of Object.entries(resolved)) {
      translated[k] = translate(v, lang);
    }
    return translated as unknown as UiLexiconDictionary;
  }, [
    lang,
    ready,
    version,
    uiLexiconId,
    plugins,
    disabledIds,
    adminModeEnabled,
    applyLiveTuning,
    previewBaseLexiconId,
    lexiconOverrides,
  ]);
}

export function getRegisteredAdminPanels(
  state: PluginRegistryState = pluginRegistryStore.state,
): AdminWorkbenchPanelContribution[] {
  const out: AdminWorkbenchPanelContribution[] = [];
  for (const plugin of getEnabledPlugins(state)) {
    if (plugin.adminPanels) {
      out.push(...plugin.adminPanels);
    }
  }
  return out.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

export function useRegisteredAdminPanels(): AdminWorkbenchPanelContribution[] {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getRegisteredAdminPanels({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}
