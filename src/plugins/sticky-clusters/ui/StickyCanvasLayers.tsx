// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import {
  Bold,
  ChevronDown,
  CopyPlus,
  GitBranchPlus,
  Italic,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ContentUnitWorldSvg } from '../../../components/canvas/FallbackRepresentationSvg';
import {
  BOX_SHAPES,
  buildBoxShapeGeometry,
  getBoxShapeMeta,
  resolveBoxShape,
} from '../../../core/geometry/boxShapes';
import { getNodeContentTextStyle } from '../../../core/geometry/fallbackVisuals';
import {
  computeBoxDimensions,
  computeCentralDimensions,
  estimateTextWidth,
} from '../../../core/geometry/textLayout';
import { isNonTextContent } from '../../../core/model/content';
import { isFramelessPresentationNode, isFreeRootNode } from '../../../core/model/document';
import {
  adaptBranchColorForDark,
  adaptTextColorForDark,
  lightenHex,
  tintForTheme,
} from '../../../core/model/palettes';
import type { MapDocument, Point } from '../../../core/model/types';
import { useResolvedCanvasAttentionMask } from '../../../core/plugins/registry';
import type { StandaloneSvgOverlayLayer } from '../../../core/plugins/types';
import type { EditorController } from '../../../core/store/editorStore';
import {
  computeAnchorTetherSvgPath,
  computeOrganicClusterContour,
} from '../organicContour';
import {
  crystallizeStickyLeafletsToBranch,
  deleteStickyLeaflets,
  moveOrCloneStickyLeaflets,
  setStickyClusterTitle,
  setStickyLeafletTone,
  spawnAdjacentClusterLeaflet,
} from '../stickyActions';
import {
  STICKY_TONES_ORDER,
  STICKY_TONE_SWATCHES,
  type ResolvedLeaflet,
  type StickyDragPreview,
  type StickyLeaflet,
  type StickyTone,
  findDropTargetMapNodeId,
  isFreeCanvasNode,
  reconcileStickyClustersInDraft,
  resolveStickyScene,
} from '../stickyModel';
import {
  setActiveStickyDrag,
  setHoveredStickyCluster,
  startEditingStickyClusterTitle,
  stickyUiStore,
  stopEditingSticky,
} from '../stickyUiStore';

interface ResolvedCardPalette {
  fill: string;
  stroke: string;
  text: string;
  fold: string;
}

