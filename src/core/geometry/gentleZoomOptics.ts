// SPDX-License-Identifier: MIT

import { getNodeContent, isNonTextContent, resolveContentDisplaySummary } from '../model/content';
import { getDescendantCount, getNodeDepth } from '../model/document';
import { estimateCanopyCapsuleTextPx } from '../model/gardenPulseAndLod';
import type { MapDocument, MindNode } from '../model/types';
import { type CubicBezier, evalCubic } from './bezier';
import { computeBoxDimensions } from './textLayout';

export interface GentleZoomLandmark {
  nodeId: string;
  label: string;
  worldX: number;
  worldY: number;
  screenWidth: number;
  screenHeight: number;
  fontSizePx: number;
  color: string;
  depth: number;
}

/**
 * Компенсирует субпиксельное истончение ветвей на дальнем масштабе (anti-hairline)
 * в режиме «Аккуратный», сохраняя иерархию «ствол толще → лист тоньше».
 */
export function computeOpticalBranchWidths(
  startWidth: number,
  endWidth: number,
  zoom: number,
  isGentleZoom: boolean,
  uiControlScale = 1,
): { startWidth: number; endWidth: number } {
  if (!isGentleZoom || zoom >= 0.72) {
    return { startWidth, endWidth };
  }
  const safeZoom = Math.max(0.08, zoom);
  const scale = Math.max(0.9, Math.min(1.3, uiControlScale));
  const minScreenPx = 1.05 * scale;
  const worldFloor = minScreenPx / safeZoom;
  const softEndFloor = Math.min(endWidth * 3.2, worldFloor);
  const effEnd = Math.max(endWidth, softEndFloor);
  const taperRatio = Math.min(1.8, Math.max(1, startWidth / Math.max(0.5, endWidth)));
  const effStart = Math.max(startWidth, effEnd * taperRatio);
  return {
    startWidth: Math.round(effStart * 100) / 100,
    endWidth: Math.round(effEnd * 100) / 100,
  };
}

/**
 * Удерживает чёткую экранную обводку блоков и карточек на дальнем масштабе.
 */
export function computeOpticalStrokeWidth(
  baseStroke: number,
  zoom: number,
  isGentleZoom: boolean,
  uiControlScale = 1,
): number {
  if (!isGentleZoom || zoom >= 0.72) {
    return baseStroke;
  }
  const safeZoom = Math.max(0.1, zoom);
  const scale = Math.max(0.9, Math.min(1.3, uiControlScale));
  const worldFloor = (1.0 * scale) / safeZoom;
  return Math.round(Math.max(baseStroke, Math.min(baseStroke * 2.6, worldFloor)) * 100) / 100;
}

/**
 * Мягко приглушает нечитаемо мелкий микротекст на дальнем масштабе,
 * чтобы вместо серого пиксельного шума оставались чистые ветви и карточки.
 * Наведённые, выделенные и редактируемые узлы всегда сохраняют 100% контраст.
 */
export function computeGentleTextOpacity(
  fontSize: number,
  zoom: number,
  options: {
    isGentleZoom: boolean;
    uiControlScale?: number;
    isProminent?: boolean;
    hasLandmark?: boolean;
  },
): number {
  if (!options.isGentleZoom) return 1;
  if (options.isProminent) return 1;
  if (options.hasLandmark) return 0.12;

  const scale = Math.max(0.85, Math.min(1.6, options.uiControlScale ?? 1));
  const rootScale = Math.sqrt(scale);
  const fullReadablePx = 10.5 * rootScale;
  const fadeFloorPx = 5.5 * rootScale;
  const screenFontPx = Math.max(1, fontSize) * Math.max(0.05, zoom);

  if (screenFontPx >= fullReadablePx) return 1;
  if (screenFontPx <= fadeFloorPx) return 0.12;
  const t = (screenFontPx - fadeFloorPx) / (fullReadablePx - fadeFloorPx);
  const smooth = t * t * (3 - 2 * t);
  return Math.round((0.12 + smooth * 0.88) * 100) / 100;
}

/**
 * Скрывает на дальнем масштабе только служебный микро-шум (4 точки развилки,
 * мелкие бейджи вложений, внутреннюю декоративную обводку), оставляя сами узлы
 * и изображения полностью видимыми.
 */
export function shouldHideGentleMicroDetails(
  zoom: number,
  isGentleZoom: boolean,
  isActiveNode: boolean,
): boolean {
  return isGentleZoom && !isActiveNode && zoom < 0.52;
}

function fitLandmarkText(raw: string, maxScreenPx: number, fontSizePx: number): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (estimateCanopyCapsuleTextPx(clean, fontSizePx) <= maxScreenPx) {
    return clean;
  }
  const chars = Array.from(clean);
  const ellipsisPx = estimateCanopyCapsuleTextPx('…', fontSizePx);
  const budget = Math.max(fontSizePx * 3, maxScreenPx - ellipsisPx);
  for (let cut = chars.length - 1; cut >= 1; cut--) {
    const cand = chars.slice(0, cut).join('').replace(/[\s·,;:—–-]+$/u, '');
    if (cand && estimateCanopyCapsuleTextPx(cand, fontSizePx) <= budget) {
      return `${cand}…`;
    }
  }
  return `${chars[0] ?? ''}…`;
}

