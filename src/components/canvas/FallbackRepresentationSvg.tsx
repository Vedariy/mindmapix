// SPDX-License-Identifier: MIT

import React from 'react';
import { BUILTIN_FALLBACK_ICON_SPECS } from '../../core/geometry/fallbackVisuals';
import { wrapTextToLines } from '../../core/geometry/textLayout';
import {
  type BuiltinFallbackIcon,
  type ContentPayload,
  type FallbackRepresentation,
  resolveFallbackRepresentation,
} from '../../core/model/content';
import type { MapDocument } from '../../core/model/types';
import { useRegisteredContentHandlers } from '../../core/plugins/registry';
import type { ContentRenderSurface } from '../../core/plugins/types';
import type { EditorController } from '../../core/store/editorStore';
import { getCachedAssetObjectUrl } from '../../io/storage/mapRepository';

export const FallbackRepresentationWorldSvg: React.FC<{
  doc: MapDocument;
  fallback: FallbackRepresentation;
  width: number;
  height: number;
  accentColor: string;
  textColor: string;
  isDark: boolean;
}> = ({ doc, fallback, width, height, accentColor, textColor, isDark }) => {
  const label = fallback.text?.trim() ?? '';

  if (fallback.visual.kind === 'asset') {
    const objectUrl = getCachedAssetObjectUrl(doc.id, fallback.visual.assetId);
    if (objectUrl) {
      const imgW = Math.max(40, width - 16);
      const imgH = Math.max(32, height - (label ? 30 : 14));
      const imgY = label ? -height / 2 + 8 : -imgH / 2;
      const clipped = label.length > 26 ? `${label.slice(0, 25)}…` : label;

      return (
        <g className="fallback-asset-rep" data-fallback-kind="asset">
          <image
            href={objectUrl}
            x={-imgW / 2}
            y={imgY}
            width={imgW}
            height={imgH}
            preserveAspectRatio="xMidYMid meet"
            pointerEvents="none"
          />
          {label && (
            <text
              x={0}
              y={height / 2 - 9}
              textAnchor="middle"
              fontFamily="Inter, sans-serif"
              fontSize={11.5}
              fontWeight={600}
              fill={textColor}
              pointerEvents="none"
            >
              {clipped}
            </text>
          )}
        </g>
      );
    }
  }

  const iconName: BuiltinFallbackIcon =
    fallback.visual.kind === 'icon'
      ? fallback.visual.icon
      : fallback.visual.kind === 'asset'
        ? 'image'
        : 'plugin';
  const spec = BUILTIN_FALLBACK_ICON_SPECS[iconName];
  const badgeR = 14;
  const hasLabel = label.length > 0;
  const badgeCx = hasLabel ? -width / 2 + 24 : 0;
  const badgeFill = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.07)';

  const availW = Math.max(44, width - 52);
  const lines = hasLabel ? wrapTextToLines(label, availW, 12.5, 'Inter', true).slice(0, 2) : [];
  const lineH = 15;
  const startY = -((lines.length - 1) * lineH) / 2 + 4;
  const textX = badgeCx + badgeR + 9;

  return (
    <g
      className="fallback-vector-rep"
      data-fallback-kind={fallback.visual.kind}
      data-fallback-icon={fallback.visual.kind === 'emoji' ? undefined : iconName}
    >
      <circle
        cx={badgeCx}
        cy={0}
        r={badgeR}
        fill={badgeFill}
        stroke={accentColor}
        strokeWidth={1.5}
        pointerEvents="none"
      />
      {fallback.visual.kind === 'emoji' ? (
        <text
          x={badgeCx}
          y={5}
          textAnchor="middle"
          fontSize={15}
          pointerEvents="none"
        >
          {fallback.visual.emoji}
        </text>
      ) : (
        <g transform={`translate(${badgeCx}, 0) scale(0.78)`} pointerEvents="none">
          {(spec.fillPaths ?? []).map((d, idx) => (
            <path key={`f-${idx}`} d={d} fill={accentColor} />
          ))}
          {(spec.strokePaths ?? []).map((d, idx) => (
            <path
              key={`s-${idx}`}
              d={d}
              fill="none"
              stroke={accentColor}
              strokeWidth={1.9}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </g>
      )}
      {hasLabel && (
        <text
          textAnchor="start"
          fontFamily="Inter, sans-serif"
          fontSize={12.5}
          fontWeight={600}
          fill={textColor}
          pointerEvents="none"
        >
          {lines.map((ln, idx) => (
            <tspan key={idx} x={textX} y={startY + idx * lineH}>
              {ln}
            </tspan>
          ))}
        </text>
      )}
    </g>
  );
};

/**
 * Универсальный рендерер нетекстового `ContentPayload` для узлов карты и свободных заметок-листков:
 * делегирует активному плагину `ContentHandlerContribution`, а при его отсутствии/выключении
 * автоматически рисует `FallbackRepresentation`.
 */
export const ContentUnitWorldSvg: React.FC<{
  doc: MapDocument;
  editor: EditorController;
  ownerId: string;
  ownerKind: 'node' | 'leaflet';
  content: ContentPayload;
  explicitFallback?: FallbackRepresentation;
  width: number;
  height: number;
  accentColor: string;
  textColor: string;
  isDark: boolean;
  surface: ContentRenderSurface;
}> = ({
  doc,
  editor,
  ownerId,
  ownerKind,
  content,
  explicitFallback,
  width,
  height,
  accentColor,
  textColor,
  isDark,
  surface,
}) => {
  const handlers = useRegisteredContentHandlers();
  const fallback = resolveFallbackRepresentation(content, explicitFallback);
  const handler = handlers.find(
    (h) => h.contentTypes.includes(content.type) || Boolean(h.canHandle?.(content)),
  );

  if (handler?.renderWorldSvg) {
    const rendered = handler.renderWorldSvg({
      doc,
      editor,
      ownerId,
      ownerKind,
      content,
      fallback,
      width,
      height,
      accentColor,
      textColor,
      isDark,
      surface,
    });
    if (rendered !== null && rendered !== undefined) {
      return <>{rendered}</>;
    }
  }

  return (
    <FallbackRepresentationWorldSvg
      doc={doc}
      fallback={fallback}
      width={width}
      height={height}
      accentColor={accentColor}
      textColor={textColor}
      isDark={isDark}
    />
  );
};