export function resolveLeafletCardPalette(
  note: StickyLeaflet,
  anchorBranchColor: string,
  isDark: boolean,
): ResolvedCardPalette {
  const tone: StickyTone = note.colorTone ?? 'amber';
  if (tone === 'auto') {
    const adaptedStroke = adaptBranchColorForDark(anchorBranchColor, isDark);
    return isDark
      ? {
          fill: tintForTheme(anchorBranchColor, true),
          stroke: adaptedStroke,
          text: '#e6edf7',
          fold: adaptBranchColorForDark(anchorBranchColor, true),
        }
      : {
          fill: lightenHex(anchorBranchColor, 0.89),
          stroke: adaptedStroke,
          text: '#0f172a',
          fold: lightenHex(anchorBranchColor, 0.72),
        };
  }
  const sw = STICKY_TONE_SWATCHES[tone] ?? STICKY_TONE_SWATCHES.amber;
  return isDark
    ? {
        fill: sw.fillDark,
        stroke: sw.strokeDark,
        text: sw.textDark,
        fold: sw.foldDark,
      }
    : {
        fill: sw.fillLight,
        stroke: sw.strokeLight,
        text: sw.textLight,
        fold: sw.foldLight,
      };
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildDogEarCardPaths(
  w: number,
  h: number,
  fold = 13,
  r = 10,
): {
  bodyPath: string;
  foldPath: string;
} {
  const x0 = -w / 2;
  const y0 = -h / 2;
  const x1 = w / 2;
  const y1 = h / 2;
  const fx = x1 - fold;
  const fy = y0 + fold;
  const f = (v: number) => v.toFixed(1);

  const bodyPath = [
    `M ${f(x0 + r)} ${f(y0)}`,
    `L ${f(fx)} ${f(y0)}`,
    `L ${f(x1)} ${f(fy)}`,
    `L ${f(x1)} ${f(y1 - r)}`,
    `Q ${f(x1)} ${f(y1)} ${f(x1 - r)} ${f(y1)}`,
    `L ${f(x0 + r)} ${f(y1)}`,
    `Q ${f(x0)} ${f(y1)} ${f(x0)} ${f(y1 - r)}`,
    `L ${f(x0)} ${f(y0 + r)}`,
    `Q ${f(x0)} ${f(y0)} ${f(x0 + r)} ${f(y0)}`,
    'Z',
  ].join(' ');

  const foldPath = [
    `M ${f(fx)} ${f(y0)}`,
    `L ${f(fx)} ${f(fy - 3)}`,
    `Q ${f(fx)} ${f(fy)} ${f(fx + 3)} ${f(fy)}`,
    `L ${f(x1)} ${f(fy)}`,
    'Z',
  ].join(' ');

  return { bodyPath, foldPath };
}

/**
 * Автономная генерация SVG-подложки органических контуров кластеров для экспорта в SVG / PNG / PDF и Fit-to-Screen.
 * (Сами свободные узлы рендерятся напрямую ядром из `doc.nodes`).
 */
export function buildStickyStandaloneSvgLayer(
  doc: MapDocument,
  isDarkTheme: boolean,
): StandaloneSvgOverlayLayer | null {
  const scene = resolveStickyScene(doc, null);
  if (scene.clusters.length === 0) {
    return null;
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const includeBounds = (b: { minX: number; minY: number; maxX: number; maxY: number }) => {
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  };

  const underlayParts: string[] = [];

  for (const cluster of scene.clusters) {
    const anchorPos = doc.nodes[cluster.anchorNodeId]?.geometry;
    const contour = computeOrganicClusterContour(cluster, anchorPos);
    if (!contour) continue;
    includeBounds(contour.bounds);

    const stroke = adaptBranchColorForDark(cluster.anchorColor, isDarkTheme);
    const fill = isDarkTheme
      ? tintForTheme(cluster.anchorColor, true)
      : lightenHex(cluster.anchorColor, 0.9);
    underlayParts.push(
      `<path d="${contour.pathD}" fill="${escapeXml(fill)}" fill-opacity="${isDarkTheme ? '0.24' : '0.34'}" stroke="${escapeXml(stroke)}" stroke-width="2.1" stroke-dasharray="9 5" stroke-linejoin="round" />`,
    );

    if (cluster.title) {
      const labelW = Math.max(76, estimateTextWidth(cluster.title, 11.5, 'Inter', true) + 22);
      const hx = contour.headerAnchor.x;
      const hy = contour.headerAnchor.y - 2;
      underlayParts.push(
        `<g transform="translate(${hx.toFixed(1)}, ${hy.toFixed(1)})"><rect x="${(-labelW / 2).toFixed(1)}" y="-11" width="${labelW.toFixed(1)}" height="22" rx="11" fill="${isDarkTheme ? '#182132' : '#ffffff'}" stroke="${escapeXml(stroke)}" stroke-width="1.6" /><text x="0" y="4" text-anchor="middle" font-family="Inter, sans-serif" font-size="11.5" font-weight="650" fill="${isDarkTheme ? '#e6edf7' : '#1e293b'}">${escapeXml(cluster.title)}</text></g>`,
      );
    }
  }

  const hasValidBounds = Number.isFinite(minX) && Number.isFinite(maxX);
  return {
    underlaySvg: underlayParts.length > 0 ? underlayParts.join('') : undefined,
    bounds: hasValidBounds ? { minX, minY, maxX, maxY } : null,
  };
}

function clientToWorldFromSvg(
  svgEl: SVGSVGElement | null,
  doc: MapDocument,
  clientX: number,
  clientY: number,
): Point {
  const rect = svgEl?.getBoundingClientRect();
  const localX = clientX - (rect?.left ?? 0);
  const localY = clientY - (rect?.top ?? 0);
  const vp = doc.viewport;
  return {
    x: (localX - vp.x) / vp.zoom,
    y: (localY - vp.y) / vp.zoom,
  };
}

function useLiveClusterDragPreview(): StickyDragPreview | null {
  const activeDrag = useStore(stickyUiStore, (s) => s.activeDrag);
  return useMemo(() => {
    if (!activeDrag || !activeDrag.moved) return null;
    // При обычном перетаскивании без Shift сами узлы в `doc.nodes` уже двигаются транзакцией в реальном времени
    const deltaX = activeDrag.shiftClone
      ? activeDrag.currentWorld.x - activeDrag.startWorld.x
      : 0;
    const deltaY = activeDrag.shiftClone
      ? activeDrag.currentWorld.y - activeDrag.startWorld.y
      : 0;
    return {
      noteIds: activeDrag.noteIds,
      deltaX,
      deltaY,
      shiftClone: activeDrag.shiftClone,
      dropTargetNodeId: activeDrag.dropTargetNodeId,
    };
  }, [activeDrag]);
}

export const StickyClustersUnderlay: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  zoom: number;
  spacePressed?: boolean;
  hidden?: ReadonlyMap<string, string>;
}> = ({ doc, editor, isDark, zoom, spacePressed, hidden }) => {
  const dragPreview = useLiveClusterDragPreview();
  const activeDrag = useStore(stickyUiStore, (s) => s.activeDrag);
  const hoveredClusterId = useStore(stickyUiStore, (s) => s.hoveredClusterId);
  const mapSelectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const mapSelectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const mapHoveredNodeId = useStore(editor.store, (s) => s.hoveredNodeId);
  const mapEditingNodeId = useStore(editor.store, (s) => s.editingNodeId);
  const attentionMask = useResolvedCanvasAttentionMask({
    doc,
    selectedNodeIds: mapSelectedNodeIds,
    hoveredNodeId: mapHoveredNodeId,
    editingNodeId: mapEditingNodeId,
    viewMode: doc.settings.viewMode ?? 'organic',
  });

  const selectedFreeSet = useMemo(
    () => new Set(mapSelectedNodeIds.filter((id) => isFreeRootNode(doc, id))),
    [doc, mapSelectedNodeIds],
  );
  const activeFreeHoverId =
    mapHoveredNodeId && isFreeRootNode(doc, mapHoveredNodeId) ? mapHoveredNodeId : null;
  const activeFreeSelectId =
    mapSelectedNodeId && isFreeRootNode(doc, mapSelectedNodeId) ? mapSelectedNodeId : null;

  const scene = useMemo(
    () => resolveStickyScene(doc, dragPreview, hidden),
    [doc, dragPreview, hidden],
  );
  const invZoom = 1 / Math.max(0.25, zoom);

  if (
    scene.clusters.length === 0 &&
    !activeDrag &&
    !activeFreeHoverId &&
    selectedFreeSet.size === 0
  ) {
    return null;
  }

  const dropTargetNode = activeDrag?.dropTargetNodeId
    ? doc.nodes[activeDrag.dropTargetNodeId]
    : undefined;

  const clusterMemberSet = new Set<string>();
  for (const c of scene.clusters) {
    for (const id of c.memberIds) clusterMemberSet.add(id);
  }

  const activeStandalone = scene.leaflets.find(
    (lf) =>
      !clusterMemberSet.has(lf.note.id) &&
      (lf.note.id === activeFreeHoverId ||
        lf.note.id === activeFreeSelectId ||
        selectedFreeSet.has(lf.note.id) ||
        Boolean(activeDrag?.noteIds.includes(lf.note.id))),
  );

  return (
    <g
      className="sticky-clusters-underlay"
      style={{ pointerEvents: spacePressed ? 'none' : undefined }}
    >
      {scene.clusters.map((cluster) => {
        const anchorNode = doc.nodes[cluster.anchorNodeId];
        const anchorPos = anchorNode?.geometry;
        const contour = computeOrganicClusterContour(cluster, anchorPos);
        if (!contour) return null;

        const isClusterHovered =
          hoveredClusterId === cluster.id ||
          cluster.memberIds.some(
            (id) =>
              id === activeFreeHoverId ||
              selectedFreeSet.has(id) ||
              Boolean(activeDrag?.noteIds.includes(id)),
          );

        const strokeColor = adaptBranchColorForDark(cluster.anchorColor, isDark);
        const fillColor = isDark
          ? tintForTheme(cluster.anchorColor, true)
          : lightenHex(cluster.anchorColor, 0.9);

        const tetherPath =
          isClusterHovered && anchorPos
            ? computeAnchorTetherSvgPath(contour.nearestToAnchorPoint, anchorPos)
            : '';

        const headerLabel = cluster.title
          ? `${cluster.title} (${cluster.members.length})`
          : `Кластер · ${cluster.members.length}`;
        const pillTextW = estimateTextWidth(headerLabel, 11.5, 'Inter', true);
        const pillW = Math.max(88, pillTextW + (isClusterHovered ? 48 : 24));

        const startClusterDrag = (e: React.PointerEvent<SVGElement>) => {
          if (e.button !== 0 || spacePressed) return;
          e.stopPropagation();
          editor.stopEditing();
          stopEditingSticky();
          editor.setSelectedNodes([...cluster.memberIds], cluster.memberIds[0]);
          const svgEl = e.currentTarget.ownerSVGElement;
          const startWorld = clientToWorldFromSvg(svgEl, doc, e.clientX, e.clientY);
          setActiveStickyDrag({
            kind: 'cluster',
            primaryId: cluster.id,
            noteIds: [...cluster.memberIds],
            clusterTitle: cluster.title,
            startClientX: e.clientX,
            startClientY: e.clientY,
            startWorld,
            currentWorld: startWorld,
            shiftClone: e.shiftKey,
            dropTargetNodeId: null,
            moved: false,
          });
        };

        const clusterAttentionOpacity = attentionMask
          ? Math.max(
              attentionMask.getNodeOpacity(cluster.anchorNodeId),
              ...cluster.memberIds.map((mid) => attentionMask.getNodeOpacity(mid)),
            )
          : undefined;

        return (
          <g
            key={cluster.id}
            data-sticky-cluster={cluster.id}
            data-cluster-anchor={cluster.anchorNodeId}
            opacity={clusterAttentionOpacity}
            onPointerEnter={() => setHoveredStickyCluster(cluster.id)}
            onPointerLeave={() => {
              if (stickyUiStore.state.hoveredClusterId === cluster.id) {
                setHoveredStickyCluster(null);
              }
            }}
          >
            {tetherPath && (
              <g pointerEvents="none">
                <path
                  d={tetherPath}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={1.6}
                  strokeDasharray="4 5"
                  opacity={isDark ? 0.58 : 0.48}
                />
                <circle
                  cx={contour.nearestToAnchorPoint.x}
                  cy={contour.nearestToAnchorPoint.y}
                  r={3.2}
                  fill={strokeColor}
                  opacity={0.7}
                />
              </g>
            )}

            <path
              className="sticky-cluster-contour"
              d={contour.pathD}
              fill={fillColor}
              fillOpacity={isClusterHovered ? (isDark ? 0.34 : 0.44) : isDark ? 0.2 : 0.28}
              stroke={strokeColor}
              strokeWidth={isClusterHovered ? 2.6 : 2}
              strokeDasharray={isClusterHovered ? undefined : '10 5'}
              strokeLinejoin="round"
              strokeLinecap="round"
              style={{ cursor: 'grab', transition: 'fill-opacity 120ms ease' }}
              onPointerDown={startClusterDrag}
              onDoubleClick={(e) => {
                e.stopPropagation();
                startEditingStickyClusterTitle(cluster.id);
              }}
            >
              <title>
                Органический кластер ({cluster.members.length} узлов) · Потяните контур для
                перемещения кластера (Shift — клон, на узел — в ветку, двойной клик — имя)
              </title>
            </path>

            {(isClusterHovered || Boolean(cluster.title)) && (
              <g
                transform={`translate(${contour.headerAnchor.x.toFixed(1)}, ${(contour.headerAnchor.y - 3).toFixed(1)})`}
                style={{ cursor: 'grab' }}
                onPointerDown={startClusterDrag}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  startEditingStickyClusterTitle(cluster.id);
                }}
              >
                <rect
                  x={-pillW / 2}
                  y={-11.5}
                  width={pillW}
                  height={23}
                  rx={11.5}
                  fill={isDark ? '#172033' : '#ffffff'}
                  stroke={strokeColor}
                  strokeWidth={1.6}
                />
                <text
                  x={isClusterHovered ? -10 : 0}
                  y={3.8}
                  textAnchor="middle"
                  fontFamily="Inter, sans-serif"
                  fontSize={11.2}
                  fontWeight={650}
                  fill={isDark ? '#e6edf7' : '#1e293b'}
                  pointerEvents="none"
                >
                  {headerLabel}
                </text>
                {isClusterHovered && anchorNode && !anchorNode.locked && (
                  <g
                    data-cluster-crystallize={cluster.id}
                    transform={`translate(${(pillW / 2 - 14).toFixed(1)}, 0)`}
                    style={{ cursor: 'pointer' }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      crystallizeStickyLeafletsToBranch(editor, {
                        noteIds: cluster.memberIds,
                        targetNodeId: cluster.anchorNodeId,
                        clone: e.shiftKey,
                        clusterTitle: cluster.title,
                      });
                    }}
                  >
                    <circle r={8.5} fill={strokeColor} fillOpacity={0.18} />
                    <text x={0} y={3.6} textAnchor="middle" fontSize={10.5} pointerEvents="none">
                      🌿
                    </text>
                    <title>
                      Превратить весь кластер в ветки узла «{anchorNode.text}» (Shift+клик —
                      сохранить кластер)
                    </title>
                  </g>
                )}
              </g>
            )}
          </g>
        );
      })}

      {activeStandalone && doc.nodes[activeStandalone.effectiveAnchorId] && (
        <path
          d={computeAnchorTetherSvgPath(
            { x: activeStandalone.x, y: activeStandalone.y },
            doc.nodes[activeStandalone.effectiveAnchorId]!.geometry,
          )}
          fill="none"
          stroke={adaptBranchColorForDark(
            doc.nodes[activeStandalone.effectiveAnchorId]!.style.branchColor,
            isDark,
          )}
          strokeWidth={1.4}
          strokeDasharray="3 5"
          opacity={0.42}
          pointerEvents="none"
        />
      )}

      {dropTargetNode && activeDrag && (
        <g className="sticky-drop-target-halo" pointerEvents="none">
          {(() => {
            const color = activeDrag.shiftClone ? '#8b5cf6' : '#10b981';
            let rx = 74;
            let ry = 32;
            if (dropTargetNode.kind === 'central') {
              const d = computeCentralDimensions(dropTargetNode);
              rx = d.width / 2 + 14;
              ry = d.height / 2 + 14;
            } else if (dropTargetNode.kind === 'box') {
              const d = computeBoxDimensions(dropTargetNode, doc);
              rx = d.width / 2 + 12;
              ry = d.height / 2 + 12;
            }
            const targetTitle = dropTargetNode.text || 'узел';
            const label = activeDrag.shiftClone
              ? `+ Клон кластера → в «${targetTitle.slice(0, 20)}»`
              : `🌿 Кластер в ветку «${targetTitle.slice(0, 20)}»`;
            const badgeW = Math.max(142, estimateTextWidth(label, 11.5, 'Inter', true) + 24);

            return (
              <>
                <rect
                  x={dropTargetNode.geometry.x - rx}
                  y={dropTargetNode.geometry.y - ry}
                  width={rx * 2}
                  height={ry * 2}
                  rx={Math.min(rx, ry, 28)}
                  fill={color}
                  fillOpacity={0.14}
                  stroke={color}
                  strokeWidth={2.8 * Math.min(1.4, invZoom)}
                  strokeDasharray="7 4"
                />
                <g
                  transform={`translate(${dropTargetNode.geometry.x}, ${dropTargetNode.geometry.y - ry - 18})`}
                >
                  <rect x={-badgeW / 2} y={-12} width={badgeW} height={24} rx={12} fill={color} />
                  <text
                    x={0}
                    y={4}
                    textAnchor="middle"
                    fontFamily="Inter, sans-serif"
                    fontSize={11.5}
                    fontWeight={700}
                    fill="#ffffff"
                  >
                    {label}
                  </text>
                </g>
              </>
            );
          })()}
        </g>
      )}
    </g>
  );
};

