// SPDX-License-Identifier: MIT

import { useStore } from '@tanstack/react-store';
import { Store } from '@tanstack/store';
import { useMemo } from 'react';
import type {
  CollabProviderContribution,
  ExporterContribution,
  MirMindMapPlugin,
  TemplateContribution,
} from './types';

const DISABLED_PLUGINS_STORAGE_KEY = 'mir-disabled-plugins-v1';

export interface PluginRegistryState {
  plugins: MirMindMapPlugin[];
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

export function isPluginEnabledInState(
  state: PluginRegistryState,
  plugin: MirMindMapPlugin,
): boolean {
  if (state.disabledPluginIds.includes(plugin.id)) {
    return false;
  }
  return plugin.enabledByDefault !== false;
}

export function registerPlugin(plugin: MirMindMapPlugin): void {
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

export function registerPlugins(plugins: MirMindMapPlugin[]): void {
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
): MirMindMapPlugin[] {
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
  plugin: MirMindMapPlugin;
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

export function useActiveCollabProvider(): CollabProviderContribution | null {
  const plugins = useStore(pluginRegistryStore, (s) => s.plugins);
  const disabledIds = useStore(pluginRegistryStore, (s) => s.disabledPluginIds);
  return useMemo(
    () => getActiveCollabProvider({ plugins, disabledPluginIds: disabledIds }),
    [plugins, disabledIds],
  );
}
