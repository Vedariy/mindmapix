// SPDX-License-Identifier: MIT

import { resolveEffectiveNodeGrounding } from './cognitiveGrounding';
import { getNodeContent, resolveContentDisplaySummary } from './content';
import { getEffectiveVisibleChildrenIds } from './decisionForks';
import { getNodeDepth, getVisibleNodeIds } from './document';
import { isTensionRelationship } from './tensionPoles';
import type {
  MapDocument,
  MapSummary,
  MindNode,
  NodePulseSignal,
  NodeStreamOriginMeta,
  NodeThesisDriftDraft,
} from './types';

export interface LocalMapPulseCounters {
  tensionCount: number;
  openQuestionCount: number;
  unverifiedAssumptionCount: number;
  linkedSubmapIds: string[];
}

export interface SubmapPulseRollup {
  tensionCount: number;
  openQuestionCount: number;
  unverifiedAssumptionCount: number;
  visitedMapCount: number;
}

export function isOpenQuestionNode(node: Pick<MindNode, 'text' | 'pluginData'>): boolean {
  const txt = (node.text ?? '').trim();
  if (txt.endsWith('?') || txt.startsWith('❓') || txt.startsWith('?')) return true;
  const streamMeta = node.pluginData?.streamOrigin as { isQuestion?: boolean } | undefined;
  return Boolean(streamMeta?.isQuestion);
}

/**
 * Вычисляет только прямые локальные счётчики эпистемического пульса одной карты за `O(V + E)`
 * без чтения других карт из IndexedDB (используется внутри `buildMapSummary(doc)`).
 */
export function computeLocalMapPulseCounters(doc: MapDocument): LocalMapPulseCounters {
  let tensionCount = 0;
  for (const rel of doc.relationships ?? []) {
    if (isTensionRelationship(rel)) {
      tensionCount += 1;
    }
  }

  let openQuestionCount = 0;
  let unverifiedAssumptionCount = 0;
  const linkedSubmaps = new Set<string>();

  for (const node of Object.values(doc.nodes)) {
    if (isOpenQuestionNode(node)) {
      openQuestionCount += 1;
    }
    const grounding = resolveEffectiveNodeGrounding(node);
    if (grounding?.status === 'assumption') {
      unverifiedAssumptionCount += 1;
    }
    const linkedId = node.attachments.linkedMapId?.trim();
    if (linkedId && linkedId !== doc.id) {
      linkedSubmaps.add(linkedId);
    }
  }

  return {
    tensionCount,
    openQuestionCount,
    unverifiedAssumptionCount,
    linkedSubmapIds: Array.from(linkedSubmaps),
  };
}

/**
 * Многоуровневая агрегация пульса вложенных `Sub-maps 🗺️` за `O(M)` (`< 0.1 мс`) по уже загруженным `MapSummary[]`
 * с защитой от циклов (`visited Set`) и безопасной деградацией в гостевом P2P-режиме без локальных подкарт.
 */
export function rollupSubmapPulse(
  targetSubmapId: string,
  summariesById: ReadonlyMap<string, MapSummary> | undefined,
  initialVisited?: ReadonlySet<string>,
): SubmapPulseRollup {
  if (!summariesById || !targetSubmapId) {
    return {
      tensionCount: 0,
      openQuestionCount: 0,
      unverifiedAssumptionCount: 0,
      visitedMapCount: 0,
    };
  }

  const visited = new Set<string>(initialVisited ?? []);
  let tensionCount = 0;
  let openQuestionCount = 0;
  let unverifiedAssumptionCount = 0;
  let visitedMapCount = 0;

  const walk = (mapId: string) => {
    if (visited.has(mapId)) return;
    visited.add(mapId);
    const summary = summariesById.get(mapId);
    if (!summary) return;
    visitedMapCount += 1;
    tensionCount += summary.tensionCount ?? 0;
    openQuestionCount += summary.openQuestionCount ?? 0;
    unverifiedAssumptionCount += summary.unverifiedAssumptionCount ?? 0;
    for (const childMapId of summary.linkedSubmapIds ?? []) {
      walk(childMapId);
    }
  };

  walk(targetSubmapId);
  return {
    tensionCount,
    openQuestionCount,
    unverifiedAssumptionCount,
    visitedMapCount,
  };
}

/**
 * Вычисляет быстрый детерминированный FNV-1a дайджест поддерева для кэширования сводок кроны
 * и сигнала «Трещина тезиса» (`System 1 AI` вызывается только при изменении `subtreeDigest`).
 */
