// SPDX-License-Identifier: Apache-2.0

import { Store } from '@tanstack/store';
import { createId } from '../../core/model/document';
import { compileSubtreeDeterministicMarkdown } from '../../core/model/horizon';
import type { AttachedFile, BranchArtifactFormat } from '../../core/model/types';
import {
  getRegisteredCoThinkingPlaybooks,
  resolveActiveEpistemicOptic,
  resolveAllowedArtifactSynthesizers,
} from '../../core/plugins/registry';
import type { BranchArtifactSynthesisResult } from '../../core/plugins/types';
import { appSettingsStore } from '../../core/store/appSettingsStore';
import { buildCustomPromptDirectives } from '../../core/store/coThinkingStudioStore';
import { cacheDocumentTextExcerptInRam } from '../../core/store/documentTextCache';
import type { EditorController } from '../../core/store/editorStore';
import { bumpOnboardingSignal } from '../../core/store/onboardingStore';
import { mapRepository } from '../../io/storage/mapRepository';

export interface BranchArtifactComposerState {
  open: boolean;
  mapId: string | null;
  focusNodeIds: string[];
  format: BranchArtifactFormat;
  customInstruction: string;
  busy: boolean;
  error: string | null;
}

export const INITIAL_BRANCH_ARTIFACT_COMPOSER_STATE: BranchArtifactComposerState = {
  open: false,
  mapId: null,
  focusNodeIds: [],
  format: 'executive-brief',
  customInstruction: '',
  busy: false,
  error: null,
};

export const branchArtifactComposerStore = new Store<BranchArtifactComposerState>(
  INITIAL_BRANCH_ARTIFACT_COMPOSER_STATE,
);

branchArtifactComposerStore.subscribe(() => {
  bumpOnboardingSignal();
});

let activeArtifactAbort: AbortController | null = null;

export function openBranchArtifactComposer(params: {
  mapId: string;
  focusNodeIds: readonly string[];
  format?: BranchArtifactFormat;
}): void {
  if (activeArtifactAbort) {
    activeArtifactAbort.abort();
    activeArtifactAbort = null;
  }
  branchArtifactComposerStore.setState((prev) => ({
    open: true,
    mapId: params.mapId,
    focusNodeIds: Array.from(new Set(params.focusNodeIds)),
    format: params.format ?? prev.format ?? 'executive-brief',
    customInstruction: '',
    busy: false,
    error: null,
  }));
}

export function closeBranchArtifactComposer(): void {
  if (activeArtifactAbort) {
    activeArtifactAbort.abort();
    activeArtifactAbort = null;
  }
  branchArtifactComposerStore.setState((prev) => ({
    ...prev,
    open: false,
    busy: false,
    error: null,
  }));
}

export function setBranchArtifactFormat(format: BranchArtifactFormat): void {
  branchArtifactComposerStore.setState((prev) => ({
    ...prev,
    format,
  }));
}

export function setBranchArtifactCustomInstruction(customInstruction: string): void {
  branchArtifactComposerStore.setState((prev) => ({
    ...prev,
    customInstruction,
  }));
}

export interface CompiledBranchArtifactOutcome {
  anchorNodeId: string;
  assetId: string;
  attachedFile: AttachedFile;
  markdown: string;
  referencedNodeIds: string[];
}

/**
 * Собирает выбранную ветвь (или мульти-выделение) в чистовой Markdown-документ (`RFC / ADR / Резюме / План`),
 * прикрепляет его к узлу карты (сохраняя серверный `Authority ProID` как `assetId`) и открывает в `Split-Screen`.
 */
