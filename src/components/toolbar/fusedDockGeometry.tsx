// SPDX-License-Identifier: MIT

import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import type { DockContextShelfDescriptor } from '../../core/plugins/types';

export interface FusedDockMetrics {
  /** Ширина верхней контекстной панели (px) */
  shelfWidth: number;
  /** Высота верхней контекстной панели (px) */
  shelfHeight: number;
  /** Смещение левого края активной кнопки относительно левого края контекстной панели (px) */
  neckLeft: number;
  /** Ширина активной кнопки-источника в доке (px) */
  neckWidth: number;
  /** Полная высота от верха контекстной панели (y = 0) до низа активной кнопки в доке (px) */
  totalHeight: number;
  /** Радиус углов контекстной панели */
  shelfRadius?: number;
  /** Радиус нижних углов активной кнопки */
  buttonRadius?: number;
  /** Радиус вогнутого («перетекающего») сопряжения шейки с панелью */
  filletRadius?: number;
}

/**
 * Вычисляет горизонтальное смещение `shelfLeft` контекстной панели относительно `.fast-toolbar-bar`,
 * чтобы панель располагалась непосредственно над кнопкой-источником, не выходила за края экрана
 * и всегда полностью перекрывала ширину шейки `[btnLeftInBar, btnLeftInBar + btnWidth]`.
 */
export function computeShelfLeftOffset(params: {
  btnLeftInBar: number;
  btnWidth: number;
  shelfWidth: number;
  barLeftOnScreen: number;
  viewportWidth: number;
}): number {
  const { btnLeftInBar, btnWidth, shelfWidth, barLeftOnScreen, viewportWidth } = params;
  if (shelfWidth <= btnWidth) {
    return Math.round(btnLeftInBar);
  }

  // Для крайних левых кнопок дока (например, «Выделение») выравниваем левую стенку в единую вертикаль (L-силуэт)
  let idealLeft =
    btnLeftInBar <= 18
      ? btnLeftInBar
      : Math.round(btnLeftInBar + btnWidth * 0.5 - Math.min(shelfWidth * 0.34, 120));

  // Зажимаем по ширине окна браузера с отступом 12px
  if (viewportWidth > 0) {
    const minScreenLeft = 12 - barLeftOnScreen;
    const maxScreenLeft = viewportWidth - 12 - shelfWidth - barLeftOnScreen;
    if (maxScreenLeft >= minScreenLeft) {
      idealLeft = Math.max(minScreenLeft, Math.min(maxScreenLeft, idealLeft));
    }
  }

  // Гарантируем, что шейка активной кнопки всегда находится внутри интервала [shelfLeft, shelfLeft + shelfWidth]
  const minForNeck = btnLeftInBar + btnWidth - shelfWidth;
  const maxForNeck = btnLeftInBar;
  return Math.round(Math.max(minForNeck, Math.min(maxForNeck, idealLeft)));
}

/**
 * Строит единый замкнутый SVG-контур `[Контекстная панель + Вогнутые галтели + Активная кнопка в доке]`,
 * создающий визуальный эффект бесшовного перетекания выбранного инструмента в его контекстную панель.
 */
