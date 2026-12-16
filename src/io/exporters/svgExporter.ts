import {
  computeVisibleRelationshipCurve,
  computeSubtreeCloudPath,
} from '../../core/geometry/annotations';
import {
  computeBranchCurve,
  cubicToSvgPath,
  getEffectiveNodeGrowthAngle,
  getNodeExitDirection,
  getOutwardGizmoAnchor,
} from '../../core/geometry/bezier';
import {
  buildBoxShapeGeometry,
  buildCentralShapeGeometry,
  getBoxTextLayoutSpec,
  getCentralTextInnerWidth,
} from '../../core/geometry/boxShapes';
import {
  buildStandaloneNonTextContentSvg,
  measureNonTextContentUnit,
} from '../../core/geometry/fallbackVisuals';
import { computeTaperedBranchPath, getBranchWidths } from '../../core/geometry/taperedPolygon';
import {
  computeBoxDimensions,
  computeCentralDimensions,
  computeMapBoundingBox,
  computeOrganicTextGuide,
  estimateTextWidth,
  isLeftHemisphere,
  wrapTextToLines,
} from '../../core/geometry/textLayout';
import { isNonTextContent } from '../../core/model/content';
import {
  getDescendantCount,
  getVisibleNodeIds,
  isFramelessPresentationNode,
} from '../../core/model/document';
import { lightenHex, tintForTheme } from '../../core/model/palettes';
import type { MapDocument, MindNode } from '../../core/model/types';
import { getRegisteredCanvasOverlays } from '../../core/plugins/registry';

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return '';
}