export async function compileBranchArtifactToSplitScreen(params: {
  editor: EditorController;
  mode: 'ai' | 'structural';
  focusNodeIdsOverride?: readonly string[];
  formatOverride?: BranchArtifactFormat;
  customInstructionOverride?: string;
  onOpenAttachedFiles?: (
    files: AttachedFile[],
    activeIndex: number,
    sourceLabel?: string,
  ) => void;
}): Promise<CompiledBranchArtifactOutcome | null> {
  const { editor, mode, onOpenAttachedFiles } = params;
  const doc = editor.store.state.doc;
  const composer = branchArtifactComposerStore.state;

  const rawFocus = params.focusNodeIdsOverride ?? composer.focusNodeIds;
  const validFocus = Array.from(
    new Set(rawFocus.filter((id) => Boolean(doc.nodes[id]))),
  );
  const effectiveFocus = validFocus.length > 0 ? validFocus : doc.rootIds.slice(0, 1);
  const anchorNodeId = effectiveFocus[0];
  if (!anchorNodeId || !doc.nodes[anchorNodeId]) {
    return null;
  }

  const format = params.formatOverride ?? composer.format;
  const customInstruction = (
    params.customInstructionOverride ?? composer.customInstruction
  ).trim();
  const isAirGapped = (doc.settings.aiAccessPolicy ?? 'enabled') === 'air-gapped';

  if (activeArtifactAbort) {
    activeArtifactAbort.abort();
  }
  const controller = new AbortController();
  activeArtifactAbort = controller;

  branchArtifactComposerStore.setState((prev) => ({
    ...prev,
    busy: true,
    error: null,
  }));

  try {
    let synthesized: BranchArtifactSynthesisResult | null = null;

    if (mode === 'ai' && !isAirGapped) {
      const allowedSynthesizers = resolveAllowedArtifactSynthesizers(doc);
      if (allowedSynthesizers.length > 0) {
        const settings = appSettingsStore.state;
        const activeOptic = resolveActiveEpistemicOptic(doc);
        const customDirectives = buildCustomPromptDirectives({
          customOpticId: activeOptic?.isCustomStudioLens
            ? activeOptic.opticId
            : doc.settings.activeCustomOpticId,
          extraPacks: getRegisteredCoThinkingPlaybooks(),
        });
        synthesized = await allowedSynthesizers[0]!.synthesizeBranchArtifact({
          doc,
          focusNodeIds: effectiveFocus,
          format,
          opticId: activeOptic?.opticId,
          ...(customInstruction ? { customInstruction } : {}),
          ...(customDirectives ? { customDirectives } : {}),
          contextPolicy: {
            scope: settings.aiContextScope,
            includeNotes: settings.aiIncludeNotes,
            includeDocuments: settings.aiIncludeDocumentExcerpts,
          },
          stylePolicy: {
            language: settings.aiResponseLanguage,
            density: settings.aiNodeDensity,
          },
          signal: controller.signal,
        });
      }
    }

    const result: BranchArtifactSynthesisResult =
      synthesized ??
      compileSubtreeDeterministicMarkdown({
        doc,
        focusNodeIds: effectiveFocus,
        format,
        ...(customInstruction ? { customInstruction } : {}),
      });

    const assetId =
      result.id?.trim() ||
      createId({
        entity: 'attachment',
        origin: mode === 'ai' && synthesized ? 'ai-synthesized' : 'manual',
      });
    const bytes = new TextEncoder().encode(result.markdown);
    await mapRepository.saveSingleAsset(
      doc.id,
      assetId,
      bytes,
      'text/markdown;charset=utf-8',
    );

    editor.attachFileToNode(anchorNodeId, {
      id: assetId,
      mimeType: 'text/markdown',
      byteSize: bytes.byteLength,
      originalName: result.fileName,
    });

    if (!isAirGapped) {
      cacheDocumentTextExcerptInRam({
        mapId: doc.id,
        assetId,
        plainText: result.markdown,
      });
    }

    const updatedNode = editor.store.state.doc.nodes[anchorNodeId]!;
    const attachedList = updatedNode.attachments.attachedFiles ?? [];
    const createdIndex = attachedList.findIndex((f) => f.assetId === assetId);
    const attachedFile =
      createdIndex >= 0
        ? attachedList[createdIndex]!
        : attachedList[attachedList.length - 1]!;

    closeBranchArtifactComposer();

    if (attachedList.length > 0 && onOpenAttachedFiles) {
      onOpenAttachedFiles(
        attachedList,
        createdIndex >= 0 ? createdIndex : attachedList.length - 1,
        updatedNode.text,
      );
    }

    return {
      anchorNodeId,
      assetId,
      attachedFile,
      markdown: result.markdown,
      referencedNodeIds: result.referencedNodeIds,
    };
  } catch (err) {
    if (controller.signal.aborted) {
      return null;
    }
    branchArtifactComposerStore.setState((prev) => ({
      ...prev,
      busy: false,
      error: err instanceof Error ? err.message : 'Не удалось собрать документ из ветви',
    }));
    return null;
  } finally {
    if (activeArtifactAbort === controller) {
      activeArtifactAbort = null;
    }
  }
}