export const StickyLeafletsOverlay: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  zoom: number;
  spacePressed?: boolean;
}> = ({ doc, editor, isDark }) => {
  const dragPreview = useLiveClusterDragPreview();
  const scene = useMemo(() => resolveStickyScene(doc, dragPreview), [doc, dragPreview]);

  if (scene.floatingClones.length === 0) {
    return null;
  }

  const renderCloneGhost = (lf: ResolvedLeaflet) => {
    const { note } = lf;
    const isRich = isNonTextContent(lf.content);
    const isFreeNode = isFreeCanvasNode(note);
    const anchorColor = doc.nodes[lf.effectiveAnchorId]?.style.branchColor ?? '#0284c7';
    const pal = resolveLeafletCardPalette(note, anchorColor, isDark);
    const { bodyPath, foldPath } = buildDogEarCardPaths(lf.width, lf.height);
    const totalTextH = lf.lines.length * lf.lineHeight;
    const startY = -totalTextH / 2 + lf.fontSize * 0.85;
    const textX = -lf.width / 2 + 13;

    return (
      <g
        key={`clone-${note.id}`}
        data-sticky-clone={note.id}
        transform={`translate(${lf.x.toFixed(1)}, ${lf.y.toFixed(1)}) scale(1.02)`}
        opacity={0.86}
        pointerEvents="none"
      >
        {isFreeNode ? (
          <>
            <rect
              x={-lf.width / 2 - 5}
              y={-lf.height / 2 - 5}
              width={lf.width + 10}
              height={lf.height + 10}
              rx={12}
              fill="rgba(124, 58, 237, 0.1)"
              stroke="#8b5cf6"
              strokeWidth={2}
              strokeDasharray="6 3"
            />
            <ContentUnitWorldSvg
              doc={doc}
              editor={editor}
              ownerId={note.id}
              ownerKind="node"
              content={lf.content}
              explicitFallback={note.fallbackRepresentation}
              width={lf.width}
              height={lf.height}
              accentColor="#8b5cf6"
              textColor={adaptTextColorForDark(doc.nodes[note.id]?.style.textColor, isDark)}
              textStyle={getNodeContentTextStyle(doc.nodes[note.id])}
              isDark={isDark}
              surface="sticky-leaflet"
            />
          </>
        ) : (
          <>
            <path
              d={bodyPath}
              fill={pal.fill}
              stroke="#8b5cf6"
              strokeWidth={2}
              strokeDasharray="6 3"
            />
            <path d={foldPath} fill={pal.fold} stroke="#8b5cf6" strokeWidth={1.1} />
            {isRich ? (
              <ContentUnitWorldSvg
                doc={doc}
                editor={editor}
                ownerId={note.id}
                ownerKind="node"
                content={lf.content}
                explicitFallback={note.fallbackRepresentation}
                width={Math.max(72, lf.width - 18)}
                height={Math.max(36, lf.height - 14)}
                accentColor={pal.stroke}
                textColor={pal.text}
                textStyle={getNodeContentTextStyle(doc.nodes[note.id])}
                isDark={isDark}
                surface="sticky-leaflet"
              />
            ) : (
              <text
                textAnchor="start"
                fontFamily="Inter, sans-serif"
                fontSize={lf.fontSize}
                fontWeight={500}
                fill={pal.text}
              >
                {lf.lines.map((line, idx) => (
                  <tspan key={idx} x={textX} y={startY + idx * lf.lineHeight}>
                    {line || '\u00A0'}
                  </tspan>
                ))}
              </text>
            )}
          </>
        )}
        <g
          transform={`translate(${(lf.width / 2 - 26).toFixed(1)}, ${(-lf.height / 2 - 10).toFixed(1)})`}
        >
          <rect x={-28} y={-9} width={56} height={18} rx={9} fill="#7c3aed" />
          <text
            x={0}
            y={3.5}
            textAnchor="middle"
            fontFamily="Inter, sans-serif"
            fontSize={10}
            fontWeight={700}
            fill="#ffffff"
          >
            + КЛОН
          </text>
        </g>
      </g>
    );
  };

  return (
    <g className="sticky-leaflets-overlay">
      {scene.floatingClones.map((cloneLf) => renderCloneGhost(cloneLf))}
    </g>
  );
};

