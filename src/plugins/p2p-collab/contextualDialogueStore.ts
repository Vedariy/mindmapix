// SPDX-License-Identifier: Apache-2.0

import { Store } from '@tanstack/store';
import { isEphemeralMap } from '../../io/storage/ephemeralVaultSession';
import { createId } from '../../core/model/document';
import type {
  CoThinkingAgentArchetype,
  FieldGhostProposal,
  MapDocument,
} from '../../core/model/types';
import {
  getRegisteredCoThinkingPlaybooks,
  resolveActiveEpistemicOptic,
  resolveAllowedCoThinkingProviders,
} from '../../core/plugins/registry';
import { appSettingsStore } from '../../core/store/appSettingsStore';
import {
  buildCustomPromptDirectives,
  findStudioArchetypePresetById,
} from '../../core/store/coThinkingStudioStore';
import { getActiveSplitDocumentForMap } from '../../core/store/documentTextCache';
import type { EditorController } from '../../core/store/editorStore';
import { bumpOnboardingSignal } from '../../core/store/onboardingStore';
import { getCollabSessionForEditor } from './collabSession';

const DIALOGUE_STORAGE_PREFIX = 'mindmapix:personal-dialogue-v1:';

export interface StoredDialogueMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  referencedNodeIds?: string[];
  crystallizedProposals?: FieldGhostProposal[];
}

export interface MapDialogueThreadState {
  mapId: string;
  pinnedFocusNodeIds: string[] | null;
  archetype: CoThinkingAgentArchetype;
  /** Опциональный ID кастомного архетипа из Lens & Archetype Studio (Волна 5) */
  customArchetypeId?: string | null;
  messages: StoredDialogueMessage[];
}

export interface DirectionalPromptPillState {
  open: boolean;
  mapId: string | null;
  focusNodeIds: string[];
  draft: string;
}

export interface ContextualDialogueStoreState {
  drawerOpen: boolean;
  activeMapId: string | null;
  draftInput: string;
  busy: boolean;
  error: string | null;
  threadsByMapId: Record<string, MapDialogueThreadState>;
  promptPill: DirectionalPromptPillState;
}

let activeDialogueAbort: AbortController | null = null;

