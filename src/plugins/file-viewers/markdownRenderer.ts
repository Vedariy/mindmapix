// SPDX-License-Identifier: Apache-2.0

import DOMPurify from 'dompurify';
import type { MarkdownCodeBlockContribution } from '../../core/plugins/types';

export type MarkdownCustomBlockSegment =
  | { kind: 'markdown'; source: string }
  | {
      kind: 'code-block';
      language: string;
      code: string;
      renderer: MarkdownCodeBlockContribution;
    };

/**
 * Разбивает Markdown-исходник на обычные Markdown-сегменты и fenced-блоки кода,
 * для которых зарегистрирован плагинный рендерер `MarkdownCodeBlockContribution`.
 * Несовпавшие блоки остаются в исходном Markdown и рендерятся стандартным `<pre><code>`.
 */
export function splitMarkdownWithCustomCodeBlocks(
  markdown: string,
  resolveRenderer: (language: string, code: string) => MarkdownCodeBlockContribution | undefined,
): MarkdownCustomBlockSegment[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const segments: MarkdownCustomBlockSegment[] = [];
  let mdBuffer: string[] = [];

  const flushMarkdown = () => {
    if (mdBuffer.length === 0) return;
    const chunk = mdBuffer.join('\n');
    if (chunk.trim().length > 0) {
      segments.push({ kind: 'markdown', source: chunk });
    }
    mdBuffer = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const openMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!openMatch) {
      mdBuffer.push(line);
      i += 1;
      continue;
    }

    const fenceToken = openMatch[1]!;
    const fenceChar = fenceToken[0]!;
    const fenceLen = fenceToken.length;
    const infoString = (openMatch[2] ?? '').trim();
    const language = (infoString.split(/\s+/)[0] ?? '').toLowerCase();

    const blockStart = i;
    const codeLines: string[] = [];
    i += 1;
    let closed = false;
    while (i < lines.length) {
      const candidate = lines[i]!;
      const closeTrim = candidate.trim();
      if (
        closeTrim.length >= fenceLen &&
        closeTrim[0] === fenceChar &&
        new RegExp(`^\\${fenceChar}{${fenceLen},}$`).test(closeTrim) &&
        /^ {0,3}/.test(candidate)
      ) {
        closed = true;
        i += 1;
        break;
      }
      codeLines.push(candidate);
      i += 1;
    }

    const code = codeLines.join('\n');
    const renderer = resolveRenderer(language, code);
    if (renderer) {
      flushMarkdown();
      segments.push({ kind: 'code-block', language, code, renderer });
    } else {
      for (let k = blockStart; k < (closed ? i : lines.length); k += 1) {
        mdBuffer.push(lines[k]!);
      }
    }
  }

  flushMarkdown();
  return segments;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInlineMarkdown(line: string): string {
  const codeTokens: string[] = [];
  let text = escapeHtml(line).replace(/`([^`]+)`/g, (_match, code: string) => {
    const idx = codeTokens.length;
    codeTokens.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  text = text
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
    )
    .replace(
      /\[([^\]]+)\]\((#[^\s)]+)\)/g,
      '<a href="$2">$1</a>',
    )
    .replace(
      /\[([^\]]+)\]\(((?:\.\.?\/|\/)?[^\s)]+\.(?:md|markdown|txt|pdf|png|jpe?g|svg)(?:#[^\s)]*)?)\)/gi,
      '<span class="md-relative-link" data-relative-href="$2" title="Локальный путь: $2">$1</span>',
    )
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/(^|[\s(])\*([^*]+)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_]+)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');

  return text.replace(/\u0000CODE(\d+)\u0000/g, (_m, idxStr: string) => {
    return codeTokens[Number(idxStr)] ?? '';
  });
}

function isTableSeparatorRow(line: string): boolean {
  return /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line);
}

function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function measureIndent(line: string): number {
  let indent = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === ' ') indent += 1;
    else if (ch === '\t') indent += 2;
    else break;
  }
  return indent;
}

interface ParsedListLine {
  indent: number;
  type: 'ul' | 'ol';
  start: number;
  content: string;
}

function matchListLine(line: string): ParsedListLine | null {
  const ulMatch = /^([ \t]*)[-*+]\s+(.*)$/.exec(line);
  if (ulMatch) {
    return {
      indent: measureIndent(ulMatch[1]!),
      type: 'ul',
      start: 1,
      content: ulMatch[2]!,
    };
  }
  const olMatch = /^([ \t]*)(\d+)[.)]\s+(.*)$/.exec(line);
  if (olMatch) {
    return {
      indent: measureIndent(olMatch[1]!),
      type: 'ol',
      start: Number.parseInt(olMatch[2]!, 10) || 1,
      content: olMatch[3]!,
    };
  }
  return null;
}

function parseListBlock(
  lines: string[],
  startIndex: number,
): { html: string; nextIndex: number } {
  const first = matchListLine(lines[startIndex]!)!;
  const listType = first.type;
  const baseIndent = first.indent;
  const startAttr = listType === 'ol' && first.start > 1 ? ` start="${first.start}"` : '';
  const items: string[] = [];
  let i = startIndex;

  while (i < lines.length) {
    let look = i;
    while (look < lines.length && lines[look]!.trim() === '') {
      look += 1;
    }
    if (look >= lines.length) break;

    const cur = matchListLine(lines[look]!);
    if (!cur || cur.indent < baseIndent || (cur.indent === baseIndent && cur.type !== listType)) {
      break;
    }
    if (cur.indent > baseIndent) {
      break;
    }

    i = look + 1;
    let isTaskItem = false;
    let itemBody: string;
    if (listType === 'ul') {
      const taskMatch = /^\[( |x|X)\]\s+(.*)$/.exec(cur.content);
      if (taskMatch) {
        isTaskItem = true;
        const checked = taskMatch[1]!.toLowerCase() === 'x';
        itemBody = `<span class="fp-task-box ${checked ? 'checked' : ''}">${
          checked ? '✓' : ''
        }</span><span>${renderInlineMarkdown(taskMatch[2]!)}</span>`;
      } else {
        itemBody = renderInlineMarkdown(cur.content);
      }
    } else {
      itemBody = renderInlineMarkdown(cur.content);
    }

    const nestedParts: string[] = [];
    while (i < lines.length) {
      let childLook = i;
      while (childLook < lines.length && lines[childLook]!.trim() === '') {
        childLook += 1;
      }
      if (childLook >= lines.length) break;

      const nextLine = lines[childLook]!;
      const nextList = matchListLine(nextLine);
      if (nextList) {
        if (nextList.indent > baseIndent) {
          const nested = parseListBlock(lines, childLook);
          nestedParts.push(nested.html);
          i = nested.nextIndex;
          continue;
        }
        break;
      }

      const nextIndent = measureIndent(nextLine);
      const nextTrim = nextLine.trim();
      if (
        nextIndent > baseIndent &&
        !nextTrim.startsWith('```') &&
        !/^#{1,6}\s+/.test(nextTrim) &&
        !nextTrim.startsWith('>') &&
        !/^(-{3,}|\*{3,}|_{3,})$/.test(nextTrim)
      ) {
        nestedParts.push(`<br />${renderInlineMarkdown(nextTrim)}`);
        i = childLook + 1;
        continue;
      }
      break;
    }

    const liClass = isTaskItem ? ' class="fp-task-item"' : '';
    items.push(`<li${liClass}>${itemBody}${nestedParts.join('')}</li>`);
  }

  return {
    html: `<${listType}${startAttr}>${items.join('')}</${listType}>`,
    nextIndex: i,
  };
}

