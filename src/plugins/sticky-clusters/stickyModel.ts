// SPDX-License-Identifier: Apache-2.0

import { computeBranchCurve, evalCubic } from '../../core/geometry/bezier';
import { measureNonTextContentUnit } from '../../core/geometry/fallbackVisuals';
import {
  computeBoxDimensions,
  computeCentralDimensions,
  estimateTextWidth,
  wrapTextToLines,
} from '../../core/geometry/textLayout';
import {
  type ContentPayload,
  type FallbackRepresentation,
  getNodeContent,
  isGenericClipboardAutoName,
  isNonTextContent,
  resolveContentDisplaySummary,
  resolveTextMirror,
} from '../../core/model/content';
import {
  getFreeRootIds,
  getTreeVisibleNodeIds,
  isFramelessPresentationNode,
  isFreeRootNode,
} from '../../core/model/document';
import type { MapDocument, MindNode, Point } from '../../core/model/types';

export const STICKY_CLUSTERS_NAMESPACE = 'sticky-clusters';
export const DEFAULT_CLUSTER_GAP_THRESHOLD = 92;
export const DROP_TARGET_CAPTURE_RADIUS = 28;

export type StickyTone = 'amber' | 'mint' | 'sky' | 'rose' | 'lavender' | 'auto';
export type FreeCanvasItemVariant = 'note' | 'free-node';

export interface StickyLeaflet {
  id: string;
  /** Визуальная роль на свободном холсте: текстовая заметка-листок ('note') или свободный узел ('free-node') */
  variant?: FreeCanvasItemVariant;
  /** Полиморфная единица контента (text, image, audio, video, file, link, plugin:*) */
  content: ContentPayload;
  /** Визуальный и текстовый фолбэк (иконка, эмодзи или превью-ассет + опциональная подпись) */
  fallbackRepresentation?: FallbackRepresentation;
  /** @deprecated Поле обратной совместимости со старыми текстовыми листками */
  text?: string;
  colorTone?: StickyTone;
  /** ID узла карты, к которому координатно привязан листок (единый для всего кластера) */
  anchorNodeId: string;
  /** Смещение центра листка относительно anchorNode.geometry.{x, y} */
  offsetX: number;
  offsetY: number;
  /** Резервные мировые координаты на случай удаления якорного узла */
  fallbackWorldX: number;
  fallbackWorldY: number;
  /** Естественный микро-наклон карточки (-2.4..+2.4 град.) */
  tiltDeg?: number;
  createdAt: string;
}

export interface StickyClusterMeta {
  id: string;
  title?: string;
  anchorNodeId: string;
  memberIds: string[];
}

export interface StickyClustersDocData {
  /** Режим быстрого сброса листков двойным кликом по пустому холсту */
  quickDropMode?: boolean;
  /** Максимальный зазор между краями листков для объединения в кластер (px) */
  clusterGapThreshold?: number;
  notes: Record<string, StickyLeaflet>;
  clustersMeta?: Record<string, StickyClusterMeta>;
}

export interface StickyToneColors {
  fillLight: string;
  strokeLight: string;
  textLight: string;
  foldLight: string;
  fillDark: string;
  strokeDark: string;
  textDark: string;
  foldDark: string;
}

export const STICKY_TONE_SWATCHES: Record<Exclude<StickyTone, 'auto'>, StickyToneColors> = {
  amber: {
    fillLight: '#fef9c3',
    strokeLight: '#eab308',
    textLight: '#422006',
    foldLight: '#fde047',
    fillDark: '#3b2f13',
    strokeDark: '#facc15',
    textDark: '#fef9c3',
    foldDark: '#713f12',
  },
  mint: {
    fillLight: '#dcfce7',
    strokeLight: '#22c55e',
    textLight: '#052e16',
    foldLight: '#86efac',
    fillDark: '#133524',
    strokeDark: '#4ade80',
    textDark: '#dcfce7',
    foldDark: '#14532d',
  },
  sky: {
    fillLight: '#e0f2fe',
    strokeLight: '#0ea5e9',
    textLight: '#082f49',
    foldLight: '#7dd3fc',
    fillDark: '#132d42',
    strokeDark: '#38bdf8',
    textDark: '#e0f2fe',
    foldDark: '#0c4a6e',
  },
  rose: {
    fillLight: '#ffe4e6',
    strokeLight: '#f43f5e',
    textLight: '#4c0519',
    foldLight: '#fda4af',
    fillDark: '#3b1722',
    strokeDark: '#fb7185',
    textDark: '#ffe4e6',
    foldDark: '#881337',
  },
  lavender: {
    fillLight: '#f3e8ff',
    strokeLight: '#a855f7',
    textLight: '#3b0764',
    foldLight: '#d8b4fe',
    fillDark: '#2c1a42',
    strokeDark: '#c084fc',
    textDark: '#f3e8ff',
    foldDark: '#581c87',
  },
};

