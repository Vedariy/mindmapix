import {
  getNodeContent,
  isNonTextContent,
  resolveContentDisplaySummary,
  resolveTextMirror,
} from './content';
import { getEffectiveVisibleChildrenIds } from './decisionForks';
import {
  type EntityIdHint,
  type IdGeneratorFn,
  generateEntityId,
  getActiveIdGenerator,
  registerIdGenerator,
  resetIdGenerator,
} from './idGenerator';
import {
  CLEAN_V4_PALETTE,
  DEFAULT_BRANCH_THICKNESS,
  DEFAULT_LEVEL_FONT_SIZES,
  lightenHex,
} from './palettes';
import type {
  AttachedFile,
  BoxShape,
  ContentPayload,
  FallbackRepresentation,
  MapDocument,
  MindNode,
  NodeKind,
  NodePresentation,
  NodeProjection,
  Relationship,
} from './types';

export {
  getActiveIdGenerator,
  getEffectiveVisibleChildrenIds,
  registerIdGenerator,
  resetIdGenerator,
  type EntityIdHint,
  type IdGeneratorFn,
};

let lastMonotonicNodeTimestamp = 0;

/**
 * Возвращает строго возрастающий timestamp (Unix ms) для новых узлов карты,
 * гарантируя однозначный порядок создания даже при массовом добавлении в пределах одной миллисекунды.
 */
export function nextMonotonicNodeTimestamp(nowMs = Date.now()): number {
  const next = nowMs > lastMonotonicNodeTimestamp ? nowMs : lastMonotonicNodeTimestamp + 1;
  lastMonotonicNodeTimestamp = next;
  return next;
}

export function createId(hint?: EntityIdHint): string {
  return generateEntityId(hint);
}

export function relationshipEndpointsLabel(doc: MapDocument, rel: Relationship): string {
  const source = doc.nodes[rel.sourceNodeId]?.text || 'Узел';
  const target = doc.nodes[rel.targetNodeId]?.text || 'Узел';
  const symbol = { end: '→', both: '↔', none: '—' }[rel.style?.arrowEnds ?? 'end'];
  return `${source} ${symbol} ${target}`;
}

export function getNodeDepth(doc: MapDocument, nodeId: string): number {
  let depth = 0;
  let current = doc.nodes[nodeId];
  const visited = new Set<string>();
  while (current && current.parentId && !visited.has(current.id)) {
    visited.add(current.id);
    depth += 1;
    current = doc.nodes[current.parentId];
  }
  return depth;
}

export function getFontSizeForDepth(levelFontSizes: number[], depth: number): number {
  if (levelFontSizes.length === 0) return 16;
  const idx = Math.min(Math.max(0, depth), levelFontSizes.length - 1);
  return levelFontSizes[idx] ?? 14;
}

export function getNextPaletteColor(doc: MapDocument, centralNodeId: string): string {
  const palette = doc.settings.palette.length > 0 ? doc.settings.palette : CLEAN_V4_PALETTE;
  const central = doc.nodes[centralNodeId];
  const count = central ? central.childrenIds.length : 0;
  return palette[count % palette.length]!;
}

export function createCentralNode(params: {
  id?: string;
  text?: string;
  content?: ContentPayload;
  fallbackRepresentation?: FallbackRepresentation;
  idHint?: EntityIdHint;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  branchColor?: string;
  createdAt?: number | null;
}): MindNode {
  const color = params.branchColor ?? CLEAN_V4_PALETTE[0]!;
  const resolvedText = params.content
    ? resolveTextMirror(params.content, params.fallbackRepresentation)
    : (params.text ?? 'Центральная идея');
  const contentType = params.content?.type ?? 'text';
  const createdAt =
    params.createdAt === null ? undefined : (params.createdAt ?? nextMonotonicNodeTimestamp());

  return {
    id:
      params.id ??
      createId({
        entity: 'node',
        origin: 'manual',
        contentType,
        traits: ['central'],
        ...params.idHint,
      }),
    parentId: null,
    childrenIds: [],
    kind: 'central',
    text: resolvedText,
    ...(params.content ? { content: params.content } : {}),
    ...(params.fallbackRepresentation
      ? { fallbackRepresentation: params.fallbackRepresentation }
      : {}),
    collapsed: false,
    pinned: false,
    ...(createdAt !== undefined ? { createdAt } : {}),
    geometry: {
      x: params.x ?? 0,
      y: params.y ?? 0,
      width: params.width ?? 220,
      height: params.height ?? 124,
    },
    style: {
      branchColor: color,
      fillColor: '#ffffff',
      fontFamily: 'Helvetica Neue',
      fontSize: 28,
      bold: true,
      italic: false,
      textColor: '#1e293b',
    },
    attachments: {
      links: [],
      branchImages: [],
    },
  };
}

