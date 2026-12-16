import {
  getNodeContent,
  isNonTextContent,
  resolveContentDisplaySummary,
} from '../model/content';
import {
  getSubtreeIds,
  getVisibleNodeIds,
  isFramelessPresentationNode,
} from '../model/document';
import type { MapDocument, MindNode, Point } from '../model/types';
import { getRegisteredCanvasOverlays } from '../plugins/registry';
import { measureNonTextContentUnit } from './fallbackVisuals';
import {
  type CubicBezier,
  computeBranchCurve,
  cubicToSvgPath,
  estimateCurveLength,
  evalCubic,
  evalCubicTangent,
  getNodeExitDirection,
  getTargetCanopyArrivalTurnAngle,
  hasExplicitGrowthAngle,
  isNonHorizontalGrowthAngle,
} from './bezier';
import {
  getCalloutTailHeight,
  getCentralTextInnerWidth,
  resolveBoxShape,
  resolveCentralShape,
} from './boxShapes';
import { evalBranchWidthAt, getBranchWidths } from './taperedPolygon';

export function isLeftHemisphere(curve: CubicBezier): boolean {
  const dx = curve.p3.x - curve.p0.x;
  if (Math.abs(dx) > 0.5) {
    return dx < 0;
  }
  const midDx = (curve.c1.x + curve.c2.x) * 0.5 - curve.p0.x;
  return midDx < -0.5;
}

/**
 * Единое правило выбора стороны и направления чтения SVG `<textPath>` на органической ветке:
 * - `false` → чтение от родителя к кончику (p0 → p3), нормаль текста `(tan.y, -tan.x)`;
 * - `true`  → реверс пути (p3 → p0), чтобы левые и нисходящие ветви не переворачивались вверх ногами.
 *
 * Внутри вертикально ориентированных крон (±90°, |cos(parentAngle)| <= 0.38) все сиблинги веера
 * сохраняют единое направление чтения снизу вверх (стандарт ISO 128), чтобы соседние ветви слева
 * и справа от вертикальной оси не переворачивались на 180° друг относительно друга и не сталкивали
 * свои подписи лицом к лицу в один межветвевой зазор.
 */
export function resolveOrganicTextLeftSide(
  curve: CubicBezier,
  midShelfTan: Point,
  parentGrowthAngle?: number,
): boolean {
  if (
    isNonHorizontalGrowthAngle(parentGrowthAngle) &&
    Math.abs(Math.cos(parentGrowthAngle!)) <= 0.38 &&
    Math.abs(midShelfTan.x) <= 0.72
  ) {
    return Math.sin(parentGrowthAngle!) > 0;
  }
  const readingProj = 0.94 * midShelfTan.x - 0.34 * midShelfTan.y;
  if (Math.abs(readingProj) > 0.04) {
    return readingProj < 0;
  }
  return isLeftHemisphere(curve);
}

export function computeTextPathD(curve: CubicBezier): string {
  if (!isLeftHemisphere(curve)) {
    return cubicToSvgPath(curve);
  }
  return cubicToSvgPath({
    p0: curve.p3,
    c1: curve.c2,
    c2: curve.c1,
    p3: curve.p0,
  });
}

export interface OrganicTextGuide {
  reversed: boolean;
  pathD: string;
  /** Baseline in reading order, including the tangent extension. */
  points: readonly Point[];
  textWidth: number;
  startOffsetPx: number;
  shelfLength: number;
  runwayLen: number;
  tStart: number;
  tEnd: number;
}

/**
 * Строит направляющую для <textPath> строго НАД верхним контуром сужающейся ветки
 * (с учётом толщины w(t)/2 + зазор), за пределами овала Центральной идеи и вдали от узла веера дочерних веток.
 * На крутых S-коленах с длинным текстом адаптивно расширяет полку [tStart, tEnd] вдоль реальной кривой ветки,
 * чтобы первые/последние буквы никогда не свисали в пустоту за кончик ветки p3.
 */
