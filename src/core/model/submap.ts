// SPDX-License-Identifier: MIT

import { applySmartLayoutInPlace } from '../layout/smartLayout';
import {
  collectContentAssetIds,
  getNodeContent,
  resolveContentDisplaySummary,
} from './content';
import { getNodeForkMeta, remapForkMetadataInDocument } from './decisionForks';
import { copyThoughtSubset } from './thoughtSpace';
import {
  createCentralNode,
  createEmptyMapDocument,
  createId,
  getFreeRootIds,
} from './document';
import { buildRootOriginLink } from './horizon';
import {
  DEFAULT_WORKSPACE_ID,
  type MapDocument,
  type MapSummary,
  type MindNode,
  type Relationship,
  type Workspace,
} from './types';

function remapContentLinks(doc: MapDocument, ids: Map<string, string>) {
  for (const { content } of Object.values(doc.nodes)) {
    if (!content || !('nodeRefs' in content) || !content.nodeRefs) continue;
    content.nodeRefs = Object.fromEntries(
      Object.entries(content.nodeRefs).flatMap(([slot, id]) =>
        ids.has(id) ? [[slot, ids.get(id)!]] : [],
      ),
    );
  }
}

/**
 * Создаёт самодостаточную вложенную карту (Sub-map) из выбранного узла и его поддерева.
 * Все дочерние ветки, заметки, ссылки, картинки, файлы и внутренние связи переносятся в новую карту.
 */
