// SPDX-License-Identifier: Apache-2.0

import { Store } from '@tanstack/store';
import {
  collectUngroupedCaptureBubbleIds,
  splitSpeechTranscriptIntoAtomicSeeds,
} from '../../core/model/horizon';
import type {
  AtomicVoiceSeedDraft,
  BubbleConstellationDraft,
  FieldGhostProposal,
  MapDocument,
} from '../../core/model/types';
import { resolveAllowedVoiceTranscribers } from '../../core/plugins/registry';
import { appSettingsStore } from '../../core/store/appSettingsStore';
import type { EditorController } from '../../core/store/editorStore';
import { bumpOnboardingSignal } from '../../core/store/onboardingStore';
import { getCollabSessionForEditor } from './collabSession';

export const CONSTELLATION_PALETTE = [
  '#38bdf8',
  '#a78bfa',
  '#34d399',
  '#fbbf24',
  '#f472b6',
  '#fb923c',
] as const;

export interface EtherealConstellationItem {
  /** Идентификатор будущего родительского кластера (сохраняется при прививке, включая Authority ProID) */
  id: string;
  parentId: string;
  title: string;
  rationale?: string;
  color: string;
  enabled: boolean;
  candidateMemberIds: string[];
  activeMemberIds: string[];
}

export type VoicePlantingFlowMode = 'basket' | 'live-pop';

export interface VoiceCaptureMapState {
  lastPlantedId?: string;
  panelOpen: boolean;
  recording: boolean;
  recordingEngine: 'web-speech' | 'media-recorder' | null;
  busyAtomizing: boolean;
  flowMode: VoicePlantingFlowMode;
  interimText: string;
  rawTranscriptDraft: string;
  pendingSeeds: AtomicVoiceSeedDraft[];
  error: string | null;
}

export interface FastCaptureWave3StoreState {
  busyConstellationsByMapId: Record<string, boolean>;
  constellationErrorByMapId: Record<string, string | null>;
  constellationsByMapId: Record<string, EtherealConstellationItem[]>;
  voiceByMapId: Record<string, VoiceCaptureMapState>;
}

export const DEFAULT_VOICE_CAPTURE_MAP_STATE: VoiceCaptureMapState = {
  panelOpen: false,
  recording: false,
  recordingEngine: null,
  busyAtomizing: false,
  flowMode: 'basket',
  interimText: '',
  rawTranscriptDraft: '',
  pendingSeeds: [],
  error: null,
};

export const fastCaptureWave3Store = new Store<FastCaptureWave3StoreState>({
  busyConstellationsByMapId: {},
  constellationErrorByMapId: {},
  constellationsByMapId: {},
  voiceByMapId: {},
});

fastCaptureWave3Store.subscribe(() => {
  bumpOnboardingSignal();
});

interface ActiveVoiceSessionHandle {
  stop: () => void;
}

const activeVoiceHandlesByMapId = new Map<string, ActiveVoiceSessionHandle>();

export function getVoiceStateForMap(
  mapId: string,
  state: FastCaptureWave3StoreState = fastCaptureWave3Store.state,
): VoiceCaptureMapState {
  return state.voiceByMapId[mapId] ?? DEFAULT_VOICE_CAPTURE_MAP_STATE;
}

function patchVoiceState(
  mapId: string,
  updater: (prev: VoiceCaptureMapState) => VoiceCaptureMapState,
): void {
  fastCaptureWave3Store.setState((prev) => {
    const current = prev.voiceByMapId[mapId] ?? DEFAULT_VOICE_CAPTURE_MAP_STATE;
    return {
      ...prev,
      voiceByMapId: {
        ...prev.voiceByMapId,
        [mapId]: updater(current),
      },
    };
  });
}