export function computeSubtreeDigest(
  doc: MapDocument,
  rootNodeId: string,
  localPreviewByNodeId?: Record<string, string>,
): string {
  let hash = 2166136261;
  const feed = (str: string) => {
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
  };

  const visited = new Set<string>();
  const walk = (nid: string) => {
    if (visited.has(nid)) return;
    visited.add(nid);
    const n = doc.nodes[nid];
    if (!n) return;
    feed(`${n.id}:${n.text}|`);
    for (const cid of getEffectiveVisibleChildrenIds(doc, nid, { localPreviewByNodeId })) {
      walk(cid);
    }
  };
  walk(rootNodeId);
  return `sd1-${(hash >>> 0).toString(36)}`;
}

function tokenizeStem(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4)
      .map((w) => (w.length > 5 ? w.slice(0, 5) : w)),
  );
}

/**
 * Детерминированная детекция «Трещины тезиса» (`thesisDrift`) для офлайн/`air-gapped` контура:
 * срабатывает, когда дети ветки напрямую спорят со старым заголовком струной `⚡ но`
 * или когда крупная ветка (≥ 3 детей) ушла в общий новый фокус с нулевым пересечением со старым черновым заголовком.
 */
export function detectDeterministicThesisDrift(
  doc: MapDocument,
  parentNodeId: string,
  localPreviewByNodeId?: Record<string, string>,
): NodeThesisDriftDraft | null {
  const parent = doc.nodes[parentNodeId];
  if (!parent || parent.kind === 'central') return null;
  const childIds = getEffectiveVisibleChildrenIds(doc, parentNodeId, { localPreviewByNodeId });
  if (childIds.length < 2) return null;

  const digest = computeSubtreeDigest(doc, parentNodeId, localPreviewByNodeId);
  const childSet = new Set(childIds);

  // Сигнал 1: прямая струна `⚡ но` между ребёнком и самим родителем (ребёнок опровергает родительский тезис)
  const contradictingChild = (doc.relationships ?? []).find(
    (rel) =>
      isTensionRelationship(rel) &&
      ((rel.sourceNodeId === parentNodeId && childSet.has(rel.targetNodeId)) ||
        (rel.targetNodeId === parentNodeId && childSet.has(rel.sourceNodeId))),
  );
  if (contradictingChild) {
    const otherId =
      contradictingChild.sourceNodeId === parentNodeId
        ? contradictingChild.targetNodeId
        : contradictingChild.sourceNodeId;
    const otherText = (doc.nodes[otherId]?.text ?? '').trim();
    if (otherText) {
      return {
        suggestedTitle: `${parent.text.trim()} (с учётом: ${otherText.slice(0, 34)})`,
        rationale: 'Дочерний узел находится в прямом противоречии «⚡ но» со старым заголовком ветви',
        digest,
      };
    }
  }

  // Сигнал 2: у ветки >= 3 содержательных детей с общим ключевым корнем, которого вообще нет в черновом заголовке родителя
  if (childIds.length >= 3) {
    const parentStems = tokenizeStem(parent.text ?? '');
    const stemFreq = new Map<string, { count: number; sampleWord: string }>();
    let zeroOverlapCount = 0;

    for (const cid of childIds) {
      const child = doc.nodes[cid];
      if (!child) continue;
      const rawWords = (child.text ?? '')
        .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4);
      const cStems = tokenizeStem(child.text ?? '');
      let hasParentOverlap = false;
      for (const s of cStems) {
        if (parentStems.has(s)) hasParentOverlap = true;
      }
      if (!hasParentOverlap) zeroOverlapCount += 1;
      const seenInChild = new Set<string>();
      for (const word of rawWords) {
        const stem = word.toLowerCase().slice(0, 5);
        if (seenInChild.has(stem) || parentStems.has(stem)) continue;
        seenInChild.add(stem);
        const cur = stemFreq.get(stem);
        if (cur) cur.count += 1;
        else stemFreq.set(stem, { count: 1, sampleWord: word });
      }
    }

    if (zeroOverlapCount === childIds.length) {
      const dominant = Array.from(stemFreq.values()).sort((a, b) => b.count - a.count)[0];
      if (dominant && dominant.count >= Math.ceil(childIds.length * 0.66)) {
        return {
          suggestedTitle: `${parent.text.trim()}: фокус «${dominant.sampleWord}»`,
          rationale: `Содержимое ${childIds.length} дочерних ветвей сместилось к теме «${dominant.sampleWord}»`,
          digest,
        };
      }
    }
  }

  return null;
}

/**
 * Восходящий тепловизор «Пульс сада» (`O(V + E)` снизу вверх):
 * агрегирует `⚡ трения`, `? вопросы`, `⚠️ допущения`, свежие побеги и порталы `Sub-maps 🗺️`.
 */
