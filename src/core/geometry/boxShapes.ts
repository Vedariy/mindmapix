import type { BoxShape, CentralShape, Point } from '../model/types';

export const DEFAULT_BOX_SHAPE: BoxShape = 'rounded';

export interface BoxShapeMeta {
  id: BoxShape;
  label: string;
  purpose: string;
  textAlign: 'left' | 'center';
}

export const BOX_SHAPES: readonly BoxShapeMeta[] = [
  {
    id: 'rounded',
    label: 'Карточка',
    purpose: 'Универсальный блок для идей и задач',
    textAlign: 'left',
  },
  {
    id: 'rect',
    label: 'Строгий',
    purpose: 'Термины, факты, требования и определения',
    textAlign: 'left',
  },
  {
    id: 'pill',
    label: 'Капсула',
    purpose: 'Статусы, роли, теги, старт и финиш',
    textAlign: 'center',
  },
  {
    id: 'diamond',
    label: 'Ромб',
    purpose: 'Решение, условие, развилка «Да / Нет»',
    textAlign: 'center',
  },
  {
    id: 'hexagon',
    label: 'Гексагон',
    purpose: 'Процесс, система, сервис или модуль',
    textAlign: 'center',
  },
  {
    id: 'parallelogram',
    label: 'Поток',
    purpose: 'Входные / выходные данные и артефакты',
    textAlign: 'center',
  },
  {
    id: 'note',
    label: 'Заметка',
    purpose: 'Документ, конспект или спецификация',
    textAlign: 'left',
  },
  {
    id: 'cloud',
    label: 'Облако',
    purpose: 'Гипотеза, инсайт или открытая мысль',
    textAlign: 'center',
  },
  {
    id: 'callout',
    label: 'Выноска',
    purpose: 'Цитата, комментарий или важный акцент',
    textAlign: 'left',
  },
] as const;

const BOX_SHAPE_MAP: Record<BoxShape, BoxShapeMeta> = Object.fromEntries(
  BOX_SHAPES.map((m) => [m.id, m]),
) as Record<BoxShape, BoxShapeMeta>;

export function resolveBoxShape(shape?: BoxShape): BoxShape {
  return shape && shape in BOX_SHAPE_MAP ? shape : DEFAULT_BOX_SHAPE;
}

export function getBoxShapeMeta(shape?: BoxShape): BoxShapeMeta {
  return BOX_SHAPE_MAP[resolveBoxShape(shape)];
}

export interface BoxTextLayoutSpec {
  align: 'left' | 'center';
  innerWidth: number;
  offsetX: number;
  offsetY: number;
}

export function getBoxTextLayoutSpec(
  shape: BoxShape | undefined,
  width: number,
  height: number,
): BoxTextLayoutSpec {
  const resolved = resolveBoxShape(shape);
  switch (resolved) {
    case 'diamond':
      return {
        align: 'center',
        innerWidth: Math.max(54, width * 0.58),
        offsetX: 0,
        offsetY: 0,
      };
    case 'hexagon': {
      const chamfer = Math.min(24, width * 0.16, height * 0.46);
      return {
        align: 'center',
        innerWidth: Math.max(60, width - chamfer * 2 - 18),
        offsetX: 0,
        offsetY: 0,
      };
    }
    case 'parallelogram': {
      const skew = Math.min(22, width * 0.14, height * 0.42);
      return {
        align: 'center',
        innerWidth: Math.max(60, width - skew * 2 - 16),
        offsetX: 0,
        offsetY: 0,
      };
    }
    case 'pill': {
      const cap = Math.min(width * 0.24, height * 0.42);
      return {
        align: 'center',
        innerWidth: Math.max(60, width - cap * 2 - 10),
        offsetX: 0,
        offsetY: 0,
      };
    }
    case 'cloud':
      return {
        align: 'center',
        innerWidth: Math.max(60, width - 38),
        offsetX: 0,
        offsetY: 0,
      };
    case 'note':
      return {
        align: 'left',
        innerWidth: Math.max(60, width - 34),
        offsetX: -2,
        offsetY: 2,
      };
    case 'callout': {
      const tailH = getCalloutTailHeight(height);
      return {
        align: 'left',
        innerWidth: Math.max(60, width - 26),
        offsetX: 0,
        offsetY: -tailH * 0.5,
      };
    }
    case 'rect':
    case 'rounded':
    default:
      return {
        align: 'left',
        innerWidth: Math.max(60, width - 26),
        offsetX: 0,
        offsetY: 0,
      };
  }
}