export function createChildNode(params: {
  doc: MapDocument;
  id?: string;
  parentId: string;
  kind: Exclude<NodeKind, 'central'>;
  text?: string;
  content?: ContentPayload;
  fallbackRepresentation?: FallbackRepresentation;
  idHint?: EntityIdHint;
  x: number;
  y: number;
  branchColor?: string;
  boxShape?: BoxShape;
  createdAt?: number | null;
}): MindNode {
  const { doc, parentId, kind, x, y } = params;
  const parent = doc.nodes[parentId];
  const depth = parent ? getNodeDepth(doc, parentId) + 1 : 1;
  const branchColor =
    params.branchColor ??
    (parent?.kind === 'central'
      ? getNextPaletteColor(doc, parentId)
      : (parent?.style.branchColor ?? CLEAN_V4_PALETTE[0]!));

  const fontSize = getFontSizeForDepth(doc.settings.levelFontSizes, depth);
  const resolvedText = params.content
    ? resolveTextMirror(params.content, params.fallbackRepresentation)
    : (params.text ?? (kind === 'box' ? 'Новый блок' : 'Новая ветка'));
  const contentType = params.content?.type ?? 'text';
  const createdAt =
    params.createdAt === null ? undefined : (params.createdAt ?? nextMonotonicNodeTimestamp());

  return {
    id:
      params.id ??
      createId({
        entity: 'node',
        origin: 'manual',
        contentType,
        traits: [kind],
        ...params.idHint,
      }),
    parentId,
    childrenIds: [],
    kind,
    text: resolvedText,
    ...(params.content ? { content: params.content } : {}),
    ...(params.fallbackRepresentation
      ? { fallbackRepresentation: params.fallbackRepresentation }
      : {}),
    collapsed: false,
    pinned: false,
    ...(createdAt !== undefined ? { createdAt } : {}),
    geometry:
      kind === 'box'
        ? {
            x,
            y,
            width: 164,
            height: 48,
            userSized: false,
          }
        : {
            x,
            y,
          },
    style: {
      branchColor,
      fillColor: kind === 'box' ? lightenHex(branchColor, 0.85) : undefined,
      boxShape: kind === 'box' ? params.boxShape : undefined,
      fontFamily: parent?.style.fontFamily ?? 'Helvetica Neue',
      fontSize,
      bold: false,
      italic: false,
      textColor: '#222222',
    },
    attachments: {
      links: [],
      branchImages: [],
    },
  };
}

export type FreeNoteTone = 'amber' | 'mint' | 'sky' | 'rose' | 'lavender' | 'auto';

export const FREE_NOTE_TONE_PALETTE: Record<
  Exclude<FreeNoteTone, 'auto'>,
  { stroke: string; fill: string; text: string }
> = {
  amber: { stroke: '#eab308', fill: '#fef9c3', text: '#422006' },
  mint: { stroke: '#22c55e', fill: '#dcfce7', text: '#052e16' },
  sky: { stroke: '#0ea5e9', fill: '#e0f2fe', text: '#082f49' },
  rose: { stroke: '#f43f5e', fill: '#ffe4e6', text: '#4c0519' },
  lavender: { stroke: '#a855f7', fill: '#f3e8ff', text: '#3b0764' },
};

