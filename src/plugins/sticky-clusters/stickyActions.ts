// SPDX-License-Identifier: Apache-2.0

import {
  computeBoxDimensions,
  computeCentralDimensions,
} from '../../core/geometry/textLayout';
import {
  type ContentPayload,
  type FallbackRepresentation,
  isNonTextContent,
  resolveFallbackRepresentation,
  resolveTextMirror,
} from '../../core/model/content';
import {
  type EntityIdHint,
  getSubtreeIds,
  getTreeVisibleNodeIds,
  inferFreeNodePresentation,
  isFreeRootNode,
} from '../../core/model/document';
import type { AssetMeta, MapDocument, NodeKind, Point } from '../../core/model/types';
import type { EditorController } from '../../core/store/editorStore';
import {
  DEFAULT_CLUSTER_GAP_THRESHOLD,
  type FreeCanvasItemVariant,
  STICKY_CLUSTERS_NAMESPACE,
  type StickyClustersDocData,
  type StickyTone,
  computeLeafletDimensions,
  distancePointToMapNode,
  getStickyDocData,
  getStickyLeafletContent,
  inferStickyToneFromBranchColor,
  reconcileStickyClustersInDraft,
  rectGapBetweenLeaflets,
  resolveLeafletRawWorldPoint,
  resolveStickyScene,
} from './stickyModel';
import {
  selectStickyNote,
  stickyUiStore,
  stopEditingSticky,
} from './stickyUiStore';

export { inferStickyToneFromBranchColor } from './stickyModel';

