// SPDX-License-Identifier: Apache-2.0

import {
  adjustOrganicBranchLengthForText,
  computeBoxDimensions,
} from '../../core/geometry/textLayout';
import {
  computeNewChildPlacement,
  resolveTreeOverlapsFromNode,
} from '../../core/layout/smartLayout';
import {
  type ContentPayload,
  type FallbackRepresentation,
  getNodeContent,
  isNonTextContent,
  resolveFallbackRepresentation,
} from '../../core/model/content';
import { type EntityIdHint, createChildNode, createId } from '../../core/model/document';
import type { AssetMeta, MapDocument, NodeKind, Point } from '../../core/model/types';
import type { EditorController } from '../../core/store/editorStore';
import {
  DEFAULT_CLUSTER_GAP_THRESHOLD,
  STICKY_CLUSTERS_NAMESPACE,
  type StickyClustersDocData,
  type StickyLeaflet,
  type StickyTone,
  computeDeterministicTilt,
  computeLeafletDimensions,
  findNearestMapNodeId,
  getStickyDocData,
  getStickyLeafletContent,
  getStickyLeafletPlainText,
  reconcileStickyClustersInDraft,
  rectGapBetweenLeaflets,
  resolveLeafletRawWorldPoint,
} from './stickyModel';
import {
  selectStickyNote,
  startEditingStickyNote,
  stopEditingSticky,
} from './stickyUiStore';