function mapProposalsToGroundedConstellations(params: {
  doc: MapDocument;
  anchorParentId: string;
  candidateBubbleIds: readonly string[];
  proposals: readonly FieldGhostProposal[];
}): EtherealConstellationItem[] {
  const { doc, anchorParentId, candidateBubbleIds, proposals } = params;
  const candidateSet = new Set(candidateBubbleIds);
  const assignedSet = new Set<string>();
  const items: EtherealConstellationItem[] = [];

  proposals.forEach((prop, idx) => {
    const cleanTitle = prop.title.trim();
    if (!cleanTitle) return;
    const groundedMembers = Array.from(new Set(prop.sourceNodeIds ?? [])).filter(
      (id) => candidateSet.has(id) && !assignedSet.has(id),
    );
    for (const mid of groundedMembers) {
      assignedSet.add(mid);
    }
    items.push({
      id: prop.id,
      parentId: anchorParentId,
      title: cleanTitle,
      ...(prop.rationale?.trim() ? { rationale: prop.rationale.trim() } : {}),
      color: CONSTELLATION_PALETTE[idx % CONSTELLATION_PALETTE.length]!,
      enabled: true,
      candidateMemberIds: groundedMembers,
      activeMemberIds: groundedMembers,
    });
  });

  // Если провайдер (например, локальная малая модель) вернул названия кластеров, но не заполнил sourceNodeIds —
  // бережно распределяем нераспределённые сырые пузыри по лексическому пересечению или равномерным группам.
  const unassigned = candidateBubbleIds.filter((id) => !assignedSet.has(id));
  const anyGrounded = items.some((item) => item.candidateMemberIds.length > 0);

  if (!anyGrounded && items.length > 0 && unassigned.length > 0) {
    for (const bid of unassigned) {
      const bubbleText = (doc.nodes[bid]?.text ?? '').toLowerCase();
      const bubbleTokens = bubbleText.split(/\s+/).filter((w) => w.length >= 4);
      let bestIdx = 0;
      let bestScore = -1;
      items.forEach((item, idx) => {
        const hay = `${item.title} ${item.rationale ?? ''}`.toLowerCase();
        const score = bubbleTokens.reduce((acc, tok) => acc + (hay.includes(tok) ? 2 : 0), 0);
        if (score > bestScore) {
          bestScore = score;
          bestIdx = idx;
        }
      });
      if (bestScore <= 0) {
        // Равномерная балансировка при нулевом лексическом совпадении
        bestIdx = items.reduce(
          (minIdx, cur, curIdx, arr) =>
            cur.candidateMemberIds.length < arr[minIdx]!.candidateMemberIds.length
              ? curIdx
              : minIdx,
          0,
        );
      }
      items[bestIdx]!.candidateMemberIds.push(bid);
      items[bestIdx]!.activeMemberIds.push(bid);
    }
  }

  return items.filter((item) => item.candidateMemberIds.length > 0);
}

/**
 * Запрашивает у активного AI-сомыслителя Эфирные созвездия (`fast-capture-constellations`)
 * поверх негруппированных пузырей БЕЗ перемещения или переподвешивания узлов карты.
 */