export function createSubmapFromNode(params: {
  sourceDoc: MapDocument;
  nodeId: string;
  sourceAssetBlobs?: Record<string, Uint8Array>;
  /** Необязательный ID узла-портала в родительской карте (когда вместо исходного узла создаётся новый портал). */
  parentNodeIdOverride?: string;
}): { document: MapDocument; assetBlobs: Record<string, Uint8Array> } {
  const { sourceDoc, nodeId, sourceAssetBlobs = {}, parentNodeIdOverride } = params;
  const sourceNode = sourceDoc.nodes[nodeId];
  if (!sourceNode) {
    throw new Error(`Узел ${nodeId} не найден в исходной карте`);
  }

  const cleanTitle =
    resolveContentDisplaySummary(
      getNodeContent(sourceNode),
      sourceNode.fallbackRepresentation,
    )
      .replace(/\s*\n\s*/g, ' ')
      .trim() || 'Вложенная карта';
  const subDoc = createEmptyMapDocument(cleanTitle, { entity: 'map', origin: 'submap' });
  subDoc.rootIds = [];
  subDoc.nodes = {};
  subDoc.relationships = [];
  subDoc.boundaries = [];
  subDoc.settings = structuredClone(sourceDoc.settings);
  subDoc.meta.workspaceId = sourceDoc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID;
  subDoc.meta.parentMapId = sourceDoc.id;
  subDoc.meta.parentNodeId = parentNodeIdOverride ?? nodeId;

  const assetBlobs: Record<string, Uint8Array> = {};
  const copyAssetIfPresent = (assetId: string | undefined) => {
    if (!assetId) return;
    if (sourceDoc.assets[assetId] && !subDoc.assets[assetId]) {
      subDoc.assets[assetId] = structuredClone(sourceDoc.assets[assetId]!);
    }
    if (sourceAssetBlobs[assetId] && !assetBlobs[assetId]) {
      assetBlobs[assetId] = sourceAssetBlobs[assetId]!;
    }
  };

  // Центральная идея новой подкарты — это сам выбранный узел
  const central = createCentralNode({
    text: sourceNode.text,
    content: sourceNode.content ? structuredClone(sourceNode.content) : undefined,
    fallbackRepresentation: sourceNode.fallbackRepresentation
      ? structuredClone(sourceNode.fallbackRepresentation)
      : undefined,
    idHint: { entity: 'node', origin: 'submap', traits: ['central'] },
    x: 0,
    y: 0,
    branchColor: sourceNode.style.branchColor,
  });
  central.style.fontFamily = sourceNode.style.fontFamily;
  central.style.textColor = sourceNode.style.textColor;
  central.attachments = {
    notesFormat: sourceNode.attachments.notesFormat,
    notesHtml: sourceNode.attachments.notesHtml,
    links: structuredClone(sourceNode.attachments.links),
    attachedFiles: sourceNode.attachments.attachedFiles
      ? structuredClone(sourceNode.attachments.attachedFiles)
      : undefined,
    icons: sourceNode.attachments.icons ? [...sourceNode.attachments.icons] : undefined,
    centralImageAssetId: sourceNode.attachments.centralImageAssetId,
    branchImages: structuredClone(sourceNode.attachments.branchImages),
    legacyTask: sourceNode.attachments.legacyTask
      ? structuredClone(sourceNode.attachments.legacyTask)
      : undefined,
  };
  if (sourceNode.pluginData && Object.keys(sourceNode.pluginData).length > 0) {
    central.pluginData = structuredClone(sourceNode.pluginData);
  }

  copyAssetIfPresent(central.attachments.centralImageAssetId);
  for (const img of central.attachments.branchImages) copyAssetIfPresent(img.assetId);
  for (const f of central.attachments.attachedFiles ?? []) copyAssetIfPresent(f.assetId);
  for (const aid of collectContentAssetIds(central.content, central.fallbackRepresentation)) {
    copyAssetIfPresent(aid);
  }

  subDoc.rootIds.push(central.id);
  subDoc.nodes[central.id] = central;

  // Клонируем всё поддерево с новыми ID и нормализацией координат относительно sourceNode
  const oldToNewId = new Map<string, string>();
  oldToNewId.set(sourceNode.id, central.id);

  const originX = sourceNode.geometry.x;
  const originY = sourceNode.geometry.y;

  const cloneChildren = (oldParentId: string, newParentId: string) => {
    const oldParent = sourceDoc.nodes[oldParentId];
    if (!oldParent) return;

    for (const oldChildId of oldParent.childrenIds) {
      const oldChild = sourceDoc.nodes[oldChildId];
      if (!oldChild) continue;
      const newChildId = createId({
        entity: 'node',
        origin: 'submap',
        contentType: oldChild.content?.type ?? 'text',
        traits: [oldChild.kind],
      });
      oldToNewId.set(oldChildId, newChildId);

      const cloned: MindNode = structuredClone(oldChild);
      cloned.id = newChildId;
      cloned.parentId = newParentId;
      cloned.childrenIds = [];
      cloned.geometry.x = Math.round((oldChild.geometry.x - originX) * 10) / 10;
      cloned.geometry.y = Math.round((oldChild.geometry.y - originY) * 10) / 10;

      copyAssetIfPresent(cloned.attachments.centralImageAssetId);
      for (const img of cloned.attachments.branchImages) copyAssetIfPresent(img.assetId);
      for (const f of cloned.attachments.attachedFiles ?? []) copyAssetIfPresent(f.assetId);
      for (const aid of collectContentAssetIds(cloned.content, cloned.fallbackRepresentation)) {
        copyAssetIfPresent(aid);
      }

      subDoc.nodes[newChildId] = cloned;
      subDoc.nodes[newParentId]!.childrenIds.push(newChildId);

      cloneChildren(oldChildId, newChildId);
    }
  };

  cloneChildren(sourceNode.id, central.id);

  // Переносим свободные узлы (и их мини-поддеревья), проекционно привязанные к выносимому поддереву
  const cloneFreeSubtree = (oldFreeId: string, newParentId: string | null): string | null => {
    const oldNode = sourceDoc.nodes[oldFreeId];
    if (!oldNode) return null;
    const newFreeId = createId({
      entity: 'node',
      origin: 'submap',
      contentType: oldNode.content?.type ?? 'text',
      traits: newParentId === null ? ['free'] : [oldNode.kind],
    });
    oldToNewId.set(oldFreeId, newFreeId);

    const cloned: MindNode = structuredClone(oldNode);
    cloned.id = newFreeId;
    cloned.parentId = newParentId;
    cloned.childrenIds = [];
    cloned.geometry.x = Math.round((oldNode.geometry.x - originX) * 10) / 10;
    cloned.geometry.y = Math.round((oldNode.geometry.y - originY) * 10) / 10;

    if (newParentId === null && oldNode.projection?.anchorNodeId) {
      const mappedAnchorId = oldToNewId.get(oldNode.projection.anchorNodeId) ?? central.id;
      const mappedAnchor = subDoc.nodes[mappedAnchorId];
      cloned.projection = {
        anchorNodeId: mappedAnchorId,
        offsetX: mappedAnchor
          ? Math.round((cloned.geometry.x - mappedAnchor.geometry.x) * 10) / 10
          : oldNode.projection.offsetX,
        offsetY: mappedAnchor
          ? Math.round((cloned.geometry.y - mappedAnchor.geometry.y) * 10) / 10
          : oldNode.projection.offsetY,
      };
    } else {
      cloned.projection = undefined;
    }

    copyAssetIfPresent(cloned.attachments.centralImageAssetId);
    for (const img of cloned.attachments.branchImages) copyAssetIfPresent(img.assetId);
    for (const f of cloned.attachments.attachedFiles ?? []) copyAssetIfPresent(f.assetId);
    for (const aid of collectContentAssetIds(cloned.content, cloned.fallbackRepresentation)) {
      copyAssetIfPresent(aid);
    }

    subDoc.nodes[newFreeId] = cloned;
    if (newParentId && subDoc.nodes[newParentId]) {
      subDoc.nodes[newParentId]!.childrenIds.push(newFreeId);
    }

    for (const oldChildId of oldNode.childrenIds) {
      cloneFreeSubtree(oldChildId, newFreeId);
    }
    return newFreeId;
  };

  for (const freeRootId of getFreeRootIds(sourceDoc)) {
    const freeRoot = sourceDoc.nodes[freeRootId];
    if (!freeRoot) continue;
    const anchorId = freeRoot.projection?.anchorNodeId;
    if (anchorId && oldToNewId.has(anchorId)) {
      cloneFreeSubtree(freeRootId, null);
    }
  }

  // Переносим метаданные именованных кластеров, попавших в подкарту
  const srcStickyMeta = sourceDoc.pluginData?.['sticky-clusters'] as
    | {
        quickDropMode?: boolean;
        clusterGapThreshold?: number;
        clustersMeta?: Record<
          string,
          { id: string; title?: string; anchorNodeId: string; memberIds: string[] }
        >;
      }
    | undefined;
  if (srcStickyMeta?.clustersMeta) {
    const subClustersMeta: Record<
      string,
      { id: string; title?: string; anchorNodeId: string; memberIds: string[] }
    > = {};
    for (const meta of Object.values(srcStickyMeta.clustersMeta)) {
      const mappedMembers = (meta.memberIds ?? [])
        .map((mid) => oldToNewId.get(mid))
        .filter((mid): mid is string => Boolean(mid));
      if (mappedMembers.length >= 2) {
        const newCid = `cluster-${mappedMembers[0]}`;
        subClustersMeta[newCid] = {
          id: newCid,
          title: meta.title,
          anchorNodeId: oldToNewId.get(meta.anchorNodeId) ?? central.id,
          memberIds: mappedMembers,
        };
      }
    }
    if (Object.keys(subClustersMeta).length > 0) {
      subDoc.pluginData = {
        ...(subDoc.pluginData ?? {}),
        'sticky-clusters': {
          clusterGapThreshold: srcStickyMeta.clusterGapThreshold,
          clustersMeta: subClustersMeta,
        },
      };
    }
  }

  const relationshipIds = new Map<string, string>();
  // Переносим внутренние перекрёстные связи, оба конца которых попали в подкарту
  for (const rel of sourceDoc.relationships ?? []) {
    const newSrc = oldToNewId.get(rel.sourceNodeId);
    const newDst = oldToNewId.get(rel.targetNodeId);
    if (newSrc && newDst && newSrc !== newDst) {
      const clonedRel: Relationship = structuredClone(rel);
      clonedRel.id = createId({ entity: 'relationship', origin: 'submap' });
      clonedRel.sourceNodeId = newSrc;
      clonedRel.targetNodeId = newDst;
      for (const img of clonedRel.attachments?.branchImages ?? []) copyAssetIfPresent(img.assetId);
      for (const f of clonedRel.attachments?.attachedFiles ?? []) copyAssetIfPresent(f.assetId);
      relationshipIds.set(rel.id, clonedRel.id);
      subDoc.relationships.push(clonedRel);
    }
  }

  // Перемапливаем внутренние ID развилок `⑂ [ А | Б ]` по oldToNewId (сохраняя grounding и sourceAnchor)
  remapForkMetadataInDocument(subDoc, oldToNewId);
  remapContentLinks(subDoc, oldToNewId);
  copyThoughtSubset(sourceDoc, subDoc, oldToNewId, { x: originX, y: originY }, relationshipIds);

  // Раскладываем подкарту симметрично вокруг нового центра, если есть дочерние ветки
  if (central.childrenIds.length > 0) {
    applySmartLayoutInPlace(subDoc);
  }

  return { document: subDoc, assetBlobs };
}

