import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  createChildNode,
  createEmptyMapDocument,
  createFreeNode,
  createId,
} from '../../core/model/document';
import { escapePlainTextToNoteParagraph, computeSeedLeafletOrbitPositions, sproutProjectedMap } from '../../core/model/horizon';
import { MAP_THEME_PRESETS, tintForTheme } from '../../core/model/palettes';
import {
  createSoilSeed,
  graftSoilSeedIntoDocument,
} from '../../core/model/soilAndValences';
import { createSubmapFromNode } from '../../core/model/submap';
import {
  DEFAULT_WORKSPACE_ID,
  type HorizonPossibility,
  type MapDocument,
  type SeedPlantingMode,
  type SoilSeed,
  type SoilValenceReactionKind,
  type Workspace,
  type WorkspaceViewMode,
} from '../../core/model/types';
import {
  findMapImporterFor,
  findRegisteredTemplate,
  resolveActiveUiLexicon,
} from '../../core/plugins/registry';
import { reserveFirstGuide } from '../../core/store/onboardingStore';
import { appSettingsStore } from '../../core/store/appSettingsStore';
import { type ImportedMapBundle, importImxArchive } from '../imx/imxImporter';
import { remapThoughtLinks } from '../../core/model/thoughtSpace';
import type { ImportChoice } from '../omx/workspaceBackupCodec';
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

export const soilQueryKeys = {
  all: ['soilSeeds'] as const,
  list: () => [...soilQueryKeys.all, 'list'] as const,
};

export const soilSeedsListQueryOptions = () =>
  queryOptions({
    queryKey: soilQueryKeys.list(),
    queryFn: () => mapRepository.listSoilSeeds(),
  });

export const workspacesListQueryOptions = () =>
  queryOptions({
    queryKey: workspaceQueryKeys.list(),
    queryFn: () => mapRepository.listWorkspaces(),
  });

export const mapsListQueryOptions = () =>
  queryOptions({
    queryKey: mapQueryKeys.list(),
    queryFn: () => mapRepository.listSummariesWithStorage(),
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

export async function parseAnyMapFile(file: File, asCopy = false): Promise<ImportedMapBundle> {
  const buffer = await file.arrayBuffer();
  const pluginImporter = findMapImporterFor(file.name);
  if (!pluginImporter && !file.name.toLowerCase().endsWith('.imx')) {
    return decodeOmxArchive(buffer, asCopy);
  }
  const bundle = await (pluginImporter
    ? pluginImporter.importBuffer(buffer, file.name)
    : importImxArchive(buffer, file.name));
  // External formats generate fresh IDs on every parse.
  if (!asCopy && globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    bundle.document.meta.importHash = Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, '0')).join('');
  }
  return bundle;
}

export type MapTemplateKind = 'empty' | 'starter' | (string & {});

