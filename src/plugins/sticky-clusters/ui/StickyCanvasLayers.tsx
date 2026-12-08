// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import { CopyPlus, GitBranchPlus, Plus, Trash2 } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getNodeExitDirection } from '../../../core/geometry/bezier';
import {
  computeBoxDimensions,
  computeCentralDimensions,
  estimateTextWidth,
} from '../../../core/geometry/textLayout';
import {
  adaptBranchColorForDark,
  lightenHex,
  tintForTheme,
} from '../../../core/model/palettes';
import type { MapDocument, Point } from '../../../core/model/types';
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
  updateStickyLeafletText,
} from '../stickyActions';
import {
  STICKY_TONES_ORDER,
  STICKY_TONE_SWATCHES,
  type ResolvedLeaflet,
  type StickyDragPreview,
  type StickyLeaflet,
  type StickyTone,
  findDropTargetMapNodeId,
  resolveStickyScene,
} from '../stickyModel';
import {
  selectStickyNote,
  setActiveStickyDrag,
  setHoveredStickyCluster,
  setHoveredStickyNote,
  startEditingStickyClusterTitle,
  startEditingStickyNote,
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
  const sw = STICKY_TONE_SWATCHES[tone];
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

function buildDogEarCardPaths(w: number, h: number, fold = 13, r = 10): {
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
 * Автономная генерация SVG-слоёв и габаритов для экспорта в SVG / PNG / PDF и Fit-to-Screen.
 */
export function buildStickyStandaloneSvgLayer(
  doc: MapDocument,
  isDarkTheme: boolean,
): StandaloneSvgOverlayLayer | null {
  const scene = resolveStickyScene(doc, null);
  if (scene.leaflets.length === 0 && scene.collapsedBadges.length === 0) {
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
  const overlayParts: string[] = [];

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

  for (const lf of scene.leaflets) {
    includeBounds({
      minX: lf.x - lf.width / 2 - 8,
      minY: lf.y - lf.height / 2 - 8,
      maxX: lf.x + lf.width / 2 + 8,
      maxY: lf.y + lf.height / 2 + 8,
    });
    const anchorColor = doc.nodes[lf.effectiveAnchorId]?.style.branchColor ?? '#eab308';
    const pal = resolveLeafletCardPalette(lf.note, anchorColor, isDarkTheme);
    const { bodyPath, foldPath } = buildDogEarCardPaths(lf.width, lf.height);
    const tilt = lf.note.tiltDeg ?? 0;

    const totalTextH = lf.lines.length * lf.lineHeight;
    const startY = -totalTextH / 2 + lf.fontSize * 0.85;
    const textX = -lf.width / 2 + 13;
    const tspans = lf.lines
      .map(
        (ln, i) =>
          `<tspan x="${textX.toFixed(1)}" y="${(startY + i * lf.lineHeight).toFixed(1)}">${escapeXml(ln)}</tspan>`,
      )
      .join('');

    overlayParts.push(
      `<g transform="translate(${lf.x.toFixed(1)}, ${lf.y.toFixed(1)}) rotate(${tilt.toFixed(1)})"><path d="${bodyPath}" fill="${escapeXml(pal.fill)}" stroke="${escapeXml(pal.stroke)}" stroke-width="1.6" /><path d="${foldPath}" fill="${escapeXml(pal.fold)}" stroke="${escapeXml(pal.stroke)}" stroke-width="1.1" /><text text-anchor="start" font-family="Inter, sans-serif" font-size="${lf.fontSize}" font-weight="500" fill="${escapeXml(pal.text)}">${tspans}</text></g>`,
    );
  }

  const hasValidBounds = Number.isFinite(minX) && Number.isFinite(maxX);
  return {
    underlaySvg: underlayParts.length > 0 ? underlayParts.join('') : undefined,
    overlaySvg: overlayParts.length > 0 ? overlayParts.join('') : undefined,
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

function useLiveDragPreview(): StickyDragPreview | null {
  const activeDrag = useStore(stickyUiStore, (s) => s.activeDrag);
  return useMemo(() => {
    if (!activeDrag || !activeDrag.moved) return null;
    return {
      noteIds: activeDrag.noteIds,
      deltaX: activeDrag.currentWorld.x - activeDrag.startWorld.x,
      deltaY: activeDrag.currentWorld.y - activeDrag.startWorld.y,
      shiftClone: activeDrag.shiftClone,
      dropTargetNodeId: activeDrag.dropTargetNodeId,
    };
  }, [activeDrag]);
}

/**
 * Мировой SVG-слой ПОД ветками: рисует органические контуры кластеров, тонкие нити привязки
 * к якорной ветке при наведении и магнитный ореол целевого узла при превращении листка в ветку.
 */
export const StickyClustersUnderlay: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  zoom: number;
  spacePressed?: boolean;
}> = ({ doc, editor, isDark, zoom, spacePressed }) => {
  const dragPreview = useLiveDragPreview();
  const activeDrag = useStore(stickyUiStore, (s) => s.activeDrag);
  const hoveredClusterId = useStore(stickyUiStore, (s) => s.hoveredClusterId);
  const hoveredNoteId = useStore(stickyUiStore, (s) => s.hoveredNoteId);
  const selectedNoteId = useStore(stickyUiStore, (s) => s.selectedNoteId);

  const scene = useMemo(() => resolveStickyScene(doc, dragPreview), [doc, dragPreview]);
  const invZoom = 1 / Math.max(0.25, zoom);

  if (scene.clusters.length === 0 && !activeDrag && !hoveredNoteId && !selectedNoteId) {
    return null;
  }

  const dropTargetNode = activeDrag?.dropTargetNodeId
    ? doc.nodes[activeDrag.dropTargetNodeId]
    : undefined;

  const clusterMemberSet = new Set<string>();
  for (const c of scene.clusters) {
    for (const id of c.memberIds) clusterMemberSet.add(id);
  }

  // Одиночный листок под курсором или выбранный — показываем лёгкую нить к его якорной ветке
  const activeStandalone = scene.leaflets.find(
    (lf) =>
      !clusterMemberSet.has(lf.note.id) &&
      (lf.note.id === hoveredNoteId ||
        lf.note.id === selectedNoteId ||
        activeDrag?.noteIds.includes(lf.note.id)),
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
              id === hoveredNoteId ||
              id === selectedNoteId ||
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

        return (
          <g
            key={cluster.id}
            data-sticky-cluster={cluster.id}
            data-cluster-anchor={cluster.anchorNodeId}
            onPointerEnter={() => setHoveredStickyCluster(cluster.id)}
            onPointerLeave={() => {
              if (stickyUiStore.state.hoveredClusterId === cluster.id) {
                setHoveredStickyCluster(null);
              }
            }}
          >
            {/* Деликатная гравитационная нить к якорной ветке при наведении */}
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

            {/* Органическая контурная оболочка кластера */}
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
                Органический кластер ({cluster.members.length} листков) · Потяните контур для
                перемещения кластера (Shift — клон, на узел — в ветку, двойной клик — имя)
              </title>
            </path>

            {/* Компактная пилюля кластера на вершине контура */}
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
                    <text
                      x={0}
                      y={3.6}
                      textAnchor="middle"
                      fontSize={10.5}
                      pointerEvents="none"
                    >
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

      {/* Нить привязки одиночного листка при наведении */}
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

      {/* Магнитный ореол целевого узла карты при наведении перетаскиваемого листка/кластера */}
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
              const d = computeBoxDimensions(dropTargetNode);
              rx = d.width / 2 + 12;
              ry = d.height / 2 + 12;
            }
            const label = activeDrag.shiftClone
              ? `+ Клон → в ветку «${dropTargetNode.text.slice(0, 22)}»`
              : `🌿 В ветку «${dropTargetNode.text.slice(0, 24)}»`;
            const badgeW = Math.max(136, estimateTextWidth(label, 11.5, 'Inter', true) + 24);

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
                  <rect
                    x={-badgeW / 2}
                    y={-12}
                    width={badgeW}
                    height={24}
                    rx={12}
                    fill={color}
                  />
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

/**
 * Мировой SVG-слой ПОВЕРХ веток: рисует карточки заметок-листков, летящие Shift-клоны
 * и мини-бейджи скрытых листков возле свёрнутых веток.
 */
export const StickyLeafletsOverlay: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
  zoom: number;
  spacePressed?: boolean;
}> = ({ doc, editor, isDark, spacePressed }) => {
  const dragPreview = useLiveDragPreview();
  const activeDrag = useStore(stickyUiStore, (s) => s.activeDrag);
  const selectedNoteId = useStore(stickyUiStore, (s) => s.selectedNoteId);
  const editingNoteId = useStore(stickyUiStore, (s) => s.editingNoteId);
  const hoveredNoteId = useStore(stickyUiStore, (s) => s.hoveredNoteId);

  const scene = useMemo(() => resolveStickyScene(doc, dragPreview), [doc, dragPreview]);

  if (
    scene.leaflets.length === 0 &&
    scene.floatingClones.length === 0 &&
    scene.collapsedBadges.length === 0
  ) {
    return null;
  }

  const draggedSet = new Set(activeDrag?.moved ? activeDrag.noteIds : []);

  const renderCard = (lf: ResolvedLeaflet, isCloneGhost = false) => {
    const { note } = lf;
    const isEditing = !isCloneGhost && editingNoteId === note.id;
    const isSelected = !isCloneGhost && selectedNoteId === note.id;
    const isHovered = !isCloneGhost && hoveredNoteId === note.id;
    const isMovingThis =
      isCloneGhost || (!activeDrag?.shiftClone && draggedSet.has(note.id));
    const isConvertingPreview =
      isMovingThis && Boolean(activeDrag?.dropTargetNodeId);

    const anchorColor = doc.nodes[lf.effectiveAnchorId]?.style.branchColor ?? '#eab308';
    const pal = resolveLeafletCardPalette(note, anchorColor, isDark);
    const { bodyPath, foldPath } = buildDogEarCardPaths(lf.width, lf.height);
    const tilt = isMovingThis ? 0 : (note.tiltDeg ?? 0);
    const scale = isConvertingPreview ? 0.92 : isMovingThis ? 1.03 : 1;

    const totalTextH = lf.lines.length * lf.lineHeight;
    const startY = -totalTextH / 2 + lf.fontSize * 0.85;
    const textX = -lf.width / 2 + 13;

    return (
      <g
        key={isCloneGhost ? `clone-${note.id}` : note.id}
        data-sticky-id={isCloneGhost ? undefined : note.id}
        data-sticky-clone={isCloneGhost ? note.id : undefined}
        className="sticky-leaflet-card"
        transform={`translate(${lf.x.toFixed(1)}, ${lf.y.toFixed(1)}) rotate(${tilt.toFixed(1)}) scale(${scale})`}
        opacity={isEditing ? 0.25 : isConvertingPreview ? 0.84 : 1}
        style={{
          cursor: isCloneGhost ? 'copy' : isMovingThis ? 'grabbing' : 'grab',
          pointerEvents: isCloneGhost || spacePressed ? 'none' : undefined,
        }}
        onPointerEnter={() => {
          if (!isCloneGhost) setHoveredStickyNote(note.id);
        }}
        onPointerLeave={() => {
          if (!isCloneGhost && stickyUiStore.state.hoveredNoteId === note.id) {
            setHoveredStickyNote(null);
          }
        }}
        onPointerDown={(e) => {
          if (isCloneGhost || e.button !== 0 || spacePressed) return;
          e.stopPropagation();
          editor.stopEditing();
          editor.selectNode(null);
          selectStickyNote(note.id);

          const svgEl = e.currentTarget.ownerSVGElement;
          const startWorld = clientToWorldFromSvg(svgEl, doc, e.clientX, e.clientY);
          setActiveStickyDrag({
            kind: 'leaflet',
            primaryId: note.id,
            noteIds: [note.id],
            startClientX: e.clientX,
            startClientY: e.clientY,
            startWorld,
            currentWorld: startWorld,
            shiftClone: e.shiftKey,
            dropTargetNodeId: null,
            moved: false,
          });
        }}
        onDoubleClick={(e) => {
          if (isCloneGhost) return;
          e.stopPropagation();
          editor.stopEditing();
          startEditingStickyNote(note.id, false);
        }}
      >
        {/* Мягкая тень бумажного листка */}
        <path
          d={bodyPath}
          transform={isMovingThis ? 'translate(3, 6)' : 'translate(1.5, 3)'}
          fill="#0f172a"
          fillOpacity={isDark ? 0.42 : isMovingThis ? 0.18 : 0.1}
          pointerEvents="none"
        />

        {/* Подсветка выделения */}
        {(isSelected || isHovered) && !isMovingThis && (
          <path
            d={bodyPath}
            fill="none"
            stroke={isSelected ? '#38bdf8' : pal.stroke}
            strokeWidth={isSelected ? 4.5 : 3}
            opacity={isSelected ? 0.45 : 0.24}
            pointerEvents="none"
          />
        )}

        {/* Тело листка с загнутым уголком */}
        <path
          d={bodyPath}
          fill={pal.fill}
          stroke={isConvertingPreview ? '#10b981' : isSelected ? '#0284c7' : pal.stroke}
          strokeWidth={isSelected || isConvertingPreview ? 2.1 : 1.5}
          strokeLinejoin="round"
        />
        <path
          d={foldPath}
          fill={pal.fold}
          stroke={isSelected ? '#0284c7' : pal.stroke}
          strokeWidth={1.1}
          strokeLinejoin="round"
          pointerEvents="none"
        />

        {/* Текст короткой заметки */}
        <text
          textAnchor="start"
          fontFamily="Inter, sans-serif"
          fontSize={lf.fontSize}
          fontWeight={500}
          fill={pal.text}
          style={{ userSelect: 'none' }}
          pointerEvents="none"
        >
          {lf.lines.map((line, idx) => (
            <tspan key={idx} x={textX} y={startY + idx * lf.lineHeight}>
              {line || '\u00A0'}
            </tspan>
          ))}
        </text>

        {/* Бейдж клонирования при зажатом Shift */}
        {isCloneGhost && (
          <g transform={`translate(${(lf.width / 2 - 26).toFixed(1)}, ${(-lf.height / 2 - 10).toFixed(1)})`}>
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
        )}
      </g>
    );
  };

  return (
    <g className="sticky-leaflets-overlay">
      {/* Индикаторы скрытых листков рядом со свёрнутыми ветками */}
      {scene.collapsedBadges.map(({ hostNodeId, hiddenCount }) => {
        const host = doc.nodes[hostNodeId];
        if (!host) return null;
        const dir = getNodeExitDirection(doc, hostNodeId);
        const bx = host.geometry.x + dir * 42;
        const by = host.geometry.y;
        const stroke = adaptBranchColorForDark(host.style.branchColor, isDark);

        return (
          <g
            key={`collapsed-sticky-${hostNodeId}`}
            data-collapsed-sticky-host={hostNodeId}
            transform={`translate(${bx.toFixed(1)}, ${by.toFixed(1)})`}
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              editor.toggleCollapse(hostNodeId);
            }}
          >
            <rect
              x={-21}
              y={-11}
              width={42}
              height={22}
              rx={11}
              fill={isDark ? '#3b2f13' : '#fef9c3'}
              stroke={stroke}
              strokeWidth={1.8}
            />
            <text
              x={0}
              y={4}
              textAnchor="middle"
              fontFamily="Inter, sans-serif"
              fontSize={10.5}
              fontWeight={700}
              fill={isDark ? '#fef08a' : '#713f12'}
            >
              🗒 {hiddenCount}
            </text>
            <title>
              Рядом со свёрнутой веткой скрыто заметок-листков: {hiddenCount} (нажмите, чтобы
              развернуть)
            </title>
          </g>
        );
      })}

      {scene.leaflets.map((lf) => renderCard(lf, false))}
      {scene.floatingClones.map((cloneLf) => renderCard(cloneLf, true))}
    </g>
  );
};

/**
 * HTML HUD-слой поверх SVG: глобальное сопровождение перетаскивания (включая динамический Shift),
 * инлайн-редактор текста листка (с Tab для серийного создания следующего в кластере),
 * редактор названия кластера и компактная палитра выбранного листка.
 */
export const StickyHudOverlay: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  isDark: boolean;
}> = ({ doc, editor, isDark }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const clusterInputRef = useRef<HTMLInputElement | null>(null);

  const activeDrag = useStore(stickyUiStore, (s) => s.activeDrag);
  const selectedNoteId = useStore(stickyUiStore, (s) => s.selectedNoteId);
  const editingNoteId = useStore(stickyUiStore, (s) => s.editingNoteId);
  const editingNoteFresh = useStore(stickyUiStore, (s) => s.editingNoteFresh);
  const editingClusterId = useStore(stickyUiStore, (s) => s.editingClusterId);

  const [draftText, setDraftText] = useState('');
  const [draftClusterTitle, setDraftClusterTitle] = useState('');

  const scene = useMemo(() => resolveStickyScene(doc, null), [doc]);

  // Снимаем выделение с листка, если пользователь выбрал узел или связь самой карты
  const mapSelectedNodeId = useStore(editor.store, (s) => s.selectedNodeId);
  const mapEditingNodeId = useStore(editor.store, (s) => s.editingNodeId);
  useEffect(() => {
    if ((mapSelectedNodeId || mapEditingNodeId) && stickyUiStore.state.selectedNoteId) {
      selectStickyNote(null);
    }
  }, [mapSelectedNodeId, mapEditingNodeId]);

  // Обработка drag & drop листка / кластера + динамическое переключение клонирования клавишей Shift
  useEffect(() => {
    if (!activeDrag) return;

    const getCanvasSvg = (): SVGSVGElement | null => {
      const parent = hostRef.current?.parentElement;
      return parent?.querySelector('svg.canvas-stage') ?? document.querySelector('svg.canvas-stage');
    };

    const onPointerMove = (e: PointerEvent) => {
      const distScreen = Math.hypot(
        e.clientX - activeDrag.startClientX,
        e.clientY - activeDrag.startClientY,
      );
      if (!activeDrag.moved && distScreen < 3.5) {
        if (e.shiftKey !== activeDrag.shiftClone) {
          setActiveStickyDrag({ ...activeDrag, shiftClone: e.shiftKey });
        }
        return;
      }

      const curDoc = editor.store.state.doc;
      const svgEl = getCanvasSvg();
      const currentWorld = clientToWorldFromSvg(svgEl, curDoc, e.clientX, e.clientY);
      const dropTargetNodeId = findDropTargetMapNodeId(curDoc, currentWorld);

      setActiveStickyDrag({
        ...activeDrag,
        currentWorld,
        shiftClone: e.shiftKey,
        dropTargetNodeId,
        moved: true,
      });
    };

    const onPointerUp = (e: PointerEvent) => {
      const latest = stickyUiStore.state.activeDrag;
      setActiveStickyDrag(null);
      if (!latest || !latest.moved) return;

      const curDoc = editor.store.state.doc;
      const svgEl = getCanvasSvg();
      const endWorld = clientToWorldFromSvg(svgEl, curDoc, e.clientX, e.clientY);
      const finalShift = e.shiftKey;
      const dropTarget = findDropTargetMapNodeId(curDoc, endWorld);

      if (dropTarget) {
        crystallizeStickyLeafletsToBranch(editor, {
          noteIds: latest.noteIds,
          targetNodeId: dropTarget,
          clone: finalShift,
          clusterTitle: latest.clusterTitle,
        });
      } else {
        moveOrCloneStickyLeaflets(editor, {
          noteIds: latest.noteIds,
          deltaX: endWorld.x - latest.startWorld.x,
          deltaY: endWorld.y - latest.startWorld.y,
          clone: finalShift,
        });
      }
    };

    const onKeyChange = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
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

  // Клавиатурные сокращения для выбранного листка (Delete/Backspace, Enter, Tab)
  useEffect(() => {
    if (!selectedNoteId || editingNoteId || editingClusterId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) {
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteStickyLeaflets(editor, [selectedNoteId]);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        startEditingStickyNote(selectedNoteId, false);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        spawnAdjacentClusterLeaflet(editor, selectedNoteId);
      } else if (e.key === 'Escape') {
        selectStickyNote(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedNoteId, editingNoteId, editingClusterId, editor]);

  // Синхронизация текста при открытии инлайн-редактора листка
  useEffect(() => {
    if (!editingNoteId) return;
    const target = scene.leaflets.find((l) => l.note.id === editingNoteId);
    setDraftText(target?.note.text ?? '');
    const t = window.setTimeout(() => {
      textareaRef.current?.focus();
      textareaRef.current?.select();
    }, 0);
    return () => window.clearTimeout(t);
  }, [editingNoteId]);

  // Синхронизация имени кластера
  useEffect(() => {
    if (!editingClusterId) return;
    const cluster = scene.clusters.find((c) => c.id === editingClusterId);
    setDraftClusterTitle(cluster?.title ?? '');
    const t = window.setTimeout(() => {
      clusterInputRef.current?.focus();
      clusterInputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(t);
  }, [editingClusterId]);

  const zoom = doc.viewport.zoom;
  const editingLeaflet = editingNoteId
    ? scene.leaflets.find((l) => l.note.id === editingNoteId)
    : undefined;
  const selectedLeaflet =
    selectedNoteId && !editingNoteId && !activeDrag
      ? scene.leaflets.find((l) => l.note.id === selectedNoteId)
      : undefined;
  const editingCluster = editingClusterId
    ? scene.clusters.find((c) => c.id === editingClusterId)
    : undefined;

  const commitLeafletEdit = (andSpawnNext = false) => {
    if (!editingNoteId) return;
    const targetId = editingNoteId;
    const isFresh = editingNoteFresh;
    const trimmed = draftText.trim();
    if (!trimmed && isFresh && !andSpawnNext) {
      deleteStickyLeaflets(editor, [targetId]);
      return;
    }
    updateStickyLeafletText(editor, targetId, trimmed || 'Заметка', {
      deleteIfEmpty: isFresh && !andSpawnNext,
    });
    stopEditingSticky();
    if (andSpawnNext) {
      spawnAdjacentClusterLeaflet(editor, targetId);
    }
  };

  return (
    <div ref={hostRef} style={{ pointerEvents: 'none' }}>
      {/* Контекстная мини-панель выбранного листка */}
      {selectedLeaflet && (
        <div
          className="floating-panel sticky-leaflet-mini-bar"
          style={{
            position: 'absolute',
            left: selectedLeaflet.x * zoom + doc.viewport.x,
            top: (selectedLeaflet.y - selectedLeaflet.height / 2) * zoom + doc.viewport.y - 14,
            transform: 'translate(-50%, -100%)',
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            padding: '5px 8px',
            borderRadius: 12,
            pointerEvents: 'auto',
            zIndex: 34,
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {STICKY_TONES_ORDER.map((tone) => {
            const active = (selectedLeaflet.note.colorTone ?? 'amber') === tone;
            const swatchColor =
              tone === 'auto'
                ? (doc.nodes[selectedLeaflet.effectiveAnchorId]?.style.branchColor ?? '#0284c7')
                : STICKY_TONE_SWATCHES[tone].strokeLight;
            return (
              <button
                key={tone}
                type="button"
                aria-label={`Оттенок листка: ${tone}`}
                title={tone === 'auto' ? 'В цвет ближайшей ветки' : `Стикер: ${tone}`}
                onClick={() => setStickyLeafletTone(editor, [selectedLeaflet.note.id], tone)}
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
          <button
            type="button"
            className="icon-btn"
            style={{ width: 24, height: 24, padding: 0 }}
            title="Клонировать листок рядом (или перетащите с Shift)"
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
            title="Превратить в ветку ближайшего узла (Shift+клик — оставить оригинал в кластере)"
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
            title="Удалить листок (Delete)"
            onClick={() => deleteStickyLeaflets(editor, [selectedLeaflet.note.id])}
          >
            <Trash2 size={13} />
          </button>
        </div>
      )}

      {/* Инлайн-редактор текста листка */}
      {editingLeaflet &&
        (() => {
          const anchorColor =
            doc.nodes[editingLeaflet.effectiveAnchorId]?.style.branchColor ?? '#eab308';
          const pal = resolveLeafletCardPalette(editingLeaflet.note, anchorColor, isDark);
          const screenX = editingLeaflet.x * zoom + doc.viewport.x;
          const screenY = editingLeaflet.y * zoom + doc.viewport.y;
          const boxW = Math.max(176, Math.round(editingLeaflet.width * Math.max(0.95, Math.min(1.35, zoom))));

          return (
            <div
              className="sticky-inline-editor-overlay"
              style={{
                position: 'absolute',
                left: screenX,
                top: screenY,
                transform: 'translate(-50%, -50%)',
                pointerEvents: 'auto',
                zIndex: 42,
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <textarea
                ref={textareaRef}
                aria-label="Текст заметки-листка"
                value={draftText}
                placeholder="Короткая мысль…"
                rows={Math.min(5, Math.max(2, draftText.split('\n').length))}
                onChange={(e) => setDraftText(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    commitLeafletEdit(false);
                  } else if (e.key === 'Tab') {
                    e.preventDefault();
                    commitLeafletEdit(true);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    if (editingNoteFresh && !draftText.trim()) {
                      deleteStickyLeaflets(editor, [editingLeaflet.note.id]);
                    } else {
                      stopEditingSticky();
                    }
                  }
                }}
                onBlur={() => commitLeafletEdit(false)}
                style={{
                  width: boxW,
                  padding: '9px 12px',
                  borderRadius: 11,
                  border: `2px solid ${pal.stroke}`,
                  background: pal.fill,
                  color: pal.text,
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 13.5,
                  fontWeight: 500,
                  lineHeight: 1.35,
                  boxShadow: isDark
                    ? '0 14px 30px rgba(0, 0, 0, 0.52)'
                    : '0 10px 26px rgba(15, 23, 42, 0.18)',
                  outline: 'none',
                  resize: 'none',
                }}
              />
              <div
                style={{
                  marginTop: 4,
                  fontSize: 10.5,
                  fontWeight: 600,
                  textAlign: 'center',
                  color: isDark ? '#cbd5e1' : '#475569',
                  background: isDark ? 'rgba(15,23,42,0.82)' : 'rgba(255,255,255,0.88)',
                  padding: '2px 8px',
                  borderRadius: 8,
                  whiteSpace: 'nowrap',
                }}
              >
                Enter — готово · Tab — ещё листок рядом
              </div>
            </div>
          );
        })()}

      {/* Инлайн-редактор названия кластера */}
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
                onChange={(e) => setDraftClusterTitle(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    setStickyClusterTitle(editor, editingCluster.id, draftClusterTitle);
                    stopEditingSticky();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    stopEditingSticky();
                  }
                }}
                onBlur={() => {
                  setStickyClusterTitle(editor, editingCluster.id, draftClusterTitle);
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
