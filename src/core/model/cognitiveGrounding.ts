// SPDX-License-Identifier: MIT

import { getEffectiveVisibleChildrenIds } from './decisionForks';
import type {
  AssumptionStressImpact,
  DocumentSourceAnchor,
  MapDocument,
  MindNode,
  NodeGroundingMeta,
  Relationship,
} from './types';

export interface EffectiveNodeGrounding {
  status: 'pillar' | 'assumption';
  sourceKind: NodeGroundingMeta['sourceKind'];
  sourceAnchor?: DocumentSourceAnchor;
  authorGroundingNote?: string;
  rationale?: string;
  updatedAt?: string;
}

export function getNodeDocumentSourceAnchor(
  node: Pick<MindNode, 'pluginData'> | undefined,
): DocumentSourceAnchor | null {
  const raw = node?.pluginData?.sourceAnchor as Partial<DocumentSourceAnchor> | undefined;
  if (!raw || typeof raw.fileName !== 'string' || !raw.fileName.trim()) {
    return null;
  }
  return {
    assetId: typeof raw.assetId === 'string' ? raw.assetId : '',
    fileName: raw.fileName.trim(),
    ...(typeof raw.ownerNodeId === 'string' ? { ownerNodeId: raw.ownerNodeId } : {}),
    ...(typeof raw.quoteExcerpt === 'string' && raw.quoteExcerpt.trim()
      ? { quoteExcerpt: raw.quoteExcerpt.trim() }
      : {}),
  };
}

