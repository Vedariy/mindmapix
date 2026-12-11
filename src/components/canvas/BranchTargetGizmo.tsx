import React, { useEffect, useRef, useState } from 'react';
import type { Point } from '../../core/model/types';

interface BranchTargetGizmoProps {
  nodeId?: string;
  anchor: Point;
  zoom: number;
  controlScale?: number;
  direction: 1 | -1;
  popupOpen: boolean;
  locked?: boolean;
  hasChildren?: boolean;
  collapsed?: boolean;
  hiddenCount?: number;
  onHoverChange?: (hovered: boolean) => void;
  onStartMoveNode: (e: React.PointerEvent<SVGGElement>) => void;
  onStartCreateDrag: (
    kind: 'organic' | 'box',
    e: React.PointerEvent<SVGGElement>,
  ) => void;
  onTogglePopup: () => void;
  onToggleFold?: (recursive: boolean) => void;
}

export const BranchTargetGizmo: React.FC<BranchTargetGizmoProps> = ({
  nodeId,
  anchor,
  zoom,
  controlScale = 1.25,
  direction,
  popupOpen,
  locked = false,
  hasChildren = false,
  collapsed = false,
  hiddenCount = 0,
  onHoverChange,
  onStartMoveNode,
  onStartCreateDrag,
  onTogglePopup,
  onToggleFold,
}) => {
  const [dotsHovered, setDotsHovered] = useState(false);
  const [foldHovered, setFoldHovered] = useState(false);
  const isPointerInsideRef = useRef(false);
  const onHoverChangeRef = useRef(onHoverChange);
  onHoverChangeRef.current = onHoverChange;

  useEffect(() => {
    return () => {
      if (isPointerInsideRef.current) {
        isPointerInsideRef.current = false;
        onHoverChangeRef.current?.(false);
      }
    };
  }, []);

  const invScale = (1 / Math.max(0.2, zoom)) * controlScale;

  // Слегка выносим центр синего круга наружу от кончика ветки/грани блока
  const hubX = anchor.x + direction * 6 * invScale;
  const hubY = anchor.y;

  const organicOrbX = direction * 22;
  const organicOrbY = -10.5;
  const boxOrbX = direction * 22;
  const boxOrbY = 13.5;
  const dotsOrbX = 0;
  const dotsOrbY = -24.5;

  // Невидимый коридор наведения (hover hit-bridge): перекрывает границу самого узла (-6 * direction)
  // и объединяет все 4–5 кнопок пульта без мёртвых зазоров при диагональном движении курсора
  const bridgeX = direction === 1 ? -18 : -38;
  const bridgeY = -39;
  const bridgeW = 56;
  const bridgeH = hasChildren && onToggleFold ? 78 : 68;

  return (
    <g
      className="branch-target-gizmo"
      data-gizmo-node-id={nodeId}
      transform={`translate(${hubX}, ${hubY}) scale(${invScale})`}
      onPointerEnter={() => {
        isPointerInsideRef.current = true;
        onHoverChange?.(true);
      }}
      onPointerLeave={() => {
        isPointerInsideRef.current = false;
        onHoverChange?.(false);
      }}
    >
      {/* Прозрачная подушка-мостик между узлом и кнопками пульта */}
      <rect
        data-gizmo-hover-bridge="true"
        x={bridgeX}
        y={bridgeY}
        width={bridgeW}
        height={bridgeH}
        rx={22}
        fill="transparent"
      />
      <defs>
        <linearGradient id="bt-blue-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#0284c7" />
        </linearGradient>
        <linearGradient id="bt-grey-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#cbd5e1" />
          <stop offset="100%" stopColor="#94a3b8" />
        </linearGradient>
        <linearGradient id="bt-red-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fb7185" />
          <stop offset="35%" stopColor="#f97316" />
          <stop offset="100%" stopColor="#dc2626" />
        </linearGradient>
        <linearGradient id="bt-yellow-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fde047" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
      </defs>

      {/* 1. Серый круг «•••» — открытие контекстного меню дополнительных инструментов */}
      <g
        className="bt-orb bt-orb-menu"
        transform={`translate(${dotsOrbX}, ${dotsOrbY})`}
        style={{ cursor: 'pointer' }}
        onPointerEnter={() => setDotsHovered(true)}
        onPointerLeave={() => setDotsHovered(false)}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onTogglePopup();
        }}
      >
        {(popupOpen || dotsHovered) && (
          <circle cx={0} cy={0} r={16} fill="rgba(250, 204, 21, 0.48)" />
        )}
        <circle
          cx={0}
          cy={0}
          r={10.5}
          fill="url(#bt-grey-grad)"
          stroke="#e2e8f0"
          strokeWidth={1.6}
        />
        <circle cx={-4.4} cy={0} r={1.5} fill="#ffffff" />
        <circle cx={0} cy={0} r={1.5} fill="#ffffff" />
        <circle cx={4.4} cy={0} r={1.5} fill="#ffffff" />
        <title>Дополнительные инструменты узла (•••)</title>
      </g>

      {/* 2. Синий круг со стрелками — свободное перемещение ветки (или замок при Lock) */}
      <g
        className="bt-orb bt-orb-move"
        transform="translate(0, 0)"
        style={{ cursor: locked ? 'not-allowed' : 'move', opacity: locked ? 0.65 : 1 }}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (!locked) {
            onStartMoveNode(e);
          }
        }}
      >
        <circle
          cx={0}
          cy={0}
          r={12}
          fill={locked ? '#64748b' : 'url(#bt-blue-grad)'}
          stroke="#e0f2fe"
          strokeWidth={1.8}
        />
        {locked ? (
          <g pointerEvents="none">
            <rect x={-4.5} y={-0.5} width={9} height={6.5} rx={1.6} fill="#ffffff" />
            <path
              d="M -2.8 -0.5 V -3 A 2.8 2.8 0 0 1 2.8 -3 V -0.5"
              fill="none"
              stroke="#ffffff"
              strokeWidth={1.7}
              strokeLinecap="round"
            />
          </g>
        ) : (
          <path
            d="M -6.5 0 L 6.5 0 M 0 -6.5 L 0 6.5 M -4.2 -2.3 L -6.8 0 L -4.2 2.3 M 4.2 -2.3 L 6.8 0 L 4.2 2.3 M -2.3 -4.2 L 0 -6.8 L 2.3 -4.2 M -2.3 4.2 L 0 6.8 L 2.3 4.2"
            stroke="#ffffff"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            pointerEvents="none"
          />
        )}
        <title>
          {locked
            ? 'Узел заблокирован от изменений (Alt+L для разблокировки)'
            : 'Потяните для перемещения ветки (с Alt — сменить родителя или вынести крайний лист в заметку)'}
        </title>
      </g>

      {/* 3. Красный круг — создание / вытягивание новой органической ветки */}
      <g
        className="bt-orb bt-orb-organic"
        transform={`translate(${organicOrbX}, ${organicOrbY})`}
        style={{ cursor: 'crosshair' }}
        onPointerDown={(e) => {
          e.stopPropagation();
          onStartCreateDrag('organic', e);
        }}
      >
        <circle
          cx={0}
          cy={0}
          r={11.5}
          fill="url(#bt-red-grad)"
          stroke="#ffe4e6"
          strokeWidth={1.6}
        />
        {/* Белый силуэт сужающейся органической ветки + плюсик */}
        <path
          d="M -7 7 C -3 6, -1 1, 6 -2 C 1 -1, -2 1, -8 3 Z"
          fill="#ffffff"
          pointerEvents="none"
        />
        <path
          d="M 0 -6.8 L 0 -2.2 M -2.3 -4.5 L 2.3 -4.5"
          stroke="#7f1d1d"
          strokeWidth={1.6}
          strokeLinecap="round"
          pointerEvents="none"
        />
        <title>Кликните или потяните, чтобы добавить органическую ветку</title>
      </g>

      {/* 4. Жёлтый круг — создание / вытягивание новой ветки-блока (Box) */}
      <g
        className="bt-orb bt-orb-box"
        transform={`translate(${boxOrbX}, ${boxOrbY})`}
        style={{ cursor: 'crosshair' }}
        onPointerDown={(e) => {
          e.stopPropagation();
          onStartCreateDrag('box', e);
        }}
      >
        <circle
          cx={0}
          cy={0}
          r={11.5}
          fill="url(#bt-yellow-grad)"
          stroke="#fef9c3"
          strokeWidth={1.6}
        />
        {/* Белая рамка Box + хвостик ветки + плюсик */}
        <rect
          x={-6.5}
          y={-6}
          width={11}
          height={7}
          rx={1.8}
          fill="none"
          stroke="#ffffff"
          strokeWidth={1.7}
          pointerEvents="none"
        />
        <path
          d="M 4.5 1 C 5.5 4, 7 5.5, 8.5 6"
          stroke="#ffffff"
          strokeWidth={1.7}
          strokeLinecap="round"
          fill="none"
          pointerEvents="none"
        />
        <path
          d="M -2 3.2 L -2 7.4 M -4.1 5.3 L 0.1 5.3"
          stroke="#92400e"
          strokeWidth={1.5}
          strokeLinecap="round"
          pointerEvents="none"
        />
        <title>Кликните или потяните, чтобы добавить ветку-блок (Box)</title>
      </g>

      {/* 5. Нижний круг «− / +N» — сворачивание и разворачивание поддерева */}
      {hasChildren && onToggleFold && (
        <g
          className="bt-orb bt-orb-fold"
          data-gizmo-fold-orb="true"
          transform="translate(0, 24.5)"
          style={{ cursor: 'pointer' }}
          onPointerEnter={() => setFoldHovered(true)}
          onPointerLeave={() => setFoldHovered(false)}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFold(Boolean(e.altKey));
          }}
        >
          {foldHovered && (
            <circle cx={0} cy={0} r={15.5} fill="rgba(56, 189, 248, 0.34)" />
          )}
          {collapsed ? (
            <>
              <rect
                x={hiddenCount >= 10 ? -15 : -12.5}
                y={-9.5}
                width={hiddenCount >= 10 ? 30 : 25}
                height={19}
                rx={9.5}
                fill="#0284c7"
                stroke="#e0f2fe"
                strokeWidth={1.6}
              />
              <text
                x={0}
                y={3.6}
                textAnchor="middle"
                fontFamily="Inter, sans-serif"
                fontSize={9.5}
                fontWeight={800}
                fill="#ffffff"
                pointerEvents="none"
              >
                +{hiddenCount}
              </text>
            </>
          ) : (
            <>
              <circle
                cx={0}
                cy={0}
                r={10.5}
                fill="url(#bt-grey-grad)"
                stroke="#e2e8f0"
                strokeWidth={1.6}
              />
              <path
                d="M -4.2 0 L 4.2 0"
                stroke="#0f172a"
                strokeWidth={2.1}
                strokeLinecap="round"
                pointerEvents="none"
              />
            </>
          )}
          <title>
            {collapsed
              ? `Развернуть поддерево (+${hiddenCount}) · ⌘/ (Alt+Клик — развернуть все вложенные ветви)`
              : 'Свернуть поддерево (⌘/) · Alt+Клик — рекурсивно свернуть все вложенные ветви'}
          </title>
        </g>
      )}
    </g>
  );
};