export function computeOrganicTextGuide(
  node: MindNode,
  parent: MindNode,
  curve: CubicBezier,
  branchThickness: [number, number, number],
  displayLabel?: string,
  nodesMap?: Record<string, MindNode>,
): OrganicTextGuide {
  const { startWidth, endWidth } = getBranchWidths(parent, branchThickness, nodesMap);
  const hasExpandedFoldAtTip = node.childrenIds.length > 0 && !node.collapsed;
  const hasArrivalBend = getTargetCanopyArrivalTurnAngle(node, parent) > 0.45;

  let minTStart = 0.08;
  let preferredTStart = 0.16;
  const preferredTEnd = hasArrivalBend
    ? 0.80
    : parent.kind === 'central'
      ? hasExpandedFoldAtTip
        ? 0.93
        : 0.965
      : hasExpandedFoldAtTip
        ? 0.94
        : 0.975;
  const maxTEnd = hasArrivalBend
    ? 0.90
    : parent.kind === 'central'
      ? hasExpandedFoldAtTip
        ? 0.95
        : 0.992
      : hasExpandedFoldAtTip
        ? 0.955
        : 0.994;

  if (parent.kind === 'central') {
    const centralDims = computeCentralDimensions(parent);
    const cx = parent.geometry.x;
    const cy = parent.geometry.y;
    const rx = centralDims.width * 0.5 + 16;
    const ry = centralDims.height * 0.5 + 12;

    let foundExit = 0.24;
    for (let step = 1; step <= 36; step++) {
      const t = (step / 48) * 0.9;
      const pt = evalCubic(curve, t);
      const normDist =
        ((pt.x - cx) * (pt.x - cx)) / (rx * rx) +
        ((pt.y - cy) * (pt.y - cy)) / (ry * ry);
      if (normDist >= 1) {
        foundExit = t;
        break;
      }
    }
    minTStart = Math.min(0.66, Math.max(0.16, foundExit));
    preferredTStart = minTStart;
  } else {
    // Отступаем от кружка сворачивания «−» родительской ветки в точке p0 (~16 px)
    let junctionClearT = 0.08;
    for (let step = 1; step <= 18; step++) {
      const candT = 0.05 + (0.35 * step) / 18;
      const pt = evalCubic(curve, candT);
      if (Math.hypot(pt.x - curve.p0.x, pt.y - curve.p0.y) >= 16) {
        junctionClearT = candT;
        break;
      }
    }
    minTStart = Math.max(0.08, junctionClearT);
    preferredTStart = Math.max(0.16, minTStart);

    // Если ветка сама изгибается на входе в повёрнутую крону, размещаем текст на прямом среднем участке ствола
    // до финального радиуса поворота у p3; иначе на S-коленах под-веток ищем пологую верхнюю полку
    if (hasArrivalBend) {
      preferredTStart = Math.max(preferredTStart, 0.24);
    } else {
      if (parent.childrenIds.length >= 2) {
        // В многоветочных веерах выносим короткие/средние подписи из узкого горла расхождения у хаба p0
        // на единый внешний радиальный пояс веера (длинные фразы автоматически раскрываются к minTStart ниже)
        preferredTStart = Math.max(preferredTStart, parent.childrenIds.length >= 3 ? 0.38 : 0.28);
      }
      const rotAngle = parent.geometry.growthAngle;
      if (isNonHorizontalGrowthAngle(rotAngle)) {
        const ux = Math.cos(rotAngle!);
        const uy = Math.sin(rotAngle!);
        const dx = curve.p3.x - curve.p0.x;
        const dy = curve.p3.y - curve.p0.y;
        const dLateral = Math.abs(-dx * uy + dy * ux);
        if (dLateral > 16) {
          let shelfT = 0.48;
          for (let step = 0; step <= 18; step++) {
            const candT = 0.16 + (0.34 * step) / 18;
            const tan = evalCubicTangent(curve, candT);
            const tanAlong = Math.abs(tan.x * ux + tan.y * uy);
            const tanLateral = Math.abs(-tan.x * uy + tan.y * ux);
            const slope = tanLateral / Math.max(0.18, tanAlong);
            if (slope <= 0.58) {
              shelfT = candT;
              break;
            }
          }
          preferredTStart = Math.max(preferredTStart, shelfT);
        }
      } else {
        const dy = Math.abs(curve.p3.y - curve.p0.y);
        if (dy > 16) {
          let shelfT = 0.48;
          for (let step = 0; step <= 18; step++) {
            const candT = 0.16 + (0.34 * step) / 18;
            const tan = evalCubicTangent(curve, candT);
            const slope = Math.abs(tan.y) / Math.max(0.18, Math.abs(tan.x));
            if (slope <= 0.58) {
              shelfT = candT;
              break;
            }
          }
          preferredTStart = Math.max(preferredTStart, shelfT);
        }
      }
    }
  }

  const midShelfTan = evalCubicTangent(curve, (preferredTStart + preferredTEnd) * 0.5);
  const parentGrowthAngle = parent.kind !== 'central' ? parent.geometry.growthAngle : undefined;
  const effectiveLeftSide = resolveOrganicTextLeftSide(curve, midShelfTan, parentGrowthAngle);

  const samplesCount = 18;
  const textClearance = 6.5;

  const sampleShelf = (
    rawT0: number,
    rawT1: number,
  ): { orderedShelf: Point[]; shelfLength: number; t0: number; t1: number } => {
    const t1 = Math.max(0.2, Math.min(0.996, rawT1));
    const t0 = Math.max(0.04, Math.min(rawT0, t1 - 0.05));
    const rawShelfPoints: Point[] = [];

    for (let i = 0; i <= samplesCount; i++) {
      const u = i / samplesCount;
      const t = t0 + (t1 - t0) * u;
      const basePt = evalCubic(curve, t);
      const tan = evalCubicTangent(curve, t);

      // Касательная в направлении чтения (без переворота текста вверх ногами)
      const readTx = effectiveLeftSide ? -tan.x : tan.x;
      const readTy = effectiveLeftSide ? -tan.y : tan.y;

      // Нормаль стороны глифа SVG <textPath> (непрерывная вдоль всей полки без разрывов на вертикали)
      const upX = readTy;
      const upY = -readTx;

      const halfWidth = evalBranchWidthAt(startWidth, endWidth, t) * 0.5;
      const offset = halfWidth + textClearance;

      rawShelfPoints.push({
        x: basePt.x + upX * offset,
        y: basePt.y + upY * offset,
      });
    }

    const orderedShelf = effectiveLeftSide ? [...rawShelfPoints].reverse() : rawShelfPoints;
    let shelfLength = 0;
    for (let i = 1; i < orderedShelf.length; i++) {
      shelfLength += Math.hypot(
        orderedShelf[i]!.x - orderedShelf[i - 1]!.x,
        orderedShelf[i]!.y - orderedShelf[i - 1]!.y,
      );
    }

    return { orderedShelf, shelfLength, t0, t1 };
  };

  const labelText = (displayLabel ?? node.text).trim();
  const rawTextWidth = estimateTextWidth(
    labelText,
    node.style.fontSize,
    node.style.fontFamily,
    node.style.bold,
    node.style.italic,
  );
  // Компенсируем посимвольную раскладку SVG <textPath> без лигатурного кернинга на выпуклых дугах (+4.5%)
  const effectiveTextWidth = rawTextWidth > 0 ? Math.ceil(rawTextWidth * 1.045) : 0;
  const tipPad = hasExpandedFoldAtTip ? 6 : 5;
  const innerPad = 5;
  const neededShelfLen = effectiveTextWidth + tipPad + innerPad;

  let chosen = sampleShelf(preferredTStart, preferredTEnd);
  if (
    effectiveTextWidth > 0 &&
    chosen.shelfLength < neededShelfLen &&
    (preferredTStart > minTStart + 0.005 || preferredTEnd < maxTEnd - 0.005)
  ) {
    const maxExpanded = sampleShelf(minTStart, maxTEnd);
    if (maxExpanded.shelfLength <= neededShelfLen) {
      chosen = maxExpanded;
    } else {
      let lo = 0;
      let hi = 1;
      let best = maxExpanded;
      for (let iter = 0; iter < 5; iter++) {
        const mid = (lo + hi) * 0.5;
        const candT0 = preferredTStart + mid * (minTStart - preferredTStart);
        const candT1 = preferredTEnd + mid * (maxTEnd - preferredTEnd);
        const cand = sampleShelf(candT0, candT1);
        if (cand.shelfLength >= neededShelfLen) {
          best = cand;
          hi = mid;
        } else {
          lo = mid;
        }
      }
      chosen = best;
    }
  }

  const { orderedShelf, shelfLength, t0: tStart, t1: tEnd } = chosen;

  // Внешний касательный «карман» 140px со стороны кончика ветки не даёт SVG <textPath>
  // отрезать крайние глифы на экстремально коротких вручную сжатых/импортированных ветках
  const runwayLen = 140;
  const fullPoints: Point[] = [];

  if (effectiveLeftSide) {
    const pFirst = orderedShelf[0]!;
    const pSecond = orderedShelf[1] ?? { x: pFirst.x + 1, y: pFirst.y };
    const dx = pFirst.x - pSecond.x;
    const dy = pFirst.y - pSecond.y;
    const dLen = Math.hypot(dx, dy) || 1;
    fullPoints.push({
      x: pFirst.x + (dx / dLen) * runwayLen,
      y: pFirst.y + (dy / dLen) * runwayLen,
    });
    fullPoints.push(...orderedShelf);
  } else {
    fullPoints.push(...orderedShelf);
    const pLast = orderedShelf[orderedShelf.length - 1]!;
    const pPrev = orderedShelf[orderedShelf.length - 2] ?? { x: pLast.x - 1, y: pLast.y };
    const dx = pLast.x - pPrev.x;
    const dy = pLast.y - pPrev.y;
    const dLen = Math.hypot(dx, dy) || 1;
    fullPoints.push({
      x: pLast.x + (dx / dLen) * runwayLen,
      y: pLast.y + (dy / dLen) * runwayLen,
    });
  }

  const f = (n: number) => n.toFixed(2);
  const pathParts = [`M ${f(fullPoints[0]!.x)} ${f(fullPoints[0]!.y)}`];
  for (let i = 1; i < fullPoints.length; i++) {
    pathParts.push(`L ${f(fullPoints[i]!.x)} ${f(fullPoints[i]!.y)}`);
  }

  let startOffsetPx: number;
  if (effectiveLeftSide) {
    // Видимая ветка занимает интервал [runwayLen (внешний кончик p3), runwayLen + shelfLength (внутренний край у родителя)]
    const idealCenter = runwayLen + shelfLength * 0.5;
    const minTipSafeCenter = runwayLen + effectiveTextWidth * 0.5 + tipPad;
    const maxInnerSafeCenter = runwayLen + shelfLength - effectiveTextWidth * 0.5 - innerPad;
    if (minTipSafeCenter <= maxInnerSafeCenter) {
      startOffsetPx = Math.max(minTipSafeCenter, Math.min(idealCenter, maxInnerSafeCenter));
    } else {
      const maxHardInner = runwayLen + shelfLength - effectiveTextWidth * 0.5 - 1;
      startOffsetPx = Math.max(effectiveTextWidth * 0.5 + 4, maxHardInner);
    }
  } else {
    // Видимая ветка занимает интервал [0 (внутренний край у родителя), shelfLength (внешний кончик p3)]
    const idealCenter = shelfLength * 0.5;
    const minInnerSafeCenter = effectiveTextWidth * 0.5 + innerPad;
    const maxTipSafeCenter = shelfLength - effectiveTextWidth * 0.5 - tipPad;
    if (minInnerSafeCenter <= maxTipSafeCenter) {
      startOffsetPx = Math.max(minInnerSafeCenter, Math.min(idealCenter, maxTipSafeCenter));
    } else {
      startOffsetPx = Math.max(effectiveTextWidth * 0.5 + 1, idealCenter);
    }
  }

  return {
    reversed: effectiveLeftSide,
    pathD: pathParts.join(' '),
    points: fullPoints,
    textWidth: effectiveTextWidth,
    startOffsetPx,
    shelfLength,
    runwayLen,
    tStart,
    tEnd,
  };
}

let sharedMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (sharedMeasureCtx !== undefined) {
    return sharedMeasureCtx;
  }
  if (
    typeof document === 'undefined' ||
    (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
  ) {
    sharedMeasureCtx = null;
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    sharedMeasureCtx = canvas.getContext('2d');
  } catch {
    sharedMeasureCtx = null;
  }
  return sharedMeasureCtx;
}

export function estimateTextWidth(
  text: string,
  fontSize: number,
  fontFamily = 'Helvetica Neue',
  bold = false,
  italic = false,
): number {
  if (!text) return 0;
  const ctx = getMeasureContext();
  if (ctx) {
    const weight = bold ? '700' : '400';
    const style = italic ? 'italic' : 'normal';
    ctx.font = `${style} ${weight} ${fontSize}px "${fontFamily}", sans-serif`;
    const measured = ctx.measureText(text).width;
    if (measured > 0) {
      return measured;
    }
  }
  // Надёжная эвристика для кириллицы/латиницы в среде без Canvas (jsdom / SSR)
  const boldFactor = bold ? 1.08 : 1.0;
  let units = 0;
  for (const ch of text) {
    if (ch === ' ') units += 0.32;
    else if ('шщмюжфШЩМЮЖФWM@%'.includes(ch)) units += 0.82;
    else if ('iIl1.,:;!|()[]'.includes(ch)) units += 0.32;
    else if (ch >= 'А' && ch <= 'Я') units += 0.68;
    else if (ch >= 'A' && ch <= 'Z') units += 0.66;
    else units += 0.56;
  }
  return units * fontSize * boldFactor;
}