export function renderStandaloneSvg(
  doc: MapDocument,
  assetBlobs: Record<string, Uint8Array> = {},
): string {
  const bbox = computeMapBoundingBox(doc, 72);
  const visibleIds = getVisibleNodeIds(doc);
  const visibleSet = new Set(visibleIds);

  const dataUrlForAsset = (assetId: string | undefined): string | null => {
    if (!assetId) return null;
    const bytes = assetBlobs[assetId];
    if (!bytes || bytes.length === 0) return null;
    const mime = doc.assets[assetId]?.mimeType ?? 'image/png';
    return `data:${mime};base64,${uint8ToBase64(bytes)}`;
  };

  const defs: string[] = [
    `<marker id="exp-rel-arrow" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto"><path d="M 1 1 L 8 4.5 L 1 8 Z" fill="#65a30d" /></marker>`,
  ];
  const boundariesSvg: string[] = [];
  const branchesSvg: string[] = [];
  const relationshipsSvg: string[] = [];
  const boxesAndCentralsSvg: string[] = [];
  const labelsAndAttachmentsSvg: string[] = [];

  for (const b of doc.boundaries ?? []) {
    const cloud = computeSubtreeCloudPath(doc, b.nodeId);
    if (cloud) {
      boundariesSvg.push(
        `<path d="${cloud.pathD}" fill="${escapeXml(b.fillColor)}" fill-opacity="0.46" stroke="${escapeXml(b.color)}" stroke-width="2.5" stroke-linejoin="round" />`,
      );
    }
  }

  const isDarkTheme = doc.settings.themeId === 'midnight-dark';

  for (const rel of doc.relationships ?? []) {
    if (!visibleSet.has(rel.sourceNodeId) || !visibleSet.has(rel.targetNodeId)) continue;
    const src = doc.nodes[rel.sourceNodeId];
    const tgt = doc.nodes[rel.targetNodeId];
    if (!src || !tgt) continue;
    const { curve, midPoint } = computeVisibleRelationshipCurve(doc, src, tgt, rel.curvatureOffset ?? -60);
    const relColor = rel.color || '#65a30d';
    const safeRelId = escapeXml(rel.id);
    const endMarkerId = `exp-rel-end-${safeRelId}`;
    const startMarkerId = `exp-rel-start-${safeRelId}`;
    defs.push(
      `<marker id="${endMarkerId}" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto"><path d="M 1 1 L 8 4.5 L 1 8 Z" fill="${escapeXml(relColor)}" /></marker>`,
    );

    const lineStyle = rel.style?.lineStyle ?? 'dashed';
    const dashAttr =
      lineStyle === 'solid'
        ? ''
        : lineStyle === 'dotted'
          ? ` stroke-dasharray="2.5 5"`
          : ` stroke-dasharray="8 5"`;
    const strokeW = (rel.style?.strokeWidth ?? 2.5).toFixed(2);
    const arrowEnds = rel.style?.arrowEnds ?? 'end';
    const markerEndAttr =
      arrowEnds === 'end' || arrowEnds === 'both' ? ` marker-end="url(#${endMarkerId})"` : '';
    let markerStartAttr = '';
    if (arrowEnds === 'both') {
      defs.push(
        `<marker id="${startMarkerId}" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto-start-reverse"><path d="M 1 1 L 8 4.5 L 1 8 Z" fill="${escapeXml(relColor)}" /></marker>`,
      );
      markerStartAttr = ` marker-start="url(#${startMarkerId})"`;
    }

    relationshipsSvg.push(
      `<path d="${cubicToSvgPath(curve)}" fill="none" stroke="${escapeXml(relColor)}" stroke-width="${strokeW}" stroke-linecap="round"${dashAttr}${markerEndAttr}${markerStartAttr} />`,
    );

    // Изображения, прикреплённые к соединительной линии (поверх блоков и центра)
    for (const img of rel.attachments?.branchImages ?? []) {
      const href = dataUrlForAsset(img.assetId);
      if (href) {
        const cx = (midPoint.x + img.offsetX).toFixed(2);
        const cy = (midPoint.y + img.offsetY).toFixed(2);
        const ix = (-img.width / 2).toFixed(2);
        const iy = (-img.height / 2).toFixed(2);
        const rot = img.rotation ? ` rotate(${img.rotation.toFixed(2)})` : '';
        labelsAndAttachmentsSvg.push(
          `<g transform="translate(${cx}, ${cy})${rot}"><rect x="${(-img.width / 2 - 3).toFixed(2)}" y="${(-img.height / 2 - 3).toFixed(2)}" width="${img.width + 6}" height="${img.height + 6}" rx="6" fill="#ffffff" stroke="${escapeXml(relColor)}" stroke-width="1.5" /><image href="${href}" x="${ix}" y="${iy}" width="${img.width}" height="${img.height}" preserveAspectRatio="xMidYMid meet" /></g>`,
        );
      }
    }

    const relIcons = rel.attachments?.icons ?? [];
    const iconPrefix = relIcons.length > 0 ? relIcons.join('') + (rel.label ? ' ' : '') : '';
    const fullRelText = `${iconPrefix}${rel.label ?? ''}`;
    if (fullRelText.trim()) {
      const relFontSize = rel.style?.fontSize ?? 12.5;
      const relFontFamily = rel.style?.fontFamily ?? 'Inter';
      const relBold = rel.style?.bold ?? true;
      const relItalic = rel.style?.italic ?? false;
      const relTextColor = rel.style?.textColor ?? (isDarkTheme ? '#f8fafc' : '#1e293b');
      const relPillFill = rel.style?.fillColor ?? tintForTheme(relColor, isDarkTheme);

      const relLines = fullRelText.split(/\r?\n/);
      const maxLineW = relLines.reduce(
        (acc, line) =>
          Math.max(acc, estimateTextWidth(line, relFontSize, relFontFamily, relBold, relItalic)),
        0,
      );
      const pillW = Math.max(58, maxLineW + 24);
      const lineH = relFontSize * 1.28;
      const pillH = Math.max(24, relLines.length * lineH + 10);
      const rx = Math.min(13, pillH / 2);
      const weight = relBold ? '700' : '500';
      const fStyle = relItalic ? 'italic' : 'normal';
      const tspans = relLines
        .map((line, idx) => {
          const sy = -(relLines.length * lineH) / 2 + relFontSize * 0.86 + idx * lineH;
          return `<tspan x="0" y="${sy.toFixed(2)}">${escapeXml(line || '\u00A0')}</tspan>`;
        })
        .join('');

      labelsAndAttachmentsSvg.push(
        `<g transform="translate(${midPoint.x.toFixed(2)}, ${midPoint.y.toFixed(2)})"><rect x="${(-pillW / 2).toFixed(2)}" y="${(-pillH / 2).toFixed(2)}" width="${pillW.toFixed(2)}" height="${pillH.toFixed(2)}" rx="${rx.toFixed(2)}" fill="${escapeXml(relPillFill)}" stroke="${escapeXml(relColor)}" stroke-width="1.5" /><text text-anchor="middle" font-family="${escapeXml(relFontFamily)}, sans-serif" font-size="${relFontSize}" font-weight="${weight}" font-style="${fStyle}" fill="${escapeXml(relTextColor)}">${tspans}</text></g>`,
      );
    }
  }

  for (const id of visibleIds) {
    const node = doc.nodes[id];
    if (!node) continue;

    // 1. Ветка от родителя к узлу
    if (node.parentId && visibleSet.has(node.parentId)) {
      const parent = doc.nodes[node.parentId];
      if (parent) {
        const curve = computeBranchCurve(
          node,
          parent,
          doc.settings.organicness,
          doc.settings.branchSteepness,
        );
        const { startWidth, endWidth } = getBranchWidths(
          parent,
          doc.settings.branchThickness,
          doc.nodes,
        );
        const polyD = computeTaperedBranchPath(curve, startWidth, endWidth, 28);
        branchesSvg.push(
          `<path d="${polyD}" fill="${escapeXml(node.style.branchColor)}" />`,
        );

        const iconPrefix = node.attachments.icons?.length
          ? node.attachments.icons.join('') + ' '
          : '';
        const displayLabel = `${iconPrefix}${node.text}`;
        if (node.kind === 'organic' && isNonTextContent(node.content)) {
          const unitDims = measureNonTextContentUnit({
            doc,
            content: node.content!,
            explicitFallback: node.fallbackRepresentation,
            surface: 'node-organic',
          });
          const leftSide = isLeftHemisphere(curve);
          const cx = leftSide
            ? node.geometry.x + unitDims.width / 2 + 6
            : node.geometry.x - unitDims.width / 2 - 6;
          const cy = node.geometry.y - unitDims.height / 2 - 7;
          const bgFill = tintForTheme(node.style.branchColor, isDarkTheme);
          const innerSvg = buildStandaloneNonTextContentSvg({
            doc,
            content: node.content!,
            explicitFallback: node.fallbackRepresentation,
            width: unitDims.width - 8,
            height: unitDims.height - 6,
            accentColor: node.style.branchColor,
            textColor: node.style.textColor,
            isDark: isDarkTheme,
            surface: 'node-organic',
            resolveAssetDataUrl: dataUrlForAsset,
          });
          labelsAndAttachmentsSvg.push(
            `<g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)})"><rect x="${(-unitDims.width / 2).toFixed(1)}" y="${(-unitDims.height / 2).toFixed(1)}" width="${unitDims.width.toFixed(1)}" height="${unitDims.height.toFixed(1)}" rx="${Math.min(18, unitDims.height / 2).toFixed(1)}" fill="${escapeXml(bgFill)}" stroke="${escapeXml(node.style.branchColor)}" stroke-width="1.5" />${innerSvg}</g>`,
          );
        } else if (node.kind === 'organic' && displayLabel.trim()) {
          const pathId = `tp-${escapeXml(node.id)}`;
          const guide = computeOrganicTextGuide(
            node,
            parent,
            curve,
            doc.settings.branchThickness,
            displayLabel,
            doc.nodes,
          );
          defs.push(`<path id="${pathId}" d="${guide.pathD}" />`);
          const weight = node.style.bold ? '700' : '400';
          const fStyle = node.style.italic ? 'italic' : 'normal';
          labelsAndAttachmentsSvg.push(
            `<text font-family="${escapeXml(node.style.fontFamily)}, sans-serif" font-size="${node.style.fontSize}" font-weight="${weight}" font-style="${fStyle}" fill="${escapeXml(node.style.textColor)}" text-anchor="middle"><textPath href="#${pathId}" startOffset="${guide.startOffsetPx.toFixed(1)}">${escapeXml(displayLabel)}</textPath></text>`,
          );
        }
      }
    }

    // 2. Прикреплённые изображения на ветке
    for (const img of node.attachments.branchImages) {
      const href = dataUrlForAsset(img.assetId);
      if (href) {
        const cx = node.geometry.x + img.offsetX;
        const cy = node.geometry.y + img.offsetY;
        const ix = (-img.width / 2).toFixed(2);
        const iy = (-img.height / 2).toFixed(2);
        const rot = img.rotation ? ` rotate(${img.rotation.toFixed(2)})` : '';
        labelsAndAttachmentsSvg.push(
          `<g transform="translate(${cx.toFixed(2)}, ${cy.toFixed(2)})${rot}"><image href="${href}" x="${ix}" y="${iy}" width="${img.width}" height="${img.height}" preserveAspectRatio="xMidYMid meet" /></g>`,
        );
      }
    }

    // 3. Box (включая безрамочные медиа/глиф-узлы и заметки-стикеры) или Central Idea
    if (node.kind === 'box') {
      const dims = computeBoxDimensions(node, doc);
      const rot = node.geometry.rotation ?? 0;

      if (isFramelessPresentationNode(node) && isNonTextContent(node.content)) {
        const rotAttr = Math.abs(rot) >= 0.05 ? ` rotate(${rot.toFixed(1)})` : '';
        const innerSvg = buildStandaloneNonTextContentSvg({
          doc,
          content: node.content!,
          explicitFallback: node.fallbackRepresentation,
          width: dims.width,
          height: dims.height,
          accentColor: node.style.branchColor,
          textColor: isDarkTheme ? '#e6edf7' : '#0f172a',
          isDark: isDarkTheme,
          surface: 'sticky-leaflet',
          resolveAssetDataUrl: dataUrlForAsset,
        });
        boxesAndCentralsSvg.push(
          `<g class="free-canvas-node" transform="translate(${node.geometry.x.toFixed(2)}, ${node.geometry.y.toFixed(2)})${rotAttr}">${innerSvg}</g>`,
        );
      } else {
        const x = node.geometry.x - dims.width / 2;
        const y = node.geometry.y - dims.height / 2;
        const fill = node.style.fillColor ?? lightenHex(node.style.branchColor, 0.85);
        const shapeGeom = buildBoxShapeGeometry(
          node.style.boxShape,
          x,
          y,
          dims.width,
          dims.height,
          0,
        );
        const textSpec = getBoxTextLayoutSpec(node.style.boxShape, dims.width, dims.height);
        const boxParts: string[] = [];
        boxParts.push(
          `<path d="${shapeGeom.pathD}" fill="${escapeXml(fill)}" stroke="${escapeXml(node.style.branchColor)}" stroke-width="${node.presentation === 'sticky-note' ? '1.8' : '3'}" stroke-linejoin="${shapeGeom.strokeLinejoin}" />`,
        );
        if (shapeGeom.detailPathD) {
          boxParts.push(
            `<path d="${shapeGeom.detailPathD}" fill="none" stroke="${escapeXml(node.style.branchColor)}" stroke-width="${node.presentation === 'sticky-note' ? '1.4' : '2'}" stroke-linejoin="round" opacity="0.78" />`,
          );
        }
        if (isNonTextContent(node.content)) {
          const innerSvg = buildStandaloneNonTextContentSvg({
            doc,
            content: node.content!,
            explicitFallback: node.fallbackRepresentation,
            width: Math.max(72, dims.width - 16),
            height: Math.max(36, dims.height - 12),
            accentColor: node.style.branchColor,
            textColor: node.style.textColor,
            isDark: isDarkTheme,
            surface: 'node-box',
            resolveAssetDataUrl: dataUrlForAsset,
          });
          boxParts.push(
            `<g transform="translate(${(node.geometry.x + textSpec.offsetX).toFixed(2)}, ${(node.geometry.y + textSpec.offsetY).toFixed(2)})">${innerSvg}</g>`,
          );
        } else {
          renderWrappedNodeText(
            node,
            dims.width,
            boxParts,
            textSpec.align,
            textSpec.innerWidth,
            textSpec.offsetX,
            textSpec.offsetY,
          );
        }
        if (Math.abs(rot) >= 0.05) {
          boxesAndCentralsSvg.push(
            `<g transform="rotate(${rot.toFixed(1)}, ${node.geometry.x.toFixed(2)}, ${node.geometry.y.toFixed(2)})">${boxParts.join('')}</g>`,
          );
        } else {
          boxesAndCentralsSvg.push(...boxParts);
        }
      }
    } else if (node.kind === 'central') {
      const { width: w, height: h } = computeCentralDimensions(node);
      const rot = node.geometry.rotation ?? 0;
      const x = node.geometry.x - w / 2;
      const y = node.geometry.y - h / 2;
      const coverHref = dataUrlForAsset(node.attachments.centralImageAssetId);
      const centralParts: string[] = [];

      if (coverHref) {
        centralParts.push(
          `<image href="${coverHref}" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" preserveAspectRatio="xMidYMid meet" />`,
        );
      } else {
        const centralGeom = buildCentralShapeGeometry(node.style.centralShape, x, y, w, h, 0);
        const centralInnerGeom = buildCentralShapeGeometry(
          node.style.centralShape,
          x,
          y,
          w,
          h,
          -3.2,
        );
        centralParts.push(
          `<path d="${centralGeom.pathD}" fill="${escapeXml(node.style.fillColor ?? '#ffffff')}" stroke="${escapeXml(node.style.branchColor)}" stroke-width="6" stroke-linejoin="${centralGeom.strokeLinejoin}" />`,
        );
        centralParts.push(
          `<path d="${centralInnerGeom.pathD}" fill="none" stroke="${escapeXml(lightenHex(node.style.branchColor, 0.55))}" stroke-width="1.6" stroke-opacity="0.68" stroke-linejoin="${centralInnerGeom.strokeLinejoin}" />`,
        );
      }
      if (isNonTextContent(node.content)) {
        const innerSvg = buildStandaloneNonTextContentSvg({
          doc,
          content: node.content!,
          explicitFallback: node.fallbackRepresentation,
          width: Math.max(88, getCentralTextInnerWidth(node.style.centralShape, w)),
          height: Math.max(48, h - 24),
          accentColor: node.style.branchColor,
          textColor: node.style.textColor,
          isDark: isDarkTheme,
          surface: 'node-central',
          resolveAssetDataUrl: dataUrlForAsset,
        });
        centralParts.push(
          `<g transform="translate(${node.geometry.x.toFixed(2)}, ${node.geometry.y.toFixed(2)})">${innerSvg}</g>`,
        );
      } else {
        renderWrappedNodeText(
          node,
          w,
          centralParts,
          'center',
          coverHref ? Math.max(96, w - 32) : getCentralTextInnerWidth(node.style.centralShape, w),
        );
      }
      if (Math.abs(rot) >= 0.05) {
        boxesAndCentralsSvg.push(
          `<g transform="rotate(${rot.toFixed(1)}, ${node.geometry.x.toFixed(2)}, ${node.geometry.y.toFixed(2)})">${centralParts.join('')}</g>`,
        );
      } else {
        boxesAndCentralsSvg.push(...centralParts);
      }
    }

    // 4. Индикатор свёрнутого поддерева
    if (node.collapsed && node.childrenIds.length > 0) {
      const hiddenCount = getDescendantCount(doc, node.id);
      const pillW = hiddenCount >= 100 ? 40 : hiddenCount >= 10 ? 34 : 30;
      const stroke = escapeXml(node.style.branchColor);
      const badgeFill = isDarkTheme ? '#182132' : '#ffffff';
      const textFill = isDarkTheme ? '#e6edf7' : '#334155';

      if (node.kind === 'central') {
        const cDims = computeCentralDimensions(node);
        const cx = node.geometry.x.toFixed(2);
        const cy = (node.geometry.y + cDims.height / 2 + 6).toFixed(2);
        labelsAndAttachmentsSvg.push(
          `<g transform="translate(${cx}, ${cy})"><rect x="${-pillW / 2}" y="-11" width="${pillW}" height="22" rx="11" fill="${badgeFill}" stroke="${stroke}" stroke-width="2" /><text x="0" y="4" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="${textFill}">+${hiddenCount}</text></g>`,
        );
      } else {
        const exitDir = getNodeExitDirection(doc, node.id);
        const effAngle = getEffectiveNodeGrowthAngle(doc, node.id);
        const ux = Math.cos(effAngle);
        const uy = Math.sin(effAngle);
        const parentNode = node.parentId ? doc.nodes[node.parentId] : undefined;
        const outAnchor = getOutwardGizmoAnchor(node, parentNode, exitDir);
        const stubEndX = outAnchor.x + ux * 8;
        const stubEndY = outAnchor.y + uy * 8;
        const pillRadiusAlong = (Math.abs(ux) * pillW + Math.abs(uy) * 22) / 2;
        const cx = (outAnchor.x + ux * (8 + pillRadiusAlong)).toFixed(2);
        const cy = (outAnchor.y + uy * (8 + pillRadiusAlong)).toFixed(2);
        labelsAndAttachmentsSvg.push(
          `<line x1="${outAnchor.x.toFixed(2)}" y1="${outAnchor.y.toFixed(2)}" x2="${stubEndX.toFixed(2)}" y2="${stubEndY.toFixed(2)}" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" />` +
            `<g transform="translate(${cx}, ${cy})"><rect x="${-pillW / 2}" y="-11" width="${pillW}" height="22" rx="11" fill="${badgeFill}" stroke="${stroke}" stroke-width="2" /><text x="0" y="4" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="${textFill}">+${hiddenCount}</text></g>`,
        );
      }
    }
  }

  const pluginUnderlaysSvg: string[] = [];
  const pluginOverlaysSvg: string[] = [];
  for (const ov of getRegisteredCanvasOverlays()) {
    const layer = ov.renderStandaloneSvgLayer?.({
      doc,
      isDarkTheme,
      resolveAssetDataUrl: dataUrlForAsset,
    });
    if (layer?.underlaySvg) pluginUnderlaysSvg.push(layer.underlaySvg);
    if (layer?.overlaySvg) pluginOverlaysSvg.push(layer.overlaySvg);
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bbox.minX.toFixed(2)} ${bbox.minY.toFixed(2)} ${bbox.width.toFixed(2)} ${bbox.height.toFixed(2)}" width="${Math.round(bbox.width)}" height="${Math.round(bbox.height)}">`,
    `<defs>${defs.join('')}</defs>`,
    `<rect x="${bbox.minX.toFixed(2)}" y="${bbox.minY.toFixed(2)}" width="${bbox.width.toFixed(2)}" height="${bbox.height.toFixed(2)}" fill="${escapeXml(doc.settings.backgroundColor)}" />`,
    ...pluginUnderlaysSvg,
    ...boundariesSvg,
    ...branchesSvg,
    ...relationshipsSvg,
    ...boxesAndCentralsSvg,
    ...labelsAndAttachmentsSvg,
    ...pluginOverlaysSvg,
    `</svg>`,
  ].join('\n');
}

