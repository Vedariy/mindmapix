// SPDX-License-Identifier: Apache-2.0

import DOMPurify from 'dompurify';
import { unzipSync } from 'fflate';

export interface ParsedDocxResult {
  html: string;
  isLegacyBinaryDoc?: boolean;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function localName(el: Element): string {
  return el.localName || el.tagName.split(':').pop() || el.tagName;
}

function directChildrenByLocalName(parent: Element, name: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i]!;
    if (localName(child) === name) {
      out.push(child);
    }
  }
  return out;
}

function firstChildByLocalName(parent: Element, name: string): Element | undefined {
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i]!;
    if (localName(child) === name) return child;
  }
  return undefined;
}

function renderDocxRun(runEl: Element): string {
  const rPr = firstChildByLocalName(runEl, 'rPr');
  let bold = false;
  let italic = false;
  let underline = false;
  let strike = false;

  if (rPr) {
    for (let i = 0; i < rPr.children.length; i++) {
      const prop = rPr.children[i]!;
      const propName = localName(prop);
      const val = prop.getAttribute('w:val') ?? prop.getAttribute('val');
      if (val === '0' || val === 'false' || val === 'none') continue;
      if (propName === 'b') bold = true;
      else if (propName === 'i') italic = true;
      else if (propName === 'u') underline = true;
      else if (propName === 'strike') strike = true;
    }
  }

  let text = '';
  for (let i = 0; i < runEl.children.length; i++) {
    const part = runEl.children[i]!;
    const partName = localName(part);
    if (partName === 't') {
      text += escapeHtml(part.textContent ?? '');
    } else if (partName === 'tab') {
      text += '&emsp;';
    } else if (partName === 'br' || partName === 'cr') {
      text += '<br />';
    }
  }

  if (!text) return '';
  if (bold) text = `<strong>${text}</strong>`;
  if (italic) text = `<em>${text}</em>`;
  if (underline) text = `<u>${text}</u>`;
  if (strike) text = `<del>${text}</del>`;
  return text;
}

function renderDocxParagraph(pEl: Element): { html: string; isListItem: boolean } {
  const pPr = firstChildByLocalName(pEl, 'pPr');
  let headingLevel = 0;
  let isListItem = false;

  if (pPr) {
    const pStyle = firstChildByLocalName(pPr, 'pStyle');
    const styleVal = (pStyle?.getAttribute('w:val') ?? pStyle?.getAttribute('val') ?? '').toLowerCase();
    const headingMatch = /(?:heading|заголовок)\s*([1-4])/.exec(styleVal);
    if (headingMatch) {
      headingLevel = Number(headingMatch[1]);
    } else if (styleVal === 'title') {
      headingLevel = 1;
    } else if (styleVal === 'subtitle') {
      headingLevel = 2;
    }

    if (firstChildByLocalName(pPr, 'numPr')) {
      isListItem = true;
    }
  }

  const innerParts: string[] = [];
  for (let i = 0; i < pEl.children.length; i++) {
    const child = pEl.children[i]!;
    const name = localName(child);
    if (name === 'r') {
      innerParts.push(renderDocxRun(child));
    } else if (name === 'hyperlink') {
      const linkText = directChildrenByLocalName(child, 'r').map(renderDocxRun).join('');
      if (linkText) innerParts.push(`<span class="fp-docx-link">${linkText}</span>`);
    }
  }

  const content = innerParts.join('').trim();
  if (!content) {
    return { html: '', isListItem: false };
  }

  if (headingLevel > 0) {
    return { html: `<h${headingLevel}>${content}</h${headingLevel}>`, isListItem: false };
  }
  if (isListItem) {
    return { html: `<li>${content}</li>`, isListItem: true };
  }
  return { html: `<p>${content}</p>`, isListItem: false };
}

function renderDocxTable(tblEl: Element): string {
  const rows = directChildrenByLocalName(tblEl, 'tr');
  if (rows.length === 0) return '';
  const renderedRows = rows.map((rowEl, rowIdx) => {
    const cells = directChildrenByLocalName(rowEl, 'tc');
    const tag = rowIdx === 0 ? 'th' : 'td';
    const renderedCells = cells.map((cellEl) => {
      const cellParagraphs = directChildrenByLocalName(cellEl, 'p')
        .map((p) => renderDocxParagraph(p).html)
        .filter(Boolean)
        .join('');
      return `<${tag}>${cellParagraphs}</${tag}>`;
    });
    return `<tr>${renderedCells.join('')}</tr>`;
  });
  return `<div class="fp-table-wrap"><table>${renderedRows.join('')}</table></div>`;
}

/**
 * Клиентский парсер Word-документов (.docx / .docs) на базе `fflate` + `DOMParser`.
 * Извлекает заголовки, абзацы, списки, форматирование (жирный/курсив/подчёркивание) и таблицы.
 */
export function parseDocxBytesToSafeHtml(bytes: Uint8Array): ParsedDocxResult {
  // Проверяем сигнатуру ZIP (PK\x03\x04) для OOXML (.docx / .docs)
  const isZip = bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;

  if (isZip) {
    try {
      const files = unzipSync(bytes);
      const docXmlBytes = files['word/document.xml'];
      if (docXmlBytes) {
        const xmlText = new TextDecoder('utf-8').decode(docXmlBytes);
        const xmlDoc = new DOMParser().parseFromString(xmlText, 'application/xml');
        const body =
          xmlDoc.getElementsByTagNameNS('*', 'body')[0] ??
          xmlDoc.getElementsByTagName('w:body')[0] ??
          xmlDoc.documentElement;

        const chunks: string[] = [];
        let listBuffer: string[] = [];
        const flushList = () => {
          if (listBuffer.length > 0) {
            chunks.push(`<ul>${listBuffer.join('')}</ul>`);
            listBuffer = [];
          }
        };

        for (let i = 0; i < body.children.length; i++) {
          const child = body.children[i]!;
          const name = localName(child);
          if (name === 'p') {
            const { html, isListItem } = renderDocxParagraph(child);
            if (!html) continue;
            if (isListItem) {
              listBuffer.push(html);
            } else {
              flushList();
              chunks.push(html);
            }
          } else if (name === 'tbl') {
            flushList();
            const tblHtml = renderDocxTable(child);
            if (tblHtml) chunks.push(tblHtml);
          }
        }
        flushList();

        return {
          html: DOMPurify.sanitize(
            chunks.join('\n') || '<p><em>Документ не содержит отображаемого текста.</em></p>',
          ),
        };
      }
    } catch {
      // Переходим к текстовому fallback ниже
    }
  }

  // Если это OLE2 бинарный .doc (D0 CF 11 E0)
  const isOle2 =
    bytes.byteLength >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;

  if (isOle2) {
    return {
      isLegacyBinaryDoc: true,
      html: DOMPurify.sanitize(
        '<p><strong>Устаревший бинарный формат Word (.doc / OLE2)</strong></p><p>Для полноценного встроенного просмотра в браузере пересохраните документ в <code>.docx</code> или <code>.pdf</code>, либо скачайте файл кнопкой выше.</p>',
      ),
    };
  }

  // Fallback для текстовых .docs файлов
  const plainText = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim();
  const paragraphs = plainText
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br />')}</p>`)
    .join('\n');

  return {
    html: DOMPurify.sanitize(paragraphs || '<p><em>Пустой документ.</em></p>'),
  };
}
