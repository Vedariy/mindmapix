import React from 'react';
import type { CubicBezier } from '../../core/geometry/bezier';
import { useLanguage } from '../../core/model/interfaceLanguage';

interface ControlPointsOverlayProps {
  nodeId: string;
  curve: CubicBezier;
  zoom: number;
  controlScale?: number;
  onStartControlDrag: (
    nodeId: string,
    pointIndex: 0 | 1,
    e: React.PointerEvent<SVGCircleElement>,
  ) => void;
  onResetControlPoints: (nodeId: string) => void;
}

export const ControlPointsOverlay: React.FC<ControlPointsOverlayProps> = ({
  nodeId,
  curve,
  zoom,
  controlScale = 1.25,
  onStartControlDrag,
  onResetControlPoints,
}) => {
  const { t } = useLanguage();
  const inv = (1 / Math.max(0.2, zoom)) * controlScale;
  const strokeDash = `${4 * inv} ${4 * inv}`;

  return (
    <g className="control-points-overlay">
      <line
        x1={curve.p0.x}
        y1={curve.p0.y}
        x2={curve.c1.x}
        y2={curve.c1.y}
        stroke="#6366f1"
        strokeWidth={1.4 * inv}
        strokeDasharray={strokeDash}
        pointerEvents="none"
      />
      <line
        x1={curve.p3.x}
        y1={curve.p3.y}
        x2={curve.c2.x}
        y2={curve.c2.y}
        stroke="#6366f1"
        strokeWidth={1.4 * inv}
        strokeDasharray={strokeDash}
        pointerEvents="none"
      />

      <circle
        cx={curve.c1.x}
        cy={curve.c1.y}
        r={5.5 * inv}
        fill="#ffffff"
        stroke="#4f46e5"
        strokeWidth={2.2 * inv}
        style={{ cursor: 'move' }}
        onPointerDown={(e) => {
          e.stopPropagation();
          onStartControlDrag(nodeId, 0, e);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onResetControlPoints(nodeId);
        }}
      >
        <title>{t('Контрольная точка C1 (двойной клик — сбросить изгиб)')}</title>
      </circle>

      <circle
        cx={curve.c2.x}
        cy={curve.c2.y}
        r={5.5 * inv}
        fill="#ffffff"
        stroke="#4f46e5"
        strokeWidth={2.2 * inv}
        style={{ cursor: 'move' }}
        onPointerDown={(e) => {
          e.stopPropagation();
          onStartControlDrag(nodeId, 1, e);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onResetControlPoints(nodeId);
        }}
      >
        <title>{t('Контрольная точка C2 (двойной клик — сбросить изгиб)')}</title>
      </circle>
    </g>
  );
};
