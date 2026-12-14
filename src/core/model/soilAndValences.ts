// SPDX-License-Identifier: MIT

import { resolveEffectiveNodeGrounding } from './cognitiveGrounding';
import {
  type FreeNoteTone,
  createFreeNode,
  createId,
  resolveEffectiveMapTitle,
} from './document';
import { isOpenQuestionNode } from './gardenPulseAndLod';
import { buildRootOriginLink, resolveActiveGoalLabel } from './horizon';
import {
  DEFAULT_WORKSPACE_ID,
  type MapAiAccessPolicy,
  type MapDocument,
  type MapRootOriginLink,
  type MapSummary,
  type MindNode,
  type SoilSeed,
  type SoilValenceHook,
  type SoilValenceMatch,
  type SoilValenceReactionKind,
} from './types';

const STOP_WORDS = new Set([
  'это',
  'как',
  'так',
  'для',
  'или',
  'при',
  'над',
  'под',
  'про',
  'без',
  'через',
  'между',
  'что',
  'чтобы',
  'когда',
  'если',
  'где',
  'кто',
  'чем',
  'все',
  'всё',
  'уже',
  'еще',
  'ещё',
  'быть',
  'есть',
  'был',
  'была',
  'были',
  'будет',
  'можно',
  'нужно',
  'надо',
  'очень',
  'только',
  'даже',
  'либо',
  'также',
  'новой',
  'новый',
  'новая',
  'новые',
  'карта',
  'карты',
  'идея',
  'идеи',
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'what',
  'when',
  'where',
  'which',
  'into',
  'about',
  'have',
  'will',
  'your',
]);

const CONTRASTIVE_PATTERNS: readonly RegExp[] = [
  /(?:^|\s)(?:но|однако|зато|хотя|вопреки|вразрез|против|напротив|упирается)(?:\s|[,.!?;:]|$)/i,
  /(?:^|\s)(?:ценой|в\s+ущерб|да\s+только|а\s+если\s+нет|а\s+вдруг|контрпример|сомнительно|риск|ошибк|уязвим|ломает)/i,
  /(?:^|\s)(?:but|however|although|contrary|unless|against|counterexample|risk|flaw|breaks)(?:\s|[,.!?;:]|$)/i,
];

const INTENTION_PREFIX_PATTERN =
  /^(?:как|почему|зачем|отчего|что\s+если|а\s+что\s+если|можно\s+ли|хочу|разобраться|исследовать|понять|найти|цель\s*:|намерение\s*:|вопрос\s*:|how\s+|why\s+|what\s+if\s+)/i;

const RU_SUFFIX_RE =
  /(?:иями|ями|ами|ого|его|ому|ему|ыми|ими|ость|ости|ение|ения|ание|ания|ться|тся|иях|ах|ях|ов|ев|ей|ам|ям|ом|ем|ую|юю|ый|ий|ой|ая|яя|ое|ее|ые|ие|ть|ти|ла|ло|ли|ет|ит|ут|ют|ат|ят)$/i;

const EN_SUFFIX_RE = /(?:ation|ition|ments|ment|ingly|edly|ness|able|ible|ings|ing|ers|ies|ed|es|ly|s)$/i;

export function normalizeSemanticStem(rawToken: string): string {
  const clean = rawToken.toLowerCase().replace(/ё/g, 'е').trim();
  if (clean.length < 3 || STOP_WORDS.has(clean)) return '';
  if (clean.length <= 4) return clean;

  if (/[а-я]/i.test(clean)) {
    const stripped = clean.replace(RU_SUFFIX_RE, '');
    return stripped.length >= 4 ? stripped : clean.slice(0, 5);
  }
  const strippedEn = clean.replace(EN_SUFFIX_RE, '');
  return strippedEn.length >= 4 ? strippedEn : clean;
}

