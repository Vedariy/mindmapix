import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { createChildNode, createEmptyMapDocument, createId } from '../../core/model/document';
import { sproutProjectedMap } from '../../core/model/horizon';
import { MAP_THEME_PRESETS, tintForTheme } from '../../core/model/palettes';
import { createSubmapFromNode } from '../../core/model/submap';
import {
  DEFAULT_WORKSPACE_ID,
  type HorizonPossibility,
  type MapDocument,
  type SeedPlantingMode,
  type Workspace,
  type WorkspaceViewMode,
} from '../../core/model/types';
import { findMapImporterFor, findRegisteredTemplate } from '../../core/plugins/registry';
import { appSettingsStore } from '../../core/store/appSettingsStore';
import { type ImportedMapBundle, importImxArchive } from '../imx/imxImporter';
import { decodeOmxArchive } from '../omx/omxCodec';
import { mapRepository } from '../storage/mapRepository';

export const mapQueryKeys = {
  all: ['maps'] as const,
  list: () => [...mapQueryKeys.all, 'list'] as const,
  detail: (mapId: string) => [...mapQueryKeys.all, 'detail', mapId] as const,
};

export const workspaceQueryKeys = {
  all: ['workspaces'] as const,
  list: () => [...workspaceQueryKeys.all, 'list'] as const,
};

export const workspacesListQueryOptions = () =>
  queryOptions({
    queryKey: workspaceQueryKeys.list(),
    queryFn: () => mapRepository.listWorkspaces(),
  });

export const mapsListQueryOptions = () =>
  queryOptions({
    queryKey: mapQueryKeys.list(),
    queryFn: () => mapRepository.listSummaries(),
  });

export const mapDetailQueryOptions = (mapId: string) =>
  queryOptions({
    queryKey: mapQueryKeys.detail(mapId),
    queryFn: () => mapRepository.loadMapWithAssets(mapId),
  });

export function createStarterShowcaseMap(): MapDocument {
  const doc = createEmptyMapDocument('Проект и идеи');
  const rootId = doc.rootIds[0]!;
  const root = doc.nodes[rootId]!;

  const seeds: Array<{
    text: string;
    kind: 'organic' | 'box';
    x: number;
    y: number;
    children: Array<{ text: string; kind: 'organic' | 'box'; dx: number; dy: number }>;
  }> = [
    {
      text: 'Видение',
      kind: 'organic',
      x: 220,
      y: -110,
      children: [
        { text: 'Органические ветки', kind: 'organic', dx: 185, dy: -36 },
        { text: 'Локальное хранение', kind: 'organic', dx: 185, dy: 28 },
      ],
    },
    {
      text: 'Ключевые задачи',
      kind: 'box',
      x: 245,
      y: 95,
      children: [
        { text: 'Импорт архивов .imx', kind: 'organic', dx: 255, dy: -28 },
        { text: 'Экспорт в SVG и PNG', kind: 'organic', dx: 255, dy: 34 },
      ],
    },
    {
      text: 'Исследования',
      kind: 'organic',
      x: -225,
      y: -85,
      children: [
        { text: 'Референсы Тони Бьюзена', kind: 'organic', dx: -205, dy: -26 },
        { text: 'Быстрые хоткеи Tab / Enter', kind: 'organic', dx: -215, dy: 32 },
      ],
    },
    {
      text: 'Заметки и идеи\nв блоке цитаты',
      kind: 'box',
      x: -255,
      y: 95,
      children: [],
    },
  ];

  for (const seed of seeds) {
    const branch = createChildNode({
      doc,
      parentId: rootId,
      kind: seed.kind,
      text: seed.text,
      x: seed.x,
      y: seed.y,
    });
    doc.nodes[branch.id] = branch;
    root.childrenIds.push(branch.id);

    for (const sub of seed.children) {
      const leaf = createChildNode({
        doc,
        parentId: branch.id,
        kind: sub.kind,
        text: sub.text,
        x: seed.x + sub.dx,
        y: seed.y + sub.dy,
        branchColor: branch.style.branchColor,
      });
      doc.nodes[leaf.id] = leaf;
      branch.childrenIds.push(leaf.id);
    }
  }

  return doc;
}

export async function parseAnyMapFile(file: File): Promise<ImportedMapBundle> {
  const buffer = await file.arrayBuffer();
  const pluginImporter = findMapImporterFor(file.name);
  if (pluginImporter) {
    return pluginImporter.importBuffer(buffer, file.name);
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.imx')) {
    return importImxArchive(buffer, file.name);
  }
  return decodeOmxArchive(buffer, true);
}

export type MapTemplateKind = 'empty' | 'starter' | (string & {});

