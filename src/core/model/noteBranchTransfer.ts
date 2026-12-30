// SPDX-License-Identifier: MIT

import { markdownSource } from './markdownNote';
import type { MapDocument, MindNode } from './types';

export interface MarkdownBranchDraft {
  text: string;
  notesMarkdown?: string;
  children: MarkdownBranchDraft[];
}

const HEADING_RE = /^\s*(#{1,6})\s+(.+?)\s*#*\s*$/;
const LIST_ITEM_RE = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+?)\s*$/;
const BLOCKQUOTE_RE = /^\s*>\s?(.*)$/;

function measureIndent(rawIndent: string): number {
  let width = 0;
  for (const ch of rawIndent) {
    width += ch === '\t' ? 2 : 1;
  }
  return width;
}

function cleanBranchTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function appendNoteLine(node: MarkdownBranchDraft, line: string): void {
  const cleaned = line.trimEnd();
  if (!cleaned && !node.notesMarkdown) return;
  node.notesMarkdown = node.notesMarkdown ? `${node.notesMarkdown}\n${cleaned}` : cleaned;
}

/**
 * Разбирает Markdown-текст (вложенные списки, заголовки, цитаты или обычные строки)
 * в иерархию черновиков дочерних веток для выноса из заметки на карту.
 */
export function parseMarkdownToBranchTree(source: string): MarkdownBranchDraft[] {
  const normalized = source.replace(/\r\n/g, '\n');
  const rawLines = normalized.split('\n');

  // Проверяем, есть ли структурированные заголовки или списки (вне fenced-блоков)
  let inFence = false;
  let hasStructuredSyntax = false;
  for (const line of rawLines) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (HEADING_RE.test(line) || LIST_ITEM_RE.test(line)) {
      hasStructuredSyntax = true;
      break;
    }
  }

  if (!hasStructuredSyntax) {
    return rawLines
      .map((line) => cleanBranchTitle(line))
      .filter((text) => text.length > 0)
      .map((text) => ({ text, children: [] }));
  }

  const roots: MarkdownBranchDraft[] = [];
  const headingStack: Array<{ level: number; node: MarkdownBranchDraft }> = [];
  let listStack: Array<{ indent: number; node: MarkdownBranchDraft }> = [];
  let lastCreatedNode: MarkdownBranchDraft | null = null;

  inFence = false;
  for (const line of rawLines) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      if (lastCreatedNode) appendNoteLine(lastCreatedNode, line);
      continue;
    }
    if (inFence) {
      if (lastCreatedNode) appendNoteLine(lastCreatedNode, line);
      continue;
    }

    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const text = cleanBranchTitle(headingMatch[2]!);
      if (!text) continue;
      const draft: MarkdownBranchDraft = { text, children: [] };
      while (headingStack.length > 0 && headingStack[headingStack.length - 1]!.level >= level) {
        headingStack.pop();
      }
      const parentHeading = headingStack[headingStack.length - 1]?.node;
      if (parentHeading) {
        parentHeading.children.push(draft);
      } else {
        roots.push(draft);
      }
      headingStack.push({ level, node: draft });
      listStack = [];
      lastCreatedNode = draft;
      continue;
    }

    const listMatch = LIST_ITEM_RE.exec(line);
    if (listMatch) {
      const indent = measureIndent(listMatch[1]!);
      const text = cleanBranchTitle(listMatch[2]!);
      if (!text) continue;
      const draft: MarkdownBranchDraft = { text, children: [] };
      while (listStack.length > 0 && listStack[listStack.length - 1]!.indent >= indent) {
        listStack.pop();
      }
      const parentList = listStack[listStack.length - 1]?.node;
      const parentHeading = headingStack[headingStack.length - 1]?.node;
      if (parentList) {
        parentList.children.push(draft);
      } else if (parentHeading) {
        parentHeading.children.push(draft);
      } else {
        roots.push(draft);
      }
      listStack.push({ indent, node: draft });
      lastCreatedNode = draft;
      continue;
    }

    const quoteMatch = BLOCKQUOTE_RE.exec(line);
    if (quoteMatch && lastCreatedNode) {
      appendNoteLine(lastCreatedNode, quoteMatch[1]!);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      if (lastCreatedNode?.notesMarkdown) {
        appendNoteLine(lastCreatedNode, '');
      }
      continue;
    }

    // Обычная текстовая строка под заголовком или пунктом списка уходит в его заметку
    if (lastCreatedNode) {
      appendNoteLine(lastCreatedNode, trimmed);
    }
  }

  const trimTrailingNotes = (items: MarkdownBranchDraft[]) => {
    for (const item of items) {
      if (item.notesMarkdown) {
        item.notesMarkdown = item.notesMarkdown.trim();
        if (!item.notesMarkdown) delete item.notesMarkdown;
      }
      trimTrailingNotes(item.children);
    }
  };
  trimTrailingNotes(roots);

  return roots;
}

function subtreeHasProtectedNode(doc: MapDocument, rootId: string): boolean {
  const stack = [rootId];
  const visited = new Set<string>();
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const node = doc.nodes[id];
    if (!node) continue;
    if (node.locked || Boolean(node.attachments.linkedMapId)) {
      return true;
    }
    for (const cid of node.childrenIds) {
      stack.push(cid);
    }
  }
  return false;
}

function serializeBranchLines(
  doc: MapDocument,
  node: MindNode,
  depth: number,
  out: string[],
  visited: Set<string>,
): void {
  if (visited.has(node.id)) return;
  visited.add(node.id);
  const indent = '  '.repeat(depth);
  const title = node.text.trim() || 'Ветка';
  out.push(`${indent}- ${title}`);

  const noteText = markdownSource(node.attachments.notesHtml ?? '').trim();
  if (noteText) {
    const noteIndent = '  '.repeat(depth + 1);
    for (const line of noteText.split(/\r?\n/)) {
      out.push(line.trim().length > 0 ? `${noteIndent}> ${line}` : `${noteIndent}>`);
    }
  }

  for (const cid of node.childrenIds) {
    const child = doc.nodes[cid];
    if (child) {
      serializeBranchLines(doc, child, depth + 1, out, visited);
    }
  }
}

export interface FoldChildrenPlan {
  markdown: string;
  foldableChildIds: string[];
  skippedCount: number;
}

/**
 * Собирает незаблокированные подветки (без вложенных подкарт) в структурированный Markdown-список.
 * Заблокированные узлы и узлы-порталы в подкарты не затрагиваются и подсчитываются в skippedCount.
 */
export function serializeChildrenToMarkdown(
  doc: MapDocument,
  parentId: string,
): FoldChildrenPlan {
  const parent = doc.nodes[parentId];
  if (!parent || parent.childrenIds.length === 0) {
    return { markdown: '', foldableChildIds: [], skippedCount: 0 };
  }

  const foldableChildIds: string[] = [];
  let skippedCount = 0;
  const lines: string[] = [];
  const visited = new Set<string>([parentId]);

  for (const cid of parent.childrenIds) {
    const child = doc.nodes[cid];
    if (!child) continue;
    if (subtreeHasProtectedNode(doc, cid)) {
      skippedCount += 1;
      continue;
    }
    foldableChildIds.push(cid);
    serializeBranchLines(doc, child, 0, lines, visited);
  }

  return {
    markdown: lines.join('\n'),
    foldableChildIds,
    skippedCount,
  };
}