export function tokenizeSemanticStems(text: string): string[] {
  if (!text) return [];
  const rawTokens = text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^a-zа-я0-9]+/i)
    .filter(Boolean);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const tok of rawTokens) {
    if (STOP_WORDS.has(tok)) continue;
    const stem = normalizeSemanticStem(tok);
    if (!stem || STOP_WORDS.has(stem) || seen.has(stem)) continue;
    seen.add(stem);
    out.push(stem);
  }
  return out;
}

export function detectContrastivePolarity(text: string): boolean {
  if (!text) return false;
  return CONTRASTIVE_PATTERNS.some((re) => re.test(text));
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA <= 1e-12 || normB <= 1e-12) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Проверяет, допускает ли политика приватности карты обращение к конкретному провайдеру `System 1`
 * при фоновом построении межкартового индекса валентностей (`Почва`).
 */
export function isSystemOneAllowedForValencePolicy(
  policy: MapAiAccessPolicy | undefined,
  providerLocality: 'loopback' | 'in-browser' | 'remote' | undefined,
): boolean {
  const effectivePolicy = policy ?? 'enabled';
  if (effectivePolicy === 'air-gapped') {
    return false;
  }
  if (effectivePolicy === 'local-only') {
    const loc = providerLocality ?? 'remote';
    return loc === 'loopback' || loc === 'in-browser';
  }
  return true;
}

export function createSoilSeed(params: {
  text: string;
  workspaceId?: string;
  originMapId?: string;
  originMapTitle?: string;
  sourceKind?: SoilSeed['sourceKind'];
  nowIso?: string;
}): SoilSeed {
  const now = params.nowIso ?? new Date().toISOString();
  const cleanText = params.text.trim();
  return {
    id: createId({
      entity: 'note',
      origin: 'manual',
      contentType: 'text',
      traits: ['free', 'note'],
    }),
    text: cleanText,
    createdAt: now,
    updatedAt: now,
    ...(params.workspaceId && params.workspaceId !== 'all'
      ? { workspaceId: params.workspaceId }
      : {}),
    ...(params.originMapId ? { originMapId: params.originMapId } : {}),
    ...(params.originMapTitle?.trim() ? { originMapTitle: params.originMapTitle.trim() } : {}),
    sourceKind: params.sourceKind ?? 'typed',
    state: 'active',
  };
}

/**
 * Извлекает активные крючки валентности из полного документа карты:
 * 1) активную `✧ Цель` Горизонта;
 * 2) исходное `Намерение`;
 * 3) открытые вопросы `?`;
 * 4) хрупкие неподтверждённые `Допущения` (Волна II).
 */
export function extractMapValenceHooks(doc: MapDocument): SoilValenceHook[] {
  const hooks: SoilValenceHook[] = [];
  const mapTitle = resolveEffectiveMapTitle(doc);
  const workspaceId = doc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID;
  const aiAccessPolicy = doc.settings.aiAccessPolicy;

  const activeGoal = resolveActiveGoalLabel(doc);
  if (activeGoal?.label?.trim()) {
    hooks.push({
      hookId: `${doc.id}:goal`,
      mapId: doc.id,
      mapTitle,
      workspaceId,
      kind: 'goal',
      text: activeGoal.label.trim(),
      aiAccessPolicy,
    });
  }

  const intention = doc.meta.horizon?.intention?.trim();
  if (intention && intention !== activeGoal?.label?.trim()) {
    hooks.push({
      hookId: `${doc.id}:intention`,
      mapId: doc.id,
      mapTitle,
      workspaceId,
      kind: 'intention',
      text: intention,
      aiAccessPolicy,
    });
  }

  for (const node of Object.values(doc.nodes)) {
    const cleanText = (node.text ?? '').replace(/\s+/g, ' ').trim();
    if (!cleanText || cleanText.length < 4) continue;

    const grounding = resolveEffectiveNodeGrounding(node);
    if (grounding?.status === 'assumption') {
      hooks.push({
        hookId: `${doc.id}:assumption:${node.id}`,
        mapId: doc.id,
        mapTitle,
        workspaceId,
        nodeId: node.id,
        kind: 'assumption',
        text: cleanText,
        aiAccessPolicy,
      });
      continue;
    }

    if (isOpenQuestionNode(node)) {
      hooks.push({
        hookId: `${doc.id}:question:${node.id}`,
        mapId: doc.id,
        mapTitle,
        workspaceId,
        nodeId: node.id,
        kind: 'question',
        text: cleanText,
        aiAccessPolicy,
      });
    }
  }

  // Если у карты ещё нет явных целей/вопросов/допущений, добавляем корневой тематический магнит (если это не дефолтная заглушка)
  if (
    hooks.length === 0 &&
    mapTitle &&
    !/^(?:новая\s+(?:интеллект-)?карта|центральная\s+идея|untitled)/i.test(mapTitle)
  ) {
    hooks.push({
      hookId: `${doc.id}:topic`,
      mapId: doc.id,
      mapTitle,
      workspaceId,
      nodeId: doc.rootIds[0],
      kind: 'topic',
      text: mapTitle,
      aiAccessPolicy,
    });
  }

  return hooks;
}