export const StickyHudOverlay: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
}> = ({ doc, editor, isDark }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const clusterOverlayRef = useRef<HTMLDivElement | null>(null);
  const clusterInputRef = useRef<HTMLInputElement | null>(null);
  const shapeDropdownRef = useRef<HTMLDivElement | null>(null);
  const draftClusterTitleRef = useRef('');
  const clusterEditHandledRef = useRef(false);
  const clusterTxRef = useRef<{ active: boolean; lastWorld: Point } | null>(null);

  const activeDrag = useStore(stickyUiStore, (s) => s.activeDrag);
  const editingClusterId = useStore(stickyUiStore, (s) => s.editingClusterId);
  const mapSelectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const mapSelectedNodeIds = useStore(editor.store, (s) => s.selectedNodeIds);
  const mapEditingNodeId = useStore(editor.store, (s) => s.editingNodeId);

  const [draftClusterTitle, setDraftClusterTitle] = useState('');
  const [shapeDropdownOpen, setShapeDropdownOpen] = useState(false);

  const scene = useMemo(() => resolveStickyScene(doc, null), [doc]);

  useEffect(() => {
    if (!activeDrag) return;

    const getCanvasSvg = (): SVGSVGElement | null => {
      const parent = hostRef.current?.parentElement;
      return parent?.querySelector('svg.canvas-stage') ?? document.querySelector('svg.canvas-stage');
    };

    const onPointerMove = (e: PointerEvent) => {
      const latest = stickyUiStore.state.activeDrag;
      if (!latest) return;
      const distScreen = Math.hypot(
        e.clientX - latest.startClientX,
        e.clientY - latest.startClientY,
      );
      if (!latest.moved && distScreen < 3.5) {
        if (e.shiftKey !== latest.shiftClone) {
          setActiveStickyDrag({ ...latest, shiftClone: e.shiftKey });
        }
        return;
      }

      const curDoc = editor.store.state.doc;
      const svgEl = getCanvasSvg();
      const currentWorld = clientToWorldFromSvg(svgEl, curDoc, e.clientX, e.clientY);

      if (e.shiftKey) {
        if (clusterTxRef.current?.active) {
          editor.cancelTransaction();
          clusterTxRef.current = null;
        }
      } else {
        if (!clusterTxRef.current?.active) {
          editor.beginTransaction('Перемещение кластера заметок');
          clusterTxRef.current = { active: true, lastWorld: latest.startWorld };
        }
        const dx = currentWorld.x - clusterTxRef.current.lastWorld.x;
        const dy = currentWorld.y - clusterTxRef.current.lastWorld.y;
        editor.moveNodesBy(latest.noteIds, dx, dy, true);
        clusterTxRef.current.lastWorld = currentWorld;
      }

      const updatedDoc = editor.store.state.doc;
      const dropTargetNodeId = findDropTargetMapNodeId(updatedDoc, currentWorld);

      setActiveStickyDrag({
        ...latest,
        currentWorld,
        shiftClone: e.shiftKey,
        dropTargetNodeId,
        moved: true,
      });
    };

    const onPointerUp = (e: PointerEvent) => {
      const latest = stickyUiStore.state.activeDrag;
      const hadTx = Boolean(clusterTxRef.current?.active);
      clusterTxRef.current = null;
      setActiveStickyDrag(null);
      if (!latest || !latest.moved) {
        if (hadTx) editor.cancelTransaction();
        return;
      }

      const curDoc = editor.store.state.doc;
      const svgEl = getCanvasSvg();
      const endWorld = clientToWorldFromSvg(svgEl, curDoc, e.clientX, e.clientY);
      const finalShift = e.shiftKey;
      const dropTarget = findDropTargetMapNodeId(curDoc, endWorld);

      if (finalShift) {
        if (hadTx) {
          editor.cancelTransaction();
        }
        if (dropTarget) {
          crystallizeStickyLeafletsToBranch(editor, {
            noteIds: latest.noteIds,
            targetNodeId: dropTarget,
            clone: true,
            clusterTitle: latest.clusterTitle,
          });
        } else {
          moveOrCloneStickyLeaflets(editor, {
            noteIds: latest.noteIds,
            deltaX: endWorld.x - latest.startWorld.x,
            deltaY: endWorld.y - latest.startWorld.y,
            clone: true,
          });
        }
        return;
      }

      if (dropTarget) {
        if (hadTx) {
          editor.attachFreeNodesToParent(latest.noteIds, dropTarget, {
            clone: false,
            groupTitle: latest.clusterTitle,
            keepWorldPosition: false,
            pluginId: 'sticky-clusters',
            inTransaction: true,
          });
          editor.applyDocMutation(
            'Присоединение кластера заметок к ветке',
            (draft) => {
              reconcileStickyClustersInDraft(draft);
            },
            { inTransaction: true },
          );
          editor.commitTransaction('Присоединение кластера заметок к ветке');
        } else {
          crystallizeStickyLeafletsToBranch(editor, {
            noteIds: latest.noteIds,
            targetNodeId: dropTarget,
            clone: false,
            clusterTitle: latest.clusterTitle,
          });
        }
      } else if (hadTx) {
        editor.applyDocMutation(
          'Перемещение кластера заметок',
          (draft) => {
            reconcileStickyClustersInDraft(draft);
          },
          { inTransaction: true },
        );
        editor.commitTransaction('Перемещение кластера заметок');
      } else {
        moveOrCloneStickyLeaflets(editor, {
          noteIds: latest.noteIds,
          deltaX: endWorld.x - latest.startWorld.x,
          deltaY: endWorld.y - latest.startWorld.y,
          clone: false,
        });
      }
    };

    const onKeyChange = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (clusterTxRef.current?.active) {
          editor.cancelTransaction();
          clusterTxRef.current = null;
        }
        setActiveStickyDrag(null);
        return;
      }
      if (e.key === 'Shift') {
        const latest = stickyUiStore.state.activeDrag;
        if (latest && latest.shiftClone !== e.shiftKey) {
          setActiveStickyDrag({ ...latest, shiftClone: e.shiftKey });
        }
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyChange);
    window.addEventListener('keyup', onKeyChange);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyChange);
      window.removeEventListener('keyup', onKeyChange);
    };
  }, [activeDrag, editor]);

  useEffect(() => {
    if (!editingClusterId) return;
    const cluster = scene.clusters.find((c) => c.id === editingClusterId);
    const initialTitle = cluster?.title ?? '';
    clusterEditHandledRef.current = false;
    draftClusterTitleRef.current = initialTitle;
    setDraftClusterTitle(initialTitle);
    const t = window.setTimeout(() => {
      clusterInputRef.current?.focus({ preventScroll: true });
      clusterInputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(t);
  }, [editingClusterId]);

  useEffect(() => {
    if (!editingClusterId) return;
    const onWindowPointerDownCapture = (ev: PointerEvent) => {
      if (ev.target instanceof Node && clusterOverlayRef.current?.contains(ev.target)) {
        return;
      }
      if (!clusterEditHandledRef.current) {
        clusterEditHandledRef.current = true;
        setStickyClusterTitle(editor, editingClusterId, draftClusterTitleRef.current);
      }
      stopEditingSticky();
    };
    window.addEventListener('pointerdown', onWindowPointerDownCapture, true);
    return () => window.removeEventListener('pointerdown', onWindowPointerDownCapture, true);
  }, [editingClusterId, editor]);

  const zoom = doc.viewport.zoom;
  const singleSelectedFreeId =
    mapSelectedNodeId &&
    mapSelectedNodeIds.length === 1 &&
    isFreeRootNode(doc, mapSelectedNodeId) &&
    !mapEditingNodeId &&
    !editingClusterId &&
    !activeDrag
      ? mapSelectedNodeId
      : null;

  useEffect(() => {
    setShapeDropdownOpen(false);
  }, [singleSelectedFreeId]);

  useEffect(() => {
    if (!shapeDropdownOpen) return;
    const onPointerDownCapture = (ev: PointerEvent) => {
      if (ev.target instanceof Node && shapeDropdownRef.current?.contains(ev.target)) {
        return;
      }
      setShapeDropdownOpen(false);
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        setShapeDropdownOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDownCapture, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDownCapture, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [shapeDropdownOpen]);

  const selectedLeaflet = singleSelectedFreeId
    ? scene.leaflets.find((l) => l.note.id === singleSelectedFreeId)
    : undefined;
  const editingCluster = editingClusterId
    ? scene.clusters.find((c) => c.id === editingClusterId)
    : undefined;

  return (
    <div
      ref={hostRef}
      style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}
    >
      {selectedLeaflet &&
        (() => {
          const selectedNode = doc.nodes[selectedLeaflet.note.id];
          if (!selectedNode) return null;
          const isFreeNode = isFreeCanvasNode(selectedLeaflet.note);
          const isFrameless = isFramelessPresentationNode(selectedNode);
          const isLocked = Boolean(selectedNode.locked);
          const fontSize = selectedNode.style.fontSize ?? 13;
          const isBold = Boolean(selectedNode.style.bold);
          const isItalic = Boolean(selectedNode.style.italic);
          const currentBoxShape = resolveBoxShape(selectedNode.style.boxShape);
          const currentShapeMeta = getBoxShapeMeta(currentBoxShape);
          const triggerGeom = buildBoxShapeGeometry(currentBoxShape, 2.5, 2, 23, 14, 0);
          const barLeft = selectedLeaflet.x * zoom + doc.viewport.x;
          const barTop = (selectedLeaflet.y - selectedLeaflet.height / 2) * zoom + doc.viewport.y - 42;
          const openShapeUpward =
            typeof window !== 'undefined' && barTop > window.innerHeight - 250 && barTop > 290;

          return (
            <div
              className="floating-panel sticky-leaflet-mini-bar"
              style={{
                position: 'absolute',
                left: barLeft,
                top: barTop,
                transform: 'translate(-50%, -100%)',
                pointerEvents: 'auto',
                zIndex: shapeDropdownOpen ? 50 : 34,
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="sticky-leaflet-mini-bar-row">
                {isFreeNode ? (
                  <>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 650,
                        padding: '0 4px',
                        color: isDark ? '#cbd5e1' : '#334155',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Свободный узел
                    </span>
                    <div className="toolbar-divider" style={{ height: 15, margin: '0 2px' }} />
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 24, height: 24, padding: 0 }}
                      title="Добавить или изменить подпись (F2)"
                      onClick={() => editor.startEditing(selectedLeaflet.note.id)}
                    >
                      <Pencil size={13} />
                    </button>
                  </>
                ) : (
                  <>
                    {STICKY_TONES_ORDER.map((tone) => {
                      const active = (selectedLeaflet.note.colorTone ?? 'amber') === tone;
                      const swatchColor =
                        tone === 'auto'
                          ? (doc.nodes[selectedLeaflet.effectiveAnchorId]?.style.branchColor ??
                            '#0284c7')
                          : STICKY_TONE_SWATCHES[tone].strokeLight;
                      return (
                        <button
                          key={tone}
                          type="button"
                          aria-label={`Оттенок листка: ${tone}`}
                          title={tone === 'auto' ? 'В цвет ближайшей ветки' : `Стикер: ${tone}`}
                          onClick={() =>
                            setStickyLeafletTone(editor, [selectedLeaflet.note.id], tone)
                          }
                          style={{
                            width: 15,
                            height: 15,
                            borderRadius: '50%',
                            border: active
                              ? `2px solid ${isDark ? '#ffffff' : '#0f172a'}`
                              : '1px solid rgba(148,163,184,0.45)',
                            background: swatchColor,
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        />
                      );
                    })}
                    <div className="toolbar-divider" style={{ height: 15, margin: '0 2px' }} />
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 24, height: 24, padding: 0 }}
                      title="Следующий листок рядом в кластер (Tab)"
                      onClick={() => spawnAdjacentClusterLeaflet(editor, selectedLeaflet.note.id)}
                    >
                      <Plus size={13} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 24, height: 24, padding: 0 }}
                  title="Сделать новой центральной идеей карты"
                  onClick={() => editor.promoteFreeNodeToCentralIdea(selectedLeaflet.note.id)}
                >
                  <Sparkles size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 24, height: 24, padding: 0 }}
                  title={
                    isFreeNode
                      ? 'Клонировать свободный узел (или перетащите с Shift)'
                      : 'Клонировать листок рядом (или перетащите с Shift)'
                  }
                  onClick={() =>
                    moveOrCloneStickyLeaflets(editor, {
                      noteIds: [selectedLeaflet.note.id],
                      deltaX: 28,
                      deltaY: 28,
                      clone: true,
                    })
                  }
                >
                  <CopyPlus size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 24, height: 24, padding: 0 }}
                  title="Присоединить к ближайшему узлу (Shift+клик — оставить оригинал)"
                  onClick={(e) =>
                    crystallizeStickyLeafletsToBranch(editor, {
                      noteIds: [selectedLeaflet.note.id],
                      targetNodeId: selectedLeaflet.effectiveAnchorId,
                      clone: e.shiftKey,
                    })
                  }
                >
                  <GitBranchPlus size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 24, height: 24, padding: 0, color: '#ef4444' }}
                  title={isFreeNode ? 'Удалить свободный узел (Delete)' : 'Удалить листок (Delete)'}
                  onClick={() => deleteStickyLeaflets(editor, [selectedLeaflet.note.id])}
                >
                  <Trash2 size={13} />
                </button>
              </div>

              <div className="sticky-leaflet-mini-bar-divider" />

              <div
                className="sticky-leaflet-mini-bar-row sticky-leaflet-mini-bar-format-row"
                data-testid="sticky-mini-bar-format-row"
              >
                <div className="sticky-mini-font-group">
                  <button
                    type="button"
                    className="btn sticky-mini-step-btn"
                    aria-label="Уменьшить шрифт"
                    title="Уменьшить шрифт"
                    disabled={isLocked || fontSize <= 10}
                    onClick={() =>
                      editor.updateNodeStyle(selectedNode.id, { fontSize: fontSize - 2 })
                    }
                  >
                    −
                  </button>
                  <span className="sticky-mini-font-size" data-testid="sticky-mini-font-size">
                    {fontSize} px
                  </span>
                  <button
                    type="button"
                    className="btn sticky-mini-step-btn"
                    aria-label="Увеличить шрифт"
                    title="Увеличить шрифт"
                    disabled={isLocked || fontSize >= 64}
                    onClick={() =>
                      editor.updateNodeStyle(selectedNode.id, { fontSize: fontSize + 2 })
                    }
                  >
                    +
                  </button>
                  <button
                    type="button"
                    className={`icon-btn sticky-mini-icon-btn ${isBold ? 'active' : ''}`}
                    aria-label="Жирный"
                    aria-pressed={isBold}
                    title="Жирный (Cmd/Ctrl + B)"
                    disabled={isLocked}
                    onClick={() => editor.updateNodeStyle(selectedNode.id, { bold: !isBold })}
                  >
                    <Bold size={14} />
                  </button>
                  <button
                    type="button"
                    className={`icon-btn sticky-mini-icon-btn ${isItalic ? 'active' : ''}`}
                    aria-label="Курсив"
                    aria-pressed={isItalic}
                    title="Курсив (Cmd/Ctrl + I)"
                    disabled={isLocked}
                    onClick={() => editor.updateNodeStyle(selectedNode.id, { italic: !isItalic })}
                  >
                    <Italic size={14} />
                  </button>
                </div>

                <div className="toolbar-divider" style={{ height: 15, margin: '0 2px' }} />

                <div className="sticky-shape-dropdown-wrap" ref={shapeDropdownRef}>
                  <button
                    type="button"
                    className={`btn sticky-shape-trigger ${shapeDropdownOpen ? 'active' : ''}`}
                    aria-label="Фигура блока"
                    aria-haspopup="true"
                    aria-expanded={shapeDropdownOpen}
                    title={`Фигура блока: ${isFrameless ? 'Без рамки' : currentShapeMeta.label}`}
                    disabled={isLocked}
                    data-testid="sticky-mini-shape-trigger"
                    onClick={() => {
                      if (isLocked) return;
                      setShapeDropdownOpen((prev) => !prev);
                    }}
                  >
                    <svg
                      width="22"
                      height="14"
                      viewBox="0 0 28 18"
                      fill="none"
                      aria-hidden="true"
                      style={{ flexShrink: 0 }}
                    >
                      <path
                        d={triggerGeom.pathD}
                        fill={
                          !isFrameless
                            ? lightenHex(selectedNode.style.branchColor, 0.84)
                            : 'rgba(148, 163, 184, 0.14)'
                        }
                        stroke={!isFrameless ? selectedNode.style.branchColor : 'currentColor'}
                        strokeWidth="1.7"
                        strokeLinejoin={triggerGeom.strokeLinejoin}
                      />
                      {triggerGeom.detailPathD && (
                        <path
                          d={triggerGeom.detailPathD}
                          fill="none"
                          stroke={!isFrameless ? selectedNode.style.branchColor : 'currentColor'}
                          strokeWidth="1.2"
                          strokeLinejoin="round"
                          opacity="0.85"
                        />
                      )}
                    </svg>
                    <span>{isFrameless ? 'Фигура' : currentShapeMeta.label}</span>
                    <ChevronDown size={13} className="sticky-shape-chevron" />
                  </button>

                  {shapeDropdownOpen && !isLocked && (
                    <div
                      className={`floating-panel sticky-shape-popover ${
                        openShapeUpward ? 'dropdown-upward' : ''
                      }`}
                      role="group"
                      aria-label="Фигура блока"
                      data-testid="sticky-mini-shape-popover"
                    >
                      <div className="popover-section-caption" style={{ padding: '2px 2px 6px' }}>
                        Фигура блока
                      </div>
                      <div className="box-shape-grid">
                        {BOX_SHAPES.map((meta) => {
                          const isActive = !isFrameless && currentBoxShape === meta.id;
                          const previewGeom = buildBoxShapeGeometry(meta.id, 3, 2.5, 30, 17, 0);
                          return (
                            <button
                              key={meta.id}
                              type="button"
                              className={`box-shape-btn ${isActive ? 'active' : ''}`}
                              aria-pressed={isActive}
                              title={`${meta.label} — ${meta.purpose}`}
                              onClick={() => {
                                editor.setBoxShape(selectedNode.id, meta.id);
                                setShapeDropdownOpen(false);
                              }}
                            >
                              <svg
                                width="36"
                                height="22"
                                viewBox="0 0 36 22"
                                fill="none"
                                aria-hidden="true"
                              >
                                <path
                                  d={previewGeom.pathD}
                                  fill={
                                    isActive
                                      ? lightenHex(selectedNode.style.branchColor, 0.84)
                                      : 'rgba(148, 163, 184, 0.14)'
                                  }
                                  stroke={
                                    isActive ? selectedNode.style.branchColor : 'currentColor'
                                  }
                                  strokeWidth="1.7"
                                  strokeLinejoin={previewGeom.strokeLinejoin}
                                />
                                {previewGeom.detailPathD && (
                                  <path
                                    d={previewGeom.detailPathD}
                                    fill="none"
                                    stroke={
                                      isActive ? selectedNode.style.branchColor : 'currentColor'
                                    }
                                    strokeWidth="1.3"
                                    strokeLinejoin="round"
                                    opacity="0.8"
                                  />
                                )}
                              </svg>
                              <span>{meta.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

      {editingCluster &&
        (() => {
          const anchorPos = doc.nodes[editingCluster.anchorNodeId]?.geometry;
          const contour = computeOrganicClusterContour(editingCluster, anchorPos);
          const pt = contour?.headerAnchor ?? editingCluster.centroid;
          const screenX = pt.x * zoom + doc.viewport.x;
          const screenY = pt.y * zoom + doc.viewport.y;
          const stroke = adaptBranchColorForDark(editingCluster.anchorColor, isDark);

          return (
            <div
              ref={clusterOverlayRef}
              style={{
                position: 'absolute',
                left: screenX,
                top: screenY,
                transform: 'translate(-50%, -50%)',
                pointerEvents: 'auto',
                zIndex: 43,
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <input
                ref={clusterInputRef}
                type="text"
                aria-label="Название кластера заметок"
                value={draftClusterTitle}
                placeholder="Тема кластера…"
                onChange={(e) => {
                  const val = e.target.value;
                  draftClusterTitleRef.current = val;
                  setDraftClusterTitle(val);
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    clusterEditHandledRef.current = true;
                    setStickyClusterTitle(editor, editingCluster.id, draftClusterTitleRef.current);
                    stopEditingSticky();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    clusterEditHandledRef.current = true;
                    stopEditingSticky();
                  }
                }}
                onBlur={() => {
                  if (clusterEditHandledRef.current) return;
                  clusterEditHandledRef.current = true;
                  setStickyClusterTitle(editor, editingCluster.id, draftClusterTitleRef.current);
                  stopEditingSticky();
                }}
                style={{
                  width: 190,
                  height: 30,
                  padding: '0 11px',
                  borderRadius: 15,
                  border: `2px solid ${stroke}`,
                  background: isDark ? '#172033' : '#ffffff',
                  color: isDark ? '#e6edf7' : '#0f172a',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12.5,
                  fontWeight: 650,
                  textAlign: 'center',
                  outline: 'none',
                  boxShadow: '0 8px 22px rgba(15, 23, 42, 0.2)',
                }}
              />
            </div>
          );
        })()}
    </div>
  );
};