export function computeGardenPulseTree(
  doc: MapDocument,
  options?: {
    summariesById?: ReadonlyMap<string, MapSummary>;
    localPreviewByNodeId?: Record<string, string>;
    thesisDriftsByNodeId?: Readonly<Record<string, NodeThesisDriftDraft>>;
  },
): Record<string, NodePulseSignal> {
  const directTensionByNode = new Map<string, number>();
  for (const rel of doc.relationships ?? []) {
    if (!isTensionRelationship(rel)) continue;
    directTensionByNode.set(rel.sourceNodeId, (directTensionByNode.get(rel.sourceNodeId) ?? 0) + 1);
    directTensionByNode.set(rel.targetNodeId, (directTensionByNode.get(rel.targetNodeId) ?? 0) + 1);
  }

  const signals: Record<string, NodePulseSignal> = {};
  const visited = new Set<string>();

  const computeNodeSignal = (nodeId: string): NodePulseSignal => {
    if (signals[nodeId]) return signals[nodeId]!;
    if (visited.has(nodeId)) {
      return {
        nodeId,
        directTensions: 0,
        subtreeTensions: 0,
        directQuestions: 0,
        subtreeQuestions: 0,
        directAssumptions: 0,
        subtreeAssumptions: 0,
        recentSprouts: 0,
        heatScore: 0,
      };
    }
    visited.add(nodeId);

    const node = doc.nodes[nodeId];
    if (!node) {
      return {
        nodeId,
        directTensions: 0,
        subtreeTensions: 0,
        directQuestions: 0,
        subtreeQuestions: 0,
        directAssumptions: 0,
        subtreeAssumptions: 0,
        recentSprouts: 0,
        heatScore: 0,
      };
    }

    let directTensions = directTensionByNode.get(nodeId) ?? 0;
    let directQuestions = isOpenQuestionNode(node) ? 1 : 0;
    const grounding = resolveEffectiveNodeGrounding(node);
    let directAssumptions = grounding?.status === 'assumption' ? 1 : 0;

    // Многоуровневая проводимость из вложенного портала `Sub-map 🗺️`
    const linkedMapId = node.attachments.linkedMapId?.trim();
    if (linkedMapId && linkedMapId !== doc.id) {
      const subPulse = rollupSubmapPulse(
        linkedMapId,
        options?.summariesById,
        new Set<string>([doc.id]),
      );
      directTensions += subPulse.tensionCount;
      directQuestions += subPulse.openQuestionCount;
      directAssumptions += subPulse.unverifiedAssumptionCount;
    }

    const streamMeta = node.pluginData?.streamOrigin as Partial<NodeStreamOriginMeta> | undefined;
    const ownRecent = streamMeta ? 1 : 0;

    let subtreeTensions = directTensions;
    let subtreeQuestions = directQuestions;
    let subtreeAssumptions = directAssumptions;
    let recentSprouts = ownRecent;

    const children = getEffectiveVisibleChildrenIds(doc, nodeId, {
      localPreviewByNodeId: options?.localPreviewByNodeId,
    });
    for (const cid of children) {
      const childSig = computeNodeSignal(cid);
      subtreeTensions += childSig.subtreeTensions;
      subtreeQuestions += childSig.subtreeQuestions;
      subtreeAssumptions += childSig.subtreeAssumptions;
      recentSprouts += childSig.recentSprouts;
    }

    const explicitDrift = options?.thesisDriftsByNodeId?.[nodeId];
    const currentDigest =
      children.length >= 2
        ? computeSubtreeDigest(doc, nodeId, options?.localPreviewByNodeId)
        : null;
    const validExplicitDrift =
      explicitDrift && (!currentDigest || explicitDrift.digest === currentDigest)
        ? explicitDrift
        : null;
    const thesisDrift =
      validExplicitDrift ??
      (children.length >= 2
        ? detectDeterministicThesisDrift(doc, nodeId, options?.localPreviewByNodeId)
        : null);

    const heatScore =
      subtreeTensions * 3 +
      subtreeAssumptions * 2 +
      subtreeQuestions * 1.5 +
      (thesisDrift ? 4 : 0) +
      Math.min(3, recentSprouts * 0.5);

    const signal: NodePulseSignal = {
      nodeId,
      directTensions,
      subtreeTensions,
      directQuestions,
      subtreeQuestions,
      directAssumptions,
      subtreeAssumptions,
      recentSprouts,
      heatScore: Math.round(heatScore * 100) / 100,
      ...(thesisDrift ? { thesisDrift } : {}),
    };
    signals[nodeId] = signal;
    return signal;
  };

  for (const nid of Object.keys(doc.nodes)) {
    computeNodeSignal(nid);
  }
  return signals;
}

/**
 * Детерминированная `< 1 мс` 1-фразовая сводка кроны для спутникового `Semantic LOD` (`< 0.40x`):
 * отдаёт приоритет явному выводу `⇒ вывод`, затем ядру наибольшей массы `streamOrigin.mass`,
 * затем компактному перечислению главных под-ветвей.
 */