export const STICKY_TONES_ORDER: StickyTone[] = [
  'amber',
  'mint',
  'sky',
  'rose',
  'lavender',
  'auto',
];

export interface LeafletDimensions {
  width: number;
  height: number;
  fontSize: number;
  lineHeight: number;
  lines: string[];
}

export interface ResolvedLeaflet {
  note: StickyLeaflet;
  content: ContentPayload;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  lineHeight: number;
  lines: string[];
  effectiveAnchorId: string;
  isGhostClone?: boolean;
}

export interface ComputedStickyCluster {
  id: string;
  title?: string;
  anchorNodeId: string;
  anchorColor: string;
  memberIds: string[];
  members: ResolvedLeaflet[];
  /** Пары индексов в массиве members, находящиеся в радиусе связности */
  edges: Array<[number, number]>;
  centroid: Point;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface CollapsedStickyBadge {
  hostNodeId: string;
  hiddenCount: number;
}

export interface StickyDragPreview {
  /** Перетаскиваемые листки (1 при драге листка, N при драге целого кластера) */
  noteIds: string[];
  deltaX: number;
  deltaY: number;
  shiftClone: boolean;
  dropTargetNodeId: string | null;
}

export interface ResolvedStickyScene {
  quickDropMode: boolean;
  gapThreshold: number;
  leaflets: ResolvedLeaflet[];
  /** Клонируемые в полёте карточки (когда зажат Shift) */
  floatingClones: ResolvedLeaflet[];
  clusters: ComputedStickyCluster[];
  collapsedBadges: CollapsedStickyBadge[];
  totalNotesCount: number;
}

export function getStickyLeafletContent(
  note: Pick<StickyLeaflet, 'content' | 'text'>,
): ContentPayload {
  if (note.content) {
    return note.content;
  }
  return { type: 'text', text: note.text ?? '' };
}

/**
 * Определяет, является ли элемент холста «Свободным узлом» (нетекстовый медиа/файловый/плагинный объект без бумажной рамки стикера),
 * а не текстовой заметкой-листком.
 */
export function isFreeCanvasNode(
  note: Pick<StickyLeaflet, 'variant' | 'content' | 'text'>,
): boolean {
  if (note.variant) {
    return note.variant === 'free-node';
  }
  return isNonTextContent(getStickyLeafletContent(note));
}

export function getStickyLeafletPlainText(
  note: Pick<StickyLeaflet, 'content' | 'fallbackRepresentation' | 'text'>,
): string {
  return resolveTextMirror(getStickyLeafletContent(note), note.fallbackRepresentation);
}

export function getStickyLeafletSummary(
  note: Pick<StickyLeaflet, 'content' | 'fallbackRepresentation' | 'text'>,
  doc?: MapDocument,
): string {
  const content = getStickyLeafletContent(note);
  let effectiveFallback = note.fallbackRepresentation;
  if (
    doc &&
    !effectiveFallback?.text?.trim() &&
    (content.type === 'image' ||
      content.type === 'audio' ||
      content.type === 'video' ||
      content.type === 'file')
  ) {
    const origName = doc.assets[content.assetId]?.originalName;
    if (origName && !isGenericClipboardAutoName(origName)) {
      effectiveFallback = effectiveFallback
        ? { ...effectiveFallback, text: origName }
        : undefined;
    }
  }
  return resolveContentDisplaySummary(content, effectiveFallback);
}

function parseHexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = Number.parseInt(clean[0]! + clean[0]!, 16);
    const g = Number.parseInt(clean[1]! + clean[1]!, 16);
    const b = Number.parseInt(clean[2]! + clean[2]!, 16);
    return Number.isNaN(r + g + b) ? null : [r, g, b];
  }
  if (clean.length === 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    return Number.isNaN(r + g + b) ? null : [r, g, b];
  }
  return null;
}

