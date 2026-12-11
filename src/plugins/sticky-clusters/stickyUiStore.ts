// SPDX-License-Identifier: Apache-2.0

import { Store } from '@tanstack/store';
import type { Point } from '../../core/model/types';

export interface ActiveStickyDrag {
  kind: 'leaflet' | 'cluster';
  primaryId: string;
  noteIds: string[];
  clusterTitle?: string;
  startClientX: number;
  startClientY: number;
  startWorld: Point;
  currentWorld: Point;
  shiftClone: boolean;
  dropTargetNodeId: string | null;
  moved: boolean;
}

export interface StickyUiState {
  selectedNoteId: string | null;
  selectedNoteIds: string[];
  marqueeBaseNoteIds: string[];
  editingNoteId: string | null;
  /** Признак только что созданного пустого листка (при отмене/пустом blur он удаляется) */
  editingNoteFresh: boolean;
  editingClusterId: string | null;
  hoveredNoteId: string | null;
  hoveredClusterId: string | null;
  activeDrag: ActiveStickyDrag | null;
}

const INITIAL_STICKY_UI_STATE: StickyUiState = {
  selectedNoteId: null,
  selectedNoteIds: [],
  marqueeBaseNoteIds: [],
  editingNoteId: null,
  editingNoteFresh: false,
  editingClusterId: null,
  hoveredNoteId: null,
  hoveredClusterId: null,
  activeDrag: null,
};

export const stickyUiStore = new Store<StickyUiState>(INITIAL_STICKY_UI_STATE);

export function resetStickyUiState(): void {
  stickyUiStore.setState(() => ({ ...INITIAL_STICKY_UI_STATE }));
}

export function selectStickyNote(noteId: string | null): void {
  stickyUiStore.setState((prev) => ({
    ...prev,
    selectedNoteId: noteId,
    selectedNoteIds: noteId ? [noteId] : [],
    editingNoteId: noteId === prev.editingNoteId ? prev.editingNoteId : null,
    editingNoteFresh: noteId === prev.editingNoteId ? prev.editingNoteFresh : false,
    editingClusterId: null,
  }));
}

export function selectStickyNotes(noteIds: string[], primaryId?: string | null): void {
  const unique = Array.from(new Set(noteIds));
  const primary =
    primaryId && unique.includes(primaryId) ? primaryId : (unique[unique.length - 1] ?? null);
  stickyUiStore.setState((prev) => ({
    ...prev,
    selectedNoteId: primary,
    selectedNoteIds: unique,
    editingNoteId: null,
    editingNoteFresh: false,
    editingClusterId: null,
  }));
}

export function toggleStickyNoteSelection(noteId: string): void {
  stickyUiStore.setState((prev) => {
    const exists = prev.selectedNoteIds.includes(noteId);
    const nextIds = exists
      ? prev.selectedNoteIds.filter((id) => id !== noteId)
      : [...prev.selectedNoteIds, noteId];
    const primary = exists ? (nextIds[nextIds.length - 1] ?? null) : noteId;
    return {
      ...prev,
      selectedNoteId: primary,
      selectedNoteIds: nextIds,
      editingNoteId: null,
      editingNoteFresh: false,
      editingClusterId: null,
    };
  });
}

export function beginStickyMarqueeSelection(): void {
  stickyUiStore.setState((prev) => ({
    ...prev,
    marqueeBaseNoteIds: [...prev.selectedNoteIds],
    editingNoteId: null,
    editingNoteFresh: false,
    editingClusterId: null,
  }));
}

export function applyStickyMarqueeSelection(
  hitIds: string[],
  mode: 'replace' | 'add' | 'toggle',
): void {
  stickyUiStore.setState((prev) => {
    let nextIds: string[];
    if (mode === 'replace') {
      nextIds = Array.from(new Set(hitIds));
    } else if (mode === 'add') {
      nextIds = Array.from(new Set([...prev.marqueeBaseNoteIds, ...hitIds]));
    } else {
      const baseSet = new Set(prev.marqueeBaseNoteIds);
      const hitSet = new Set(hitIds);
      nextIds = [
        ...prev.marqueeBaseNoteIds.filter((id) => !hitSet.has(id)),
        ...hitIds.filter((id) => !baseSet.has(id)),
      ];
    }
    const primary = nextIds[nextIds.length - 1] ?? null;
    if (
      prev.selectedNoteId === primary &&
      prev.selectedNoteIds.length === nextIds.length &&
      prev.selectedNoteIds.every((id, idx) => id === nextIds[idx])
    ) {
      return prev;
    }
    return {
      ...prev,
      selectedNoteId: primary,
      selectedNoteIds: nextIds,
    };
  });
}

export function startEditingStickyNote(noteId: string, isFresh = false): void {
  stickyUiStore.setState((prev) => ({
    ...prev,
    selectedNoteId: noteId,
    selectedNoteIds: [noteId],
    editingNoteId: noteId,
    editingNoteFresh: isFresh,
    editingClusterId: null,
    activeDrag: null,
  }));
}

export function stopEditingSticky(): void {
  stickyUiStore.setState((prev) => ({
    ...prev,
    editingNoteId: null,
    editingNoteFresh: false,
    editingClusterId: null,
  }));
}

export function startEditingStickyClusterTitle(clusterId: string): void {
  stickyUiStore.setState((prev) => ({
    ...prev,
    editingClusterId: clusterId,
    editingNoteId: null,
    editingNoteFresh: false,
    activeDrag: null,
  }));
}

export function setHoveredStickyNote(noteId: string | null): void {
  stickyUiStore.setState((prev) =>
    prev.hoveredNoteId === noteId ? prev : { ...prev, hoveredNoteId: noteId },
  );
}

export function setHoveredStickyCluster(clusterId: string | null): void {
  stickyUiStore.setState((prev) =>
    prev.hoveredClusterId === clusterId ? prev : { ...prev, hoveredClusterId: clusterId },
  );
}

export function setActiveStickyDrag(drag: ActiveStickyDrag | null): void {
  stickyUiStore.setState((prev) => ({ ...prev, activeDrag: drag }));
}
