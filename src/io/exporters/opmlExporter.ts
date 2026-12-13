import { resolveEffectiveNodeGrounding } from '../../core/model/cognitiveGrounding';
import { getNodeContent, resolveContentDisplaySummary } from '../../core/model/content';
import { getChildForkVariantMeta } from '../../core/model/decisionForks';
import type { MapDocument } from '../../core/model/types';

function escapeXmlAttr(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r?\n/g, '&#10;');
}

function stripHtmlTags(html: string): string {
  if (typeof DOMParser !== 'undefined') {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    return (parsed.body.textContent ?? '').trim();
  }
  return html.replace(/<[^>]+>/g, '').trim();
}

export function exportDocumentToOpml(doc: MapDocument): string {
  const renderOutline = (nodeId: string, indent: string): string => {
    const node = doc.nodes[nodeId];
    if (!node) return '';

    const rawLabel =
      resolveContentDisplaySummary(getNodeContent(node), node.fallbackRepresentation).trim() ||
      '(без текста)';
    const forkInfo = getChildForkVariantMeta(doc, nodeId);
    const forkPrefix = forkInfo
      ? forkInfo.isCommitted
        ? `[Выбрано: ${forkInfo.variant.label}] `
        : `[Альтернатива: ${forkInfo.variant.label}] `
      : '';
    const displayLabel = `${forkPrefix}${rawLabel}`;
    const attrs: string[] = [`text="${escapeXmlAttr(displayLabel)}"`];
    const grounding = resolveEffectiveNodeGrounding(node);
    const groundingPrefix = grounding
      ? grounding.status === 'pillar'
        ? `[Опора${
            grounding.authorGroundingNote
              ? `: ${grounding.authorGroundingNote}`
              : grounding.sourceAnchor
                ? `: ${grounding.sourceAnchor.fileName}`
                : ''
          }] `
        : '[Допущение] '
      : '';
    const plainNote = node.attachments.notesHtml ? stripHtmlTags(node.attachments.notesHtml) : '';
    const combinedNote = `${groundingPrefix}${plainNote}`.trim();
    if (combinedNote) {
      attrs.push(`_note="${escapeXmlAttr(combinedNote)}"`);
    }
    const firstLink = node.attachments.links[0];
    if (firstLink) {
      attrs.push(`url="${escapeXmlAttr(firstLink.url)}"`);
    }

    if (node.childrenIds.length === 0) {
      return `${indent}<outline ${attrs.join(' ')} />`;
    }

    const childLines = node.childrenIds
      .map((cid) => renderOutline(cid, `${indent}  `))
      .filter(Boolean);

    return [`${indent}<outline ${attrs.join(' ')}>`, ...childLines, `${indent}</outline>`].join(
      '\n',
    );
  };

  const bodyOutlines = doc.rootIds.map((rid) => renderOutline(rid, '    ')).filter(Boolean);

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<opml version="2.0">`,
    `  <head>`,
    `    <title>${escapeXmlAttr(doc.meta.title)}</title>`,
    `    <dateModified>${escapeXmlAttr(doc.meta.updatedAt)}</dateModified>`,
    `  </head>`,
    `  <body>`,
    ...bodyOutlines,
    `  </body>`,
    `</opml>`,
  ].join('\n');
}
