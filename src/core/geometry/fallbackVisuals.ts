// SPDX-License-Identifier: MIT

import {
  type BuiltinFallbackIcon,
  type ContentPayload,
  type FallbackRepresentation,
  resolveFallbackRepresentation,
} from '../model/content';
import type { MapDocument, MindNode } from '../model/types';
import { findContentHandlerFor } from '../plugins/registry';
import type { ContentRenderSurface, ContentTextStyle } from '../plugins/types';
import { estimateTextWidth, wrapTextToLines } from './textLayout';

export interface ResolvedContentTypography {
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  fontStyle: 'normal' | 'italic';
  opacity?: number;
}

export interface ContentCaptionLayout extends ResolvedContentTypography {
  lines: string[];
  lineHeight: number;
  bandHeight: number;
  firstBaselineY: number;
  maxLineWidth: number;
}

export function getNodeContentTextStyle(
  node?: Pick<MindNode, 'style'> | null,
): ContentTextStyle | undefined {
  if (!node?.style) return undefined;
  return {
    fontSize: node.style.fontSize,
    fontFamily: node.style.fontFamily,
    bold: node.style.bold,
    italic: node.style.italic,
  };
}

export function resolveContentTypography(
  textStyle?: ContentTextStyle,
  defaultFontSize = 11.5,
): ResolvedContentTypography {
  const rawSize = textStyle?.fontSize;
  const fontSize =
    typeof rawSize === 'number' && Number.isFinite(rawSize)
      ? Math.max(8, Math.min(64, rawSize))
      : defaultFontSize;
  const fontFamily = textStyle?.fontFamily?.trim() || 'Inter';
  const fontWeight = textStyle?.bold !== undefined ? (textStyle.bold ? 700 : 500) : 600;
  const fontStyle: 'normal' | 'italic' = textStyle?.italic ? 'italic' : 'normal';
  const opacity =
    typeof textStyle?.opacity === 'number' && Number.isFinite(textStyle.opacity) && textStyle.opacity < 0.999
      ? Math.max(0, Math.min(1, textStyle.opacity))
      : undefined;
  return { fontSize, fontFamily, fontWeight, fontStyle, opacity };
}