export async function proposeFastCaptureConstellations(params: {
  editor: EditorController;
  targetParentId?: string;
}): Promise<EtherealConstellationItem[]> {
  const { editor, targetParentId } = params;
  const doc = editor.store.state.doc;
  const mapId = doc.id;

  if ((doc.settings.aiAccessPolicy ?? 'enabled') === 'air-gapped') {
    return [];
  }

  const manager = getCollabSessionForEditor(editor);
  if (!manager) return [];

  const { anchorParentId, bubbleIds } = collectUngroupedCaptureBubbleIds(doc, targetParentId);
  if (bubbleIds.length < 2) {
    fastCaptureWave3Store.setState((prev) => ({
      ...prev,
      constellationErrorByMapId: {
        ...prev.constellationErrorByMapId,
        [mapId]: 'Добавьте хотя бы 2 негруппированных пузыря для намечивания созвездий.',
      },
    }));
    return [];
  }

  fastCaptureWave3Store.setState((prev) => ({
    ...prev,
    busyConstellationsByMapId: { ...prev.busyConstellationsByMapId, [mapId]: true },
    constellationErrorByMapId: { ...prev.constellationErrorByMapId, [mapId]: null },
  }));

  try {
    const proposals = await manager.invokeSpatialIntent({
      intent: 'fast-capture-constellations',
      focusNodeIds: bubbleIds,
      publishProposals: false,
    });

    const latestDoc = editor.store.state.doc;
    const constellations = mapProposalsToGroundedConstellations({
      doc: latestDoc,
      anchorParentId,
      candidateBubbleIds: bubbleIds.filter((id) => Boolean(latestDoc.nodes[id])),
      proposals,
    });

    fastCaptureWave3Store.setState((prev) => ({
      ...prev,
      busyConstellationsByMapId: { ...prev.busyConstellationsByMapId, [mapId]: false },
      constellationsByMapId: { ...prev.constellationsByMapId, [mapId]: constellations },
      constellationErrorByMapId: {
        ...prev.constellationErrorByMapId,
        [mapId]:
          constellations.length === 0
            ? 'Сомыслитель не выделил созвездий для текущих пузырей.'
            : null,
      },
    }));
    return constellations;
  } catch (err) {
    fastCaptureWave3Store.setState((prev) => ({
      ...prev,
      busyConstellationsByMapId: { ...prev.busyConstellationsByMapId, [mapId]: false },
      constellationErrorByMapId: {
        ...prev.constellationErrorByMapId,
        [mapId]: err instanceof Error ? err.message : 'Ошибка синтеза созвездий',
      },
    }));
    return [];
  }
}

export function toggleConstellationEnabled(mapId: string, constellationId: string): void {
  fastCaptureWave3Store.setState((prev) => ({
    ...prev,
    constellationsByMapId: {
      ...prev.constellationsByMapId,
      [mapId]: (prev.constellationsByMapId[mapId] ?? []).map((item) =>
        item.id === constellationId ? { ...item, enabled: !item.enabled } : item,
      ),
    },
  }));
}

export function renameConstellationDraft(
  mapId: string,
  constellationId: string,
  title: string,
): void {
  fastCaptureWave3Store.setState((prev) => ({
    ...prev,
    constellationsByMapId: {
      ...prev.constellationsByMapId,
      [mapId]: (prev.constellationsByMapId[mapId] ?? []).map((item) =>
        item.id === constellationId ? { ...item, title } : item,
      ),
    },
  }));
}

export function toggleConstellationMemberBubble(
  mapId: string,
  constellationId: string,
  bubbleNodeId: string,
): void {
  fastCaptureWave3Store.setState((prev) => ({
    ...prev,
    constellationsByMapId: {
      ...prev.constellationsByMapId,
      [mapId]: (prev.constellationsByMapId[mapId] ?? []).map((item) => {
        if (item.id !== constellationId) return item;
        const exists = item.activeMemberIds.includes(bubbleNodeId);
        const nextActive = exists
          ? item.activeMemberIds.filter((id) => id !== bubbleNodeId)
          : [...item.activeMemberIds, bubbleNodeId];
        return {
          ...item,
          activeMemberIds: nextActive,
        };
      }),
    },
  }));
}

export function clearFastCaptureConstellations(mapId: string): void {
  fastCaptureWave3Store.setState((prev) => {
    const nextMap = { ...prev.constellationsByMapId };
    const nextErr = { ...prev.constellationErrorByMapId };
    delete nextMap[mapId];
    delete nextErr[mapId];
    return {
      ...prev,
      constellationsByMapId: nextMap,
      constellationErrorByMapId: nextErr,
    };
  });
}

/**
 * Прививает подтверждённые автором Эфирные созвездия в граф одной атомарной Undo-транзакцией,
 * сохраняя исходные `constellation.id` (включая серверный `Authority ProID`).
 */
