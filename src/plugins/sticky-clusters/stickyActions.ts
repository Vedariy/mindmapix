// SPDX-License-Identifier: Apache-2.0

import { adjustOrganicBranchLengthForText } from '../../core/geometry/textLayout';
import { computeNewChildPlacement } from '../../core/layout/smartLayout';
import { createChildNode, createId } from '../../core/model/document';
import type { MapDocument, NodeKind, Point } from '../../core/model/types';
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
  reconcileStickyClustersInDraft,
  rectGapBetweenLeaflets,
  resolveLeafletRawWorldPoint,
} from './stickyModel';
import {
  selectStickyNote,
  startEditingStickyNote,
  stopEditingSticky,
} from './stickyUiStore';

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
    colorTone?: StickyTone;
    startEdit?: boolean;
  },
): string {
  const noteId = createId();
  const initialText = params.text ?? '';

  editor.applyDocMutation('Добавление заметки-листка', (draft) => {
    const store = ensureMutableStickyData(draft);
    const anchorNodeId = findNearestMapNodeId(draft, [params.worldPos]);
    const anchor = draft.nodes[anchorNodeId];
    const wx = Math.round(params.worldPos.x * 10) / 10;
    const wy = Math.round(params.worldPos.y * 10) / 10;

    const leaflet: StickyLeaflet = {
      id: noteId,
      text: initialText,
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

  if (params.startEdit ?? true) {
    editor.stopEditing();
    startEditingStickyNote(noteId, initialText.trim().length === 0);
  } else {
    selectStickyNote(noteId);
  }
  return noteId;
}

/**
 * Серийный брейншторм (Tab / Shift+Enter): создаёт следующий листок рядом в том же кластере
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
  const refDims = computeLeafletDimensions(refNote.text);
  const newDims = computeLeafletDimensions('');

  const existingBoxes = Object.values(data.notes).map((n) => {
    const p = resolveLeafletRawWorldPoint(doc, n);
    const d = computeLeafletDimensions(n.text);
    return { x: p.x, y: p.y, width: d.width, height: d.height };
  });

  const stepX = (refDims.width + newDims.width) / 2 + 22;
  const stepY = (refDims.height + newDims.height) / 2 + 18;

  // Проверяем естественные соседние слоты внутри радиуса кластеризации (справа, снизу, диагонали, второй ряд)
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

  if (!cleaned && options?.deleteIfEmpty) {
    deleteStickyLeaflets(editor, [noteId]);
    return;
  }

  const nextText = cleaned || existing.text;
  if (nextText === existing.text) return;

  editor.applyDocMutation('Текст заметки-листка', (draft) => {
    const store = ensureMutableStickyData(draft);
    const target = store.notes[noteId];
    if (!target) return;
    target.text = nextText;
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
          const origWorld = resolveLeafletRawWorldPoint(draft, src);
          const nextWx = Math.round((origWorld.x + deltaX) * 10) / 10;
          const nextWy = Math.round((origWorld.y + deltaY) * 10) / 10;
          const cloneId = createId();
          const anchor = draft.nodes[src.anchorNodeId];

          store.notes[cloneId] = {
            ...src,
            id: cloneId,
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

function appendOrganicChildInDraft(
  draft: MapDocument,
  parentId: string,
  text: string,
  kind: Exclude<NodeKind, 'central'> = 'organic',
): string | null {
  const parent = draft.nodes[parentId];
  if (!parent || parent.locked) return null;
  parent.collapsed = false;
  const pos = computeNewChildPlacement(draft, parentId, kind);
  const child = createChildNode({
    doc: draft,
    parentId,
    kind,
    text: text.trim() || 'Заметка',
    x: pos.x,
    y: pos.y,
  });
  draft.nodes[child.id] = child;
  parent.childrenIds.push(child.id);
  if (child.kind === 'organic') {
    adjustOrganicBranchLengthForText(draft, child.id);
  }
  return child.id;
}

/**
 * Превращает перетащенный листок (или целый кластер) в дочернюю ветвь целевого узла карты.
 * Если `clone === false` — удаляет исходные листки из кластера и пересчитывает оставшийся кластер.
 * Если `clone === true` (Shift) — сохраняет оригинал в кластере нетронутым.
 */
export function crystallizeStickyLeafletsToBranch(
  editor: EditorController,
  params: {
    noteIds: string[];
    targetNodeId: string;
    clone: boolean;
    clusterTitle?: string;
  },
): string[] {
  const { noteIds, targetNodeId, clone, clusterTitle } = params;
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

      // Упорядочиваем заметки визуально сверху вниз (и слева направо при равном Y)
      const ordered = [...validNotes].sort((a, b) => {
        const pa = resolveLeafletRawWorldPoint(draft, a);
        const pb = resolveLeafletRawWorldPoint(draft, b);
        const dy = pa.y - pb.y;
        if (Math.abs(dy) > 6) return dy;
        return pa.x - pb.x;
      });

      let attachParentId = targetNodeId;
      const cleanClusterTitle = clusterTitle?.trim();

      // Если превращается целый именованный кластер — создаём группирующую родительскую ветку с его названием
      if (ordered.length > 1 && cleanClusterTitle) {
        const groupNodeId = appendOrganicChildInDraft(draft, targetNodeId, cleanClusterTitle);
        if (groupNodeId) {
          createdBranchIds.push(groupNodeId);
          attachParentId = groupNodeId;
        }
      }

      for (const note of ordered) {
        const branchText = note.text.replace(/\s*\n\s*/g, ' ').trim() || 'Заметка';
        const cid = appendOrganicChildInDraft(draft, attachParentId, branchText);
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

/**
 * Подбирает ближайший оттенок листка-заметки по цвету исходной ветки карты.
 */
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

/**
 * Проверяет, являются ли все указанные узлы незаблокированными крайними листьями дерева (не центрами и без дочерних узлов).
 */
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
 * и атомарно превращает их в свободные заметки-листки в указанных точках холста (за 1 шаг Undo).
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
        text: string;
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

        const iconPrefix = leaf.attachments.icons?.length
          ? `${leaf.attachments.icons.join('')} `
          : '';
        const rawText = `${iconPrefix}${leaf.text}`.trim() || 'Заметка';
        const tone = inferStickyToneFromBranchColor(leaf.style.branchColor);

        if (leaf.parentId && draft.nodes[leaf.parentId]) {
          const parent = draft.nodes[leaf.parentId]!;
          parent.childrenIds = parent.childrenIds.filter((cid) => cid !== leaf.id);
        }
        delete draft.nodes[leaf.id];
        deletedSet.add(leaf.id);

        pendingLeaflets.push({
          noteId: createId(),
          text: rawText,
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

      // Привязываем новые листки уже к оставшимся узлам дерева после удаления крайних листьев
      for (const pl of pendingLeaflets) {
        const anchorNodeId = findNearestMapNodeId(draft, [pl.worldPos]);
        const anchor = draft.nodes[anchorNodeId];
        const wx = Math.round(pl.worldPos.x * 10) / 10;
        const wy = Math.round(pl.worldPos.y * 10) / 10;

        store.notes[pl.noteId] = {
          id: pl.noteId,
          text: pl.text,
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
