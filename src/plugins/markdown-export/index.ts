// SPDX-License-Identifier: Apache-2.0

import { resolveEffectiveNodeGrounding } from '../../core/model/cognitiveGrounding';
import {
  type ContentPayload,
  type FallbackRepresentation,
  getNodeContent,
  resolveContentDisplaySummary,
} from '../../core/model/content';
import { getChildForkVariantMeta } from '../../core/model/decisionForks';
import { getFreeRootIds } from '../../core/model/document';
import { readSpace } from '../../core/model/thoughtSpace';
import { resolveActiveGoalLabel } from '../../core/model/horizon';
import type { MapDocument, MindNode } from '../../core/model/types';
import type { MindMapixPlugin } from '../../core/plugins/types';

function htmlNotesToPlainMarkdown(html: string): string {
  return html
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<strong[^>]*>(.*?)<\/strong>/gis, '**$1**')
    .replace(/<b[^>]*>(.*?)<\/b>/gis, '**$1**')
    .replace(/<em[^>]*>(.*?)<\/em>/gis, '*$1*')
    .replace(/<i[^>]*>(.*?)<\/i>/gis, '*$1*')
    .replace(/<code[^>]*>(.*?)<\/code>/gis, '`$1`')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function renderNodeLines(
  doc: MapDocument,
  node: MindNode,
  depth: number,
  out: string[],
): void {
  const cleanTitle =
    resolveContentDisplaySummary(getNodeContent(node), node.fallbackRepresentation)
      .replace(/\s*\n\s*/g, ' ')
      .trim() || 'Без названия';
  const task = node.attachments.legacyTask;
  const checkbox =
    task && typeof task.completion === 'number'
      ? task.completion >= 100
        ? '[x] '
        : `[ ] (${task.completion}%) `
      : '';

  const forkInfo = getChildForkVariantMeta(doc, node.id);
  const forkTag = forkInfo
    ? forkInfo.isCommitted
      ? ` \`[⑂ Выбрано: ${forkInfo.variant.label}]\``
      : ` \`[⑂ Альтернатива: ${forkInfo.variant.label}]\``
    : '';
  const grounding = resolveEffectiveNodeGrounding(node);
  const groundingTag = grounding
    ? grounding.status === 'pillar'
      ? ` *(🛡 Опора${
          grounding.authorGroundingNote
            ? `: ${grounding.authorGroundingNote}`
            : grounding.sourceAnchor
              ? `: ${grounding.sourceAnchor.fileName}`
              : ''
        })*`
      : ' *(⚠️ Допущение)*'
    : '';

  if (depth === 0) {
    out.push(`## ${cleanTitle}${groundingTag}`, '');
  } else if (depth === 1) {
    out.push(`### ${checkbox}${cleanTitle}${forkTag}${groundingTag}`, '');
  } else {
    const indent = '  '.repeat(Math.max(0, depth - 2));
    out.push(`${indent}- ${checkbox}**${cleanTitle}**${forkTag}${groundingTag}`);
  }

  const subIndent = depth <= 1 ? '' : '  '.repeat(Math.max(0, depth - 1));

  if (node.attachments.notesHtml) {
    const noteText = htmlNotesToPlainMarkdown(node.attachments.notesHtml);
    if (noteText) {
      for (const line of noteText.split('\n')) {
        out.push(`${subIndent}> ${line}`);
      }
      if (depth <= 1) out.push('');
    }
  }

  for (const link of node.attachments.links) {
    out.push(`${subIndent}- 🔗 [${link.url}](${link.url})`);
  }

  for (const file of node.attachments.attachedFiles ?? []) {
    out.push(`${subIndent}- 📎 \`${file.name}\` (${Math.max(1, Math.round(file.byteSize / 1024))} KB)`);
  }

  const anchoredSummaries: string[] = [];
  const seenFreeIds = new Set<string>();
  for (const fid of getFreeRootIds(doc)) {
    const fn = doc.nodes[fid];
    if (!fn || fn.projection?.anchorNodeId !== node.id) continue;
    seenFreeIds.add(fid);
    const summary = resolveContentDisplaySummary(getNodeContent(fn), fn.fallbackRepresentation)
      .replace(/\s+/g, ' ')
      .trim();
    if (summary) anchoredSummaries.push(summary);
  }

  const stickyRaw = doc.pluginData?.['sticky-clusters'] as
    | {
        notes?: Record<
          string,
          {
            id?: string;
            text?: string;
            content?: ContentPayload;
            fallbackRepresentation?: FallbackRepresentation;
            anchorNodeId?: string;
          }
        >;
      }
    | undefined;
  if (stickyRaw?.notes) {
    for (const [sid, sn] of Object.entries(stickyRaw.notes)) {
      if (seenFreeIds.has(sid) || sn.anchorNodeId !== node.id) continue;
      const summary = resolveContentDisplaySummary(
        sn.content ?? { type: 'text', text: sn.text ?? '' },
        sn.fallbackRepresentation,
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (summary) anchoredSummaries.push(summary);
    }
  }

  if (anchoredSummaries.length > 0) {
    out.push(
      `${subIndent}> 🗒 **Наброски рядом (${anchoredSummaries.length}):** ${anchoredSummaries.join(' · ')}`,
    );
    if (depth <= 1) out.push('');
  }

  for (const childId of node.childrenIds) {
    const child = doc.nodes[childId];
    if (child) {
      renderNodeLines(doc, child, depth + 1, out);
    }
  }

  if (depth === 1 && node.childrenIds.length > 0) {
    out.push('');
  }
}

export function exportDocumentToMarkdown(doc: MapDocument): string {
  const lines: string[] = [`# ${doc.meta.title || 'Интеллект-карта'}`, ''];

  const intentionText = doc.meta.horizon?.intention?.trim();
  const activeGoal = resolveActiveGoalLabel(doc);
  const rootOrigins = doc.meta.rootOrigins ?? [];
  if (intentionText || activeGoal || rootOrigins.length > 0) {
    if (intentionText) {
      lines.push(`> **Намерение:** ${intentionText}`);
    }
    if (activeGoal) {
      lines.push(`> ✧ **Цель:** ${activeGoal.label}`);
    }
    if (rootOrigins.length > 0) {
      const rootsFormatted = rootOrigins
        .map((origin) => {
          const nodesStr = origin.rootNodes.map((n) => n.snapshotText).join(', ');
          return nodesStr ? `${origin.sourceMapTitle} (${nodesStr})` : origin.sourceMapTitle;
        })
        .join(' · ');
      lines.push(`> 🌱 **Корни пространства:** ${rootsFormatted}`);
    }
    lines.push('');
  }

  const aqalMeta = doc.pluginData?.aqal as
    | { enabled?: boolean; cynefinDomain?: string }
    | undefined;
  if (aqalMeta?.enabled) {
    const cynefinLabels: Record<string, string> = {
      clear: 'Явная (Clear)',
      complicated: 'Запутанная (Complicated)',
      complex: 'Сложная (Complex)',
      chaotic: 'Хаотичная (Chaotic)',
      aporetic: 'Тупик / Парадокс',
    };
    const domainTitle = aqalMeta.cynefinDomain
      ? (cynefinLabels[aqalMeta.cynefinDomain] ?? aqalMeta.cynefinDomain)
      : 'Сложная (Complex)';
    const hotNodeTitles = Object.values(doc.nodes)
      .filter((n) => {
        const nm = n.pluginData?.aqal as { hotSpot?: boolean } | undefined;
        return Boolean(nm?.hotSpot || n.attachments.icons?.includes('🔥'));
      })
      .map((n) => n.text.replace(/\s+/g, ' ').trim());

    lines.push(`> **Интегральный режим AQAL 2.0** · Домен Cynefin: **${domainTitle}**`);
    if (hotNodeTitles.length > 0) {
      lines.push(`> 🔥 **Горячие точки (${hotNodeTitles.length}):** ${hotNodeTitles.join(' · ')}`);
    }
    lines.push('');
  }

  for (const rootId of doc.rootIds) {
    const root = doc.nodes[rootId];
    if (root) {
      renderNodeLines(doc, root, 0, lines);
    }
  }

  const rels = doc.relationships ?? [];
  if (rels.length > 0) {
    lines.push('---', '', '## Связи между ветками', '');
    for (const rel of rels) {
      const src = doc.nodes[rel.sourceNodeId]?.text.replace(/\s+/g, ' ').trim() ?? rel.sourceNodeId;
      const dst = doc.nodes[rel.targetNodeId]?.text.replace(/\s+/g, ' ').trim() ?? rel.targetNodeId;
      const label = rel.label ? ` — *${rel.label.replace(/\s+/g, ' ').trim()}*` : '';
      lines.push(`- **${src}** → **${dst}**${label}`);
    }
    lines.push('');
  }

  const thoughts = readSpace(doc);
  if (thoughts) {
    const clean = (text: string) =>
      text
        .replace(/\s+/g, ' ')
        .replace(/[<>&]/g, (c) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&amp;'))
        .replace(/([\\[\]*_`])/g, '\\$1');
    const labels = (rid: string) =>
      thoughts.revisions[rid]?.members.map((m) => clean(m.label || 'Подпись удалена')).join(' · ') ||
      'Источник недоступен';
    const context = (ids: string[]) =>
      ids.map((id) => clean(doc.nodes[id]?.text || 'Недоступно')).join(' + ');
    const records: string[] = [];
    for (const c of Object.values(thoughts.contours)) {
      records.push(`- Контур «${clean(c.title || 'Без названия')}» — ${labels(c.headRevisionId)}`);
    }
    for (const p of Object.values(thoughts.placements)) {
      const themes = context(p.contextRefs) || 'Без окружения';
      const note = p.note ? ' — ' + clean(p.note) : '';
      records.push(`- Проекция «${themes}» — ${labels(p.revisionId)}${note}`);
    }
    for (const [id, origin] of Object.entries(thoughts.origins)) {
      if (!doc.nodes[id]) continue;
      const inputs = origin.inputs.map((i) =>
        [labels(i.revisionId), context(i.contextRefs), clean(i.note || '')].filter(Boolean).join(' — '),
      );
      records.push(`- Основания «${clean(doc.nodes[id].text || 'Без названия')}» — ${inputs.join(' / ')}`);
    }
    if (records.length) lines.push('', '## Пространство мысли', '', ...records);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export const markdownExportPlugin: MindMapixPlugin = {
  id: 'markdown-export',
  name: 'Markdown Document Exporter (.md)',
  version: '1.0.0',
  license: 'Apache-2.0',
  description:
    'Экспорт иерархии карты, задач, заметок, прикреплённых файлов и перекрёстных связей в чистый GitHub-Flavored Markdown.',
  enabledByDefault: true,
  exporters: [
    {
      id: 'markdown-gfm',
      menuLabel: 'Экспорт в Markdown (.md)',
      fileExtension: 'md',
      mimeType: 'text/markdown;charset=utf-8',
      exportMap: ({ doc }) => exportDocumentToMarkdown(doc),
    },
  ],
};
