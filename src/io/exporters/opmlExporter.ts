import { getNodeContent, resolveContentDisplaySummary } from '../../core/model/content';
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

    const displayLabel =
      resolveContentDisplaySummary(getNodeContent(node), node.fallbackRepresentation).trim() ||
      '(без текста)';
    const attrs: string[] = [`text="${escapeXmlAttr(displayLabel)}"`];
    if (node.attachments.notesHtml) {
      const plainNote = stripHtmlTags(node.attachments.notesHtml);
      if (plainNote) {
        attrs.push(`_note="${escapeXmlAttr(plainNote)}"`);
      }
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