/**
 * Высаживает невыбранную (или любую) грань развилки `⑂ [ А | Б ]` в самостоятельную дочернюю карту
 * (`Sprout Space ✧`) с сохранением обратной корневой нити `🌱 Корни` (`MapRootOriginLink`).
 */
export function createForkSproutMap(params: {
  sourceDoc: MapDocument;
  parentNodeId: string;
  variantId: string;
  targetWorkspaceId?: string;
  sourceAssetBlobs?: Record<string, Uint8Array>;
}): { document: MapDocument; assetBlobs: Record<string, Uint8Array> } {
  const { sourceDoc, parentNodeId, variantId, sourceAssetBlobs = {} } = params;
  const parentNode = sourceDoc.nodes[parentNodeId];
  if (!parentNode) {
    throw new Error(`Узел развилки ${parentNodeId} не найден`);
  }
  const fork = getNodeForkMeta(parentNode);
  const variant = fork?.variants.find((v) => v.id === variantId);
  if (!fork || !variant) {
    throw new Error(`Вариант развилки ${variantId} не найден`);
  }

  const parentLabel =
    resolveContentDisplaySummary(getNodeContent(parentNode), parentNode.fallbackRepresentation)
      .replace(/\s*\n\s*/g, ' ')
      .trim() || 'Развилка';
  const title = `${parentLabel} — ${variant.label}`;
  const sprouted = createEmptyMapDocument(title, { entity: 'map', origin: 'horizon-sprout' });
  sprouted.rootIds = [];
  sprouted.nodes = {};
  sprouted.relationships = [];
  sprouted.boundaries = [];
  sprouted.settings = structuredClone(sourceDoc.settings);
  sprouted.meta.workspaceId =
    params.targetWorkspaceId ?? sourceDoc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID;

  const originLink = buildRootOriginLink({
    sourceDoc,
    sourceNodeIds: [parentNodeId, ...variant.rootChildIds],
    contextSurface: `Альтернатива развилки: ${variant.label}`,
  });
  sprouted.meta.rootOrigins = [originLink];
  sprouted.meta.horizon = {
    intention: `Проработать альтернативную ветвь «${variant.label}» от узла «${parentLabel}»`,
    possibilities: [],
  };

  const assetBlobs: Record<string, Uint8Array> = {};
  const copyAssetIfPresent = (assetId: string | undefined) => {
    if (!assetId) return;
    if (sourceDoc.assets[assetId] && !sprouted.assets[assetId]) {
      sprouted.assets[assetId] = structuredClone(sourceDoc.assets[assetId]!);
    }
    if (sourceAssetBlobs[assetId] && !assetBlobs[assetId]) {
      assetBlobs[assetId] = sourceAssetBlobs[assetId]!;
    }
  };

  const central = createCentralNode({
    text: title,
    idHint: { entity: 'node', origin: 'horizon-sprout', traits: ['central'] },
    x: 0,
    y: 0,
    branchColor: parentNode.style.branchColor,
  });
  sprouted.rootIds.push(central.id);
  sprouted.nodes[central.id] = central;

  const oldToNewId = new Map<string, string>();
  oldToNewId.set(parentNodeId, central.id);

  const cloneSubtree = (oldId: string, newParentId: string) => {
    const oldNode = sourceDoc.nodes[oldId];
    if (!oldNode) return;
    const newId = createId({
      entity: 'node',
      origin: 'horizon-sprout',
      contentType: oldNode.content?.type ?? 'text',
      traits: [oldNode.kind],
    });
    oldToNewId.set(oldId, newId);
    const cloned: MindNode = structuredClone(oldNode);
    cloned.id = newId;
    cloned.parentId = newParentId;
    cloned.childrenIds = [];
    copyAssetIfPresent(cloned.attachments.centralImageAssetId);
    for (const img of cloned.attachments.branchImages) copyAssetIfPresent(img.assetId);
    for (const f of cloned.attachments.attachedFiles ?? []) copyAssetIfPresent(f.assetId);
    for (const aid of collectContentAssetIds(cloned.content, cloned.fallbackRepresentation)) {
      copyAssetIfPresent(aid);
    }
    sprouted.nodes[newId] = cloned;
    sprouted.nodes[newParentId]!.childrenIds.push(newId);
    for (const cid of oldNode.childrenIds) {
      cloneSubtree(cid, newId);
    }
  };

  for (const rootCid of variant.rootChildIds) {
    if (sourceDoc.nodes[rootCid]) {
      cloneSubtree(rootCid, central.id);
    }
  }

  const relationshipIds = new Map<string, string>();
  for (const rel of sourceDoc.relationships ?? []) {
    const newSrc = oldToNewId.get(rel.sourceNodeId);
    const newDst = oldToNewId.get(rel.targetNodeId);
    if (newSrc && newDst && newSrc !== newDst) {
      const clonedRel: Relationship = structuredClone(rel);
      clonedRel.id = createId({ entity: 'relationship', origin: 'horizon-sprout' });
      clonedRel.sourceNodeId = newSrc;
      clonedRel.targetNodeId = newDst;
      relationshipIds.set(rel.id, clonedRel.id);
      sprouted.relationships.push(clonedRel);
    }
  }

  remapForkMetadataInDocument(sprouted, oldToNewId);
  remapContentLinks(sprouted, oldToNewId);
  copyThoughtSubset(sourceDoc, sprouted, oldToNewId, { x: 0, y: 0 }, relationshipIds);
  if (central.childrenIds.length > 0) {
    applySmartLayoutInPlace(sprouted);
  }
  return { document: sprouted, assetBlobs };
}