export function isCentralRootNode(
  doc: Pick<MapDocument, 'rootIds' | 'nodes'>,
  nodeId: string,
): boolean {
  return Boolean(doc.nodes[nodeId] && doc.rootIds.includes(nodeId));
}

export function isFreeRootNode(
  doc: Pick<MapDocument, 'rootIds' | 'nodes'>,
  nodeId: string,
): boolean {
  const node = doc.nodes[nodeId];
  return Boolean(node && node.parentId === null && !doc.rootIds.includes(nodeId));
}

export function getFreeRootIds(doc: Pick<MapDocument, 'rootIds' | 'nodes'>): string[] {
  const rootSet = new Set(doc.rootIds);
  const out: string[] = [];
  for (const [id, node] of Object.entries(doc.nodes)) {
    if (node && node.parentId === null && !rootSet.has(id)) {
      out.push(id);
    }
  }
  return out;
}

export function getRootAncestorId(
  doc: Pick<MapDocument, 'nodes'>,
  nodeId: string,
): string | null {
  let cur = doc.nodes[nodeId];
  if (!cur) return null;
  const visited = new Set<string>();
  while (cur.parentId && doc.nodes[cur.parentId] && !visited.has(cur.id)) {
    visited.add(cur.id);
    cur = doc.nodes[cur.parentId]!;
  }
  return cur.id;
}

export function isInFreeSubtree(
  doc: Pick<MapDocument, 'rootIds' | 'nodes'>,
  nodeId: string,
): boolean {
  const rootId = getRootAncestorId(doc, nodeId);
  return rootId !== null && isFreeRootNode(doc, rootId);
}

/**
 * Определяет, должен ли узел отображаться на холсте без коробочной рамки
 * (изображение / видеокадр как есть либо векторный глиф с подписью снизу) —
 * одинаково как в свободном состоянии, так и после привязки к ветке дерева.
 */
export function isFramelessPresentationNode(
  node: Pick<MindNode, 'kind' | 'presentation' | 'content'>,
): boolean {
  if (node.kind === 'central') return false;
  return node.presentation === 'frameless-media' || node.presentation === 'glyph';
}

export function inferFreeNodePresentation(
  content?: ContentPayload,
  fallbackRepresentation?: FallbackRepresentation,
  forceStickyNote = false,
): NodePresentation {
  if (forceStickyNote || !content || !isNonTextContent(content)) {
    return 'sticky-note';
  }
  if (
    content.type === 'image' ||
    (content.type === 'video' &&
      Boolean(content.posterAssetId || fallbackRepresentation?.visual.kind === 'asset')) ||
    fallbackRepresentation?.visual.kind === 'asset'
  ) {
    return 'frameless-media';
  }
  return 'glyph';
}

function computeDeterministicNoteTilt(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const normalized = ((hash >>> 0) % 1000) / 1000;
  return Math.round((normalized * 3.6 - 1.8) * 10) / 10;
}

