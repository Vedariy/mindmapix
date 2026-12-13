// SPDX-License-Identifier: MIT

import {
  createChildNode,
  createFreeNode,
  createId,
  getRootAncestorId,
  getSubtreeIds,
} from './document';
import { computePersonalGladeSeedPosition } from './horizon';
import type {
  MapDocument,
  MindNode,
  NodeStreamOriginMeta,
  PersonalGladeState,
  Point,
  Relationship,
  StreamOriginFacet,
  StreamSedimentLinkDraft,
  StreamSedimentSeedDraft,
  StreamSedimentationDraft,
  StreamShiftKind,
} from './types';

const STREAM_STOP_WORDS = new Set([
  // RU
  'и', 'в', 'во', 'на', 'с', 'со', 'к', 'ко', 'по', 'из', 'от', 'до', 'за', 'о', 'об', 'у', 'для',
  'при', 'про', 'без', 'над', 'под', 'через', 'не', 'ни', 'да', 'но', 'а', 'же', 'бы', 'ли',
  'то', 'это', 'эта', 'этот', 'эти', 'этих', 'этом', 'эту', 'как', 'что', 'чтобы', 'если',
  'когда', 'где', 'тут', 'там', 'уже', 'ещё', 'еще', 'или', 'либо', 'ведь', 'ну', 'вот', 'мы',
  'вы', 'он', 'она', 'они', 'оно', 'его', 'её', 'ее', 'их', 'наш', 'наша', 'наши', 'свой',
  'все', 'всё', 'вся', 'так', 'только', 'очень', 'просто', 'нужно', 'надо', 'можно', 'будет',
  'быть', 'есть', 'был', 'была', 'были', 'если', 'при', 'этом',
  // EN
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'onto', 'over', 'under', 'about',
  'not', 'but', 'are', 'was', 'were', 'been', 'being', 'have', 'has', 'had', 'will', 'would',
  'should', 'could', 'can', 'may', 'might', 'our', 'your', 'their', 'they', 'them', 'then',
  'than', 'just', 'very', 'more', 'most', 'only', 'also', 'when', 'where', 'what', 'which',
]);

const STREAM_FILLER_PREFIX_RE =
  /^(?:эм+|мм+|ну|короче(?:\s+говоря)?|так\s+сказать|в\s+общем|слушай|смотри|типа|как\s+бы|uh+|um+|like|well)(?=[\s,.:;-]|$)[\s,.:;-]*/iu;

interface ShiftOperatorPattern {
  kind: Exclude<StreamShiftKind, 'question'>;
  label: string;
  /** Матчит оператор-разделитель внутри фразы (с пробелами/знаками вокруг) */
  regex: RegExp;
}

const SHIFT_OPERATOR_PATTERNS: readonly ShiftOperatorPattern[] = [
  // Противоречие / компромисс / трение (включая русские предлоги компромисса и частицы)
  {
    kind: 'tension',
    label: '⚡ но',
    regex:
      /(?:[,;—–-]\s*|\s+)(?:да\s+только|при\s+этом\s+мешает|в\s+ущерб|вразрез\s+с|ценой\s+того,?\s+что|ценой|за\s+счёт|за\s+счет|вопреки|несмотря\s+на\s+то,?\s+что|несмотря\s+на|однако|хотя|но|at\s+the\s+cost\s+of|however|although|yet|but)(?=\s|$)/giu,
  },
  // Причина / корень
  {
    kind: 'cause',
    label: 'питает →',
    regex:
      /(?:[,;—–-]\s*|\s+)(?:потому\s+что|так\s+как|из-за\s+того,?\s+что|из-за|упирается\s+в\s+то,?\s+что|упирается\s+в|поскольку|ведь|because\s+of|because|due\s+to|since)(?=\s|$)/giu,
  },
  // Вывод / следствие
  {
    kind: 'conclusion',
    label: '⇒ вывод',
    regex:
      /(?:[,;—–-]\s*|\s+)(?:значит|поэтому|следовательно|отсюда\s+следует,?\s+что|отсюда|в\s+итоге|выход\s+в\s+том,?\s+что|выход\s*[—:-]|therefore|hence|thus|meaning\s+that|so\s+we\s+need)(?=\s|$)/giu,
  },
];

