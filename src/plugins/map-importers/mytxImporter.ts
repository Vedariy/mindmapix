// SPDX-License-Identifier: Apache-2.0

import { unzipSync } from 'fflate';
import {
  createCentralNode,
  createChildNode,
  createEmptyMapDocument,
  createId,
} from '../../core/model/document';
import { CLEAN_V4_PALETTE } from '../../core/model/palettes';
import type { MapDocument, MindNode } from '../../core/model/types';
import type { GeneratedTemplateBundle } from '../../core/plugins/types';

function localName(el: Element): string {
  return el.localName || el.tagName.split(':').pop() || el.tagName;
}

function directChildren(parent: Element, name: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i]!;
    if (localName(child) === name) out.push(child);
  }
  return out;
}

function firstDirectChild(parent: Element, name: string): Element | undefined {
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i]!;
    if (localName(child) === name) return child;
  }
  return undefined;
}

/**
 * ThinkIt / MyThoughts хранит цвета в 8-символьном формате `#RRGGBBAA` (альфа в конце).
 */
function parseMytxColor(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{8}$/.test(cleaned)) {
    const alpha = Number.parseInt(cleaned.slice(6, 8), 16);
    if (alpha === 0) return undefined;
    return `#${cleaned.slice(0, 6).toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toLowerCase()}`;
  }
  return undefined;
}

function parseCocoaHtmlTitle(htmlStr: string | null | undefined): {
  text: string;
  bold: boolean;
  italic: boolean;
  textColor?: string;
} {
  if (!htmlStr) return { text: '', bold: false, italic: false };
  const trimmed = htmlStr.trim();
  if (!trimmed.includes('<')) {
    return { text: trimmed, bold: false, italic: false };
  }

  try {
    const htmlDoc = new DOMParser().parseFromString(trimmed, 'text/html');
    const body = htmlDoc.body;
    const paragraphs = Array.from(body.querySelectorAll('p'));
    const lines =
      paragraphs.length > 0
        ? paragraphs.map((p) => (p.textContent ?? '').replace(/\u00a0/g, ' ').trim()).filter(Boolean)
        : [(body.textContent ?? '').replace(/\u00a0/g, ' ').trim()].filter(Boolean);

    const bold = Boolean(body.querySelector('b, strong'));
    const italic = Boolean(body.querySelector('i, em'));
    const fontEl = body.querySelector('font[color]');
    const colorAttr = fontEl?.getAttribute('color');
    const textColor =
      colorAttr && /^#[0-9a-fA-F]{6}$/.test(colorAttr.trim()) ? colorAttr.trim() : undefined;

    return {
      text: lines.join('\n'),
      bold,
      italic,
      textColor,
    };
  } catch {
    return {
      text: trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      bold: false,
      italic: false,
    };
  }
}

function detectImageMime(fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  return 'image/png';
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.mytx$/i, '').trim() || 'ThinkIt Map';
}

/**
 * Импортёр архивов ThinkIt / MyThoughts (.mytx) — ZIP + `mapdata.xml` + `Images/`.
 * Сохраняет иерархию веток, реальную геометрию кривых Безье, цвета, ссылки и встроенные изображения.
 */