export function graftActiveConstellations(params: {
  editor: EditorController;
  onlyConstellationId?: string;
}): string[] {
  const { editor, onlyConstellationId } = params;
  const mapId = editor.store.state.doc.id;
  const all = fastCaptureWave3Store.state.constellationsByMapId[mapId] ?? [];
  const selected = all.filter((item) =>
    onlyConstellationId
      ? item.id === onlyConstellationId && item.activeMemberIds.length > 0
      : item.enabled && item.activeMemberIds.length > 0,
  );
  if (selected.length === 0) return [];

  const drafts: BubbleConstellationDraft[] = selected.map((item) => ({
    id: item.id,
    parentId: item.parentId,
    title: item.title.trim() || 'Кластер идей',
    rationale: item.rationale,
    color: item.color,
    memberNodeIds: item.activeMemberIds,
  }));

  const createdIds = editor.graftBubbleConstellations(drafts);

  if (onlyConstellationId) {
    const graftedMemberSet = new Set(selected.flatMap((s) => s.activeMemberIds));
    fastCaptureWave3Store.setState((prev) => ({
      ...prev,
      constellationsByMapId: {
        ...prev.constellationsByMapId,
        [mapId]: (prev.constellationsByMapId[mapId] ?? [])
          .filter((item) => item.id !== onlyConstellationId)
          .map((item) => ({
            ...item,
            candidateMemberIds: item.candidateMemberIds.filter((id) => !graftedMemberSet.has(id)),
            activeMemberIds: item.activeMemberIds.filter((id) => !graftedMemberSet.has(id)),
          }))
          .filter((item) => item.candidateMemberIds.length > 0),
      },
    }));
  } else {
    clearFastCaptureConstellations(mapId);
  }

  return createdIds;
}

// ============================================================================
// Часть B: Голосовой посев и нарезка устного потока («🎙 Голосовой посев»)
// ============================================================================

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
}

interface BrowserSpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  readonly resultIndex: number;
  readonly results: ArrayLike<BrowserSpeechRecognitionResult>;
}

export interface BrowserSpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export type BrowserSpeechRecognitionConstructor = new () => BrowserSpeechRecognitionLike;

function resolveSpeechRecognitionCtor(): BrowserSpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionConstructor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function setVoicePanelOpen(mapId: string, open: boolean): void {
  if (!open) {
    stopVoiceFastCapture(mapId);
  }
  patchVoiceState(mapId, (prev) => ({
    ...prev,
    panelOpen: open,
    error: open ? prev.error : null,
  }));
}

export function setVoicePlantingFlowMode(mapId: string, flowMode: VoicePlantingFlowMode): void {
  patchVoiceState(mapId, (prev) => ({
    ...prev,
    flowMode,
  }));
}

export function setVoiceTranscriptDraft(mapId: string, rawTranscriptDraft: string): void {
  patchVoiceState(mapId, (prev) => ({
    ...prev,
    rawTranscriptDraft,
    pendingSeeds: [],
  }));
}

export function sliceVoiceTranscriptDraftOffline(mapId: string): AtomicVoiceSeedDraft[] {
  const current = getVoiceStateForMap(mapId);
  const sliced = splitSpeechTranscriptIntoAtomicSeeds(current.rawTranscriptDraft).map((text) => ({
    text,
  }));
  patchVoiceState(mapId, (prev) => ({
    ...prev,
    pendingSeeds: sliced,
    error: sliced.length === 0 ? 'Введите или надиктуйте хотя бы одну фразу.' : null,
  }));
  return sliced;
}

export function removePendingVoiceSeed(mapId: string, index: number): void {
  patchVoiceState(mapId, (prev) => ({
    ...prev,
    pendingSeeds: prev.pendingSeeds.filter((_, idx) => idx !== index),
  }));
}

export function updatePendingVoiceSeedText(mapId: string, index: number, text: string): void {
  patchVoiceState(mapId, (prev) => ({
    ...prev,
    pendingSeeds: prev.pendingSeeds.map((seed, idx) =>
      idx === index ? { ...seed, text } : seed,
    ),
  }));
}