export function fitSingleLineText(
  rawText: string,
  maxWidth: number,
  fontSize: number,
  fontFamily: string,
  fontWeight: number,
  italic: boolean,
): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';
  if (
    maxWidth <= 0 ||
    estimateTextWidth(trimmed, fontSize, fontFamily, fontWeight, italic) <= maxWidth
  ) {
    return trimmed;
  }
  const dotIdx = trimmed.lastIndexOf('.');
  const isFilename = dotIdx > 0 && trimmed.length - dotIdx <= 7 && !/\s/.test(trimmed);
  if (isFilename) {
    const ext = trimmed.slice(dotIdx);
    const stem = trimmed.slice(0, dotIdx);
    for (let keep = stem.length - 1; keep >= 2; keep--) {
      const head = Math.ceil(keep * 0.65);
      const tail = Math.max(1, keep - head);
      const cand = `${stem.slice(0, head)}…${stem.slice(-tail)}${ext}`;
      if (estimateTextWidth(cand, fontSize, fontFamily, fontWeight, italic) <= maxWidth) {
        return cand;
      }
    }
  }
  let lo = 1;
  let hi = trimmed.length;
  let best = `${trimmed.slice(0, 1)}…`;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cand = `${trimmed.slice(0, mid).trimEnd()}…`;
    if (estimateTextWidth(cand, fontSize, fontFamily, fontWeight, italic) <= maxWidth) {
      best = cand;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

export function layoutContentCaption(params: {
  text?: string;
  maxWidth: number;
  containerHeight: number;
  minVisualHeight?: number;
  bottomPad?: number;
  maxLines?: number;
  textStyle?: ContentTextStyle;
  defaultFontSize?: number;
}): ContentCaptionLayout | null {
  const clean = params.text?.trim() ?? '';
  if (!clean) return null;

  const typo = resolveContentTypography(params.textStyle, params.defaultFontSize ?? 11);
  const italic = typo.fontStyle === 'italic';
  const maxWidth = Math.max(36, params.maxWidth);
  const maxLines = params.maxLines ?? 3;
  const bottomPad = params.bottomPad ?? 4;
  const minVisualHeight =
    params.minVisualHeight ?? Math.min(36, Math.round(params.containerHeight * 0.45));
  const maxBandHeight = Math.max(14, params.containerHeight - minVisualHeight);

  const computeForSize = (fontSize: number): ContentCaptionLayout => {
    const lineHeight = fontSize * 1.2;
    const ascent = fontSize * 0.82;
    const topGap = Math.max(5, Math.round(fontSize * 0.25));
    const effBottomPad = Math.max(bottomPad, Math.round(fontSize * 0.25));
    const wrapped = wrapTextToLines(
      clean,
      maxWidth,
      fontSize,
      typo.fontFamily,
      typo.fontWeight,
      italic,
      false,
    );
    const maxLinesByHeight = Math.max(
      1,
      Math.floor((maxBandHeight - ascent - topGap - effBottomPad) / lineHeight) + 1,
    );
    const allowedLines = Math.max(1, Math.min(maxLines, maxLinesByHeight));

    let lines: string[];
    if (wrapped.length <= allowedLines) {
      lines = wrapped;
    } else {
      lines = [
        ...wrapped.slice(0, allowedLines - 1),
        wrapped.slice(allowedLines - 1).join(' '),
      ];
    }
    lines = lines.map((ln) =>
      fitSingleLineText(ln, maxWidth, fontSize, typo.fontFamily, typo.fontWeight, italic),
    );

    const bandHeight = Math.ceil((lines.length - 1) * lineHeight + ascent + topGap + effBottomPad);
    const firstBaselineY =
      params.containerHeight / 2 - effBottomPad - (lines.length - 1) * lineHeight;
    const maxLineWidth = lines.reduce(
      (max, ln) =>
        Math.max(max, estimateTextWidth(ln, fontSize, typo.fontFamily, typo.fontWeight, italic)),
      0,
    );

    return {
      lines,
      fontSize,
      fontFamily: typo.fontFamily,
      fontWeight: typo.fontWeight,
      fontStyle: typo.fontStyle,
      opacity: typo.opacity,
      lineHeight,
      bandHeight,
      firstBaselineY,
      maxLineWidth,
    };
  };

  let layout = computeForSize(typo.fontSize);
  if (layout.bandHeight > maxBandHeight && typo.fontSize > 8) {
    const scale = maxBandHeight / layout.bandHeight;
    const shrunk = Math.max(8, Math.floor(typo.fontSize * scale * 10) / 10);
    layout = computeForSize(shrunk);
  }
  return layout;
}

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
  textStyle?: ContentTextStyle;
}): { width: number; height: number } {
  const { doc, content, explicitFallback, surface, textStyle } = params;
  const fallback = resolveFallbackRepresentation(content, explicitFallback);
  const handler = findContentHandlerFor(content);
  const measured = handler?.measure?.({ doc, content, fallback, surface, textStyle });
  if (measured) {
    return measured;
  }

  // Дефолтные габариты для FallbackRepresentation
  const label = fallback.text?.trim() ?? '';
  const typo = resolveContentTypography(textStyle, 12.5);
  const italic = typo.fontStyle === 'italic';
  const labelW = label
    ? estimateTextWidth(label, typo.fontSize, typo.fontFamily, typo.fontWeight, italic)
    : 0;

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
      const capMaxW = Math.max(imgW, 340);
      const width = label ? Math.max(imgW, Math.min(capMaxW, Math.ceil(labelW + 20))) : imgW;
      const cap = layoutContentCaption({
        text: label,
        maxWidth: width - 8,
        containerHeight: 1000,
        minVisualHeight: 0,
        bottomPad: 5,
        textStyle,
        defaultFontSize: 11.5,
      });
      return {
        width,
        height: imgH + (cap ? cap.bandHeight : 0),
      };
    }
    const capMaxW = surface === 'node-organic' ? 220 : Math.max(imgW + 18, 320);
    const width = Math.max(imgW + 18, Math.min(capMaxW, Math.ceil(labelW + 28)));
    const cap = layoutContentCaption({
      text: label,
      maxWidth: width - 16,
      containerHeight: 1000,
      minVisualHeight: 0,
      bottomPad: 9,
      textStyle,
      defaultFontSize: 11.5,
    });
    return {
      width,
      height: imgH + (cap ? cap.bandHeight + 8 : 16),
    };
  }

  const minLineH = Math.ceil(typo.fontSize * 1.35);

  if (surface === 'sticky-leaflet') {
    if (!label) {
      return { width: 56, height: 56 };
    }
    return {
      width: Math.max(108, Math.min(340, Math.ceil(labelW + 58))),
      height: Math.max(48, minLineH + 26),
    };
  }

  if (surface === 'node-organic') {
    // Компактная горизонтальная капсула над органической веткой (круглая иконка + опциональный бейдж)
    const width = label ? Math.max(78, Math.min(280, Math.ceil(labelW + 54))) : 44;
    return { width, height: Math.max(38, minLineH + 18) };
  }

  const width = label ? Math.max(118, Math.min(340, Math.ceil(labelW + 64))) : 96;
  const height = surface === 'node-central' ? Math.max(88, minLineH + 40) : Math.max(54, minLineH + 24);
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
  textStyle?: ContentTextStyle;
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
    textStyle,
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
    textStyle,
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
    textStyle,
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
  textStyle?: ContentTextStyle;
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
    textStyle,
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
      const cap = layoutContentCaption({
        text: label,
        maxWidth: isFreeNodeSurface ? Math.max(40, width - 8) : Math.max(40, width - 16),
        containerHeight: height,
        bottomPad: isFreeNodeSurface ? 5 : 9,
        textStyle,
        defaultFontSize: 11.5,
      });
      const imgW = isFreeNodeSurface ? width : Math.max(40, width - 16);
      const imgH = isFreeNodeSurface
        ? Math.max(32, height - (cap ? cap.bandHeight : 0))
        : Math.max(32, height - (cap ? cap.bandHeight + 8 : 14));
      const imgY = cap ? -height / 2 + (isFreeNodeSurface ? 0 : 8) : -imgH / 2;
      const parts: string[] = [
        `<image href="${href}" x="${(-imgW / 2).toFixed(1)}" y="${imgY.toFixed(1)}" width="${imgW.toFixed(1)}" height="${imgH.toFixed(1)}" preserveAspectRatio="xMidYMid meet" />`,
      ];
      if (cap) {
        const inner =
          cap.lines.length === 1
            ? escapeXml(cap.lines[0]!)
            : cap.lines
                .map(
                  (ln, idx) =>
                    `<tspan x="0" y="${(cap.firstBaselineY + idx * cap.lineHeight).toFixed(1)}">${escapeXml(ln)}</tspan>`,
                )
                .join('');
        const yAttr =
          cap.lines.length === 1 ? ` y="${cap.firstBaselineY.toFixed(1)}"` : '';
        parts.push(
          `<text x="0"${yAttr} text-anchor="middle" font-family="${escapeXml(cap.fontFamily)}, sans-serif" font-size="${cap.fontSize}" font-weight="${cap.fontWeight}" font-style="${cap.fontStyle}" fill="${escapeXml(textColor)}">${inner}</text>`,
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
    const typo = resolveContentTypography(textStyle, 12.5);
    const availW = Math.max(44, width - 52);
    const lines = wrapTextToLines(
      label,
      availW,
      typo.fontSize,
      typo.fontFamily,
      typo.fontWeight,
      typo.fontStyle === 'italic',
    ).slice(0, 2);
    const lineH = typo.fontSize * 1.2;
    const startY = -((lines.length - 1) * lineH) / 2 + typo.fontSize * 0.34;
    const textX = badgeCx + badgeR + 9;
    const tspans = lines
      .map(
        (ln, i) =>
          `<tspan x="${textX.toFixed(1)}" y="${(startY + i * lineH).toFixed(1)}">${escapeXml(ln)}</tspan>`,
      )
      .join('');
    glyphMarkup.push(
      `<text text-anchor="start" font-family="${escapeXml(typo.fontFamily)}, sans-serif" font-size="${typo.fontSize}" font-weight="${typo.fontWeight}" font-style="${typo.fontStyle}" fill="${escapeXml(textColor)}">${tspans}</text>`,
    );
  }

  return `<g class="fallback-vector-rep" data-fallback-icon="${iconName}">${glyphMarkup.join('')}</g>`;
}