export function buildDeterministicCanopySummary(
  doc: MapDocument,
  trunkNodeId: string,
  localPreviewByNodeId?: Record<string, string>,
): string {
  const trunk = doc.nodes[trunkNodeId];
  if (!trunk) return '';
  const childIds = getEffectiveVisibleChildrenIds(doc, trunkNodeId, { localPreviewByNodeId });
  if (childIds.length === 0) {
    return resolveContentDisplaySummary(getNodeContent(trunk), trunk.fallbackRepresentation).trim();
  }

  // 1. Явный вывод `⇒ вывод` внутри поддерева
  const childSet = new Set(childIds);
  for (const rel of doc.relationships ?? []) {
    const shift = (rel.pluginData?.streamOrigin as { shift?: string } | undefined)?.shift;
    if (
      (shift === 'conclusion' || (rel.label ?? '').includes('⇒')) &&
      (childSet.has(rel.targetNodeId) || rel.sourceNodeId === trunkNodeId)
    ) {
      const target = doc.nodes[rel.targetNodeId];
      if (target?.text.trim()) {
        return `⇒ ${target.text.trim().slice(0, 68)}`;
      }
    }
  }

  // 2. Самое массивное ядро потока (`×2+`) или первые 2 вехи кроны
  const ranked = childIds
    .map((cid) => doc.nodes[cid])
    .filter((n): n is MindNode => Boolean(n && n.text.trim()))
    .sort((a, b) => {
      const massA =
        ((a.pluginData?.streamOrigin as { mass?: number } | undefined)?.mass ?? 1) +
        a.childrenIds.length * 0.4;
      const massB =
        ((b.pluginData?.streamOrigin as { mass?: number } | undefined)?.mass ?? 1) +
        b.childrenIds.length * 0.4;
      return massB - massA;
    });

  const topLabels = ranked.slice(0, 2).map((n) => {
    const clean = n.text.replace(/\s+/g, ' ').trim();
    return clean.length > 30 ? `${clean.slice(0, 29)}…` : clean;
  });

  if (topLabels.length === 0) return trunk.text.trim();
  const rest = ranked.length - topLabels.length;
  return rest > 0 ? `${topLabels.join(' · ')} (+${rest})` : topLabels.join(' · ');
}

export interface SemanticCanopyCapsule {
  trunkNodeId: string;
  trunkTitle: string;
  summaryText: string;
  /** Усечённый текст, гарантированно помещающийся внутрь `screenWidth` без переполнения */
  displayText: string;
  worldX: number;
  worldY: number;
  /** Сторона выноса относительно родительского корня (-1 влево, +1 вправо) */
  side: -1 | 1;
  /** Единая экранная ширина и высота капсулы (px) для declutter и SVG-рендера */
  screenWidth: number;
  screenHeight: number;
  /** Экранный сдвиг центра капсулы относительно (worldX * zoom, worldY * zoom) */
  screenOffsetX: number;
  screenOffsetY: number;
  color: string;
  retractedLeafCount: number;
  heatScore: number;
}

/**
 * Консервативная оценка экранной ширины полужирной подписи капсулы (fontWeight 650, кириллица + emoji),
 * независимая от DOM/geometry, чтобы `core/model` не создавал циклических импортов с `core/geometry`.
 */
export function estimateCanopyCapsuleTextPx(text: string, fontSizePx: number): number {
  let units = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (ch === ' ' || ch === '.' || ch === ',' || ch === ':' || ch === ';' || ch === '!' || ch === '·') {
      units += 0.36;
    } else if (ch === 'i' || ch === 'l' || ch === 'I' || ch === '1' || ch === '(' || ch === ')' || ch === '/' || ch === '-' || ch === '–') {
      units += 0.42;
    } else if (ch === '—' || ch === '…') {
      units += 0.88;
    } else if (cp > 0x2300) {
      units += 1.18;
    } else if (ch === 'w' || ch === 'm' || ch === 'W' || ch === 'M' || 'жшщюфымЖШЩЮФЫМ'.includes(ch)) {
      units += 0.82;
    } else if ((cp >= 0x41 && cp <= 0x5a) || (cp >= 0x410 && cp <= 0x42f) || cp === 0x401) {
      units += 0.78;
    } else {
      units += 0.65;
    }
  }
  return units * fontSizePx * 1.08;
}

function fitCanopyCapsuleDisplayText(
  raw: string,
  maxTextPx: number,
  fontSizePx: number,
): { displayText: string; textPx: number } {
  const clean = raw.replace(/\s+/g, ' ').trim();
  const fullPx = estimateCanopyCapsuleTextPx(clean, fontSizePx);
  if (fullPx <= maxTextPx) {
    return { displayText: clean, textPx: fullPx };
  }
  const chars = Array.from(clean);
  const ellipsisPx = estimateCanopyCapsuleTextPx('…', fontSizePx);
  const budget = Math.max(fontSizePx * 3, maxTextPx - ellipsisPx);
  let cut = chars.length;
  while (cut > 1) {
    cut -= 1;
    const candidate = chars.slice(0, cut).join('').replace(/[\s·,;:—–-]+$/u, '');
    if (!candidate) break;
    const w = estimateCanopyCapsuleTextPx(candidate, fontSizePx);
    if (w <= budget) {
      const displayText = `${candidate}…`;
      return { displayText, textPx: w + ellipsisPx };
    }
  }
  const fallback = `${chars[0] ?? ''}…`;
  return { displayText: fallback, textPx: estimateCanopyCapsuleTextPx(fallback, fontSizePx) };
}

