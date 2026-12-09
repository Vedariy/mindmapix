import {
  getNodeContent,
  resolveContentDisplaySummary,
  resolveTextMirror,
} from './content';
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
  BoxShape,
  ContentPayload,
  FallbackRepresentation,
  MapDocument,
  MindNode,
  NodeKind,
} from './types';

export {
  getActiveIdGenerator,
  registerIdGenerator,
  resetIdGenerator,
  type EntityIdHint,
  type IdGeneratorFn,
};

export function createId(hint?: EntityIdHint): string {
  return generateEntityId(hint);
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
}): MindNode {
  const color = params.branchColor ?? CLEAN_V4_PALETTE[0]!;
  const resolvedText = params.content
    ? resolveTextMirror(params.content, params.fallbackRepresentation)
    : (params.text ?? 'Центральная идея');
  const contentType = params.content?.type ?? 'text';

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

  return {
    id: createId({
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

export function getVisibleNodeIds(doc: MapDocument): string[] {
  const visible: string[] = [];
  const visited = new Set<string>();

  const walk = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    const node = doc.nodes[id];
    if (!node) return;
    visible.push(id);
    if (node.collapsed) return;
    for (const childId of node.childrenIds) {
      walk(childId);
    }
  };

  for (const rootId of doc.rootIds) {
    walk(rootId);
  }
  return visible;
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