export function plantPendingVoiceSeeds(params: {
  editor: EditorController;
  targetParentId: string;
}): string[] {
  const { editor, targetParentId } = params;
  const mapId = editor.store.state.doc.id;
  const current = getVoiceStateForMap(mapId);
  const seedsToPlant =
    current.pendingSeeds.length > 0
      ? current.pendingSeeds
      : splitSpeechTranscriptIntoAtomicSeeds(current.rawTranscriptDraft).map((text) => ({ text }));

  if (seedsToPlant.length === 0) return [];
  const created = editor.seedAtomicCaptureBubbles({
    targetParentId,
    seeds: seedsToPlant,
  });

  patchVoiceState(mapId, (prev) => ({
    ...prev,
    lastPlantedId: created[0] ?? prev.lastPlantedId,
    rawTranscriptDraft: '',
    interimText: '',
    pendingSeeds: [],
    error: null,
  }));
  return created;
}

/**
 * Ограняет сырой голосовой транскрипт в чистые атомарные пузыри через разрешённый порт
 * `VoiceTranscriberContribution` (сохраняя `Authority ProID` в Pro) либо `voice-stream-atomize` AI-сомыслителя.
 */
export async function atomizeVoiceDraftWithAi(params: {
  editor: EditorController;
  targetParentId: string;
}): Promise<AtomicVoiceSeedDraft[]> {
  const { editor, targetParentId } = params;
  const doc = editor.store.state.doc;
  const mapId = doc.id;
  if ((doc.settings.aiAccessPolicy ?? 'enabled') === 'air-gapped') {
    return [];
  }

  const current = getVoiceStateForMap(mapId);
  const sourceText =
    current.rawTranscriptDraft.trim() ||
    current.pendingSeeds.map((s) => s.text).join('. ').trim();
  if (!sourceText) return [];

  patchVoiceState(mapId, (prev) => ({ ...prev, busyAtomizing: true, error: null }));

  try {
    const language = appSettingsStore.state.aiResponseLanguage;
    const allowedTranscribers = resolveAllowedVoiceTranscribers(doc);

    let seeds: AtomicVoiceSeedDraft[] = [];
    if (allowedTranscribers.length > 0) {
      const res = await allowedTranscribers[0]!.transcribeAndAtomize({
        doc,
        targetNodeId: targetParentId,
        rawTranscript: sourceText,
        language,
      });
      seeds = res.seeds.filter((s) => Boolean(s.text.trim()));
    } else {
      const manager = getCollabSessionForEditor(editor);
      if (manager) {
        const proposals = await manager.invokeSpatialIntent({
          intent: 'voice-stream-atomize',
          focusNodeIds: [targetParentId],
          promptNote: sourceText,
          publishProposals: false,
        });
        seeds = proposals.map((p) => ({ id: p.id, text: p.title }));
      }
    }

    if (seeds.length === 0) {
      seeds = splitSpeechTranscriptIntoAtomicSeeds(sourceText).map((text) => ({ text }));
    }

    patchVoiceState(mapId, (prev) => ({
      ...prev,
      busyAtomizing: false,
      pendingSeeds: seeds,
      error: null,
    }));
    return seeds;
  } catch (err) {
    patchVoiceState(mapId, (prev) => ({
      ...prev,
      busyAtomizing: false,
      error: err instanceof Error ? err.message : 'Не удалось огранить поток речи',
    }));
    return [];
  }
}

export function stopVoiceFastCapture(mapId: string): void {
  const handle = activeVoiceHandlesByMapId.get(mapId);
  if (handle) {
    activeVoiceHandlesByMapId.delete(mapId);
    handle.stop();
  }
  patchVoiceState(mapId, (prev) => ({
    ...prev,
    recording: false,
    recordingEngine: null,
    interimText: '',
  }));
}