export function inferStickyToneFromBranchColor(hex: string): Exclude<StickyTone, 'auto'> {
  const rgb = parseHexToRgb(hex);
  if (!rgb) return 'amber';
  const [r, g, b] = [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (delta < 0.1) {
    return 'amber';
  }

  let hue = 0;
  if (max === r) {
    hue = ((g - b) / delta) % 6;
  } else if (max === g) {
    hue = (b - r) / delta + 2;
  } else {
    hue = (r - g) / delta + 4;
  }
  hue = Math.round(hue * 60);
  if (hue < 0) hue += 360;

  if (hue >= 15 && hue < 80) return 'amber';
  if (hue >= 80 && hue < 175) return 'mint';
  if (hue >= 175 && hue < 250) return 'sky';
  if (hue >= 250 && hue < 320) return 'lavender';
  return 'rose';
}

export function projectFreeMindNodeToStickyLeaflet(
  doc: MapDocument,
  node: MindNode,
  treeVisibleIdsInput?: string[],
): StickyLeaflet {
  const nodeStickyPlugin = node.pluginData?.[STICKY_CLUSTERS_NAMESPACE] as
    | { colorTone?: StickyTone; createdAt?: string }
    | undefined;
  const isFrameless = isFramelessPresentationNode(node);
  const rawContent = getNodeContent(node);
  const iconPrefix = node.attachments.icons?.length
    ? `${node.attachments.icons.join('')} `
    : '';
  const content: ContentPayload =
    !isNonTextContent(rawContent) && iconPrefix
      ? { type: 'text', text: `${iconPrefix}${node.text}`.trim() }
      : rawContent;
  const rawTone = nodeStickyPlugin?.colorTone;
  const colorTone: StickyTone =
    rawTone && (STICKY_TONES_ORDER.includes(rawTone as StickyTone) || rawTone === 'auto')
      ? rawTone
      : isFrameless
        ? 'auto'
        : inferStickyToneFromBranchColor(node.style.branchColor);

  const treeVisibleIds = treeVisibleIdsInput ?? getTreeVisibleNodeIds(doc);
  const anchorNodeId =
    node.projection?.anchorNodeId && doc.nodes[node.projection.anchorNodeId]
      ? node.projection.anchorNodeId
      : findNearestMapNodeId(doc, [node.geometry], treeVisibleIds);
  const anchor = doc.nodes[anchorNodeId];
  const offsetX =
    node.projection?.anchorNodeId === anchorNodeId
      ? node.projection.offsetX
      : anchor
        ? Math.round((node.geometry.x - anchor.geometry.x) * 10) / 10
        : node.geometry.x;
  const offsetY =
    node.projection?.anchorNodeId === anchorNodeId
      ? node.projection.offsetY
      : anchor
        ? Math.round((node.geometry.y - anchor.geometry.y) * 10) / 10
        : node.geometry.y;

  return {
    id: node.id,
    variant: isFrameless ? 'free-node' : 'note',
    content,
    ...(node.fallbackRepresentation
      ? { fallbackRepresentation: node.fallbackRepresentation }
      : {}),
    colorTone,
    anchorNodeId,
    offsetX,
    offsetY,
    fallbackWorldX: node.geometry.x,
    fallbackWorldY: node.geometry.y,
    tiltDeg: isFrameless ? 0 : (node.geometry.rotation ?? 0),
    createdAt: nodeStickyPlugin?.createdAt ?? doc.meta.createdAt,
  };
}

export function getStickyDocData(doc: MapDocument): StickyClustersDocData {
  const raw = doc.pluginData?.[STICKY_CLUSTERS_NAMESPACE] as
    | Partial<StickyClustersDocData>
    | undefined;
  const notes: Record<string, StickyLeaflet> = {};
  const treeVisibleIds = getTreeVisibleNodeIds(doc);

  for (const freeId of getFreeRootIds(doc)) {
    const node = doc.nodes[freeId];
    if (!node) continue;
    notes[freeId] = projectFreeMindNodeToStickyLeaflet(doc, node, treeVisibleIds);
  }

  // Обратная совместимость на случай сырого немигрированного объекта документа
  if (raw?.notes) {
    for (const [legacyId, legacyNote] of Object.entries(raw.notes)) {
      if (!notes[legacyId] && !doc.nodes[legacyId] && legacyNote) {
        notes[legacyId] = legacyNote;
      }
    }
  }

  return {
    quickDropMode: Boolean(raw?.quickDropMode),
    clusterGapThreshold:
      typeof raw?.clusterGapThreshold === 'number' && raw.clusterGapThreshold > 16
        ? raw.clusterGapThreshold
        : DEFAULT_CLUSTER_GAP_THRESHOLD,
    notes,
    clustersMeta: raw?.clustersMeta ?? {},
  };
}

export function computeDeterministicTilt(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const normalized = ((hash >>> 0) % 1000) / 1000;
  return Math.round((normalized * 3.6 - 1.8) * 10) / 10;
}

export function computeLeafletDimensionsForText(rawText: string): LeafletDimensions {
  const fontSize = 13;
  const lineHeight = 17.5;
  const fontFamily = 'Inter';
  const cleaned = rawText.trim() || 'Заметка…';

  const paragraphs = cleaned.split(/\r?\n/);
  const maxSingleLine = paragraphs.reduce(
    (acc, line) => Math.max(acc, estimateTextWidth(line || ' ', fontSize, fontFamily, false)),
    0,
  );

  const width = Math.max(114, Math.min(188, Math.ceil(maxSingleLine + 30)));
  const innerWidth = Math.max(84, width - 26);
  const allLines = wrapTextToLines(cleaned, innerWidth, fontSize, fontFamily, false);

  const maxLines = 5;
  let lines = allLines.slice(0, maxLines);
  if (allLines.length > maxLines) {
    const last = lines[maxLines - 1] ?? '';
    lines = [...lines.slice(0, maxLines - 1), last.length > 2 ? `${last.slice(0, -1)}…` : `${last}…`];
  }

  const height = Math.max(44, Math.ceil(lines.length * lineHeight + 20));
  return {
    width,
    height,
    fontSize,
    lineHeight,
    lines,
  };
}

export function computeLeafletDimensions(
  noteOrText:
    | string
    | (Pick<StickyLeaflet, 'content' | 'fallbackRepresentation' | 'text'> & { id?: string }),
  doc?: MapDocument,
): LeafletDimensions {
  if (typeof noteOrText === 'string') {
    return computeLeafletDimensionsForText(noteOrText);
  }
  if (doc && noteOrText.id && doc.nodes[noteOrText.id]) {
    const liveNode = doc.nodes[noteOrText.id]!;
    const boxDims = computeBoxDimensions(liveNode, doc);
    const content = getStickyLeafletContent(noteOrText);
    if (!isNonTextContent(content)) {
      const textDims = computeLeafletDimensionsForText(
        content.type === 'text' ? content.text : '',
      );
      return {
        ...textDims,
        width: boxDims.width,
        height: boxDims.height,
      };
    }
    return {
      width: boxDims.width,
      height: boxDims.height,
      fontSize: 13,
      lineHeight: 17.5,
      lines: [],
    };
  }
  const content = getStickyLeafletContent(noteOrText);
  if (!isNonTextContent(content)) {
    return computeLeafletDimensionsForText(content.type === 'text' ? content.text : '');
  }

  const fallbackDoc =
    doc ??
    ({
      schemaVersion: 1,
      id: '',
      meta: { title: '', createdAt: '', updatedAt: '' },
      settings: {
        backgroundColor: '#ffffff',
        palette: [],
        branchThickness: [16, 9, 5],
        levelFontSizes: [28, 20, 16, 14],
        gridVisible: true,
        controlPointsVisible: false,
        organicness: 0,
      },
      viewport: { x: 0, y: 0, zoom: 1 },
      rootIds: [],
      nodes: {},
      assets: {},
    } as MapDocument);

  const unit = measureNonTextContentUnit({
    doc: fallbackDoc,
    content,
    explicitFallback: noteOrText.fallbackRepresentation,
    surface: 'sticky-leaflet',
  });

  return {
    width: Math.max(44, Math.min(480, unit.width)),
    height: Math.max(38, Math.min(360, unit.height)),
    fontSize: 13,
    lineHeight: 17.5,
    lines: [],
  };
}

function distancePointToRect(
  px: number,
  py: number,
  cx: number,
  cy: number,
  w: number,
  h: number,
): number {
  const dx = Math.max(0, Math.abs(px - cx) - w / 2);
  const dy = Math.max(0, Math.abs(py - cy) - h / 2);
  return Math.hypot(dx, dy);
}

/**
 * Геометрическое расстояние от точки холста до тела узла или кривой его ветки.
 */
export function distancePointToMapNode(
  doc: MapDocument,
  node: MindNode,
  pt: Point,
  visibleSet: Set<string>,
): number {
  if (node.kind === 'central') {
    const dims = computeCentralDimensions(node);
    return distancePointToRect(pt.x, pt.y, node.geometry.x, node.geometry.y, dims.width, dims.height);
  }

  let best = Number.POSITIVE_INFINITY;

  if (node.kind === 'box') {
    const dims = computeBoxDimensions(node, doc);
    best = Math.min(
      best,
      distancePointToRect(pt.x, pt.y, node.geometry.x, node.geometry.y, dims.width, dims.height),
    );
  } else {
    const approxTextW = Math.min(
      200,
      Math.max(
        54,
        estimateTextWidth(
          node.text || ' ',
          node.style.fontSize,
          node.style.fontFamily,
          node.style.bold,
        ),
      ),
    );
    const dir =
      node.parentId && doc.nodes[node.parentId] && node.geometry.x < doc.nodes[node.parentId]!.geometry.x
        ? 1
        : -1;
    const labelCenterX = node.geometry.x + dir * (approxTextW * 0.42);
    const labelCenterY = node.geometry.y - node.style.fontSize * 0.55;
    best = Math.min(
      best,
      distancePointToRect(
        pt.x,
        pt.y,
        labelCenterX,
        labelCenterY,
        approxTextW,
        Math.max(24, node.style.fontSize * 1.45),
      ),
    );
  }

  if (node.parentId && visibleSet.has(node.parentId)) {
    const parent = doc.nodes[node.parentId];
    if (parent) {
      const curve = computeBranchCurve(
        node,
        parent,
        doc.settings.organicness,
        doc.settings.branchSteepness,
      );
      const samples = [0.18, 0.32, 0.46, 0.6, 0.74, 0.88, 1.0];
      for (const t of samples) {
        const p = evalCubic(curve, t);
        const d = Math.hypot(pt.x - p.x, pt.y - p.y);
        if (d < best) best = d;
      }
    }
  } else {
    best = Math.min(best, Math.hypot(pt.x - node.geometry.x, pt.y - node.geometry.y));
  }

  return best;
}

/**
 * Выбирает единый ближайший видимый узел/ветку карты для группы точек (кластера или одиночного листка).
 */
export function findNearestMapNodeId(
  doc: MapDocument,
  points: Point[],
  visibleIdsInput?: string[],
): string {
  const visibleIds = (visibleIdsInput ?? getTreeVisibleNodeIds(doc)).filter(
    (id) => !isFreeRootNode(doc, id),
  );
  const fallbackRoot = doc.rootIds[0] ?? Object.keys(doc.nodes)[0] ?? '';
  if (visibleIds.length === 0 || points.length === 0) {
    return fallbackRoot;
  }

  const visibleSet = new Set(visibleIds);
  const centroid: Point = {
    x: points.reduce((s, p) => s + p.x, 0) / points.length,
    y: points.reduce((s, p) => s + p.y, 0) / points.length,
  };

  let bestId = visibleIds[0]!;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const id of visibleIds) {
    const node = doc.nodes[id];
    if (!node) continue;
    const distCentroid = distancePointToMapNode(doc, node, centroid, visibleSet);
    let minMemberDist = distCentroid;
    if (points.length > 1) {
      for (const p of points) {
        const d = distancePointToMapNode(doc, node, p, visibleSet);
        if (d < minMemberDist) minMemberDist = d;
      }
    }
    const score = distCentroid * 0.65 + minMemberDist * 0.35;
    if (score < bestScore) {
      bestScore = score;
      bestId = id;
    }
  }

  return bestId;
}

