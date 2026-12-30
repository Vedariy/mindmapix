// SPDX-License-Identifier: MIT

import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Columns2,
  GripVertical,
  Maximize2,
  Minus,
  Plus,
  Sprout,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeBoxDimensions, computeCentralDimensions } from '../../core/geometry/textLayout';
import { getNodeContent, resolveContentDisplaySummary } from '../../core/model/content';
import {
  getVisibleNodeIds,
  isFreeRootNode,
  resolveEffectiveMapTitle,
} from '../../core/model/document';
import { useLanguage } from '../../core/model/interfaceLanguage';
import { groupSubmapCandidatesByWorkspace } from '../../core/model/submap';
import {
  extractSubtreePacket,
  graftPacketIntoDocumentInPlace,
  removeMovedNodesFromDocumentInPlace,
} from '../../core/model/subtreeTransfer';
import {
  DEFAULT_WORKSPACE_ID,
  type MapDocument,
  type MapSummary,
  type MindNode,
  type Workspace,
} from '../../core/model/types';
import type { EditorController } from '../../core/store/editorStore';
import { renderStandaloneSvg } from '../../io/exporters/svgExporter';
import {
  SUBTREE_TRANSFER_MIME,
  consumeCutPacketSource,
  readPacketByIdFromCrossMapClipboard,
  writeSubtreeToCrossMapClipboard,
} from '../../io/storage/crossMapClipboard';
import { isEphemeralMap } from '../../io/storage/ephemeralVaultSession';
import { mapRepository } from '../../io/storage/mapRepository';
import { ensurePacketAssetsInTargetMap } from '../../io/storage/transferAssetSync';
import { MindMapixBrandMark } from '../common/MindMapixBrandMark';
import type { ReferenceMapSplitRequest } from '../horizon/RootsPopover';