/**
 * Запускает потоковый голосовой посев:
 * 1) через браузерный `SpeechRecognition` (`$0 COGS`, работает офлайн/локально);
 * 2) либо через `MediaRecorder` + разрешённый `VoiceTranscriberContribution` с `acceptsAudioBytes: true` (например, удалённый STT-сервис);
 * 3) либо открывает панель устного потока для системной диктовки ОС (`Fn Fn` / `Win+H`) и нарезки монолога.
 */
export async function startVoiceFastCapture(params: {
  editor: EditorController;
  targetParentId: string;
}): Promise<void> {
  const { editor, targetParentId } = params;
  const doc = editor.store.state.doc;
  const mapId = doc.id;

  const policy = doc.settings.aiAccessPolicy ?? 'enabled';
  const isAirGapped = policy === 'air-gapped';

  stopVoiceFastCapture(mapId);
  patchVoiceState(mapId, (prev) => ({
    ...prev,
    panelOpen: true,
    error: null,
  }));

  if (isAirGapped) {
    patchVoiceState(mapId, (prev) => ({
      ...prev,
      recording: false,
      recordingEngine: null,
      error:
        'На карте включён режим «Только локально (Air-Gapped)»: браузерный Web Speech API (облачный STT Chrome/Safari) заблокирован. Используйте офлайн-диктовку ОС (Fn Fn / Win+H) прямо в поле монолога ниже.',
    }));
    return;
  }

  const SpeechCtor = resolveSpeechRecognitionCtor();
  if (SpeechCtor) {
    try {
      const recognition = new SpeechCtor();
      const langPref = appSettingsStore.state.aiResponseLanguage;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang =
        langPref === 'en'
          ? 'en-US'
          : langPref === 'ru'
            ? 'ru-RU'
            : typeof navigator !== 'undefined' && navigator.language
              ? navigator.language
              : 'ru-RU';

      // A delayed end event from a previous recording must not stop a new one.
      const handle: ActiveVoiceSessionHandle = {
        stop: () => {
          try {
            recognition.stop();
          } catch {
            // Already stopped.
          }
        },
      };
      recognition.onresult = (event) => {
        const active = activeVoiceHandlesByMapId.get(mapId);
        if (active && active !== handle) return;
        let interim = '';
        const finalChunks: string[] = [];
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const res = event.results[i];
          const text = res?.[0]?.transcript?.trim() ?? '';
          if (!text) continue;
          if (res.isFinal) {
            finalChunks.push(text);
          } else {
            interim = interim ? `${interim} ${text}` : text;
          }
        }

        if (finalChunks.length > 0) {
          const joinedFinal = finalChunks.join('. ');
          const newSeeds = splitSpeechTranscriptIntoAtomicSeeds(joinedFinal).map((text) => ({
            text,
          }));
          const currentVoice = getVoiceStateForMap(mapId);
          if (currentVoice.flowMode === 'live-pop' && newSeeds.length > 0) {
            const created = editor.seedAtomicCaptureBubbles({
              targetParentId,
              seeds: newSeeds,
            });
            patchVoiceState(mapId, (prev) => ({
              ...prev,
              lastPlantedId: created[0] ?? prev.lastPlantedId,
              interimText: interim,
            }));
            return;
          }

          patchVoiceState(mapId, (prev) => ({
            ...prev,
            interimText: interim,
            rawTranscriptDraft: prev.rawTranscriptDraft
              ? `${prev.rawTranscriptDraft}. ${joinedFinal}`
              : joinedFinal,
            pendingSeeds: [...prev.pendingSeeds, ...newSeeds],
          }));
        } else {
          patchVoiceState(mapId, (prev) => ({
            ...prev,
            interimText: interim,
          }));
        }
      };

      recognition.onerror = (ev) => {
        if (activeVoiceHandlesByMapId.get(mapId) !== handle) return;
        patchVoiceState(mapId, (prev) => ({
          ...prev,
          recording: false,
          recordingEngine: null,
          interimText: '',
          error: ev.error ? `Микрофон: ${ev.error}` : 'Ошибка распознавания речи',
        }));
      };

      recognition.onend = () => {
        if (activeVoiceHandlesByMapId.get(mapId) !== handle) return;
        activeVoiceHandlesByMapId.delete(mapId);
        patchVoiceState(mapId, (prev) => ({
          ...prev,
          recording: false,
          recordingEngine: null,
          interimText: '',
        }));
      };

      activeVoiceHandlesByMapId.set(mapId, handle);
      patchVoiceState(mapId, (prev) => ({
        ...prev,
        recording: true,
        recordingEngine: 'web-speech',
        interimText: '',
      }));
      recognition.start();
      return;
    } catch {
      activeVoiceHandlesByMapId.delete(mapId);
    }
  }

  // Fallback Tier 2: запись аудио через MediaRecorder для серверного/локального STT порта (`acceptsAudioBytes: true`)
  const audioTranscriber = resolveAllowedVoiceTranscribers(doc).find((t) => t.acceptsAudioBytes);
  if (
    audioTranscriber &&
    typeof navigator !== 'undefined' &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function' &&
    typeof MediaRecorder !== 'undefined'
  ) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!getVoiceStateForMap(mapId).panelOpen) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        if (chunks.length === 0) return;
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: mimeType });
        const buf = await blob.arrayBuffer();
        const audioBytes = new Uint8Array(buf);

        patchVoiceState(mapId, (prev) => ({
          ...prev,
          recording: false,
          recordingEngine: null,
          busyAtomizing: true,
        }));

        try {
          const result = await audioTranscriber.transcribeAndAtomize({
            doc: editor.store.state.doc,
            targetNodeId: targetParentId,
            audioBytes,
            mimeType,
            language: appSettingsStore.state.aiResponseLanguage,
          });
          const latestFlow = getVoiceStateForMap(mapId).flowMode;
          if (latestFlow === 'live-pop' && result.seeds.length > 0) {
            const created = editor.seedAtomicCaptureBubbles({
              targetParentId,
              seeds: result.seeds,
            });
            patchVoiceState(mapId, (prev) => ({
              ...prev,
              lastPlantedId: created[0] ?? prev.lastPlantedId,
              busyAtomizing: false,
              rawTranscriptDraft: '',
              pendingSeeds: [],
            }));
          } else {
            patchVoiceState(mapId, (prev) => ({
              ...prev,
              busyAtomizing: false,
              rawTranscriptDraft: result.transcript || prev.rawTranscriptDraft,
              pendingSeeds: [...prev.pendingSeeds, ...result.seeds],
            }));
          }
        } catch (err) {
          patchVoiceState(mapId, (prev) => ({
            ...prev,
            busyAtomizing: false,
            error: err instanceof Error ? err.message : 'Ошибка транскрибации аудио',
          }));
        }
      };

      activeVoiceHandlesByMapId.set(mapId, {
        stop: () => {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        },
      });
      patchVoiceState(mapId, (prev) => ({
        ...prev,
        recording: true,
        recordingEngine: 'media-recorder',
      }));
      recorder.start();
      return;
    } catch (err) {
      patchVoiceState(mapId, (prev) => ({
        ...prev,
        recording: false,
        recordingEngine: null,
        error:
          err instanceof Error
            ? `Доступ к микрофону: ${err.message}`
            : 'Не удалось открыть микрофон',
      }));
      return;
    }
  }
}

export function clearFastCaptureWave3ForMap(mapId: string): void {
  stopVoiceFastCapture(mapId);
  clearFastCaptureConstellations(mapId);
  fastCaptureWave3Store.setState((prev) => {
    const nextVoice = { ...prev.voiceByMapId };
    const nextBusy = { ...prev.busyConstellationsByMapId };
    delete nextVoice[mapId];
    delete nextBusy[mapId];
    return {
      ...prev,
      busyConstellationsByMapId: nextBusy,
      voiceByMapId: nextVoice,
    };
  });
}