/**
 * Определяет целевой узел карты при перетаскивании листка/кластера для превращения в ветку.
 */
export function findDropTargetMapNodeId(
  doc: MapDocument,
  dropPoint: Point,
  captureRadius = DROP_TARGET_CAPTURE_RADIUS,
): string | null {
  const visibleIds = getTreeVisibleNodeIds(doc);
  if (visibleIds.length === 0) return null;
  const visibleSet = new Set(visibleIds);

  let winnerId: string | null = null;
  let winnerDist = captureRadius;

  for (const id of visibleIds) {
    const node = doc.nodes[id];
    if (!node || node.locked) continue;
    const dist = distancePointToMapNode(doc, node, dropPoint, visibleSet);
    if (dist <= winnerDist) {
      if (dist < winnerDist || (dist === 0 && node.kind === 'central')) {
        winnerDist = dist;
        winnerId = id;
      }
    }
  }

  return winnerId;
}

export function rectGapBetweenLeaflets(
  a: Pick<ResolvedLeaflet, 'x' | 'y' | 'width' | 'height'>,
  b: Pick<ResolvedLeaflet, 'x' | 'y' | 'width' | 'height'>,
): number {
  const dx = Math.max(0, Math.abs(a.x - b.x) - (a.width + b.width) / 2);
  const dy = Math.max(0, Math.abs(a.y - b.y) - (a.height + b.height) / 2);
  return Math.hypot(dx, dy);
}

