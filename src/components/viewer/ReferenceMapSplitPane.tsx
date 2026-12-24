// SPDX-License-Identifier: MIT

import { ArrowUpRight, Maximize2, Minus, Plus, Sprout, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeBoxDimensions, computeCentralDimensions } from '../../core/geometry/textLayout';
import { getNodeContent, resolveContentDisplaySummary } from '../../core/model/content';
import { getVisibleNodeIds, resolveEffectiveMapTitle } from '../../core/model/document';
import type { MapDocument, MindNode } from '../../core/model/types';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { mapRepository } from '../../io/storage/mapRepository';
import { MindMapixBrandMark } from '../common/MindMapixBrandMark';
import type { ReferenceMapSplitRequest } from '../horizon/RootsPopover';

export interface ReferenceMapSplitPaneProps {
  request: ReferenceMapSplitRequest;
  widthPercent: number;
  onPlantNodeAsSeed: (params: { text: string; notesHtml?: string }) => void;
  onOpenFullMap: (mapId: string, focusNodeId?: string) => void;
  onClose: () => void;
}

function parseSvgViewBox(svgMarkup: string): {
  minX: number;
  minY: number;
  width: number;
  height: number;
} {
  const m = /viewBox="(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)"/.exec(
    svgMarkup,
  );
  if (!m) {
    return { minX: -500, minY: -360, width: 1000, height: 720 };
  }
  return {
    minX: Number.parseFloat(m[1]!),
    minY: Number.parseFloat(m[2]!),
    width: Math.max(100, Number.parseFloat(m[3]!)),
    height: Math.max(100, Number.parseFloat(m[4]!)),
  };
}