/**
 * Лёгкое извлечение крючков валентности из `MapSummary` без чтения полных документов,
 * если документ ещё не подгружен в память.
 */
export function extractSummaryValenceHooks(summary: MapSummary): SoilValenceHook[] {
  const hooks: SoilValenceHook[] = [];
  const workspaceId = summary.workspaceId ?? DEFAULT_WORKSPACE_ID;

  if (summary.activeFocusLabel?.trim()) {
    hooks.push({
      hookId: `${summary.id}:goal`,
      mapId: summary.id,
      mapTitle: summary.title,
      workspaceId,
      kind: 'goal',
      text: summary.activeFocusLabel.trim(),
    });
  }
  if (
    summary.intentionLabel?.trim() &&
    summary.intentionLabel.trim() !== summary.activeFocusLabel?.trim()
  ) {
    hooks.push({
      hookId: `${summary.id}:intention`,
      mapId: summary.id,
      mapTitle: summary.title,
      workspaceId,
      kind: 'intention',
      text: summary.intentionLabel.trim(),
    });
  }
  if (
    !/^(?:новая\s+(?:интеллект-)?карта|центральная\s+идея|untitled)/i.test(summary.title.trim())
  ) {
    hooks.push({
      hookId: `${summary.id}:topic`,
      mapId: summary.id,
      mapTitle: summary.title,
      workspaceId,
      kind: 'topic',
      text: summary.title.trim(),
    });
  }
  return hooks;
}

function computeStemOverlapScore(seedStems: readonly string[], hookStems: readonly string[]): number {
  if (seedStems.length === 0 || hookStems.length === 0) return 0;
  let shared = 0;
  for (const s of seedStems) {
    for (const h of hookStems) {
      if (s === h || (s.length >= 5 && h.length >= 5 && (s.startsWith(h) || h.startsWith(s)))) {
        shared += 1;
        break;
      }
    }
  }
  if (shared === 0) return 0;
  const denom = Math.sqrt(seedStems.length * hookStems.length);
  const ratio = shared / Math.max(1, denom);
  // Бонус за 2+ совпавших смысловых корня
  return Math.min(1, ratio + (shared >= 2 ? 0.22 : 0));
}

export function classifyValenceReaction(params: {
  seed: SoilSeed;
  hook: SoilValenceHook;
  isContrastiveSeed: boolean;
}): SoilValenceReactionKind {
  const { seed, hook, isContrastiveSeed } = params;
  if (seed.originMapId && seed.originMapId !== hook.mapId) {
    if (hook.kind === 'assumption' && isContrastiveSeed) {
      return 'counterexample';
    }
    return 'bridge';
  }
  if (hook.kind === 'assumption' || isContrastiveSeed) {
    return 'counterexample';
  }
  return 'supports';
}