const QUESTION_PREFIX_RE =
  /^(?:а\s+что\s+если|а\s+если|как\s+нам|как\s+бы|почему|зачем|что\s+если|куда\s+деть|кто\s+будет|проверить\s*:|вопрос\s*:|what\s+if|how\s+do\s+we|how\s+can\s+we|why\s+do)\b/iu;

function normalizeTokenStem(rawWord: string): string {
  const lower = rawWord.toLowerCase().replace(/ё/g, 'е');
  if (lower.length <= 3) return lower;
  // Мягкое отсечение типовых окончаний RU/EN для лексической гравитации повторов (0 токенов)
  if (/^[а-я]+$/.test(lower)) {
    return lower
      .replace(
        /(?:ость|ение|ание|ство|ами|ями|ого|его|ому|ему|ыми|ими|иях|ах|ях|ов|ев|ей|ом|ем|ую|юю|ая|яя|ое|ее|ые|ие|ых|их|ам|ям|ть|ся|ет|ут|ют|ат|ят|ит|ал|ял|ил|а|я|у|ю|е|и|ы|о)$/u,
        '',
      )
      .slice(0, 7);
  }
  return lower.replace(/(?:ing|tion|sion|ment|ness|ers|ies|ed|es|s)$/i, '').slice(0, 7);
}

export function extractSemanticTokens(text: string): Set<string> {
  const words = text.toLowerCase().match(/[а-яёa-z0-9]{2,}/giu) ?? [];
  const out = new Set<string>();
  for (const w of words) {
    const clean = w.toLowerCase().replace(/ё/g, 'е');
    if (STREAM_STOP_WORDS.has(clean)) continue;
    const stem = normalizeTokenStem(clean);
    if (stem.length >= 3) {
      out.add(stem);
    }
  }
  return out;
}

export function computeLexicalResonance(a: string, b: string): number {
  const normA = a.trim().toLowerCase().replace(/ё/g, 'е');
  const normB = b.trim().toLowerCase().replace(/ё/g, 'е');
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const setA = extractSemanticTokens(normA);
  const setB = extractSemanticTokens(normB);
  if (setA.size === 0 || setB.size === 0) return 0;

  let inter = 0;
  for (const tok of setA) {
    if (setB.has(tok)) inter += 1;
  }
  if (inter === 0) return 0;

  const minSize = Math.min(setA.size, setB.size);
  const unionSize = setA.size + setB.size - inter;
  const jaccard = inter / unionSize;
  const overlap = inter / minSize;
  return Math.max(jaccard, overlap * 0.85);
}

/**
 * Определяет, является ли ввод в `Потоке` связной лентой рассуждения (подлежащей седиментации),
 * а не коротким атомарным ярлыком из 2–5 слов.
 */
export function shouldTreatAsContinuousStream(raw: string): boolean {
  const text = raw.replace(/\r\n/g, '\n').trim();
  if (!text) return false;
  if (text.includes('\n')) return true;

  const wordCount = text.split(/\s+/).filter(Boolean).length;
  if (wordCount >= 11 || text.length >= 74) return true;

  const sentenceBreaks = text.match(/[.!?;]+(?:\s+|$)/g);
  if (sentenceBreaks && sentenceBreaks.length >= 2) return true;

  if (wordCount >= 6) {
    for (const op of SHIFT_OPERATOR_PATTERNS) {
      op.regex.lastIndex = 0;
      if (op.regex.test(text)) {
        return true;
      }
    }
  }

  return false;
}

export function computeNextStreamSeq(doc: Pick<MapDocument, 'nodes'>): number {
  let maxSeq = 0;
  for (const node of Object.values(doc.nodes)) {
    const meta = node.pluginData?.streamOrigin as Partial<NodeStreamOriginMeta> | undefined;
    if (meta && typeof meta.seq === 'number' && Number.isFinite(meta.seq)) {
      if (meta.seq > maxSeq) maxSeq = meta.seq;
    }
  }
  return maxSeq + 1;
}