export function resolveLeafletRawWorldPoint(doc: MapDocument, note: StickyLeaflet): Point {
  const liveFreeNode = doc.nodes[note.id];
  if (liveFreeNode && isFreeRootNode(doc, note.id)) {
    return {
      x: liveFreeNode.geometry.x,
      y: liveFreeNode.geometry.y,
    };
  }
  const anchor = doc.nodes[note.anchorNodeId];
  if (anchor) {
    return {
      x: anchor.geometry.x + note.offsetX,
      y: anchor.geometry.y + note.offsetY,
    };
  }
  return {
    x: note.fallbackWorldX,
    y: note.fallbackWorldY,
  };
}

function findCollapsedVisibleAncestorId(
  doc: MapDocument,
  nodeId: string,
  visibleSet: Set<string>,
): string | null {
  if (!doc.nodes[nodeId]) return null;
  if (visibleSet.has(nodeId)) return null;

  let cur = doc.nodes[nodeId];
  let collapsedVisibleHost: string | null = null;
  const visited = new Set<string>();
  while (cur && cur.parentId && !visited.has(cur.id)) {
    visited.add(cur.id);
    const parent = doc.nodes[cur.parentId];
    if (!parent) break;
    if (visibleSet.has(parent.id) && parent.collapsed) {
      collapsedVisibleHost = parent.id;
      break;
    }
    cur = parent;
  }
  return collapsedVisibleHost;
}

