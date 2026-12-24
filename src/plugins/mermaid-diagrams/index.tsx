// SPDX-License-Identifier: Apache-2.0

import { Code2, Download, Pencil, Workflow } from 'lucide-react';
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { layoutContentCaption } from '../../core/geometry/fallbackVisuals';
import type { AttachedFile, ContentPayload, FallbackRepresentation, MapDocument, Point } from '../../core/model/types';
import type {
  ContentRenderSurface,
  ContentTextStyle,
  MindMapixPlugin,
  PluginEditorContext,
} from '../../core/plugins/types';
import type { EditorController } from '../../core/store/editorStore';
import { triggerFileDownload } from '../../io/exporters/pngExporter';
import { getCachedAssetObjectUrl } from '../../io/storage/mapRepository';
import { MermaidDiagramBlock } from './MermaidDiagramBlock';
import { MermaidFileViewer } from './MermaidFileViewer';
import {
  MERMAID_TEMPLATES,
  clearMermaidRenderCache,
  detectMermaidDiagramType,
  encodeSvgToUtf8Bytes,
  exportDocumentToMermaidMindmap,
  inferMermaidTitle,
  isLikelyMermaidCode,
  renderMermaidDiagram,
  setMermaidRendererForTests,
} from './mermaidEngine';
import {
  MERMAID_CONTENT_TYPE,
  MERMAID_EXTRACT_TO_CANVAS_EVENT,
  MERMAID_OPEN_STUDIO_EVENT,
  MERMAID_PLUGIN_ID,
  computeMermaidNodeDisplaySize,
  dispatchOpenMermaidStudio,
  isMermaidContent,
  isMermaidNode,
  readMermaidAssetId,
  readMermaidNodeData,
  type MermaidExtractToCanvasDetail,
  type MermaidOpenStudioDetail,
} from './mermaidModel';
import { saveMermaidDiagramToCanvas } from './mermaidPersistence';
import './mermaid.css';

export {
  MERMAID_CONTENT_TYPE,
  MERMAID_PLUGIN_ID,
  MERMAID_TEMPLATES,
  clearMermaidRenderCache,
  detectMermaidDiagramType,
  exportDocumentToMermaidMindmap,
  inferMermaidTitle,
  isLikelyMermaidCode,
  isMermaidContent,
  isMermaidNode,
  readMermaidNodeData,
  renderMermaidDiagram,
  saveMermaidDiagramToCanvas,
  setMermaidRendererForTests,
};

const LazyMermaidStudioModal = lazy(() => import('./MermaidStudioModal'));

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

