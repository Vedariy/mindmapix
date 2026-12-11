// SPDX-License-Identifier: MIT

import {
  type BuiltinFallbackIcon,
  type ContentPayload,
  type FallbackRepresentation,
  resolveFallbackRepresentation,
} from '../model/content';
import type { MapDocument } from '../model/types';
import { findContentHandlerFor } from '../plugins/registry';
import type { ContentRenderSurface } from '../plugins/types';
import { estimateTextWidth, wrapTextToLines } from './textLayout';

export interface VectorIconSpec {
  /** Пути в локальной системе координат [-12..12, -12..12] (viewBox 24x24 с центром в 0,0) */
  strokePaths?: string[];
  fillPaths?: string[];
}

export const BUILTIN_FALLBACK_ICON_SPECS: Record<BuiltinFallbackIcon, VectorIconSpec> = {
  speaker: {
    fillPaths: ['M -8 -3.5 L -3.5 -3.5 L 1.5 -8 L 1.5 8 L -3.5 3.5 L -8 3.5 Z'],
    strokePaths: [
      'M 4.5 -4.2 C 6.6 -2.2 6.6 2.2 4.5 4.2',
      'M 7.2 -7 C 10.6 -3.3 10.6 3.3 7.2 7',
    ],
  },
  play: {
    fillPaths: ['M -3.5 -6.2 L 7.2 0 L -3.5 6.2 Z'],
  },
  video: {
    strokePaths: [
      'M -8.5 -5.5 L 2.2 -5.5 Q 4 -5.5 4 -3.7 L 4 3.7 Q 4 5.5 2.2 5.5 L -8.5 5.5 Q -10.2 5.5 -10.2 3.7 L -10.2 -3.7 Q -10.2 -5.5 -8.5 -5.5 Z',
      'M 4 -2 L 9.6 -5.2 L 9.6 5.2 L 4 2 Z',
    ],
    fillPaths: ['M -4.8 -2.8 L 0.2 0 L -4.8 2.8 Z'],
  },
  image: {
    strokePaths: [
      'M -8 -6.5 L 8 -6.5 Q 9.5 -6.5 9.5 -5 L 9.5 5 Q 9.5 6.5 8 6.5 L -8 6.5 Q -9.5 6.5 -9.5 5 L -9.5 -5 Q -9.5 -6.5 -8 -6.5 Z',
      'M -8.5 5 L -2.8 -1 L 1.8 3.2 L 4.8 0.4 L 8.8 5',
    ],
    fillPaths: ['M 4.2 -3.8 A 1.6 1.6 0 1 0 4.2 -0.6 A 1.6 1.6 0 1 0 4.2 -3.8 Z'],
  },
  archive: {
    strokePaths: [
      'M -7.5 -4.2 L 7.5 -4.2 L 7.5 7.2 Q 7.5 8.5 6.2 8.5 L -6.2 8.5 Q -7.5 8.5 -7.5 7.2 Z',
      'M -8.6 -8 L 8.6 -8 L 8.6 -4.2 L -8.6 -4.2 Z',
      'M 0 -4.2 L 0 4.2',
      'M -1.8 -2 L 1.8 -2',
      'M -1.8 0.4 L 1.8 0.4',
      'M -1.8 2.8 L 1.8 2.8',
    ],
    fillPaths: ['M -1.8 4.4 L 1.8 4.4 L 1.8 6.7 L -1.8 6.7 Z'],
  },
  table: {
    strokePaths: [
      'M -8 -6.8 L 8 -6.8 Q 9.2 -6.8 9.2 -5.6 L 9.2 5.6 Q 9.2 6.8 8 6.8 L -8 6.8 Q -9.2 6.8 -9.2 5.6 L -9.2 -5.6 Q -9.2 -6.8 -8 -6.8 Z',
      'M -9.2 -2.2 L 9.2 -2.2',
      'M -9.2 2.2 L 9.2 2.2',
      'M -2.5 -6.8 L -2.5 6.8',
    ],
  },
  file: {
    strokePaths: [
      'M -6 -8.5 L 2.5 -8.5 L 7 -4 L 7 8.5 L -6 8.5 Z',
      'M 2.5 -8.5 L 2.5 -4 L 7 -4',
      'M -3 0.5 L 4 0.5',
      'M -3 4 L 2.5 4',
    ],
  },
  link: {
    strokePaths: [
      'M -2.2 2.2 L 2.2 -2.2',
      'M -1.5 4.8 L -3.8 7.1 A 3.4 3.4 0 0 1 -8.6 2.3 L -6.3 0',
      'M 1.5 -4.8 L 3.8 -7.1 A 3.4 3.4 0 0 1 8.6 -2.3 L 6.3 0',
    ],
  },
  code: {
    strokePaths: [
      'M -4.2 -4.8 L -9 0 L -4.2 4.8',
      'M 4.2 -4.8 L 9 0 L 4.2 4.8',
      'M 1.6 -6.2 L -1.6 6.2',
    ],
  },
  text: {
    strokePaths: ['M -7 -4.5 L 7 -4.5', 'M -7 0 L 7 0', 'M -7 4.5 L 2.5 4.5'],
  },
  plugin: {
    strokePaths: [
      'M 0 -8.5 L 7.5 -4.2 L 7.5 4.2 L 0 8.5 L -7.5 4.2 L -7.5 -4.2 Z',
      'M 0 -8.5 L 0 0 L 7.5 -4.2',
      'M 0 0 L -7.5 -4.2',
    ],
  },
};

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Вычисляет габариты нетекстовой единицы контента (через активный плагин или через FallbackRepresentation).
 */