export const ReferenceMapSplitPane: React.FC<ReferenceMapSplitPaneProps> = ({
  request,
  widthPercent,
  onPlantNodeAsSeed,
  onOpenFullMap,
  onClose,
}) => {
  const { t, format } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [sourceDoc, setSourceDoc] = useState<MapDocument | null>(null);
  const [assetBlobs, setAssetBlobs] = useState<Record<string, Uint8Array>>({});
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    request.highlightNodeIds[0] ?? null,
  );
  const [plantedFeedback, setPlantedFeedback] = useState<string | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    initX: number;
    initY: number;
  } | null>(null);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      setZoom((z) => Math.max(0.45, Math.min(3.6, Math.round((z + delta) * 100) / 100)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
    };
  }, [loading, sourceDoc]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void mapRepository.loadMapWithAssets(request.sourceMapId).then((res) => {
      if (cancelled) return;
      if (res?.document) {
        setSourceDoc(res.document);
        setAssetBlobs(res.assetBlobs ?? {});
        const firstRoot = request.highlightNodeIds.find((id) => Boolean(res.document.nodes[id]));
        setSelectedNodeId(firstRoot ?? res.document.rootIds[0] ?? null);
      } else {
        setSourceDoc(null);
      }
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [request.sourceMapId, request.highlightNodeIds]);

  const rendered = useMemo(() => {
    if (!sourceDoc) return null;
    const rawSvg = renderStandaloneSvg(sourceDoc, assetBlobs);
    // Убираем фиксированные width/height у корневого <svg>, чтобы он идеально заполнял 100% viewBox-слоя
    const fluidSvg = rawSvg
      .replace(/<\?xml[^>]*\?>\s*/i, '')
      .replace(/\swidth="\d+"\sheight="\d+"/, ' width="100%" height="100%"');
    const vb = parseSvgViewBox(rawSvg);
    const visibleIds = getVisibleNodeIds(sourceDoc);
    return { fluidSvg, vb, visibleIds };
  }, [sourceDoc, assetBlobs]);

  const highlightSet = useMemo(
    () => new Set(request.highlightNodeIds),
    [request.highlightNodeIds],
  );

  const selectedNode: MindNode | undefined =
    sourceDoc && selectedNodeId ? sourceDoc.nodes[selectedNodeId] : undefined;

  const selectedNodeText = useMemo(() => {
    if (!selectedNode) return '';
    return (
      resolveContentDisplaySummary(getNodeContent(selectedNode), selectedNode.fallbackRepresentation)
        .replace(/\s+/g, ' ')
        .trim() || t('Узел без текста')
    );
  }, [selectedNode, t]);

  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const handlePlantSelected = () => {
    if (!selectedNode) return;
    onPlantNodeAsSeed({
      text: selectedNodeText,
      notesHtml: selectedNode.attachments.notesHtml,
    });
    setPlantedFeedback(format('Высажено: «{text}»', { text: selectedNodeText.slice(0, 32) }));
    window.setTimeout(() => setPlantedFeedback(null), 2200);
  };

  const isPortalMode = request.mode === 'portal';
  const title = sourceDoc
    ? resolveEffectiveMapTitle(sourceDoc)
    : (request.sourceMapTitle ?? (isPortalMode ? t('Подкарта') : t('Карта-источник')));

  return (
    <aside
      className="file-preview-split-pane reference-map-split-pane"
      data-testid="reference-map-split-pane"
      data-split-mode={isPortalMode ? 'portal' : 'roots'}
      style={{ width: `${widthPercent}%` }}
      aria-label={
        isPortalMode
          ? format('Просмотр подкарты {title}', { title })
          : format('Справочный просмотр карты {title}', { title })
      }
    >
      <header className="fp-header">
        <div className="fp-header-main">
          <div className="fp-header-icon" style={{ color: '#10b981' }}>
            {isPortalMode ? <MindMapixBrandMark size={18} /> : <Sprout size={16} />}
          </div>
          <div className="fp-header-titles">
            <div className="fp-header-filename" title={title}>
              {title}
            </div>
            <div className="fp-header-meta">
              <span className="badge" style={{ background: 'rgba(16,185,129,0.14)', color: '#10b981' }}>
                {isPortalMode ? t('Портал · Просмотр') : t('Корни · Read-Only')}
              </span>
              {request.workspaceName && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span
                    className="workspace-color-dot"
                    style={{
                      background: request.workspaceColor ?? '#38bdf8',
                      width: 6,
                      height: 6,
                    }}
                  />
                  <span>{request.workspaceName}</span>
                </span>
              )}
              {request.highlightNodeIds.length > 0 && (
                <span>
                  {format('Питающих узлов: {count}', { count: request.highlightNodeIds.length })}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="fp-header-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setZoom((z) => Math.max(0.45, Math.round((z - 0.2) * 100) / 100))}
            title={t('Отдалить')}
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setZoom((z) => Math.min(3.5, Math.round((z + 0.2) * 100) / 100))}
            title={t('Приблизить')}
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={resetView}
            title={t('Вписать карту в панель')}
          >
            <Maximize2 size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onOpenFullMap(request.sourceMapId, selectedNodeId ?? undefined)}
            title={t('Открыть эту карту целиком')}
          >
            <ArrowUpRight size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title={isPortalMode ? t('Закрыть просмотр подкарты') : t('Закрыть панель корней')}
            aria-label={
              isPortalMode ? t('Закрыть просмотр подкарты') : t('Закрыть справочный просмотр карты')
            }
          >
            <X size={16} />
          </button>
        </div>
      </header>

      <div
        className="fp-body"
        style={{
          position: 'relative',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          background: sourceDoc?.settings.backgroundColor ?? 'var(--surface-canvas)',
        }}
      >
        {loading ? (
          <div className="fp-viewer-empty">{t('Загрузка карты-источника…')}</div>
        ) : !sourceDoc || !rendered ? (
          <div className="fp-viewer-empty">
            {t('Карта-источник не найдена в локальной библиотеке.')}
          </div>
        ) : (
          <>
            <div
              ref={viewportRef}
              className="reference-map-viewport"
              style={{
                flex: 1,
                position: 'relative',
                overflow: 'hidden',
                cursor: 'grab',
                userSelect: 'none',
              }}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('[data-ref-node-hit]')) return;
                dragRef.current = {
                  pointerId: e.pointerId,
                  startX: e.clientX,
                  startY: e.clientY,
                  initX: pan.x,
                  initY: pan.y,
                };
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore in environments without pointer capture
                }
              }}
              onPointerMove={(e) => {
                if (!dragRef.current) return;
                const dx = e.clientX - dragRef.current.startX;
                const dy = e.clientY - dragRef.current.startY;
                setPan({ x: dragRef.current.initX + dx, y: dragRef.current.initY + dy });
              }}
              onPointerUp={(e) => {
                if (dragRef.current?.pointerId === e.pointerId) {
                  try {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  dragRef.current = null;
                }
              }}
              onPointerCancel={() => {
                dragRef.current = null;
              }}
            >
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transformOrigin: 'center center',
                  position: 'relative',
                }}
              >
                <div
                  style={{ width: '100%', height: '100%' }}
                  dangerouslySetInnerHTML={{ __html: rendered.fluidSvg }}
                />

                {/* Прозрачный интерактивный SVG-оверлей с точным совпадением мирового viewBox */}
                <svg
                  viewBox={`${rendered.vb.minX} ${rendered.vb.minY} ${rendered.vb.width} ${rendered.vb.height}`}
                  preserveAspectRatio="xMidYMid meet"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    pointerEvents: 'none',
                  }}
                >
                  {rendered.visibleIds.map((nid) => {
                    const node = sourceDoc.nodes[nid];
                    if (!node) return null;
                    const isRootHighlight = highlightSet.has(nid);
                    const isSelected = selectedNodeId === nid;

                    let w = 130;
                    let h = 42;
                    if (node.kind === 'central') {
                      const d = computeCentralDimensions(node);
                      w = d.width;
                      h = d.height;
                    } else if (node.kind === 'box' || node.presentation === 'sticky-note') {
                      const d = computeBoxDimensions(node);
                      w = d.width;
                      h = d.height;
                    }

                    return (
                      <g key={nid}>
                        {isRootHighlight && (
                          <rect
                            x={node.geometry.x - w / 2 - 8}
                            y={node.geometry.y - h / 2 - 8}
                            width={w + 16}
                            height={h + 16}
                            rx={18}
                            fill="none"
                            stroke="#10b981"
                            strokeWidth={3.2}
                            strokeDasharray="7 5"
                            opacity={0.92}
                          />
                        )}
                        {isSelected && (
                          <rect
                            x={node.geometry.x - w / 2 - 4}
                            y={node.geometry.y - h / 2 - 4}
                            width={w + 8}
                            height={h + 8}
                            rx={14}
                            fill="rgba(56, 189, 248, 0.12)"
                            stroke="#38bdf8"
                            strokeWidth={2.6}
                          />
                        )}
                        <rect
                          data-ref-node-hit={nid}
                          x={node.geometry.x - w / 2 - 6}
                          y={node.geometry.y - h / 2 - 6}
                          width={w + 12}
                          height={h + 12}
                          rx={14}
                          fill="transparent"
                          style={{ pointerEvents: 'all', cursor: 'pointer' }}
                          onClick={() => setSelectedNodeId(nid)}
                        />
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>

            {/* Нижняя панель выбранного узла-корня для высадки семенем в активную карту */}
            {selectedNode && (
              <div className="reference-map-seed-bar">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12.5,
                      fontWeight: 650,
                    }}
                  >
                    <span
                      className="horizon-root-dot"
                      style={{ background: selectedNode.style.branchColor }}
                    />
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {selectedNodeText}
                    </span>
                    {highlightSet.has(selectedNode.id) && (
                      <span
                        className="badge"
                        style={{
                          background: 'rgba(16,185,129,0.15)',
                          color: '#10b981',
                          flexShrink: 0,
                        }}
                      >
                        {t('Питающий корень')}
                      </span>
                    )}
                  </div>
                  {plantedFeedback && (
                    <div style={{ fontSize: 11, color: '#10b981', marginTop: 2 }}>
                      ✓ {plantedFeedback}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ height: 30, fontSize: 12, flexShrink: 0 }}
                  onClick={handlePlantSelected}
                  data-testid="plant-reference-seed-btn"
                >
                  <Sprout size={13} />
                  <span>{t('Высадить семенем в карту')}</span>
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