export function createFreeNode(params: {
  doc: MapDocument;
  id?: string;
  text?: string;
  content?: ContentPayload;
  fallbackRepresentation?: FallbackRepresentation;
  presentation?: NodePresentation;
  projection?: NodeProjection;
  idHint?: EntityIdHint;
  x: number;
  y: number;
  width?: number;
  height?: number;
  rotation?: number;
  userSized?: boolean;
  colorTone?: FreeNoteTone;
  branchColor?: string;
  boxShape?: BoxShape;
  attachedFiles?: AttachedFile[];
  pluginData?: Record<string, unknown>;
}): MindNode {
  const { doc, x, y } = params;
  const effectiveContent: ContentPayload | undefined =
    params.content ??
    (params.text !== undefined ? { type: 'text', text: params.text } : { type: 'text', text: '' });
  const contentType = effectiveContent?.type ?? 'text';
  const presentation =
    params.presentation ??
    inferFreeNodePresentation(effectiveContent, params.fallbackRepresentation);
  const isStickyNote = presentation === 'sticky-note';
  const hasBoxFrame = isStickyNote || presentation === 'box';

  const nodeId =
    params.id ??
    createId({
      entity: 'node',
      origin: 'manual',
      contentType,
      traits: isStickyNote ? ['free', 'note'] : ['free', 'box'],
      ...params.idHint,
    });

  const resolvedText = isNonTextContent(effectiveContent)
    ? params.text !== undefined
      ? params.text
      : resolveTextMirror(effectiveContent, params.fallbackRepresentation)
    : (params.text ?? (effectiveContent?.type === 'text' ? effectiveContent.text : ''));

  const anchorColor =
    (params.projection?.anchorNodeId
      ? doc.nodes[params.projection.anchorNodeId]?.style.branchColor
      : undefined) ??
    doc.nodes[doc.rootIds[0] ?? '']?.style.branchColor ??
    CLEAN_V4_PALETTE[0]!;

  const tone: FreeNoteTone = params.colorTone ?? (hasBoxFrame ? 'amber' : 'auto');
  const swatch = tone !== 'auto' ? FREE_NOTE_TONE_PALETTE[tone] : null;
  const branchColor = params.branchColor ?? (swatch ? swatch.stroke : anchorColor);
  const fillColor = hasBoxFrame
    ? (swatch ? swatch.fill : lightenHex(branchColor, 0.89))
    : undefined;
  const textColor = hasBoxFrame ? (swatch ? swatch.text : '#0f172a') : '#1e293b';

  const rotation =
    params.rotation !== undefined
      ? params.rotation
      : isStickyNote
        ? computeDeterministicNoteTilt(nodeId)
        : undefined;

  let attachedFiles = params.attachedFiles ? params.attachedFiles.map((f) => ({ ...f })) : undefined;
  if (!attachedFiles && effectiveContent && effectiveContent.type === 'file') {
    const fileMeta = doc.assets[effectiveContent.assetId];
    const fileName = effectiveContent.fileName || fileMeta?.originalName || resolvedText || 'file';
    attachedFiles = [
      {
        id: createId({ entity: 'attachment', origin: 'manual' }),
        assetId: effectiveContent.assetId,
        name: fileName,
        mimeType: effectiveContent.mimeType || fileMeta?.mimeType || 'application/octet-stream',
        byteSize: effectiveContent.byteSize ?? fileMeta?.byteSize ?? 0,
      },
    ];
  }

  const mergedPluginData: Record<string, unknown> = {
    ...(params.pluginData ?? {}),
    'sticky-clusters': {
      ...((params.pluginData?.['sticky-clusters'] as Record<string, unknown> | undefined) ?? {}),
      colorTone: tone,
      variant: hasBoxFrame ? 'note' : 'free-node',
    },
  };

  return {
    id: nodeId,
    parentId: null,
    childrenIds: [],
    kind: 'box',
    presentation,
    ...(params.projection ? { projection: { ...params.projection } } : {}),
    text: resolvedText,
    ...(effectiveContent ? { content: effectiveContent } : {}),
    ...(params.fallbackRepresentation
      ? { fallbackRepresentation: params.fallbackRepresentation }
      : {}),
    collapsed: false,
    pinned: false,
    createdAt: nextMonotonicNodeTimestamp(),
    geometry: {
      x,
      y,
      width: params.width ?? (hasBoxFrame ? 142 : undefined),
      height: params.height ?? (hasBoxFrame ? 54 : undefined),
      ...(rotation ? { rotation } : {}),
      userSized: Boolean(params.userSized),
    },
    style: {
      branchColor,
      ...(fillColor ? { fillColor } : {}),
      boxShape: isStickyNote ? (params.boxShape ?? 'note') : params.boxShape,
      fontFamily: 'Inter',
      fontSize: hasBoxFrame ? 13 : 12,
      bold: false,
      italic: false,
      textColor,
    },
    attachments: {
      links: [],
      branchImages: [],
      ...(attachedFiles && attachedFiles.length > 0 ? { attachedFiles } : {}),
    },
    pluginData: mergedPluginData,
  };
}