function buildConnectedComponents(
  items: ResolvedLeaflet[],
  gapThreshold: number,
): Array<{ indices: number[]; edges: Array<[number, number]> }> {
  const n = items.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  const allPairs: Array<[number, number]> = [];

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (rectGapBetweenLeaflets(items[i]!, items[j]!) <= gapThreshold) {
        adj[i]!.push(j);
        adj[j]!.push(i);
        allPairs.push([i, j]);
      }
    }
  }

  const visited = new Uint8Array(n);
  const components: Array<{ indices: number[]; edges: Array<[number, number]> }> = [];

  for (let start = 0; start < n; start++) {
    if (visited[start]) continue;
    visited[start] = 1;
    const queue = [start];
    const compIndices: number[] = [];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      compIndices.push(cur);
      for (const nb of adj[cur]!) {
        if (!visited[nb]) {
          visited[nb] = 1;
          queue.push(nb);
        }
      }
    }
    compIndices.sort((a, b) => items[a]!.note.id.localeCompare(items[b]!.note.id));
    const localPos = new Map<number, number>();
    compIndices.forEach((globalIdx, localIdx) => localPos.set(globalIdx, localIdx));

    const compEdges: Array<[number, number]> = [];
    for (const [u, v] of allPairs) {
      const lu = localPos.get(u);
      const lv = localPos.get(v);
      if (lu !== undefined && lv !== undefined) {
        compEdges.push(lu < lv ? [lu, lv] : [lv, lu]);
      }
    }
    components.push({ indices: compIndices, edges: compEdges });
  }

  return components;
}

function matchExistingClusterMeta(
  memberIds: string[],
  existingMeta: Record<string, StickyClusterMeta>,
  claimedMetaIds: Set<string>,
): StickyClusterMeta | null {
  const memberSet = new Set(memberIds);
  let best: StickyClusterMeta | null = null;
  let bestOverlap = 0;

  for (const meta of Object.values(existingMeta)) {
    if (claimedMetaIds.has(meta.id)) continue;
    const prevIds = meta.memberIds ?? [];
    let overlap = 0;
    for (const pid of prevIds) {
      if (memberSet.has(pid)) overlap += 1;
    }
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      best = meta;
    }
  }

  return bestOverlap >= 1 ? best : null;
}