export function wrapTextToLines(
  text: string,
  maxLineWidth: number,
  fontSize: number,
  fontFamily = 'Helvetica Neue',
  bold = false,
): string[] {
  const paragraphs = (text || '').split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let currentLine = words[0] ?? '';

    for (let i = 1; i < words.length; i++) {
      const candidate = `${currentLine} ${words[i]}`;
      if (estimateTextWidth(candidate, fontSize, fontFamily, bold) <= maxLineWidth) {
        currentLine = candidate;
      } else {
        lines.push(currentLine);
        currentLine = words[i]!;
      }
    }
    lines.push(currentLine);
  }

  return lines.length > 0 ? lines : [''];
}

const EMPTY_MEASURE_DOC = {
  schemaVersion: 1,
  id: '',
  meta: { title: '', createdAt: '', updatedAt: '' },
  settings: {
    backgroundColor: '#ffffff',
    palette: [],
    branchThickness: [16, 9, 5],
    levelFontSizes: [28, 20, 16, 14],
    gridVisible: true,
    controlPointsVisible: false,
    organicness: 0,
  },
  viewport: { x: 0, y: 0, zoom: 1 },
  rootIds: [],
  nodes: {},
  assets: {},
} as MapDocument;

export function computeBoxDimensions(
  node: MindNode,
  doc?: MapDocument,
): { width: number; height: number } {
  const frameless = isFramelessPresentationNode(node);
  if (node.geometry.userSized && node.geometry.width && node.geometry.height) {
    return {
      width: Math.max(frameless ? 36 : 72, node.geometry.width),
      height: Math.max(36, node.geometry.height),
    };
  }

  if (frameless && isNonTextContent(node.content)) {
    const unit = measureNonTextContentUnit({
      doc: doc ?? EMPTY_MEASURE_DOC,
      content: node.content!,
      explicitFallback: node.fallbackRepresentation,
      surface: 'sticky-leaflet',
    });
    return {
      width: Math.max(44, Math.min(260, unit.width)),
      height: Math.max(38, Math.min(206, unit.height)),
    };
  }

  const shape = resolveBoxShape(node.style.boxShape);
  if (isNonTextContent(node.content)) {
    const unit = measureNonTextContentUnit({
      doc: doc ?? EMPTY_MEASURE_DOC,
      content: node.content!,
      explicitFallback: node.fallbackRepresentation,
      surface: 'node-box',
    });
    const padW = shape === 'diamond' ? Math.round(unit.width * 0.55) : shape === 'cloud' || shape === 'hexagon' ? 36 : 20;
    const padH = shape === 'diamond' ? Math.round(unit.height * 0.6) : shape === 'callout' ? 34 : 18;
    return {
      width: Math.max(114, unit.width + padW),
      height: Math.max(54, unit.height + padH),
    };
  }

  if (node.presentation === 'sticky-note') {
    const cleaned = node.text.trim() || 'Заметка…';
    const paragraphs = cleaned.split(/\r?\n/);
    const maxSingleLine = paragraphs.reduce(
      (acc, line) =>
        Math.max(
          acc,
          estimateTextWidth(
            line || ' ',
            node.style.fontSize,
            node.style.fontFamily,
            node.style.bold,
          ),
        ),
      0,
    );
    const width = Math.max(116, Math.min(198, Math.ceil(maxSingleLine + 38)));
    const innerWidth = Math.max(60, width - 34);
    const lines = wrapTextToLines(
      cleaned,
      innerWidth,
      node.style.fontSize,
      node.style.fontFamily,
      node.style.bold,
    );
    const lineHeight = Math.round(node.style.fontSize * 1.34);
    const height = Math.max(44, Math.ceil(lines.length * lineHeight + 20));
    return { width, height };
  }

  const baseWidth = node.geometry.width ?? 180;
  const singleLineWidth = estimateTextWidth(
    node.text,
    node.style.fontSize,
    node.style.fontFamily,
    node.style.bold,
  );

  // Для стандартных прямоугольников сохраняем точную историческую формулу расчёта
  if (shape === 'rounded' || shape === 'rect') {
    const targetWidth = Math.max(
      110,
      Math.min(340, Math.max(baseWidth, Math.min(300, singleLineWidth + 32))),
    );
    const innerWidth = Math.max(76, targetWidth - 28);
    const lines = wrapTextToLines(
      node.text,
      innerWidth,
      node.style.fontSize,
      node.style.fontFamily,
      node.style.bold,
    );
    const lineHeight = Math.round(node.style.fontSize * 1.32);
    const computedHeight = Math.max(
      node.geometry.height ?? 42,
      lines.length * lineHeight + 20,
    );

    return {
      width: targetWidth,
      height: computedHeight,
    };
  }

  // Геометрически-адаптивные отступы для фигурных блоков (ромб, гексагон, облако и др.)
  const lineHeight = Math.round(node.style.fontSize * 1.32);

  if (shape === 'diamond') {
    const contentWidth = Math.max(86, Math.min(210, singleLineWidth + 16));
    const lines = wrapTextToLines(
      node.text,
      contentWidth,
      node.style.fontSize,
      node.style.fontFamily,
      node.style.bold,
    );
    const contentHeight = lines.length * lineHeight + 12;
    const width = Math.max(
      154,
      Math.min(380, Math.max(baseWidth, Math.round(contentWidth * 1.62 + 24))),
    );
    const height = Math.max(
      node.geometry.height ?? 78,
      Math.round(contentHeight * 1.72 + 18),
    );
    return { width, height };
  }

  const extraX =
    shape === 'hexagon'
      ? 56
      : shape === 'parallelogram'
        ? 52
        : shape === 'pill'
          ? 48
          : shape === 'cloud'
            ? 50
            : shape === 'note'
              ? 40
              : 32; // callout

  const targetWidth = Math.max(
    120,
    Math.min(360, Math.max(baseWidth, Math.min(320, singleLineWidth + extraX))),
  );
  const innerWidth = Math.max(72, targetWidth - extraX + 6);
  const lines = wrapTextToLines(
    node.text,
    innerWidth,
    node.style.fontSize,
    node.style.fontFamily,
    node.style.bold,
  );
  const extraY =
    shape === 'cloud'
      ? 34
      : shape === 'callout'
        ? 22 + getCalloutTailHeight(lines.length * lineHeight + 34)
        : shape === 'note'
          ? 26
          : 22;
  const computedHeight = Math.max(
    node.geometry.height ?? (shape === 'cloud' ? 56 : shape === 'callout' ? 54 : 44),
    Math.round(lines.length * lineHeight + extraY),
  );

  return {
    width: targetWidth,
    height: computedHeight,
  };
}