/**
 * Строит цепочку хлебных крошек от корневой карты до текущей (защищена от циклов).
 */
export function buildMapBreadcrumbs(
  currentMapId: string,
  summaries: MapSummary[],
  fallbackTitle?: string,
): Array<{ id: string; title: string }> {
  const byId = new Map<string, MapSummary>();
  for (const s of summaries) byId.set(s.id, s);

  const chain: Array<{ id: string; title: string }> = [];
  const visited = new Set<string>();
  let cursorId: string | undefined = currentMapId;

  while (cursorId && !visited.has(cursorId)) {
    visited.add(cursorId);
    const summary = byId.get(cursorId);
    if (!summary) {
      if (cursorId === currentMapId && fallbackTitle) {
        chain.push({ id: cursorId, title: fallbackTitle });
      }
      break;
    }
    chain.push({ id: summary.id, title: summary.title });
    cursorId = summary.parentMapId;
  }

  chain.reverse();
  return chain;
}

export interface SubmapWorkspaceGroup {
  workspaceId: string;
  workspaceName: string;
  workspaceColor: string;
  isCurrentWorkspace: boolean;
  maps: MapSummary[];
}

/**
 * Группирует доступные карты для привязки в качестве подкарты по звёздам (workspaces):
 * первой всегда идёт текущая звезда, затем остальные звёзды с непустым списком карт.
 */
