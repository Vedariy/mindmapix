// SPDX-License-Identifier: Apache-2.0

import { useStore } from '@tanstack/react-store';
import { ArrowUp, RotateCcw, RotateCw, Undo2 } from 'lucide-react';
import React from 'react';
import {
  getEffectiveNodeGrowthAngle,
  getNaturalNodeGrowthAngle,
  getOutwardGizmoAnchor,
  hasExplicitGrowthAngle,
  normalizeAngleRad,
} from '../../core/geometry/bezier';
import { estimateTextWidth } from '../../core/geometry/textLayout';
import {
  type GizmoClickModifiers,
  type GizmoIntentDescriptor,
  startGizmoPointerGesture,
} from '../../core/gizmo';
import type { MapDocument, MindNode } from '../../core/model/types';
import type {
  MindMapixPlugin,
  NodeGizmoOrbContext,
} from '../../core/plugins/types';
import type { EditorController } from '../../core/store/editorStore';
import {
  branchRotationStore,
  formatCanopyDirectionLabel,
  getBranchRotationPinnedNodeId,
  isBranchCanopyRotatable,
  resolveSnappedCanopyAngle,
  setBranchRotationSession,
  subscribeBranchRotationPinnedNode,
} from './rotationState';

const MIN_HUB_LEVER_SCREEN_PX = 10;

function executeCanopyRotationStep(
  ctx: NodeGizmoOrbContext,
  modifiers: GizmoClickModifiers,
): void {
  const { node, editor, closePopup } = ctx;
  closePopup();
  editor.selectNode(node.id);

  if (modifiers.altKey) {
    editor.resetSubtreeCanopyRotation(node.id);
    return;
  }

  const curDoc = editor.store.state.doc;
  const naturalAngleRad = getNaturalNodeGrowthAngle(curDoc, node.id);
  const curAngle = getEffectiveNodeGrowthAngle(curDoc, node.id);
  const stepDelta = modifiers.shiftKey ? -Math.PI / 4 : Math.PI / 4;
  const rawStep = normalizeAngleRad(curAngle + stepDelta);
  const snapped = resolveSnappedCanopyAngle(rawStep, naturalAngleRad, {
    shiftKey: true,
  });
  editor.rotateSubtreeCanopy(node.id, snapped.angleRad);
}

const recentRotationClickHistory = new Map<
  string,
  { atMs: number; pastLengthBeforeFirstClick: number }
>();

function runCanopyRotationClickWithDblClickGuard(
  ctx: NodeGizmoOrbContext,
  mods: Parameters<typeof executeCanopyRotationStep>[1],
): void {
  const now = Date.now();
  const prev = recentRotationClickHistory.get(ctx.node.id);
  if (!prev || now - prev.atMs > 400) {
    recentRotationClickHistory.set(ctx.node.id, {
      atMs: now,
      pastLengthBeforeFirstClick: ctx.editor.store.state.past.length,
    });
  } else {
    recentRotationClickHistory.set(ctx.node.id, {
      atMs: now,
      pastLengthBeforeFirstClick: prev.pastLengthBeforeFirstClick,
    });
  }
  executeCanopyRotationStep(ctx, mods);
}

function resetCanopyRotationFromDoubleClick(ctx: NodeGizmoOrbContext): void {
  const now = Date.now();
  const prev = recentRotationClickHistory.get(ctx.node.id);
  recentRotationClickHistory.delete(ctx.node.id);
  // Схлопываем промежуточные клики (+45°, +45°), предшествующие dblclick, чтобы сброс давал ровно 1 чистый шаг Undo
  if (prev && now - prev.atMs <= 450) {
    while (ctx.editor.store.state.past.length > prev.pastLengthBeforeFirstClick) {
      ctx.editor.undo();
    }
  }
  ctx.editor.resetSubtreeCanopyRotation(ctx.node.id);
}