function loadPersistedThread(mapId: string): MapDialogueThreadState | null {
  if (isEphemeralMap(mapId)) return null;
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(`${DIALOGUE_STORAGE_PREFIX}${mapId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MapDialogueThreadState>;
    if (!parsed || !Array.isArray(parsed.messages)) return null;
    return {
      mapId,
      pinnedFocusNodeIds: Array.isArray(parsed.pinnedFocusNodeIds)
        ? parsed.pinnedFocusNodeIds.filter((x): x is string => typeof x === 'string')
        : null,
      archetype:
        parsed.archetype === 'synthesizer' ||
        parsed.archetype === 'optic-holder' ||
        parsed.archetype === 'source-scout' ||
        parsed.archetype === 'horizon-projector'
          ? parsed.archetype
          : 'optic-holder',
      customArchetypeId:
        typeof parsed.customArchetypeId === 'string' && parsed.customArchetypeId.trim()
          ? parsed.customArchetypeId.trim()
          : null,
      messages: parsed.messages.slice(-40),
    };
  } catch {
    return null;
  }
}

function persistThread(thread: MapDialogueThreadState): void {
  if (isEphemeralMap(thread.mapId)) return;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      `${DIALOGUE_STORAGE_PREFIX}${thread.mapId}`,
      JSON.stringify({
        ...thread,
        messages: thread.messages.slice(-40),
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}

function clearPersistedThread(mapId: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(`${DIALOGUE_STORAGE_PREFIX}${mapId}`);
  } catch {
    // ignore
  }
}

export const contextualDialogueStore = new Store<ContextualDialogueStoreState>({
  drawerOpen: false,
  activeMapId: null,
  draftInput: '',
  busy: false,
  error: null,
  threadsByMapId: {},
  promptPill: {
    open: false,
    mapId: null,
    focusNodeIds: [],
    draft: '',
  },
});

contextualDialogueStore.subscribe(() => {
  bumpOnboardingSignal();
});

export function ensureMapDialogueThread(
  mapId: string,
  defaultArchetype: CoThinkingAgentArchetype = 'optic-holder',
): MapDialogueThreadState {
  const existing = contextualDialogueStore.state.threadsByMapId[mapId];
  if (existing) return existing;

  const loaded = loadPersistedThread(mapId) ?? {
    mapId,
    pinnedFocusNodeIds: null,
    archetype: defaultArchetype,
    messages: [],
  };
  contextualDialogueStore.setState((prev) => ({
    ...prev,
    threadsByMapId: {
      ...prev.threadsByMapId,
      [mapId]: loaded,
    },
  }));
  return loaded;
}

export function openDirectionalPromptPill(params: {
  mapId: string;
  focusNodeIds: string[];
  initialDraft?: string;
}): void {
  contextualDialogueStore.setState((prev) => ({
    ...prev,
    promptPill: {
      open: true,
      mapId: params.mapId,
      focusNodeIds: params.focusNodeIds,
      draft: params.initialDraft ?? prev.promptPill.draft,
    },
  }));
}

export function setDirectionalPromptPillDraft(draft: string): void {
  contextualDialogueStore.setState((prev) => ({
    ...prev,
    promptPill: {
      ...prev.promptPill,
      draft,
    },
  }));
}

export function closeDirectionalPromptPill(): void {
  contextualDialogueStore.setState((prev) => ({
    ...prev,
    promptPill: {
      open: false,
      mapId: null,
      focusNodeIds: [],
      draft: '',
    },
  }));
}

export function openContextualDialogue(params: {
  mapId: string;
  focusNodeIds?: string[];
  pinFocus?: boolean;
  archetype?: CoThinkingAgentArchetype;
  customArchetypeId?: string | null;
  initialDraft?: string;
}): void {
  if (!appSettingsStore.state.aiContextualChatEnabled) return;
  const playbooks = getRegisteredCoThinkingPlaybooks();
  const customPreset = params.customArchetypeId
    ? findStudioArchetypePresetById(params.customArchetypeId, playbooks)
    : undefined;
  const effectiveBaseArchetype = customPreset?.baseArchetype ?? params.archetype;
  const thread = ensureMapDialogueThread(params.mapId, effectiveBaseArchetype ?? 'optic-holder');
  const nextThread: MapDialogueThreadState = {
    ...thread,
    ...(effectiveBaseArchetype ? { archetype: effectiveBaseArchetype } : {}),
    ...(params.customArchetypeId !== undefined
      ? { customArchetypeId: params.customArchetypeId }
      : {}),
    ...(params.pinFocus && params.focusNodeIds && params.focusNodeIds.length > 0
      ? { pinnedFocusNodeIds: [...params.focusNodeIds] }
      : {}),
  };
  persistThread(nextThread);

  contextualDialogueStore.setState((prev) => ({
    ...prev,
    drawerOpen: true,
    activeMapId: params.mapId,
    error: null,
    draftInput: params.initialDraft !== undefined ? params.initialDraft : prev.draftInput,
    threadsByMapId: {
      ...prev.threadsByMapId,
      [params.mapId]: nextThread,
    },
    promptPill: {
      open: false,
      mapId: null,
      focusNodeIds: [],
      draft: '',
    },
  }));
}

export function closeContextualDialogue(): void {
  contextualDialogueStore.setState((prev) => ({
    ...prev,
    drawerOpen: false,
    error: null,
  }));
}

export function toggleContextualDialogue(mapId: string): void {
  if (contextualDialogueStore.state.drawerOpen) {
    closeContextualDialogue();
  } else {
    openContextualDialogue({ mapId });
  }
}

export function setContextualDialogueDraft(draftInput: string): void {
  contextualDialogueStore.setState((prev) => ({ ...prev, draftInput }));
}

export function setDialogueArchetype(
  mapId: string,
  archetype: CoThinkingAgentArchetype,
): void {
  const thread = ensureMapDialogueThread(mapId, archetype);
  const next: MapDialogueThreadState = { ...thread, archetype, customArchetypeId: null };
  persistThread(next);
  contextualDialogueStore.setState((prev) => ({
    ...prev,
    threadsByMapId: { ...prev.threadsByMapId, [mapId]: next },
  }));
}

export function setDialogueCustomArchetype(
  mapId: string,
  customArchetypeId: string | null,
): void {
  const playbooks = getRegisteredCoThinkingPlaybooks();
  const preset = customArchetypeId
    ? findStudioArchetypePresetById(customArchetypeId, playbooks)
    : undefined;
  const thread = ensureMapDialogueThread(mapId, preset?.baseArchetype ?? 'optic-holder');
  const next: MapDialogueThreadState = {
    ...thread,
    archetype: preset?.baseArchetype ?? thread.archetype,
    customArchetypeId: preset ? preset.id : null,
  };
  persistThread(next);
  contextualDialogueStore.setState((prev) => ({
    ...prev,
    threadsByMapId: { ...prev.threadsByMapId, [mapId]: next },
  }));
}

export function toggleDialogueFocusPin(
  mapId: string,
  liveFocusNodeIds: string[],
): void {
  const thread = ensureMapDialogueThread(mapId);
  const nextPinned =
    thread.pinnedFocusNodeIds && thread.pinnedFocusNodeIds.length > 0
      ? null
      : liveFocusNodeIds.length > 0
        ? [...liveFocusNodeIds]
        : null;
  const next: MapDialogueThreadState = { ...thread, pinnedFocusNodeIds: nextPinned };
  persistThread(next);
  contextualDialogueStore.setState((prev) => ({
    ...prev,
    threadsByMapId: { ...prev.threadsByMapId, [mapId]: next },
  }));
}

export function clearContextualDialogueThread(mapId: string): void {
  const thread = ensureMapDialogueThread(mapId);
  const next: MapDialogueThreadState = {
    ...thread,
    messages: [],
  };
  clearPersistedThread(mapId);
  contextualDialogueStore.setState((prev) => ({
    ...prev,
    error: null,
    threadsByMapId: { ...prev.threadsByMapId, [mapId]: next },
  }));
}

export function cancelContextualDialogueRequest(): void {
  if (activeDialogueAbort) {
    activeDialogueAbort.abort();
    activeDialogueAbort = null;
  }
  contextualDialogueStore.setState((prev) => ({
    ...prev,
    busy: false,
  }));
}

export function resolveEffectiveDialogueFocusIds(
  doc: MapDocument,
  editor: EditorController,
  thread: MapDialogueThreadState,
): string[] {
  if (thread.pinnedFocusNodeIds && thread.pinnedFocusNodeIds.length > 0) {
    const validPinned = thread.pinnedFocusNodeIds.filter((id) => Boolean(doc.nodes[id]));
    if (validPinned.length > 0) return validPinned;
  }
  const edState = editor.store.state;
  if (edState.selectedNodeIds.length > 0) {
    return edState.selectedNodeIds.filter((id) => Boolean(doc.nodes[id]));
  }
  if (edState.selectedNodeId && doc.nodes[edState.selectedNodeId]) {
    return [edState.selectedNodeId];
  }
  return doc.rootIds.slice(0, 1);
}

export async function sendContextualDialogueMessage(params: {
  editor: EditorController;
  text: string;
}): Promise<StoredDialogueMessage | null> {
  const cleanText = params.text.trim();
  if (!cleanText) return null;

  const doc = params.editor.store.state.doc;
  const appSettings = appSettingsStore.state;
  const allowedProviders = resolveAllowedCoThinkingProviders(
    doc,
    appSettings.preferredAiProviderId,
  );

  if (allowedProviders.length === 0) {
    const policy = doc.settings.aiAccessPolicy ?? 'enabled';
    const errMsg =
      policy === 'air-gapped'
        ? 'На этой карте включён режим «🔒 Без AI (Air-Gapped)».'
        : policy === 'local-only'
          ? 'Для режима «🏠 Только локально» включите и настройте локальный контур (Ollama / LM Studio).'
          : 'Нет активного провайдера сомыслителя. Проверьте раздел «Интеллект и приватность» в настройках.';
    contextualDialogueStore.setState((prev) => ({ ...prev, error: errMsg }));
    return null;
  }

  const provider = allowedProviders[0]!;
  const thread = ensureMapDialogueThread(doc.id);
  const focusNodeIds = resolveEffectiveDialogueFocusIds(doc, params.editor, thread);
  if (appSettings.aiContextScope === 'focus-subtree' && thread.pinnedFocusNodeIds?.length &&
      !thread.pinnedFocusNodeIds.some(id => Object.hasOwn(doc.nodes, id))) {
    contextualDialogueStore.setState(prev => ({
      ...prev,
      error: 'Закреплённая ветвь удалена. Снимите закрепление и выберите другую ветвь.',
    }));
    return null;
  }
  const playbooks = getRegisteredCoThinkingPlaybooks();
  const activeOptic = resolveActiveEpistemicOptic(doc);
  const customArch = findStudioArchetypePresetById(thread.customArchetypeId, playbooks);
  const effectiveOpticId = activeOptic?.opticId ?? customArch?.preferredOpticId;
  const customDirectives = buildCustomPromptDirectives({
    customOpticId: activeOptic?.isCustomStudioLens
      ? activeOptic.opticId
      : doc.settings.activeCustomOpticId ?? customArch?.preferredOpticId,
    customArchetypeId: customArch?.id,
    extraPacks: playbooks,
  });

  const userMsg: StoredDialogueMessage = {
    id: createId({ entity: 'note', origin: 'manual' }),
    role: 'user',
    content: cleanText,
    createdAt: new Date().toISOString(),
  };

  const threadWithUser: MapDialogueThreadState = {
    ...thread,
    messages: [...thread.messages, userMsg],
  };
  persistThread(threadWithUser);

  if (activeDialogueAbort) {
    activeDialogueAbort.abort();
  }
  const controller = new AbortController();
  activeDialogueAbort = controller;

  contextualDialogueStore.setState((prev) => ({
    ...prev,
    busy: true,
    error: null,
    draftInput: '',
    threadsByMapId: {
      ...prev.threadsByMapId,
      [doc.id]: threadWithUser,
    },
  }));

  const contextPolicy = {
    scope: appSettings.aiContextScope,
    includeNotes: appSettings.aiIncludeNotes,
    includeDocuments: appSettings.aiIncludeDocumentExcerpts,
  };
  const stylePolicy = {
    language: appSettings.aiResponseLanguage,
    density: appSettings.aiNodeDensity,
  };
  const splitDoc = appSettings.aiIncludeDocumentExcerpts
    ? getActiveSplitDocumentForMap(doc.id)
    : null;
  const activeDocument = splitDoc
    ? {
        assetId: splitDoc.assetId,
        fileName: splitDoc.fileName,
        ownerNodeId: splitDoc.ownerNodeId,
        textExcerpt: splitDoc.plainText,
        ...(splitDoc.selectedQuote ? { selectedQuote: splitDoc.selectedQuote } : {}),
      }
    : undefined;

  try {
    let replyText = '';
    let referencedNodeIds: string[] = [];
    let crystallizedProposals: FieldGhostProposal[] = [];

    if (provider.converseOnField) {
      const reply = await provider.converseOnField({
        doc,
        archetype: threadWithUser.archetype,
        opticId: effectiveOpticId,
        focusNodeIds,
        facets: doc.meta.horizon?.facets,
        // Keep the local thread intact, but do not replay content from a previous focus.
        messages: (contextPolicy.scope === 'focus-subtree' ? [userMsg] : threadWithUser.messages).map((m) => ({
          role: m.role,
          content: m.content,
        })),
        activeDocument,
        contextPolicy,
        stylePolicy,
        ...(customDirectives ? { customDirectives } : {}),
        signal: controller.signal,
      });
      replyText = reply.replyText;
      referencedNodeIds = reply.referencedNodeIds;
      crystallizedProposals = customArch
        ? reply.crystallizedProposals.map((p) => ({
            ...p,
            authorName: customArch.name,
            authorColor: customArch.color,
          }))
        : reply.crystallizedProposals;
    } else {
      const collab = getCollabSessionForEditor(params.editor);
      const proposals = await provider.invokeOnField({
        doc,
        archetype: threadWithUser.archetype,
        opticId: effectiveOpticId,
        focusNodeIds,
        facets: doc.meta.horizon?.facets,
        fieldPhase: collab?.store.state.fieldState.phase ?? 'convergence',
        intent: 'custom-question',
        promptNote: cleanText,
        contextPolicy,
        stylePolicy,
        ...(customDirectives ? { customDirectives } : {}),
        signal: controller.signal,
      });
      crystallizedProposals = customArch
        ? proposals.map((p) => ({
            ...p,
            authorName: customArch.name,
            authorColor: customArch.color,
          }))
        : proposals;
      referencedNodeIds = focusNodeIds;
      replyText =
        proposals.length > 0
          ? proposals
              .map((p) => `• ${p.title}${p.rationale ? ` — ${p.rationale}` : ''}`)
              .join('\n')
          : 'Сомыслитель не нашёл новых тезисов для текущего среза ветви.';
    }

    const assistantMsg: StoredDialogueMessage = {
      id: createId({ entity: 'note', origin: 'manual' }),
      role: 'assistant',
      content: replyText,
      createdAt: new Date().toISOString(),
      ...(referencedNodeIds.length > 0 ? { referencedNodeIds } : {}),
      ...(crystallizedProposals.length > 0 ? { crystallizedProposals } : {}),
    };

    const latestThread =
      contextualDialogueStore.state.threadsByMapId[doc.id] ?? threadWithUser;
    const completedThread: MapDialogueThreadState = {
      ...latestThread,
      messages: [...latestThread.messages, assistantMsg],
    };
    persistThread(completedThread);

    if (activeDialogueAbort === controller) {
      activeDialogueAbort = null;
    }
    contextualDialogueStore.setState((prev) => ({
      ...prev,
      busy: false,
      error: null,
      threadsByMapId: {
        ...prev.threadsByMapId,
        [doc.id]: completedThread,
      },
    }));
    return assistantMsg;
  } catch (err) {
    if (activeDialogueAbort === controller) {
      activeDialogueAbort = null;
    }
    if (controller.signal.aborted) {
      contextualDialogueStore.setState((prev) => ({ ...prev, busy: false }));
      return null;
    }
    const message = err instanceof Error ? err.message : String(err);
    contextualDialogueStore.setState((prev) => ({
      ...prev,
      busy: false,
      error: message,
    }));
    return null;
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function appendDialogueExcerptToNodeNotes(params: {
  editor: EditorController;
  nodeId: string;
  excerptText: string;
}): boolean {
  const clean = params.excerptText.trim();
  if (!clean) return false;
  const doc = params.editor.store.state.doc;
  if (!doc.nodes[params.nodeId]) return false;

  const htmlParagraph = `<p><strong>✦ Выжимка диалога:</strong> ${escapeHtml(clean)}</p>`;
  params.editor.applyDocMutation('Добавление выжимки диалога в заметку узла', (draft) => {
    const target = draft.nodes[params.nodeId];
    if (!target) return;
    const prev = target.attachments.notesHtml?.trim() ?? '';
    target.attachments.notesHtml = prev ? `${prev}${htmlParagraph}` : htmlParagraph;
  });
  return true;
}
