// SPDX-License-Identifier: Apache-2.0

import { Store } from '@tanstack/store';
import {
  detectAssumptionsDeterministic,
  resolveEffectiveNodeGrounding,
} from '../../core/model/cognitiveGrounding';
import { createId } from '../../core/model/document';
import {
  buildDeterministicCanopySummary,
  detectDeterministicThesisDrift,
} from '../../core/model/gardenPulseAndLod';
import {
  buildDeterministicWeIntentionCandidates,
  compileSubtreeDeterministicMarkdown,
} from '../../core/model/horizon';
import {
  computeNextStreamSeq,
  sedimentThoughtStreamDeterministic,
} from '../../core/model/streamSedimentation';
import { estimateTensionVectorsDeterministic } from '../../core/model/tensionPoles';
import type {
  FieldGhostProposal,
  GhostProposalMorphology,
  MapDocument,
  MindNode,
  ParticipantFacet,
  StreamSedimentLinkDraft,
  StreamSedimentSeedDraft,
  StreamSedimentationDraft,
  StreamShiftKind,
  TensionPoleVector,
  WeIntentionCandidateDraft,
} from '../../core/model/types';
import { notifyPluginConfigChanged } from '../../core/plugins/registry';
import { getCachedDocumentExcerptsForMap } from '../../core/store/documentTextCache';
import type {
  BranchArtifactSynthesisRequest,
  BranchArtifactSynthesisResult,
  CoThinkingBeaconRequest,
  CoThinkingContextPolicy,
  CoThinkingCustomPromptDirectives,
  CoThinkingDialogueReply,
  CoThinkingDialogueRequest,
  CoThinkingStylePolicy,
  HorizonContextSuggestion,
  HorizonProjectionDraft,
  SystemOneAssumptionCandidate,
  SystemOneCanopyDriftItem,
  SystemOneCanopyDriftRequest,
  SystemOneDetectAssumptionsRequest,
  SystemOneEmbedTextsRequest,
  SystemOneNarrativeGlueRequest,
  SystemOneStreamSedimentRequest,
  SystemOneTensionVectorsRequest,
} from '../../core/plugins/types';
import { assertLoopbackHttpUrl, isLoopbackHttpUrl } from './loopbackGuard';

const LOCAL_AI_STORAGE_KEY = 'mindmapix:local-cothinker-config:v1';

export type LocalLlmEnginePreset = 'ollama' | 'lm-studio';

export interface LocalCoThinkerConfig {
  enabled: boolean;
  preset: LocalLlmEnginePreset;
  baseUrl: string;
  /** Диалоговая модель контура System 2 (рефлексивные сомыслители и Горизонт) */
  model: string;
  /** Выделенная перцептивно-языковая модель контура System 1 (поток, полевые связки, гравитация повторов). Пусто = использовать `model`. */
  systemOneModel?: string;
  /** Опциональная локальная модель эмбеддингов (например, `bge-m3` / `nomic-embed-text`) */
  embeddingModel?: string;
}

export const DEFAULT_LOCAL_COTHINKER_CONFIG: LocalCoThinkerConfig = {
  enabled: false,
  preset: 'ollama',
  baseUrl: 'http://127.0.0.1:11434',
  model: 'qwen2.5:7b',
  systemOneModel: '',
  embeddingModel: '',
};

function loadInitialLocalConfig(): LocalCoThinkerConfig {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_LOCAL_COTHINKER_CONFIG };
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_AI_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LOCAL_COTHINKER_CONFIG };
    const parsed = JSON.parse(raw) as Partial<LocalCoThinkerConfig>;
    const baseUrl =
      typeof parsed.baseUrl === 'string' && isLoopbackHttpUrl(parsed.baseUrl)
        ? parsed.baseUrl.trim().replace(/\/+$/, '')
        : DEFAULT_LOCAL_COTHINKER_CONFIG.baseUrl;
    return {
      enabled: Boolean(parsed.enabled),
      preset: parsed.preset === 'lm-studio' ? 'lm-studio' : 'ollama',
      baseUrl,
      model:
        typeof parsed.model === 'string' && parsed.model.trim()
          ? parsed.model.trim()
          : DEFAULT_LOCAL_COTHINKER_CONFIG.model,
      systemOneModel:
        typeof parsed.systemOneModel === 'string' ? parsed.systemOneModel.trim() : '',
      embeddingModel:
        typeof parsed.embeddingModel === 'string' ? parsed.embeddingModel.trim() : '',
    };
  } catch {
    return { ...DEFAULT_LOCAL_COTHINKER_CONFIG };
  }
}

export const localCoThinkerConfigStore = new Store<LocalCoThinkerConfig>(
  loadInitialLocalConfig(),
);

export function updateLocalCoThinkerConfig(
  patch: Partial<LocalCoThinkerConfig>,
): LocalCoThinkerConfig {
  let nextSnapshot = localCoThinkerConfigStore.state;
  localCoThinkerConfigStore.setState((prev) => {
    const next: LocalCoThinkerConfig = {
      ...prev,
      ...patch,
      baseUrl:
        patch.baseUrl !== undefined ? patch.baseUrl.trim().replace(/\/+$/, '') : prev.baseUrl,
      model: patch.model !== undefined ? patch.model.trim() : prev.model,
      systemOneModel:
        patch.systemOneModel !== undefined
          ? patch.systemOneModel.trim()
          : (prev.systemOneModel ?? ''),
      embeddingModel:
        patch.embeddingModel !== undefined
          ? patch.embeddingModel.trim()
          : (prev.embeddingModel ?? ''),
    };
    nextSnapshot = next;
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(LOCAL_AI_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
    }
    return next;
  });
  notifyPluginConfigChanged();
  return nextSnapshot;
}

export function isLocalCoThinkerConfigured(
  cfg: LocalCoThinkerConfig = localCoThinkerConfigStore.state,
): boolean {
  return Boolean(
    cfg.enabled &&
      (cfg.model.trim() || cfg.systemOneModel?.trim()) &&
      isLoopbackHttpUrl(cfg.baseUrl),
  );
}

export function resolveLocalSystemOneModelName(
  cfg: LocalCoThinkerConfig = localCoThinkerConfigStore.state,
): string {
  return cfg.systemOneModel?.trim() || cfg.model.trim();
}

function stripHtmlPlain(html: string | undefined): string | undefined {
  if (!html) return undefined;
  const text = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text ? text.slice(0, 220) : undefined;
}

