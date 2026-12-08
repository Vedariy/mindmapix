// SPDX-License-Identifier: Apache-2.0

import DOMPurify from 'dompurify';
import { unzipSync } from 'fflate';
import { applySmartLayoutInPlace } from '../../core/layout/smartLayout';
import {
  createCentralNode,
  createChildNode,
  createEmptyMapDocument,
  createId,
} from '../../core/model/document';
import { CLEAN_V4_PALETTE, lightenHex } from '../../core/model/palettes';
import type { MapDocument, MindNode, Relationship } from '../../core/model/types';
import type { GeneratedTemplateBundle } from '../../core/plugins/types';

function localName(el: Element): string {
  return el.localName || el.tagName.split(':').pop() || el.tagName;
}

function directChildren(parent: Element, name: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i]!;
    if (localName(child) === name) {
      out.push(child);
    }
  }
  return out;
}

function firstDirectChild(parent: Element, name: string): Element | undefined {
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i]!;
    if (localName(child) === name) {
      return child;
    }
  }
  return undefined;
}

/**
 * MindManager хранит цвета в 8-символьном формате AARRGGBB (например `ff0088ce` или `00ffffff`).
 */
function parseMindManagerColor(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{8}$/.test(cleaned)) {
    const alpha = Number.parseInt(cleaned.slice(0, 2), 16);
    if (alpha === 0) return undefined;
    return `#${cleaned.slice(2).toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toLowerCase()}`;
  }
  return undefined;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function extractTopicNotesHtml(topicEl: Element): string | undefined {
  const notesGroup = firstDirectChild(topicEl, 'NotesGroup');
  if (!notesGroup) return undefined;
  const xhtmlData = firstDirectChild(notesGroup, 'NotesXhtmlData');
  if (!xhtmlData) return undefined;

  // Если внутри есть XHTML-дерево (<body>...</body>), используем его
  const bodyEl =
    xhtmlData.getElementsByTagNameNS('*', 'body')[0] ??
    xhtmlData.getElementsByTagName('body')[0];
  if (bodyEl && bodyEl.innerHTML && bodyEl.innerHTML.trim().length > 0) {
    const sanitized = DOMPurify.sanitize(bodyEl.innerHTML).trim();
    if (sanitized.length > 0) return sanitized;
  }

  // Fallback на атрибут PreviewPlainText
  const plain = xhtmlData.getAttribute('PreviewPlainText')?.trim();
  if (!plain) return undefined;
  const html = plain
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join('');
  return html ? DOMPurify.sanitize(html) : undefined;
}

function extractTopicMeta(topicEl: Element): {
  text: string;
  bold?: boolean;
  italic?: boolean;
  textColor?: string;
  fontFamily?: string;
  fillColor?: string;
  lineColor?: string;
  collapsed: boolean;
  notesHtml?: string;
  links: Array<{ id: string; url: string; kind: 'WEB' | 'FILE' }>;
  task?: { completion?: number; priority?: number; startDate?: string; dueDate?: string };
} {
  const textEl = firstDirectChild(topicEl, 'Text');
  const plainText = textEl?.getAttribute('PlainText')?.trim() || '';

  const fontEl =
    (textEl ? firstDirectChild(textEl, 'Font') : undefined) ??
    (textEl ? firstDirectChild(textEl, 'FontRange') : undefined);

  const bold = fontEl?.getAttribute('Bold') === 'true';
  const italic = fontEl?.getAttribute('Italic') === 'true';
  const textColor = parseMindManagerColor(fontEl?.getAttribute('Color'));
  const fontFamily = fontEl?.getAttribute('Name')?.trim() || undefined;

  const colorEl = firstDirectChild(topicEl, 'Color');
  const fillColor = parseMindManagerColor(colorEl?.getAttribute('FillColor'));
  const lineColor = parseMindManagerColor(colorEl?.getAttribute('LineColor'));

  const viewGroup = firstDirectChild(topicEl, 'TopicViewGroup');
  const collapsedEl = viewGroup ? firstDirectChild(viewGroup, 'Collapsed') : undefined;
  const collapsed = collapsedEl?.getAttribute('Collapsed') === 'true';

  const notesHtml = extractTopicNotesHtml(topicEl);

  const links: Array<{ id: string; url: string; kind: 'WEB' | 'FILE' }> = [];
  for (const linkEl of directChildren(topicEl, 'Hyperlink')) {
    const url = linkEl.getAttribute('Url')?.trim();
    if (!url) continue;
    const isWeb = /^https?:\/\//i.test(url) || /^mailto:/i.test(url);
    links.push({
      id: createId(),
      url,
      kind: isWeb ? 'WEB' : 'FILE',
    });
  }

  let task: { completion?: number; priority?: number; startDate?: string; dueDate?: string } | undefined;
  const taskEl = firstDirectChild(topicEl, 'Task');
  if (taskEl) {
    const compRaw = taskEl.getAttribute('Complete');
    const prioRaw = taskEl.getAttribute('Priority');
    const startDate = taskEl.getAttribute('StartDate') || undefined;
    const dueDate = taskEl.getAttribute('DueDate') || undefined;
    const completion = compRaw !== null ? Number.parseInt(compRaw, 10) : undefined;
    const priority = prioRaw !== null ? Number.parseInt(prioRaw, 10) : undefined;
    if (
      Number.isFinite(completion) ||
      Number.isFinite(priority) ||
      startDate ||
      dueDate
    ) {
      task = {
        completion: Number.isFinite(completion) ? completion : undefined,
        priority: Number.isFinite(priority) ? priority : undefined,
        startDate,
        dueDate,
      };
    }
  }

  return {
    text: plainText,
    bold,
    italic,
    textColor,
    fontFamily,
    fillColor,
    lineColor,
    collapsed,
    notesHtml,
    links,
    task,
  };
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.mmap$/i, '').trim() || 'MindManager Map';
}