export interface ResolvedSemanticLodState {
  isLodActive: boolean;
  isSatelliteCanopyZoom: boolean;
  /** Минимальный допустимый экранный кегль текста с учётом `uiControlScale` (Comfort Mode) */
  minReadableScreenPx: number;
  /** Видимые на текущем уровне LOD узлы (без мутации `node.collapsed`!) */
  lodVisibleNodeIds: string[];
  /** Сколько мелких листьев оптически втянуто в мембрану родительского узла */
  retractedCountByHostId: Record<string, number>;
  /** Прошедшие экранный anti-overlap declutter капсулы 1-фразовой выжимки кроны */
  canopyCapsules: SemanticCanopyCapsule[];
}

/**
 * Локальный суверенный `Semantic LOD` камеры (`≠ node.collapsed`, `0 Undo`, `0 Yjs`):
 * 1. Масштабирует порог экранного кегля на `uiControlScale` (`13 px` в `1.0x` -> `~17.6 px` в `Comfort Mode 1.35x`).
 * 2. Оптически втягивает нечитаемо мелкую листву в мембрану родительских ветвей.
 * 3. На спутниковой высоте (`zoom < 0.40 * uiControlScale`) проявляет у стволов капсулы 1-фразовой
 *    сводки кроны с выносом наружу от центра и точным экранным bounding-box declutter.
 */