export interface ReferenceMapSplitPaneProps {
  request: ReferenceMapSplitRequest;
  widthPercent: number;
  onPlantNodeAsSeed: (params: { text: string; notesHtml?: string }) => void;
  onOpenFullMap: (mapId: string, focusNodeId?: string) => void;
  onClose: () => void;
  activeEditor?: EditorController;
  availableMaps?: MapSummary[];
  workspaces?: Workspace[];
  onSwitchReferenceMap?: (targetMapId: string) => void;
  onSourceMapSaved?: (savedMapId: string) => void;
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
  activeEditor,
  availableMaps = [],
  workspaces = [],
  onSwitchReferenceMap,
  onSourceMapSaved,
}) => {
  const { t, format } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [sourceDoc, setSourceDoc] = useState<MapDocument | null>(null);
  const [assetBlobs, setAssetBlobs] = useState<Record<string, Uint8Array>>({});
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    request.highlightNodeIds[0] ?? null,
  );
  const [dropHoverNodeId, setDropHoverNodeId] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [includeSubtree, setIncludeSubtree] = useState(true);
  const [transferMode, setTransferMode] = useState<'copy' | 'move'>('copy');
  const [plantedFeedback, setPlantedFeedback] = useState<string | null>(null);
  const [, setActiveEditorTick] = useState(0);

  useEffect(() => {
    if (!activeEditor) return;
    return activeEditor.store.subscribe(() => {
      setActiveEditorTick((n) => n + 1);
    });
  }, [activeEditor]);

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

  const showFeedback = useCallback((msg: string) => {
    setPlantedFeedback(msg);
    window.setTimeout(() => setPlantedFeedback((cur) => (cur === msg ? null : cur)), 2400);
  }, []);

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

  const activeDoc = activeEditor?.store.state.doc ?? null;
  const activeSelectedIds = useMemo(() => {
    if (!activeEditor) return [];
    const st = activeEditor.store.state;
    if (st.selectedNodeIds.length > 0) return st.selectedNodeIds;
    return st.selectedNodeId ? [st.selectedNodeId] : [];
  }, [activeEditor, activeEditor?.store.state.selectedNodeId, activeEditor?.store.state.selectedNodeIds]);

  const isActiveSafeMode = activeDoc ? isEphemeralMap(activeDoc.id) : false;

  const mapGroups = useMemo(() => {
    if (!activeDoc || availableMaps.length === 0) return [];
    return groupSubmapCandidatesByWorkspace({
      maps: availableMaps,
      currentMapId: activeDoc.id,
      currentWorkspaceId: activeDoc.meta.workspaceId ?? DEFAULT_WORKSPACE_ID,
      workspaces,
    });
  }, [activeDoc, availableMaps, workspaces]);

  // Перенос Справа -> Налево (в активную левую карту)
  const handleTransferRightToLeft = async () => {
    if (!selectedNode || !sourceDoc) return;
    if (!activeEditor || !activeDoc) {
      onPlantNodeAsSeed({
        text: selectedNodeText,
        notesHtml: selectedNode.attachments.notesHtml,
      });
      showFeedback(format('Высажено: «{text}»', { text: selectedNodeText.slice(0, 32) }));
      return;
    }

    const packet = extractSubtreePacket(sourceDoc, [selectedNode.id], {
      includeSubtree,
      mode: transferMode,
      recordLineage: true,
    });
    if (!packet) return;

    await ensurePacketAssetsInTargetMap({
      packet,
      targetMapId: activeDoc.id,
      sourceAssetBlobs: assetBlobs,
      persistToStorage: !isActiveSafeMode,
    });

    const leftPrimaryId = activeEditor.store.state.selectedNodeId;
    const leftTarget =
      leftPrimaryId &&
      activeDoc.nodes[leftPrimaryId] &&
      !activeDoc.nodes[leftPrimaryId]!.locked &&
      !isFreeRootNode(activeDoc, leftPrimaryId)
        ? leftPrimaryId
        : null;

    const grafted = activeEditor.graftSubtreePacket(
      packet,
      leftTarget
        ? { kind: 'child', parentId: leftTarget }
        : { kind: 'free', worldPoint: { x: 280, y: -40 } },
      { recordLineage: true },
    );

    if (transferMode === 'move' && grafted.createdRootIds.length > 0 && !isActiveSafeMode) {
      const nextSource: MapDocument = JSON.parse(JSON.stringify(sourceDoc));
      const removed = removeMovedNodesFromDocumentInPlace(nextSource, [selectedNode.id], {
        includeSubtree,
      });
      if (removed.removedCount > 0) {
        await mapRepository.saveMap(nextSource);
        setSourceDoc(nextSource);
        setSelectedNodeId(nextSource.rootIds[0] ?? null);
        onSourceMapSaved?.(nextSource.id);
      }
    }

    showFeedback(format('Высажено: «{text}»', { text: selectedNodeText.slice(0, 32) }));
  };

  // Перенос Слева -> Направо (из активной левой карты в открытую правую)
  const applyPacketIntoReferenceMap = async (
    packet: NonNullable<ReturnType<typeof extractSubtreePacket>>,
    targetRefNodeId: string | null,
    overrideMode?: 'copy' | 'move',
  ) => {
    if (!sourceDoc || isActiveSafeMode) return;
    const effectiveMode = overrideMode ?? packet.mode;
    const copiedBlobs = await ensurePacketAssetsInTargetMap({
      packet,
      targetMapId: sourceDoc.id,
      persistToStorage: true,
    });

    const nextSource: MapDocument = JSON.parse(JSON.stringify(sourceDoc));
    const validParent =
      targetRefNodeId &&
      nextSource.nodes[targetRefNodeId] &&
      !nextSource.nodes[targetRefNodeId]!.locked &&
      !isFreeRootNode(nextSource, targetRefNodeId)
        ? targetRefNodeId
        : null;

    const grafted = graftPacketIntoDocumentInPlace(
      nextSource,
      packet,
      validParent
        ? { kind: 'child', parentId: validParent }
        : { kind: 'free', worldPoint: { x: 260, y: 0 } },
      { recordLineage: true },
    );
    if (grafted.createdRootIds.length === 0) return;

    await mapRepository.saveMap(nextSource, copiedBlobs);
    if (Object.keys(copiedBlobs).length > 0) {
      setAssetBlobs((prev) => ({ ...prev, ...copiedBlobs }));
    }
    setSourceDoc(nextSource);
    setSelectedNodeId(grafted.createdRootIds[0] ?? selectedNodeId);
    onSourceMapSaved?.(nextSource.id);

    if (effectiveMode === 'move') {
      await consumeCutPacketSource(
        { ...packet, mode: 'move' },
        { activeEditor },
      );
    }

    showFeedback(
      format('Перенесено сюда узлов: {count}', { count: grafted.allCreatedIds.length }),
    );
  };

  const handleTransferLeftToRight = async () => {
    if (!activeEditor || !activeDoc || !sourceDoc || activeSelectedIds.length === 0) return;
    if (isActiveSafeMode) return;
    const packet = extractSubtreePacket(activeDoc, activeSelectedIds, {
      includeSubtree,
      mode: transferMode,
      recordLineage: true,
    });
    if (!packet) return;
    await applyPacketIntoReferenceMap(packet, selectedNodeId, transferMode);
  };

  const isPortalMode = request.mode === 'portal';
  const isTransferMode = request.mode === 'transfer';
  const title = sourceDoc
    ? resolveEffectiveMapTitle(sourceDoc)
    : (request.sourceMapTitle ?? (isPortalMode ? t('Подкарта') : t('Карта-источник')));

  return (
    <aside
      className="file-preview-split-pane reference-map-split-pane"
      data-testid="reference-map-split-pane"
      data-split-mode={isPortalMode ? 'portal' : isTransferMode ? 'transfer' : 'roots'}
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
            {isPortalMode ? (
              <MindMapixBrandMark size={18} />
            ) : isTransferMode ? (
              <Columns2 size={16} />
            ) : (
              <Sprout size={16} />
            )}
          </div>
          <div className="fp-header-titles">
            {onSwitchReferenceMap && mapGroups.length > 0 ? (
              <select
                className="input reference-map-switcher"
                aria-label={t('Выбрать карту справа')}
                data-testid="reference-map-switcher"
                value={request.sourceMapId}
                onChange={(e) => {
                  if (e.target.value) onSwitchReferenceMap(e.target.value);
                }}
              >
                {mapGroups.map((group) => (
                  <optgroup key={group.workspaceId} label={group.workspaceName}>
                    {group.maps.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            ) : (
              <div className="fp-header-filename" title={title}>
                {title}
              </div>
            )}
            <div className="fp-header-meta">
              <span className="badge" style={{ background: 'rgba(16,185,129,0.14)', color: '#10b981' }}>
                {isPortalMode
                  ? t('Портал · Просмотр')
                  : isTransferMode
                    ? t('Сплит · Перенос')
                    : t('Корни · Read-Only')}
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
        onDragOver={(e) => {
          if (isActiveSafeMode) return;
          const types = Array.from(e.dataTransfer?.types ?? []);
          if (!types.includes(SUBTREE_TRANSFER_MIME)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = e.altKey ? 'move' : 'copy';
          setDropActive(true);
          const hitEl =
            typeof document.elementFromPoint === 'function'
              ? document.elementFromPoint(e.clientX, e.clientY)
              : (e.target as Element | null);
          const refHit = hitEl?.closest?.('[data-ref-node-hit]')?.getAttribute('data-ref-node-hit') ?? null;
          setDropHoverNodeId(refHit);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDropActive(false);
            setDropHoverNodeId(null);
          }
        }}
        onDrop={(e) => {
          const packetId = e.dataTransfer?.getData(SUBTREE_TRANSFER_MIME)?.trim() || '';
          const hovered = dropHoverNodeId;
          setDropActive(false);
          setDropHoverNodeId(null);
          if (!packetId || isActiveSafeMode) return;
          const packet = readPacketByIdFromCrossMapClipboard(packetId);
          if (!packet) return;
          e.preventDefault();
          e.stopPropagation();
          const hitAttr =
            (e.target as Element | null)
              ?.closest?.('[data-ref-node-hit]')
              ?.getAttribute('data-ref-node-hit') ?? hovered;
          void applyPacketIntoReferenceMap(
            packet,
            hitAttr,
            e.altKey ? 'move' : packet.mode,
          );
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
            {dropActive && (
              <div className="reference-map-drop-banner" data-testid="reference-map-drop-banner">
                {dropHoverNodeId && sourceDoc.nodes[dropHoverNodeId]
                  ? format('Отпустите, чтобы привить к «{name}»', {
                      name: (sourceDoc.nodes[dropHoverNodeId]!.text || t('Ветка')).slice(0, 28),
                    })
                  : t('Отпустите, чтобы высадить свободным узлом в эту карту')}
              </div>
            )}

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
                    const isDropHover = dropHoverNodeId === nid;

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
                        {(isSelected || isDropHover) && (
                          <rect
                            x={node.geometry.x - w / 2 - 4}
                            y={node.geometry.y - h / 2 - 4}
                            width={w + 8}
                            height={h + 8}
                            rx={14}
                            fill={
                              isDropHover
                                ? 'rgba(16, 185, 129, 0.22)'
                                : 'rgba(56, 189, 248, 0.12)'
                            }
                            stroke={isDropHover ? '#10b981' : '#38bdf8'}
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

            {/* Нижняя панель двустороннего переноса и перетаскивания */}
            {selectedNode && (
              <div className="reference-map-seed-bar" style={{ flexWrap: 'wrap', gap: 8 }}>
                <div style={{ minWidth: 140, flex: 1 }}>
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

                {activeEditor && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`btn fp-mini-btn ${includeSubtree ? 'btn-primary' : ''}`}
                      data-testid="split-toggle-subtree"
                      title={t('Переносить выбранный узел вместе со всеми подветками')}
                      onClick={() => setIncludeSubtree((v) => !v)}
                    >
                      <span>{includeSubtree ? t('С подветками') : t('Только узел')}</span>
                    </button>
                    {!isActiveSafeMode && (
                      <button
                        type="button"
                        className={`btn fp-mini-btn ${transferMode === 'move' ? 'btn-primary' : ''}`}
                        data-testid="split-toggle-transfer-mode"
                        title={t('Копировать или переместить (удалить из исходной карты)')}
                        onClick={() =>
                          setTransferMode((m) => (m === 'copy' ? 'move' : 'copy'))
                        }
                      >
                        <span>
                          {transferMode === 'move' ? t('Переместить') : t('Копировать')}
                        </span>
                      </button>
                    )}

                    <span
                      className="btn fp-mini-btn"
                      draggable
                      data-testid="reference-node-drag-handle"
                      style={{ cursor: 'grab' }}
                      title={t('Перетащите этот узел на любую ветку активной карты слева')}
                      onDragStart={(e) => {
                        if (!sourceDoc || !selectedNode) {
                          e.preventDefault();
                          return;
                        }
                        const packet = extractSubtreePacket(sourceDoc, [selectedNode.id], {
                          includeSubtree,
                          mode: e.altKey ? 'move' : transferMode,
                          recordLineage: true,
                        });
                        if (!packet) {
                          e.preventDefault();
                          return;
                        }
                        writeSubtreeToCrossMapClipboard(packet, {
                          safeMode: isActiveSafeMode,
                          clipboardData: e.dataTransfer,
                        });
                        e.dataTransfer.effectAllowed = 'copyMove';
                      }}
                    >
                      <GripVertical size={12} />
                      <span>{t('Тянуть ←')}</span>
                    </span>
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ height: 30, fontSize: 12 }}
                    onClick={() => void handleTransferRightToLeft()}
                    data-testid="plant-reference-seed-btn"
                    title={
                      activeEditor
                        ? t('Перенести выбранный справа узел в активную карту слева')
                        : t('Высадить семенем в карту')
                    }
                  >
                    {activeEditor ? <ArrowLeft size={13} /> : <Sprout size={13} />}
                    <span>
                      {activeEditor ? t('В активную карту') : t('Высадить семенем в карту')}
                    </span>
                  </button>

                  {activeEditor && !isActiveSafeMode && (
                    <button
                      type="button"
                      className="btn"
                      style={{ height: 30, fontSize: 12 }}
                      disabled={activeSelectedIds.length === 0}
                      onClick={() => void handleTransferLeftToRight()}
                      data-testid="send-active-to-reference-btn"
                      title={t('Отправить выделенные слева узлы в эту карту справа')}
                    >
                      <span>{t('Сюда из карты')}</span>
                      <ArrowRight size={13} />
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