/**
 * Импортёр архивов MindManager (.mmap) — ZIP + `Document.xml`.
 * Поддерживает дерево топиков, Floating Topics (MultiMaps), заметки, ссылки, задачи и перекрёстные связи.
 */
export function importMmapArchive(
  input: ArrayBuffer | Uint8Array,
  fileName = 'map.mmap',
): GeneratedTemplateBundle {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const files = unzipSync(bytes);

  const docXmlEntry =
    files['Document.xml'] ??
    Object.entries(files).find(([k]) => k.toLowerCase() === 'document.xml')?.[1];

  if (!docXmlEntry) {
    throw new Error(`Файл «${fileName}» не содержит Document.xml (некорректный архив .mmap)`);
  }

  const xmlText = new TextDecoder('utf-8').decode(docXmlEntry);
  const xmlDoc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const mapEl = xmlDoc.documentElement;
  if (!mapEl || localName(mapEl) === 'parsererror') {
    throw new Error(`Не удалось разобрать XML в архиве «${fileName}»`);
  }

  const doc = createEmptyMapDocument(stripExtension(fileName));
  doc.rootIds = [];
  doc.nodes = {};
  doc.relationships = [];
  doc.boundaries = [];
  doc.meta.sourceImxVersion = 'mmap';

  const oidToNodeId = new Map<string, string>();
  const assetBlobs: Record<string, Uint8Array> = {};

  const ingestSubTopics = (
    parentTopicEl: Element,
    parentNodeId: string,
    depth: number,
    inheritedColor?: string,
  ) => {
    const subTopicsContainer = firstDirectChild(parentTopicEl, 'SubTopics');
    if (!subTopicsContainer) return;
    const childTopicEls = directChildren(subTopicsContainer, 'Topic');

    childTopicEls.forEach((childEl, idx) => {
      const meta = extractTopicMeta(childEl);
      const branchColor =
        meta.lineColor ??
        (depth === 1
          ? CLEAN_V4_PALETTE[idx % CLEAN_V4_PALETTE.length]!
          : (inheritedColor ?? CLEAN_V4_PALETTE[0]!));

      const kind: 'organic' | 'box' =
        meta.fillColor && meta.fillColor.toLowerCase() !== '#ffffff' ? 'box' : 'organic';

      const node = createChildNode({
        doc,
        parentId: parentNodeId,
        kind,
        text: meta.text || 'Ветка',
        x: depth === 1 ? (idx % 2 === 0 ? 220 : -220) : 160,
        y: (idx - childTopicEls.length / 2) * 55,
        branchColor,
      });

      node.collapsed = meta.collapsed;
      if (meta.bold) node.style.bold = true;
      if (meta.italic) node.style.italic = true;
      if (meta.textColor) node.style.textColor = meta.textColor;
      if (kind === 'box') {
        node.style.fillColor = meta.fillColor ?? lightenHex(branchColor, 0.88);
      }
      if (meta.notesHtml) node.attachments.notesHtml = meta.notesHtml;
      if (meta.links.length > 0) node.attachments.links.push(...meta.links);
      if (meta.task) node.attachments.legacyTask = meta.task;

      const oid = childEl.getAttribute('OId');
      if (oid) oidToNodeId.set(oid, node.id);

      doc.nodes[node.id] = node;
      doc.nodes[parentNodeId]!.childrenIds.push(node.id);

      ingestSubTopics(childEl, node.id, depth + 1, branchColor);
    });
  };

  const ingestRootTopic = (topicEl: Element, rootIndex: number) => {
    const meta = extractTopicMeta(topicEl);
    const titleText = meta.text || (rootIndex === 0 ? stripExtension(fileName) : `Тема ${rootIndex + 1}`);
    const central = createCentralNode({
      text: titleText,
      x: 0,
      y: rootIndex * 640,
      branchColor: meta.lineColor ?? CLEAN_V4_PALETTE[rootIndex % CLEAN_V4_PALETTE.length]!,
    });

    if (meta.fillColor) central.style.fillColor = meta.fillColor;
    if (meta.textColor) central.style.textColor = meta.textColor;
    if (meta.notesHtml) central.attachments.notesHtml = meta.notesHtml;
    if (meta.links.length > 0) central.attachments.links.push(...meta.links);
    if (meta.task) central.attachments.legacyTask = meta.task;

    const oid = topicEl.getAttribute('OId');
    if (oid) oidToNodeId.set(oid, central.id);

    doc.rootIds.push(central.id);
    doc.nodes[central.id] = central;
    if (rootIndex === 0 && meta.text) {
      doc.meta.title = meta.text;
      doc.meta.titleCustomized = true;
    }

    ingestSubTopics(topicEl, central.id, 1);
  };

  // Основной корень <ap:OneTopic><ap:Topic>
  const oneTopic = firstDirectChild(mapEl, 'OneTopic');
  const mainTopic = oneTopic ? firstDirectChild(oneTopic, 'Topic') : undefined;
  if (mainTopic) {
    ingestRootTopic(mainTopic, 0);
  }

  // Плавающие топики <ap:FloatingTopics><ap:Topic> могут лежать как внутри главного <ap:Topic>, так и на уровне <ap:Map>
  const floatingContainers: Element[] = [];
  if (mainTopic) {
    const mainFloating = firstDirectChild(mainTopic, 'FloatingTopics');
    if (mainFloating) floatingContainers.push(mainFloating);
  }
  const mapFloating = firstDirectChild(mapEl, 'FloatingTopics');
  if (mapFloating) floatingContainers.push(mapFloating);

  for (const fc of floatingContainers) {
    for (const ft of directChildren(fc, 'Topic')) {
      ingestRootTopic(ft, doc.rootIds.length);
    }
  }

  if (doc.rootIds.length === 0) {
    const fallback = createCentralNode({ text: stripExtension(fileName) });
    doc.rootIds.push(fallback.id);
    doc.nodes[fallback.id] = fallback;
  }

  // Перекрёстные связи <ap:Relationships><ap:Relationship>
  const relsContainer = firstDirectChild(mapEl, 'Relationships');
  if (relsContainer) {
    for (const relEl of directChildren(relsContainer, 'Relationship')) {
      const connGroups = directChildren(relEl, 'ConnectionGroup');
      const refIds: string[] = [];
      for (const cg of connGroups) {
        const objRef =
          cg.getElementsByTagNameNS('*', 'ObjectReference')[0] ??
          cg.getElementsByTagName('ap:ObjectReference')[0];
        const oidRef = objRef?.getAttribute('OIdRef');
        if (oidRef) {
          const mapped = oidToNodeId.get(oidRef);
          if (mapped) refIds.push(mapped);
        }
      }
      if (refIds.length >= 2 && refIds[0] !== refIds[1]) {
        const labelEl =
          relEl.getElementsByTagNameNS('*', 'Text')[0] ??
          relEl.getElementsByTagName('ap:Text')[0];
        const label = labelEl?.getAttribute('PlainText')?.trim() || undefined;
        const relColorEl = firstDirectChild(relEl, 'Color');
        const relColor = parseMindManagerColor(relColorEl?.getAttribute('LineColor')) ?? '#6366f1';

        const relationship: Relationship = {
          id: createId(),
          sourceNodeId: refIds[0]!,
          targetNodeId: refIds[1]!,
          label,
          color: relColor,
        };
        doc.relationships.push(relationship);
      }
    }
  }

  // Автоматическая органическая раскладка с сохранением разнесения MultiMaps
  applySmartLayoutInPlace(doc);
  const positionedDoc: MapDocument = doc;
  if (positionedDoc.rootIds.length > 1) {
    // Разносим плавающие карты строго ниже основной карты, чтобы не пересекались
    let runningBottomY = 0;
    positionedDoc.rootIds.forEach((rId, idx) => {
      const subtreeIds: string[] = [];
      const stack = [rId];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        subtreeIds.push(cur);
        const n = positionedDoc.nodes[cur];
        if (n) stack.push(...n.childrenIds);
      }

      let minY = Number.POSITIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const nid of subtreeIds) {
        const n = positionedDoc.nodes[nid];
        if (!n) continue;
        minY = Math.min(minY, n.geometry.y);
        maxY = Math.max(maxY, n.geometry.y);
      }
      if (!Number.isFinite(minY) || !Number.isFinite(maxY)) return;

      if (idx === 0) {
        runningBottomY = maxY;
      } else {
        const targetTopY = runningBottomY + 220;
        const shiftY = targetTopY - minY;
        for (const nid of subtreeIds) {
          const n: MindNode | undefined = positionedDoc.nodes[nid];
          if (n) n.geometry.y += shiftY;
        }
        runningBottomY = maxY + shiftY;
      }
    });
  }

  return { document: positionedDoc, assetBlobs };
}
