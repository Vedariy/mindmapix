// SPDX-License-Identifier: Apache-2.0

import { createId } from '../../core/model/document';
import type { AssetMeta, FallbackRepresentation, Point } from '../../core/model/types';
import {
  type EditorController,
  resolveVisibleCanvasLocalCenter,
} from '../../core/store/editorStore';
import { mapRepository } from '../../io/storage/mapRepository';
import {
  detectMermaidDiagramType,
  encodeSvgToUtf8Bytes,
  inferMermaidTitle,
  renderMermaidDiagram,
} from './mermaidEngine';
import {
  MERMAID_CONTENT_TYPE,
  MERMAID_PLUGIN_ID,
  computeMermaidNodeDisplaySize,
} from './mermaidModel';

export interface SaveMermaidDiagramParams {
  editor: EditorController;
  isDark: boolean;
  code: string;
  title?: string;
  nodeId?: string;
  worldPoint?: Point;
}

export interface SaveMermaidDiagramResult {
  nodeId: string;
  assetId: string;
  width: number;
  height: number;
}

function resolveDefaultWorldPoint(editor: EditorController): Point {
  const doc = editor.store.state.doc;
  const localCenter = resolveVisibleCanvasLocalCenter();
  const zoom = doc.viewport.zoom > 0 ? doc.viewport.zoom : 1;
  return {
    x: Math.round(((localCenter.x - doc.viewport.x) / zoom) * 10) / 10,
    y: Math.round(((localCenter.y - doc.viewport.y) / zoom) * 10) / 10,
  };
}

/**
 * Рендерит автономный SVG-снимок диаграммы Mermaid, сохраняет его в локальное хранилище
 * ассетов карты и создаёт (или обновляет) узел `plugin:mermaid` с полным `FallbackRepresentation`.
 */
export async function saveMermaidDiagramToCanvas(
  params: SaveMermaidDiagramParams,
): Promise<SaveMermaidDiagramResult> {
  const cleanCode = params.code.trim();
  const rendered = await renderMermaidDiagram(cleanCode, {
    isDark: params.isDark,
    standaloneSvg: true,
  });

  const doc = params.editor.store.state.doc;
  const resolvedTitle = inferMermaidTitle(cleanCode, params.title);
  const diagramType = rendered.diagramType || detectMermaidDiagramType(cleanCode).kind;

  const svgBytes = encodeSvgToUtf8Bytes(rendered.svg);
  const assetId = createId({
    entity: 'asset',
    pluginId: MERMAID_PLUGIN_ID,
    origin: 'manual',
    contentType: MERMAID_CONTENT_TYPE,
  });
  const slug = resolvedTitle
    .toLowerCase()
    .replace(/[^a-z0-9а-яё_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const fileName = `${slug || 'mermaid-diagram'}.svg`;

  await mapRepository.saveSingleAsset(doc.id, assetId, svgBytes, 'image/svg+xml');

  const assetMeta: AssetMeta = {
    id: assetId,
    mimeType: 'image/svg+xml',
    byteSize: svgBytes.byteLength,
    width: rendered.width,
    height: rendered.height,
    originalName: fileName,
  };

  const content = {
    type: MERMAID_CONTENT_TYPE,
    assetIds: [assetId],
    data: {
      code: cleanCode,
      title: resolvedTitle,
      diagramType,
      width: rendered.width,
      height: rendered.height,
      renderedTheme: params.isDark ? ('dark' as const) : ('light' as const),
    },
  };

  const fallbackRepresentation: FallbackRepresentation = {
    visual: { kind: 'asset', assetId },
    text: resolvedTitle,
  };

  const displaySize = computeMermaidNodeDisplaySize({
    intrinsicWidth: rendered.width,
    intrinsicHeight: rendered.height,
    hasCaption: Boolean(resolvedTitle),
  });

  if (params.nodeId && doc.nodes[params.nodeId]) {
    params.editor.setNodeContent(params.nodeId, content, {
      fallbackRepresentation,
      assetMetas: [assetMeta],
      presentation:
        doc.nodes[params.nodeId]!.parentId === null && doc.nodes[params.nodeId]!.kind !== 'central'
          ? 'frameless-media'
          : undefined,
    });
    return {
      nodeId: params.nodeId,
      assetId,
      width: displaySize.width,
      height: displaySize.height,
    };
  }

  const targetPoint = params.worldPoint ?? resolveDefaultWorldPoint(params.editor);
  const createdId = params.editor.addFreeNode({
    position: targetPoint,
    content,
    fallbackRepresentation,
    presentation: 'frameless-media',
    assetMetas: [assetMeta],
    width: displaySize.width,
    height: displaySize.height,
    idHint: {
      entity: 'node',
      pluginId: MERMAID_PLUGIN_ID,
      origin: 'manual',
      traits: ['free'],
      contentType: MERMAID_CONTENT_TYPE,
    },
    startEdit: false,
    select: true,
  });

  return {
    nodeId: createdId,
    assetId,
    width: displaySize.width,
    height: displaySize.height,
  };
}