export function computeCentralDimensions(node: MindNode): { width: number; height: number } {
  const baseW = node.geometry.width ?? 220;
  const baseH = node.geometry.height ?? 124;
  if (node.geometry.userSized || node.attachments.centralImageAssetId) {
    return { width: baseW, height: baseH };
  }

  const shape = resolveCentralShape(node.style.centralShape);
  const iconPrefix = node.attachments.icons?.length ? node.attachments.icons.join('') + ' ' : '';
  const fullText = `${iconPrefix}${node.text}`;
  const innerW = getCentralTextInnerWidth(shape, baseW);
  const lines = wrapTextToLines(
    fullText,
    innerW,
    node.style.fontSize,
    node.style.fontFamily,
    node.style.bold,
  );
  const lineHeight = node.style.fontSize * 1.28;
  const textH = lines.length * lineHeight;

  const minH =
    shape === 'diamond'
      ? Math.round(textH * 1.62 + 34)
      : shape === 'cloud'
        ? Math.round(textH + 54)
        : shape === 'ellipse'
          ? Math.round(textH + 46)
          : Math.round(textH + 38);

  return {
    width: baseW,
    height: Math.max(baseH, minH),
  };
}

export interface SpeedPillMetrics {
  pillW: number;
  pillH: number;
  pillX: number;
  pillY: number;
  centerX: number;
  innerAnchorX: number;
  outerAnchorX: number;
  exitDir: 1 | -1;
  fontSize: number;
  displayLabel: string;
  clippedLabel: string;
}