export function getNodeGroundingMeta(
  node: Pick<MindNode, 'pluginData'> | undefined,
): NodeGroundingMeta | null {
  const raw = node?.pluginData?.grounding as Partial<NodeGroundingMeta> | undefined;
  if (!raw || (raw.status !== 'pillar' && raw.status !== 'assumption')) {
    return null;
  }
  const sourceKind: NodeGroundingMeta['sourceKind'] =
    raw.sourceKind === 'document-anchor' ||
    raw.sourceKind === 'author-guarantee' ||
    raw.sourceKind === 'manual-assumption' ||
    raw.sourceKind === 'system1-candidate'
      ? raw.sourceKind
      : raw.status === 'pillar'
        ? 'author-guarantee'
        : 'manual-assumption';
  return {
    status: raw.status,
    sourceKind,
    ...(typeof raw.authorGroundingNote === 'string' && raw.authorGroundingNote.trim()
      ? { authorGroundingNote: raw.authorGroundingNote.trim() }
      : {}),
    ...(typeof raw.rationale === 'string' && raw.rationale.trim()
      ? { rationale: raw.rationale.trim() }
      : {}),
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
}

/**
 * Вычисляет эффективный эпистемический статус узла (`Опора` vs `Допущение`).
 * Два равноправных источника твёрдой Опоры:
 * 1. Верифицированная цитата прикреплённого документа (`DocumentSourceAnchor`).
 * 2. Явная маркировка владельца карты с кратким обоснованием (`authorGroundingNote`).
 */
export function resolveEffectiveNodeGrounding(
  node: Pick<MindNode, 'pluginData'> | undefined,
): EffectiveNodeGrounding | null {
  if (!node) return null;
  const explicit = getNodeGroundingMeta(node);
  const anchor = getNodeDocumentSourceAnchor(node);

  // Явная отметка владельца «Опора» или «Допущение» имеет приоритет над авто-выводом,
  // но при наличии цитаты документа и отсутствии явного отката в допущение — это Опора.
  if (explicit?.status === 'pillar') {
    return {
      status: 'pillar',
      sourceKind:
        explicit.sourceKind === 'document-anchor' && anchor
          ? 'document-anchor'
          : explicit.authorGroundingNote
            ? 'author-guarantee'
            : anchor
              ? 'document-anchor'
              : explicit.sourceKind,
      ...(anchor ? { sourceAnchor: anchor } : {}),
      ...(explicit.authorGroundingNote ? { authorGroundingNote: explicit.authorGroundingNote } : {}),
      ...(explicit.updatedAt ? { updatedAt: explicit.updatedAt } : {}),
    };
  }

  if (explicit?.status === 'assumption') {
    return {
      status: 'assumption',
      sourceKind: explicit.sourceKind,
      ...(anchor ? { sourceAnchor: anchor } : {}),
      ...(explicit.rationale ? { rationale: explicit.rationale } : {}),
      ...(explicit.updatedAt ? { updatedAt: explicit.updatedAt } : {}),
    };
  }

  if (anchor) {
    return {
      status: 'pillar',
      sourceKind: 'document-anchor',
      sourceAnchor: anchor,
    };
  }

  return null;
}

function isCausalDependencyRelationship(rel: Relationship): boolean {
  const aqalRel = rel.pluginData?.aqal as { isPolarity?: boolean; hotSpot?: boolean } | undefined;
  if (aqalRel?.isPolarity) return false;
  const streamMeta = rel.pluginData?.streamOrigin as { shift?: string } | undefined;
  if (streamMeta?.shift === 'tension') return false;
  if (streamMeta?.shift === 'cause' || streamMeta?.shift === 'conclusion') return true;
  // Направленная связь source -> target без флага полярности трактуется как зависимость вывода
  return rel.style?.arrowEnds !== 'none';
}

/**
 * Стресс-тест «А если нет?» за `< 1 мс` (`O(V + E)`, строго read-only).
 * Выявляет каскад потери опоры:
 * 1. Всё активное дочернее поддерево тестируемого узла (с учётом развилок).
 * 2. Транзитивно достижимые выводы по исходящим причинным/направленным связям (`питает`, `⇒ вывод`, `→`).
 * 3. Карточки `HorizonPossibility`, чьи `sourceNodeIds` опираются на затронутые узлы.
 */
export function computeAssumptionStressTestImpact(
  doc: MapDocument,
  assumptionNodeId: string | null | undefined,
  localPreviewVariantByNodeId?: Record<string, string>,
): AssumptionStressImpact | null {
  if (!assumptionNodeId || !doc.nodes[assumptionNodeId]) {
    return null;
  }

  const affectedNodeSet = new Set<string>();
  const affectedRelSet = new Set<string>();
  const queue: string[] = [assumptionNodeId];
  affectedNodeSet.add(assumptionNodeId);

  const outgoingByNode = new Map<string, Relationship[]>();
  for (const rel of doc.relationships ?? []) {
    if (!isCausalDependencyRelationship(rel)) continue;
    const list = outgoingByNode.get(rel.sourceNodeId);
    if (list) list.push(rel);
    else outgoingByNode.set(rel.sourceNodeId, [rel]);
  }

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const current = doc.nodes[currentId];
    if (!current) continue;

    // 1. Активные дети (с учётом развилок)
    const visibleChildren = getEffectiveVisibleChildrenIds(doc, currentId, {
      localPreviewByNodeId: localPreviewVariantByNodeId,
    });
    for (const childId of visibleChildren) {
      if (!doc.nodes[childId] || affectedNodeSet.has(childId)) continue;
      affectedNodeSet.add(childId);
      queue.push(childId);
    }

    // 2. Исходящие направленные / причинные связи
    const outgoing = outgoingByNode.get(currentId);
    if (outgoing) {
      for (const rel of outgoing) {
        if (!doc.nodes[rel.targetNodeId]) continue;
        affectedRelSet.add(rel.id);
        if (!affectedNodeSet.has(rel.targetNodeId)) {
          affectedNodeSet.add(rel.targetNodeId);
          queue.push(rel.targetNodeId);
        }
      }
    }
  }

  // 3. Проверка карточек Горизонта
  const possibilities = doc.meta.horizon?.possibilities ?? [];
  const focusedId = doc.meta.horizon?.focusedPossibilityId ?? null;
  const affectedPossibilityIds: string[] = [];
  let breaksFocusedGoal = false;

  for (const card of possibilities) {
    if (card.state === 'dormant') continue;
    const hits = (card.sourceNodeIds ?? []).some((sid) => affectedNodeSet.has(sid));
    if (hits) {
      affectedPossibilityIds.push(card.id);
      if (card.id === focusedId || card.state === 'focused') {
        breaksFocusedGoal = true;
      }
    }
  }

  const affectedNodeIds = Array.from(affectedNodeSet);
  const isKeystoneAssumption =
    breaksFocusedGoal || affectedPossibilityIds.length > 0 || affectedNodeIds.length >= 3;

  return {
    testedNodeId: assumptionNodeId,
    affectedNodeIds,
    affectedRelationshipIds: Array.from(affectedRelSet),
    affectedPossibilityIds,
    breaksFocusedGoal,
    isKeystoneAssumption,
  };
}