// Ancestors are context, never starting points for expanding neighbouring branches.
function branchIds(doc: MapDocument, focus: readonly string[], limit: number): Set<string> {
  const selected = new Set<string>();
  const queue: string[] = [];
  for (const id of focus) {
    if (!Object.hasOwn(doc.nodes, id) || selected.has(id)) continue;
    selected.add(id);
    queue.push(id);
    if (selected.size === limit) break;
  }
  if (!queue.length) throw new Error('Выберите ветвь для запроса к ИИ.');
  for (const id of queue) {
    let parent = doc.nodes[id].parentId;
    while (parent && selected.size < limit && !selected.has(parent) && Object.hasOwn(doc.nodes, parent)) {
      selected.add(parent);
      parent = doc.nodes[parent].parentId;
    }
  }
  const queued = new Set(queue);
  // Only explicit selections and their descendants enter this queue.
  for (let i = 0; i < queue.length && selected.size < limit; i++) {
    const id = queue[i];
    for (const child of doc.nodes[id].childrenIds) {
      if (queued.has(child) || doc.nodes[child]?.parentId !== id) continue;
      queued.add(child);
      selected.add(child);
      queue.push(child);
      if (selected.size === limit) break;
    }
  }
  return selected;
}

function neighborhoodIds(doc: MapDocument, focusNodeIds: readonly string[], limit: number) {
  const selectedIds = new Set<string>();
  const queue: string[] = [];

  const enqueue = (id: string | null | undefined) => {
    if (!id || selectedIds.has(id) || !doc.nodes[id] || selectedIds.size >= limit) return;
    selectedIds.add(id);
    queue.push(id);
  };

  for (const rid of doc.rootIds) enqueue(rid);
  for (const fid of focusNodeIds) {
    let cur: MindNode | undefined = doc.nodes[fid];
    const path = new Set<string>();
    while (cur && selectedIds.size < limit && !path.has(cur.id)) {
      path.add(cur.id);
      enqueue(cur.id);
      cur = cur.parentId ? doc.nodes[cur.parentId] : undefined;
    }
  }

  let idx = 0;
  while (idx < queue.length && selectedIds.size < limit) {
    const id = queue[idx]!;
    idx += 1;
    const node = doc.nodes[id];
    if (!node) continue;
    for (const cid of node.childrenIds) enqueue(cid);
  }

  return selectedIds;
}

function activeDocumentForContext(
  req: CoThinkingBeaconRequest | CoThinkingDialogueRequest,
  ids: Set<string>,
) {
  const file = req.activeDocument;
  if (!file || req.contextPolicy?.includeDocuments === false) return undefined;
  if (req.contextPolicy?.scope !== 'focus-subtree') return file;
  const owner = file.ownerNodeId;
  return owner && ids.has(owner) &&
    req.doc.nodes[owner].attachments.attachedFiles?.some(item => item.assetId === file.assetId)
    ? file : undefined;
}

export function serializeCompactLocalContext(
  doc: MapDocument,
  focusNodeIds: readonly string[],
  policy?: CoThinkingContextPolicy,
) {
  const maxNodes = policy?.scope === 'focus-subtree' ? 40 : 220;
  const includeNotes = policy?.includeNotes ?? true;
  const restricted = policy?.scope === 'focus-subtree';
  const selectedIds = restricted
    ? branchIds(doc, focusNodeIds, maxNodes)
    : neighborhoodIds(doc, focusNodeIds, maxNodes);
  const nodes = Array.from(selectedIds)
    .map((id) => doc.nodes[id])
    .filter((n): n is MindNode => Boolean(n))
    .map((n) => {
      const note = includeNotes ? stripHtmlPlain(n.attachments?.notesHtml) : undefined;
      return {
        id: n.id,
        parentId: n.parentId && selectedIds.has(n.parentId) ? n.parentId : null,
        text: n.text?.trim() || 'Узел',
        ...(note ? { note } : {}),
      };
    });

  let cachedDocExcerpts: Record<string, string> | undefined;
  if (policy?.includeDocuments !== false) {
    const cached = getCachedDocumentExcerptsForMap(doc.id);
    if (!restricted) cachedDocExcerpts = cached;
    else {
      const assets = new Set(nodes.flatMap(n =>
        doc.nodes[n.id].attachments.attachedFiles?.map(f => f.assetId) ?? []));
      cachedDocExcerpts = Object.fromEntries(Object.entries(cached).filter(([id]) => assets.has(id)));
    }
  }
  return {
    mapTitle: restricted ? nodes[0].text : doc.meta.title || 'MindMap',
    intention: restricted ? undefined : doc.meta.horizon?.intention,
    focusNodeIds: focusNodeIds.filter(id => selectedIds.has(id)),
    nodes,
    ...(cachedDocExcerpts ? { cachedDocExcerpts } : {}),
  };
}

function parseLooseJson<T>(raw: string): T {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  const slice =
    firstBrace >= 0 && lastBrace > firstBrace
      ? candidate.slice(firstBrace, lastBrace + 1)
      : candidate;
  return JSON.parse(slice) as T;
}

