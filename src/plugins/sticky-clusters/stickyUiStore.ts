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
    editingNoteId: noteId === prev.editingNoteId ? prev.editingNoteId : null,
    editingNoteFresh: noteId === prev.editingNoteId ? prev.editingNoteFresh : false,
    editingClusterId: null,
  }));
}

export function startEditingStickyNote(noteId: string, isFresh = false): void {
  stickyUiStore.setState((prev) => ({
    ...prev,
    selectedNoteId: noteId,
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
