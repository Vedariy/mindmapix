// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import { Store } from '@tanstack/store';
import { useMemo } from 'react';
import { setPluginIdGeneratorResolver } from '../model/idGenerator';
import type { AttachedFile, ContentPayload } from '../model/types';
import type {
  CanvasOverlayContribution,
  CollabProviderContribution,
  ContentHandlerContribution,
  ExporterContribution,
  FastCaptureAddonContribution,
  FileViewerContribution,
  InspectorSectionContribution,
  MapImporterContribution,
  MindMapixPlugin,
  OutlineFilterContribution,
  QuickActionContribution,
  TemplateContribution,
  ToolbarControlContribution,
} from './types';

const DISABLED_PLUGINS_STORAGE_KEY = 'mindmapix-disabled-plugins-v1';

export interface PluginRegistryState {
  plugins: MindMapixPlugin[];
  disabledPluginIds: string[];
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
});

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
