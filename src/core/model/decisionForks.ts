// SPDX-License-Identifier: MIT

import type {
  MapDocument,
  MindNode,
  NodeForkGroupMeta,
  NodeForkVariantMeta,
} from './types';

export const FORK_COMPARE_PREVIEW_ID = '__compare__';

export const FORK_VARIANT_COLORS = ['#0284c7', '#d97706', '#7c3aed', '#059669', '#e11d48'] as const;

export function getNodeForkMeta(node: Pick<MindNode, 'pluginData'> | undefined): NodeForkGroupMeta | null {
  const raw = node?.pluginData?.fork as Partial<NodeForkGroupMeta> | undefined;
  if (!raw || !Array.isArray(raw.variants) || raw.variants.length < 2) {
    return null;
  }
  const variants: NodeForkVariantMeta[] = raw.variants
    .filter(
      (v): v is NodeForkVariantMeta =>
        Boolean(v && typeof v.id === 'string' && v.id.trim() && typeof v.label === 'string'),
    )
    .map((v) => ({
      id: v.id.trim(),
      label: v.label.trim() || v.id.trim(),
      rootChildIds: Array.isArray(v.rootChildIds)
        ? Array.from(new Set(v.rootChildIds.filter((cid): cid is string => typeof cid === 'string')))
        : [],
      ...(typeof v.createdAt === 'string' ? { createdAt: v.createdAt } : {}),
    }));

  if (variants.length < 2) {
    return null;
  }

  const committedValid = variants.some((v) => v.id === raw.committedVariantId);
  return {
    committedVariantId: committedValid ? (raw.committedVariantId as string) : variants[0]!.id,
    variants,
    ...(typeof raw.createdAt === 'string' ? { createdAt: raw.createdAt } : {}),
  };
}

export function resolveActiveForkVariantId(
  doc: Pick<MapDocument, 'nodes'>,
  parentNodeId: string,
  localPreviewByNodeId?: Record<string, string>,
): string | null {
  const parent = doc.nodes[parentNodeId];
  const fork = getNodeForkMeta(parent);
  if (!fork) return null;

  const previewId = localPreviewByNodeId?.[parentNodeId];
  if (previewId === FORK_COMPARE_PREVIEW_ID) {
    return FORK_COMPARE_PREVIEW_ID;
  }
  if (previewId && fork.variants.some((v) => v.id === previewId)) {
    return previewId;
  }
  return fork.committedVariantId;
}

/**
 * Единый канонический селектор видимых прямых детей узла с учётом развилки `⑂ [ А | Б ]`.
 * Используется живыми холстами (`MindMapCanvas`, `RadialMapView`, `FastCaptureView`),
 * раскладчиком `SmartLayout` и визуальными 2D-экспортами (`SVG`, `PNG`, `PDF`, `renderPreviewSvg`).
 * Структурные текстовые экспорты (`Markdown`, `OPML`) и `OutlineDrawer` обходят `childrenIds` целиком.
 */
export function getEffectiveVisibleChildrenIds(
  doc: Pick<MapDocument, 'nodes'>,
  parentNodeId: string,
  options?: {
    localPreviewByNodeId?: Record<string, string>;
    includeAllVariants?: boolean;
  },
): string[] {
  const parent = doc.nodes[parentNodeId];
  if (!parent) return [];
  if (options?.includeAllVariants) {
    return parent.childrenIds;
  }

  const fork = getNodeForkMeta(parent);
  if (!fork) {
    return parent.childrenIds;
  }

  const activeVariantId = resolveActiveForkVariantId(
    doc,
    parentNodeId,
    options?.localPreviewByNodeId,
  );
  if (!activeVariantId || activeVariantId === FORK_COMPARE_PREVIEW_ID) {
    return parent.childrenIds;
  }

  const activeVariant = fork.variants.find((v) => v.id === activeVariantId);
  if (!activeVariant) {
    return parent.childrenIds;
  }

  const allVariantChildIds = new Set<string>();
  for (const variant of fork.variants) {
    for (const cid of variant.rootChildIds) {
      allVariantChildIds.add(cid);
    }
  }
  const activeSet = new Set(activeVariant.rootChildIds);

  return parent.childrenIds.filter((cid) => activeSet.has(cid) || !allVariantChildIds.has(cid));
}