export function groupSubmapCandidatesByWorkspace(params: {
  maps: MapSummary[];
  currentMapId: string;
  currentWorkspaceId?: string;
  workspaces?: Workspace[];
}): SubmapWorkspaceGroup[] {
  const {
    maps,
    currentMapId,
    currentWorkspaceId = DEFAULT_WORKSPACE_ID,
    workspaces = [],
  } = params;

  const candidates = maps.filter((m) => m.id !== currentMapId);
  if (candidates.length === 0) return [];

  const wsById = new Map<string, Workspace>();
  for (const ws of workspaces) wsById.set(ws.id, ws);

  const grouped = new Map<string, MapSummary[]>();
  for (const map of candidates) {
    const wsId = map.workspaceId ?? DEFAULT_WORKSPACE_ID;
    const list = grouped.get(wsId);
    if (list) list.push(map);
    else grouped.set(wsId, [map]);
  }

  const orderedIds: string[] = [];
  if (grouped.has(currentWorkspaceId)) {
    orderedIds.push(currentWorkspaceId);
  }
  for (const ws of workspaces) {
    if (ws.id !== currentWorkspaceId && grouped.has(ws.id)) {
      orderedIds.push(ws.id);
    }
  }
  for (const wsId of grouped.keys()) {
    if (!orderedIds.includes(wsId)) {
      orderedIds.push(wsId);
    }
  }

  return orderedIds.map((wsId) => {
    const ws = wsById.get(wsId);
    const isCurrent = wsId === currentWorkspaceId;
    return {
      workspaceId: wsId,
      workspaceName: ws?.name ?? (isCurrent ? 'Текущая звезда' : 'Другая звезда'),
      workspaceColor: ws?.color ?? '#38bdf8',
      isCurrentWorkspace: isCurrent,
      maps: grouped.get(wsId)!,
    };
  });
}

