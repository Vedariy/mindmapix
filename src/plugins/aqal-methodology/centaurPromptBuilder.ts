// SPDX-License-Identifier: Apache-2.0

import type { MapDocument, MindNode } from '../../core/model/types';
import {
  AQAL_QUADRANT_META,
  CYNEFIN_DOMAIN_META,
  computeAqalBalanceMetrics,
  getAqalDocMeta,
  isNodeHotSpot,
  resolveNodeEffectiveQuadrant,
} from './aqalModel';
import type { PracticeDefinition } from './practiceRegistry';

function stripHtml(html: string | undefined): string {
  if (!html) return '';
  return html
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildNodeBreadcrumb(doc: MapDocument, nodeId: string): string {
  const parts: string[] = [];
  let cur: MindNode | undefined = doc.nodes[nodeId];
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    parts.unshift(cur.text.replace(/\s+/g, ' ').trim() || '(без текста)');
    cur = cur.parentId ? doc.nodes[cur.parentId] : undefined;
  }
  return parts.join(' → ');
}

/**
 * Собирает готовый к отправке Кентавр-промпт (Человек + ИИ):
 * объединяет живой контекст интеллект-карты вокруг выбранного узла
 * (путь от корня, домен Cynefin, квадрант, слепые пятна карты, дочерние ветки, заметку и связи/полярности)
 * с методологическим промптом из библиотеки 63 практик AQAL 2.0.
 */
export function buildContextualCentaurPrompt(
  doc: MapDocument,
  nodeId: string,
  practice: PracticeDefinition,
): string {
  const node = doc.nodes[nodeId];
  if (!node) return practice.rawPromptTemplate;

  const docMeta = getAqalDocMeta(doc);
  const cynefin = docMeta.cynefinDomain ? CYNEFIN_DOMAIN_META[docMeta.cynefinDomain] : undefined;
  const quadrantId = resolveNodeEffectiveQuadrant(doc, nodeId);
  const quadrantMeta = quadrantId ? AQAL_QUADRANT_META[quadrantId] : undefined;
  const balance = computeAqalBalanceMetrics(doc);

  const breadcrumb = buildNodeBreadcrumb(doc, nodeId);
  const childrenTexts = node.childrenIds
    .map((cid) => doc.nodes[cid])
    .filter((c): c is MindNode => Boolean(c))
    .map((c) => {
      const hot = isNodeHotSpot(c) ? ' [🔥 Hot Spot]' : '';
      return `  - ${c.text.replace(/\s+/g, ' ').trim()}${hot}`;
    });

  const relatedEdges = (doc.relationships ?? [])
    .filter((r) => r.sourceNodeId === nodeId || r.targetNodeId === nodeId)
    .map((r) => {
      const otherId = r.sourceNodeId === nodeId ? r.targetNodeId : r.sourceNodeId;
      const otherText = doc.nodes[otherId]?.text.replace(/\s+/g, ' ').trim() ?? otherId;
      const dir = r.sourceNodeId === nodeId ? `→ ${otherText}` : `← ${otherText}`;
      return `  - ${dir}${r.label ? ` (${r.label})` : ''}`;
    });

  const noteText = stripHtml(node.attachments.notesHtml);
  const blindSpotsText =
    balance.blindSpots.length > 0
      ? balance.blindSpots.map((q) => AQAL_QUADRANT_META[q].code).join(', ')
      : 'явных провалов нет';

  const contextLines: string[] = [
    `### Контекст из интегральной интеллект-карты «${doc.meta.title}»`,
    `- **Целевой фокус (путь ветки):** ${breadcrumb}`,
    quadrantMeta
      ? `- **Квадрант ветки в AQAL:** ${quadrantMeta.fullTitle}`
      : '- **Позиция узла:** Центральная идея / Надквадрантный узел',
    cynefin
      ? `- **Домен среды (Cynefin):** ${cynefin.label} (главный риск: ${cynefin.primaryRisk})`
      : '',
    `- **Текущий баланс карты:** UL=${balance.byQuadrant.ul.nodeCount}, UR=${balance.byQuadrant.ur.nodeCount}, LR=${balance.byQuadrant.lr.nodeCount}, LL=${balance.byQuadrant.ll.nodeCount} (дефицитные квадранты: ${blindSpotsText})`,
  ].filter(Boolean);

  if (noteText) {
    contextLines.push(`- **Заметка узла:**\n${noteText}`);
  }
  if (childrenTexts.length > 0) {
    contextLines.push(`- **Уже выписанные подветки:**\n${childrenTexts.join('\n')}`);
  }
  if (relatedEdges.length > 0) {
    contextLines.push(`- **Связанные ветки и полярности:**\n${relatedEdges.join('\n')}`);
  }

  return [
    `# Практика AQAL 2.0: ${practice.title}`,
    '',
    ...contextLines,
    '',
    '---',
    '### Инструкция методологического разбора (Кентавр-режим)',
    practice.rawPromptTemplate,
    '',
    'В конце ответа предложи 3–5 лаконичных формулировок новых подветок (по 3–7 слов), которые стоит добавить на интеллект-карту.',
  ].join('\n');
}