export function isMermaidFile(file: AttachedFile): boolean {
  const ext = getFileExtension(file.name);
  const mime = (file.mimeType || '').toLowerCase();
  return (
    ext === 'mmd' ||
    ext === 'mermaid' ||
    mime.includes('mermaid')
  );
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const MermaidNodeWorldSvg: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  ownerId: string;
  content: ContentPayload;
  fallback: FallbackRepresentation;
  width: number;
  height: number;
  accentColor: string;
  textColor: string;
  textStyle?: ContentTextStyle;
  isDark: boolean;
  surface: ContentRenderSurface;
}> = ({
  doc,
  editor,
  ownerId,
  content,
  fallback,
  width,
  height,
  accentColor,
  textColor,
  textStyle,
  isDark,
  surface,
}) => {
  const data = readMermaidNodeData(content, fallback.text);
  const assetId = readMermaidAssetId(content);
  const cachedAssetUrl = assetId ? getCachedAssetObjectUrl(doc.id, assetId) : undefined;
  const needsThemeRefresh =
    Boolean(data?.code) &&
    (!cachedAssetUrl ||
      (data?.renderedTheme !== undefined && data.renderedTheme !== (isDark ? 'dark' : 'light')));

  const [liveBlobUrl, setLiveBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!needsThemeRefresh || !data?.code) {
      setLiveBlobUrl(null);
      return;
    }
    let cancelled = false;
    let createdUrl: string | null = null;

    renderMermaidDiagram(data.code, { isDark, standaloneSvg: true })
      .then((out) => {
        if (cancelled || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
          return;
        }
        const bytes = encodeSvgToUtf8Bytes(out.svg);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        createdUrl = URL.createObjectURL(new Blob([copy], { type: 'image/svg+xml;charset=utf-8' }));
        setLiveBlobUrl(createdUrl);
      })
      .catch(() => {
        if (!cancelled) setLiveBlobUrl(null);
      });

    return () => {
      cancelled = true;
      if (createdUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [data?.code, isDark, needsThemeRefresh]);

  const imgHref = liveBlobUrl ?? cachedAssetUrl;
  const isFreeSurface = surface === 'sticky-leaflet';
  const caption = (data?.title ?? fallback.text ?? '').trim();
  const cap = layoutContentCaption({
    text: caption,
    maxWidth: Math.max(48, width - 14),
    containerHeight: height,
    bottomPad: isFreeSurface ? 5 : 6,
    textStyle,
    defaultFontSize: 11.5,
  });

  const pad = isFreeSurface ? 6 : 8;
  const imgW = Math.max(44, width - pad * 2);
  const imgH = Math.max(36, height - (cap ? cap.bandHeight + pad : pad * 2));
  const imgY = -height / 2 + pad;
  const cardBg = isDark ? 'rgba(16, 23, 37, 0.94)' : 'rgba(255, 255, 255, 0.96)';
  const cardStroke = isDark ? 'rgba(56, 189, 248, 0.34)' : 'rgba(2, 132, 199, 0.24)';
  const clipId = `mmd-node-clip-${ownerId}`;

  const handleOpenStudio = (e: React.MouseEvent) => {
    e.stopPropagation();
    dispatchOpenMermaidStudio({
      editor,
      nodeId: ownerId,
      initialCode: data?.code,
      initialTitle: data?.title,
    });
  };

  return (
    <g
      className="mermaid-node-widget"
      data-mermaid-node={ownerId}
      onDoubleClick={handleOpenStudio}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={-imgW / 2} y={imgY} width={imgW} height={imgH} rx={8} />
        </clipPath>
      </defs>
      {isFreeSurface && (
        <rect
          x={-width / 2}
          y={-height / 2}
          width={width}
          height={height}
          rx={12}
          fill={cardBg}
          stroke={cardStroke}
          strokeWidth={1.35}
          pointerEvents="all"
        />
      )}
      {imgHref ? (
        <image
          href={imgHref}
          x={-imgW / 2}
          y={imgY}
          width={imgW}
          height={imgH}
          preserveAspectRatio="xMidYMid meet"
          clipPath={`url(#${clipId})`}
          pointerEvents="all"
        />
      ) : (
        <g pointerEvents="all">
          <rect
            x={-imgW / 2}
            y={imgY}
            width={imgW}
            height={imgH}
            rx={8}
            fill={isDark ? 'rgba(30, 41, 59, 0.65)' : 'rgba(241, 245, 249, 0.85)'}
            stroke={accentColor}
            strokeDasharray="4 3"
            strokeWidth={1.2}
          />
          <text
            x={0}
            y={imgY + imgH / 2 + 4}
            textAnchor="middle"
            fontSize={12}
            fontWeight={600}
            fill={textColor}
            opacity={0.78}
          >
            Mermaid · {detectMermaidDiagramType(data?.code ?? '').label}
          </text>
        </g>
      )}
      {cap && (
        <text
          x={0}
          y={cap.lines.length === 1 ? cap.firstBaselineY : undefined}
          textAnchor="middle"
          fontFamily={`${cap.fontFamily}, sans-serif`}
          fontSize={cap.fontSize}
          fontWeight={cap.fontWeight}
          fontStyle={cap.fontStyle}
          fill={textColor}
          fillOpacity={cap.opacity}
          pointerEvents="none"
        >
          {cap.lines.length === 1
            ? cap.lines[0]
            : cap.lines.map((ln, idx) => (
                <tspan key={idx} x={0} y={cap.firstBaselineY + idx * cap.lineHeight}>
                  {ln}
                </tspan>
              ))}
        </text>
      )}
    </g>
  );
};

interface StudioSessionState {
  nodeId?: string;
  initialCode?: string;
  initialTitle?: string;
  worldPoint?: Point;
}

const MermaidStudioHost: React.FC<PluginEditorContext> = ({ doc, editor, isDark }) => {
  const [session, setSession] = useState<StudioSessionState | null>(null);

  useEffect(() => {
    const onOpenStudio = (e: Event) => {
      const detail = (e as CustomEvent<MermaidOpenStudioDetail>).detail ?? {};
      if (detail.editor && detail.editor !== editor) return;

      const node = detail.nodeId ? editor.store.state.doc.nodes[detail.nodeId] : undefined;
      const existingData = node ? readMermaidNodeData(node.content, node.text) : null;
      setSession({
        nodeId: detail.nodeId,
        initialCode: detail.initialCode ?? existingData?.code,
        initialTitle: detail.initialTitle ?? existingData?.title ?? (node?.text || undefined),
        worldPoint: detail.worldPoint,
      });
    };

    const onExtractToCanvas = (e: Event) => {
      const evt = e as CustomEvent<MermaidExtractToCanvasDetail>;
      const detail = evt.detail;
      if (!detail?.code) return;
      evt.preventDefault();

      void saveMermaidDiagramToCanvas({
        editor,
        isDark,
        code: detail.code,
        title: detail.title,
      })
        .then((res) => detail.onDone?.(res.nodeId))
        .catch(() => detail.onDone?.(null));
    };

    window.addEventListener(MERMAID_OPEN_STUDIO_EVENT, onOpenStudio);
    window.addEventListener(MERMAID_EXTRACT_TO_CANVAS_EVENT, onExtractToCanvas);
    return () => {
      window.removeEventListener(MERMAID_OPEN_STUDIO_EVENT, onOpenStudio);
      window.removeEventListener(MERMAID_EXTRACT_TO_CANVAS_EVENT, onExtractToCanvas);
    };
  }, [editor, isDark]);

  if (!session || typeof document === 'undefined') return null;

  return createPortal(
    <Suspense fallback={<div className="mmd-studio-backdrop"><div className="mmd-loading">Загрузка редактора Mermaid…</div></div>}>
      <LazyMermaidStudioModal
        key={`${doc.id}-${session.nodeId ?? 'new'}`}
        editor={editor}
        isDark={isDark}
        nodeId={session.nodeId}
        initialCode={session.initialCode}
        initialTitle={session.initialTitle}
        worldPoint={session.worldPoint}
        onClose={() => setSession(null)}
      />
    </Suspense>,
    document.body,
  );
};

export const mermaidDiagramsPlugin: MindMapixPlugin = {
  id: MERMAID_PLUGIN_ID,
  name: 'Mermaid Diagrams Studio & Viewer',
  version: '1.0.0',
  license: 'Apache-2.0',
  description:
    'Полноценная поддержка диаграмм Mermaid: живой рендеринг блоков ```mermaid в Markdown и заметках, просмотрщик .mmd/.mermaid, интерактивные узлы-диаграммы на холсте, Live Studio и экспорт карты в Mermaid Mindmap.',
  enabledByDefault: true,

  markdownCodeBlocks: [
    {
      id: 'mermaid-markdown-blocks',
      languages: ['mermaid', 'mmd'],
      priority: 100,
      canHandle: (language, code) => language === '' && isLikelyMermaidCode(code),
      renderBlock: (ctx) => (
        <MermaidDiagramBlock
          code={ctx.code}
          isDark={ctx.isDark}
          sourceFileName={ctx.sourceFileName}
          onExtractFileToCanvas={ctx.onExtractFileToCanvas}
        />
      ),
    },
  ],

  fileViewers: [
    {
      id: 'viewer-mermaid',
      label: 'Mermaid',
      priority: 110,
      canHandle: isMermaidFile,
      renderViewer: (ctx) => <MermaidFileViewer ctx={ctx} />,
    },
  ],

  contentHandlers: [
    {
      id: 'mermaid-diagram-node',
      contentTypes: [MERMAID_CONTENT_TYPE],
      canHandle: (content) => isMermaidContent(content),
      measure: ({ content, fallback }) => {
        const data = readMermaidNodeData(content, fallback.text);
        if (!data) return null;
        return computeMermaidNodeDisplaySize({
          intrinsicWidth: data.width,
          intrinsicHeight: data.height,
          hasCaption: Boolean((data.title ?? fallback.text ?? '').trim()),
        });
      },
      renderWorldSvg: ({
        doc,
        editor,
        ownerId,
        content,
        fallback,
        width,
        height,
        accentColor,
        textColor,
        textStyle,
        isDark,
        surface,
      }) => {
        if (!isMermaidContent(content)) return null;
        return (
          <MermaidNodeWorldSvg
            doc={doc}
            editor={editor}
            ownerId={ownerId}
            content={content}
            fallback={fallback}
            width={width}
            height={height}
            accentColor={accentColor}
            textColor={textColor}
            textStyle={textStyle}
            isDark={isDark}
            surface={surface}
          />
        );
      },
      renderStandaloneSvg: ({
        content,
        fallback,
        width,
        height,
        textColor,
        textStyle,
        isDark,
        surface,
        resolveAssetDataUrl,
      }) => {
        if (!isMermaidContent(content)) return null;
        const assetId = readMermaidAssetId(content);
        const href = resolveAssetDataUrl(assetId);
        if (!href) return null;

        const data = readMermaidNodeData(content, fallback.text);
        const isFreeSurface = surface === 'sticky-leaflet';
        const caption = (data?.title ?? fallback.text ?? '').trim();
        const cap = layoutContentCaption({
          text: caption,
          maxWidth: Math.max(48, width - 14),
          containerHeight: height,
          bottomPad: isFreeSurface ? 5 : 6,
          textStyle,
          defaultFontSize: 11.5,
        });
        const pad = isFreeSurface ? 6 : 8;
        const imgW = Math.max(44, width - pad * 2);
        const imgH = Math.max(36, height - (cap ? cap.bandHeight + pad : pad * 2));
        const imgY = -height / 2 + pad;

        const parts: string[] = [];
        if (isFreeSurface) {
          const cardBg = isDark ? '#101725' : '#ffffff';
          const cardStroke = isDark ? '#38bdf8' : '#0284c7';
          parts.push(
            `<rect x="${(-width / 2).toFixed(1)}" y="${(-height / 2).toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" rx="12" fill="${cardBg}" stroke="${cardStroke}" stroke-opacity="0.35" stroke-width="1.35" />`,
          );
        }
        parts.push(
          `<image href="${href}" x="${(-imgW / 2).toFixed(1)}" y="${imgY.toFixed(1)}" width="${imgW.toFixed(1)}" height="${imgH.toFixed(1)}" preserveAspectRatio="xMidYMid meet" />`,
        );
        if (cap) {
          const inner =
            cap.lines.length === 1
              ? escapeXml(cap.lines[0]!)
              : cap.lines
                  .map(
                    (ln, idx) =>
                      `<tspan x="0" y="${(cap.firstBaselineY + idx * cap.lineHeight).toFixed(1)}">${escapeXml(ln)}</tspan>`,
                  )
                  .join('');
          const yAttr = cap.lines.length === 1 ? ` y="${cap.firstBaselineY.toFixed(1)}"` : '';
          parts.push(
            `<text x="0"${yAttr} text-anchor="middle" font-family="${escapeXml(cap.fontFamily)}, sans-serif" font-size="${cap.fontSize}" font-weight="${cap.fontWeight}" font-style="${cap.fontStyle}" fill="${escapeXml(textColor)}">${inner}</text>`,
          );
        }
        return `<g class="exp-mermaid-diagram">${parts.join('')}</g>`;
      },
    },
  ],

  toolbarControls: [
    {
      id: 'mermaid-creation-menu-item',
      placement: 'creation-dock',
      render: () => null,
      getCreationMenuItems: ({ editor }) => [
        {
          id: 'create-mermaid-diagram',
          label: 'Mermaid-диаграмма',
          title: 'Создать диаграмму Mermaid на холсте (блок-схема, sequence, ER, Гант)',
          accentColor: '#0ea5e9',
          icon: <Workflow size={16} color="#0ea5e9" />,
          onCreate: () => {
            dispatchOpenMermaidStudio({ editor });
            return null;
          },
        },
      ],
    },
  ],

  canvasCreateItems: [
    {
      id: 'mermaid-diagram-create',
      label: 'Mermaid-диаграмма',
      subtitle: 'Схема, sequence, ER, граф',
      category: 'plugin',
      order: 45,
      accentColor: '#0ea5e9',
      icon: <Workflow size={18} color="#0ea5e9" />,
      resolveCapability: ({ doc }) => ({
        available: doc.settings.viewMode !== 'radial',
        reason: 'Диаграммы Mermaid создаются на органическом и скоростном холсте',
        hideWhenUnavailable: true,
      }),
      onSelect: ({ editor, worldPoint, closePad }) => {
        closePad();
        dispatchOpenMermaidStudio({ editor, worldPoint });
      },
    },
  ],

  quickActions: [
    {
      id: 'mermaid-studio',
      label: 'Mermaid-диаграмма',
      category: 'Визуализация',
      whenHint: 'Создать или редактировать диаграмму Mermaid на холсте',
      renderIcon: () => <Workflow size={16} />,
      isActive: (doc, selectedNodeIds) => {
        const id = selectedNodeIds?.[0];
        return Boolean(id && isMermaidNode(doc.nodes[id]));
      },
      run: ({ editor, doc, selectedNodeIds }) => {
        const selectedId = selectedNodeIds[0];
        const selectedNode = selectedId ? doc.nodes[selectedId] : undefined;
        if (selectedNode && isMermaidNode(selectedNode)) {
          dispatchOpenMermaidStudio({ editor, nodeId: selectedNode.id });
        } else {
          dispatchOpenMermaidStudio({ editor });
        }
      },
    },
  ],

  inspectorSections: [
    {
      id: 'mermaid-node-inspector',
      nodeTab: 'content',
      renderNodeSection: ({ editor, node, isDark }) => {
        const data = readMermaidNodeData(node.content, node.text);
        if (!data) return null;
        const info = detectMermaidDiagramType(data.code);
        return (
          <div className="mmd-inspector-card" data-testid="mermaid-inspector-section">
            <div className="mmd-inspector-header">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Workflow size={14} style={{ color: 'var(--accent)' }} />
                <span>Mermaid · {info.label}</span>
              </span>
            </div>
            <MermaidDiagramBlock
              code={data.code}
              isDark={isDark}
              compact
              allowStudioOpen={false}
            />
            <div className="mmd-inspector-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  dispatchOpenMermaidStudio({
                    editor,
                    nodeId: node.id,
                    initialCode: data.code,
                    initialTitle: data.title,
                  })
                }
              >
                <Pencil size={13} />
                <span>Редактировать диаграмму</span>
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const slug = (data.title || 'mermaid-diagram')
                    .toLowerCase()
                    .replace(/[^a-z0-9а-яё_-]+/gi, '-')
                    .slice(0, 48);
                  triggerFileDownload(
                    new Blob([`${data.code.trim()}\n`], { type: 'text/vnd.mermaid;charset=utf-8' }),
                    `${slug || 'mermaid-diagram'}.mmd`,
                  );
                }}
              >
                <Download size={13} />
                <span>.mmd</span>
              </button>
            </div>
          </div>
        );
      },
      renderNodePopupStrip: ({ editor, node, onClosePopup }) => {
        const isMmd = isMermaidNode(node);
        return (
          <button
            type="button"
            className="icon-btn"
            title={isMmd ? 'Редактировать диаграмму Mermaid' : 'Создать диаграмму Mermaid'}
            onClick={() => {
              onClosePopup();
              dispatchOpenMermaidStudio(
                isMmd ? { editor, nodeId: node.id } : { editor },
              );
            }}
          >
            {isMmd ? <Code2 size={16} /> : <Workflow size={16} />}
          </button>
        );
      },
    },
  ],

  canvasOverlays: [
    {
      id: 'mermaid-studio-host',
      renderHudOverlay: (ctx) => <MermaidStudioHost key={ctx.doc.id} {...ctx} />,
    },
  ],

  exporters: [
    {
      id: 'mermaid-mindmap',
      menuLabel: 'Экспорт в Mermaid Mindmap (.mmd)',
      fileExtension: 'mmd',
      mimeType: 'text/vnd.mermaid;charset=utf-8',
      exportMap: ({ doc }) => exportDocumentToMermaidMindmap(doc),
    },
  ],
};