export function matchSoilSeedsToHooks(
  seeds: readonly SoilSeed[],
  hooks: readonly SoilValenceHook[],
  options?: {
    /** Опциональные кэшированные семантические векторы (по id семени и hookId) */
    seedVectors?: ReadonlyMap<string, readonly number[]>;
    hookVectors?: ReadonlyMap<string, readonly number[]>;
    minScore?: number;
    maxMatchesPerSeed?: number;
  },
): SoilValenceMatch[] {
  const minScore = options?.minScore ?? 0.32;
  const maxPerSeed = options?.maxMatchesPerSeed ?? 3;
  const hookStemsCache = new Map<string, string[]>();
  for (const h of hooks) {
    hookStemsCache.set(h.hookId, tokenizeSemanticStems(`${h.text} ${h.mapTitle}`));
  }

  const allMatches: SoilValenceMatch[] = [];

  for (const seed of seeds) {
    if (seed.state !== 'active') continue;
    const seedStems = tokenizeSemanticStems(seed.text);
    const isContrastive = detectContrastivePolarity(seed.text);
    const seedVec = options?.seedVectors?.get(seed.id);

    const perMapBest = new Map<string, SoilValenceMatch>();

    for (const hook of hooks) {
      const hookStems = hookStemsCache.get(hook.hookId) ?? [];
      const lexicalScore = computeStemOverlapScore(seedStems, hookStems);

      let vectorScore = 0;
      const hookVec =
        hook.aiAccessPolicy === 'air-gapped' ? undefined : options?.hookVectors?.get(hook.hookId);
      if (seedVec && hookVec) {
        const cos = cosineSimilarity(seedVec, hookVec);
        // Нормируем косинусную близость в [0..1] с порогом шума 0.55
        if (cos > 0.55) {
          vectorScore = (cos - 0.55) / 0.45;
        }
      }

      const kindBoost =
        hook.kind === 'question' || hook.kind === 'assumption'
          ? 0.08
          : hook.kind === 'goal'
            ? 0.06
            : hook.kind === 'intention'
              ? 0.04
              : 0;

      const combined = Math.max(lexicalScore, vectorScore * 0.92) + (lexicalScore > 0 || vectorScore > 0.35 ? kindBoost : 0);
      if (combined < minScore) continue;

      const reaction = classifyValenceReaction({
        seed,
        hook,
        isContrastiveSeed: isContrastive,
      });

      const candidate: SoilValenceMatch = {
        seedId: seed.id,
        mapId: hook.mapId,
        mapTitle: hook.mapTitle,
        workspaceId: hook.workspaceId,
        ...(hook.nodeId ? { targetNodeId: hook.nodeId } : {}),
        hookKind: hook.kind,
        hookText: hook.text,
        reaction,
        score: Math.round(Math.min(1, combined) * 1000) / 1000,
      };

      const existingForMap = perMapBest.get(hook.mapId);
      if (!existingForMap || candidate.score > existingForMap.score) {
        perMapBest.set(hook.mapId, candidate);
      }
    }

    const topForSeed = Array.from(perMapBest.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, maxPerSeed);
    allMatches.push(...topForSeed);
  }

  return allMatches.sort((a, b) => b.score - a.score);
}

const GRAFT_TONE_BY_REACTION: Record<SoilValenceReactionKind, Exclude<FreeNoteTone, 'auto'>> = {
  supports: 'mint',
  counterexample: 'amber',
  bridge: 'sky',
};