function resolveLandmarkTitle(node: MindNode): string {
  const plainText = (node.text ?? '').replace(/\s+/g, ' ').trim();
  if (plainText) return plainText;
  const content = getNodeContent(node);
  const raw = isNonTextContent(content)
    ? resolveContentDisplaySummary(content, node.fallbackRepresentation)
    : node.text;
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Вычисляет читаемые неперекрывающиеся ориентиры-маяки верхних уровней (глубина 0..2)
 * в режиме «Аккуратный», когда собственный мировой текст заголовка стал мельче ~11.5px на экране.
 */
export function computeGentleZoomLandmarks(
  doc: MapDocument,
  visibleIds: readonly string[],
  branchCurves: ReadonlyMap<string, CubicBezier>,
  options: {
    zoom: number;
    uiControlScale?: number;
    editingNodeId?: string | null;
  },
): GentleZoomLandmark[] {
  const scale = Math.max(0.85, Math.min(1.6, options.uiControlScale ?? 1));
  const zoom = Math.max(0.05, options.zoom || 1);
  if (zoom >= 0.56 * scale) {
    return [];
  }

  const readableThresholdPx = 11.5 * scale;
  const padX = 18 * scale;

  interface Candidate {
    nodeId: string;
    label: string;
    worldX: number;
    worldY: number;
    screenWidth: number;
    screenHeight: number;
    fontSizePx: number;
    color: string;
    depth: number;
    weight: number;
    keepBelowOnly: boolean;
  }

  const candidates: Candidate[] = [];
  for (const id of visibleIds) {
    if (id === options.editingNodeId) continue;
    const node = doc.nodes[id];
    if (!node) continue;
    const depth = getNodeDepth(doc, id);
    if (depth > 2) continue;
    if (depth === 2 && node.childrenIds.length < 2) continue;

    const screenOwnFontPx = (node.style.fontSize || 14) * zoom;
    if (screenOwnFontPx >= readableThresholdPx) continue;

    const rawTitle = resolveLandmarkTitle(node);
    if (!rawTitle) continue;

    const maxScreenW = (depth === 2 ? 165 : 205) * scale;
    const fontSizePx = Math.round((depth === 0 ? 12.5 : depth === 1 ? 11.5 : 10.5) * scale * 10) / 10;
    const screenHeight = Math.round((depth === 0 ? 25 : depth === 1 ? 22 : 20) * scale * 10) / 10;
    const label = fitLandmarkText(rawTitle, maxScreenW - padX, fontSizePx);
    const textPx = estimateCanopyCapsuleTextPx(label, fontSizePx);
    const screenWidth = Math.round(
      Math.max(52 * scale, Math.min(maxScreenW, textPx + padX)) * 10,
    ) / 10;

    let worldX = node.geometry.x;
    let worldY = node.geometry.y;
    let keepBelowOnly = false;
    if (node.kind === 'organic') {
      const curve = branchCurves.get(id);
      if (curve) {
        const outer = evalCubic(curve, 0.84);
        worldX = outer.x;
        worldY = outer.y;
      }
    } else if (node.kind === 'box' && isNonTextContent(node.content)) {
      const dims = computeBoxDimensions(node, doc);
      worldY = node.geometry.y + dims.height / 2 + (screenHeight * 0.55) / zoom;
      keepBelowOnly = true;
    }

    candidates.push({
      nodeId: id,
      label,
      worldX,
      worldY,
      screenWidth,
      screenHeight,
      fontSizePx,
      color: node.style.branchColor,
      depth,
      weight: getDescendantCount(doc, id) + node.childrenIds.length,
      keepBelowOnly,
    });
  }

  candidates.sort((a, b) => a.depth - b.depth || b.weight - a.weight);

  interface ScreenBox {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }
  const placed: ScreenBox[] = [];
  const landmarks: GentleZoomLandmark[] = [];

  for (const cand of candidates) {
    const sx = cand.worldX * zoom;
    const baseSy = cand.worldY * zoom;
    const hw = cand.screenWidth / 2 + 4;
    const hh = cand.screenHeight / 2 + 3;
    const dyOffsets = cand.keepBelowOnly
      ? [0, 16 * scale, 30 * scale]
      : cand.worldY < 0
        ? [0, -18 * scale, 18 * scale, -32 * scale, 32 * scale]
        : [0, 18 * scale, -18 * scale, 32 * scale, -32 * scale];

    let chosenDy: number | null = null;
    let chosenBox: ScreenBox | null = null;
    for (const dy of dyOffsets) {
      const sy = baseSy + dy;
      const box: ScreenBox = { minX: sx - hw, maxX: sx + hw, minY: sy - hh, maxY: sy + hh };
      const collides = placed.some(
        (b) => box.minX <= b.maxX && box.maxX >= b.minX && box.minY <= b.maxY && box.maxY >= b.minY,
      );
      if (!collides) {
        chosenDy = dy;
        chosenBox = box;
        break;
      }
    }
    if (chosenDy === null || !chosenBox) continue;
    placed.push(chosenBox);
    landmarks.push({
      nodeId: cand.nodeId,
      label: cand.label,
      worldX: cand.worldX,
      worldY: cand.worldY + chosenDy / zoom,
      screenWidth: cand.screenWidth,
      screenHeight: cand.screenHeight,
      fontSizePx: cand.fontSizePx,
      color: cand.color,
      depth: cand.depth,
    });
  }

  return landmarks;
}