function clonePlainJson<T>(value: T): T {
  if (value === undefined || value === null || typeof value !== 'object') {
    return value;
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function ensureMutableStickyData(draft: MapDocument): StickyClustersDocData {
  if (!draft.pluginData) {
    draft.pluginData = {};
  }
  let existing = draft.pluginData[STICKY_CLUSTERS_NAMESPACE] as StickyClustersDocData | undefined;
  if (!existing) {
    existing = {
      quickDropMode: false,
      clusterGapThreshold: DEFAULT_CLUSTER_GAP_THRESHOLD,
      notes: {},
      clustersMeta: {},
    };
    draft.pluginData[STICKY_CLUSTERS_NAMESPACE] = existing;
  } else {
    if (!existing.notes) existing.notes = {};
    if (!existing.clustersMeta) existing.clustersMeta = {};
  }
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
  const noteId = createId({
    entity: 'note',
    pluginId: STICKY_CLUSTERS_NAMESPACE,
    origin: 'manual',
    contentType: payload.type,
    ...params.idHint,
  });

  editor.applyDocMutation('Добавление заметки-листка', (draft) => {
    for (const meta of params.assetMetas ?? []) {
      draft.assets[meta.id] = meta;
    }
    const store = ensureMutableStickyData(draft);
    const anchorNodeId = findNearestMapNodeId(draft, [params.worldPos]);
    const anchor = draft.nodes[anchorNodeId];
    const wx = Math.round(params.worldPos.x * 10) / 10;
    const wy = Math.round(params.worldPos.y * 10) / 10;

    const leaflet: StickyLeaflet = {
      id: noteId,
      content: payload,
      ...(params.fallbackRepresentation
        ? { fallbackRepresentation: clonePlainJson(params.fallbackRepresentation) }
        : {}),
      colorTone: params.colorTone ?? 'amber',
      anchorNodeId,
      offsetX: anchor ? Math.round((wx - anchor.geometry.x) * 10) / 10 : wx,
      offsetY: anchor ? Math.round((wy - anchor.geometry.y) * 10) / 10 : wy,
      fallbackWorldX: wx,
      fallbackWorldY: wy,
      tiltDeg: computeDeterministicTilt(noteId),
      createdAt: new Date().toISOString(),
    };

    store.notes[noteId] = leaflet;
    reconcileStickyClustersInDraft(draft);
  });

  const isRich = isNonTextContent(payload);
  const shouldEdit = params.startEdit ?? !isRich;
  if (shouldEdit && !isRich) {
    editor.stopEditing();
    const initialTxt = payload.type === 'text' ? payload.text : '';
    startEditingStickyNote(noteId, initialTxt.trim().length === 0);
  } else {
    selectStickyNote(noteId);
  }
  return noteId;
}

/**
 * Серийный брейншторм (Tab): создаёт следующий листок рядом в том же кластере
 * без перекрытия уже существующих карточек.
 */
export function spawnAdjacentClusterLeaflet(
  editor: EditorController,
  referenceNoteId: string,
): string | null {
  const doc = editor.store.state.doc;
  const data = getStickyDocData(doc);
  const refNote = data.notes[referenceNoteId];
  if (!refNote) return null;

  const refWorld = resolveLeafletRawWorldPoint(doc, refNote);
  const refDims = computeLeafletDimensions(refNote, doc);
  const newDims = computeLeafletDimensions('');

  const existingBoxes = Object.values(data.notes).map((n) => {
    const p = resolveLeafletRawWorldPoint(doc, n);
    const d = computeLeafletDimensions(n, doc);
    return { x: p.x, y: p.y, width: d.width, height: d.height };
  });

  const stepX = (refDims.width + newDims.width) / 2 + 22;
  const stepY = (refDims.height + newDims.height) / 2 + 18;

  const candidateOffsets: Point[] = [
    { x: stepX, y: 6 },
    { x: 8, y: stepY },
    { x: stepX, y: stepY },
    { x: -stepX, y: 8 },
    { x: 0, y: -stepY },
    { x: stepX, y: -stepY },
    { x: -stepX, y: stepY },
    { x: 14, y: stepY * 2 },
    { x: stepX * 2, y: 12 },
  ];

  let chosenPos: Point = { x: refWorld.x + stepX, y: refWorld.y + 10 };
  for (const off of candidateOffsets) {
    const candidate = {
      x: refWorld.x + off.x,
      y: refWorld.y + off.y,
      width: newDims.width,
      height: newDims.height,
    };
    const overlapsAny = existingBoxes.some((b) => rectGapBetweenLeaflets(candidate, b) < 8);
    if (!overlapsAny) {
      chosenPos = { x: candidate.x, y: candidate.y };
      break;
    }
  }

  return createStickyLeaflet(editor, {
    worldPos: chosenPos,
    colorTone: refNote.colorTone ?? 'amber',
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
  editor.applyDocMutation('Обновление контента заметки-листка', (draft) => {
    for (const meta of options?.assetMetas ?? []) {
      draft.assets[meta.id] = meta;
    }
    const store = ensureMutableStickyData(draft);
    const target = store.notes[noteId];
    if (!target) return;
    target.content = clonePlainJson(content);
    target.fallbackRepresentation = options?.fallbackRepresentation
      ? clonePlainJson(options.fallbackRepresentation)
      : undefined;
    delete target.text;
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
  const existing = getStickyDocData(currentDoc).notes[noteId];
  if (!existing) return;

  const existingContent = getStickyLeafletContent(existing);
  const isRich = isNonTextContent(existingContent);

  if (!cleaned && options?.deleteIfEmpty && !isRich) {
    deleteStickyLeaflets(editor, [noteId]);
    return;
  }

  const prevPlain = getStickyLeafletPlainText(existing);
  const nextText = isRich ? cleaned : cleaned || prevPlain;
  if (nextText === prevPlain && existing.content !== undefined) return;

  editor.applyDocMutation('Текст заметки-листка', (draft) => {
    const store = ensureMutableStickyData(draft);
    const target = store.notes[noteId];
    if (!target) return;
    const curContent = getStickyLeafletContent(target);
    if (isNonTextContent(curContent)) {
      const baseFb =
        target.fallbackRepresentation ?? resolveFallbackRepresentation(curContent);
      target.fallbackRepresentation = {
        ...clonePlainJson(baseFb),
        text: nextText.length > 0 ? nextText : undefined,
      };
    } else {
      target.content = { type: 'text', text: nextText };
    }
    delete target.text;
    reconcileStickyClustersInDraft(draft);
  });
}

export function setStickyLeafletTone(
  editor: EditorController,
  noteIds: string[],
  tone: StickyTone,
): void {
  if (noteIds.length === 0) return;
  editor.applyDocMutation('Цвет заметки-листка', (draft) => {
    const store = ensureMutableStickyData(draft);
    for (const id of noteIds) {
      const target = store.notes[id];
      if (target) {
        target.colorTone = tone;
      }
    }
  });
}

export function setStickyClusterTitle(
  editor: EditorController,
  clusterId: string,
  title: string,
): void {
  const cleaned = title.trim();
  editor.applyDocMutation('Название кластера заметок', (draft) => {
    const store = ensureMutableStickyData(draft);
    reconcileStickyClustersInDraft(draft);
    const meta = store.clustersMeta?.[clusterId];
    if (!meta) return;
    meta.title = cleaned || undefined;
  });
}

export function deleteStickyLeaflets(editor: EditorController, noteIds: string[]): void {
  if (noteIds.length === 0) return;
  const idSet = new Set(noteIds);
  editor.applyDocMutation(
    noteIds.length > 1 ? 'Удаление кластера заметок' : 'Удаление заметки-листка',
    (draft) => {
      const store = ensureMutableStickyData(draft);
      for (const id of idSet) {
        delete store.notes[id];
      }
      reconcileStickyClustersInDraft(draft);
    },
  );
  stopEditingSticky();
  selectStickyNote(null);
}

/**
 * Перемещение или клонирование (с зажатым Shift) одного листка либо целого кластера по холсту.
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

  const createdCloneIds: string[] = [];

  editor.applyDocMutation(
    clone
      ? noteIds.length > 1
        ? 'Клонирование кластера заметок'
        : 'Клонирование заметки-листка'
      : noteIds.length > 1
        ? 'Перемещение кластера заметок'
        : 'Перемещение заметки-листка',
    (draft) => {
      const store = ensureMutableStickyData(draft);

      if (clone) {
        for (const srcId of noteIds) {
          const src = store.notes[srcId];
          if (!src) continue;
          const srcContent = clonePlainJson(getStickyLeafletContent(src));
          const origWorld = resolveLeafletRawWorldPoint(draft, src);
          const nextWx = Math.round((origWorld.x + deltaX) * 10) / 10;
          const nextWy = Math.round((origWorld.y + deltaY) * 10) / 10;
          const cloneId = createId({
            entity: 'note',
            pluginId: STICKY_CLUSTERS_NAMESPACE,
            origin: 'clone',
            contentType: srcContent.type,
          });
          const anchor = draft.nodes[src.anchorNodeId];

          store.notes[cloneId] = {
            id: cloneId,
            content: srcContent,
            ...(src.fallbackRepresentation
              ? { fallbackRepresentation: clonePlainJson(src.fallbackRepresentation) }
              : {}),
            colorTone: src.colorTone,
            anchorNodeId: src.anchorNodeId,
            offsetX: anchor ? Math.round((nextWx - anchor.geometry.x) * 10) / 10 : nextWx,
            offsetY: anchor ? Math.round((nextWy - anchor.geometry.y) * 10) / 10 : nextWy,
            fallbackWorldX: nextWx,
            fallbackWorldY: nextWy,
            tiltDeg: computeDeterministicTilt(cloneId),
            createdAt: new Date().toISOString(),
          };
          createdCloneIds.push(cloneId);
        }
      } else {
        for (const id of noteIds) {
          const target = store.notes[id];
          if (!target) continue;
          const origWorld = resolveLeafletRawWorldPoint(draft, target);
          const nextWx = Math.round((origWorld.x + deltaX) * 10) / 10;
          const nextWy = Math.round((origWorld.y + deltaY) * 10) / 10;
          target.fallbackWorldX = nextWx;
          target.fallbackWorldY = nextWy;
          const anchor = draft.nodes[target.anchorNodeId];
          if (anchor) {
            target.offsetX = Math.round((nextWx - anchor.geometry.x) * 10) / 10;
            target.offsetY = Math.round((nextWy - anchor.geometry.y) * 10) / 10;
          }
        }
      }

      reconcileStickyClustersInDraft(draft);
    },
  );

  if (clone && createdCloneIds[0]) {
    selectStickyNote(createdCloneIds[0]);
  }
  return clone ? createdCloneIds : noteIds;
}

function appendPolymorphicChildInDraft(params: {
  draft: MapDocument;
  parentId: string;
  content: ContentPayload;
  fallbackRepresentation?: FallbackRepresentation;
  kind?: Exclude<NodeKind, 'central'>;
  origin: 'crystallized' | 'clone';
}): string | null {
  const { draft, parentId, content, fallbackRepresentation, kind = 'organic', origin } = params;
  const parent = draft.nodes[parentId];
  if (!parent || parent.locked) return null;
  parent.collapsed = false;
  const pos = computeNewChildPlacement(draft, parentId, kind);

  const normalizedContent: ContentPayload =
    content.type === 'text'
      ? { type: 'text', text: content.text.replace(/\s*\n\s*/g, ' ').trim() || 'Заметка' }
      : clonePlainJson(content);

  const child = createChildNode({
    doc: draft,
    parentId,
    kind,
    text: normalizedContent.type === 'text' ? normalizedContent.text : undefined,
    content: normalizedContent.type === 'text' ? undefined : normalizedContent,
    fallbackRepresentation: fallbackRepresentation
      ? clonePlainJson(fallbackRepresentation)
      : undefined,
    idHint: {
      entity: 'node',
      pluginId: STICKY_CLUSTERS_NAMESPACE,
      origin,
      contentType: normalizedContent.type,
      traits: [kind],
    },
    x: pos.x,
    y: pos.y,
  });

  draft.nodes[child.id] = child;
  parent.childrenIds.push(child.id);
  if (child.kind === 'organic') {
    adjustOrganicBranchLengthForText(draft, child.id);
  } else if (child.kind === 'box') {
    const dims = computeBoxDimensions(child, draft);
    child.geometry.width = dims.width;
    child.geometry.height = dims.height;
  }
  resolveTreeOverlapsFromNode(draft, parentId, { anchorChildId: child.id });
  return child.id;
}

/**
 * Превращает перетащенный листок (или целый кластер) в дочернюю ветвь целевого узла карты,
 * перенося полиморфный `content` и `fallbackRepresentation` один-к-одному.
 */
export function crystallizeStickyLeafletsToBranch(
  editor: EditorController,
  params: {
    noteIds: string[];
    targetNodeId: string;
    clone: boolean;
    clusterTitle?: string;
    branchKind?: Exclude<NodeKind, 'central'>;
  },
): string[] {
  const { noteIds, targetNodeId, clone, clusterTitle, branchKind = 'organic' } = params;
  if (noteIds.length === 0) return [];
  const docSnapshot = editor.store.state.doc;
  if (!docSnapshot.nodes[targetNodeId] || docSnapshot.nodes[targetNodeId]!.locked) {
    return [];
  }

  const createdBranchIds: string[] = [];

  editor.applyDocMutation(
    noteIds.length > 1
      ? clone
        ? 'Клонирование кластера заметок в ветку'
        : 'Превращение кластера заметок в ветку'
      : clone
        ? 'Клонирование заметки-листка в ветку'
        : 'Превращение заметки-листка в ветку',
    (draft) => {
      const store = ensureMutableStickyData(draft);
      const validNotes = noteIds
        .map((id) => store.notes[id])
        .filter((n): n is StickyLeaflet => Boolean(n));
      if (validNotes.length === 0) return;

      const ordered = [...validNotes].sort((a, b) => {
        const pa = resolveLeafletRawWorldPoint(draft, a);
        const pb = resolveLeafletRawWorldPoint(draft, b);
        const dy = pa.y - pb.y;
        if (Math.abs(dy) > 6) return dy;
        return pa.x - pb.x;
      });

      let attachParentId = targetNodeId;
      const cleanClusterTitle = clusterTitle?.trim();
      const origin = clone ? 'clone' : 'crystallized';

      if (ordered.length > 1 && cleanClusterTitle) {
        const groupNodeId = appendPolymorphicChildInDraft({
          draft,
          parentId: targetNodeId,
          content: { type: 'text', text: cleanClusterTitle },
          kind: 'organic',
          origin,
        });
        if (groupNodeId) {
          createdBranchIds.push(groupNodeId);
          attachParentId = groupNodeId;
        }
      }

      for (const note of ordered) {
        const noteContent = getStickyLeafletContent(note);
        const cid = appendPolymorphicChildInDraft({
          draft,
          parentId: attachParentId,
          content: noteContent,
          fallbackRepresentation: note.fallbackRepresentation,
          kind: branchKind,
          origin,
        });
        if (cid) {
          createdBranchIds.push(cid);
        }
      }

      if (!clone) {
        for (const note of ordered) {
          delete store.notes[note.id];
        }
        reconcileStickyClustersInDraft(draft);
      }
    },
  );

  stopEditingSticky();
  if (!clone) {
    selectStickyNote(null);
  }
  if (createdBranchIds[0]) {
    editor.selectNode(createdBranchIds[0]);
  }

  return createdBranchIds;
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

export function canDemoteBranchesToStickyLeaflets(
  doc: MapDocument,
  nodeIds: string[],
): boolean {
  if (nodeIds.length === 0) return false;
  return nodeIds.every((id) => {
    const node = doc.nodes[id];
    return Boolean(
      node &&
        !node.locked &&
        node.kind !== 'central' &&
        node.parentId !== null &&
        node.childrenIds.length === 0,
    );
  });
}

/**
 * Обратная операция к кристаллизации: отсоединяет крайние листья дерева от родительских веток
 * и атомарно превращает их в свободные заметки-листки с полным сохранением `content` и `fallbackRepresentation`.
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

  const createdNoteIds: string[] = [];

  editor.applyDocMutation(
    uniqueIds.length > 1
      ? 'Превращение веток в заметки-листки'
      : 'Превращение ветки в заметку-листок',
    (draft) => {
      const store = ensureMutableStickyData(draft);
      const pendingLeaflets: Array<{
        noteId: string;
        content: ContentPayload;
        fallbackRepresentation?: FallbackRepresentation;
        tone: Exclude<StickyTone, 'auto'>;
        worldPos: Point;
      }> = [];
      const deletedSet = new Set<string>();

      for (const item of items) {
        if (deletedSet.has(item.nodeId)) continue;
        const leaf = draft.nodes[item.nodeId];
        if (
          !leaf ||
          leaf.locked ||
          leaf.kind === 'central' ||
          leaf.parentId === null ||
          leaf.childrenIds.length > 0
        ) {
          continue;
        }

        const leafContent = clonePlainJson(getNodeContent(leaf));
        let nextContent: ContentPayload = leafContent;
        if (leafContent.type === 'text') {
          const iconPrefix = leaf.attachments.icons?.length
            ? `${leaf.attachments.icons.join('')} `
            : '';
          nextContent = {
            type: 'text',
            text: `${iconPrefix}${leafContent.text}`.trim() || 'Заметка',
          };
        }
        const nextFallback = leaf.fallbackRepresentation
          ? clonePlainJson(leaf.fallbackRepresentation)
          : undefined;
        const tone = inferStickyToneFromBranchColor(leaf.style.branchColor);

        if (leaf.parentId && draft.nodes[leaf.parentId]) {
          const parent = draft.nodes[leaf.parentId]!;
          parent.childrenIds = parent.childrenIds.filter((cid) => cid !== leaf.id);
        }
        delete draft.nodes[leaf.id];
        deletedSet.add(leaf.id);

        pendingLeaflets.push({
          noteId: createId({
            entity: 'note',
            pluginId: STICKY_CLUSTERS_NAMESPACE,
            origin: 'demoted',
            contentType: nextContent.type,
          }),
          content: nextContent,
          fallbackRepresentation: nextFallback,
          tone,
          worldPos: item.worldPoint,
        });
      }

      if (deletedSet.size === 0) return;

      if (draft.boundaries) {
        draft.boundaries = draft.boundaries.filter((b) => !deletedSet.has(b.nodeId));
      }
      if (draft.relationships) {
        draft.relationships = draft.relationships.filter(
          (r) => !deletedSet.has(r.sourceNodeId) && !deletedSet.has(r.targetNodeId),
        );
      }

      for (const pl of pendingLeaflets) {
        const anchorNodeId = findNearestMapNodeId(draft, [pl.worldPos]);
        const anchor = draft.nodes[anchorNodeId];
        const wx = Math.round(pl.worldPos.x * 10) / 10;
        const wy = Math.round(pl.worldPos.y * 10) / 10;

        store.notes[pl.noteId] = {
          id: pl.noteId,
          content: pl.content,
          ...(pl.fallbackRepresentation
            ? { fallbackRepresentation: pl.fallbackRepresentation }
            : {}),
          colorTone: pl.tone,
          anchorNodeId,
          offsetX: anchor ? Math.round((wx - anchor.geometry.x) * 10) / 10 : wx,
          offsetY: anchor ? Math.round((wy - anchor.geometry.y) * 10) / 10 : wy,
          fallbackWorldX: wx,
          fallbackWorldY: wy,
          tiltDeg: computeDeterministicTilt(pl.noteId),
          createdAt: new Date().toISOString(),
        };
        createdNoteIds.push(pl.noteId);
      }

      reconcileStickyClustersInDraft(draft);
    },
    { inTransaction },
  );

  if (createdNoteIds.length > 0) {
    stopEditingSticky();
    editor.selectNode(null);
    selectStickyNote(createdNoteIds[0]!);
  }

  return createdNoteIds;
}