function cleanClauseToLabel(raw: string): string {
  let s = raw
    .replace(/^[-*•\d.)\s,;:—–]+/, '')
    .replace(/[.,;:—–]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  while (STREAM_FILLER_PREFIX_RE.test(s)) {
    s = s.replace(STREAM_FILLER_PREFIX_RE, '').trim();
  }
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function isQuestionClause(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.endsWith('?') || QUESTION_PREFIX_RE.test(trimmed);
}

interface ParsedClauseSegment {
  text: string;
  excerpt: string;
  incomingShift?: {
    kind: Exclude<StreamShiftKind, 'question'>;
    label: string;
  };
  isQuestion: boolean;
}

function splitSentenceByShiftOperators(sentence: string): ParsedClauseSegment[] {
  const matches: Array<{
    index: number;
    end: number;
    kind: Exclude<StreamShiftKind, 'question'>;
    label: string;
  }> = [];

  for (const op of SHIFT_OPERATOR_PATTERNS) {
    op.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = op.regex.exec(sentence)) !== null) {
      matches.push({
        index: m.index,
        end: m.index + m[0].length,
        kind: op.kind,
        label: op.label,
      });
    }
  }

  matches.sort((a, b) => a.index - b.index || b.end - a.end);

  // Удаляем перекрывающиеся совпадения (оставляем более раннее/длинное)
  const nonOverlapping: typeof matches = [];
  for (const item of matches) {
    const last = nonOverlapping[nonOverlapping.length - 1];
    if (last && item.index < last.end) continue;
    nonOverlapping.push(item);
  }

  if (nonOverlapping.length === 0) {
    const label = cleanClauseToLabel(sentence);
    if (!label || label.length < 2) return [];
    return [
      {
        text: label,
        excerpt: sentence.trim(),
        isQuestion: isQuestionClause(sentence),
      },
    ];
  }

  const out: ParsedClauseSegment[] = [];
  let cursor = 0;
  let pendingShift: { kind: Exclude<StreamShiftKind, 'question'>; label: string } | undefined;

  for (const m of nonOverlapping) {
    const slice = sentence.slice(cursor, m.index).trim();
    const label = cleanClauseToLabel(slice);
    if (label.length >= 2) {
      out.push({
        text: label,
        excerpt: sentence.trim(),
        ...(pendingShift ? { incomingShift: pendingShift } : {}),
        isQuestion: isQuestionClause(slice),
      });
      pendingShift = { kind: m.kind, label: m.label };
    } else if (!pendingShift) {
      pendingShift = { kind: m.kind, label: m.label };
    }
    cursor = m.end;
  }

  const tail = sentence.slice(cursor).trim();
  const tailLabel = cleanClauseToLabel(tail);
  if (tailLabel.length >= 2) {
    out.push({
      text: tailLabel,
      excerpt: sentence.trim(),
      ...(pendingShift ? { incomingShift: pendingShift } : {}),
      isQuestion: isQuestionClause(tail),
    });
  }

  return out;
}

/**
 * Детерминированная седиментация живого потока мысли (0 мс, 0 токенов, работает в `🔒 Без AI` / `Air-Gapped`).
 * Выделяет сгустки, полевые связки (`питает →`, `⚡ но`, `⇒ вывод`, `?`), повторы с набором массы
 * и отделяет одиночную неокрепшую шелуху в слой `ambient` (`FreeNode`).
 */