export function normalizeSingleLineTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function getFirstCentralNodeTitle(
  doc: Pick<MapDocument, 'rootIds' | 'nodes'>,
): string | null {
  const firstRootId = doc.rootIds[0];
  if (!firstRootId) return null;
  const firstRoot = doc.nodes[firstRootId];
  if (!firstRoot) return null;
  const rawTitle = firstRoot.content
    ? resolveContentDisplaySummary(getNodeContent(firstRoot), firstRoot.fallbackRepresentation)
    : firstRoot.text;
  const cleaned = normalizeSingleLineTitle(rawTitle);
  return cleaned.length > 0 ? cleaned : null;
}

export function resolveEffectiveMapTitle(
  doc: Pick<MapDocument, 'meta' | 'rootIds' | 'nodes'>,
): string {
  const firstCentralTitle = getFirstCentralNodeTitle(doc);
  const currentMetaTitle = normalizeSingleLineTitle(doc.meta.title);

  if (doc.meta.titleCustomized || doc.meta.sourceImxVersion) {
    return currentMetaTitle || firstCentralTitle || 'Без названия';
  }

  return firstCentralTitle || currentMetaTitle || 'Без названия';
}

export function createEmptyMapDocument(
  title = 'Новая интеллект-карта',
  idHint?: EntityIdHint,
): MapDocument {
  const now = new Date().toISOString();
  const root = createCentralNode({
    text: title,
    idHint: idHint ? { ...idHint, entity: 'node', traits: ['central'] } : undefined,
    x: 0,
    y: 0,
  });

  return {
    schemaVersion: 1,
    id: createId({ entity: 'map', origin: 'manual', ...idHint }),
    meta: {
      title,
      createdAt: now,
      updatedAt: now,
    },
    settings: {
      backgroundColor: '#ffffff',
      palette: [...CLEAN_V4_PALETTE],
      branchThickness: [...DEFAULT_BRANCH_THICKNESS],
      levelFontSizes: [...DEFAULT_LEVEL_FONT_SIZES],
      gridVisible: true,
      controlPointsVisible: false,
      organicness: 0,
      branchSteepness: 0.45,
    },
    viewport: {
      x: 0,
      y: 0,
      zoom: 1,
    },
    rootIds: [root.id],
    nodes: {
      [root.id]: root,
    },
    relationships: [],
    boundaries: [],
    assets: {},
  };
}

export function getSubtreeIds(doc: MapDocument, rootNodeId: string, includeRoot = true): string[] {
  const result: string[] = [];
  const visited = new Set<string>();

  const walk = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    const node = doc.nodes[id];
    if (!node) return;
    if (id !== rootNodeId || includeRoot) {
      result.push(id);
    }
    for (const childId of node.childrenIds) {
      walk(childId);
    }
  };

  walk(rootNodeId);
  return result;
}

export function getDescendantCount(doc: MapDocument, nodeId: string): number {
  return Math.max(0, getSubtreeIds(doc, nodeId, false).length);
}

export function getTreeVisibleNodeIds(
  doc: MapDocument,
  localPreviewVariantByNodeId?: Record<string, string>,
): string[] {
  const visible: string[] = [];
  const visited = new Set<string>();

  const walk = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    const node = doc.nodes[id];
    if (!node) return;
    visible.push(id);
    if (node.collapsed) return;
    const effectiveChildren = getEffectiveVisibleChildrenIds(doc, id, {
      localPreviewByNodeId: localPreviewVariantByNodeId,
    });
    for (const childId of effectiveChildren) {
      walk(childId);
    }
  };

  for (const rootId of doc.rootIds) {
    walk(rootId);
  }
  return visible;
}

export function findCollapsedVisibleTreeAncestorId(
  doc: MapDocument,
  anchorNodeId: string | undefined,
  treeVisibleSet: Set<string>,
): string | null {
  if (!anchorNodeId || !doc.nodes[anchorNodeId]) return null;
  if (treeVisibleSet.has(anchorNodeId)) return null;

  let cur = doc.nodes[anchorNodeId];
  let collapsedVisibleHost: string | null = null;
  const visited = new Set<string>();
  while (cur && cur.parentId && !visited.has(cur.id)) {
    visited.add(cur.id);
    const parent = doc.nodes[cur.parentId];
    if (!parent) break;
    if (treeVisibleSet.has(parent.id) && parent.collapsed) {
      collapsedVisibleHost = parent.id;
      break;
    }
    cur = parent;
  }
  return collapsedVisibleHost;
}