export interface PortalOriginCrumb {
  mapId: string;
  mapTitle: string;
  nodeId?: string;
  workspaceId: string;
  workspaceName?: string;
  workspaceColor?: string;
  isCrossWorkspace: boolean;
}

/**
 * Вычисляет кнопку возврата к карте-источнику после перехода через ручной или межзвёздный портал.
 * Не дублирует стандартную родительскую хлебную крошку, если источник уже входит в `breadcrumbs`.
 */
export function resolvePortalOriginCrumb(params: {
  currentMapId: string;
  currentWorkspaceId?: string;
  fromMapId?: string;
  fromNodeId?: string;
  maps: MapSummary[];
  workspaces?: Workspace[];
  breadcrumbs?: Array<{ id: string; title: string }>;
}): PortalOriginCrumb | null {
  const {
    currentMapId,
    currentWorkspaceId = DEFAULT_WORKSPACE_ID,
    fromMapId,
    fromNodeId,
    maps,
    workspaces = [],
    breadcrumbs = [],
  } = params;

  if (!fromMapId || fromMapId === currentMapId) return null;
  if (breadcrumbs.some((b) => b.id === fromMapId)) return null;

  const originMap = maps.find((m) => m.id === fromMapId);
  if (!originMap) return null;

  const originWsId = originMap.workspaceId ?? DEFAULT_WORKSPACE_ID;
  const isCrossWorkspace = originWsId !== currentWorkspaceId;
  const originWs = workspaces.find((w) => w.id === originWsId);

  return {
    mapId: originMap.id,
    mapTitle: originMap.title,
    nodeId: fromNodeId,
    workspaceId: originWsId,
    workspaceName: isCrossWorkspace ? (originWs?.name ?? 'Другая звезда') : undefined,
    workspaceColor: isCrossWorkspace ? (originWs?.color ?? '#38bdf8') : undefined,
    isCrossWorkspace,
  };
}