export function getCalloutTailHeight(height: number): number {
  return Math.min(12, Math.max(4, height * 0.2));
}

/**
 * Горизонтальный отступ от внешнего края bounding-box (width / 2) до реальной границы фигуры на уровне центра Y.
 * Используется для точного примыкания веток и гизмо к наклонным граням (например, параллелограмму).
 */
export function getBoxAnchorInsetX(
  shape: BoxShape | undefined,
  width: number,
  height: number,
): number {
  const resolved = resolveBoxShape(shape);
  if (resolved === 'parallelogram') {
    const skew = Math.min(22, width * 0.14, height * 0.42);
    return skew * 0.5;
  }
  return 0;
}

export interface BoxShapeGeometry {
  pathD: string;
  detailPathD?: string;
  strokeLinejoin: 'round' | 'miter';
}

const fmt = (n: number) => n.toFixed(2);

function buildRoundedRectPath(x: number, y: number, w: number, h: number, radius: number): string {
  const r = Math.max(0, Math.min(radius, w * 0.5, h * 0.5));
  const x2 = x + w;
  const y2 = y + h;
  if (r <= 0.1) {
    return `M ${fmt(x)} ${fmt(y)} L ${fmt(x2)} ${fmt(y)} L ${fmt(x2)} ${fmt(y2)} L ${fmt(x)} ${fmt(y2)} Z`;
  }
  return [
    `M ${fmt(x + r)} ${fmt(y)}`,
    `L ${fmt(x2 - r)} ${fmt(y)}`,
    `Q ${fmt(x2)} ${fmt(y)} ${fmt(x2)} ${fmt(y + r)}`,
    `L ${fmt(x2)} ${fmt(y2 - r)}`,
    `Q ${fmt(x2)} ${fmt(y2)} ${fmt(x2 - r)} ${fmt(y2)}`,
    `L ${fmt(x + r)} ${fmt(y2)}`,
    `Q ${fmt(x)} ${fmt(y2)} ${fmt(x)} ${fmt(y2 - r)}`,
    `L ${fmt(x)} ${fmt(y + r)}`,
    `Q ${fmt(x)} ${fmt(y)} ${fmt(x + r)} ${fmt(y)}`,
    'Z',
  ].join(' ');
}