function findUnoccupiedLeafletPositionNearAnchor(
  doc: MapDocument,
  anchor: MindNode,
): { x: number; y: number; offsetX: number; offsetY: number } {
  const existingNodes = Object.values(doc.nodes);
  const baseRadiusX = anchor.kind === 'central' ? 275 : 195;
  const baseRadiusY = anchor.kind === 'central' ? 185 : 130;
  const sideSign = anchor.geometry.x < 0 ? -1 : 1;

  for (let ring = 0; ring < 4; ring += 1) {
    const rx = baseRadiusX + ring * 120;
    const ry = baseRadiusY + ring * 85;
    const candidates = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, Math.PI];
    for (const deltaAngle of candidates) {
      const angle = (sideSign === 1 ? 0 : Math.PI) + deltaAngle * sideSign;
      const x = Math.round(anchor.geometry.x + Math.cos(angle) * rx);
      const y = Math.round(anchor.geometry.y + Math.sin(angle) * ry);
      const collides = existingNodes.some(
        (n) => Math.abs(n.geometry.x - x) < 150 && Math.abs(n.geometry.y - y) < 84,
      );
      if (!collides) {
        return {
          x,
          y,
          offsetX: x - anchor.geometry.x,
          offsetY: y - anchor.geometry.y,
        };
      }
    }
  }

  const fallbackX = Math.round(anchor.geometry.x + sideSign * baseRadiusX);
  const fallbackY = Math.round(anchor.geometry.y + 96);
  return {
    x: fallbackX,
    y: fallbackY,
    offsetX: fallbackX - anchor.geometry.x,
    offsetY: fallbackY - anchor.geometry.y,
  };
}

/**
 * Прививает семя из `Почвы` в целевую карту как свободный листок-семя (`FreeNode`, `sticky-note`),
 * привязанный проекцией к целевому узлу-вопросу/допущению (или к центру карты).
 * Если семя пришло из другой карты (`seed.originMapId !== doc.id`), автоматически сшивает карты
 * штатной корневой связью `🌱 Корни` (`MapRootOriginLink`).
 */
export function graftSoilSeedIntoDocument(params: {
  doc: MapDocument;
  seed: SoilSeed;
  targetNodeId?: string;
  reaction?: SoilValenceReactionKind;
  sourceDocForRootBridge?: MapDocument | null;
  contextSurfaceLabel?: string;
}): {
  document: MapDocument;
  graftedNode: MindNode;
  addedRootOrigin?: MapRootOriginLink;
} {
  const nextDoc = structuredClone(params.doc);
  const fallbackRootId = nextDoc.rootIds[0];
  const anchorId =
    params.targetNodeId && nextDoc.nodes[params.targetNodeId]
      ? params.targetNodeId
      : fallbackRootId;
  const anchorNode = anchorId ? nextDoc.nodes[anchorId] : undefined;

  const pos = anchorNode
    ? findUnoccupiedLeafletPositionNearAnchor(nextDoc, anchorNode)
    : { x: 260, y: -120, offsetX: 260, offsetY: -120 };

  const reaction = params.reaction ?? 'supports';
  const graftedNode = createFreeNode({
    doc: nextDoc,
    text: params.seed.text,
    presentation: 'sticky-note',
    colorTone: GRAFT_TONE_BY_REACTION[reaction],
    x: pos.x,
    y: pos.y,
    ...(anchorNode
      ? {
          projection: {
            anchorNodeId: anchorNode.id,
            offsetX: pos.offsetX,
            offsetY: pos.offsetY,
          },
        }
      : {}),
    idHint: {
      entity: 'node',
      origin: 'crystallized',
      contentType: 'text',
      traits: ['free', 'note'],
    },
    pluginData: {
      soilOrigin: {
        seedId: params.seed.id,
        reaction,
        graftedAt: new Date().toISOString(),
        ...(params.seed.originMapId ? { originMapId: params.seed.originMapId } : {}),
      },
    },
  });

  nextDoc.nodes[graftedNode.id] = graftedNode;
  nextDoc.meta.updatedAt = new Date().toISOString();

  let addedRootOrigin: MapRootOriginLink | undefined;
  const surfaceLabel = params.contextSurfaceLabel?.trim() || 'Импульсы · Смысловой резонанс';
  if (params.seed.originMapId && params.seed.originMapId !== nextDoc.id) {
    const existingRoots = nextDoc.meta.rootOrigins ?? [];
    const alreadyLinked = existingRoots.some((r) => r.sourceMapId === params.seed.originMapId);
    if (!alreadyLinked) {
      if (params.sourceDocForRootBridge && params.sourceDocForRootBridge.id === params.seed.originMapId) {
        addedRootOrigin = buildRootOriginLink({
          sourceDoc: params.sourceDocForRootBridge,
          contextSurface: surfaceLabel,
        });
      } else {
        addedRootOrigin = {
          id: createId({ entity: 'link', origin: 'crystallized' }),
          sourceMapId: params.seed.originMapId,
          sourceMapTitle: params.seed.originMapTitle?.trim() || 'Связанное пространство',
          contextSurface: surfaceLabel,
          rootNodes: [
            {
              sourceNodeId: params.seed.id,
              snapshotText: params.seed.text.slice(0, 140),
            },
          ],
          createdAt: new Date().toISOString(),
        };
      }
      nextDoc.meta.rootOrigins = [...existingRoots, addedRootOrigin];
    }
  }

  return {
    document: nextDoc,
    graftedNode,
    ...(addedRootOrigin ? { addedRootOrigin } : {}),
  };
}