function clonePlainJson<T>(value: T): T {
  if (value === undefined || value === null || typeof value !== 'object') {
    return value;
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function ensureMutableStickyMeta(draft: MapDocument): Partial<StickyClustersDocData> {
  if (!draft.pluginData) {
    draft.pluginData = {};
  }
  let existing = draft.pluginData[STICKY_CLUSTERS_NAMESPACE] as
    | Partial<StickyClustersDocData>
    | undefined;
  if (!existing) {
    existing = {
      quickDropMode: false,
      clusterGapThreshold: DEFAULT_CLUSTER_GAP_THRESHOLD,
      clustersMeta: {},
    };
    draft.pluginData[STICKY_CLUSTERS_NAMESPACE] = existing;
  } else if (!existing.clustersMeta) {
    existing.clustersMeta = {};
  }
  delete (existing as { notes?: unknown }).notes;
  return existing;
}

export function toggleStickyQuickDropMode(editor: EditorController, forceValue?: boolean): boolean {
  const current = getStickyDocData(editor.store.state.doc).quickDropMode;
  const next = forceValue ?? !current;
  editor.setDocPluginData(STICKY_CLUSTERS_NAMESPACE, { quickDropMode: next });
  return next;
}

export function createStickyLeaflet(
  editor: EditorController,
  params: {
    worldPos: Point;
    variant?: FreeCanvasItemVariant;
    text?: string;
    content?: ContentPayload;
    fallbackRepresentation?: FallbackRepresentation;
    assetMetas?: AssetMeta[];
    colorTone?: StickyTone;
    startEdit?: boolean;
    idHint?: EntityIdHint;
  },
): string {
  const payload: ContentPayload = params.content
    ? clonePlainJson(params.content)
    : { type: 'text', text: params.text ?? '' };
  const isRich = isNonTextContent(payload);
  const resolvedVariant: FreeCanvasItemVariant =
    params.variant ?? (isRich ? 'free-node' : 'note');
  const isFreeNode = resolvedVariant === 'free-node';
  const presentation = isFreeNode
    ? inferFreeNodePresentation(payload, params.fallbackRepresentation, false)
    : 'sticky-note';
  const explicitTone = params.colorTone;
  const shouldEdit = (params.startEdit ?? !isRich) && !isRich;
  const label = isFreeNode ? 'Добавление свободного узла' : 'Добавление заметки-листка';

  const mergedTraits = Array.from(
    new Set(['free', ...(params.idHint?.traits ?? [])]),
  );

  editor.beginTransaction(label);
  const createdId =
    editor.addFreeNode({
      position: params.worldPos,
      text: payload.type === 'text' ? payload.text : undefined,
      content: payload,
      fallbackRepresentation: params.fallbackRepresentation,
      presentation,
      colorTone: explicitTone ?? (isFreeNode ? 'auto' : undefined),
      assetMetas: params.assetMetas,
      idHint: {
        pluginId: STICKY_CLUSTERS_NAMESPACE,
        origin: 'manual',
        contentType: payload.type,
        ...params.idHint,
        entity: 'node',
        traits: mergedTraits,
      },
      startEdit: shouldEdit,
      inTransaction: true,
    }) ?? '';

  if (createdId) {
    editor.applyDocMutation(
      label,
      (draft) => {
        const node = draft.nodes[createdId];
        if (node) {
          const prevMeta =
            (node.pluginData?.[STICKY_CLUSTERS_NAMESPACE] as Record<string, unknown> | undefined) ??
            {};
          node.pluginData = {
            ...(node.pluginData ?? {}),
            [STICKY_CLUSTERS_NAMESPACE]: {
              ...prevMeta,
              ...(explicitTone !== undefined ? { colorTone: explicitTone } : {}),
              createdAt: new Date().toISOString(),
            },
          };
        }
        reconcileStickyClustersInDraft(draft);
      },
      { inTransaction: true },
    );
  }
  editor.commitTransaction(label);
  if (createdId) {
    editor.ensureNodeVisible(createdId, { requireMountedCanvas: true });
  }

  stopEditingSticky();
  selectStickyNote(null);
  return createdId;
}

/**
 * Создаёт на свободном месте холста нетекстовый «Свободный узел»
 * (изображение / видеокадр как есть без рамки стикера, либо векторный глиф для звука, видео без кадра, zip-архива и др.).
 */
export function createFreeCanvasNode(
  editor: EditorController,
  params: {
    worldPos: Point;
    content: ContentPayload;
    fallbackRepresentation?: FallbackRepresentation;
    assetMetas?: AssetMeta[];
    colorTone?: StickyTone;
    idHint?: EntityIdHint;
  },
): string {
  return createStickyLeaflet(editor, {
    ...params,
    variant: 'free-node',
    startEdit: false,
  });
}

/**
 * Возвращает активный выбранный свободный узел (или группу свободных узлов),
 * если на холсте не выбран узел дерева карты.
 */
export function getActiveSelectedStickyNoteIds(
  doc: MapDocument,
  selectedNodeId: string | null,
  selectedNodeIds?: string[],
): { primaryNoteId: string; selectedNoteIds: string[] } | null {
  if (selectedNodeId && doc.nodes[selectedNodeId]) {
    if (!isFreeRootNode(doc, selectedNodeId)) {
      return null;
    }
    const freeGroup = (selectedNodeIds ?? [selectedNodeId]).filter((id) =>
      isFreeRootNode(doc, id),
    );
    return {
      primaryNoteId: selectedNodeId,
      selectedNoteIds: freeGroup.length > 0 ? freeGroup : [selectedNodeId],
    };
  }

  const ui = stickyUiStore.state;
  if (ui.editingNoteId || ui.editingClusterId) {
    return null;
  }
  const validIds = ui.selectedNoteIds.filter((id) => isFreeRootNode(doc, id));
  if (validIds.length === 0) {
    if (ui.selectedNoteId && isFreeRootNode(doc, ui.selectedNoteId)) {
      return { primaryNoteId: ui.selectedNoteId, selectedNoteIds: [ui.selectedNoteId] };
    }
    return null;
  }
  const primary =
    ui.selectedNoteId && validIds.includes(ui.selectedNoteId)
      ? ui.selectedNoteId
      : validIds[validIds.length - 1]!;
  return { primaryNoteId: primary, selectedNoteIds: validIds };
}

/**
 * Находит ближайшее свободное место рядом с выбранным свободным узлом (или его кластером)
 * без перекрытия существующих свободных узлов и ветвей дерева карты, гарантируя попадание
 * нового узла в радиус связности кластера.
 */
export function findNearestClusterAdjacentSpot(
  doc: MapDocument,
  primaryNoteId: string,
  incomingSpec: {
    content?: ContentPayload;
    fallbackRepresentation?: FallbackRepresentation;
    text?: string;
  } = {},
  extraSelectedNoteIds: string[] = [],
): { worldPos: Point; colorTone: StickyTone } | null {
  const data = getStickyDocData(doc);
  const refNote = data.notes[primaryNoteId];
  if (!refNote) return null;

  const scene = resolveStickyScene(doc, null);
  const gapThreshold = scene.gapThreshold;
  const primaryLeaflet =
    scene.leaflets.find((lf) => lf.note.id === primaryNoteId) ??
    (() => {
      const p = resolveLeafletRawWorldPoint(doc, refNote);
      const d = computeLeafletDimensions(refNote, doc);
      return {
        note: refNote,
        content: getStickyLeafletContent(refNote),
        effectiveAnchorId: refNote.anchorNodeId,
        x: p.x,
        y: p.y,
        width: d.width,
        height: d.height,
        lines: d.lines,
        fontSize: d.fontSize,
        lineHeight: d.lineHeight,
      };
    })();

  const hostCluster = scene.clusters.find((c) => c.memberIds.includes(primaryNoteId));
  const seedIds = new Set<string>([
    primaryNoteId,
    ...extraSelectedNoteIds,
    ...(hostCluster?.memberIds ?? []),
  ]);
  const clusterMembers = [
    primaryLeaflet,
    ...scene.leaflets.filter((lf) => lf.note.id !== primaryNoteId && seedIds.has(lf.note.id)),
  ];

  const incomingContent: ContentPayload = incomingSpec.content ?? {
    type: 'text',
    text: incomingSpec.text ?? '',
  };
  const newDims = computeLeafletDimensions(
    {
      content: incomingContent,
      fallbackRepresentation: incomingSpec.fallbackRepresentation,
      text: incomingSpec.text,
    },
    doc,
  );

  const visibleTreeIds = getTreeVisibleNodeIds(doc);
  const visibleTreeSet = new Set(visibleTreeIds);
  const mapNodeObstacles: Array<{ x: number; y: number; width: number; height: number }> = [];
  for (const nid of visibleTreeIds) {
    const n = doc.nodes[nid];
    if (!n) continue;
    if (n.kind === 'central') {
      const d = computeCentralDimensions(n);
      mapNodeObstacles.push({
        x: n.geometry.x,
        y: n.geometry.y,
        width: d.width + 16,
        height: d.height + 16,
      });
    } else if (n.kind === 'box') {
      const d = computeBoxDimensions(n, doc);
      mapNodeObstacles.push({
        x: n.geometry.x,
        y: n.geometry.y,
        width: d.width + 12,
        height: d.height + 12,
      });
    }
  }

  const targetEdgeGapX = Math.min(20, Math.max(12, Math.round(gapThreshold * 0.22)));
  const targetEdgeGapY = Math.min(18, Math.max(12, Math.round(gapThreshold * 0.2)));
  const maxClusterLinkGap = Math.max(28, gapThreshold - 10);

  const candidates: Array<{ x: number; y: number; dirBias: number }> = [];
  for (const member of clusterMembers) {
    const stepX = (member.width + newDims.width) * 0.5 + targetEdgeGapX;
    const stepY = (member.height + newDims.height) * 0.5 + targetEdgeGapY;
    const alignTopShift = (newDims.height - member.height) * 0.5;
    const alignLeftShift = (newDims.width - member.width) * 0.5;

    candidates.push(
      { x: member.x + stepX, y: member.y, dirBias: 0 },
      { x: member.x, y: member.y + stepY, dirBias: 4 },
      { x: member.x - stepX, y: member.y, dirBias: 8 },
      { x: member.x, y: member.y - stepY, dirBias: 10 },
      { x: member.x + stepX, y: member.y + alignTopShift, dirBias: 2 },
      { x: member.x + alignLeftShift, y: member.y + stepY, dirBias: 6 },
      { x: member.x - stepX, y: member.y + alignTopShift, dirBias: 9 },
      { x: member.x + alignLeftShift, y: member.y - stepY, dirBias: 11 },
      { x: member.x + stepX - 4, y: member.y + stepY - 4, dirBias: 14 },
      { x: member.x + stepX - 4, y: member.y - stepY + 4, dirBias: 16 },
      { x: member.x - stepX + 4, y: member.y + stepY - 4, dirBias: 18 },
      { x: member.x - stepX + 4, y: member.y - stepY + 4, dirBias: 20 },
    );
  }

  let bestPos: Point | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const cand of candidates) {
    const candRect = {
      x: cand.x,
      y: cand.y,
      width: newDims.width,
      height: newDims.height,
    };

    let minGapToAnyNote = Number.POSITIVE_INFINITY;
    for (const existing of scene.leaflets) {
      const g = rectGapBetweenLeaflets(candRect, existing);
      if (g < minGapToAnyNote) minGapToAnyNote = g;
      if (minGapToAnyNote < 10) break;
    }
    if (minGapToAnyNote < 10) continue;

    let minGapToCluster = Number.POSITIVE_INFINITY;
    for (const member of clusterMembers) {
      const g = rectGapBetweenLeaflets(candRect, member);
      if (g < minGapToCluster) minGapToCluster = g;
    }
    if (minGapToCluster > maxClusterLinkGap) continue;

    let overlapsMapNode = false;
    for (const obs of mapNodeObstacles) {
      if (rectGapBetweenLeaflets(candRect, obs) < 14) {
        overlapsMapNode = true;
        break;
      }
    }
    if (!overlapsMapNode) {
      const organicClearance = Math.max(newDims.width, newDims.height) * 0.36 + 12;
      for (const nid of visibleTreeIds) {
        const n = doc.nodes[nid];
        if (!n || n.kind !== 'organic') continue;
        if (distancePointToMapNode(doc, n, cand, visibleTreeSet) < organicClearance) {
          overlapsMapNode = true;
          break;
        }
      }
    }

    const edgeGapToPrimary = rectGapBetweenLeaflets(candRect, primaryLeaflet);
    const centerDistToPrimary = Math.hypot(cand.x - primaryLeaflet.x, cand.y - primaryLeaflet.y);
    const mapPenalty = overlapsMapNode ? 25_000 : 0;
    const score = mapPenalty + edgeGapToPrimary * 2.2 + centerDistToPrimary * 0.45 + cand.dirBias;

    if (score < bestScore) {
      bestScore = score;
      bestPos = {
        x: Math.round(cand.x * 10) / 10,
        y: Math.round(cand.y * 10) / 10,
      };
    }
  }

  if (!bestPos) {
    const lastMember = clusterMembers[clusterMembers.length - 1]!;
    bestPos = {
      x:
        Math.round(
          (lastMember.x + (lastMember.width + newDims.width) * 0.5 + targetEdgeGapX) * 10,
        ) / 10,
      y: Math.round(lastMember.y * 10) / 10,
    };
  }

  return {
    worldPos: bestPos,
    colorTone: refNote.colorTone ?? 'amber',
  };
}

/**
 * Серийный брейншторм (Tab): создаёт следующий листок рядом в том же кластере
 * без перекрытия уже существующих карточек и узлов карты.
 */
export function spawnAdjacentClusterLeaflet(
  editor: EditorController,
  referenceNoteId: string,
): string | null {
  const doc = editor.store.state.doc;
  const spot = findNearestClusterAdjacentSpot(doc, referenceNoteId, { text: '' });
  if (!spot) return null;

  return createStickyLeaflet(editor, {
    worldPos: spot.worldPos,
    colorTone: spot.colorTone,
    startEdit: true,
  });
}

export function updateStickyLeafletContent(
  editor: EditorController,
  noteId: string,
  content: ContentPayload,
  options?: {
    fallbackRepresentation?: FallbackRepresentation;
    assetMetas?: AssetMeta[];
  },
): void {
  editor.applyDocMutation('Обновление контента свободного узла', (draft) => {
    for (const meta of options?.assetMetas ?? []) {
      draft.assets[meta.id] = meta;
    }
    const node = draft.nodes[noteId];
    if (!node || node.locked) return;
    node.content = clonePlainJson(content);
    node.fallbackRepresentation = options?.fallbackRepresentation
      ? clonePlainJson(options.fallbackRepresentation)
      : undefined;
    node.text = resolveTextMirror(content, options?.fallbackRepresentation);
    const isRich = isNonTextContent(content);
    node.presentation = inferFreeNodePresentation(
      content,
      options?.fallbackRepresentation,
      node.presentation === 'sticky-note' || !isRich,
    );
    if (!node.geometry.userSized && node.kind === 'box') {
      node.geometry.width = undefined;
      node.geometry.height = undefined;
      const dims = computeBoxDimensions(node, draft);
      node.geometry.width = dims.width;
      node.geometry.height = dims.height;
    }
    reconcileStickyClustersInDraft(draft);
  });
}

export function updateStickyLeafletText(
  editor: EditorController,
  noteId: string,
  text: string,
  options?: { deleteIfEmpty?: boolean },
): void {
  const cleaned = text.replace(/\r\n/g, '\n').trim();
  const currentDoc = editor.store.state.doc;
  const existingNode = currentDoc.nodes[noteId];
  if (!existingNode) return;

  const isRich = isNonTextContent(existingNode.content);
  if (!cleaned && options?.deleteIfEmpty && !isRich) {
    deleteStickyLeaflets(editor, [noteId]);
    return;
  }

  editor.applyDocMutation('Текст заметки-листка', (draft) => {
    const node = draft.nodes[noteId];
    if (!node || node.locked) return;
    if (isNonTextContent(node.content)) {
      const baseFb =
        node.fallbackRepresentation ?? resolveFallbackRepresentation(node.content!);
      node.fallbackRepresentation = {
        ...clonePlainJson(baseFb),
        text: cleaned.length > 0 ? cleaned : undefined,
      };
      node.text = cleaned;
    } else {
      const nextText = cleaned || node.text;
      node.text = nextText;
      node.content = { type: 'text', text: nextText };
    }
    if (!node.geometry.userSized && node.kind === 'box') {
      node.geometry.width = undefined;
      node.geometry.height = undefined;
      const dims = computeBoxDimensions(node, draft);
      node.geometry.width = dims.width;
      node.geometry.height = dims.height;
    }
    reconcileStickyClustersInDraft(draft);
  });
}

export function setStickyLeafletTone(
  editor: EditorController,
  noteIds: string[],
  tone: StickyTone,
): void {
  if (noteIds.length === 0) return;
  editor.setFreeNodesTone(noteIds, tone);
}

export function setStickyClusterTitle(
  editor: EditorController,
  clusterId: string,
  title: string,
): void {
  const cleaned = title.trim();
  editor.applyDocMutation('Название кластера заметок', (draft) => {
    const store = ensureMutableStickyMeta(draft);
    reconcileStickyClustersInDraft(draft);
    const meta = store.clustersMeta?.[clusterId];
    if (!meta) return;
    meta.title = cleaned || undefined;
  });
}

export function deleteStickyLeaflets(editor: EditorController, noteIds: string[]): void {
  if (noteIds.length === 0) return;
  editor.deleteNodes(noteIds);
  stopEditingSticky();
  selectStickyNote(null);
}

/**
 * Перемещение или клонирование (с зажатым Shift) одного свободного узла либо целого кластера по холсту.
 */
export function moveOrCloneStickyLeaflets(
  editor: EditorController,
  params: {
    noteIds: string[];
    deltaX: number;
    deltaY: number;
    clone: boolean;
  },
): string[] {
  const { noteIds, deltaX, deltaY, clone } = params;
  if (noteIds.length === 0 || (Math.abs(deltaX) < 0.5 && Math.abs(deltaY) < 0.5)) {
    return [];
  }

  const label = clone
    ? noteIds.length > 1
      ? 'Клонирование кластера заметок'
      : 'Клонирование заметки-листка'
    : noteIds.length > 1
      ? 'Перемещение кластера заметок'
      : 'Перемещение заметки-листка';

  editor.beginTransaction(label);
  let resultIds: string[] = [];
  if (clone) {
    resultIds = editor.cloneFreeNodesByOffset(noteIds, deltaX, deltaY, {
      pluginId: STICKY_CLUSTERS_NAMESPACE,
      inTransaction: true,
    });
  } else {
    editor.moveNodesBy(noteIds, deltaX, deltaY, true);
    resultIds = [...noteIds];
  }
  editor.applyDocMutation(
    label,
    (draft) => {
      reconcileStickyClustersInDraft(draft);
    },
    { inTransaction: true },
  );
  editor.commitTransaction(label);

  return resultIds;
}

/**
 * Присоединяет свободный узел (или целый кластер) к целевой ветви карты с сохранением ID (при `clone: false`),
 * вложений, связей и визуального представления (или клонирует при `clone: true`).
 */
export function crystallizeStickyLeafletsToBranch(
  editor: EditorController,
  params: {
    noteIds: string[];
    targetNodeId: string;
    clone: boolean;
    clusterTitle?: string;
    branchKind?: Exclude<NodeKind, 'central'>;
    keepWorldPosition?: boolean;
  },
): string[] {
  const {
    noteIds,
    targetNodeId,
    clone,
    clusterTitle,
    keepWorldPosition = false,
  } = params;
  if (noteIds.length === 0) return [];
  const docSnapshot = editor.store.state.doc;
  if (!docSnapshot.nodes[targetNodeId] || docSnapshot.nodes[targetNodeId]!.locked) {
    return [];
  }

  const label =
    noteIds.length > 1
      ? clone
        ? 'Клонирование кластера заметок в ветку'
        : 'Присоединение кластера заметок к ветке'
      : clone
        ? 'Клонирование заметки-листка в ветку'
        : 'Присоединение свободного узла к ветке';

  editor.beginTransaction(label);
  const createdOrAttachedIds = editor.attachFreeNodesToParent(noteIds, targetNodeId, {
    clone,
    groupTitle: clusterTitle,
    keepWorldPosition,
    pluginId: STICKY_CLUSTERS_NAMESPACE,
    inTransaction: true,
  });
  editor.applyDocMutation(
    label,
    (draft) => {
      reconcileStickyClustersInDraft(draft);
    },
    { inTransaction: true },
  );
  editor.commitTransaction(label);
  if (createdOrAttachedIds[0]) {
    editor.ensureNodeVisible(createdOrAttachedIds[0], { requireMountedCanvas: true });
  }

  stopEditingSticky();
  if (!clone) {
    selectStickyNote(null);
  }
  return createdOrAttachedIds;
}

export function canDemoteBranchesToStickyLeaflets(
  doc: MapDocument,
  nodeIds: string[],
): boolean {
  if (nodeIds.length === 0) return false;
  return nodeIds.every((id) => {
    const node = doc.nodes[id];
    return Boolean(node && !node.locked && node.kind !== 'central' && node.parentId !== null);
  });
}

/**
 * Отсоединяет ветви дерева (включая ветви с дочерними поддеревьями) в свободные узлы холста
 * с полным сохранением ID, вложений, поддеревьев и перекрёстных связей (`Relationship`).
 */
export function demoteLeafBranchesToStickyLeaflets(
  editor: EditorController,
  params: {
    items: Array<{ nodeId: string; worldPoint: Point }>;
    inTransaction?: boolean;
  },
): string[] {
  const { items, inTransaction = false } = params;
  if (items.length === 0) return [];
  const docSnapshot = editor.store.state.doc;
  const uniqueIds = Array.from(new Set(items.map((it) => it.nodeId)));
  if (!canDemoteBranchesToStickyLeaflets(docSnapshot, uniqueIds)) {
    return [];
  }

  const label =
    uniqueIds.length > 1
      ? 'Отделение веток в свободные узлы'
      : 'Отделение ветки в свободный узел';

  if (!inTransaction) {
    editor.beginTransaction(label);
  }

  editor.applyDocMutation(
    label,
    (draft) => {
      for (const item of items) {
        const node = draft.nodes[item.nodeId];
        if (!node || node.locked || node.kind === 'central' || node.parentId === null) {
          continue;
        }
        const dx = Math.round((item.worldPoint.x - node.geometry.x) * 10) / 10;
        const dy = Math.round((item.worldPoint.y - node.geometry.y) * 10) / 10;
        if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1) {
          for (const sid of getSubtreeIds(draft, item.nodeId, true)) {
            const sub = draft.nodes[sid];
            if (!sub || sub.locked) continue;
            sub.geometry.x = Math.round((sub.geometry.x + dx) * 10) / 10;
            sub.geometry.y = Math.round((sub.geometry.y + dy) * 10) / 10;
          }
        }
      }
    },
    { inTransaction: true },
  );

  const detachedIds = editor.detachNodesToFreeSpace(uniqueIds, {
    preferStickyNoteForPlainText: true,
    inTransaction: true,
  });

  editor.applyDocMutation(
    label,
    (draft) => {
      for (const id of detachedIds) {
        const node = draft.nodes[id];
        if (!node) continue;
        const inferredTone = inferStickyToneFromBranchColor(node.style.branchColor);
        const prevMeta =
          (node.pluginData?.[STICKY_CLUSTERS_NAMESPACE] as Record<string, unknown> | undefined) ??
          {};
        node.pluginData = {
          ...(node.pluginData ?? {}),
          [STICKY_CLUSTERS_NAMESPACE]: {
            ...prevMeta,
            colorTone: prevMeta.colorTone ?? inferredTone,
          },
        };
      }
      reconcileStickyClustersInDraft(draft);
    },
    { inTransaction: true },
  );

  if (!inTransaction) {
    editor.commitTransaction(label);
  }

  stopEditingSticky();
  selectStickyNote(null);
  return detachedIds;
}