function handleBranchRotationPointerDown(
  ctx: NodeGizmoOrbContext,
  e: React.PointerEvent<SVGGElement>,
): void {
  const { node, editor, clientToWorld, closePopup } = ctx;
  closePopup();
  editor.selectNode(node.id);

  const startDoc = editor.store.state.doc;
  const liveNode = startDoc.nodes[node.id];
  if (!isBranchCanopyRotatable(startDoc, liveNode)) return;

  const parent = liveNode!.parentId ? startDoc.nodes[liveNode!.parentId] : undefined;
  const naturalAngleRad = getNaturalNodeGrowthAngle(startDoc, node.id);
  const startGrowthAngleRad = getEffectiveNodeGrowthAngle(startDoc, node.id);
  const initialPivot = getOutwardGizmoAnchor(liveNode!, parent, ctx.direction);
  const initialWorld = clientToWorld(e.clientX, e.clientY);
  let pointerZeroAngle = Math.atan2(
    initialWorld.y - initialPivot.y,
    initialWorld.x - initialPivot.x,
  );
  let lastRawGrowthAngle = startGrowthAngleRad;

  startGizmoPointerGesture({
    event: e,
    editor,
    clientToWorld,
    transactionLabel: 'Поворот кроны ветки',
    onImmediateModifierClick: (mods) => {
      if (mods.altKey) {
        recentRotationClickHistory.delete(node.id);
        editor.resetSubtreeCanopyRotation(node.id);
        return true;
      }
      return false;
    },
    onClick: (mods) => {
      runCanopyRotationClickWithDblClickGuard(ctx, mods);
    },
    onDragStart: (startPayload) => {
      if (
        Math.hypot(
          startPayload.worldPoint.x - initialPivot.x,
          startPayload.worldPoint.y - initialPivot.y,
        ) *
          editor.store.state.doc.viewport.zoom >=
        4
      ) {
        pointerZeroAngle = Math.atan2(
          startPayload.worldPoint.y - initialPivot.y,
          startPayload.worldPoint.x - initialPivot.x,
        );
      }
    },
    onDragMove: (payload) => {
      const curDoc = editor.store.state.doc;
      const curNode = curDoc.nodes[node.id];
      if (!curNode) return;
      const curParent = curNode.parentId ? curDoc.nodes[curNode.parentId] : undefined;
      const curPivot = getOutwardGizmoAnchor(curNode, curParent, ctx.direction);
      const dxWorld = payload.worldPoint.x - curPivot.x;
      const dyWorld = payload.worldPoint.y - curPivot.y;
      const distScreenPx = Math.hypot(dxWorld, dyWorld) * curDoc.viewport.zoom;

      if (distScreenPx >= MIN_HUB_LEVER_SCREEN_PX) {
        const curPointerAngle = Math.atan2(dyWorld, dxWorld);
        const pointerDelta = normalizeAngleRad(curPointerAngle - pointerZeroAngle);
        lastRawGrowthAngle = normalizeAngleRad(startGrowthAngleRad + pointerDelta);
      }

      const snappedResult = resolveSnappedCanopyAngle(
        lastRawGrowthAngle,
        naturalAngleRad,
        {
          shiftKey: payload.shiftKey,
          freeKey: payload.altKey || payload.metaKey,
        },
      );

      editor.rotateSubtreeCanopy(node.id, snappedResult.angleRad, {
        inTransaction: true,
      });

      const updatedDoc = editor.store.state.doc;
      const updatedNode = updatedDoc.nodes[node.id];
      const updatedParent = updatedNode?.parentId
        ? updatedDoc.nodes[updatedNode.parentId]
        : undefined;
      const updatedPivot = updatedNode
        ? getOutwardGizmoAnchor(updatedNode, updatedParent, ctx.direction)
        : curPivot;

      setBranchRotationSession({
        nodeId: node.id,
        pivotWorld: updatedPivot,
        naturalAngleRad,
        startGrowthAngleRad,
        currentGrowthAngleRad: snappedResult.angleRad,
        rawGrowthAngleRad: lastRawGrowthAngle,
        cursorWorld: payload.worldPoint,
        snapped: snappedResult.snapped,
        snapKind: snappedResult.snapKind,
        moved: true,
      });
    },
    onDragEnd: () => {
      setBranchRotationSession(null);
    },
    onDragCancel: () => {
      setBranchRotationSession(null);
    },
  });
}