function renderWrappedNodeText(
  node: MindNode,
  boxWidth: number,
  out: string[],
  align: 'left' | 'center',
  customInnerWidth?: number,
  offsetX = 0,
  offsetY = 0,
): void {
  if (!node.text.trim()) return;
  const wrapWidth = customInnerWidth ?? Math.max(60, boxWidth - 28);
  const lines = wrapTextToLines(
    node.text,
    wrapWidth,
    node.style.fontSize,
    node.style.fontFamily,
    node.style.bold,
  );
  const lineHeight = node.style.fontSize * 1.28;
  const totalHeight = lines.length * lineHeight;
  const startY = node.geometry.y + offsetY - totalHeight / 2 + node.style.fontSize * 0.88;
  const anchorX =
    align === 'center'
      ? node.geometry.x + offsetX
      : node.geometry.x - boxWidth / 2 + 14 + offsetX;
  const textAnchor = align === 'center' ? 'middle' : 'start';
  const weight = node.style.bold ? '700' : '500';
  const fStyle = node.style.italic ? 'italic' : 'normal';

  const tspans = lines
    .map(
      (line, idx) =>
        `<tspan x="${anchorX.toFixed(2)}" y="${(startY + idx * lineHeight).toFixed(2)}">${escapeXml(line)}</tspan>`,
    )
    .join('');

  out.push(
    `<text text-anchor="${textAnchor}" font-family="${escapeXml(node.style.fontFamily)}, sans-serif" font-size="${node.style.fontSize}" font-weight="${weight}" font-style="${fStyle}" fill="${escapeXml(node.style.textColor)}">${tspans}</text>`,
  );
}