export function useCreateMapMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params?: {
      title?: string;
      withStarterBranches?: boolean;
      template?: MapTemplateKind;
      initialViewMode?: WorkspaceViewMode;
      workspaceId?: string;
      parentMapId?: string;
      parentNodeId?: string;
    }) => {
      const template: MapTemplateKind =
        params?.template ?? (params?.withStarterBranches ? 'starter' : 'empty');
      const pluginTemplate =
        template !== 'empty' && template !== 'starter'
          ? findRegisteredTemplate(template)
          : undefined;
      const pluginBundle = pluginTemplate ? pluginTemplate.createBundle() : null;
      const doc = pluginBundle
        ? pluginBundle.document
        : template === 'starter'
          ? createStarterShowcaseMap()
          : createEmptyMapDocument(params?.title ?? 'Новая интеллект-карта');
      const assetBlobs = pluginBundle ? pluginBundle.assetBlobs : {};

      doc.meta.workspaceId = params?.workspaceId ?? DEFAULT_WORKSPACE_ID;
      if (params?.parentMapId) doc.meta.parentMapId = params.parentMapId;
      if (params?.parentNodeId) doc.meta.parentNodeId = params.parentNodeId;

      const appSettings = appSettingsStore.state;
      doc.settings.gridVisible = appSettings.gridStyle !== 'none';
      doc.settings.viewMode =
        params?.initialViewMode ??
        pluginTemplate?.initialViewMode ??
        appSettings.defaultViewMode;

      if (!pluginTemplate?.preserveTemplateTheme) {
        const preset = MAP_THEME_PRESETS.find((t) => t.id === appSettings.defaultThemeId);
        if (preset) {
          doc.settings.themeId = preset.id;
          doc.settings.backgroundColor = preset.backgroundColor;
          doc.settings.palette = [...preset.palette];
          for (const node of Object.values(doc.nodes)) {
            node.style.fontFamily = appSettings.defaultFontFamily;
            node.style.textColor = preset.textColor;
            if (node.kind === 'central') {
              node.style.fillColor = preset.centralFill;
              node.style.branchColor = preset.palette[0] ?? node.style.branchColor;
            } else if (node.kind === 'box') {
              node.style.fillColor = tintForTheme(node.style.branchColor, preset.isDark);
            }
          }
        } else {
          for (const node of Object.values(doc.nodes)) {
            node.style.fontFamily = appSettings.defaultFontFamily;
          }
        }
      }

      await mapRepository.saveMap(doc, assetBlobs);
      queryClient.setQueryData(mapQueryKeys.detail(doc.id), {
        document: doc,
        assetBlobs,
      });
      return doc;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
    },
  });
}

export function useImportMapFileMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: File | { file: File; workspaceId?: string }) => {
      const file = input instanceof File ? input : input.file;
      const workspaceId = input instanceof File ? undefined : input.workspaceId;
      const bundle = await parseAnyMapFile(file);
      bundle.document.meta.workspaceId = workspaceId ?? DEFAULT_WORKSPACE_ID;
      await mapRepository.saveMap(bundle.document, bundle.assetBlobs);
      return bundle;
    },
    onSuccess: (bundle) => {
      queryClient.setQueryData(mapQueryKeys.detail(bundle.document.id), {
        document: bundle.document,
        assetBlobs: bundle.assetBlobs,
      });
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
    },
  });
}

export function useDeleteMapMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (mapId: string) => {
      await mapRepository.deleteMap(mapId);
      return mapId;
    },
    onSuccess: (mapId) => {
      queryClient.removeQueries({ queryKey: mapQueryKeys.detail(mapId) });
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
    },
  });
}

export function useCreateWorkspaceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { name: string; color?: string; icon?: string }) => {
      const now = new Date().toISOString();
      const ws: Workspace = {
        id: createId(),
        name: params.name.trim() || 'Новое пространство',
        color: params.color ?? '#0284c7',
        icon: params.icon ?? '📁',
        createdAt: now,
        updatedAt: now,
      };
      return mapRepository.saveWorkspace(ws);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspaceQueryKeys.list() });
    },
  });
}

export function useDeleteWorkspaceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (workspaceId: string) => {
      await mapRepository.deleteWorkspace(workspaceId);
      return workspaceId;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspaceQueryKeys.list() });
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
    },
  });
}

export function useMoveMapToWorkspaceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { mapId: string; workspaceId: string }) => {
      await mapRepository.moveMapToWorkspace(params.mapId, params.workspaceId);
      return params;
    },
    onSuccess: ({ mapId }) => {
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.detail(mapId) });
    },
  });
}

export function useExtractSubtreeToSubmapMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      sourceDoc: MapDocument;
      nodeId: string;
      sourceAssetBlobs?: Record<string, Uint8Array>;
    }) => {
      const bundle = createSubmapFromNode(params);
      await mapRepository.saveMap(bundle.document, bundle.assetBlobs);
      queryClient.setQueryData(mapQueryKeys.detail(bundle.document.id), {
        document: bundle.document,
        assetBlobs: bundle.assetBlobs,
      });
      return bundle.document;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
    },
  });
}

export function useSproutProjectedMapMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      sourceDoc: MapDocument;
      possibility: HorizonPossibility;
      targetWorkspaceId?: string;
      plantingMode?: SeedPlantingMode;
    }) => {
      const result = sproutProjectedMap(params);
      await mapRepository.saveMap(result.document, {});
      queryClient.setQueryData(mapQueryKeys.detail(result.document.id), {
        document: result.document,
        assetBlobs: {},
      });
      return result;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
    },
  });
}