export interface ParsedEmergenceInput {
  isEmpty: boolean;
  mode: 'blank' | 'topic' | 'stream';
  title: string;
  intention?: string;
  streamLines: string[];
}

/**
 * Разбирает текст, введённый в Устье Зарождения на домашнем экране:
 * - пустой ввод -> чистый холст без вопросов (0 трения);
 * - одна тема или вопрос -> осмысленное ядро карты (+ `meta.horizon.intention`, если вопрос/вектор);
 * - многострочный или длинный поток мыслей -> прямой старт в поверхности `Поток` (`FastCaptureView`) с посевом строк.
 */
export function parseEmergenceMouthInput(rawText: string): ParsedEmergenceInput {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      isEmpty: true,
      mode: 'blank',
      title: 'Новая интеллект-карта',
      streamLines: [],
    };
  }

  const rawLines = trimmed
    .split(/\r?\n+/)
    .map((line) => line.replace(/^[\s•\-*–—\d.)]+/, '').trim())
    .filter(Boolean);

  if (rawLines.length > 1) {
    const firstLine = rawLines[0]!;
    const title = firstLine.length <= 72 ? firstLine : `${firstLine.slice(0, 69).trimEnd()}…`;
    const isIntention = firstLine.endsWith('?') || INTENTION_PREFIX_PATTERN.test(firstLine);
    return {
      isEmpty: false,
      mode: 'stream',
      title,
      ...(isIntention ? { intention: firstLine } : {}),
      streamLines: rawLines.slice(1),
    };
  }

  const single = rawLines[0] ?? trimmed;
  // Проверяем, не вставил ли пользователь длинный абзац из нескольких предложений одной строкой
  const sentences = single
    .split(/(?<=[.!?…])\s+(?=[А-ЯЁA-Z0-9«"'])/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length >= 3 || single.length > 140) {
    const head = sentences[0] ?? single;
    const title = head.length <= 68 ? head : `${head.slice(0, 65).trimEnd()}…`;
    const rest = sentences.length >= 2 ? sentences.slice(1) : [single];
    return {
      isEmpty: false,
      mode: 'stream',
      title,
      ...(head.endsWith('?') || INTENTION_PREFIX_PATTERN.test(head) ? { intention: head } : {}),
      streamLines: rest,
    };
  }

  const cleanTopic = single.replace(/^(?:цель|намерение|вопрос)\s*:\s*/i, '').trim() || single;
  const isIntention = single.endsWith('?') || INTENTION_PREFIX_PATTERN.test(single);

  return {
    isEmpty: false,
    mode: 'topic',
    title: cleanTopic,
    ...(isIntention ? { intention: single } : {}),
    streamLines: [],
  };
}