export function sedimentThoughtStreamDeterministic(
  rawText: string,
  doc: Pick<MapDocument, 'rootIds' | 'nodes'>,
  options?: {
    targetParentId?: string;
    startSeq?: number;
    maxSeeds?: number;
  },
): StreamSedimentationDraft {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return {
      rawStream: '',
      seeds: [],
      links: [],
      assistedBy: 'deterministic',
    };
  }

  const maxSeeds = options?.maxSeeds ?? 16;
  const startSeq = options?.startSeq ?? computeNextStreamSeq(doc);
  const rootSet = new Set(doc.rootIds);

  // 1. Разбиваем на предложения/абзацы, сохраняя вопросительные знаки внутри предложений
  const rawSentences = normalized
    .split(/(?<=[.!?])\s+|\n+|;+/g)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  const existingCandidates = Object.values(doc.nodes).filter(
    (n) => !rootSet.has(n.id) && n.text.trim().length >= 3,
  );

  const seeds: StreamSedimentSeedDraft[] = [];
  const links: StreamSedimentLinkDraft[] = [];
  const linkedTempIds = new Set<string>();
  let seqCursor = startSeq;
  let lastSeedTempId: string | null = null;

  for (const sentence of rawSentences) {
    const clauses = splitSentenceByShiftOperators(sentence);
    for (const clause of clauses) {
      if (seeds.length >= maxSeeds) break;

      // Проверяем смысловой повтор внутри текущего же потока
      let matchedIntraSeed: StreamSedimentSeedDraft | null = null;
      let bestIntraScore = 0;
      for (const prev of seeds) {
        const score = computeLexicalResonance(clause.text, prev.text);
        if (score >= 0.62 && score > bestIntraScore) {
          bestIntraScore = score;
          matchedIntraSeed = prev;
        }
      }

      if (matchedIntraSeed) {
        if (
          clause.text.toLowerCase() !== matchedIntraSeed.text.toLowerCase() &&
          !(matchedIntraSeed.mergedFacets ?? []).some(
            (f) => f.toLowerCase() === clause.text.toLowerCase(),
          )
        ) {
          matchedIntraSeed.mergedFacets = [
            ...(matchedIntraSeed.mergedFacets ?? []),
            clause.text,
          ];
        }
        matchedIntraSeed.tier = 'core';
        if (clause.incomingShift && lastSeedTempId && lastSeedTempId !== matchedIntraSeed.tempId) {
          links.push({
            fromTempId: lastSeedTempId,
            toTempId: matchedIntraSeed.tempId,
            kind: clause.incomingShift.kind,
            operatorLabel: clause.incomingShift.label,
          });
          linkedTempIds.add(lastSeedTempId);
          linkedTempIds.add(matchedIntraSeed.tempId);
        }
        lastSeedTempId = matchedIntraSeed.tempId;
        continue;
      }

      // Проверяем смысловой повтор с уже существующим узлом на карте
      let matchedExisting: MindNode | null = null;
      let bestExistingScore = 0;
      for (const node of existingCandidates) {
        const score = computeLexicalResonance(clause.text, node.text);
        if (score >= 0.64 && score > bestExistingScore) {
          bestExistingScore = score;
          matchedExisting = node;
        }
      }

      const tempId = `sed-${seeds.length + 1}`;
      const seedDraft: StreamSedimentSeedDraft = {
        tempId,
        text: clause.text,
        excerpt: clause.excerpt,
        seq: seqCursor++,
        isQuestion: clause.isQuestion || undefined,
        tier: 'core',
        ...(matchedExisting
          ? {
              matchedExistingNodeId: matchedExisting.id,
              matchedExistingNodeText: matchedExisting.text,
            }
          : {}),
      };
      seeds.push(seedDraft);

      if (clause.incomingShift && lastSeedTempId) {
        links.push({
          fromTempId: lastSeedTempId,
          toTempId: tempId,
          kind: clause.incomingShift.kind,
          operatorLabel: clause.incomingShift.label,
        });
        linkedTempIds.add(lastSeedTempId);
        linkedTempIds.add(tempId);
      }

      lastSeedTempId = tempId;
    }
  }

  // Размечаем слой назначения (`core` vs `ambient` шелуха):
  // если в потоке есть хотя бы одно сцепленное ядро / повтор / вопрос И есть >= 3 сгустков,
  // одиночные несвязанные обрывки без массы уходят в `ambient` (FreeNode в почве).
  const hasStructuredCore =
    links.length > 0 ||
    seeds.some(
      (s) =>
        Boolean(s.matchedExistingNodeId) ||
        Boolean(s.mergedFacets && s.mergedFacets.length > 0),
    );

  if (hasStructuredCore && seeds.length >= 3) {
    for (const seed of seeds) {
      const hasMass =
        Boolean(seed.matchedExistingNodeId) ||
        Boolean(seed.mergedFacets && seed.mergedFacets.length > 0);
      const isLinked = linkedTempIds.has(seed.tempId);
      if (!hasMass && !isLinked && !seed.isQuestion) {
        seed.tier = 'ambient';
      } else {
        seed.tier = 'core';
      }
    }
  }

  return {
    rawStream: normalized,
    seeds,
    links,
    assistedBy: 'deterministic',
  };
}

export interface GraftStreamSedimentOutcome {
  createdCoreNodeIds: string[];
  createdAmbientNodeIds: string[];
  reinforcedNodeIds: string[];
  createdRelationshipIds: string[];
  /** ID всех новых узлов, которые нужно зарегистрировать в активной Личной поляне (защита Завесы!) */
  gladeMemberIds: string[];
}