export function measureNonTextContentUnit(params: {
  doc: MapDocument;
  content: ContentPayload;
  explicitFallback?: FallbackRepresentation;
  surface: ContentRenderSurface;
}): { width: number; height: number } {
  const { doc, content, explicitFallback, surface } = params;
  const fallback = resolveFallbackRepresentation(content, explicitFallback);
  const handler = findContentHandlerFor(content);
  const measured = handler?.measure?.({ doc, content, fallback, surface });
  if (measured) {
    return measured;
  }

  // Дефолтные габариты для FallbackRepresentation
  const label = fallback.text?.trim() ?? '';
  const labelW = label ? estimateTextWidth(label, 12.5, 'Inter', true) : 0;

  if (fallback.visual.kind === 'asset') {
    const meta = doc.assets[fallback.visual.assetId];
    const rawW = meta?.width ?? 160;
    const rawH = meta?.height ?? 104;
    const maxW = surface === 'node-organic' ? 132 : surface === 'sticky-leaflet' ? 236 : 168;
    const maxH = surface === 'node-organic' ? 88 : surface === 'sticky-leaflet' ? 176 : 112;
    const scale = Math.min(1, maxW / Math.max(1, rawW), maxH / Math.max(1, rawH));
    const imgW = Math.max(56, Math.round(rawW * scale));
    const imgH = Math.max(44, Math.round(rawH * scale));
    if (surface === 'sticky-leaflet') {
      return {
        width: label ? Math.max(imgW, Math.min(220, Math.ceil(labelW + 20))) : imgW,
        height: imgH + (label ? 22 : 0),
      };
    }
    return {
      width: Math.max(imgW + 18, Math.min(200, Math.ceil(labelW + 28))),
      height: imgH + (label ? 32 : 16),
    };
  }

  if (surface === 'sticky-leaflet') {
    if (!label) {
      return { width: 56, height: 56 };
    }
    return {
      width: Math.max(108, Math.min(204, Math.ceil(labelW + 58))),
      height: 48,
    };
  }

  if (surface === 'node-organic') {
    // Компактная горизонтальная капсула над органической веткой (круглая иконка + опциональный бейдж)
    const width = label ? Math.max(78, Math.min(186, Math.ceil(labelW + 54))) : 44;
    return { width, height: 38 };
  }

  const width = label ? Math.max(118, Math.min(210, Math.ceil(labelW + 64))) : 96;
  const height = surface === 'node-central' ? 88 : 54;
  return { width, height };
}

/**
 * Генерирует автономную SVG-разметку для нетекстового контента (для экспорта в SVG / PNG / PDF).
 * Если плагин-рендерер отключён или ассет недоступен — рисует чистый векторный FallbackRepresentation.
 */
export function buildStandaloneNonTextContentSvg(params: {
  doc: MapDocument;
  content: ContentPayload;
  explicitFallback?: FallbackRepresentation;
  width: number;
  height: number;
  accentColor: string;
  textColor: string;
  isDark: boolean;
  surface: ContentRenderSurface;
  resolveAssetDataUrl: (assetId?: string) => string | null;
}): string {
  const {
    doc,
    content,
    explicitFallback,
    width,
    height,
    accentColor,
    textColor,
    isDark,
    surface,
    resolveAssetDataUrl,
  } = params;
  const fallback = resolveFallbackRepresentation(content, explicitFallback);
  const handler = findContentHandlerFor(content);
  const customSvg = handler?.renderStandaloneSvg?.({
    doc,
    content,
    fallback,
    width,
    height,
    accentColor,
    textColor,
    isDark,
    resolveAssetDataUrl,
    surface,
  });
  if (customSvg) {
    return customSvg;
  }

  return buildFallbackOnlyStandaloneSvg({
    fallback,
    width,
    height,
    accentColor,
    textColor,
    isDark,
    surface,
    resolveAssetDataUrl,
  });
}