function computePreviewFocalBox(
  doc: MapDocument,
  visibleIds: string[],
): { minX: number; minY: number; width: number; height: number } {
  const primaryRootId = doc.rootIds[0];
  const primaryRoot = primaryRootId ? doc.nodes[primaryRootId] : undefined;
  if (!primaryRoot) {
    const full = computeMapBoundingBox(doc, 32);
    return { minX: full.minX, minY: full.minY, width: full.width, height: full.height };
  }

  const visibleSet = new Set(visibleIds);
  const focalIds = new Set<string>([primaryRoot.id]);
  const maxRadius = 860;

  for (const lvl1Id of primaryRoot.childrenIds) {
    if (!visibleSet.has(lvl1Id)) continue;
    const n1 = doc.nodes[lvl1Id];
    if (!n1) continue;
    focalIds.add(lvl1Id);
    for (const lvl2Id of n1.childrenIds) {
      if (!visibleSet.has(lvl2Id)) continue;
      const n2 = doc.nodes[lvl2Id];
      if (!n2) continue;
      const dist = Math.hypot(
        n2.geometry.x - primaryRoot.geometry.x,
        n2.geometry.y - primaryRoot.geometry.y,
      );
      if (dist <= maxRadius) {
        focalIds.add(lvl2Id);
      }
    }
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const include = (cx: number, cy: number, w: number, h: number) => {
    minX = Math.min(minX, cx - w / 2);
    maxX = Math.max(maxX, cx + w / 2);
    minY = Math.min(minY, cy - h / 2);
    maxY = Math.max(maxY, cy + h / 2);
  };

  for (const id of focalIds) {
    const node = doc.nodes[id];
    if (!node) continue;
    if (node.kind === 'central') {
      const cDims = computeCentralDimensions(node);
      include(node.geometry.x, node.geometry.y, cDims.width, cDims.height);
    } else if (node.kind === 'box') {
      const dims = computeBoxDimensions(node);
      include(node.geometry.x, node.geometry.y, dims.width, dims.height);
    } else {
      const approxTextW = Math.min(180, Math.max(48, node.text.length * node.style.fontSize * 0.45));
      include(node.geometry.x, node.geometry.y, approxTextW, Math.max(36, node.style.fontSize * 2));
    }
  }

  const pad = 28;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;

  let width = Math.max(420, maxX - minX);
  let height = Math.max(250, maxY - minY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  // Подгоняем пропорции кадра ближе к карточке превью (~1.68:1), чтобы не оставалось огромных пустых полей
  const targetRatio = 1.68;
  if (width / height > targetRatio * 1.35) {
    height = width / (targetRatio * 1.15);
  } else if (width / height < targetRatio * 0.78) {
    width = height * (targetRatio * 0.92);
  }

  return {
    minX: cx - width / 2,
    minY: cy - height / 2,
    width,
    height,
  };
}

export function renderPreviewSvg(doc: MapDocument): string {
  const visibleIds = getVisibleNodeIds(doc);
  const bbox = computePreviewFocalBox(doc, visibleIds);
  const visibleSet = new Set(visibleIds);
  const branchShapes: string[] = [];
  const nodeShapes: string[] = [];

  for (const id of visibleIds) {
    const node = doc.nodes[id];
    if (!node) continue;
    if (node.parentId && visibleSet.has(node.parentId)) {
      const parent = doc.nodes[node.parentId];
      if (parent) {
        const curve = computeBranchCurve(
          node,
          parent,
          doc.settings.organicness,
          doc.settings.branchSteepness,
        );
        const { startWidth, endWidth } = getBranchWidths(
          parent,
          doc.settings.branchThickness,
          doc.nodes,
        );
        const d = computeTaperedBranchPath(
          curve,
          Math.max(startWidth, 7),
          Math.max(endWidth, 3),
          12,
        );
        branchShapes.push(`<path d="${d}" fill="${escapeXml(node.style.branchColor)}" />`);
      }
    }
    if (node.kind === 'central') {
      const { width: w, height: h } = computeCentralDimensions(node);
      const centralGeom = buildCentralShapeGeometry(
        node.style.centralShape,
        node.geometry.x - w / 2,
        node.geometry.y - h / 2,
        w,
        h,
        0,
      );
      const rawFill = node.style.fillColor ?? '#ffffff';
      const isDefaultWhite = rawFill.toLowerCase() === '#ffffff';
      const fillClass = isDefaultWhite ? ' class="preview-central-shape"' : '';
      nodeShapes.push(
        `<path${fillClass} d="${centralGeom.pathD}" fill="${escapeXml(rawFill)}" stroke="${escapeXml(node.style.branchColor)}" stroke-width="7" stroke-linejoin="${centralGeom.strokeLinejoin}" />`,
      );

      if (node.text.trim()) {
        const innerW = getCentralTextInnerWidth(node.style.centralShape, w);
        const previewFontSize = Math.max(18, Math.min(26, node.style.fontSize));
        const lines = wrapTextToLines(
          node.text.trim(),
          innerW,
          previewFontSize,
          node.style.fontFamily,
          true,
        ).slice(0, 2);
        const lineH = previewFontSize * 1.22;
        const startY = node.geometry.y - (lines.length * lineH) / 2 + previewFontSize * 0.86;
        const tspans = lines
          .map((line, idx) => {
            const clipped = line.length > 20 ? `${line.slice(0, 19)}…` : line;
            return `<tspan x="${node.geometry.x.toFixed(1)}" y="${(startY + idx * lineH).toFixed(1)}">${escapeXml(clipped)}</tspan>`;
          })
          .join('');
        nodeShapes.push(
          `<text class="preview-central-label" text-anchor="middle" font-family="Inter, sans-serif" font-size="${previewFontSize}" font-weight="700" fill="${escapeXml(node.style.textColor || '#0f172a')}">${tspans}</text>`,
        );
      }
    } else if (node.kind === 'box') {
      const dims = computeBoxDimensions(node);
      const shapeGeom = buildBoxShapeGeometry(
        node.style.boxShape,
        node.geometry.x - dims.width / 2,
        node.geometry.y - dims.height / 2,
        dims.width,
        dims.height,
        0,
      );
      nodeShapes.push(
        `<path class="preview-box-shape" d="${shapeGeom.pathD}" fill="${escapeXml(node.style.fillColor ?? '#eef8ff')}" stroke="${escapeXml(node.style.branchColor)}" stroke-width="3.5" stroke-linejoin="${shapeGeom.strokeLinejoin}" />`,
      );
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bbox.minX.toFixed(1)} ${bbox.minY.toFixed(1)} ${bbox.width.toFixed(1)} ${bbox.height.toFixed(1)}" preserveAspectRatio="xMidYMid meet">${branchShapes.join('')}${nodeShapes.join('')}</svg>`;
}