function buildCloudPath(x: number, y: number, w: number, h: number): string {
  const inset = Math.min(10, Math.max(2.6, Math.min(w, h) * 0.17));
  const ix = x + inset;
  const iy = y + inset;
  const iw = Math.max(6, w - inset * 2);
  const ih = Math.max(4, h - inset * 2);

  // Адаптивное число «пушинок» облака: симметрично и аккуратно на любом масштабе (от иконки 30x18 до блока 320x120)
  const topBumps = Math.max(2, Math.min(5, Math.round(iw / Math.max(12, ih * 0.95)) + 1));
  const sideBumps = Math.max(1, Math.min(3, Math.round(ih / Math.max(18, inset * 4.5))));

  const pts: Point[] = [];
  const pushEdge = (x1: number, y1: number, x2: number, y2: number, count: number) => {
    for (let i = 0; i < count; i++) {
      const t = i / count;
      pts.push({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t });
    }
  };

  // Обход по часовой стрелке: верх -> право -> низ -> лево
  pushEdge(ix, iy, ix + iw, iy, topBumps);
  pushEdge(ix + iw, iy, ix + iw, iy + ih, sideBumps);
  pushEdge(ix + iw, iy + ih, ix, iy + ih, topBumps);
  pushEdge(ix, iy + ih, ix, iy, sideBumps);

  const parts: string[] = [`M ${fmt(pts[0]!.x)} ${fmt(pts[0]!.y)}`];
  for (let i = 0; i < pts.length; i++) {
    const curr = pts[i]!;
    const next = pts[(i + 1) % pts.length]!;
    const dx = next.x - curr.x;
    const dy = next.y - curr.y;
    const segLen = Math.hypot(dx, dy);
    // Внешняя нормаль для обхода по часовой стрелке в экранных координатах (Y вниз)
    const nx = segLen > 1e-4 ? dy / segLen : 0;
    const ny = segLen > 1e-4 ? -dx / segLen : -1;
    // Апекс квадратичной кривой равен 0.5 * puff, поэтому puff ≈ inset * 1.92 точно касается границы (x, y, w, h)
    const puff = Math.min(inset * 1.95, Math.max(inset * 1.35, segLen * 0.44));
    const cx = (curr.x + next.x) * 0.5 + nx * puff;
    const cy = (curr.y + next.y) * 0.5 + ny * puff;
    parts.push(`Q ${fmt(cx)} ${fmt(cy)} ${fmt(next.x)} ${fmt(next.y)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

export function buildBoxShapeGeometry(
  shape: BoxShape | undefined,
  x: number,
  y: number,
  width: number,
  height: number,
  pad = 0,
): BoxShapeGeometry {
  const resolved = resolveBoxShape(shape);
  const bx = x - pad;
  const by = y - pad;
  const bw = width + pad * 2;
  const bh = height + pad * 2;

  switch (resolved) {
    case 'rect':
      return {
        pathD: buildRoundedRectPath(bx, by, bw, bh, pad > 0 ? 4 : 2),
        strokeLinejoin: 'miter',
      };

    case 'pill':
      return {
        pathD: buildRoundedRectPath(bx, by, bw, bh, Math.min(bw, bh) * 0.5),
        strokeLinejoin: 'round',
      };

    case 'diamond': {
      const px = pad !== 0 ? pad * 1.45 : 0;
      const py = pad !== 0 ? pad * 1.35 : 0;
      const dw = Math.max(12, width + px * 2);
      const dh = Math.max(10, height + py * 2);
      const dx = x + (width - dw) * 0.5;
      const dy = y + (height - dh) * 0.5;
      const cx = dx + dw * 0.5;
      const cy = dy + dh * 0.5;
      return {
        pathD: `M ${fmt(cx)} ${fmt(dy)} L ${fmt(dx + dw)} ${fmt(cy)} L ${fmt(cx)} ${fmt(dy + dh)} L ${fmt(dx)} ${fmt(cy)} Z`,
        strokeLinejoin: 'round',
      };
    }

    case 'hexagon': {
      const px = pad !== 0 ? pad * 1.25 : 0;
      const hw = Math.max(16, width + px * 2);
      const hh = Math.max(10, bh);
      const hx = x + (width - hw) * 0.5;
      const hy = y + (height - hh) * 0.5;
      const chamfer = Math.min(24 + Math.max(0, pad) * 0.5, hw * 0.18, hh * 0.48);
      const cy = hy + hh * 0.5;
      return {
        pathD: [
          `M ${fmt(hx + chamfer)} ${fmt(hy)}`,
          `L ${fmt(hx + hw - chamfer)} ${fmt(hy)}`,
          `L ${fmt(hx + hw)} ${fmt(cy)}`,
          `L ${fmt(hx + hw - chamfer)} ${fmt(hy + hh)}`,
          `L ${fmt(hx + chamfer)} ${fmt(hy + hh)}`,
          `L ${fmt(hx)} ${fmt(cy)}`,
          'Z',
        ].join(' '),
        strokeLinejoin: 'round',
      };
    }

    case 'parallelogram': {
      const px = pad > 0 ? pad * 1.25 : 0;
      const sx = x - px;
      const sy = by;
      const sw = width + px * 2;
      const sh = bh;
      const skew = Math.min(22, sw * 0.15, sh * 0.42);
      return {
        pathD: [
          `M ${fmt(sx + skew)} ${fmt(sy)}`,
          `L ${fmt(sx + sw)} ${fmt(sy)}`,
          `L ${fmt(sx + sw - skew)} ${fmt(sy + sh)}`,
          `L ${fmt(sx)} ${fmt(sy + sh)}`,
          'Z',
        ].join(' '),
        strokeLinejoin: 'round',
      };
    }

    case 'note': {
      const fold = Math.min(16, bw * 0.22, bh * 0.38);
      const r = Math.min(5, bw * 0.08, bh * 0.14);
      const x2 = bx + bw;
      const y2 = by + bh;
      const pathD = [
        `M ${fmt(bx + r)} ${fmt(by)}`,
        `L ${fmt(x2 - fold)} ${fmt(by)}`,
        `L ${fmt(x2)} ${fmt(by + fold)}`,
        `L ${fmt(x2)} ${fmt(y2 - r)}`,
        `Q ${fmt(x2)} ${fmt(y2)} ${fmt(x2 - r)} ${fmt(y2)}`,
        `L ${fmt(bx + r)} ${fmt(y2)}`,
        `Q ${fmt(bx)} ${fmt(y2)} ${fmt(bx)} ${fmt(y2 - r)}`,
        `L ${fmt(bx)} ${fmt(by + r)}`,
        `Q ${fmt(bx)} ${fmt(by)} ${fmt(bx + r)} ${fmt(by)}`,
        'Z',
      ].join(' ');

      const detailPathD =
        pad === 0
          ? `M ${fmt(x2 - fold)} ${fmt(by)} L ${fmt(x2 - fold)} ${fmt(by + fold)} L ${fmt(x2)} ${fmt(by + fold)}`
          : undefined;

      return {
        pathD,
        detailPathD,
        strokeLinejoin: 'round',
      };
    }

    case 'cloud':
      return {
        pathD: buildCloudPath(bx, by, bw, bh),
        strokeLinejoin: 'round',
      };

    case 'callout': {
      const tailH = getCalloutTailHeight(bh);
      const bodyH = Math.max(10, bh - tailH);
      const r = Math.min(10 + pad * 0.5, bw * 0.18, bodyH * 0.36);
      const x2 = bx + bw;
      const bodyY2 = by + bodyH;
      const minBase = bx + r + 1;
      const maxBase = x2 - r - 1;
      const avail = Math.max(4, maxBase - minBase);
      const tailLeftX = minBase + avail * 0.12;
      const tailRightX = Math.min(maxBase, tailLeftX + Math.min(15, avail * 0.42));
      const tailTipX = Math.max(bx + 2, tailLeftX - tailH * 0.45);
      const tailTipY = by + bh;

      const pathD = [
        `M ${fmt(bx + r)} ${fmt(by)}`,
        `L ${fmt(x2 - r)} ${fmt(by)}`,
        `Q ${fmt(x2)} ${fmt(by)} ${fmt(x2)} ${fmt(by + r)}`,
        `L ${fmt(x2)} ${fmt(bodyY2 - r)}`,
        `Q ${fmt(x2)} ${fmt(bodyY2)} ${fmt(x2 - r)} ${fmt(bodyY2)}`,
        `L ${fmt(tailRightX)} ${fmt(bodyY2)}`,
        `L ${fmt(tailTipX)} ${fmt(tailTipY)}`,
        `L ${fmt(tailLeftX)} ${fmt(bodyY2)}`,
        `L ${fmt(bx + r)} ${fmt(bodyY2)}`,
        `Q ${fmt(bx)} ${fmt(bodyY2)} ${fmt(bx)} ${fmt(bodyY2 - r)}`,
        `L ${fmt(bx)} ${fmt(by + r)}`,
        `Q ${fmt(bx)} ${fmt(by)} ${fmt(bx + r)} ${fmt(by)}`,
        'Z',
      ].join(' ');

      return {
        pathD,
        strokeLinejoin: 'round',
      };
    }

    case 'rounded':
    default:
      return {
        pathD: buildRoundedRectPath(bx, by, bw, bh, pad > 0 ? 10 + pad * 0.75 : 10),
        strokeLinejoin: 'round',
      };
  }
}

/* ======================== СЕМАНТИЧЕСКИЕ ПРЕСЕТЫ РОЛЕЙ ДЛЯ БЛОКОВ ======================== */

export type BoxRolePresetId =
  | 'decision'
  | 'hypothesis'
  | 'risk'
  | 'process'
  | 'artifact'
  | 'note'
  | 'quote'
  | 'status';

export interface BoxRolePreset {
  id: BoxRolePresetId;
  label: string;
  description: string;
  boxShape: BoxShape;
  color: string;
  bold: boolean;
}

export const BOX_ROLE_PRESETS: readonly BoxRolePreset[] = [
  {
    id: 'decision',
    label: 'Решение',
    description: 'Точка выбора, условие или развилка «Да / Нет»',
    boxShape: 'diamond',
    color: '#2563eb',
    bold: true,
  },
  {
    id: 'hypothesis',
    label: 'Гипотеза',
    description: 'Идея, предположение или инсайт на проверку',
    boxShape: 'cloud',
    color: '#7c3aed',
    bold: false,
  },
  {
    id: 'risk',
    label: 'Риск',
    description: 'Угроза, блокер, ограничение или критичная проблема',
    boxShape: 'rect',
    color: '#dc2626',
    bold: true,
  },
  {
    id: 'process',
    label: 'Процесс',
    description: 'Этап, сервис, система или повторяемый модуль',
    boxShape: 'hexagon',
    color: '#059669',
    bold: false,
  },
  {
    id: 'artifact',
    label: 'Артефакт',
    description: 'Входные / выходные данные, файл или результат',
    boxShape: 'parallelogram',
    color: '#0284c7',
    bold: false,
  },
  {
    id: 'note',
    label: 'Заметка',
    description: 'Конспект, спецификация, факт или пояснение',
    boxShape: 'note',
    color: '#d97706',
    bold: false,
  },
  {
    id: 'quote',
    label: 'Вывод',
    description: 'Цитата, ключевой инсайт или акцентный комментарий',
    boxShape: 'callout',
    color: '#65a30d',
    bold: false,
  },
  {
    id: 'status',
    label: 'Статус',
    description: 'Тег, роль участника, этап или метка состояния',
    boxShape: 'pill',
    color: '#db2777',
    bold: true,
  },
] as const;

export function getBoxRolePreset(id: BoxRolePresetId): BoxRolePreset | undefined {
  return BOX_ROLE_PRESETS.find((p) => p.id === id);
}

/* ======================== ФОРМЫ ЦЕНТРАЛЬНОЙ ИДЕИ ======================== */

export const DEFAULT_CENTRAL_SHAPE: CentralShape = 'ellipse';

export interface CentralShapeMeta {
  id: CentralShape;
  label: string;
  purpose: string;
}

export const CENTRAL_SHAPES: readonly CentralShapeMeta[] = [
  {
    id: 'ellipse',
    label: 'Овал',
    purpose: 'Классическая центральная идея интеллект-карты',
  },
  {
    id: 'rounded',
    label: 'Карточка',
    purpose: 'Современный скруглённый заголовок карты',
  },
  {
    id: 'rect',
    label: 'Рамка',
    purpose: 'Строгий прямоугольный центр для схем и ТЗ',
  },
  {
    id: 'cloud',
    label: 'Облако',
    purpose: 'Творческая тема, брейншторм или концепция',
  },
  {
    id: 'hexagon',
    label: 'Гексагон',
    purpose: 'Система, продукт или архитектурное ядро',
  },
  {
    id: 'diamond',
    label: 'Ромб',
    purpose: 'Ключевой вопрос, дилемма или фокус решения',
  },
] as const;

const CENTRAL_SHAPE_MAP: Record<CentralShape, CentralShapeMeta> = Object.fromEntries(
  CENTRAL_SHAPES.map((m) => [m.id, m]),
) as Record<CentralShape, CentralShapeMeta>;

export function resolveCentralShape(shape?: CentralShape): CentralShape {
  return shape && shape in CENTRAL_SHAPE_MAP ? shape : DEFAULT_CENTRAL_SHAPE;
}

export function getCentralShapeMeta(shape?: CentralShape): CentralShapeMeta {
  return CENTRAL_SHAPE_MAP[resolveCentralShape(shape)];
}

export function getCentralTextInnerWidth(shape: CentralShape | undefined, width: number): number {
  const resolved = resolveCentralShape(shape);
  switch (resolved) {
    case 'diamond':
      return Math.max(84, width * 0.54);
    case 'hexagon':
      return Math.max(96, width * 0.68);
    case 'cloud':
      return Math.max(96, width * 0.72);
    case 'ellipse':
    case 'rounded':
    case 'rect':
    default:
      return Math.max(96, width - 36);
  }
}

export function buildCentralShapeGeometry(
  shape: CentralShape | undefined,
  x: number,
  y: number,
  width: number,
  height: number,
  pad = 0,
): BoxShapeGeometry {
  const resolved = resolveCentralShape(shape);
  const bw = Math.max(16, width + pad * 2);
  const bh = Math.max(12, height + pad * 2);
  const bx = x + (width - bw) * 0.5;
  const by = y + (height - bh) * 0.5;

  if (resolved === 'ellipse') {
    const cx = bx + bw * 0.5;
    const cy = by + bh * 0.5;
    const rx = bw * 0.5;
    const ry = bh * 0.5;
    return {
      pathD: `M ${fmt(cx)} ${fmt(cy - ry)} A ${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(cx)} ${fmt(cy + ry)} A ${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(cx)} ${fmt(cy - ry)} Z`,
      strokeLinejoin: 'round',
    };
  }

  if (resolved === 'rounded') {
    const radius = Math.max(4, Math.min(22, Math.min(bw, bh) * 0.22) + pad * 0.45);
    return {
      pathD: buildRoundedRectPath(bx, by, bw, bh, radius),
      strokeLinejoin: 'round',
    };
  }

  if (resolved === 'rect') {
    return {
      pathD: buildRoundedRectPath(bx, by, bw, bh, pad > 0 ? 6 : 3),
      strokeLinejoin: 'miter',
    };
  }

  return buildBoxShapeGeometry(resolved, x, y, width, height, pad);
}