export function resolveSemanticLodState(
  doc: MapDocument,
  options: {
    zoom: number;
    uiControlScale?: number;
    enabled?: boolean;
    editingNodeId?: string | null;
    selectedNodeIds?: readonly string[];
    localPreviewByNodeId?: Record<string, string>;
    canopySummariesByNodeId?: Readonly<Record<string, string>>;
    pulseByNodeId?: Readonly<Record<string, NodePulseSignal>>;
  },
): ResolvedSemanticLodState {
  const scale = Math.max(0.85, Math.min(1.6, options.uiControlScale ?? 1));
  const minReadableScreenPx = Math.round(13 * scale * 10) / 10;
  const zoom = Math.max(0.05, options.zoom || 1);
  const baseVisible = getVisibleNodeIds(doc, options.localPreviewByNodeId);

  const satelliteThreshold = 0.4 * scale;
  const midCanopyThreshold = 0.54 * scale;
  const leafRetractThreshold = 0.68 * scale;
  const isLodActive = options.enabled !== false && zoom < leafRetractThreshold;
  const isSatelliteCanopyZoom = options.enabled !== false && zoom < satelliteThreshold;

  if (!isLodActive) {
    return {
      isLodActive: false,
      isSatelliteCanopyZoom: false,
      minReadableScreenPx,
      lodVisibleNodeIds: baseVisible,
      retractedCountByHostId: {},
      canopyCapsules: [],
    };
  }

  const protectedIds = new Set<string>(options.selectedNodeIds ?? []);
  if (options.editingNodeId) protectedIds.add(options.editingNodeId);
  // Защищаем также цепочку предков выделенных/редактируемых узлов
  for (const pid of Array.from(protectedIds)) {
    let cur = doc.nodes[pid];
    const guard = new Set<string>();
    while (cur?.parentId && !guard.has(cur.id)) {
      guard.add(cur.id);
      protectedIds.add(cur.parentId);
      cur = doc.nodes[cur.parentId];
    }
  }

  // Максимальная глубина дерева, остающаяся оптически развёрнутой на данном зуме:
  // - спутниковый зум (< 0.40 * scale): корни (0) и главные стволы (1);
  // - панорамный зум (< 0.54 * scale): уровни 0..2;
  // - средний детальный зум (< 0.68 * scale): уровни 0..3;
  // - >= 0.68 * scale: полное раскрытие всех уровней.
  const maxExpandedDepth = isSatelliteCanopyZoom
    ? 1
    : zoom < midCanopyThreshold
      ? 2
      : 3;
  const baseVisibleSet = new Set(baseVisible);
  const visibleLodSet = new Set<string>();

  // Гарантируем связность дерева: если потомок остаётся видимым (по крупному кеглю,
  // глубине или выделению), вся его цепочка предков также остаётся видимой, чтобы
  // узлы никогда не «отрывались» от своих ветвей при масштабировании.
  const keepWithAncestors = (nodeId: string) => {
    let curId: string | null = nodeId;
    while (curId && !visibleLodSet.has(curId) && baseVisibleSet.has(curId)) {
      visibleLodSet.add(curId);
      curId = doc.nodes[curId]?.parentId ?? null;
    }
  };

  for (const id of baseVisible) {
    const node = doc.nodes[id];
    if (!node) continue;
    if (node.parentId === null || protectedIds.has(id)) {
      keepWithAncestors(id);
      continue;
    }
    const depth = getNodeDepth(doc, id);
    const screenFontPx = (node.style.fontSize || 14) * zoom;
    if (depth <= maxExpandedDepth || screenFontPx >= minReadableScreenPx) {
      keepWithAncestors(id);
    }
  }

  const lodVisibleNodeIds: string[] = [];
  const retractedCountByHostId: Record<string, number> = {};

  const findVisibleHostAncestor = (nodeId: string): string | null => {
    let cur = doc.nodes[nodeId];
    const seen = new Set<string>();
    while (cur?.parentId && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (visibleLodSet.has(cur.parentId)) {
        return cur.parentId;
      }
      cur = doc.nodes[cur.parentId];
    }
    return null;
  };

  for (const id of baseVisible) {
    if (visibleLodSet.has(id)) {
      lodVisibleNodeIds.push(id);
    } else {
      const hostId = findVisibleHostAncestor(id);
      if (hostId) {
        retractedCountByHostId[hostId] = (retractedCountByHostId[hostId] ?? 0) + 1;
      }
    }
  }

  // Строим капсулы 1-фразовой выжимки кроны на спутниковой высоте с единой геометрией и экранным declutter
  interface RawCapsuleCandidate {
    trunkNodeId: string;
    trunkTitle: string;
    summaryText: string;
    displayText: string;
    worldX: number;
    worldY: number;
    rootScreenX: number;
    rootScreenY: number;
    rootHalfW: number;
    trunkHalfH: number;
    side: -1 | 1;
    screenWidth: number;
    screenHeight: number;
    color: string;
    retractedLeafCount: number;
    heatScore: number;
  }

  const fontSizePx = 11.5 * scale;
  const padX = 24 * scale;
  const maxScreenW = 248 * scale;
  const minScreenW = 110 * scale;
  const capsuleScreenH = Math.round(26 * scale);

  type ScreenBox = { minX: number; maxX: number; minY: number; maxY: number };
  const boxesOverlap = (a: ScreenBox, b: ScreenBox) =>
    a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

  const rootScreenBoxes: ScreenBox[] = [];
  const rawCapsules: RawCapsuleCandidate[] = [];

  if (isSatelliteCanopyZoom) {
    const lodSet = new Set(lodVisibleNodeIds);
    for (const rootId of doc.rootIds) {
      const root = doc.nodes[rootId];
      if (!root) continue;
      const rootScreenX = root.geometry.x * zoom;
      const rootScreenY = root.geometry.y * zoom;
      const rootHalfW = (Math.max(root.geometry.width ?? 250, 260) * zoom) / 2 + 12 * scale;
      const rootHalfH = (Math.max(root.geometry.height ?? 124, 180) * zoom) / 2 + 10 * scale;
      rootScreenBoxes.push({
        minX: rootScreenX - rootHalfW,
        maxX: rootScreenX + rootHalfW,
        minY: rootScreenY - rootHalfH,
        maxY: rootScreenY + rootHalfH,
      });

      const trunks = getEffectiveVisibleChildrenIds(doc, rootId, {
        localPreviewByNodeId: options.localPreviewByNodeId,
      });
      for (const trunkId of trunks) {
        if (!lodSet.has(trunkId)) continue;
        const trunk = doc.nodes[trunkId];
        if (!trunk) continue;
        const retracted = retractedCountByHostId[trunkId] ?? 0;
        const visibleSubKids = getEffectiveVisibleChildrenIds(doc, trunkId, {
          localPreviewByNodeId: options.localPreviewByNodeId,
        });
        if (retracted === 0 && visibleSubKids.length === 0) continue;

        const customSummary = options.canopySummariesByNodeId?.[trunkId]?.trim();
        const summaryText =
          customSummary ||
          buildDeterministicCanopySummary(doc, trunkId, options.localPreviewByNodeId);
        if (!summaryText) continue;

        const { displayText, textPx } = fitCanopyCapsuleDisplayText(
          summaryText,
          maxScreenW - padX,
          fontSizePx,
        );
        const screenWidth = Math.ceil(Math.max(minScreenW, Math.min(maxScreenW, textPx + padX)));

        const side: -1 | 1 = trunk.geometry.x < root.geometry.x - 1 ? -1 : 1;
        const estTrunkH =
          trunk.kind === 'box'
            ? Math.max(trunk.geometry.height ?? 68, 76)
            : Math.max((trunk.style.fontSize || 16) * 2.2, 36);
        const trunkHalfH = Math.max(12 * scale, (estTrunkH * zoom) / 2);

        const pulse = options.pulseByNodeId?.[trunkId];
        const heatScore = (pulse?.heatScore ?? 0) + retracted * 0.6 + visibleSubKids.length * 0.5;
        rawCapsules.push({
          trunkNodeId: trunkId,
          trunkTitle: trunk.text.trim() || 'Ветвь',
          summaryText,
          displayText,
          worldX: trunk.geometry.x,
          worldY: trunk.geometry.y,
          rootScreenX,
          rootScreenY,
          rootHalfW,
          trunkHalfH,
          side,
          screenWidth,
          screenHeight: capsuleScreenH,
          color: trunk.style.branchColor,
          retractedLeafCount: retracted,
          heatScore: Math.round(heatScore * 100) / 100,
        });
      }
    }
  }

  // Экранный bounding-box declutter (приоритет по массе / теплу ветви) с защитой центральной идеи и выносом наружу
  rawCapsules.sort((a, b) => b.heatScore - a.heatScore);
  const placedCapsuleBoxes: ScreenBox[] = [];
  const canopyCapsules: SemanticCanopyCapsule[] = [];

  for (const cap of rawCapsules) {
    const sx = cap.worldX * zoom;
    const sy = cap.worldY * zoom;
    const halfW = cap.screenWidth / 2;
    const halfH = cap.screenHeight / 2;
    const clearGapX = 8 * scale;
    const clearGapY = 8 * scale;

    // Горизонтальный центр капсулы: не позволяем капсуле пересекать область центральной идеи
    let cx = sx;
    if (cap.side === -1) {
      const maxAllowedRight = cap.rootScreenX - cap.rootHalfW - clearGapX;
      if (cx + halfW > maxAllowedRight) {
        cx = maxAllowedRight - halfW;
      }
    } else {
      const minAllowedLeft = cap.rootScreenX + cap.rootHalfW + clearGapX;
      if (cx - halfW < minAllowedLeft) {
        cx = minAllowedLeft + halfW;
      }
    }

    // Вертикальное размещение: верхние стволы — над ветвью, явно нижние стволы (>= 12 screen px ниже корня) — под ветвью
    const dyScreen = sy - cap.rootScreenY;
    const isClearlyLower = dyScreen >= 12;
    const vertShift = cap.trunkHalfH + halfH + clearGapY;
    const cy = isClearlyLower ? sy + vertShift : sy - vertShift;

    const box: ScreenBox = {
      minX: cx - halfW - 5,
      maxX: cx + halfW + 5,
      minY: cy - halfH - 4,
      maxY: cy + halfH + 4,
    };

    const overlapsCapsule = placedCapsuleBoxes.some((b) => boxesOverlap(box, b));
    const overlapsRoot = rootScreenBoxes.some((b) => boxesOverlap(box, b));
    if (!overlapsCapsule && !overlapsRoot) {
      placedCapsuleBoxes.push(box);
      canopyCapsules.push({
        trunkNodeId: cap.trunkNodeId,
        trunkTitle: cap.trunkTitle,
        summaryText: cap.summaryText,
        displayText: cap.displayText,
        worldX: cap.worldX,
        worldY: cap.worldY,
        side: cap.side,
        screenWidth: cap.screenWidth,
        screenHeight: cap.screenHeight,
        screenOffsetX: Math.round((cx - sx) * 10) / 10,
        screenOffsetY: Math.round((cy - sy) * 10) / 10,
        color: cap.color,
        retractedLeafCount: cap.retractedLeafCount,
        heatScore: cap.heatScore,
      });
    }
  }

  return {
    isLodActive: true,
    isSatelliteCanopyZoom,
    minReadableScreenPx,
    lodVisibleNodeIds,
    retractedCountByHostId,
    canopyCapsules,
  };
}