export function useCreateMapMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params?: {
      title?: string;
      intention?: string;
      initialStreamLines?: string[];
      fromPortal?: boolean;
      projectionText?: string;
      initialBranches?: { side?: 'left'|'right'; name: string; color: string; caption: string; observation: string }[];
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
      if (params?.intention?.trim()) {
        doc.meta.horizon = {
          ...(doc.meta.horizon ?? { possibilities: [] }),
          intention: params.intention.trim(),
        };
      }

      const appSettings = appSettingsStore.state;
      doc.settings.gridVisible = appSettings.gridStyle !== 'none';
      doc.settings.viewMode =
        params?.initialViewMode ??
        pluginTemplate?.initialViewMode ??
        appSettings.defaultViewMode;

      // A Home association and its sources are saved as a single editable tree.
      if (params?.initialBranches?.length && doc.rootIds[0]) {
        const root = doc.nodes[doc.rootIds[0]];
        if (params.projectionText)
          root.attachments.notesHtml = escapePlainTextToNoteParagraph(params.projectionText);
        const branches = params.initialBranches;
        branches.forEach(({ name, color, caption, observation }, i) => {
          const side = branches[i].side === 'left' || (!branches[i].side && i % 2) ? -1 : 1;
          const y =
            branches.length === 2 ? (i ? 85 : -85) : branches.length > 2 ? (i - 1) * 135 : 0;
          const topic = createChildNode({
            doc,
            parentId: root.id,
            kind: 'organic',
            text: name,
            branchColor: color,
            x: root.geometry.x + side * 270,
            y: root.geometry.y + y,
          });
          doc.nodes[topic.id] = topic;
          root.childrenIds.push(topic.id);
          if (!caption) return;
          const detail = createChildNode({
            doc,
            parentId: topic.id,
            kind: 'organic',
            text: caption,
            x: topic.geometry.x + side * 235,
            y: topic.geometry.y + y * 0.3,
          });
          detail.attachments.notesHtml = escapePlainTextToNoteParagraph(observation);
          doc.nodes[detail.id] = detail;
          topic.childrenIds.push(detail.id);
        });
      }

      // Если пользователь засеял многострочный поток из Устья зарождения на домашнем экране
      const streamLines = (params?.initialStreamLines ?? [])
        .map((l) => l.trim())
        .filter(Boolean);
      if (streamLines.length > 0 && doc.rootIds[0]) {
        const rootId = doc.rootIds[0];
        const rootNode = doc.nodes[rootId];
        const orbit = computeSeedLeafletOrbitPositions(streamLines.length, 0, 0);
        if (doc.settings.viewMode === 'capture' && rootNode) {
          streamLines.forEach((line, idx) => {
            const pos = orbit[idx] ?? { x: 240, y: idx * 58 };
            const child = createChildNode({
              doc,
              parentId: rootId,
              kind: 'organic',
              text: line,
              x: pos.x,
              y: pos.y,
            });
            doc.nodes[child.id] = child;
            rootNode.childrenIds.push(child.id);
          });
        } else {
          streamLines.forEach((line, idx) => {
            const pos = orbit[idx] ?? { x: 290, y: idx * 64 };
            const seedNode = createFreeNode({
              doc,
              text: line,
              presentation: 'sticky-note',
              x: pos.x,
              y: pos.y,
              projection: {
                anchorNodeId: rootId,
                offsetX: pos.x,
                offsetY: pos.y,
              },
            });
            doc.nodes[seedNode.id] = seedNode;
          });
        }
      }

      if (!pluginTemplate?.preserveTemplateTheme) {
        const themeId = params?.fromPortal ? 'midnight-dark' : appSettings.defaultThemeId;
        const preset = MAP_THEME_PRESETS.find((t) => t.id === themeId);
        if (preset) {
          doc.settings.themeId = preset.id;
          doc.settings.backgroundColor = params?.fromPortal ? '#080e1c' : preset.backgroundColor;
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
    onSuccess: (doc, params) => {
      const previous = queryClient.getQueryData(mapsListQueryOptions().queryKey);
      if (!params?.template && !params?.parentMapId && !params?.withStarterBranches &&
          previous?.every(map => map.id === doc.id || map.sourceImxVersion || map.parentMapId)) {
        reserveFirstGuide(doc.id);
      }
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
    },
  });
}

type ResolveImport = (local: MapDocument, incoming: MapDocument, active: boolean) => Promise<ImportChoice | null>;

export async function importMapBundle(bundle: ImportedMapBundle, workspaceId: string | undefined,
  choose: ResolveImport, activeId?: string) {
  const doc = bundle.document;
  if (!doc.id || typeof doc.id !== 'string') throw new Error('В файле нет идентификатора карты.');
  const hash = doc.meta.importHash;
  const local = await mapRepository.loadMapWithAssets(doc.id) ??
    (hash ? await findImportedMap(hash) : null);
  const choice = local ? await choose(local.document, doc, local.document.id === activeId) : 'new';
  if (!choice) return null;
  if (local && choice === 'keep') return local;
  const replace = new Set<string>();
  doc.meta.workspaceId = workspaceId ?? DEFAULT_WORKSPACE_ID;
  delete doc.meta.additionalWorkspaceIds;
  if (choice === 'copy') {
    doc.id = createId({ entity: 'map', origin: 'import' });
    doc.meta.updatedAt = new Date().toISOString();
    delete doc.meta.importHash;
  } else if (local && choice === 'replace') {
    if (local.document.id === activeId) throw new Error('Закройте карту перед заменой.');
    doc.id = local.document.id;
    doc.meta.workspaceId = local.document.meta.workspaceId ?? DEFAULT_WORKSPACE_ID;
    doc.meta.additionalWorkspaceIds = local.document.meta.additionalWorkspaceIds;
    replace.add(doc.id);
  }
  remapThoughtLinks(doc, new Map());
  await mapRepository.insertBackup([], [bundle], [], replace);
  return bundle;
}