function resolveAmbientSoilPosition(params: {
  doc: MapDocument;
  anchorRootId: string;
  ambientIndex: number;
  activeGlade?: PersonalGladeState | null;
}): Point {
  const { doc, anchorRootId, ambientIndex, activeGlade } = params;
  if (activeGlade) {
    const baseCount = activeGlade.memberNodeIds.length;
    return computePersonalGladeSeedPosition(doc, activeGlade.sectorAngleRad, baseCount + ambientIndex);
  }

  const root = doc.nodes[anchorRootId] ?? doc.nodes[doc.rootIds[0] ?? ''];
  const cx = root?.geometry.x ?? 0;
  const cy = root?.geometry.y ?? 0;

  // Считаем радиус именно активного корневого дерева (безопасно для MultiMap!)
  const subtreeIds = root ? getSubtreeIds(doc, root.id, true) : [];
  let maxDist = 260;
  for (const sid of subtreeIds) {
    const n = doc.nodes[sid];
    if (!n) continue;
    const d = Math.hypot(n.geometry.x - cx, n.geometry.y - cy);
    if (d + 90 > maxDist) maxDist = d + 90;
  }

  const radius = Math.min(760, maxDist + 85);
  const goldenAngle = 2.399963229728653;
  // Избегаем направления, где лежит соседний центр MultiMap
  const siblingRoots = doc.rootIds
    .filter((rid) => rid !== root?.id)
    .map((rid) => doc.nodes[rid])
    .filter((n): n is MindNode => Boolean(n));

  for (let attempt = 0; attempt < 12; attempt++) {
    const theta = 0.72 + (ambientIndex + attempt) * goldenAngle;
    const x = Math.round(cx + Math.cos(theta) * radius);
    const y = Math.round(cy + Math.sin(theta) * (radius * 0.72));
    const tooCloseToSibling = siblingRoots.some(
      (sib) => Math.hypot(x - sib.geometry.x, y - sib.geometry.y) < 260,
    );
    if (!tooCloseToSibling) {
      return { x, y };
    }
  }

  return {
    x: Math.round(cx + Math.cos(0.72 + ambientIndex * 0.65) * radius),
    y: Math.round(cy + Math.sin(0.72 + ambientIndex * 0.65) * (radius * 0.72)),
  };
}

function buildShiftRelationshipStyle(kind: StreamShiftKind): {
  color: string;
  label: string;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  aqalKind: 'reinforcing' | 'polarity' | 'bridge';
  hotSpot?: boolean;
} {
  if (kind === 'tension') {
    return {
      color: '#d97706',
      label: '⚡ но',
      lineStyle: 'dashed',
      aqalKind: 'polarity',
      hotSpot: true,
    };
  }
  if (kind === 'cause') {
    return {
      color: '#0284c7',
      label: 'питает →',
      lineStyle: 'solid',
      aqalKind: 'reinforcing',
    };
  }
  return {
    color: '#059669',
    label: '⇒ вывод',
    lineStyle: 'solid',
    aqalKind: 'bridge',
  };
}

/**
 * Атомарно укореняет подтверждённый эфирный осадок потока в `MapDocument` (`1 Undo` шаг):
 * - повторы существующих узлов наращивают массу (`mass`) и грани (`facets`) без дублей;
 * - ядра и сцепленные узлы (`tier: 'core'`) становятся ветвями кроны;
 * - неокрепшая шелуха (`tier: 'ambient'`) сразу рождается `FreeNode` в почве вокруг активного дерева
 *   (или строго внутри `activeGlade` для защиты Завесы черновика в `⚭ Круге`);
 * - полевые сдвиги (`питает →`, `⚡ но`, `⇒ вывод`) становятся штатными `doc.relationships`.
 */
