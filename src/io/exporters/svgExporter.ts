import {
  computeRelationshipCurve,
  computeSubtreeCloudPath,
} from '../../core/geometry/annotations';
import { computeBranchCurve, cubicToSvgPath } from '../../core/geometry/bezier';
import {
  buildBoxShapeGeometry,
  buildCentralShapeGeometry,
  getBoxTextLayoutSpec,
  getCentralTextInnerWidth,
} from '../../core/geometry/boxShapes';
import { computeTaperedBranchPath, getBranchWidths } from '../../core/geometry/taperedPolygon';
import {
  computeBoxDimensions,
  computeCentralDimensions,
  computeMapBoundingBox,
  computeOrganicTextGuide,
  estimateTextWidth,
  wrapTextToLines,
} from '../../core/geometry/textLayout';
import { getDescendantCount, getVisibleNodeIds } from '../../core/model/document';
import { lightenHex, tintForTheme } from '../../core/model/palettes';
import type { MapDocument, MindNode } from '../../core/model/types';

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
    `<marker id="exp-rel-arrow" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto"><path d="M 1 1 L 8 4.5 L 1 8 Z" fill="#65a30d" /></marker>`,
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
    const { curve, midPoint } = computeRelationshipCurve(src, tgt, rel.curvatureOffset ?? -60);
    const relColor = rel.color || '#65a30d';
    const safeRelId = escapeXml(rel.id);
    const endMarkerId = `exp-rel-end-${safeRelId}`;
    const startMarkerId = `exp-rel-start-${safeRelId}`;
    defs.push(
      `<marker id="${endMarkerId}" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto"><path d="M 1 1 L 8 4.5 L 1 8 Z" fill="${escapeXml(relColor)}" /></marker>`,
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
        `<marker id="${startMarkerId}" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto-start-reverse"><path d="M 1 1 L 8 4.5 L 1 8 Z" fill="${escapeXml(relColor)}" /></marker>`,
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
        const curve = computeBranchCurve(node, parent, doc.settings.organicness);
        const { startWidth, endWidth } = getBranchWidths(parent, doc.settings.branchThickness);
        const polyD = computeTaperedBranchPath(curve, startWidth, endWidth, 28);
        branchesSvg.push(
          `<path d="${polyD}" fill="${escapeXml(node.style.branchColor)}" />`,
        );

        const iconPrefix = node.attachments.icons?.length
          ? node.attachments.icons.join('') + ' '
          : '';
        const displayLabel = `${iconPrefix}${node.text}`;
        if (node.kind === 'organic' && displayLabel.trim()) {
          const pathId = `tp-${escapeXml(node.id)}`;
          const guide = computeOrganicTextGuide(
            node,
            parent,
            curve,
            doc.settings.branchThickness,
            displayLabel,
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

    // 3. Box или Central Idea
    if (node.kind === 'box') {
      const dims = computeBoxDimensions(node);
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
      boxesAndCentralsSvg.push(
        `<path d="${shapeGeom.pathD}" fill="${escapeXml(fill)}" stroke="${escapeXml(node.style.branchColor)}" stroke-width="3" stroke-linejoin="${shapeGeom.strokeLinejoin}" />`,
      );
      if (shapeGeom.detailPathD) {
        boxesAndCentralsSvg.push(
          `<path d="${shapeGeom.detailPathD}" fill="none" stroke="${escapeXml(node.style.branchColor)}" stroke-width="2" stroke-linejoin="round" opacity="0.78" />`,
        );
      }
      renderWrappedNodeText(
        node,
        dims.width,
        boxesAndCentralsSvg,
        textSpec.align,
        textSpec.innerWidth,
        textSpec.offsetX,
        textSpec.offsetY,
      );
    } else if (node.kind === 'central') {
      const { width: w, height: h } = computeCentralDimensions(node);
      const x = node.geometry.x - w / 2;
      const y = node.geometry.y - h / 2;
      const coverHref = dataUrlForAsset(node.attachments.centralImageAssetId);

      if (coverHref) {
        boxesAndCentralsSvg.push(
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
        boxesAndCentralsSvg.push(
          `<path d="${centralGeom.pathD}" fill="${escapeXml(node.style.fillColor ?? '#ffffff')}" stroke="${escapeXml(node.style.branchColor)}" stroke-width="6" stroke-linejoin="${centralGeom.strokeLinejoin}" />`,
        );
        boxesAndCentralsSvg.push(
          `<path d="${centralInnerGeom.pathD}" fill="none" stroke="${escapeXml(lightenHex(node.style.branchColor, 0.55))}" stroke-width="1.6" stroke-opacity="0.68" stroke-linejoin="${centralInnerGeom.strokeLinejoin}" />`,
        );
      }
      renderWrappedNodeText(
        node,
        w,
        boxesAndCentralsSvg,
        'center',
        coverHref ? Math.max(96, w - 32) : getCentralTextInnerWidth(node.style.centralShape, w),
      );
    }

    // 4. Индикатор свёрнутого поддерева
    if (node.collapsed && node.childrenIds.length > 0) {
      const hiddenCount = getDescendantCount(doc, node.id);
      const cx = node.geometry.x.toFixed(2);
      const cy = node.geometry.y.toFixed(2);
      labelsAndAttachmentsSvg.push(
        `<g transform="translate(${cx}, ${cy})"><rect x="-15" y="-11" width="30" height="22" rx="11" fill="#ffffff" stroke="${escapeXml(node.style.branchColor)}" stroke-width="2" /><text x="0" y="4" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="#334155">+${hiddenCount}</text></g>`,
      );
    }
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bbox.minX.toFixed(2)} ${bbox.minY.toFixed(2)} ${bbox.width.toFixed(2)} ${bbox.height.toFixed(2)}" width="${Math.round(bbox.width)}" height="${Math.round(bbox.height)}">`,
    `<defs>${defs.join('')}</defs>`,
    `<rect x="${bbox.minX.toFixed(2)}" y="${bbox.minY.toFixed(2)}" width="${bbox.width.toFixed(2)}" height="${bbox.height.toFixed(2)}" fill="${escapeXml(doc.settings.backgroundColor)}" />`,
    ...boundariesSvg,
    ...branchesSvg,
    ...relationshipsSvg,
    ...boxesAndCentralsSvg,
    ...labelsAndAttachmentsSvg,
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

export function renderPreviewSvg(doc: MapDocument): string {
  const bbox = computeMapBoundingBox(doc, 50);
  const visibleIds = getVisibleNodeIds(doc);
  const visibleSet = new Set(visibleIds);
  const shapes: string[] = [];

  for (const id of visibleIds) {
    const node = doc.nodes[id];
    if (!node) continue;
    if (node.parentId && visibleSet.has(node.parentId)) {
      const parent = doc.nodes[node.parentId];
      if (parent) {
        const curve = computeBranchCurve(node, parent, doc.settings.organicness);
        const { startWidth, endWidth } = getBranchWidths(parent, doc.settings.branchThickness);
        const d = computeTaperedBranchPath(curve, startWidth, endWidth, 12);
        shapes.push(`<path d="${d}" fill="${escapeXml(node.style.branchColor)}" />`);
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
      shapes.push(
        `<path d="${centralGeom.pathD}" fill="${escapeXml(node.style.fillColor ?? '#ffffff')}" stroke="${escapeXml(node.style.branchColor)}" stroke-width="6" stroke-linejoin="${centralGeom.strokeLinejoin}" />`,
      );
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
      shapes.push(
        `<path d="${shapeGeom.pathD}" fill="${escapeXml(node.style.fillColor ?? '#eef8ff')}" stroke="${escapeXml(node.style.branchColor)}" stroke-width="3" stroke-linejoin="${shapeGeom.strokeLinejoin}" />`,
      );
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bbox.minX.toFixed(1)} ${bbox.minY.toFixed(1)} ${bbox.width.toFixed(1)} ${bbox.height.toFixed(1)}">${shapes.join('')}</svg>`;
}