export async function discoverLocalLoopbackModels(
  config: Pick<LocalCoThinkerConfig, 'baseUrl'>,
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<string[]> {
  const safeBase = assertLoopbackHttpUrl(config.baseUrl);

  // 1. Пробуем стандартный OpenAI-compatible `/v1/models` (поддерживается и Ollama, и LM Studio, и llama.cpp)
  try {
    const res = await fetchImpl(`${safeBase}/v1/models`, {
      method: 'GET',
      headers: { accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as { data?: Array<{ id?: string }> };
      const models = (data.data ?? [])
        .map((m) => m.id?.trim())
        .filter((id): id is string => Boolean(id));
      if (models.length > 0) return models;
    }
  } catch {
    // Пробуем нативный эндпоинт Ollama `/api/tags`
  }

  const ollamaRes = await fetchImpl(`${safeBase}/api/tags`, {
    method: 'GET',
    headers: { accept: 'application/json' },
  });
  if (!ollamaRes.ok) {
    throw new Error(`Локальный сервер ответил HTTP ${ollamaRes.status}`);
  }
  const ollamaJson = (await ollamaRes.json()) as { models?: Array<{ name?: string }> };
  return (ollamaJson.models ?? [])
    .map((m) => m.name?.trim())
    .filter((name): name is string => Boolean(name));
}

async function runLocalChatCompletionJson<T>(params: {
  config: LocalCoThinkerConfig;
  modelOverride?: string;
  systemPrompt: string;
  userPayload: unknown;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<T> {
  const safeBase = assertLoopbackHttpUrl(params.config.baseUrl);
  const effectiveModel = params.modelOverride?.trim() || params.config.model;
  const fetchFn = params.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const messages = [
    { role: 'system', content: params.systemPrompt },
    { role: 'user', content: JSON.stringify(params.userPayload) },
  ];

  const sendOpenAiChat = async (includeResponseFormat: boolean) => {
    const payload: Record<string, unknown> = {
      model: effectiveModel,
      temperature: 0.35,
      messages,
    };
    if (includeResponseFormat) {
      payload.response_format = { type: 'json_object' };
    }
    return fetchFn(`${safeBase}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: params.signal,
      body: JSON.stringify(payload),
    });
  };

  // LM Studio отклоняет response_format: { type: 'json_object' } с HTTP 400 (требует json_schema или plain prompt).
  const initialUseResponseFormat = params.config.preset !== 'lm-studio';
  let openAiRes = await sendOpenAiChat(initialUseResponseFormat);

  if (openAiRes.status === 400 && initialUseResponseFormat) {
    // Повторяем запрос без response_format (совместимость с LM Studio, llama.cpp и кастомными серверами)
    openAiRes = await sendOpenAiChat(false);
  }

  if (openAiRes.status === 404) {
    // Fallback на нативный `/api/chat` старых сборок Ollama
    const nativeRes = await fetchFn(`${safeBase}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: params.signal,
      body: JSON.stringify({
        model: effectiveModel,
        stream: false,
        format: 'json',
        messages,
      }),
    });
    if (!nativeRes.ok) {
      throw new Error(`Local LLM HTTP ${nativeRes.status}`);
    }
    const nativeJson = (await nativeRes.json()) as { message?: { content?: string } };
    return parseLooseJson<T>(nativeJson.message?.content ?? '{}');
  }

  if (!openAiRes.ok) {
    throw new Error(`Local LLM HTTP ${openAiRes.status}`);
  }
  const openAiJson = (await openAiRes.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return parseLooseJson<T>(openAiJson.choices?.[0]?.message?.content ?? '{}');
}

function buildStyleInstruction(style?: CoThinkingStylePolicy): string {
  const lang =
    style?.language === 'ru'
      ? 'Отвечай строго на русском языке.'
      : style?.language === 'en'
        ? 'Respond strictly in English.'
        : 'Отвечай на языке заголовков узлов карты.';
  const density =
    style?.density === 'detailed'
      ? 'Формулируй содержательные тезисы (6–14 слов).'
      : 'Формулируй заголовки узлов лаконично (3–7 слов), а пояснение выноси в rationale.';
  return `${lang} ${density}`;
}

function buildCustomDirectivesInstruction(
  directives?: CoThinkingCustomPromptDirectives,
): string {
  if (!directives) return '';
  const parts: string[] = [];
  if (directives.customArchetypeName && directives.customArchetypePersonaPrompt) {
    parts.push(
      `АКТИВНЫЙ КАСТОМНЫЙ АРХЕТИП «${directives.customArchetypeName}»: ${directives.customArchetypePersonaPrompt}`,
    );
  }
  if (directives.customOpticName && directives.customOpticAnglePrompt) {
    parts.push(
      `АКТИВНАЯ МЕТОДОЛОГИЧЕСКАЯ ОПТИКА «${directives.customOpticName}»: ${directives.customOpticAnglePrompt}`,
    );
  }
  return parts.length > 0 ? `${parts.join(' ')} ` : '';
}

export async function invokeLocalCoThinkerField(
  req: CoThinkingBeaconRequest,
  config: LocalCoThinkerConfig = localCoThinkerConfigStore.state,
  fetchImpl?: typeof fetch,
): Promise<FieldGhostProposal[]> {
  const context = serializeCompactLocalContext(req.doc, req.focusNodeIds, req.contextPolicy);
  const validIds = new Set(context.nodes.map(n => n.id));
  const fallbackAnchor =
    req.focusNodeIds.find((id) => validIds.has(id)) ?? req.doc.rootIds[0];

  const intentHint =
    req.intent === 'unfold'
      ? 'Разверни фокусный узел в 2–3 дочерних побега (morphology: "branch-sprout").'
      : req.intent === 'optic-challenge'
        ? `Найди слепое пятно, противоречие или скрытое допущение${req.opticId ? ` через оптику ${req.opticId.toUpperCase()}` : ''}.`
        : req.intent === 'soil-questions'
          ? 'Предложи 2–3 исследовательских вопроса-семени (morphology: "soil-seed").'
          : req.intent === 'bridge-selection'
            ? 'Найди связующий системный мост между фокусными узлами (morphology: "cross-bridge").'
            : req.intent === 'synthesize-cluster'
              ? 'Обобщи выбранные узлы в единый интегрирующий побег (morphology: "branch-sprout").'
              : req.intent === 'document-extract' || req.intent === 'document-submap'
                ? 'Выдели из открытого документа activeDocument 2–4 ключевых структурных тезиса с дочерними childSeeds.'
                : req.intent === 'document-verify'
                  ? 'Сверь утверждения фокусной ветви с открытым первоисточником activeDocument и отметь подтверждения или расхождения (morphology: "soil-seed").'
                  : req.intent === 'quote-crystallize'
                    ? 'Кристаллизуй выделенную цитату activeDocument.selectedQuote в 1–2 лаконичных побега.'
                    : req.intent === 'fast-capture-constellations'
                      ? 'Сгруппируй сырые пузыри из focusNodeIds в 2–4 тематических созвездия (morphology: "branch-sprout", title: короткое название кластера 2–5 слов, sourceNodeIds: точные id пузырей из этой группы).'
                      : req.intent === 'voice-stream-atomize'
                        ? 'Нарежь устный поток мыслей из promptNote на 2–8 чистых атомарных пузырей без слов-паразитов (morphology: "branch-sprout", title: 3–8 слов на одну мысль).'
                        : req.intent === 'crystallize-intention'
                          ? 'Кристаллизуй 2–3 варианта общего Мы-Намерения из личных граней facets и ключевых ветвей карты (morphology: "horizon-whisper", title: ёмкая формулировка намерения).'
                          : req.intent === 'red-team-assumptions'
                            ? 'Ты критик Red Team: найди 1–2 упущенных автором скрытых критических допущения, от которых зависит цель (morphology: "soil-seed", краткий тезис + rationale).'
                            : req.intent === 'triz-split'
                              ? 'Ты Держатель Оптики (ТРИЗ): предложи 2–3 способа расщепить системное противоречие во времени, пространстве или по условию (morphology: "branch-sprout").'
                              : 'Предложи 1–3 бережных побега по запросу пользователя.';

  const parsed = await runLocalChatCompletionJson<{
    proposals?: Array<{
      morphology?: string;
      anchorNodeId?: string;
      secondaryNodeId?: string;
      sourceNodeIds?: string[];
      title?: string;
      rationale?: string;
      childSeeds?: string[];
    }>;
  }>({
    config,
    systemPrompt:
      `Ты локальный сомыслитель карты (${req.customDirectives?.customArchetypeName ?? req.archetype}). ` +
      `${buildCustomDirectivesInstruction(req.customDirectives)}${intentHint} ${buildStyleInstruction(req.stylePolicy)} ` +
      'Верни строго JSON {"proposals":[{"morphology":"branch-sprout"|"soil-seed"|"cross-bridge","anchorNodeId":"...","secondaryNodeId":"...","sourceNodeIds":["..."],"title":"...","rationale":"...","childSeeds":["..."]}]} только с реальными id узлов.',
    userPayload: {
      intent: req.intent,
      opticId: req.opticId,
      ...(req.customDirectives ? { customDirectives: req.customDirectives } : {}),
      promptNote: req.promptNote,
      activeDocument: activeDocumentForContext(req, validIds),
      context,
    },
    signal: req.signal,
    fetchImpl,
  });

  const nowIso = new Date().toISOString();
  const maxProposals = req.intent === 'voice-stream-atomize' ? 8 : 5;
  return (parsed.proposals ?? [])
    .filter((p) => Boolean(p && typeof p.title === 'string' && p.title.trim()))
    .slice(0, maxProposals)
    .map((cand) => {
      const rawMorph = cand.morphology;
      const morphology: GhostProposalMorphology =
        rawMorph === 'soil-seed' ||
        rawMorph === 'cross-bridge' ||
        rawMorph === 'horizon-whisper'
          ? rawMorph
          : 'branch-sprout';
      const anchorNodeId =
        cand.anchorNodeId && validIds.has(cand.anchorNodeId)
          ? cand.anchorNodeId
          : fallbackAnchor;
      const secondaryNodeId =
        morphology === 'cross-bridge' &&
        cand.secondaryNodeId &&
        validIds.has(cand.secondaryNodeId) &&
        cand.secondaryNodeId !== anchorNodeId
          ? cand.secondaryNodeId
          : req.focusNodeIds[1] &&
              validIds.has(req.focusNodeIds[1]) &&
              req.focusNodeIds[1] !== anchorNodeId
            ? req.focusNodeIds[1]
            : undefined;
      const effectiveMorph: GhostProposalMorphology =
        morphology === 'cross-bridge' && (!anchorNodeId || !secondaryNodeId)
          ? 'branch-sprout'
          : morphology;
      const groundedSources = (cand.sourceNodeIds ?? []).filter((id) => validIds.has(id));

      return {
        id: createId({ entity: 'node', origin: 'ai-synthesized' }),
        morphology: effectiveMorph,
        authorId: `local-${req.customDirectives?.customArchetypeId ?? req.archetype}`,
        authorName: req.customDirectives?.customArchetypeName
          ? `${req.customDirectives.customArchetypeName} (${config.model})`
          : `Локальный (${config.model})`,
        authorKind: 'agent',
        authorArchetype: req.archetype,
        authorColor: '#10b981',
        ...(req.opticId ? { opticId: req.opticId } : {}),
        ...(anchorNodeId ? { anchorNodeId } : {}),
        ...(effectiveMorph === 'cross-bridge' && secondaryNodeId ? { secondaryNodeId } : {}),
        ...(groundedSources.length > 0 ? { sourceNodeIds: groundedSources } : {}),
        title: cand.title!.trim(),
        ...(cand.rationale?.trim() ? { rationale: cand.rationale.trim() } : {}),
        ...(Array.isArray(cand.childSeeds) && cand.childSeeds.length > 0
          ? {
              childSeeds: cand.childSeeds
                .filter((s): s is string => typeof s === 'string' && Boolean(s.trim()))
                .slice(0, 4),
            }
          : {}),
        createdAt: nowIso,
      };
    });
}

export async function converseLocalCoThinkerField(
  req: CoThinkingDialogueRequest,
  config: LocalCoThinkerConfig = localCoThinkerConfigStore.state,
  fetchImpl?: typeof fetch,
): Promise<CoThinkingDialogueReply> {
  const context = serializeCompactLocalContext(req.doc, req.focusNodeIds, req.contextPolicy);
  const validIds = new Set(context.nodes.map(n => n.id));
  const fallbackAnchor =
    req.focusNodeIds.find((id) => validIds.has(id)) ?? req.doc.rootIds[0];

  const parsed = await runLocalChatCompletionJson<{
    replyText?: string;
    referencedNodeIds?: string[];
    proposals?: Array<{
      morphology?: string;
      anchorNodeId?: string;
      sourceNodeIds?: string[];
      title?: string;
      rationale?: string;
    }>;
  }>({
    config,
    systemPrompt:
      `Ты собеседник-сомыслитель у ветви карты (${req.customDirectives?.customArchetypeName ?? req.archetype}${req.opticId ? `, оптика ${req.opticId.toUpperCase()}` : ''}). ` +
      `${buildCustomDirectivesInstruction(req.customDirectives)}${buildStyleInstruction(req.stylePolicy)} ` +
      'Дай содержательный ответ в "replyText" и выдели 1–2 готовых к высадке тезиса в "proposals". Строго JSON {"replyText":"...","referencedNodeIds":["..."],"proposals":[{"title":"...","rationale":"...","morphology":"branch-sprout"|"soil-seed"}]}.',
    userPayload: {
      ...(req.customDirectives ? { customDirectives: req.customDirectives } : {}),
      activeDocument: activeDocumentForContext(req, validIds),
      context,
      messages: req.messages.slice(req.contextPolicy?.scope === 'focus-subtree' ? -1 : -12),
    },
    signal: req.signal,
    fetchImpl,
  });

  const nowIso = new Date().toISOString();
  const referencedNodeIds = Array.from(
    new Set((parsed.referencedNodeIds ?? req.focusNodeIds).filter((id) => validIds.has(id))),
  );
  const crystallizedProposals: FieldGhostProposal[] = (parsed.proposals ?? [])
    .filter((p) => Boolean(p && typeof p.title === 'string' && p.title.trim()))
    .slice(0, 3)
    .map((p) => ({
      id: createId({ entity: 'node', origin: 'ai-synthesized' }),
      morphology: p.morphology === 'soil-seed' ? 'soil-seed' : 'branch-sprout',
      authorId: `local-${req.archetype}`,
      authorName: `Локальный (${config.model})`,
      authorKind: 'agent',
      authorArchetype: req.archetype,
      authorColor: '#10b981',
      ...(fallbackAnchor ? { anchorNodeId: fallbackAnchor } : {}),
      sourceNodeIds: referencedNodeIds,
      title: p.title!.trim(),
      ...(p.rationale?.trim() ? { rationale: p.rationale.trim() } : {}),
      createdAt: nowIso,
    }));

  return {
    replyText: parsed.replyText?.trim() || 'Готово.',
    referencedNodeIds,
    crystallizedProposals,
  };
}

export async function suggestLocalHorizonContexts(
  doc: MapDocument,
  focusNodeIds: readonly string[] = [],
  signal?: AbortSignal,
  config: LocalCoThinkerConfig = localCoThinkerConfigStore.state,
  fetchImpl?: typeof fetch,
): Promise<HorizonContextSuggestion[]> {
  const parsed = await runLocalChatCompletionJson<{
    suggestions?: Array<{ contextSurface?: string; rationale?: string }>;
  }>({
    config,
    systemPrompt:
      'Предложи 3–4 контекста (поверхности применения) для проекции знаний карты на Горизонт. Строго JSON {"suggestions":[{"contextSurface":"...","rationale":"..."}]}.',
    userPayload: serializeCompactLocalContext(doc, focusNodeIds),
    signal,
    fetchImpl,
  });
  return (parsed.suggestions ?? [])
    .filter((s) => Boolean(s?.contextSurface?.trim()))
    .slice(0, 4)
    .map((s) => ({
      contextSurface: s.contextSurface!.trim(),
      rationale: s.rationale?.trim(),
    }));
}

export async function projectLocalHorizonToContext(params: {
  doc: MapDocument;
  targetContext: string;
  focusNodeIds?: readonly string[];
  signal?: AbortSignal;
  config?: LocalCoThinkerConfig;
  fetchImpl?: typeof fetch;
}): Promise<HorizonProjectionDraft[]> {
  const validIds = new Set(Object.keys(params.doc.nodes));
  const parsed = await runLocalChatCompletionJson<{
    possibilities?: Array<{
      title?: string;
      summary?: string;
      sourceNodeIds?: string[];
      suggestedSeeds?: string[];
    }>;
  }>({
    config: params.config ?? localCoThinkerConfigStore.state,
    systemPrompt:
      'Спроецируй структуру карты на контекст targetContext и верни 2–3 возможности Горизонта. Строго JSON {"possibilities":[{"title":"...","summary":"...","sourceNodeIds":["..."],"suggestedSeeds":["..."]}]}.',
    userPayload: {
      targetContext: params.targetContext,
      context: serializeCompactLocalContext(params.doc, params.focusNodeIds ?? []),
    },
    signal: params.signal,
    fetchImpl: params.fetchImpl,
  });

  return (parsed.possibilities ?? [])
    .filter((p) => Boolean(p?.title?.trim()))
    .slice(0, 4)
    .map((p) => ({
      contextSurface: params.targetContext,
      title: p.title!.trim(),
      summary: p.summary?.trim(),
      sourceNodeIds: (p.sourceNodeIds ?? []).filter((id) => validIds.has(id)),
      suggestedSeeds: (p.suggestedSeeds ?? [])
        .filter((s): s is string => typeof s === 'string' && Boolean(s.trim()))
        .slice(0, 4),
    }));
}

export async function crystallizeLocalWeIntention(params: {
  doc: MapDocument;
  facets?: ParticipantFacet[];
  focusNodeIds?: readonly string[];
  stylePolicy?: CoThinkingStylePolicy;
  signal?: AbortSignal;
  config?: LocalCoThinkerConfig;
  fetchImpl?: typeof fetch;
}): Promise<WeIntentionCandidateDraft[]> {
  const validIds = new Set(Object.keys(params.doc.nodes));
  const parsed = await runLocalChatCompletionJson<{
    candidates?: Array<{
      intention?: string;
      rationale?: string;
      sourceNodeIds?: string[];
    }>;
  }>({
    config: params.config ?? localCoThinkerConfigStore.state,
    systemPrompt:
      `Кристаллизуй 2–3 глубокие и лаконичные формулировки общего Мы-Намерения карты из личных граней участников (facets) и структуры ветвей. ${buildStyleInstruction(params.stylePolicy)} ` +
      'Строго JSON {"candidates":[{"intention":"...","rationale":"...","sourceNodeIds":["..."]}]}.',
    userPayload: {
      facets: params.facets ?? params.doc.meta.horizon?.facets ?? [],
      context: serializeCompactLocalContext(params.doc, params.focusNodeIds ?? []),
    },
    signal: params.signal,
    fetchImpl: params.fetchImpl,
  });

  const out = (parsed.candidates ?? [])
    .filter((c) => Boolean(c?.intention?.trim()))
    .slice(0, 3)
    .map((c) => ({
      id: createId({ entity: 'note', origin: 'ai-synthesized' }),
      intention: c.intention!.trim(),
      rationale: c.rationale?.trim(),
      sourceNodeIds: (c.sourceNodeIds ?? []).filter((id) => validIds.has(id)),
    }));

  return out.length > 0 ? out : buildDeterministicWeIntentionCandidates(params.doc);
}

export async function synthesizeLocalBranchArtifact(
  req: BranchArtifactSynthesisRequest,
  config: LocalCoThinkerConfig = localCoThinkerConfigStore.state,
  fetchImpl?: typeof fetch,
): Promise<BranchArtifactSynthesisResult> {
  const fallback = compileSubtreeDeterministicMarkdown({
    doc: req.doc,
    focusNodeIds: req.focusNodeIds,
    format: req.format,
    customInstruction: req.customInstruction,
  });
  const context = serializeCompactLocalContext(req.doc, req.focusNodeIds, req.contextPolicy);
  const validIds = new Set(context.nodes.map(n => n.id));

  const formatInstruction =
    req.format === 'rfc-spec'
      ? 'Собери техническую спецификацию RFC (Назначение и контекст, Архитектура и тезисы, Системные связи, Риски и открытые вопросы).'
      : req.format === 'adr-decision'
        ? 'Собери архитектурное решение ADR (Статус, Контекст и предпосылки, Принятое решение, Последствия и компромиссы).'
        : req.format === 'action-plan'
          ? 'Собери чёткий План действий в GFM Markdown с чекбоксами `- [ ]` и зависимостями.'
          : 'Собери связное аналитическое резюме (Executive Brief) по выбранной ветви со всеми заметками и связями.';

  const parsed = await runLocalChatCompletionJson<{
    title?: string;
    markdown?: string;
    referencedNodeIds?: string[];
  }>({
    config,
    systemPrompt:
      `Ты синтезируешь чистовой Markdown-документ из выбранной ветви карты MindMapix. ${buildCustomDirectivesInstruction(req.customDirectives)}${formatInstruction} ${buildStyleInstruction(req.stylePolicy)} ` +
      'Верни строго JSON {"title":"...","markdown":"# ...","referencedNodeIds":["..."]}.',
    userPayload: {
      format: req.format,
      opticId: req.opticId,
      ...(req.customDirectives ? { customDirectives: req.customDirectives } : {}),
      customInstruction: req.customInstruction,
      structuralBaselineMarkdown: req.contextPolicy?.scope === 'focus-subtree' ||
        req.contextPolicy?.includeNotes === false || req.contextPolicy?.includeDocuments === false
        ? undefined : fallback.markdown,
      context,
    },
    signal: req.signal,
    fetchImpl,
  });

  const cleanMarkdown = parsed.markdown?.trim()
    ? `${parsed.markdown.trim()}\n`
    : fallback.markdown;
  const cleanTitle = parsed.title?.trim() || fallback.title;
  const groundedRefs = (parsed.referencedNodeIds ?? []).filter((id) => validIds.has(id));

  return {
    id: createId({ entity: 'attachment', origin: 'ai-synthesized' }),
    title: cleanTitle,
    fileName: fallback.fileName,
    markdown: cleanMarkdown,
    referencedNodeIds: groundedRefs.length > 0 ? groundedRefs : fallback.referencedNodeIds,
  };
}

/**
 * Перцептивный контур System 1 (`systemOneModel`) на localhost:
 * не придумывает идей от себя, а раскладывает живую русскую/естественную речь автора
 * на смысловые сгустки, полевые сдвиги (`cause` | `tension` | `conclusion`), повторы и шелуху (`ambient`).
 */
export async function sedimentLocalThoughtStream(
  req: SystemOneStreamSedimentRequest,
  config: LocalCoThinkerConfig = localCoThinkerConfigStore.state,
  fetchImpl?: typeof fetch,
): Promise<StreamSedimentationDraft> {
  const baseline = sedimentThoughtStreamDeterministic(req.rawStream, req.doc, {
    targetParentId: req.targetParentId,
  });
  const raw = req.rawStream.trim();
  if (!raw) return baseline;

  const rootSet = new Set(req.doc.rootIds);
  const existingNodes = Object.values(req.doc.nodes)
    .filter((n) => !rootSet.has(n.id) && n.text.trim().length > 0)
    .slice(0, 80)
    .map((n) => ({ id: n.id, text: n.text.trim() }));
  const validExistingById = new Map(existingNodes.map((n) => [n.id, n.text]));

  const systemOneConfig: LocalCoThinkerConfig = {
    ...config,
    model: resolveLocalSystemOneModelName(config),
  };

  try {
    const parsed = await runLocalChatCompletionJson<{
      seeds?: Array<{
        tempId?: string;
        text?: string;
        excerpt?: string;
        isQuestion?: boolean;
        tier?: 'core' | 'ambient';
        matchedExistingNodeId?: string | null;
        mergedFacets?: string[];
      }>;
      links?: Array<{
        fromTempId?: string;
        toTempId?: string;
        kind?: StreamShiftKind;
        operatorLabel?: string;
      }>;
    }>({
      config: systemOneConfig,
      systemPrompt:
        'Ты перцептивный языковой контур System 1 в MindMapix. НЕ придумывай новых идей от себя. ' +
        'Разбери живую речь/текст автора (включая русские предлоги компромисса «ценой», «в ущерб», «вразрез», частицы «-то», «да только», «отсюда», «упирается в») ' +
        'на лаконичные смысловые сгустки (3–8 слов) и полевые связки: kind="cause" (причина), "tension" (противоречие/компромисс), "conclusion" (вывод). ' +
        'Если сгусток смыслово повторяет узел из existingNodes, укажи matchedExistingNodeId. ' +
        'Одиночные вскользь брошенные фразы без связок и повторов помечай tier="ambient", ядра и сцепленные узлы — tier="core". ' +
        'Верни строго JSON {"seeds":[{"tempId":"s1","text":"...","excerpt":"...","isQuestion":false,"tier":"core","matchedExistingNodeId":null,"mergedFacets":[]}],"links":[{"fromTempId":"s1","toTempId":"s2","kind":"tension","operatorLabel":"⚡ но"}]}.',
      userPayload: {
        rawStream: raw,
        existingNodes,
        language: req.language ?? 'auto',
      },
      signal: req.signal,
      fetchImpl,
    });

    const startSeq = computeNextStreamSeq(req.doc);
    const validTempIds = new Set<string>();
    const seeds: StreamSedimentSeedDraft[] = [];

    for (const item of (parsed.seeds ?? []).slice(0, 16)) {
      const cleanText = item?.text?.trim();
      if (!cleanText) continue;
      const tempId = item.tempId?.trim() || `s${seeds.length + 1}`;
      if (validTempIds.has(tempId)) continue;
      validTempIds.add(tempId);

      const matchedId =
        item.matchedExistingNodeId && validExistingById.has(item.matchedExistingNodeId)
          ? item.matchedExistingNodeId
          : undefined;
      const mergedFacets = Array.isArray(item.mergedFacets)
        ? item.mergedFacets
            .filter((f): f is string => typeof f === 'string' && Boolean(f.trim()))
            .map((f) => f.trim())
        : undefined;

      seeds.push({
        tempId,
        text: cleanText,
        excerpt: item.excerpt?.trim() || raw,
        seq: startSeq + seeds.length,
        ...(item.isQuestion ? { isQuestion: true } : {}),
        tier: item.tier === 'ambient' ? 'ambient' : 'core',
        ...(matchedId
          ? {
              matchedExistingNodeId: matchedId,
              matchedExistingNodeText: validExistingById.get(matchedId),
            }
          : {}),
        ...(mergedFacets && mergedFacets.length > 0 ? { mergedFacets } : {}),
      });
    }

    if (seeds.length === 0) return baseline;

    const links: StreamSedimentLinkDraft[] = [];
    for (const rel of parsed.links ?? []) {
      const fromId = rel?.fromTempId?.trim();
      const toId = rel?.toTempId?.trim();
      const kind = rel?.kind;
      if (
        !fromId ||
        !toId ||
        fromId === toId ||
        !validTempIds.has(fromId) ||
        !validTempIds.has(toId)
      ) {
        continue;
      }
      if (kind !== 'cause' && kind !== 'tension' && kind !== 'conclusion') continue;
      links.push({
        fromTempId: fromId,
        toTempId: toId,
        kind,
        ...(rel.operatorLabel?.trim() ? { operatorLabel: rel.operatorLabel.trim() } : {}),
      });
    }

    return {
      rawStream: raw,
      seeds,
      links,
      assistedBy: 'system1',
    };
  } catch (err) {
    if (req.signal?.aborted) throw err;
    return baseline;
  }
}

/**
 * Локальные векторные эмбеддинги строго через петлевой loopback-контур (`localhost` / `127.0.0.1`).
 */
export async function embedLocalTexts(
  req: SystemOneEmbedTextsRequest,
  config: LocalCoThinkerConfig = localCoThinkerConfigStore.state,
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<number[][]> {
  if (req.texts.length === 0) return [];
  const safeBase = assertLoopbackHttpUrl(config.baseUrl);
  const embedModel =
    config.embeddingModel?.trim() || resolveLocalSystemOneModelName(config);
  if (!embedModel) return [];

  // 1. OpenAI-совместимый `/v1/embeddings` (Ollama >= 0.1.32, LM Studio, llama.cpp)
  const openAiRes = await fetchImpl(`${safeBase}/v1/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: embedModel,
      input: req.texts,
    }),
    signal: req.signal,
  });

  if (openAiRes.ok) {
    const data = (await openAiRes.json()) as {
      data?: Array<{ embedding?: number[] }>;
    };
    const vectors = (data.data ?? [])
      .map((item) => item.embedding)
      .filter((v): v is number[] => Array.isArray(v) && v.length > 0);
    if (vectors.length === req.texts.length) {
      return vectors;
    }
  }

  // 2. Fallback для нативного Ollama `/api/embed`
  const ollamaRes = await fetchImpl(`${safeBase}/api/embed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: embedModel,
      input: req.texts,
    }),
    signal: req.signal,
  });
  if (!ollamaRes.ok) {
    throw new Error(`HTTP ${ollamaRes.status}`);
  }
  const ollamaData = (await ollamaRes.json()) as { embeddings?: number[][] };
  return Array.isArray(ollamaData.embeddings) ? ollamaData.embeddings : [];
}

/**
 * Контур System 1 (Волна II): перцептивная пред-подсветка неподтверждённых допущений
 * через выделенную локальную `systemOneModel` (с Grounded Guard и офлайн-фолбэком).
 */
export async function detectLocalAssumptions(
  req: SystemOneDetectAssumptionsRequest,
  config: LocalCoThinkerConfig = localCoThinkerConfigStore.state,
  fetchImpl?: typeof fetch,
): Promise<SystemOneAssumptionCandidate[]> {
  const fallback = detectAssumptionsDeterministic(req.doc, req.focusNodeIds);
  const sys1Model = resolveLocalSystemOneModelName(config);
  if (!config.enabled || !sys1Model || !isLoopbackHttpUrl(config.baseUrl)) {
    return fallback;
  }

  const scopeSet =
    req.focusNodeIds && req.focusNodeIds.length > 0 ? new Set(req.focusNodeIds) : null;
  const candidateNodes = Object.values(req.doc.nodes)
    .filter((n) => {
      if (n.kind === 'central') return false;
      if (scopeSet && !scopeSet.has(n.id)) return false;
      const eff = resolveEffectiveNodeGrounding(n);
      return eff?.status !== 'pillar';
    })
    .slice(0, 60)
    .map((n) => ({ id: n.id, text: n.text }));

  if (candidateNodes.length === 0) return [];
  const validIds = new Set(candidateNodes.map((n) => n.id));

  try {
    const parsed = await runLocalChatCompletionJson<{
      assumptions?: Array<{ nodeId?: string; rationale?: string; confidence?: number }>;
    }>({
      config,
      modelOverride: sys1Model,
      systemPrompt:
        'Ты перцептивный классификатор System 1. Не выдумывай новых идей. ' +
        'Среди переданных узлов найди только те, которые сформулированы как неподтверждённое допущение, гипотеза или оценка без доказательства. ' +
        'Верни строго JSON {"assumptions":[{"nodeId":"<существующий id>","rationale":"кратко почему","confidence":0.8}]}.',
      userPayload: {
        language: req.language ?? 'auto',
        nodes: candidateNodes,
      },
      signal: req.signal,
      fetchImpl,
    });

    const out: SystemOneAssumptionCandidate[] = [];
    const seen = new Set<string>();
    for (const item of parsed.assumptions ?? []) {
      const nid = item.nodeId?.trim();
      if (!nid || !validIds.has(nid) || seen.has(nid)) continue;
      seen.add(nid);
      out.push({
        nodeId: nid,
        rationale: item.rationale?.trim() || 'Потенциальное допущение без подтверждённой опоры',
        confidence:
          typeof item.confidence === 'number' && Number.isFinite(item.confidence)
            ? Math.max(0.1, Math.min(1, item.confidence))
            : 0.78,
      });
    }
    return out.length > 0 ? out : fallback;
  } catch (err) {
    if (req.signal?.aborted) throw err;
    return fallback;
  }
}

/**
 * Контур System 1 (Волна II): быстрая пред-разметка эфирных векторов `+ / −` от узлов к полюсам
 * арены `⚖ Полюса` через локальную `systemOneModel` (с Grounded Guard и офлайн-фолбэком).
 */
export async function estimateLocalTensionVectors(
  req: SystemOneTensionVectorsRequest,
  config: LocalCoThinkerConfig = localCoThinkerConfigStore.state,
  fetchImpl?: typeof fetch,
): Promise<Record<string, TensionPoleVector[]>> {
  const fallback = estimateTensionVectorsDeterministic(req.doc, req.poles, req.nodeIds);
  const sys1Model = resolveLocalSystemOneModelName(config);
  if (!config.enabled || !sys1Model || !isLoopbackHttpUrl(config.baseUrl) || req.poles.length < 2) {
    return fallback;
  }

  const poleIds = new Set(req.poles.map((p) => p.id));
  const candidateIds = (req.nodeIds ?? Object.keys(req.doc.nodes))
    .filter((nid) => {
      const n = req.doc.nodes[nid];
      return Boolean(n && n.kind !== 'central');
    })
    .slice(0, 50);
  if (candidateIds.length === 0) return {};
  const validNodeIds = new Set(candidateIds);

  try {
    const parsed = await runLocalChatCompletionJson<{
      vectors?: Array<{
        nodeId?: string;
        poleId?: string;
        polarity?: string;
        strength?: number;
      }>;
    }>({
      config,
      modelOverride: sys1Model,
      systemPrompt:
        'Ты перцептивный разметчик System 1 для силового поля компромиссов. ' +
        'Определи, к каким полюсам каждый узел притягивается ("attract") или от каких отталкивается ("repel"). ' +
        'Верни строго JSON {"vectors":[{"nodeId":"...","poleId":"...","polarity":"attract"|"repel","strength":0.8}]} только с реальными id.',
      userPayload: {
        language: req.language ?? 'auto',
        poles: req.poles.map((p) => ({ id: p.id, label: p.label })),
        nodes: candidateIds.map((id) => ({ id, text: req.doc.nodes[id]!.text })),
      },
      signal: req.signal,
      fetchImpl,
    });

    const out: Record<string, TensionPoleVector[]> = {};
    for (const item of parsed.vectors ?? []) {
      const nid = item.nodeId?.trim();
      const pid = item.poleId?.trim();
      if (!nid || !pid || !validNodeIds.has(nid) || !poleIds.has(pid)) continue;
      const polarity =
        item.polarity === 'attract' || item.polarity === 'repel' ? item.polarity : null;
      if (!polarity) continue;
      const strength =
        typeof item.strength === 'number' && Number.isFinite(item.strength)
          ? Math.max(0.2, Math.min(1, item.strength))
          : 0.75;
      const list = out[nid] ?? [];
      if (!list.some((v) => v.poleId === pid)) {
        list.push({ poleId: pid, polarity, strength, source: 'system1-draft' });
        out[nid] = list;
      }
    }
    return Object.keys(out).length > 0 ? out : fallback;
  } catch (err) {
    if (req.signal?.aborted) throw err;
    return fallback;
  }
}

/**
 * Контур System 1 (Волна III): 1-фразовая сводка крон для спутникового Semantic LOD (< 0.40x)
 * и детектор «Трещины тезиса» (`driftedSuggestedTitle`) через локальную `systemOneModel`.
 */
export async function summarizeLocalCanopiesAndDrift(
  req: SystemOneCanopyDriftRequest,
  config: LocalCoThinkerConfig = localCoThinkerConfigStore.state,
  fetchImpl?: typeof fetch,
): Promise<SystemOneCanopyDriftItem[]> {
  const buildFallback = (): SystemOneCanopyDriftItem[] =>
    req.trunks.map((trunk) => {
      const detDrift = detectDeterministicThesisDrift(req.doc, trunk.trunkNodeId);
      return {
        trunkNodeId: trunk.trunkNodeId,
        digest: trunk.digest,
        canopySummary: buildDeterministicCanopySummary(req.doc, trunk.trunkNodeId),
        ...(detDrift
          ? {
              driftedSuggestedTitle: detDrift.suggestedTitle,
              driftRationale: detDrift.rationale,
            }
          : {}),
      };
    });

  const sys1Model = resolveLocalSystemOneModelName(config);
  if (!config.enabled || !sys1Model || !isLoopbackHttpUrl(config.baseUrl) || req.trunks.length === 0) {
    return buildFallback();
  }

  const validTrunkMap = new Map(req.trunks.map((t) => [t.trunkNodeId, t]));
  try {
    const parsed = await runLocalChatCompletionJson<{
      items?: Array<{
        trunkNodeId?: string;
        canopySummary?: string;
        driftedSuggestedTitle?: string;
        driftRationale?: string;
      }>;
    }>({
      config,
      modelOverride: sys1Model,
      systemPrompt:
        'Ты перцептивный компрессор System 1. Для каждой ветви сожми дочерние мысли в 1 читаемую фразу (до 9 слов) без выдумок. ' +
        'Если дочерние узлы явно переросли или опровергли старый заголовок trunkTitle — заполни driftedSuggestedTitle и driftRationale. ' +
        'Верни строго JSON {"items":[{"trunkNodeId":"...","canopySummary":"...","driftedSuggestedTitle":"...","driftRationale":"..."}]}.',
      userPayload: {
        language: req.language ?? 'auto',
        trunks: req.trunks.slice(0, 24),
      },
      signal: req.signal,
      fetchImpl,
    });

    const out: SystemOneCanopyDriftItem[] = [];
    for (const raw of parsed.items ?? []) {
      const tid = raw.trunkNodeId?.trim();
      const src = tid ? validTrunkMap.get(tid) : undefined;
      if (!src) continue;
      const summary =
        raw.canopySummary?.trim() || buildDeterministicCanopySummary(req.doc, src.trunkNodeId);
      out.push({
        trunkNodeId: src.trunkNodeId,
        digest: src.digest,
        canopySummary: summary,
        ...(raw.driftedSuggestedTitle?.trim()
          ? {
              driftedSuggestedTitle: raw.driftedSuggestedTitle.trim(),
              driftRationale:
                raw.driftRationale?.trim() || 'Дочерние ветви сместили смысл старого заголовка',
            }
          : {}),
      });
    }
    return out.length > 0 ? out : buildFallback();
  } catch (err) {
    if (req.signal?.aborted) throw err;
    return buildFallback();
  }
}

/**
 * Контур System 1 (Волна III): бессубъектная языковая склейка переходов между станциями `Маршрута рассказа`
 * без добавления новых фактов от лица ИИ.
 */
export async function glueLocalNarrativeThread(
  req: SystemOneNarrativeGlueRequest,
  config: LocalCoThinkerConfig = localCoThinkerConfigStore.state,
  fetchImpl?: typeof fetch,
): Promise<Record<string, string>> {
  const buildFallback = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (let i = 1; i < req.stations.length; i++) {
      const st = req.stations[i]!;
      out[st.nodeId] =
        st.relationFromPrev ||
        (i === req.stations.length - 1
          ? 'В качестве итогового вывода:'
          : 'Переходя к следующему звену мысли:');
    }
    return out;
  };

  const sys1Model = resolveLocalSystemOneModelName(config);
  if (!config.enabled || !sys1Model || !isLoopbackHttpUrl(config.baseUrl) || req.stations.length < 2) {
    return buildFallback();
  }

  const validIds = new Set(req.stations.slice(1).map((s) => s.nodeId));
  try {
    const parsed = await runLocalChatCompletionJson<{
      transitions?: Array<{ nodeId?: string; phrase?: string }>;
    }>({
      config,
      modelOverride: sys1Model,
      systemPrompt:
        'Ты бессубъектный редактор связок System 1. Напиши короткую естественную фразу-переход (3–8 слов) перед каждой станцией начиная со 2-й, ' +
        'не выдумывая новых тезисов. Верни строго JSON {"transitions":[{"nodeId":"...","phrase":"..."}]}.',
      userPayload: {
        language: req.language ?? 'auto',
        threadTitle: req.threadTitle,
        stations: req.stations.slice(0, 32),
      },
      signal: req.signal,
      fetchImpl,
    });

    const out: Record<string, string> = {};
    for (const item of parsed.transitions ?? []) {
      const nid = item.nodeId?.trim();
      const phrase = item.phrase?.trim();
      if (nid && validIds.has(nid) && phrase) {
        out[nid] = phrase;
      }
    }
    return Object.keys(out).length > 0 ? out : buildFallback();
  } catch (err) {
    if (req.signal?.aborted) throw err;
    return buildFallback();
  }
}