export function graftStreamSedimentIntoDocument(
  doc: MapDocument,
  draft: StreamSedimentationDraft,
  options?: {
    targetParentId?: string;
    activeGlade?: PersonalGladeState | null;
  },
): GraftStreamSedimentOutcome {
  const outcome: GraftStreamSedimentOutcome = {
    createdCoreNodeIds: [],
    createdAmbientNodeIds: [],
    reinforcedNodeIds: [],
    createdRelationshipIds: [],
    gladeMemberIds: [],
  };

  if (draft.seeds.length === 0) return outcome;

  const fallbackRootId = doc.rootIds[0] ?? '';
  const targetParentId =
    options?.targetParentId && doc.nodes[options.targetParentId]
      ? options.targetParentId
      : fallbackRootId;
  const targetParent = doc.nodes[targetParentId];
  if (!targetParent || targetParent.locked) return outcome;

  const anchorRootId = getRootAncestorId(doc, targetParentId) ?? fallbackRootId;
  const activeGlade = options?.activeGlade ?? null;
  const nowIso = new Date().toISOString();
  const tempToActualNodeId = new Map<string, string>();
  let ambientIndex = 0;

  for (const seed of draft.seeds) {
    const cleanText = seed.text.trim();
    if (!cleanText) continue;

    // 1. Усиление существующего узла (гравитация повтора вместо дубля)
    if (seed.matchedExistingNodeId && doc.nodes[seed.matchedExistingNodeId]) {
      const existing = doc.nodes[seed.matchedExistingNodeId]!;
      if (!existing.locked) {
        const prevMeta = existing.pluginData?.streamOrigin as
          | Partial<NodeStreamOriginMeta>
          | undefined;
        const prevFacets: StreamOriginFacet[] = Array.isArray(prevMeta?.facets)
          ? prevMeta.facets.map((f) => ({ ...f }))
          : [
              {
                text: existing.text,
                excerpt: prevMeta?.excerpt ?? existing.text,
                seq: prevMeta?.seq ?? seed.seq,
                addedAt: nowIso,
              },
            ];

        const extraTexts = [cleanText, ...(seed.mergedFacets ?? [])];
        let addedCount = 0;
        for (const variant of extraTexts) {
          const trimmedVar = variant.trim();
          if (!trimmedVar) continue;
          if (!prevFacets.some((f) => f.text.toLowerCase() === trimmedVar.toLowerCase())) {
            prevFacets.push({
              text: trimmedVar,
              excerpt: seed.excerpt || draft.rawStream,
              seq: seed.seq,
              addedAt: nowIso,
            });
            addedCount += 1;
          }
        }

        const nextMass = (prevMeta?.mass ?? 1) + Math.max(1, addedCount);
        existing.pluginData = {
          ...(existing.pluginData ?? {}),
          streamOrigin: {
            excerpt: prevMeta?.excerpt ?? seed.excerpt ?? draft.rawStream,
            seq: prevMeta?.seq ?? seed.seq,
            mass: nextMass,
            tier: 'core',
            facets: prevFacets,
            assistedBy: draft.assistedBy,
          } satisfies NodeStreamOriginMeta,
        };
        outcome.reinforcedNodeIds.push(existing.id);
      }
      tempToActualNodeId.set(seed.tempId, existing.id);
      continue;
    }

    const facets: StreamOriginFacet[] = [
      {
        text: cleanText,
        excerpt: seed.excerpt || draft.rawStream,
        seq: seed.seq,
        addedAt: nowIso,
      },
      ...(seed.mergedFacets ?? [])
        .map((t) => t.trim())
        .filter((t) => t.length > 0 && t.toLowerCase() !== cleanText.toLowerCase())
        .map((t) => ({
          text: t,
          excerpt: seed.excerpt || draft.rawStream,
          seq: seed.seq,
          addedAt: nowIso,
        })),
    ];

    const streamOrigin: NodeStreamOriginMeta = {
      excerpt: seed.excerpt || draft.rawStream,
      seq: seed.seq,
      mass: facets.length,
      tier: seed.tier,
      facets,
      assistedBy: draft.assistedBy,
    };

    // 2. Одиночная шелуха (`tier === 'ambient'`) сразу рождается тихим FreeNode в почве
    if (seed.tier === 'ambient') {
      const pos = resolveAmbientSoilPosition({
        doc,
        anchorRootId,
        ambientIndex: ambientIndex++,
        activeGlade,
      });
      const anchorNode = doc.nodes[anchorRootId];
      const freeNode = createFreeNode({
        doc,
        text: cleanText,
        presentation: 'sticky-note',
        x: pos.x,
        y: pos.y,
        colorTone: 'auto',
        idHint: { entity: 'note', origin: 'crystallized', traits: ['free', 'note'] },
        ...(!activeGlade && anchorNode
          ? {
              projection: {
                anchorNodeId: anchorNode.id,
                offsetX: Math.round(pos.x - anchorNode.geometry.x),
                offsetY: Math.round(pos.y - anchorNode.geometry.y),
              },
            }
          : {}),
        pluginData: {
          streamOrigin,
        },
      });
      doc.nodes[freeNode.id] = freeNode;
      tempToActualNodeId.set(seed.tempId, freeNode.id);
      outcome.createdAmbientNodeIds.push(freeNode.id);
      if (activeGlade) {
        outcome.gladeMemberIds.push(freeNode.id);
      }
      continue;
    }

    // 3. Ядро / сцепленный узел / вопрос (`tier === 'core'`) укореняется в кроне (или в секторе Поляны)
    const idx = targetParent.childrenIds.length;
    const side = idx % 2 === 0 ? 1 : -1;
    const pos: Point = activeGlade
      ? computePersonalGladeSeedPosition(
          doc,
          activeGlade.sectorAngleRad,
          activeGlade.memberNodeIds.length + outcome.gladeMemberIds.length,
        )
      : {
          x: Math.round(targetParent.geometry.x + side * 235),
          y: Math.round(targetParent.geometry.y + (Math.floor(idx / 2) - 1) * 74),
        };

    const childNode = createChildNode({
      doc,
      parentId: targetParent.id,
      kind: 'organic',
      text: cleanText,
      x: pos.x,
      y: pos.y,
      idHint: { entity: 'node', origin: 'crystallized', traits: ['organic'] },
    });
    if (seed.isQuestion) {
      childNode.attachments.icons = ['❓'];
    }
    childNode.pluginData = {
      ...(childNode.pluginData ?? {}),
      streamOrigin,
    };

    doc.nodes[childNode.id] = childNode;
    targetParent.collapsed = false;
    targetParent.childrenIds.push(childNode.id);
    tempToActualNodeId.set(seed.tempId, childNode.id);
    outcome.createdCoreNodeIds.push(childNode.id);
    if (activeGlade) {
      outcome.gladeMemberIds.push(childNode.id);
    }
  }

  // 4. Материализуем полевые связки (`питает →`, `⚡ но`, `⇒ вывод`) в штатные `doc.relationships`
  if (draft.links.length > 0) {
    if (!doc.relationships) {
      doc.relationships = [];
    }
    for (const link of draft.links) {
      const srcId = tempToActualNodeId.get(link.fromTempId);
      const dstId = tempToActualNodeId.get(link.toTempId);
      if (!srcId || !dstId || srcId === dstId) continue;
      if (!doc.nodes[srcId] || !doc.nodes[dstId]) continue;

      const duplicate = doc.relationships.some(
        (r) =>
          (r.sourceNodeId === srcId && r.targetNodeId === dstId) ||
          (link.kind === 'tension' && r.sourceNodeId === dstId && r.targetNodeId === srcId),
      );
      if (duplicate) continue;

      const preset = buildShiftRelationshipStyle(link.kind);
      const rel: Relationship = {
        id: createId({ entity: 'relationship', origin: 'crystallized' }),
        sourceNodeId: srcId,
        targetNodeId: dstId,
        label: link.operatorLabel?.trim() || preset.label,
        color: preset.color,
        style: {
          lineStyle: preset.lineStyle,
          arrowEnds: link.kind === 'tension' ? 'both' : 'end',
          strokeWidth: link.kind === 'tension' ? 2.4 : 2,
        },
        pluginData: {
          streamShift: { kind: link.kind },
          aqal: {
            semanticKind: preset.aqalKind,
            ...(preset.hotSpot ? { hotSpot: true } : {}),
          },
        },
      };
      doc.relationships.push(rel);
      outcome.createdRelationshipIds.push(rel.id);
    }
  }

  return outcome;
}

export function getNodeStreamOriginMeta(
  node: Pick<MindNode, 'pluginData'> | undefined,
): NodeStreamOriginMeta | null {
  const raw = node?.pluginData?.streamOrigin as Partial<NodeStreamOriginMeta> | undefined;
  if (!raw || typeof raw.excerpt !== 'string') return null;
  return {
    excerpt: raw.excerpt,
    seq: typeof raw.seq === 'number' ? raw.seq : 0,
    mass: typeof raw.mass === 'number' && raw.mass >= 1 ? raw.mass : 1,
    tier: raw.tier === 'ambient' ? 'ambient' : 'core',
    facets: Array.isArray(raw.facets) ? raw.facets : [],
    assistedBy: raw.assistedBy === 'system1' ? 'system1' : 'deterministic',
  };
}