export function importMytxArchive(
  input: ArrayBuffer | Uint8Array,
  fileName = 'map.mytx',
): GeneratedTemplateBundle {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const files = unzipSync(bytes);

  const xmlBytes =
    files['mapdata.xml'] ??
    Object.entries(files).find(([k]) => k.toLowerCase() === 'mapdata.xml')?.[1];

  if (!xmlBytes) {
    throw new Error(`Файл «${fileName}» не содержит mapdata.xml (некорректный архив .mytx)`);
  }

  const xmlText = new TextDecoder('utf-8').decode(xmlBytes);
  const xmlDoc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const rootEl = xmlDoc.documentElement;
  if (!rootEl || localName(rootEl) === 'parsererror') {
    throw new Error(`Не удалось разобрать mapdata.xml в архиве «${fileName}»`);
  }

  const doc: MapDocument = createEmptyMapDocument(stripExtension(fileName));
  doc.rootIds = [];
  doc.nodes = {};
  doc.relationships = [];
  doc.boundaries = [];
  doc.meta.sourceImxVersion = 'mytx';

  const assetBlobs: Record<string, Uint8Array> = {};

  const attachZipImage = (imageName: string | null): string | undefined => {
    if (!imageName) return undefined;
    const normalized = imageName.trim();
    if (!normalized) return undefined;
    const lowerTarget = normalized.toLowerCase();
    const matchedEntry = Object.entries(files).find(([entryPath]) => {
      const lp = entryPath.toLowerCase();
      return lp === `images/${lowerTarget}` || lp === lowerTarget || lp.endsWith(`/${lowerTarget}`);
    });
    if (!matchedEntry) return undefined;

    const [entryPath, imgBytes] = matchedEntry;
    const assetId = createId();
    const mimeType = detectImageMime(entryPath);
    doc.assets[assetId] = {
      id: assetId,
      mimeType,
      byteSize: imgBytes.byteLength,
      originalName: normalized,
    };
    assetBlobs[assetId] = imgBytes;
    return assetId;
  };

  const mapsContainer = firstDirectChild(rootEl, 'Maps');
  const mapElements = mapsContainer ? directChildren(mapsContainer, 'Map') : [];

  mapElements.forEach((mapEl, mapIdx) => {
    const bgColor = parseMytxColor(mapEl.getAttribute('BackgroundColour'));
    if (mapIdx === 0 && bgColor) {
      doc.settings.backgroundColor = bgColor;
    }

    const centralNodeEls = directChildren(mapEl, 'Node');
    centralNodeEls.forEach((centralEl, cIdx) => {
      const frameRect = directChildren(centralEl, 'Rect').find(
        (r) => r.getAttribute('Type') === 'Frame',
      );
      const rawX = Number.parseFloat(frameRect?.getAttribute('X') ?? '50000');
      const rawY = Number.parseFloat(frameRect?.getAttribute('Y') ?? '50000');
      const rawW = Number.parseFloat(frameRect?.getAttribute('Width') ?? '180');
      const rawH = Number.parseFloat(frameRect?.getAttribute('Height') ?? '110');

      const originX = (Number.isFinite(rawX) ? rawX : 50000) + (Number.isFinite(rawW) ? rawW : 180) / 2;
      const originY = (Number.isFinite(rawY) ? rawY : 50000) + (Number.isFinite(rawH) ? rawH : 110) / 2;

      const titleEl = firstDirectChild(centralEl, 'Title');
      const titleInfo = parseCocoaHtmlTitle(titleEl?.getAttribute('Text'));
      const centralText =
        titleInfo.text || (doc.rootIds.length === 0 ? stripExtension(fileName) : `Карта ${doc.rootIds.length + 1}`);

      const rootOffsetY = (mapIdx + cIdx) * 700;
      const central = createCentralNode({
        text: centralText,
        x: 0,
        y: rootOffsetY,
        width: Math.max(150, Math.min(340, Number.isFinite(rawW) ? rawW : 200)),
        height: Math.max(88, Math.min(220, Number.isFinite(rawH) ? rawH : 116)),
        branchColor: CLEAN_V4_PALETTE[doc.rootIds.length % CLEAN_V4_PALETTE.length]!,
      });

      if (titleInfo.textColor) central.style.textColor = titleInfo.textColor;
      const centralAssetId = attachZipImage(centralEl.getAttribute('Image'));
      if (centralAssetId) {
        central.attachments.centralImageAssetId = centralAssetId;
      }

      if (doc.rootIds.length === 0 && titleInfo.text) {
        doc.meta.title = titleInfo.text;
        doc.meta.titleCustomized = true;
      }

      doc.rootIds.push(central.id);
      doc.nodes[central.id] = central;

      const ingestBranches = (parentEl: Element, parentNodeId: string, depth: number, inheritedColor?: string) => {
        const childEls = directChildren(parentEl, 'Node');
        childEls.forEach((branchEl, idx) => {
          const bTitleEl = firstDirectChild(branchEl, 'Title');
          const bTitle = parseCocoaHtmlTitle(bTitleEl?.getAttribute('Text'));
          const bColor =
            parseMytxColor(branchEl.getAttribute('Colour')) ??
            inheritedColor ??
            CLEAN_V4_PALETTE[idx % CLEAN_V4_PALETTE.length]!;

          const curveEl = firstDirectChild(branchEl, 'Curve');
          const pointEls = curveEl ? directChildren(curveEl, 'Point') : [];
          const lastPoint = pointEls[pointEls.length - 1];
          const px = Number.parseFloat(lastPoint?.getAttribute('X') ?? '');
          const py = Number.parseFloat(lastPoint?.getAttribute('Y') ?? '');

          const parentNode = doc.nodes[parentNodeId]!;
          const relX = Number.isFinite(px)
            ? px - originX
            : parentNode.geometry.x + (idx % 2 === 0 ? 190 : -190);
          const relY = Number.isFinite(py)
            ? py - originY + rootOffsetY
            : parentNode.geometry.y + (idx - childEls.length / 2) * 58;

          const node: MindNode = createChildNode({
            doc,
            parentId: parentNodeId,
            kind: 'organic',
            text: bTitle.text || 'Ветка',
            x: Math.round(relX * 10) / 10,
            y: Math.round(relY * 10) / 10,
            branchColor: bColor,
          });

          if (bTitle.bold) node.style.bold = true;
          if (bTitle.italic) node.style.italic = true;
          if (bTitle.textColor) node.style.textColor = bTitle.textColor;

          // Если заголовок ветки представляет собой прямую URL-ссылку, дублируем её в кликабельные ссылки
          const trimmedText = node.text.trim();
          if (/^https?:\/\/\S+$/i.test(trimmedText)) {
            node.attachments.links.push({
              id: createId(),
              url: trimmedText,
              kind: 'WEB',
            });
          }

          const branchAssetId = attachZipImage(branchEl.getAttribute('Image'));
          if (branchAssetId) {
            node.attachments.branchImages.push({
              id: createId(),
              assetId: branchAssetId,
              width: 140,
              height: 100,
              offsetX: 0,
              offsetY: -56,
            });
          }

          doc.nodes[node.id] = node;
          parentNode.childrenIds.push(node.id);

          ingestBranches(branchEl, node.id, depth + 1, bColor);
        });
      };

      ingestBranches(centralEl, central.id, 1);
    });
  });

  if (doc.rootIds.length === 0) {
    const fallback = createCentralNode({ text: stripExtension(fileName) });
    doc.rootIds.push(fallback.id);
    doc.nodes[fallback.id] = fallback;
  }

  return { document: doc, assetBlobs };
}