export function resolveStickyScene(
  doc: MapDocument,
  dragPreview?: StickyDragPreview | null,
  hidden?: ReadonlyMap<string, string>,
): ResolvedStickyScene {
  const data = getStickyDocData(doc);
  const allNotes = Object.values(data.notes);
  const totalNotesCount = allNotes.length;
  const visibleIds = getTreeVisibleNodeIds(doc);
  const visibleSet = new Set(visibleIds);

  if (totalNotesCount === 0) {
    return {
      quickDropMode: Boolean(data.quickDropMode),
      gapThreshold: data.clusterGapThreshold ?? DEFAULT_CLUSTER_GAP_THRESHOLD,
      leaflets: [],
      floatingClones: [],
      clusters: [],
      collapsedBadges: [],
      totalNotesCount: 0,
    };
  }

  const draggedSet = new Set(dragPreview?.noteIds ?? []);
  const isShiftClone = Boolean(dragPreview?.shiftClone);
  const isDroppingOnNode = Boolean(dragPreview?.dropTargetNodeId);

  const collapsedCounts = new Map<string, number>();
  const activeLeaflets: ResolvedLeaflet[] = [];
  const floatingClones: ResolvedLeaflet[] = [];

  for (const note of allNotes) {
    if (hidden?.has(note.id)) continue;
    const collapsedHost = findCollapsedVisibleAncestorId(doc, note.anchorNodeId, visibleSet);
    if (collapsedHost) {
      collapsedCounts.set(collapsedHost, (collapsedCounts.get(collapsedHost) ?? 0) + 1);
      continue;
    }

    const rawPos = resolveLeafletRawWorldPoint(doc, note);
    const content = getStickyLeafletContent(note);
    const dims = computeLeafletDimensions(note, doc);
    const effectiveAnchorId =
      doc.nodes[note.anchorNodeId] && visibleSet.has(note.anchorNodeId)
        ? note.anchorNodeId
        : findNearestMapNodeId(doc, [rawPos], visibleIds);

    const isDragged = draggedSet.has(note.id);

    if (isDragged && dragPreview) {
      if (isShiftClone) {
        activeLeaflets.push({
          note,
          content,
          x: rawPos.x,
          y: rawPos.y,
          ...dims,
          effectiveAnchorId,
        });
        floatingClones.push({
          note,
          content,
          x: rawPos.x + dragPreview.deltaX,
          y: rawPos.y + dragPreview.deltaY,
          ...dims,
          effectiveAnchorId,
          isGhostClone: true,
        });
      } else {
        activeLeaflets.push({
          note,
          content,
          x: rawPos.x + dragPreview.deltaX,
          y: rawPos.y + dragPreview.deltaY,
          ...dims,
          effectiveAnchorId,
        });
      }
    } else {
      activeLeaflets.push({
        note,
        content,
        x: rawPos.x,
        y: rawPos.y,
        ...dims,
        effectiveAnchorId,
      });
    }
  }

  const clusterCandidates = activeLeaflets.filter(
    (lf) => !(draggedSet.has(lf.note.id) && !isShiftClone && isDroppingOnNode),
  );

  const gapThreshold = data.clusterGapThreshold ?? DEFAULT_CLUSTER_GAP_THRESHOLD;
  const components = buildConnectedComponents(clusterCandidates, gapThreshold);
  const existingMeta = data.clustersMeta ?? {};
  const claimedMetaIds = new Set<string>();
  const clusters: ComputedStickyCluster[] = [];

  for (const comp of components) {
    if (comp.indices.length < 2) continue;
    const members = comp.indices.map((idx) => clusterCandidates[idx]!);
    const memberIds = members.map((m) => m.note.id);
    const matchedMeta = matchExistingClusterMeta(memberIds, existingMeta, claimedMetaIds);
    if (matchedMeta) {
      claimedMetaIds.add(matchedMeta.id);
    }

    const clusterId = matchedMeta?.id ?? `cluster-${memberIds[0]}`;
    const points = members.map((m) => ({ x: m.x, y: m.y }));
    const centroid = {
      x: points.reduce((s, p) => s + p.x, 0) / points.length,
      y: points.reduce((s, p) => s + p.y, 0) / points.length,
    };

    const isClusterMoving = members.some((m) => draggedSet.has(m.note.id));
    const storedAnchorId = matchedMeta?.anchorNodeId ?? members[0]!.note.anchorNodeId;
    const anchorNodeId =
      !isClusterMoving && storedAnchorId && doc.nodes[storedAnchorId] && visibleSet.has(storedAnchorId)
        ? storedAnchorId
        : findNearestMapNodeId(doc, points, visibleIds);

    const anchorColor = doc.nodes[anchorNodeId]?.style.branchColor ?? '#0284c7';

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const m of members) {
      minX = Math.min(minX, m.x - m.width / 2);
      minY = Math.min(minY, m.y - m.height / 2);
      maxX = Math.max(maxX, m.x + m.width / 2);
      maxY = Math.max(maxY, m.y + m.height / 2);
    }

    clusters.push({
      id: clusterId,
      title: matchedMeta?.title,
      anchorNodeId,
      anchorColor,
      memberIds,
      members,
      edges: comp.edges,
      centroid,
      bounds: { minX, minY, maxX, maxY },
    });
  }

  const collapsedBadges: CollapsedStickyBadge[] = Array.from(collapsedCounts.entries()).map(
    ([hostNodeId, hiddenCount]) => ({ hostNodeId, hiddenCount }),
  );

  return {
    quickDropMode: Boolean(data.quickDropMode),
    gapThreshold,
    leaflets: activeLeaflets,
    floatingClones,
    clusters,
    collapsedBadges,
    totalNotesCount,
  };
}