/**
 * Преобразует GitHub-Flavored Markdown в безопасный HTML для split-screen просмотрщика.
 */
export function renderMarkdownToSafeHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block ```lang
    if (trimmed.startsWith('```')) {
      const lang = escapeHtml(trimmed.slice(3).trim());
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith('```')) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      if (i < lines.length) i += 1;
      out.push(
        `<pre class="fp-code-block"><code${lang ? ` data-lang="${lang}"` : ''}>${escapeHtml(
          codeLines.join('\n'),
        )}</code></pre>`,
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push('<hr />');
      i += 1;
      continue;
    }

    // Headings # .. ######
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      out.push(`<h${level}>${renderInlineMarkdown(headingMatch[2]!)}</h${level}>`);
      i += 1;
      continue;
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparatorRow(lines[i + 1]!)) {
      const headers = splitTableCells(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim() !== '') {
        bodyRows.push(splitTableCells(lines[i]!));
        i += 1;
      }
      const thead = `<thead><tr>${headers
        .map((h) => `<th>${renderInlineMarkdown(h)}</th>`)
        .join('')}</tr></thead>`;
      const tbody = `<tbody>${bodyRows
        .map(
          (row) =>
            `<tr>${headers
              .map((_h, idx) => `<td>${renderInlineMarkdown(row[idx] ?? '')}</td>`)
              .join('')}</tr>`,
        )
        .join('')}</tbody>`;
      out.push(`<div class="fp-table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('>')) {
        quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ''));
        i += 1;
      }
      out.push(`<blockquote>${quoteLines.map(renderInlineMarkdown).join('<br />')}</blockquote>`);
      continue;
    }

    // Ordered or unordered list (with nested sublists & preserved numbering)
    if (matchListLine(line)) {
      const parsed = parseListBlock(lines, i);
      out.push(parsed.html);
      i = parsed.nextIndex;
      continue;
    }

    // Paragraph (collect contiguous plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() !== '' &&
      !lines[i]!.trim().startsWith('```') &&
      !/^#{1,6}\s+/.test(lines[i]!.trim()) &&
      !lines[i]!.trim().startsWith('>') &&
      !matchListLine(lines[i]!) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i]!.trim())
    ) {
      paraLines.push(lines[i]!.trim());
      i += 1;
    }
    out.push(`<p>${paraLines.map(renderInlineMarkdown).join(' ')}</p>`);
  }

  return DOMPurify.sanitize(out.join('\n'), {
    ADD_ATTR: ['target', 'rel', 'data-lang', 'data-relative-href', 'start'],
  });
}
