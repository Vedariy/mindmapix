// SPDX-License-Identifier: Apache-2.0

import type { ContentPayload, MindNode, Point } from '../../core/model/types';
import type { EditorController } from '../../core/store/editorStore';

export const MERMAID_PLUGIN_ID = 'mermaid-diagrams';
export const MERMAID_CONTENT_TYPE = 'plugin:mermaid' as const;

export const MERMAID_OPEN_STUDIO_EVENT = 'mindmapix:mermaid-studio';
export const MERMAID_EXTRACT_TO_CANVAS_EVENT = 'mindmapix:mermaid-extract';

export interface MermaidNodeData {
  code: string;
  title?: string;
  diagramType?: string;
  width?: number;
  height?: number;
  renderedTheme?: 'dark' | 'light';
}

export interface MermaidOpenStudioDetail {
  editor?: EditorController;
  nodeId?: string;
  initialCode?: string;
  initialTitle?: string;
  worldPoint?: Point;
}

export interface MermaidExtractToCanvasDetail {
  code: string;
  title?: string;
  sourceFileName?: string;
  onDone?: (nodeId: string | null) => void;
}

export function isMermaidContent(
  content?: ContentPayload | null,
): content is Extract<ContentPayload, { type: `plugin:${string}` }> {
  return Boolean(content && content.type === MERMAID_CONTENT_TYPE);
}

export function readMermaidNodeData(
  content?: ContentPayload | null,
  fallbackTitle?: string,
): MermaidNodeData | null {
  if (!isMermaidContent(content)) return null;
  const raw = content.data ?? {};
  const code = typeof raw.code === 'string' ? raw.code : '';
  const title =
    typeof raw.title === 'string' && raw.title.trim().length > 0
      ? raw.title.trim()
      : fallbackTitle?.trim() || undefined;
  const diagramType = typeof raw.diagramType === 'string' ? raw.diagramType : undefined;
  const width =
    typeof raw.width === 'number' && Number.isFinite(raw.width) && raw.width > 0
      ? raw.width
      : undefined;
  const height =
    typeof raw.height === 'number' && Number.isFinite(raw.height) && raw.height > 0
      ? raw.height
      : undefined;
  const renderedTheme =
    raw.renderedTheme === 'dark' || raw.renderedTheme === 'light' ? raw.renderedTheme : undefined;
  return { code, title, diagramType, width, height, renderedTheme };
}

export function readMermaidAssetId(content?: ContentPayload | null): string | undefined {
  if (!isMermaidContent(content)) return undefined;
  return content.assetIds?.[0];
}

export function isMermaidNode(node?: MindNode | null): boolean {
  return Boolean(node && isMermaidContent(node.content));
}

export function computeMermaidNodeDisplaySize(params: {
  intrinsicWidth?: number;
  intrinsicHeight?: number;
  hasCaption?: boolean;
}): { width: number; height: number } {
  const rawW = params.intrinsicWidth && params.intrinsicWidth > 0 ? params.intrinsicWidth : 440;
  const rawH = params.intrinsicHeight && params.intrinsicHeight > 0 ? params.intrinsicHeight : 280;
  const maxW = 460;
  const maxH = 340;
  const minW = 200;
  const minH = 120;

  let scale = Math.min(maxW / rawW, maxH / rawH, 1);
  if (rawW * scale < minW && rawH * scale < minH) {
    scale = Math.min(maxW / rawW, maxH / rawH, Math.max(minW / rawW, minH / rawH));
  }
  const width = Math.max(minW, Math.min(maxW, Math.round(rawW * scale)));
  const captionExtra = params.hasCaption ? 26 : 0;
  const height = Math.max(minH, Math.min(maxH + captionExtra, Math.round(rawH * scale) + captionExtra));
  return { width, height };
}

/**
 * Вычисляет максимальный пропорциональный масштаб диаграммы для заполнения
 * доступной области полноэкранного просмотра без обрезки и искажения пропорций.
 */
export function computeProportionalFitScale(params: {
  contentWidth: number;
  contentHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  padding?: number;
  minScale?: number;
  maxScale?: number;
}): number {
  const pad = params.padding ?? 40;
  const availW = Math.max(80, params.viewportWidth - pad);
  const availH = Math.max(80, params.viewportHeight - pad);
  const cw = params.contentWidth > 0 ? params.contentWidth : 640;
  const ch = params.contentHeight > 0 ? params.contentHeight : 360;
  const raw = Math.min(availW / cw, availH / ch);
  const minS = params.minScale ?? 0.15;
  const maxS = params.maxScale ?? 4;
  return Math.max(minS, Math.min(maxS, raw));
}

export function dispatchOpenMermaidStudio(detail: MermaidOpenStudioDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<MermaidOpenStudioDetail>(MERMAID_OPEN_STUDIO_EVENT, { detail }));
}

export function dispatchExtractMermaidToCanvas(
  detail: MermaidExtractToCanvasDetail,
): boolean {
  if (typeof window === 'undefined') return false;
  const evt = new CustomEvent<MermaidExtractToCanvasDetail>(MERMAID_EXTRACT_TO_CANVAS_EVENT, {
    detail,
    cancelable: true,
  });
  window.dispatchEvent(evt);
  return evt.defaultPrevented;
}