export function reconcileStickyClustersInDraft(draft: MapDocument): void {
  if (!draft.pluginData) {
    draft.pluginData = {};
  }
  let raw = draft.pluginData[STICKY_CLUSTERS_NAMESPACE] as
    | Partial<StickyClustersDocData>
    | undefined;
  if (!raw) {
    raw = {
      quickDropMode: false,
      clusterGapThreshold: DEFAULT_CLUSTER_GAP_THRESHOLD,
      clustersMeta: {},
    };
    draft.pluginData[STICKY_CLUSTERS_NAMESPACE] = raw;
  }
  // Единый источник истины — `draft.nodes`; дубликат `notes` в `pluginData` не храним
  delete (raw as { notes?: unknown }).notes;

  const freeIds = getFreeRootIds(draft);
  if (freeIds.length === 0) {
    raw.clustersMeta = {};
    return;
  }

  const visibleIds = getTreeVisibleNodeIds(draft);
  const visibleSet = new Set(visibleIds);
  const gapThreshold = raw.clusterGapThreshold ?? DEFAULT_CLUSTER_GAP_THRESHOLD;

  const activeItems: ResolvedLeaflet[] = [];
  for (const freeId of freeIds) {
    const node = draft.nodes[freeId];
    if (!node) continue;
    const note = projectFreeMindNodeToStickyLeaflet(draft, node, visibleIds);
    const collapsedHost = findCollapsedVisibleAncestorId(draft, note.anchorNodeId, visibleSet);
    if (collapsedHost) {
      continue;
    }
    const dims = computeLeafletDimensions(note, draft);
    activeItems.push({
      note,
      content: note.content,
      x: node.geometry.x,
      y: node.geometry.y,
      ...dims,
      effectiveAnchorId: note.anchorNodeId,
    });
  }

  const components = buildConnectedComponents(activeItems, gapThreshold);
  const prevMeta = raw.clustersMeta ?? {};
  const claimedMetaIds = new Set<string>();
  const nextMeta: Record<string, StickyClusterMeta> = {};

  const freeIdSet = new Set(freeIds);
  const activeNoteIdSet = new Set(activeItems.map((it) => it.note.id));
  for (const [cid, meta] of Object.entries(prevMeta)) {
    const existingHiddenMembers = (meta.memberIds ?? []).filter(
      (id) => freeIdSet.has(id) && !activeNoteIdSet.has(id),
    );
    if (existingHiddenMembers.length >= 2) {
      nextMeta[cid] = {
        ...meta,
        memberIds: existingHiddenMembers,
      };
      claimedMetaIds.add(cid);
    }
  }

  for (const comp of components) {
    const members = comp.indices.map((idx) => activeItems[idx]!);
    const points = members.map((m) => ({ x: m.x, y: m.y }));
    const winnerAnchorId = findNearestMapNodeId(draft, points, visibleIds);
    const anchorNode = draft.nodes[winnerAnchorId];

    for (const m of members) {
      const targetNode = draft.nodes[m.note.id];
      if (!targetNode || !anchorNode) continue;
      targetNode.projection = {
        anchorNodeId: winnerAnchorId,
        offsetX: Math.round((targetNode.geometry.x - anchorNode.geometry.x) * 10) / 10,
        offsetY: Math.round((targetNode.geometry.y - anchorNode.geometry.y) * 10) / 10,
      };
    }

    if (members.length >= 2) {
      const memberIds = members.map((m) => m.note.id);
      const matched = matchExistingClusterMeta(memberIds, prevMeta, claimedMetaIds);
      const clusterId = matched?.id ?? `cluster-${memberIds[0]}`;
      if (matched) claimedMetaIds.add(matched.id);

      nextMeta[clusterId] = {
        id: clusterId,
        title: matched?.title,
        anchorNodeId: winnerAnchorId,
        memberIds,
      };
    }
  }

  raw.clustersMeta = nextMeta;
}