export interface ProgressiveLodFocusStep {
  targetZoom: number;
  focusPoint: { x: number; y: number };
  durationMs: number;
  /** Истина, если после этого шага под веткой ещё останутся свёрнутые глубокие уровни (будет следующий этап). */
  hasMoreStages: boolean;
}

/**
 * Вычисляет следующий плавный этап приближения и раскрытия для клика по мембране `·N`
 * или спутниковой капсуле кроны: вместо резкого прыжка на 95% поэтапно открывает уровни
 * глубины (1 → 2 → 3 → детали) и центрирует камеру на раскрывающемся слое.
 */
export function computeProgressiveLodFocusTarget(
  doc: MapDocument,
  hostId: string,
  options: {
    currentZoom: number;
    uiControlScale?: number;
    paneWidth: number;
    paneHeight: number;
    localPreviewByNodeId?: Record<string, string>;
  },
): ProgressiveLodFocusStep | null {
  const host = doc.nodes[hostId];
  if (!host) return null;

  const scale = Math.max(0.85, Math.min(1.6, options.uiControlScale ?? 1));
  const currentZoom = Math.max(0.05, options.currentZoom || 1);
  const hostDepth = getNodeDepth(doc, hostId);
  const directChildIds = getEffectiveVisibleChildrenIds(doc, hostId, {
    localPreviewByNodeId: options.localPreviewByNodeId,
  });

  // Определяем максимальную глубину видимого (не свёрнутого вручную) поддерева под host
  let maxSubtreeDepth = hostDepth;
  const visited = new Set<string>([hostId]);
  const walkDepth = (id: string, depth: number) => {
    if (depth > maxSubtreeDepth) maxSubtreeDepth = depth;
    const n = doc.nodes[id];
    if (!n || n.collapsed) return;
    const kids = getEffectiveVisibleChildrenIds(doc, id, {
      localPreviewByNodeId: options.localPreviewByNodeId,
    });
    for (const cid of kids) {
      if (visited.has(cid)) continue;
      visited.add(cid);
      walkDepth(cid, depth + 1);
    }
  };
  for (const cid of directChildIds) {
    if (!visited.has(cid)) {
      visited.add(cid);
      walkDepth(cid, hostDepth + 1);
    }
  }

  const hasDeeperChildren = maxSubtreeDepth > hostDepth + 1;
  const satelliteThreshold = 0.4 * scale;
  const midCanopyThreshold = 0.54 * scale;
  const leafRetractThreshold = 0.68 * scale;

  // Габариты раскрываемого слоя (host + его непосредственные дети), чтобы ветка и новый уровень попали в кадр
  const layerNodes: MindNode[] = [host];
  for (const cid of directChildIds) {
    const child = doc.nodes[cid];
    if (child) layerNodes.push(child);
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const n of layerNodes) {
    const hw = Math.max(60, (n.geometry.width ?? 160) / 2);
    const hh = Math.max(24, (n.geometry.height ?? 48) / 2);
    minX = Math.min(minX, n.geometry.x - hw);
    maxX = Math.max(maxX, n.geometry.x + hw);
    minY = Math.min(minY, n.geometry.y - hh);
    maxY = Math.max(maxY, n.geometry.y + hh);
  }
  const boxCenterX = (minX + maxX) / 2;
  const boxCenterY = (minY + maxY) / 2;
  const focusPoint = {
    x: Math.round((boxCenterX * 0.72 + host.geometry.x * 0.28) * 10) / 10,
    y: Math.round((boxCenterY * 0.72 + host.geometry.y * 0.28) * 10) / 10,
  };

  const spanW = Math.max(220, maxX - minX + 140);
  const spanH = Math.max(160, maxY - minY + 140);
  const paneW = Math.max(320, options.paneWidth || 1000);
  const paneH = Math.max(240, options.paneHeight || 700);
  const fitZoom = Math.min(paneW / spanW, paneH / spanH);

  let targetZoom: number;
  let hasMoreStages = false;

  if (hostDepth <= 1 && currentZoom < satelliteThreshold && hasDeeperChildren) {
    // Этап 1: спутник -> панорама уровня 2 (оставляя уровень 3+ в своих ·N даже при крупном шрифте до 28px)
    const minTier2 = Math.round(0.42 * scale * 100) / 100;
    const maxTier2 = Math.round(0.45 * scale * 100) / 100;
    targetZoom = Math.max(minTier2, Math.min(maxTier2, fitZoom));
    hasMoreStages = true;
  } else if (hostDepth <= 2 && currentZoom < midCanopyThreshold && hasDeeperChildren) {
    // Этап 2: панорама -> средний детальный уровень 3 (оставляя уровень 4+ в своих ·N)
    const minTier3 = Math.round(0.56 * scale * 100) / 100;
    const maxTier3 = Math.round(0.60 * scale * 100) / 100;
    targetZoom = Math.max(minTier3, Math.min(maxTier3, fitZoom));
    hasMoreStages = maxSubtreeDepth > 3;
  } else {
    // Финальный этап: комфортное раскрытие оставшейся листвы без перезума на 96%
    const minFullZoom = Math.round(Math.max(leafRetractThreshold + 0.04, currentZoom + 0.14) * 100) / 100;
    const maxFullZoom = Math.max(minFullZoom, 0.88);
    targetZoom = Math.max(minFullZoom, Math.min(maxFullZoom, fitZoom));
    hasMoreStages = false;
  }

  targetZoom = Math.round(Math.max(0.2, Math.min(1.4, targetZoom)) * 100) / 100;
  const zoomRatio = Math.abs(Math.log(Math.max(0.05, targetZoom) / currentZoom));
  const durationMs = Math.round(Math.min(680, Math.max(460, 440 + zoomRatio * 260)));

  return {
    targetZoom,
    focusPoint,
    durationMs,
    hasMoreStages,
  };
}
