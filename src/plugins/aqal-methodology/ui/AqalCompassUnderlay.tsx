// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { getSubtreeIds } from '../../../core/model/document';
import type { MapDocument } from '../../../core/model/types';
import { AQAL_QUADRANT_META, getAqalDocMeta } from '../aqalModel';

interface AqalCompassUnderlayProps {
  doc: MapDocument;
  isDark: boolean;
  zoom: number;
}

export const AqalCompassUnderlay: React.FC<AqalCompassUnderlayProps> = ({
  doc,
  isDark,
  zoom,
}) => {
  const meta = getAqalDocMeta(doc);
  if (!meta.enabled || meta.showCompass === false) return null;

  const rootId = doc.rootIds[0];
  const root = rootId ? doc.nodes[rootId] : undefined;
  if (!root) return null;

  const cx = root.geometry.x;
  const cy = root.geometry.y;

  // Адаптируем размах осей компаса к реальному размеру главного дерева карты
  const subtreeIds = getSubtreeIds(doc, root.id, true);
  let maxAbsDx = 540;
  let maxAbsDy = 380;
  for (const id of subtreeIds) {
    const n = doc.nodes[id];
    if (!n || n.id === root.id) continue;
    maxAbsDx = Math.max(maxAbsDx, Math.abs(n.geometry.x - cx) + 210);
    maxAbsDy = Math.max(maxAbsDy, Math.abs(n.geometry.y - cy) + 120);
  }

  const spanX = Math.min(2600, Math.round(maxAbsDx));
  const spanY = Math.min(2200, Math.round(maxAbsDy));
  const invZoom = 1 / Math.max(0.35, Math.min(1.6, zoom));
  const axisStroke = isDark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(100, 116, 139, 0.22)';
  const axisTextFill = isDark ? 'rgba(148, 163, 184, 0.62)' : 'rgba(71, 85, 105, 0.56)';

  const corners = [
    {
      q: AQAL_QUADRANT_META.ul,
      x: cx - 235,
      y: cy - 64,
      anchor: 'end' as const,
      hint: 'Намерение · Состояние · Тень · Полярности',
    },
    {
      q: AQAL_QUADRANT_META.ur,
      x: cx + 235,
      y: cy - 64,
      anchor: 'start' as const,
      hint: 'Факты · Алгоритмы · Вероятности · Риски',
    },
    {
      q: AQAL_QUADRANT_META.ll,
      x: cx - 235,
      y: cy + 80,
      anchor: 'end' as const,
      hint: 'Культура · Смыслы · Event Storming · Диалог',
    },
    {
      q: AQAL_QUADRANT_META.lr,
      x: cx + 235,
      y: cy + 80,
      anchor: 'start' as const,
      hint: 'Архитектура · Процессы · Узкие горлышки · Среда',
    },
  ];

  return (
    <g className="aqal-compass-underlay" pointerEvents="none" aria-hidden="true">
      {/* Фоновый контурный круг целостности вокруг центра */}
      <circle
        cx={cx}
        cy={cy}
        r={195}
        fill="none"
        stroke={axisStroke}
        strokeWidth={1.2 * invZoom}
        strokeDasharray={`${5 * invZoom} ${5 * invZoom}`}
      />

      {/* Горизонтальная ось: Индивидуальное (верх) / Коллективное (низ) */}
      <line
        x1={cx - spanX}
        y1={cy}
        x2={cx + spanX}
        y2={cy}
        stroke={axisStroke}
        strokeWidth={1.6 * invZoom}
        strokeDasharray={`${8 * invZoom} ${6 * invZoom}`}
      />

      {/* Вертикальная ось: Внутреннее (лево) / Внешнее (право) */}
      <line
        x1={cx}
        y1={cy - spanY}
        x2={cx}
        y2={cy + spanY}
        stroke={axisStroke}
        strokeWidth={1.6 * invZoom}
        strokeDasharray={`${8 * invZoom} ${6 * invZoom}`}
      />

      {/* Подписи полюсов осей */}
      <text
        x={cx}
        y={cy - spanY + 18}
        textAnchor="middle"
        fontSize={11.5}
        fontWeight={700}
        letterSpacing="0.08em"
        fill={axisTextFill}
      >
        ИНДИВИДУАЛЬНОЕ
      </text>
      <text
        x={cx}
        y={cy + spanY - 8}
        textAnchor="middle"
        fontSize={11.5}
        fontWeight={700}
        letterSpacing="0.08em"
        fill={axisTextFill}
      >
        КОЛЛЕКТИВНОЕ
      </text>
      <text
        x={cx - spanX + 12}
        y={cy - 10}
        textAnchor="start"
        fontSize={11.5}
        fontWeight={700}
        letterSpacing="0.08em"
        fill={axisTextFill}
      >
        ← ВНУТРЕННЕЕ (СУБЪЕКТИВНОЕ)
      </text>
      <text
        x={cx + spanX - 12}
        y={cy - 10}
        textAnchor="end"
        fontSize={11.5}
        fontWeight={700}
        letterSpacing="0.08em"
        fill={axisTextFill}
      >
        ВНЕШНЕЕ (ОБЪЕКТИВНОЕ) →
      </text>

      {/* Водяные марки 4 квадрантов у центра */}
      {corners.map(({ q, x, y, anchor, hint }) => (
        <g key={q.id}>
          <text
            x={x}
            y={y}
            textAnchor={anchor}
            fontSize={13.5}
            fontWeight={800}
            fill={q.color}
            fillOpacity={isDark ? 0.56 : 0.42}
          >
            {q.code} · {q.shortTitle}
          </text>
          <text
            x={x}
            y={y + 17}
            textAnchor={anchor}
            fontSize={11}
            fontWeight={500}
            fill={axisTextFill}
            fillOpacity={0.85}
          >
            {hint}
          </text>
        </g>
      ))}
    </g>
  );
};