async function findImportedMap(hash: string) {
  const match = (await mapRepository.listSummaries()).find(m => m.importHash === hash);
  return match ? mapRepository.loadMapWithAssets(match.id) : null;
}

export function useImportMapFileMutation(choose: ResolveImport, activeId?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: File | { file: File; workspaceId?: string }) => {
      const file = input instanceof File ? input : input.file;
      const workspaceId = input instanceof File ? undefined : input.workspaceId;
      const bundle = await parseAnyMapFile(file);
      return importMapBundle(bundle, workspaceId, choose, activeId);
    },
    onSuccess: (bundle) => {
      if (!bundle) return;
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
        id: createId({ entity: 'workspace', origin: 'manual' }),
        name: params.name.trim() || 'Новое пространство',
        color: params.color ?? '#0284c7',
        icon: params.icon ?? '🧭',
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
    mutationFn: async (params: { mapId: string; workspaceId: string; additional?: string[] }) => {
      await mapRepository.moveMapToWorkspace(params.mapId, params.workspaceId, params.additional);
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
      parentNodeIdOverride?: string;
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

export function useDropSoilSeedMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      text: string;
      workspaceId?: string;
      originMapId?: string;
      originMapTitle?: string;
      sourceKind?: SoilSeed['sourceKind'];
    }) => {
      const seed = createSoilSeed(params);
      return mapRepository.saveSoilSeed(seed);
    },
    onSuccess: (saved) => {
      queryClient.setQueryData<SoilSeed[]>(soilQueryKeys.list(), (rows = []) =>
        [saved, ...rows.filter((row) => row.id !== saved.id)],
      );
      void queryClient.invalidateQueries({ queryKey: soilQueryKeys.list() });
    },
  });
}

export function useUpdateSoilSeedMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (seed: SoilSeed) => {
      return mapRepository.saveSoilSeed({
        ...seed,
        updatedAt: new Date().toISOString(),
      });
    },
    onSuccess: (saved) => {
      queryClient.setQueryData<SoilSeed[]>(soilQueryKeys.list(), rows =>
        rows?.map(row => row.id === saved.id ? saved : row),
      );
      void queryClient.invalidateQueries({ queryKey: soilQueryKeys.list() });
    },
  });
}

export function useDeleteSoilSeedMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (seedId: string) => {
      await mapRepository.deleteSoilSeed(seedId);
      return seedId;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: soilQueryKeys.list() });
    },
  });
}

export function useGraftSoilSeedToMapMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      seed: SoilSeed;
      targetMapId: string;
      targetNodeId?: string;
      reaction?: SoilValenceReactionKind;
    }) => {
      const targetLoaded = await mapRepository.loadMapWithAssets(params.targetMapId);
      if (!targetLoaded) {
        throw new Error('Целевая карта для прививки семени не найдена');
      }
      const sourceLoaded =
        params.seed.originMapId && params.seed.originMapId !== params.targetMapId
          ? await mapRepository.loadMapWithAssets(params.seed.originMapId)
          : null;

      const activeLex = resolveActiveUiLexicon(appSettingsStore.state.uiLexiconId);
      const grafted = graftSoilSeedIntoDocument({
        doc: targetLoaded.document,
        seed: params.seed,
        targetNodeId: params.targetNodeId,
        reaction: params.reaction,
        sourceDocForRootBridge: sourceLoaded?.document ?? null,
        contextSurfaceLabel: activeLex.defaultSourceContextSurface,
      });

      await mapRepository.saveMap(grafted.document, targetLoaded.assetBlobs);
      queryClient.setQueryData(mapQueryKeys.detail(grafted.document.id), {
        document: grafted.document,
        assetBlobs: targetLoaded.assetBlobs,
      });

      const updatedSeed: SoilSeed = {
        ...params.seed,
        state: 'grafted',
        graftedToMapId: grafted.document.id,
        graftedNodeId: grafted.graftedNode.id,
        updatedAt: new Date().toISOString(),
      };
      await mapRepository.saveSoilSeed(updatedSeed);

      return {
        mapId: grafted.document.id,
        graftedNodeId: grafted.graftedNode.id,
        addedRootOrigin: grafted.addedRootOrigin,
      };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mapQueryKeys.list() });
      void queryClient.invalidateQueries({ queryKey: soilQueryKeys.list() });
    },
  });
}