const ASSUMPTION_SIGNAL_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /(?:^|[\s.,;:!?()«»"'-])(вероятно|наверное|скорее\s+всего|предполага[а-яё]*|гипотез[а-яё]*|допустим|возможно|может\s+быть|наверняка|думаю|кажется|верим|ожидаем|должн[аоы]\s+\S+|хватит|успеем)(?=$|[\s.,;:!?()«»"'-])/iu,
    reason: 'Оценочное или предположительное суждение без подтверждённого факта',
  },
  {
    re: /(?:^|[\s.,;:!?()«»"'-])(если\s+\S+|при\s+условии|в\s+расчёте\s+на|будем\s+считать)(?=$|[\s.,;:!?()«»"'-])/iu,
    reason: 'Условная предпосылка, требующая проверки на прочность',
  },
  {
    re: /\b(probably|likely|assume|assuming|assumption|hypothesis|should\s+work|expect|might|maybe|hopefully|if\s+users)\b/i,
    reason: 'Unverified assumption or speculative claim',
  },
];

export interface DeterministicAssumptionCandidate {
  nodeId: string;
  rationale: string;
  confidence: number;
}

/**
 * Детерминированный `< 1 мс` (`air-gapped`) детектор потенциальных допущений на карте.
 * Никогда не перезаписывает узлы, уже имеющие твёрдую `Опору` (цитата или гарантия владельца).
 */
export function detectAssumptionsDeterministic(
  doc: MapDocument,
  focusNodeIds?: readonly string[],
): DeterministicAssumptionCandidate[] {
  const scopeSet = focusNodeIds && focusNodeIds.length > 0 ? new Set(focusNodeIds) : null;
  const out: DeterministicAssumptionCandidate[] = [];

  for (const node of Object.values(doc.nodes)) {
    if (scopeSet && !scopeSet.has(node.id)) continue;
    if (node.kind === 'central') continue;
    const grounding = resolveEffectiveNodeGrounding(node);
    if (grounding?.status === 'pillar') continue;

    const text = (node.text ?? '').trim();
    if (text.length < 4) continue;

    let matchedReason: string | null = null;
    for (const pat of ASSUMPTION_SIGNAL_PATTERNS) {
      if (pat.re.test(text)) {
        matchedReason = pat.reason;
        break;
      }
    }

    if (matchedReason) {
      out.push({
        nodeId: node.id,
        rationale: matchedReason,
        confidence: 0.72,
      });
    }
  }

  return out;
}

export function countGroundingSummary(doc: MapDocument): {
  pillars: number;
  assumptions: number;
  documentPillars: number;
  authorPillars: number;
} {
  let pillars = 0;
  let assumptions = 0;
  let documentPillars = 0;
  let authorPillars = 0;

  for (const node of Object.values(doc.nodes)) {
    const eff = resolveEffectiveNodeGrounding(node);
    if (!eff) continue;
    if (eff.status === 'pillar') {
      pillars += 1;
      if (eff.sourceKind === 'document-anchor') documentPillars += 1;
      else authorPillars += 1;
    } else {
      assumptions += 1;
    }
  }

  return { pillars, assumptions, documentPillars, authorPillars };
}