export function buildFallbackOnlyStandaloneSvg(params: {
  fallback: FallbackRepresentation;
  width: number;
  height: number;
  accentColor: string;
  textColor: string;
  isDark: boolean;
  surface?: ContentRenderSurface;
  resolveAssetDataUrl: (assetId?: string) => string | null;
}): string {
  const {
    fallback,
    width,
    height,
    accentColor,
    textColor,
    isDark,
    surface,
    resolveAssetDataUrl,
  } = params;
  const label = fallback.text?.trim() ?? '';
  const isFreeNodeSurface = surface === 'sticky-leaflet';

  // 1. Попытка отрендерить превью-ассет (если блоб доступен)
  if (fallback.visual.kind === 'asset') {
    const href = resolveAssetDataUrl(fallback.visual.assetId);
    if (href) {
      const imgW = isFreeNodeSurface ? width : Math.max(40, width - 16);
      const imgH = isFreeNodeSurface
        ? Math.max(32, height - (label ? 22 : 0))
        : Math.max(32, height - (label ? 30 : 14));
      const imgY = label ? -height / 2 + (isFreeNodeSurface ? 0 : 8) : -imgH / 2;
      const parts: string[] = [
        `<image href="${href}" x="${(-imgW / 2).toFixed(1)}" y="${imgY.toFixed(1)}" width="${imgW.toFixed(1)}" height="${imgH.toFixed(1)}" preserveAspectRatio="xMidYMid meet" />`,
      ];
      if (label) {
        const clipped = label.length > 26 ? `${label.slice(0, 25)}…` : label;
        parts.push(
          `<text x="0" y="${(height / 2 - (isFreeNodeSurface ? 5 : 9)).toFixed(1)}" text-anchor="middle" font-family="Inter, sans-serif" font-size="11.5" font-weight="600" fill="${escapeXml(textColor)}">${escapeXml(clipped)}</text>`,
        );
      }
      return `<g class="fallback-asset-rep">${parts.join('')}</g>`;
    }
  }

  // 2. Векторный глиф или эмодзи + опциональная текстовая подпись
  const iconName: BuiltinFallbackIcon =
    fallback.visual.kind === 'icon'
      ? fallback.visual.icon
      : fallback.visual.kind === 'asset'
        ? 'image'
        : 'plugin';
  const hasLabel = label.length > 0;
  const badgeR = isFreeNodeSurface && !hasLabel ? 18 : 14;
  const badgeCx = hasLabel ? -width / 2 + 24 : 0;
  const badgeFill = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.07)';

  const glyphMarkup: string[] = [];
  if (isFreeNodeSurface) {
    const pillBg = isDark ? '#172133' : '#ffffff';
    glyphMarkup.push(
      `<rect x="${(-width / 2).toFixed(1)}" y="${(-height / 2).toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" rx="16" fill="${pillBg}" stroke="${escapeXml(accentColor)}" stroke-width="1.6" />`,
    );
  }
  if (!isFreeNodeSurface || hasLabel) {
    glyphMarkup.push(
      `<circle cx="${badgeCx.toFixed(1)}" cy="0" r="${badgeR}" fill="${badgeFill}" stroke="${escapeXml(accentColor)}" stroke-width="1.5" />`,
    );
  }

  if (fallback.visual.kind === 'emoji') {
    glyphMarkup.push(
      `<text x="${badgeCx.toFixed(1)}" y="${isFreeNodeSurface && !hasLabel ? '7' : '5'}" text-anchor="middle" font-size="${isFreeNodeSurface && !hasLabel ? '20' : '15'}">${escapeXml(fallback.visual.emoji)}</text>`,
    );
  } else {
    const spec = BUILTIN_FALLBACK_ICON_SPECS[iconName];
    const iconScale = isFreeNodeSurface && !hasLabel ? 1.12 : 0.78;
    const iconParts: string[] = [];
    for (const d of spec.fillPaths ?? []) {
      iconParts.push(`<path d="${d}" fill="${escapeXml(accentColor)}" />`);
    }
    for (const d of spec.strokePaths ?? []) {
      iconParts.push(
        `<path d="${d}" fill="none" stroke="${escapeXml(accentColor)}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />`,
      );
    }
    glyphMarkup.push(
      `<g transform="translate(${badgeCx.toFixed(1)}, 0) scale(${iconScale})">${iconParts.join('')}</g>`,
    );
  }

  if (hasLabel) {
    const availW = Math.max(44, width - 52);
    const lines = wrapTextToLines(label, availW, 12.5, 'Inter', true).slice(0, 2);
    const lineH = 15;
    const startY = -((lines.length - 1) * lineH) / 2 + 4;
    const textX = badgeCx + badgeR + 9;
    const tspans = lines
      .map(
        (ln, i) =>
          `<tspan x="${textX.toFixed(1)}" y="${(startY + i * lineH).toFixed(1)}">${escapeXml(ln)}</tspan>`,
      )
      .join('');
    glyphMarkup.push(
      `<text text-anchor="start" font-family="Inter, sans-serif" font-size="12.5" font-weight="600" fill="${escapeXml(textColor)}">${tspans}</text>`,
    );
  }

  return `<g class="fallback-vector-rep" data-fallback-icon="${iconName}">${glyphMarkup.join('')}</g>`;
}