export function buildFusedDockShelfPath(metrics: FusedDockMetrics): string {
  const W = Math.max(40, metrics.shelfWidth);
  const H = Math.max(24, metrics.shelfHeight);
  const nw = Math.max(20, Math.min(W, metrics.neckWidth));
  const nx0 = Math.max(0, Math.min(W - nw, metrics.neckLeft));
  const nx1 = nx0 + nw;
  const ny1 = Math.max(H + 12, metrics.totalHeight);

  const R = Math.min(metrics.shelfRadius ?? 12, H / 2, W / 2);
  const Rb = Math.min(metrics.buttonRadius ?? 9, nw / 2, (ny1 - H) / 2);
  const rawFillet = Math.max(0, Math.min(metrics.filletRadius ?? 8, (ny1 - H - Rb) * 0.85));

  const f = (n: number) => Number(n.toFixed(2));
  const cmds: string[] = [`M ${f(R)} 0`, `L ${f(W - R)} 0`, `A ${f(R)} ${f(R)} 0 0 1 ${f(W)} ${f(R)}`];

  // Правая сторона: спуск от правого верхнего угла полки к правому нижнему углу кнопки
  const rightSpan = W - nx1;
  if (rightSpan <= 1.5) {
    cmds.push(`L ${f(W)} ${f(ny1 - Rb)}`);
    cmds.push(`A ${f(Rb)} ${f(Rb)} 0 0 1 ${f(W - Rb)} ${f(ny1)}`);
  } else {
    let rBR = R;
    let rfR = rawFillet;
    if (rBR + rfR > rightSpan) {
      const scale = rightSpan / Math.max(1e-3, rBR + rfR);
      rBR *= scale;
      rfR *= scale;
    }
    cmds.push(`L ${f(W)} ${f(H - rBR)}`);
    if (rBR > 0.2) {
      cmds.push(`A ${f(rBR)} ${f(rBR)} 0 0 1 ${f(W - rBR)} ${f(H)}`);
    }
    cmds.push(`L ${f(nx1 + rfR)} ${f(H)}`);
    if (rfR > 0.2) {
      // Вогнутая галтель (sweep = 0): плавный поворот вниз в правую стенку кнопки
      cmds.push(`A ${f(rfR)} ${f(rfR)} 0 0 0 ${f(nx1)} ${f(H + rfR)}`);
    }
    cmds.push(`L ${f(nx1)} ${f(ny1 - Rb)}`);
    cmds.push(`A ${f(Rb)} ${f(Rb)} 0 0 1 ${f(nx1 - Rb)} ${f(ny1)}`);
  }

  // Нижняя грань активной кнопки
  cmds.push(`L ${f(nx0 + Rb)} ${f(ny1)}`);

  // Левая сторона: подъём от левого нижнего угла кнопки к левому верхнему углу полки
  const leftSpan = nx0;
  if (leftSpan <= 1.5) {
    // Единая прямая вертикальная стенка слева (L-образное слияние, как у крайней левой кнопки «Выделение»)
    cmds.push(`A ${f(Rb)} ${f(Rb)} 0 0 1 0 ${f(ny1 - Rb)}`);
    cmds.push(`L 0 ${f(R)}`);
    cmds.push(`A ${f(R)} ${f(R)} 0 0 1 ${f(R)} 0`);
  } else {
    let rBL = R;
    let rfL = rawFillet;
    if (rBL + rfL > leftSpan) {
      const scale = leftSpan / Math.max(1e-3, rBL + rfL);
      rBL *= scale;
      rfL *= scale;
    }
    cmds.push(`A ${f(Rb)} ${f(Rb)} 0 0 1 ${f(nx0)} ${f(ny1 - Rb)}`);
    cmds.push(`L ${f(nx0)} ${f(H + rfL)}`);
    if (rfL > 0.2) {
      // Вогнутая галтель (sweep = 0): плавный поворот влево в нижнюю грань полки
      cmds.push(`A ${f(rfL)} ${f(rfL)} 0 0 0 ${f(nx0 - rfL)} ${f(H)}`);
    }
    cmds.push(`L ${f(rBL)} ${f(H)}`);
    if (rBL > 0.2) {
      cmds.push(`A ${f(rBL)} ${f(rBL)} 0 0 1 0 ${f(H - rBL)}`);
    }
    cmds.push(`L 0 ${f(R)}`);
    cmds.push(`A ${f(R)} ${f(R)} 0 0 1 ${f(R)} 0`);
  }

  cmds.push('Z');
  return cmds.join(' ');
}

interface MeasuredFusionState {
  shelfLeft: number;
  shelfWidth: number;
  shelfHeight: number;
  neckLeft: number;
  neckWidth: number;
  totalHeight: number;
}