function renderBranchRotationGlyph(): React.ReactNode {
  return (
    <g pointerEvents="none">
      <path
        d="M -1.1 -5.5 A 5.5 5.5 0 1 1 -5.3 1.4"
        fill="none"
        stroke="#ffffff"
        strokeWidth={2.05}
        strokeLinecap="round"
      />
      <path
        d="M 1.4 -7.7 L -2.3 -5.4 L 1.1 -3.0"
        fill="none"
        stroke="#ffffff"
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}

function resolveBranchRotationIntent(
  ctx: NodeGizmoOrbContext,
): Omit<GizmoIntentDescriptor, 'id' | 'reservedCore'> {
  const activeSession = branchRotationStore.state.activeSession;
  const isDraggingThis = Boolean(activeSession?.nodeId === ctx.node.id && activeSession.moved);
  const isCustomRotated = hasExplicitGrowthAngle(ctx.node.geometry.growthAngle);
  const naturalRad = getNaturalNodeGrowthAngle(ctx.doc, ctx.node.id);
  const currentInfo = formatCanopyDirectionLabel(ctx.growthAngleRad, naturalRad);

  return {
    label: `↺ Крона (${currentInfo.arrow} ${currentInfo.shortName})`,
    tooltip: `Вращение кроны под-веток (${currentInfo.arrow} ${currentInfo.shortName}${
      currentInfo.isNatural ? ', по умолчанию' : ''
    })\n• Потяните по кругу — плавный поворот с магнитным компасом\n• Клик — шаг +45° (Shift+Клик — −45°)\n• Alt+Клик или двойной клик — сбросить поворот`,
    interactionKind: 'click-and-drag',
    preferredSlot: 'inner-upper',
    priority: 40,
    tone: 'teal',
    cursor: isDraggingThis ? 'grabbing' : 'grab',
    radius: 10.8,
    hitRadius: 14,
    active: isCustomRotated,
    highlighted: isDraggingThis,
    pluginId: 'branch-rotation',
    dataAttributes: {
      'data-canopy-rotated': isCustomRotated ? 'true' : 'false',
    },
    onExecute: (c, mods) => executeCanopyRotationStep(c, mods),
    onPointerDown: (c, e) => handleBranchRotationPointerDown(c, e),
    onDoubleClick: (c, e) => {
      e.preventDefault();
      resetCanopyRotationFromDoubleClick(c);
    },
    renderGlyph: () => renderBranchRotationGlyph(),
  };
}

function buildSectorArcPath(
  cx: number,
  cy: number,
  radius: number,
  startRad: number,
  endRad: number,
): string | null {
  const delta = normalizeAngleRad(endRad - startRad);
  if (Math.abs(delta) < 0.02) return null;
  const x0 = cx + Math.cos(startRad) * radius;
  const y0 = cy + Math.sin(startRad) * radius;
  const x1 = cx + Math.cos(endRad) * radius;
  const y1 = cy + Math.sin(endRad) * radius;
  const sweepFlag = delta >= 0 ? 1 : 0;
  const largeArcFlag = Math.abs(delta) > Math.PI ? 1 : 0;
  const f = (n: number) => n.toFixed(2);
  return `M ${f(cx)} ${f(cy)} L ${f(x0)} ${f(y0)} A ${f(radius)} ${f(radius)} 0 ${largeArcFlag} ${sweepFlag} ${f(x1)} ${f(y1)} Z`;
}

const BranchRotationCompassWorldOverlay: React.FC<{
  zoom: number;
  isDark: boolean;
}> = ({ zoom, isDark }) => {
  const session = useStore(branchRotationStore, (s) => s.activeSession);
  if (!session || !session.moved) return null;

  const invZoom = 1 / Math.max(0.2, zoom);
  const {
    pivotWorld,
    naturalAngleRad,
    startGrowthAngleRad,
    currentGrowthAngleRad,
    cursorWorld,
    snapped,
  } = session;
  const ringR = 66 * invZoom;
  const rayLen = 84 * invZoom;
  const startRayLen = 62 * invZoom;

  const ux = Math.cos(currentGrowthAngleRad);
  const uy = Math.sin(currentGrowthAngleRad);
  const sx = Math.cos(startGrowthAngleRad);
  const sy = Math.sin(startGrowthAngleRad);
  const nx = Math.cos(naturalAngleRad);
  const ny = Math.sin(naturalAngleRad);

  const sectorD = buildSectorArcPath(
    pivotWorld.x,
    pivotWorld.y,
    ringR,
    startGrowthAngleRad,
    currentGrowthAngleRad,
  );

  const labelInfo = formatCanopyDirectionLabel(currentGrowthAngleRad, naturalAngleRad);
  const deltaDeg = Math.round(
    (normalizeAngleRad(currentGrowthAngleRad - startGrowthAngleRad) * 180) / Math.PI,
  );
  const deltaPrefix = deltaDeg > 0 ? '+' : deltaDeg < 0 ? '−' : '';
  const deltaStr = deltaDeg === 0 ? '0°' : `${deltaPrefix}${Math.abs(deltaDeg)}°`;
  const mainTitle =
    labelInfo.shortName === labelInfo.degText
      ? `${labelInfo.arrow} ${labelInfo.degText}  (Δ ${deltaStr})`
      : `${labelInfo.arrow} ${labelInfo.shortName} · ${labelInfo.degText}`;
  const subHint = labelInfo.isNatural
    ? 'Исходное направление · Отпустите для фиксации'
    : 'Shift: 15° · Alt: свободно · Esc: отмена';

  const mainW = estimateTextWidth(mainTitle, 12, 'Inter', true) + 28;
  const subW = estimateTextWidth(subHint, 10, 'Inter', false) + 26;
  const badgeW = Math.max(176, Math.ceil(Math.max(mainW, subW))) * invZoom;
  const badgeH = 40 * invZoom;
  // Размещаем инфо-капсулу со стороны, свободной от луча направления
  const badgeOffsetY = uy < -0.25 ? ringR + 30 * invZoom : -(ringR + 34 * invZoom);

  const accent = labelInfo.isNatural ? '#10b981' : snapped ? '#06b6d4' : '#38bdf8';

  const ticks: React.ReactNode[] = [];
  for (let deg = -165; deg <= 180; deg += 15) {
    const rad = (deg * Math.PI) / 180;
    const isCardinal = deg % 90 === 0;
    const isDiag = !isCardinal && deg % 45 === 0;
    const inner = ringR - (isCardinal ? 9 : isDiag ? 6.5 : 3.8) * invZoom;
    const outer = ringR + (isCardinal ? 3 : 0) * invZoom;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    ticks.push(
      <line
        key={deg}
        x1={pivotWorld.x + cos * inner}
        y1={pivotWorld.y + sin * inner}
        x2={pivotWorld.x + cos * outer}
        y2={pivotWorld.y + sin * outer}
        stroke={
          isCardinal
            ? accent
            : isDark
              ? 'rgba(226, 232, 240, 0.52)'
              : 'rgba(15, 23, 42, 0.42)'
        }
        strokeWidth={(isCardinal ? 2 : isDiag ? 1.4 : 0.95) * invZoom}
        strokeLinecap="round"
      />,
    );
  }

  const tipX = pivotWorld.x + ux * rayLen;
  const tipY = pivotWorld.y + uy * rayLen;
  const arrowSize = 7.5 * invZoom;
  const perpX = -uy;
  const perpY = ux;
  const arrowHeadD = `M ${(tipX - ux * arrowSize + perpX * arrowSize * 0.62).toFixed(2)} ${(
    tipY -
    uy * arrowSize +
    perpY * arrowSize * 0.62
  ).toFixed(2)} L ${tipX.toFixed(2)} ${tipY.toFixed(2)} L ${(
    tipX -
    ux * arrowSize -
    perpX * arrowSize * 0.62
  ).toFixed(2)} ${(tipY - uy * arrowSize - perpY * arrowSize * 0.62).toFixed(2)}`;

  return (
    <g
      className="branch-rotation-compass-hud"
      data-testid="branch-rotation-compass-hud"
      pointerEvents="none"
    >
      {/* Закрашенный сектор угла поворота */}
      {sectorD && <path d={sectorD} fill={accent} fillOpacity={isDark ? 0.16 : 0.13} />}

      {/* Кольцо транспортира-компаса */}
      <circle
        cx={pivotWorld.x}
        cy={pivotWorld.y}
        r={ringR}
        fill={isDark ? 'rgba(15, 23, 42, 0.34)' : 'rgba(255, 255, 255, 0.48)'}
        stroke={accent}
        strokeOpacity={0.62}
        strokeWidth={1.6 * invZoom}
      />

      {ticks}

      {/* Маркер естественной горизонтали ветки */}
      <circle
        cx={pivotWorld.x + nx * ringR}
        cy={pivotWorld.y + ny * ringR}
        r={3.6 * invZoom}
        fill="#10b981"
        stroke={isDark ? '#0f172a' : '#ffffff'}
        strokeWidth={1.2 * invZoom}
      />

      {/* Исходный луч до начала перетаскивания */}
      <line
        x1={pivotWorld.x}
        y1={pivotWorld.y}
        x2={pivotWorld.x + sx * startRayLen}
        y2={pivotWorld.y + sy * startRayLen}
        stroke={isDark ? 'rgba(148, 163, 184, 0.7)' : 'rgba(71, 85, 105, 0.6)'}
        strokeWidth={1.5 * invZoom}
        strokeDasharray={`${4 * invZoom} ${3 * invZoom}`}
      />

      {/* Рычаг к курсору пользователя (чем дальше от центра — тем выше точность) */}
      <line
        x1={pivotWorld.x}
        y1={pivotWorld.y}
        x2={cursorWorld.x}
        y2={cursorWorld.y}
        stroke={accent}
        strokeOpacity={0.38}
        strokeWidth={1.2 * invZoom}
        strokeDasharray={`${3 * invZoom} ${3 * invZoom}`}
      />

      {/* Активный вектор направления роста кроны со стрелкой */}
      <line
        x1={pivotWorld.x}
        y1={pivotWorld.y}
        x2={tipX}
        y2={tipY}
        stroke={accent}
        strokeWidth={2.6 * invZoom}
        strokeLinecap="round"
      />
      <path
        d={arrowHeadD}
        fill="none"
        stroke={accent}
        strokeWidth={2.5 * invZoom}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={pivotWorld.x}
        cy={pivotWorld.y}
        r={4.2 * invZoom}
        fill={accent}
        stroke="#ffffff"
        strokeWidth={1.4 * invZoom}
      />

      {/* Информационная капсула угла и подсказок модификаторов */}
      <g transform={`translate(${pivotWorld.x.toFixed(2)}, ${(pivotWorld.y + badgeOffsetY).toFixed(2)})`}>
        <rect
          x={-badgeW / 2}
          y={-badgeH / 2}
          width={badgeW}
          height={badgeH}
          rx={11 * invZoom}
          fill={isDark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(15, 23, 42, 0.9)'}
          stroke={accent}
          strokeWidth={1.4 * invZoom}
        />
        <text
          x={0}
          y={-3.5 * invZoom}
          textAnchor="middle"
          fontFamily="Inter, sans-serif"
          fontSize={12 * invZoom}
          fontWeight={700}
          fill="#f8fafc"
        >
          {mainTitle}
        </text>
        <text
          x={0}
          y={11.5 * invZoom}
          textAnchor="middle"
          fontFamily="Inter, sans-serif"
          fontSize={9.6 * invZoom}
          fontWeight={500}
          fill="#94a3b8"
        >
          {subHint}
        </text>
      </g>
    </g>
  );
};

const BranchRotationPopupStrip: React.FC<{
  doc: MapDocument;
  node: MindNode;
  editor: EditorController;
  isDark: boolean;
}> = ({ doc, node, editor, isDark }) => {
  if (!isBranchCanopyRotatable(doc, node, { allowCollapsedIfRotated: true })) {
    return null;
  }

  const naturalRad = getNaturalNodeGrowthAngle(doc, node.id);
  const currentRad = getEffectiveNodeGrowthAngle(doc, node.id);
  const isCustom = hasExplicitGrowthAngle(node.geometry.growthAngle);
  const info = formatCanopyDirectionLabel(currentRad, naturalRad);

  const btnStyle: React.CSSProperties = {
    height: 25,
    padding: '0 7px',
    borderRadius: 7,
    border: `1px solid ${isDark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(148, 163, 184, 0.34)'}`,
    background: isDark ? 'rgba(30, 41, 59, 0.75)' : 'rgba(241, 245, 249, 0.9)',
    color: isDark ? '#e2e8f0' : '#1e293b',
    fontSize: 11.5,
    fontWeight: 600,
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: 3,
  };

  return (
    <div
      data-testid="branch-rotation-popup-strip"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        paddingTop: 6,
        marginTop: 4,
        borderTop: `1px solid ${isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(148, 163, 184, 0.22)'}`,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11,
          color: isDark ? '#94a3b8' : '#64748b',
          fontWeight: 600,
        }}
      >
        <span>Направление кроны</span>
        <span style={{ color: isCustom ? '#06b6d4' : undefined }}>
          {info.arrow} {info.shortName}
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
        <button
          type="button"
          style={btnStyle}
          title="Повернуть крону на −45° против часовой стрелки"
          onClick={() =>
            editor.rotateSubtreeCanopy(node.id, normalizeAngleRad(currentRad - Math.PI / 4))
          }
        >
          ↺ −45°
        </button>
        <button
          type="button"
          style={btnStyle}
          title="Направить крону вертикально вверх (−90°)"
          onClick={() => editor.rotateSubtreeCanopy(node.id, -Math.PI / 2)}
        >
          ↑ Вверх
        </button>
        <button
          type="button"
          style={btnStyle}
          title="Направить крону вертикально вниз (+90°)"
          onClick={() => editor.rotateSubtreeCanopy(node.id, Math.PI / 2)}
        >
          ↓ Вниз
        </button>
        <button
          type="button"
          style={btnStyle}
          title="Повернуть крону на +45° по часовой стрелке"
          onClick={() =>
            editor.rotateSubtreeCanopy(node.id, normalizeAngleRad(currentRad + Math.PI / 4))
          }
        >
          ↻ +45°
        </button>
        {isCustom && (
          <button
            type="button"
            style={{
              ...btnStyle,
              borderColor: 'rgba(6, 182, 212, 0.45)',
              color: isDark ? '#67e8f9' : '#0e7490',
            }}
            title="Сбросить поворот кроны в естественную горизонталь"
            onClick={() => editor.resetSubtreeCanopyRotation(node.id)}
          >
            Сброс
          </button>
        )}
      </div>
    </div>
  );
};