export function computeSpeedPillMetrics(
  doc: Pick<MapDocument, 'nodes' | 'settings'>,
  node: MindNode,
  exitDirOverride?: 1 | -1,
): SpeedPillMetrics {
  const iconPrefix = node.attachments.icons?.length ? node.attachments.icons.join('') + ' ' : '';
  const displayLabel = isNonTextContent(node.content)
    ? `${iconPrefix}${resolveContentDisplaySummary(getNodeContent(node), node.fallbackRepresentation)}`
    : `${iconPrefix}${node.text}`;
  const clippedLabel = displayLabel.length > 34 ? `${displayLabel.slice(0, 33)}…` : displayLabel;
  const fontSize = Math.min(18, Math.max(13, node.style.fontSize - 2));
  const textW = estimateTextWidth(
    clippedLabel || '…',
    fontSize,
    node.style.fontFamily,
    node.style.bold,
  );
  const pillW = Math.max(76, Math.min(280, textW + 28));
  const pillH = Math.max(32, fontSize + 16);
  const exitDir = exitDirOverride ?? getNodeExitDirection(doc, node.id);
  const pillX = exitDir === -1 ? node.geometry.x : node.geometry.x - pillW;
  const pillY = node.geometry.y - pillH / 2;

  return {
    pillW,
    pillH,
    pillX,
    pillY,
    centerX: pillX + pillW / 2,
    innerAnchorX: node.geometry.x - exitDir * pillW,
    outerAnchorX: node.geometry.x,
    exitDir,
    fontSize,
    displayLabel,
    clippedLabel,
  };
}

export function computeDisplayBranchCurve(
  doc: Pick<MapDocument, 'nodes' | 'settings'>,
  node: MindNode,
  parent: MindNode,
  branchSteepness?: number,
): CubicBezier {
  const steep = branchSteepness ?? doc.settings.branchSteepness;
  if (doc.settings.viewMode === 'speed' && node.kind === 'organic') {
    const pill = computeSpeedPillMetrics(doc, node);
    return computeBranchCurve(node, parent, doc.settings.organicness, steep, {
      width: pill.pillW,
      exitDir: pill.exitDir,
    });
  }
  return computeBranchCurve(node, parent, doc.settings.organicness, steep);
}

