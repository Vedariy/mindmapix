// SPDX-License-Identifier: MIT

import { resolveEffectiveNodeGrounding } from './cognitiveGrounding';
import { getNodeContent, resolveContentDisplaySummary } from './content';
import { getChildForkVariantMeta, getNodeForkMeta } from './decisionForks';
import { createId, getEffectiveVisibleChildrenIds } from './document';
import { isTensionRelationship } from './tensionPoles';
import type {
  DocumentSourceAnchor,
  MapDocument,
  MindNode,
  NarrativeThread,
} from './types';

/**
 * Возвращает список валидных маршрутов рассказа карты, динамически отфильтровывая
 * удалённые узлы-станции без «висячих ссылок».
 */
export function getValidNarrativeThreads(doc: MapDocument): NarrativeThread[] {
  const rawList = doc.meta.narrativeThreads ?? [];
  return rawList.map((thread) => sanitizeNarrativeThread(doc, thread));
}

export function sanitizeNarrativeThread(
  doc: Pick<MapDocument, 'nodes'>,
  thread: NarrativeThread,
): NarrativeThread {
  const seen = new Set<string>();
  const cleanStations: string[] = [];
  for (const nid of thread.stationNodeIds ?? []) {
    if (typeof nid === 'string' && doc.nodes[nid] && !seen.has(nid)) {
      seen.add(nid);
      cleanStations.push(nid);
    }
  }
  const cleanTransitions: Record<string, string> = {};
  if (thread.transitionsByNodeId) {
    for (const [nid, phrase] of Object.entries(thread.transitionsByNodeId)) {
      if (seen.has(nid) && typeof phrase === 'string' && phrase.trim()) {
        cleanTransitions[nid] = phrase.trim();
      }
    }
  }
  return {
    ...thread,
    stationNodeIds: cleanStations,
    ...(Object.keys(cleanTransitions).length > 0
      ? { transitionsByNodeId: cleanTransitions }
      : { transitionsByNodeId: undefined }),
  };
}

/**
 * При выносе поддерева в `Sub-map 🗺️` (`linkNodeToSubmap` с `clearChildren: true`)
 * перепривязывает внутренние станции всех маршрутов рассказа к узлу-порталу `portalNodeId`,
 * схлопывая подряд идущие дубликаты, чтобы глава рассказа никогда не терялась.
 */
export function rebindNarrativeThreadsForSubmapPortal(
  doc: MapDocument,
  portalNodeId: string,
  movedChildNodeIds: ReadonlySet<string>,
): void {
  const threads = doc.meta.narrativeThreads;
  if (!threads || threads.length === 0 || movedChildNodeIds.size === 0) return;

  const now = new Date().toISOString();
  doc.meta.narrativeThreads = threads.map((thread) => {
    let changed = false;
    const remapped: string[] = [];
    const seen = new Set<string>();
    for (const nid of thread.stationNodeIds) {
      const targetId = movedChildNodeIds.has(nid) ? portalNodeId : nid;
      if (targetId !== nid) changed = true;
      if (!doc.nodes[targetId] || seen.has(targetId)) {
        if (seen.has(targetId)) changed = true;
        continue;
      }
      seen.add(targetId);
      remapped.push(targetId);
    }
    if (!changed) return thread;
    return {
      ...thread,
      stationNodeIds: remapped,
      updatedAt: now,
    };
  });
}

/**
 * Авто-сборка маршрута по реальной хронологии рождения мысли (`node.pluginData.streamOrigin.seq`),
 * с плавным фолбэком на обход видимых ветвей дерева, если карта собрана вручную без Потока.
 */