export function getCollapsedHiddenFreeNodesByHost(
  doc: MapDocument,
): Array<{ hostNodeId: string; hiddenCount: number; freeNodeIds: string[] }> {
  const treeVisible = getTreeVisibleNodeIds(doc);
  const treeVisibleSet = new Set(treeVisible);
  const byHost = new Map<string, string[]>();

  for (const freeId of getFreeRootIds(doc)) {
    const freeNode = doc.nodes[freeId];
    if (!freeNode) continue;
    const hostId = findCollapsedVisibleTreeAncestorId(
      doc,
      freeNode.projection?.anchorNodeId,
      treeVisibleSet,
    );
    if (hostId) {
      const list = byHost.get(hostId);
      if (list) list.push(freeId);
      else byHost.set(hostId, [freeId]);
    }
  }

  return Array.from(byHost.entries()).map(([hostNodeId, freeNodeIds]) => ({
    hostNodeId,
    hiddenCount: freeNodeIds.length,
    freeNodeIds,
  }));
}

export function getVisibleNodeIds(
  doc: MapDocument,
  localPreviewVariantByNodeId?: Record<string, string>,
): string[] {
  const treeVisible = getTreeVisibleNodeIds(doc, localPreviewVariantByNodeId);
  const treeVisibleSet = new Set(treeVisible);
  const visible: string[] = [...treeVisible];
  const visited = new Set<string>(treeVisible);

  const walk = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    const node = doc.nodes[id];
    if (!node) return;
    visible.push(id);
    if (node.collapsed) return;
    const effectiveChildren = getEffectiveVisibleChildrenIds(doc, id, {
      localPreviewByNodeId: localPreviewVariantByNodeId,
    });
    for (const childId of effectiveChildren) {
      walk(childId);
    }
  };

  for (const freeRootId of getFreeRootIds(doc)) {
    const freeNode = doc.nodes[freeRootId];
    if (!freeNode) continue;
    const collapsedHost = findCollapsedVisibleTreeAncestorId(
      doc,
      freeNode.projection?.anchorNodeId,
      treeVisibleSet,
    );
    if (collapsedHost) continue;
    walk(freeRootId);
  }

  return visible;
}

interface LegacyStickyLeafletRecord {
  id: string;
  variant?: 'note' | 'free-node';
  content?: ContentPayload;
  fallbackRepresentation?: FallbackRepresentation;
  text?: string;
  colorTone?: FreeNoteTone;
  anchorNodeId?: string;
  offsetX?: number;
  offsetY?: number;
  fallbackWorldX?: number;
  fallbackWorldY?: number;
  tiltDeg?: number;
  createdAt?: string;
}

/**
 * Прозрачно конвертирует устаревшие записи `doc.pluginData['sticky-clusters'].notes`
 * в полноценные свободные `MindNode` внутри `doc.nodes` без потери идентификаторов,
 * координат, вложений и метаданных кластеров.
 */
