// SPDX-License-Identifier: MIT

import { Store } from '@tanstack/store';
import type { ExtractedDocumentFormat } from '../../io/documents/documentTextExtractor';

export interface ActiveSplitDocumentState {
  mapId: string;
  assetId: string;
  fileName: string;
  ownerNodeId: string | null;
  format: ExtractedDocumentFormat;
  plainText: string;
  hasTextLayer: boolean;
  selectedQuote: string;
}

export interface DocumentTextCacheState {
  /** Кэш извлечённого текстового слоя в RAM: `mapId -> (assetId -> plainText)` */
  excerptsByMapId: Record<string, Record<string, string>>;
  /** Текущий открытый в Split-Screen документ по `mapId` */
  activeSplitByMapId: Record<string, ActiveSplitDocumentState | null>;
}

export const documentTextCacheStore = new Store<DocumentTextCacheState>({
  excerptsByMapId: {},
  activeSplitByMapId: {},
});

export function cacheDocumentTextExcerptInRam(params: {
  mapId: string;
  assetId: string;
  plainText: string;
}): void {
  const clean = params.plainText.trim();
  if (!clean) return;
  documentTextCacheStore.setState((prev) => ({
    ...prev,
    excerptsByMapId: {
      ...prev.excerptsByMapId,
      [params.mapId]: {
        ...(prev.excerptsByMapId[params.mapId] ?? {}),
        [params.assetId]: clean,
      },
    },
  }));
}

export function setActiveSplitDocumentInRam(
  mapId: string,
  active: Omit<ActiveSplitDocumentState, 'mapId'> | null,
): void {
  documentTextCacheStore.setState((prev) => {
    const nextExcerpts = { ...prev.excerptsByMapId };
    if (active && active.plainText.trim()) {
      nextExcerpts[mapId] = {
        ...(nextExcerpts[mapId] ?? {}),
        [active.assetId]: active.plainText.trim(),
      };
    }
    return {
      excerptsByMapId: nextExcerpts,
      activeSplitByMapId: {
        ...prev.activeSplitByMapId,
        [mapId]: active ? { ...active, mapId } : null,
      },
    };
  });
}

export function updateActiveSplitSelectedQuote(mapId: string, selectedQuote: string): void {
  const current = documentTextCacheStore.state.activeSplitByMapId[mapId];
  if (!current) return;
  const clean = selectedQuote.trim();
  if (current.selectedQuote === clean) return;
  documentTextCacheStore.setState((prev) => ({
    ...prev,
    activeSplitByMapId: {
      ...prev.activeSplitByMapId,
      [mapId]: {
        ...current,
        selectedQuote: clean,
      },
    },
  }));
}

export function getCachedDocumentExcerptsForMap(
  mapId: string,
): Readonly<Record<string, string>> {
  return documentTextCacheStore.state.excerptsByMapId[mapId] ?? {};
}

export function getActiveSplitDocumentForMap(
  mapId: string,
): ActiveSplitDocumentState | null {
  return documentTextCacheStore.state.activeSplitByMapId[mapId] ?? null;
}

export function clearDocumentTextCacheForMap(mapId: string): void {
  documentTextCacheStore.setState((prev) => {
    const nextExcerpts = { ...prev.excerptsByMapId };
    const nextActive = { ...prev.activeSplitByMapId };
    delete nextExcerpts[mapId];
    delete nextActive[mapId];
    return {
      excerptsByMapId: nextExcerpts,
      activeSplitByMapId: nextActive,
    };
  });
}
