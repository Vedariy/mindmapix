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
  worldX: number;
  worldY: number;
  color: string;
  retractedLeafCount: number;
  heatScore: number;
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
 * 3. На спутниковой высоте (`zoom < 0.40 * uiControlScale`) проявляет над стволами капсулы 1-фразовой
 *    сводки кроны с быстрым экранным bounding-box declutter по приоритету массы/тепла ветви.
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
  const leafRetractThreshold = 0.62 * scale;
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
  // на спутниковом зуме (< 0.40 * scale) остаются корни (0) и главные стволы (1);
  // на среднем панорамном зуме (< 0.62 * scale) остаются уровни 0..2, а мелкая листва 3+ втягивается.
  const maxExpandedDepth = isSatelliteCanopyZoom ? 1 : 2;
  const lodVisibleNodeIds: string[] = [];
  const retractedCountByHostId: Record<string, number> = {};

  const findVisibleHostAncestor = (nodeId: string): string | null => {
    let cur = doc.nodes[nodeId];
    const seen = new Set<string>();
    while (cur?.parentId && !seen.has(cur.id)) {
      seen.add(cur.id);
      const parent = doc.nodes[cur.parentId];
      if (!parent) break;
      const pDepth = getNodeDepth(doc, parent.id);
      const screenFontPx = (parent.style.fontSize || 14) * zoom;
      if (pDepth <= maxExpandedDepth || screenFontPx >= minReadableScreenPx || protectedIds.has(parent.id)) {
        return parent.id;
      }
      cur = parent;
    }
    return null;
  };

  for (const id of baseVisible) {
    const node = doc.nodes[id];
    if (!node) continue;
    if (node.parentId === null || protectedIds.has(id)) {
      lodVisibleNodeIds.push(id);
      continue;
    }
    const depth = getNodeDepth(doc, id);
    const screenFontPx = (node.style.fontSize || 14) * zoom;
    if (depth <= maxExpandedDepth || screenFontPx >= minReadableScreenPx) {
      lodVisibleNodeIds.push(id);
    } else {
      const hostId = findVisibleHostAncestor(id);
      if (hostId) {
        retractedCountByHostId[hostId] = (retractedCountByHostId[hostId] ?? 0) + 1;
      }
    }
  }

  // Строим капсулы 1-фразовой выжимки кроны на спутниковой высоте с экранным declutter
  const rawCapsules: SemanticCanopyCapsule[] = [];
  if (isSatelliteCanopyZoom) {
    const lodSet = new Set(lodVisibleNodeIds);
    for (const rootId of doc.rootIds) {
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

        const pulse = options.pulseByNodeId?.[trunkId];
        const heatScore = (pulse?.heatScore ?? 0) + retracted * 0.6 + visibleSubKids.length * 0.5;
        rawCapsules.push({
          trunkNodeId: trunkId,
          trunkTitle: trunk.text.trim() || 'Ветвь',
          summaryText,
          worldX: trunk.geometry.x,
          worldY: trunk.geometry.y,
          color: trunk.style.branchColor,
          retractedLeafCount: retracted,
          heatScore: Math.round(heatScore * 100) / 100,
        });
      }
    }
  }

  // Экранный bounding-box declutter (приоритет по массе / теплу ветви)
  rawCapsules.sort((a, b) => b.heatScore - a.heatScore);
  const placedScreenBoxes: Array<{ minX: number; maxX: number; minY: number; maxY: number }> = [];
  const canopyCapsules: SemanticCanopyCapsule[] = [];

  const approxScreenH = 38 * scale;
  for (const cap of rawCapsules) {
    const sx = cap.worldX * zoom;
    const sy = cap.worldY * zoom;
    const approxScreenW = Math.min(270, Math.max(128, cap.summaryText.length * 7.2)) * scale;
    const box = {
      minX: sx - approxScreenW / 2 - 6,
      maxX: sx + approxScreenW / 2 + 6,
      minY: sy - approxScreenH / 2 - 4,
      maxY: sy + approxScreenH / 2 + 4,
    };
    const overlaps = placedScreenBoxes.some(
      (b) => box.minX <= b.maxX && box.maxX >= b.minX && box.minY <= b.maxY && box.maxY >= b.minY,
    );
    if (!overlaps) {
      placedScreenBoxes.push(box);
      canopyCapsules.push(cap);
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