export function migrateLegacyStickyLeafletsInDocument(doc: MapDocument): MapDocument {
  const rawSticky = doc.pluginData?.['sticky-clusters'] as
    | {
        quickDropMode?: boolean;
        clusterGapThreshold?: number;
        notes?: Record<string, LegacyStickyLeafletRecord>;
        clustersMeta?: Record<string, unknown>;
      }
    | undefined;

  if (!rawSticky?.notes || Object.keys(rawSticky.notes).length === 0) {
    if (rawSticky && 'notes' in rawSticky) {
      const { notes: _emptyNotes, ...restSticky } = rawSticky;
      return {
        ...doc,
        pluginData: {
          ...(doc.pluginData ?? {}),
          'sticky-clusters': restSticky,
        },
      };
    }
    return doc;
  }

  const nextNodes: Record<string, MindNode> = { ...doc.nodes };
  const fallbackAnchorId = doc.rootIds[0] ?? Object.keys(doc.nodes)[0] ?? '';

  for (const [keyId, raw] of Object.entries(rawSticky.notes)) {
    if (!raw) continue;
    const noteId = raw.id || keyId;
    if (nextNodes[noteId]) continue;

    const anchorId =
      raw.anchorNodeId && doc.nodes[raw.anchorNodeId] ? raw.anchorNodeId : fallbackAnchorId;
    const anchor = anchorId ? doc.nodes[anchorId] : undefined;
    const wx =
      anchor && typeof raw.offsetX === 'number'
        ? Math.round((anchor.geometry.x + raw.offsetX) * 10) / 10
        : (raw.fallbackWorldX ?? 0);
    const wy =
      anchor && typeof raw.offsetY === 'number'
        ? Math.round((anchor.geometry.y + raw.offsetY) * 10) / 10
        : (raw.fallbackWorldY ?? 0);

    const content: ContentPayload = raw.content
      ? structuredClone(raw.content)
      : { type: 'text', text: raw.text ?? '' };
    const fallbackRep = raw.fallbackRepresentation
      ? structuredClone(raw.fallbackRepresentation)
      : undefined;
    const forceStickyNote = raw.variant !== 'free-node' && !isNonTextContent(content);
    const presentation = inferFreeNodePresentation(content, fallbackRep, forceStickyNote);

    const projection: NodeProjection | undefined = anchorId
      ? {
          anchorNodeId: anchorId,
          offsetX: anchor ? Math.round((wx - anchor.geometry.x) * 10) / 10 : wx,
          offsetY: anchor ? Math.round((wy - anchor.geometry.y) * 10) / 10 : wy,
        }
      : undefined;

    nextNodes[noteId] = createFreeNode({
      doc,
      id: noteId,
      content,
      fallbackRepresentation: fallbackRep,
      presentation,
      projection,
      x: wx,
      y: wy,
      rotation: typeof raw.tiltDeg === 'number' ? raw.tiltDeg : undefined,
      colorTone: raw.colorTone,
      pluginData: {
        'sticky-clusters': {
          colorTone: raw.colorTone ?? (presentation === 'sticky-note' ? 'amber' : 'auto'),
          variant: raw.variant ?? (presentation === 'sticky-note' ? 'note' : 'free-node'),
          ...(raw.createdAt ? { createdAt: raw.createdAt } : {}),
        },
      },
    });
  }

  const { notes: _migratedNotes, ...cleanedStickyMeta } = rawSticky;
  const nextPluginData: Record<string, unknown> = {
    ...(doc.pluginData ?? {}),
  };
  if (Object.keys(cleanedStickyMeta).length > 0) {
    nextPluginData['sticky-clusters'] = cleanedStickyMeta;
  } else {
    delete nextPluginData['sticky-clusters'];
  }

  return {
    ...doc,
    nodes: nextNodes,
    pluginData: Object.keys(nextPluginData).length > 0 ? nextPluginData : undefined,
  };
}

export function normalizeCoordinatesAroundOrigin(doc: MapDocument): MapDocument {
  const roots = doc.rootIds.map((id) => doc.nodes[id]).filter((n): n is MindNode => Boolean(n));
  if (roots.length === 0) return doc;

  let sumX = 0;
  let sumY = 0;
  for (const root of roots) {
    sumX += root.geometry.x;
    sumY += root.geometry.y;
  }
  const offsetX = Math.round(sumX / roots.length);
  const offsetY = Math.round(sumY / roots.length);

  if (Math.abs(offsetX) < 500 && Math.abs(offsetY) < 500) {
    return doc;
  }

  const nextNodes: Record<string, MindNode> = {};
  for (const [id, node] of Object.entries(doc.nodes)) {
    nextNodes[id] = {
      ...node,
      geometry: {
        ...node.geometry,
        x: node.geometry.x - offsetX,
        y: node.geometry.y - offsetY,
      },
    };
  }

  return {
    ...doc,
    nodes: nextNodes,
  };
}