export interface ChildForkVariantInfo {
  parentNodeId: string;
  fork: NodeForkGroupMeta;
  variant: NodeForkVariantMeta;
  variantIndex: number;
  isCommitted: boolean;
  color: string;
}

/**
 * Возвращает информацию о грани развилки, если `childNodeId` является прямым ребёнком узла-развилки.
 */
export function getChildForkVariantMeta(
  doc: Pick<MapDocument, 'nodes'>,
  childNodeId: string,
): ChildForkVariantInfo | null {
  const child = doc.nodes[childNodeId];
  if (!child?.parentId) return null;
  const parent = doc.nodes[child.parentId];
  const fork = getNodeForkMeta(parent);
  if (!fork) return null;

  const idx = fork.variants.findIndex((v) => v.rootChildIds.includes(childNodeId));
  if (idx < 0) return null;
  const variant = fork.variants[idx]!;
  return {
    parentNodeId: child.parentId,
    fork,
    variant,
    variantIndex: idx,
    isCommitted: fork.committedVariantId === variant.id,
    color: FORK_VARIANT_COLORS[idx % FORK_VARIANT_COLORS.length]!,
  };
}

/**
 * Вычищает ссылки на удалённых детей из метаданных развилки.
 * Если после удаления осталось менее 2 непустых граней — полностью распускает `node.pluginData.fork`,
 * предотвращая появление «зомби-переключателей».
 */
export function normalizeForkMetadataAfterChildRemoval(
  doc: MapDocument,
  parentNodeId: string,
): boolean {
  const parent = doc.nodes[parentNodeId];
  if (!parent) return false;
  const fork = getNodeForkMeta(parent);
  if (!fork) return false;

  const validChildSet = new Set(parent.childrenIds.filter((cid) => Boolean(doc.nodes[cid])));
  const prunedVariants = fork.variants
    .map((variant) => ({
      ...variant,
      rootChildIds: variant.rootChildIds.filter((cid) => validChildSet.has(cid)),
    }))
    .filter((variant) => variant.rootChildIds.length > 0);

  if (prunedVariants.length < 2) {
    if (parent.pluginData) {
      delete parent.pluginData.fork;
      if (Object.keys(parent.pluginData).length === 0) {
        parent.pluginData = undefined;
      }
    }
    return true;
  }

  const committedValid = prunedVariants.some((v) => v.id === fork.committedVariantId);
  const nextFork: NodeForkGroupMeta = {
    ...fork,
    committedVariantId: committedValid ? fork.committedVariantId : prunedVariants[0]!.id,
    variants: prunedVariants,
  };
  parent.pluginData = {
    ...(parent.pluginData ?? {}),
    fork: nextFork,
  };
  return true;
}

/**
 * Перемапливает внутренние `rootChildIds` во всех развилках документа через `oldToNewId`
 * (используется при выносе поддерева в `Sub-map 🗺️`).
 */
export function remapForkMetadataInDocument(
  doc: MapDocument,
  oldToNewId: ReadonlyMap<string, string>,
): void {
  for (const node of Object.values(doc.nodes)) {
    const fork = getNodeForkMeta(node);
    if (!fork) continue;
    const mappedVariants = fork.variants
      .map((variant) => ({
        ...variant,
        rootChildIds: variant.rootChildIds
          .map((oldCid) => oldToNewId.get(oldCid))
          .filter((cid): cid is string => Boolean(cid && doc.nodes[cid])),
      }))
      .filter((variant) => variant.rootChildIds.length > 0);

    if (mappedVariants.length < 2) {
      if (node.pluginData) {
        delete node.pluginData.fork;
        if (Object.keys(node.pluginData).length === 0) {
          node.pluginData = undefined;
        }
      }
      continue;
    }

    const committedValid = mappedVariants.some((v) => v.id === fork.committedVariantId);
    node.pluginData = {
      ...(node.pluginData ?? {}),
      fork: {
        ...fork,
        committedVariantId: committedValid ? fork.committedVariantId : mappedVariants[0]!.id,
        variants: mappedVariants,
      },
    };
  }
}