function findRotatableSelectedNodes(doc: MapDocument, selectedNodeIds: string[]): MindNode[] {
  return selectedNodeIds
    .map((id) => doc.nodes[id])
    .filter((n): n is MindNode => isBranchCanopyRotatable(doc, n));
}

export const branchRotationPlugin: MindMapixPlugin = {
  id: 'branch-rotation',
  name: 'Вращение кроны веток (2D Canopy Rotation)',
  version: '1.0.0',
  license: 'Apache-2.0',
  description:
    'Интерактивный поворот дочерней кроны под-веток в любом 2D-направлении (вверх, вниз, по диагонали) для компактной укладки больших карт без потери органической геометрии.',
  enabledByDefault: true,

  nodeGizmos: [
    {
      id: 'branch-rotation-orb',
      label: 'Вращение кроны ветки',
      priority: 40,
      preferredSlot: 'inner-upper',
      hitRadius: 14,
      isApplicable: ({ doc, node, profile }) =>
        profile === 'classic-branch' && isBranchCanopyRotatable(doc, node),
      subscribePinnedNodeId: subscribeBranchRotationPinnedNode,
      getPinnedNodeId: getBranchRotationPinnedNodeId,
      resolveIntent: (ctx) => resolveBranchRotationIntent(ctx),
    },
  ],

  canvasOverlays: [
    {
      id: 'branch-rotation-compass-overlay',
      renderWorldOverlay: ({ zoom, isDark }) =>
        React.createElement(BranchRotationCompassWorldOverlay, { zoom, isDark }),
    },
  ],

  inspectorSections: [
    {
      id: 'branch-rotation-popup-controls',
      renderNodePopupStrip: ({ doc, node, editor, isDark }) =>
        React.createElement(BranchRotationPopupStrip, { doc, node, editor, isDark }),
    },
  ],

  quickActions: [
    {
      id: 'branch-canopy-rotate-cw',
      label: 'Повернуть крону +45°',
      category: 'Раскладка и структура',
      whenHint: 'Появляется при выборе развёрнутой ветки с дочерними под-ветками',
      renderIcon: () => React.createElement(RotateCw, { size: 16, color: '#0891b2' }),
      isApplicable: (doc, selectedNodeIds) =>
        findRotatableSelectedNodes(doc, selectedNodeIds).length > 0,
      run: ({ doc, editor, selectedNodeIds }) => {
        const targets = findRotatableSelectedNodes(doc, selectedNodeIds);
        if (targets.length === 0) return;
        editor.beginTransaction('Поворот кроны ветки (+45°)');
        for (const t of targets) {
          const cur = getEffectiveNodeGrowthAngle(editor.store.state.doc, t.id);
          editor.rotateSubtreeCanopy(t.id, normalizeAngleRad(cur + Math.PI / 4), {
            inTransaction: true,
          });
        }
        editor.commitTransaction('Поворот кроны ветки (+45°)');
      },
    },
    {
      id: 'branch-canopy-rotate-ccw',
      label: 'Повернуть крону −45°',
      category: 'Раскладка и структура',
      whenHint: 'Появляется при выборе развёрнутой ветки с дочерними под-ветками',
      renderIcon: () => React.createElement(RotateCcw, { size: 16, color: '#0891b2' }),
      isApplicable: (doc, selectedNodeIds) =>
        findRotatableSelectedNodes(doc, selectedNodeIds).length > 0,
      run: ({ doc, editor, selectedNodeIds }) => {
        const targets = findRotatableSelectedNodes(doc, selectedNodeIds);
        if (targets.length === 0) return;
        editor.beginTransaction('Поворот кроны ветки (−45°)');
        for (const t of targets) {
          const cur = getEffectiveNodeGrowthAngle(editor.store.state.doc, t.id);
          editor.rotateSubtreeCanopy(t.id, normalizeAngleRad(cur - Math.PI / 4), {
            inTransaction: true,
          });
        }
        editor.commitTransaction('Поворот кроны ветки (−45°)');
      },
    },
    {
      id: 'branch-canopy-rotate-up',
      label: 'Направить крону вверх ↑',
      category: 'Раскладка и структура',
      whenHint: 'Появляется при выборе развёрнутой ветки с дочерними под-ветками',
      renderIcon: () => React.createElement(ArrowUp, { size: 16, color: '#0891b2' }),
      isActive: (doc, selectedNodeIds = []) => {
        const targets = findRotatableSelectedNodes(doc, selectedNodeIds);
        return (
          targets.length > 0 &&
          targets.every(
            (t) =>
              Math.abs(normalizeAngleRad(getEffectiveNodeGrowthAngle(doc, t.id) + Math.PI / 2)) <=
              0.04,
          )
        );
      },
      isApplicable: (doc, selectedNodeIds) =>
        findRotatableSelectedNodes(doc, selectedNodeIds).length > 0,
      run: ({ doc, editor, selectedNodeIds }) => {
        const targets = findRotatableSelectedNodes(doc, selectedNodeIds);
        if (targets.length === 0) return;
        editor.beginTransaction('Крона ветки вверх');
        for (const t of targets) {
          editor.rotateSubtreeCanopy(t.id, -Math.PI / 2, { inTransaction: true });
        }
        editor.commitTransaction('Крона ветки вверх');
      },
    },
    {
      id: 'branch-canopy-rotate-reset',
      label: 'Сбросить поворот кроны',
      category: 'Раскладка и структура',
      whenHint: 'Появляется только у веток с уже повёрнутой кроной',
      renderIcon: () => React.createElement(Undo2, { size: 16, color: '#14b8a6' }),
      isApplicable: (doc, selectedNodeIds) =>
        selectedNodeIds.some((id) => {
          const n = doc.nodes[id];
          return (
            isBranchCanopyRotatable(doc, n, { allowCollapsedIfRotated: true }) &&
            hasExplicitGrowthAngle(n?.geometry.growthAngle)
          );
        }),
      run: ({ doc, editor, selectedNodeIds }) => {
        const targets = selectedNodeIds
          .map((id) => doc.nodes[id])
          .filter(
            (n): n is MindNode =>
              isBranchCanopyRotatable(doc, n, { allowCollapsedIfRotated: true }) &&
              hasExplicitGrowthAngle(n?.geometry.growthAngle),
          );
        if (targets.length === 0) return;
        editor.beginTransaction('Сброс поворота кроны ветки');
        for (const t of targets) {
          editor.resetSubtreeCanopyRotation(t.id, { inTransaction: true });
        }
        editor.commitTransaction('Сброс поворота кроны ветки');
      },
    },
  ],
};