export function adjustOrganicBranchLengthForText(
  doc: MapDocument,
  nodeId: string,
  options?: { shrinkToFit?: boolean; moveDescendants?: boolean },
): void {
  const node = doc.nodes[nodeId];
  if (!node || node.kind !== 'organic' || !node.parentId) return;
  const parent = doc.nodes[node.parentId];
  if (!parent) return;

  const initialNodeX = node.geometry.x;
  const initialNodeY = node.geometry.y;
  const curve = computeBranchCurve(
    node,
    parent,
    doc.settings.organicness,
    doc.settings.branchSteepness,
  );
  const iconPrefix = node.attachments.icons?.length
    ? node.attachments.icons.join('') + ' '
    : '';
  const displayLabel = `${iconPrefix}${node.text}`;
  const rawTextWidth = estimateTextWidth(
    displayLabel,
    node.style.fontSize,
    node.style.fontFamily,
    node.style.bold,
    node.style.italic,
  );
  const effectiveTextWidth = rawTextWidth > 0 ? Math.ceil(rawTextWidth * 1.045) : 0;
  const mediaWidth = isNonTextContent(node.content)
    ? measureNonTextContentUnit({
        doc,
        content: node.content!,
        explicitFallback: node.fallbackRepresentation,
        surface: 'node-organic',
      }).width + 12
    : 0;
  const textWidth = Math.max(effectiveTextWidth, mediaWidth);

  const rotatedParentAngle =
    parent.kind !== 'central' && isNonHorizontalGrowthAngle(parent.geometry.growthAngle)
      ? parent.geometry.growthAngle!
      : undefined;

  let dirX: number;
  let dirY: number;
  let currentAlong: number;
  let lateralSpan: number;

  if (rotatedParentAngle !== undefined) {
    dirX = Math.cos(rotatedParentAngle);
    dirY = Math.sin(rotatedParentAngle);
    const rawDx = curve.p3.x - curve.p0.x;
    const rawDy = curve.p3.y - curve.p0.y;
    currentAlong = Math.max(0, rawDx * dirX + rawDy * dirY);
    lateralSpan = Math.abs(-rawDx * dirY + rawDy * dirX);
  } else {
    dirX = getNodeExitDirection(doc, nodeId);
    dirY = 0;
    currentAlong = Math.abs(curve.p3.x - curve.p0.x);
    lateralSpan = Math.abs(curve.p3.y - curve.p0.y);
  }

  let requiredAlong: number;
  if (parent.kind === 'central') {
    const centralCoverX = computeCentralDimensions(parent).width * 0.5 + 16;
    requiredAlong = Math.max(158, centralCoverX + textWidth + 36);
  } else {
    // Резервируем компактный продольный вылет под S-колено (точная длина полки ниже доверяется прямой проверке computeOrganicTextGuide),
    // чтобы крайние короткие ветки широких вееров («AI», «Task», «Vote») не вытягивались в длинные «хлысты»
    const elbowReserve = Math.min(82, lateralSpan * 0.24 + 18);
    requiredAlong = Math.max(92, elbowReserve + textWidth + 30);
  }

  if (doc.settings.viewMode === 'speed') {
    const pill = computeSpeedPillMetrics(doc, node);
    const stemReserve =
      parent.kind === 'central'
        ? computeCentralDimensions(parent).width * 0.5 + 50
        : Math.max(46, Math.min(82, lateralSpan * 0.34 + 34));
    requiredAlong = Math.max(requiredAlong, stemReserve + pill.pillW);
  }

  let deltaAlong = 0;
  if (currentAlong < requiredAlong) {
    deltaAlong = requiredAlong - currentAlong;
  } else if (
    options?.shrinkToFit &&
    !node.pinned &&
    !node.geometry.controlPoints &&
    !doc.meta.sourceImxVersion &&
    currentAlong > requiredAlong + 14
  ) {
    deltaAlong = requiredAlong - currentAlong;
  } else {
    const currentLength = estimateCurveLength(curve, 20);
    const minArc = parent.kind === 'central' ? 168 : 92;
    if (currentLength < minArc) {
      deltaAlong = minArc - currentLength;
    }
  }

  if (Math.abs(deltaAlong) >= 0.5) {
    node.geometry.x += dirX * deltaAlong;
    node.geometry.y += dirY * deltaAlong;
  }

  // Прямая сверка с длиной видимой текстовой полки computeOrganicTextGuide:
  // гарантирует, что при любом поперечном разносе весь текст умещается строго вдоль полки ветки
  if (doc.settings.viewMode !== 'speed' && !isNonTextContent(node.content) && effectiveTextWidth > 0) {
    const minShelfRequired = effectiveTextWidth + 16;
    for (let attempt = 0; attempt < 2; attempt++) {
      const checkCurve = computeBranchCurve(
        node,
        parent,
        doc.settings.organicness,
        doc.settings.branchSteepness,
      );
      const guide = computeOrganicTextGuide(
        node,
        parent,
        checkCurve,
        doc.settings.branchThickness,
        displayLabel,
        doc.nodes,
      );
      const deficit = minShelfRequired - guide.shelfLength;
      if (deficit <= 0.5) break;
      const extraAlong = Math.ceil(deficit * 1.32 + 4);
      node.geometry.x += dirX * extraAlong;
      node.geometry.y += dirY * extraAlong;
    }
  }

  const appliedDx = node.geometry.x - initialNodeX;
  const appliedDy = node.geometry.y - initialNodeY;
  if ((Math.abs(appliedDx) < 0.5 && Math.abs(appliedDy) < 0.5) || options?.moveDescendants === false) {
    return;
  }

  const descendantIds = getSubtreeIds(doc, nodeId, false);
  for (const childId of descendantIds) {
    const descendant = doc.nodes[childId];
    if (descendant && !descendant.pinned && !descendant.locked) {
      descendant.geometry.x += appliedDx;
      descendant.geometry.y += appliedDy;
    }
  }
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export function computeMapBoundingBox(doc: MapDocument, padding = 80): BoundingBox {
  const visibleIds = getVisibleNodeIds(doc);
  if (visibleIds.length === 0) {
    return {
      minX: -400,
      minY: -300,
      maxX: 400,
      maxY: 300,
      width: 800,
      height: 600,
      centerX: 0,
      centerY: 0,
    };
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const includeRect = (cx: number, cy: number, w: number, h: number) => {
    minX = Math.min(minX, cx - w / 2);
    maxX = Math.max(maxX, cx + w / 2);
    minY = Math.min(minY, cy - h / 2);
    maxY = Math.max(maxY, cy + h / 2);
  };

  for (const id of visibleIds) {
    const node = doc.nodes[id];
    if (!node) continue;

    if (node.kind === 'central') {
      const cDims = computeCentralDimensions(node);
      includeRect(node.geometry.x, node.geometry.y, cDims.width, cDims.height);
    } else if (node.kind === 'box') {
      const dims = computeBoxDimensions(node, doc);
      const rad = ((node.geometry.rotation ?? 0) * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad));
      const sin = Math.abs(Math.sin(rad));
      const rotW = dims.width * cos + dims.height * sin;
      const rotH = dims.width * sin + dims.height * cos;
      includeRect(node.geometry.x, node.geometry.y, rotW, rotH);
    } else if (doc.settings.viewMode === 'speed') {
      const pill = computeSpeedPillMetrics(doc, node);
      includeRect(pill.centerX, node.geometry.y, pill.pillW, pill.pillH);
    } else {
      includeRect(node.geometry.x, node.geometry.y, 40, Math.max(36, node.style.fontSize * 2));
    }

    for (const img of node.attachments.branchImages) {
      const rad = ((img.rotation ?? 0) * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad));
      const sin = Math.abs(Math.sin(rad));
      const rotW = img.width * cos + img.height * sin;
      const rotH = img.width * sin + img.height * cos;
      includeRect(node.geometry.x + img.offsetX, node.geometry.y + img.offsetY, rotW, rotH);
    }
  }

  const visibleSet = new Set(visibleIds);
  for (const id of visibleIds) {
    const node = doc.nodes[id];
    if (!node?.parentId || !visibleSet.has(node.parentId)) continue;
    if (!node.geometry.controlPoints && !hasExplicitGrowthAngle(node.geometry.growthAngle)) {
      continue;
    }
    const parent = doc.nodes[node.parentId];
    if (!parent) continue;
    const curve = computeBranchCurve(
      node,
      parent,
      doc.settings.organicness,
      doc.settings.branchSteepness,
    );
    const pA = evalCubic(curve, 0.35);
    const pB = evalCubic(curve, 0.72);
    includeRect(pA.x, pA.y, 36, 36);
    includeRect(pB.x, pB.y, 36, 36);
  }

  for (const rel of doc.relationships ?? []) {
    if (!visibleSet.has(rel.sourceNodeId) || !visibleSet.has(rel.targetNodeId)) continue;
    const src = doc.nodes[rel.sourceNodeId];
    const tgt = doc.nodes[rel.targetNodeId];
    if (!src || !tgt) continue;
    const dx = tgt.geometry.x - src.geometry.x;
    const dy = tgt.geometry.y - src.geometry.y;
    const dist = Math.hypot(dx, dy);
    const nx = dist > 1e-4 ? -dy / dist : 0;
    const ny = dist > 1e-4 ? dx / dist : -1;
    const off = rel.curvatureOffset ?? -60;
    const bend =
      off === 0 ? 0 : Math.sign(off) * Math.min(Math.abs(off), Math.max(380, dist * 1.4));
    const midX = (src.geometry.x + tgt.geometry.x) * 0.5 + nx * bend * 0.75;
    const midY = (src.geometry.y + tgt.geometry.y) * 0.5 + ny * bend * 0.75;
    includeRect(midX, midY, rel.label ? 120 : 32, 36);

    for (const img of rel.attachments?.branchImages ?? []) {
      includeRect(midX + img.offsetX, midY + img.offsetY, img.width, img.height);
    }
  }

  const isDark = doc.settings.themeId === 'midnight-dark';
  for (const ov of getRegisteredCanvasOverlays()) {
    const layer = ov.renderStandaloneSvgLayer?.({ doc, isDarkTheme: isDark });
    if (layer?.bounds) {
      minX = Math.min(minX, layer.bounds.minX);
      minY = Math.min(minY, layer.bounds.minY);
      maxX = Math.max(maxX, layer.bounds.maxX);
      maxY = Math.max(maxY, layer.bounds.maxY);
    }
  }

  minX -= padding;
  minY -= padding;
  maxX += padding;
  maxY += padding;

  const width = Math.max(200, maxX - minX);
  const height = Math.max(160, maxY - minY);

  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
  };
}