export const FusedDockShelf: React.FC<{
  shelf: DockContextShelfDescriptor;
  barRef: React.RefObject<HTMLDivElement | null>;
  isDark: boolean;
}> = ({ shelf, barRef, isDark }) => {
  const shelfRef = useRef<HTMLDivElement | null>(null);
  const gradUid = useId().replace(/:/g, '');
  const [measured, setMeasured] = useState<MeasuredFusionState | null>(null);

  useLayoutEffect(() => {
    const barEl = barRef.current;
    const shelfEl = shelfRef.current;
    if (!barEl || !shelfEl) return;

    const originSelector = `[data-dock-tool-id="${shelf.anchorToolId}"]`;
    let currentOriginEl: HTMLElement | null = null;

    const syncOriginClass = (nextEl: HTMLElement | null) => {
      if (currentOriginEl && currentOriginEl !== nextEl) {
        currentOriginEl.classList.remove('is-shelf-origin');
        currentOriginEl.removeAttribute('data-has-context-shelf');
      }
      currentOriginEl = nextEl;
      if (currentOriginEl) {
        currentOriginEl.classList.add('is-shelf-origin');
        currentOriginEl.setAttribute('data-has-context-shelf', 'true');
      }
    };

    const updateMeasurement = () => {
      const targetBtn = barEl.querySelector<HTMLElement>(originSelector);
      syncOriginClass(targetBtn);

      const barRect = barEl.getBoundingClientRect();
      const shelfRect = shelfEl.getBoundingClientRect();
      const shelfW = shelfEl.offsetWidth || shelfRect.width;
      const shelfH = shelfEl.offsetHeight || shelfRect.height;

      if (!targetBtn || shelfW <= 0 || shelfH <= 0 || barRect.width <= 0) {
        setMeasured(null);
        return;
      }

      const btnRect = targetBtn.getBoundingClientRect();
      if (btnRect.width <= 0 || btnRect.height <= 0) {
        setMeasured(null);
        return;
      }

      const btnLeftInBar = btnRect.left - barRect.left;
      const paneEl = barEl.closest<HTMLElement>('.editor-map-pane');
      const paneRect = paneEl?.getBoundingClientRect();
      const paneLeft = paneRect && paneRect.width > 0 ? paneRect.left : 0;
      const vw =
        paneRect && paneRect.width > 0
          ? paneRect.width
          : typeof window !== 'undefined'
            ? window.innerWidth
            : 0;
      const nextShelfLeft = computeShelfLeftOffset({
        btnLeftInBar,
        btnWidth: btnRect.width,
        shelfWidth: shelfW,
        barLeftOnScreen: barRect.left - paneLeft,
        viewportWidth: vw,
      });

      // Расстояние от низа контекстной полки до низа кнопки внутри бара:
      // полка стоит на `bottom: calc(100% + 6px)`, т.е. между низом полки и верхом бара ровно 6px
      const DOCK_SHELF_GAP_PX = 6;
      const btnBottomFromBarTop = btnRect.bottom - barRect.top;
      const nextTotalH = Math.round(shelfH + DOCK_SHELF_GAP_PX + btnBottomFromBarTop);
      const nextNeckLeft = btnLeftInBar - nextShelfLeft;
      const nextNeckW = btnRect.width;

      setMeasured((prev) => {
        if (
          prev &&
          Math.abs(prev.shelfLeft - nextShelfLeft) < 0.5 &&
          Math.abs(prev.shelfWidth - shelfW) < 0.5 &&
          Math.abs(prev.shelfHeight - shelfH) < 0.5 &&
          Math.abs(prev.neckLeft - nextNeckLeft) < 0.5 &&
          Math.abs(prev.neckWidth - nextNeckW) < 0.5 &&
          Math.abs(prev.totalHeight - nextTotalH) < 0.5
        ) {
          return prev;
        }
        return {
          shelfLeft: nextShelfLeft,
          shelfWidth: shelfW,
          shelfHeight: shelfH,
          neckLeft: nextNeckLeft,
          neckWidth: nextNeckW,
          totalHeight: nextTotalH,
        };
      });
    };

    updateMeasurement();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => updateMeasurement());
      ro.observe(barEl);
      ro.observe(shelfEl);
      const paneEl = barEl.closest<HTMLElement>('.editor-map-pane');
      if (paneEl) ro.observe(paneEl);
    }
    window.addEventListener('resize', updateMeasurement);

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateMeasurement);
      syncOriginClass(null);
    };
  }, [barRef, shelf.anchorToolId, shelf.id, shelf.content]);

  const accent = shelf.accentColor ?? '#38bdf8';
  const hasSilhouette = Boolean(measured);
  const pathD = measured ? buildFusedDockShelfPath(measured) : '';

  const shelfBaseBg = isDark ? '#161f31' : '#ffffff';
  const fillGradId = `dock-fused-fill-${gradUid}`;
  const strokeGradId = `dock-fused-stroke-${gradUid}`;

  return (
    <div
      ref={shelfRef}
      role="region"
      aria-label={shelf.ariaLabel}
      data-dock-context-shelf={shelf.id}
      data-anchor-tool-id={shelf.anchorToolId}
      className={`dock-context-shelf ${hasSilhouette ? 'has-svg-silhouette' : 'fallback-pill'} ${
        shelf.className ?? ''
      }`}
      onPointerEnter={shelf.onPointerEnter}
      onPointerLeave={shelf.onPointerLeave}
      style={{
        left: measured ? `${measured.shelfLeft}px` : '0px',
        ['--shelf-accent' as string]: accent,
      }}
    >
      {measured && (
        <svg
          className="dock-fused-silhouette-svg"
          width={measured.shelfWidth}
          height={measured.totalHeight}
          viewBox={`0 0 ${measured.shelfWidth} ${measured.totalHeight}`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={fillGradId} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor={accent} stopOpacity={isDark ? 0.24 : 0.16} />
              <stop
                offset={`${Math.min(68, Math.round(((measured.totalHeight - measured.shelfHeight + 8) / Math.max(1, measured.totalHeight)) * 100))}%`}
                stopColor={shelfBaseBg}
                stopOpacity={1}
              />
              <stop offset="100%" stopColor={shelfBaseBg} stopOpacity={1} />
            </linearGradient>
            <linearGradient id={strokeGradId} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor={accent} stopOpacity={isDark ? 0.72 : 0.62} />
              <stop offset="55%" stopColor={accent} stopOpacity={isDark ? 0.44 : 0.38} />
              <stop
                offset="100%"
                stopColor={isDark ? '#94a3b8' : '#64748b'}
                stopOpacity={isDark ? 0.34 : 0.3}
              />
            </linearGradient>
          </defs>
          {/* Базовая непрозрачная подложка, перекрывающая шов верхней границы дока */}
          <path d={pathD} fill={shelfBaseBg} />
          {/* Плавный акцентный градиент перетекания из активной иконки в контекстную панель */}
          <path
            d={pathD}
            fill={`url(#${fillGradId})`}
            stroke={`url(#${strokeGradId})`}
            strokeWidth={1.35}
            strokeLinejoin="round"
          />
        </svg>
      )}

      <div className="dock-context-shelf-content">{shelf.content}</div>
    </div>
  );
};