export function buildChronologicalNarrativeThread(
  doc: MapDocument,
  customTitle?: string,
): NarrativeThread {
  const now = new Date().toISOString();
  const withSeq: Array<{ id: string; seq: number }> = [];
  for (const node of Object.values(doc.nodes)) {
    const seq = (node.pluginData?.streamOrigin as { seq?: number } | undefined)?.seq;
    if (typeof seq === 'number' && Number.isFinite(seq)) {
      withSeq.push({ id: node.id, seq });
    }
  }
  withSeq.sort((a, b) => a.seq - b.seq);

  const stationIds: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (id: string) => {
    if (doc.nodes[id] && !seen.has(id)) {
      seen.add(id);
      stationIds.push(id);
    }
  };

  if (doc.rootIds[0]) {
    pushUnique(doc.rootIds[0]);
  }
  if (withSeq.length > 0) {
    for (const item of withSeq) {
      pushUnique(item.id);
    }
  } else {
    const walk = (nid: string) => {
      pushUnique(nid);
      for (const cid of getEffectiveVisibleChildrenIds(doc, nid)) {
        walk(cid);
      }
    };
    for (const rid of doc.rootIds) {
      walk(rid);
    }
  }

  return {
    id: createId({ entity: 'generic', origin: 'crystallized' }),
    title: customTitle?.trim() || 'По ходу мысли (хронология)',
    stationNodeIds: stationIds.slice(0, 40),
    sourceKind: 'stream-chronology',
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * 1-клик сборка маршрута от выбранной `✧ Цели Горизонта` (или конкретной карточки возможности):
 * выстраивает путь от корней карты через предков и `sourceNodeIds` к целевым выводам.
 */
export function buildHorizonGoalNarrativeThread(
  doc: MapDocument,
  possibilityId?: string,
): NarrativeThread {
  const now = new Date().toISOString();
  const possibilities = doc.meta.horizon?.possibilities ?? [];
  const card =
    (possibilityId ? possibilities.find((p) => p.id === possibilityId) : undefined) ??
    possibilities.find((p) => p.id === doc.meta.horizon?.focusedPossibilityId) ??
    possibilities.find((p) => p.state === 'focused') ??
    possibilities[0];

  const stationIds: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (id: string) => {
    if (doc.nodes[id] && !seen.has(id)) {
      seen.add(id);
      stationIds.push(id);
    }
  };

  const seeds =
    card && card.sourceNodeIds.length > 0 ? card.sourceNodeIds : doc.rootIds.slice(0, 1);

  for (const sid of seeds) {
    // Поднимаем цепочку от корня до опорного узла цели
    const chain: string[] = [];
    let cur: MindNode | undefined = doc.nodes[sid];
    const guard = new Set<string>();
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id);
      chain.unshift(cur.id);
      cur = cur.parentId ? doc.nodes[cur.parentId] : undefined;
    }
    for (const cid of chain) pushUnique(cid);
    // И добавляем его активных прямых детей-следствий
    for (const childId of getEffectiveVisibleChildrenIds(doc, sid)) {
      pushUnique(childId);
    }
  }

  const title = card ? `Маршрут к цели: ${card.title.slice(0, 38)}` : 'Маршрут от Горизонта';
  return {
    id: createId({ entity: 'generic', origin: 'crystallized' }),
    title,
    stationNodeIds: stationIds,
    sourceKind: 'horizon-goal',
    ...(card ? { sourcePossibilityId: card.id } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

export interface CompiledNarrativeStationBlock {
  stationIndex: number;
  nodeId: string;
  headline: string;
  /** Переход от предыдущей станции (из связки Потока/отношения, System 1 или ручной правки) */
  incomingConnector?: string;
  /** Отвергнутые альтернативы из развилки `⑂ [ А | Б ]`, если узел или его родитель — развилка */
  rejectedAlternatives: Array<{ variantLabel: string; summary: string }>;
  /** Сноска достоверности из Шага 4 (`Опора / Допущение`) */
  grounding?: {
    status: 'pillar' | 'assumption';
    label: string;
    sourceAnchor?: DocumentSourceAnchor;
    authorGroundingNote?: string;
  } | null;
  /** Является ли станция порталом во вложенную подкарту `Sub-map 🗺️` */
  linkedSubmap?: { mapId: string; title: string } | null;
}

function inferDeterministicConnector(
  doc: MapDocument,
  prevNodeId: string | undefined,
  currentNodeId: string,
): string | undefined {
  if (!prevNodeId) return undefined;
  const rel = (doc.relationships ?? []).find(
    (r) =>
      (r.sourceNodeId === prevNodeId && r.targetNodeId === currentNodeId) ||
      (r.targetNodeId === prevNodeId && r.sourceNodeId === currentNodeId),
  );
  if (rel) {
    const shift = (rel.pluginData?.streamOrigin as { shift?: string } | undefined)?.shift;
    if (shift === 'tension' || isTensionRelationship(rel)) {
      return 'Однако здесь возникает ключевое ограничение:';
    }
    if (shift === 'conclusion' || (rel.label ?? '').includes('⇒')) {
      return 'Отсюда следует практический вывод:';
    }
    if (shift === 'cause' || (rel.label ?? '').includes('питает')) {
      return 'Это напрямую опирается на следующую причину:';
    }
    if (rel.label?.trim()) {
      return `Связь («${rel.label.trim()}»):`;
    }
  }
  const cur = doc.nodes[currentNodeId];
  if (cur?.parentId === prevNodeId) {
    return 'Раскрывая этот тезис глубже:';
  }
  return undefined;
}

/**
 * Собирает живые блоки двустороннего `Split-Screen` рассказа («Анти-Word») прямо из ткани Шагов 1–4:
 * связки переходов, отвергнутые альтернативы `⑂ Развилок` и сноски достоверности `Опор`.
 */
export function compileNarrativeThreadBlocks(
  doc: MapDocument,
  thread: NarrativeThread,
): CompiledNarrativeStationBlock[] {
  const clean = sanitizeNarrativeThread(doc, thread);
  const blocks: CompiledNarrativeStationBlock[] = [];

  clean.stationNodeIds.forEach((nodeId, idx) => {
    const node = doc.nodes[nodeId];
    if (!node) return;
    const prevId = idx > 0 ? clean.stationNodeIds[idx - 1] : undefined;
    const headline =
      resolveContentDisplaySummary(getNodeContent(node), node.fallbackRepresentation)
        .replace(/\s+/g, ' ')
        .trim() || '(без текста)';

    const customTransition = clean.transitionsByNodeId?.[nodeId];
    const incomingConnector =
      customTransition ?? inferDeterministicConnector(doc, prevId, nodeId);

    // Собираем отвергнутые альтернативы развилки `⑂ [ А | Б ]` (на самом узле или на родителе, если станция — выбранная грань)
    const rejectedAlternatives: Array<{ variantLabel: string; summary: string }> = [];
    const ownFork = getNodeForkMeta(node);
    if (ownFork) {
      for (const variant of ownFork.variants) {
        if (variant.id === ownFork.committedVariantId) continue;
        const childTexts = variant.rootChildIds
          .map((cid) => doc.nodes[cid]?.text.trim())
          .filter((t): t is string => Boolean(t));
        if (childTexts.length > 0) {
          rejectedAlternatives.push({
            variantLabel: variant.label,
            summary: childTexts.join('; '),
          });
        }
      }
    }
    const asForkChild = getChildForkVariantMeta(doc, nodeId);
    if (asForkChild && asForkChild.isCommitted) {
      for (const variant of asForkChild.fork.variants) {
        if (variant.id === asForkChild.variant.id) continue;
        const childTexts = variant.rootChildIds
          .map((cid) => doc.nodes[cid]?.text.trim())
          .filter((t): t is string => Boolean(t));
        if (childTexts.length > 0) {
          rejectedAlternatives.push({
            variantLabel: variant.label,
            summary: childTexts.join('; '),
          });
        }
      }
    }

    const effGrounding = resolveEffectiveNodeGrounding(node);
    const grounding = effGrounding
      ? {
          status: effGrounding.status,
          label:
            effGrounding.status === 'pillar'
              ? effGrounding.sourceAnchor
                ? `Опора: ${effGrounding.sourceAnchor.fileName}${
                    effGrounding.sourceAnchor.quoteExcerpt
                      ? ` («${effGrounding.sourceAnchor.quoteExcerpt.slice(0, 64)}»)`
                      : ''
                  }`
                : `Опора (гарантия владельца): ${effGrounding.authorGroundingNote ?? 'подтверждено'}`
              : `Допущение${effGrounding.rationale ? `: ${effGrounding.rationale}` : ' (требует проверки)'}`,
          ...(effGrounding.sourceAnchor ? { sourceAnchor: effGrounding.sourceAnchor } : {}),
          ...(effGrounding.authorGroundingNote
            ? { authorGroundingNote: effGrounding.authorGroundingNote }
            : {}),
        }
      : null;

    const linkedSubmap = node.attachments.linkedMapId
      ? {
          mapId: node.attachments.linkedMapId,
          title: node.attachments.linkedMapTitle || headline,
        }
      : null;

    blocks.push({
      stationIndex: idx + 1,
      nodeId,
      headline,
      ...(incomingConnector ? { incomingConnector } : {}),
      rejectedAlternatives,
      grounding,
      linkedSubmap,
    });
  });

  return blocks;
}

/**
 * Генерирует отчуждаемый чистовой Markdown-лонгрид маршрута рассказа со связками,
 * отвергнутыми альтернативами `⑂` и сносками достоверности `Опор`.
 */
export function renderNarrativeThreadToMarkdown(
  doc: MapDocument,
  thread: NarrativeThread,
): string {
  const blocks = compileNarrativeThreadBlocks(doc, thread);
  const lines: string[] = [`# ${thread.title}`, ''];
  if (doc.meta.horizon?.intention?.trim()) {
    lines.push(`> **Намерение сада:** ${doc.meta.horizon.intention.trim()}`, '');
  }

  const footnotes: string[] = [];

  for (const block of blocks) {
    if (block.incomingConnector) {
      lines.push(`*${block.incomingConnector}*`, '');
    }

    let footnoteRef = '';
    if (block.grounding) {
      footnotes.push(`[^${footnotes.length + 1}]: ${block.grounding.label}`);
      footnoteRef = `[^${footnotes.length}]`;
    }

    lines.push(`## ${block.stationIndex}. ${block.headline}${footnoteRef}`, '');

    const node = doc.nodes[block.nodeId];
    const streamExcerpt = (
      node?.pluginData?.streamOrigin as { excerpt?: string } | undefined
    )?.excerpt?.trim();
    if (streamExcerpt && streamExcerpt !== block.headline) {
      lines.push(`${streamExcerpt}`, '');
    }

    if (block.linkedSubmap) {
      lines.push(`- 🗺️ *Вложенная глава (подкарта): «${block.linkedSubmap.title}»*`, '');
    }

    if (block.rejectedAlternatives.length > 0) {
      for (const alt of block.rejectedAlternatives) {
        lines.push(`> ⑂ **Отвергнутая альтернатива (${alt.variantLabel}):** ${alt.summary}`);
      }
      lines.push('');
    }
  }

  if (footnotes.length > 0) {
    lines.push('---', '', ...footnotes, '');
  }

  return lines.join('\n').trim() + '\n';
}
