// SPDX-License-Identifier: MIT

import type { Point } from '../model/types';
import {
  VISUAL_VIEWPORT_ZOOM_THRESHOLD,
  getBrowserVisualViewportScale,
} from './viewportZoomGuard';

export interface WheelZoomInput {
  deltaX: number;
  deltaY: number;
  deltaMode?: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
}

/**
 * Вычисляет коэффициент масштабирования холста от колёсика мыши или жеста двумя пальцами на трекпаде
 * (как прокрутки двумя пальцами, так и щипка pinch-to-zoom).
 * Колёсико и два пальца ВСЕГДА масштабируют холст (не панорамируют его).
 */
export function computeWheelZoomFactor(
  e: WheelZoomInput,
  zoomSensitivity = 1,
): number {
  const modeMultiplier = e.deltaMode === 1 ? 28 : e.deltaMode === 2 ? 320 : 1;
  const rawDelta = e.deltaY !== 0 ? e.deltaY : e.shiftKey ? e.deltaX : 0;
  const dy = rawDelta * modeMultiplier;
  if (!Number.isFinite(dy) || dy === 0) return 1;

  const sens = Number.isFinite(zoomSensitivity) && zoomSensitivity > 0 ? zoomSensitivity : 1;
  // Щипок трекпада (ctrlKey/metaKey) даёт малые пошаговые дельты, колесо и скролл 2 пальцами — более крупные
  const rate = (e.ctrlKey || e.metaKey ? 0.006 : 0.0018) * sens;
  const factor = Math.exp(-dy * rate);
  return Math.max(0.55, Math.min(1.85, factor));
}

/**
 * Пересчитывает смещение `pan` при масштабировании вокруг экранной точки `(localX, localY)`
 * для сцен с трансформацией `translate(originX + pan.x, originY + pan.y) scale(zoom)`.
 */
export function zoomPanAroundLocalPoint(params: {
  pan: Point;
  zoom: number;
  nextZoom: number;
  localX: number;
  localY: number;
  originX: number;
  originY: number;
}): Point {
  const { pan, zoom, nextZoom, localX, localY, originX, originY } = params;
  if (!Number.isFinite(zoom) || zoom <= 0 || zoom === nextZoom) return pan;
  const worldX = (localX - originX - pan.x) / zoom;
  const worldY = (localY - originY - pan.y) / zoom;
  return {
    x: localX - originX - worldX * nextZoom,
    y: localY - originY - worldY * nextZoom,
  };
}

interface SafariGestureEventLike extends Event {
  scale?: number;
  clientX?: number;
  clientY?: number;
}

type MultiFingerMode = 'twoFingerZoom' | 'threeFingerPan' | 'lifting';

interface MultiFingerState {
  mode: MultiFingerMode;
  lastDist: number;
  lastX: number;
  lastY: number;
}

export interface CanvasMultiFingerCallbacks {
  onZoomAtLocalPoint: (zoomFactor: number, localX: number, localY: number) => void;
  onPanBy: (dx: number, dy: number) => void;
  onGestureInterrupt?: () => void;
  onGestureEnd?: () => void;
  onThreeFingerPanStateChange?: (active: boolean, centroid?: Point) => void;
}

export interface CanvasMultiFingerController {
  detach: () => void;
  isMultiFingerActive: () => boolean;
  getActiveTouchPointerCount: () => number;
}

/**
 * Единый контроллер мультитач- и трекпад-жестов холста:
 * - 2 пальца (TouchEvent / W3C Touch PointerEvent / Safari GestureEvent) -> масштабирование относительно центра между пальцами;
 * - 3 пальца (TouchEvent / W3C Touch PointerEvent) -> панорамирование холста за центроидом 3 касаний.
 */
export function attachCanvasMultiFingerGestures(
  el: Element & GlobalEventHandlers,
  callbacksRef: { current: CanvasMultiFingerCallbacks },
): CanvasMultiFingerController {
  let touchState: MultiFingerState | null = null;
  let pointerState: MultiFingerState | null = null;
  const activeTouchPointers = new Map<number, Point>();
  let safariLastScale: number | null = null;

  const getTwoTouchesMetrics = (
    p0: { clientX: number; clientY: number },
    p1: { clientX: number; clientY: number },
  ) => ({
    dist: Math.hypot(p1.clientX - p0.clientX, p1.clientY - p0.clientY),
    midX: (p0.clientX + p1.clientX) / 2,
    midY: (p0.clientY + p1.clientY) / 2,
  });

  const getThreeTouchesCentroid = (touches: TouchList): Point => ({
    x: (touches[0]!.clientX + touches[1]!.clientX + touches[2]!.clientX) / 3,
    y: (touches[0]!.clientY + touches[1]!.clientY + touches[2]!.clientY) / 3,
  });

  const getPointerMapMetrics = (pts: Map<number, Point>) => {
    const arr = Array.from(pts.values());
    if (arr.length === 2) {
      return {
        dist: Math.hypot(arr[1]!.x - arr[0]!.x, arr[1]!.y - arr[0]!.y),
        cx: (arr[0]!.x + arr[1]!.x) / 2,
        cy: (arr[0]!.y + arr[1]!.y) / 2,
      };
    }
    let sx = 0;
    let sy = 0;
    for (const p of arr) {
      sx += p.x;
      sy += p.y;
    }
    const n = Math.max(1, arr.length);
    return { dist: 0, cx: sx / n, cy: sy / n };
  };

  const onTouchStart = (e: TouchEvent) => {
    const cb = callbacksRef.current;
    if (e.touches.length >= 2) {
      cb.onGestureInterrupt?.();
    }
    if (
      e.touches.length === 2 &&
      touchState?.mode !== 'threeFingerPan' &&
      touchState?.mode !== 'lifting'
    ) {
      e.preventDefault();
      const m = getTwoTouchesMetrics(e.touches[0]!, e.touches[1]!);
      touchState = {
        mode: 'twoFingerZoom',
        lastDist: m.dist,
        lastX: m.midX,
        lastY: m.midY,
      };
    } else if (e.touches.length === 3) {
      e.preventDefault();
      const c = getThreeTouchesCentroid(e.touches);
      const wasThree = touchState?.mode === 'threeFingerPan';
      touchState = {
        mode: 'threeFingerPan',
        lastDist: 0,
        lastX: c.x,
        lastY: c.y,
      };
      if (!wasThree) {
        cb.onThreeFingerPanStateChange?.(true, c);
      }
    } else if (touchState) {
      e.preventDefault();
      if (e.touches.length > 3) {
        if (touchState.mode === 'threeFingerPan') {
          cb.onThreeFingerPanStateChange?.(false);
        }
        touchState.mode = 'lifting';
      }
    }
  };

  const onTouchMove = (e: TouchEvent) => {
    if (!touchState) return;
    const cb = callbacksRef.current;
    e.preventDefault();

    if (touchState.mode === 'twoFingerZoom' && e.touches.length === 2) {
      const m = getTwoTouchesMetrics(e.touches[0]!, e.touches[1]!);
      if (touchState.lastDist > 4 && m.dist > 4) {
        const factor = Math.max(0.55, Math.min(1.85, m.dist / touchState.lastDist));
        if (Math.abs(factor - 1) > 0.0005) {
          const rect = el.getBoundingClientRect();
          cb.onZoomAtLocalPoint(factor, m.midX - rect.left, m.midY - rect.top);
        }
      }
      touchState.lastDist = m.dist;
      touchState.lastX = m.midX;
      touchState.lastY = m.midY;
    } else if (touchState.mode === 'threeFingerPan' && e.touches.length === 3) {
      const c = getThreeTouchesCentroid(e.touches);
      const dx = c.x - touchState.lastX;
      const dy = c.y - touchState.lastY;
      touchState.lastX = c.x;
      touchState.lastY = c.y;
      if (dx !== 0 || dy !== 0) {
        cb.onPanBy(dx, dy);
      }
    }
  };

  const onTouchEndOrCancel = (e: TouchEvent) => {
    if (!touchState) return;
    const cb = callbacksRef.current;
    if (e.touches.length === 0) {
      const wasThree = touchState.mode === 'threeFingerPan';
      touchState = null;
      if (wasThree) {
        cb.onThreeFingerPanStateChange?.(false);
      }
      cb.onGestureEnd?.();
    } else if (e.touches.length === 3 && touchState.mode === 'threeFingerPan') {
      const c = getThreeTouchesCentroid(e.touches);
      touchState.lastX = c.x;
      touchState.lastY = c.y;
    } else if (e.touches.length < 3 && touchState.mode === 'threeFingerPan') {
      touchState.mode = 'lifting';
      cb.onThreeFingerPanStateChange?.(false);
      cb.onGestureEnd?.();
    } else if (e.touches.length < 2 && touchState.mode === 'twoFingerZoom') {
      touchState.mode = 'lifting';
      cb.onGestureEnd?.();
    }
  };

  const onTouchPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    const cb = callbacksRef.current;
    activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const count = activeTouchPointers.size;
    if (count >= 2) {
      cb.onGestureInterrupt?.();
    }
    if (touchState) return;

    if (
      count === 2 &&
      pointerState?.mode !== 'threeFingerPan' &&
      pointerState?.mode !== 'lifting'
    ) {
      const m = getPointerMapMetrics(activeTouchPointers);
      pointerState = {
        mode: 'twoFingerZoom',
        lastDist: m.dist,
        lastX: m.cx,
        lastY: m.cy,
      };
    } else if (count === 3) {
      const m = getPointerMapMetrics(activeTouchPointers);
      const wasThree = pointerState?.mode === 'threeFingerPan';
      pointerState = {
        mode: 'threeFingerPan',
        lastDist: 0,
        lastX: m.cx,
        lastY: m.cy,
      };
      if (!wasThree) {
        cb.onThreeFingerPanStateChange?.(true, { x: m.cx, y: m.cy });
      }
    } else if (pointerState && count > 3) {
      if (pointerState.mode === 'threeFingerPan') {
        cb.onThreeFingerPanStateChange?.(false);
      }
      pointerState.mode = 'lifting';
    }
  };

  const onTouchPointerMove = (e: PointerEvent) => {
    if (e.pointerType !== 'touch' || !activeTouchPointers.has(e.pointerId)) return;
    activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touchState || !pointerState) return;
    const cb = callbacksRef.current;
    const count = activeTouchPointers.size;

    if (pointerState.mode === 'twoFingerZoom' && count === 2) {
      const m = getPointerMapMetrics(activeTouchPointers);
      if (pointerState.lastDist > 4 && m.dist > 4) {
        const factor = Math.max(0.55, Math.min(1.85, m.dist / pointerState.lastDist));
        if (Math.abs(factor - 1) > 0.0005) {
          const rect = el.getBoundingClientRect();
          cb.onZoomAtLocalPoint(factor, m.cx - rect.left, m.cy - rect.top);
        }
      }
      pointerState.lastDist = m.dist;
      pointerState.lastX = m.cx;
      pointerState.lastY = m.cy;
    } else if (pointerState.mode === 'threeFingerPan' && count === 3) {
      const m = getPointerMapMetrics(activeTouchPointers);
      const dx = m.cx - pointerState.lastX;
      const dy = m.cy - pointerState.lastY;
      pointerState.lastX = m.cx;
      pointerState.lastY = m.cy;
      if (dx !== 0 || dy !== 0) {
        cb.onPanBy(dx, dy);
      }
    }
  };

  const onTouchPointerUp = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    activeTouchPointers.delete(e.pointerId);
    if (!pointerState) return;
    const cb = callbacksRef.current;
    const count = activeTouchPointers.size;

    if (count === 0) {
      const wasThree = pointerState.mode === 'threeFingerPan';
      pointerState = null;
      if (wasThree) {
        cb.onThreeFingerPanStateChange?.(false);
      }
    } else if (count < 3 && pointerState.mode === 'threeFingerPan') {
      pointerState.mode = 'lifting';
      cb.onThreeFingerPanStateChange?.(false);
    } else if (count < 2 && pointerState.mode === 'twoFingerZoom') {
      pointerState.mode = 'lifting';
    }
  };

  const onSafariGestureStart = (ev: Event) => {
    if (touchState || activeTouchPointers.size >= 2) return;
    if (getBrowserVisualViewportScale() > VISUAL_VIEWPORT_ZOOM_THRESHOLD) return;
    const e = ev as SafariGestureEventLike;
    e.preventDefault();
    e.stopPropagation();
    safariLastScale = typeof e.scale === 'number' && e.scale > 0 ? e.scale : 1;
    callbacksRef.current.onGestureInterrupt?.();
  };

  const onSafariGestureChange = (ev: Event) => {
    if (touchState || activeTouchPointers.size >= 2 || safariLastScale === null) return;
    if (getBrowserVisualViewportScale() > VISUAL_VIEWPORT_ZOOM_THRESHOLD) return;
    const e = ev as SafariGestureEventLike;
    e.preventDefault();
    e.stopPropagation();
    const nextScale = typeof e.scale === 'number' && e.scale > 0 ? e.scale : safariLastScale;
    const factor = Math.max(0.55, Math.min(1.85, nextScale / safariLastScale));
    safariLastScale = nextScale;
    if (Math.abs(factor - 1) > 0.0005) {
      const rect = el.getBoundingClientRect();
      const cx = typeof e.clientX === 'number' ? e.clientX : rect.left + rect.width / 2;
      const cy = typeof e.clientY === 'number' ? e.clientY : rect.top + rect.height / 2;
      callbacksRef.current.onZoomAtLocalPoint(factor, cx - rect.left, cy - rect.top);
    }
  };

  const onSafariGestureEnd = () => {
    safariLastScale = null;
    callbacksRef.current.onGestureEnd?.();
  };

  el.addEventListener('touchstart', onTouchStart, { passive: false });
  el.addEventListener('touchmove', onTouchMove, { passive: false });
  el.addEventListener('touchend', onTouchEndOrCancel);
  el.addEventListener('touchcancel', onTouchEndOrCancel);
  el.addEventListener('pointerdown', onTouchPointerDown, { capture: true });
  window.addEventListener('pointermove', onTouchPointerMove);
  window.addEventListener('pointerup', onTouchPointerUp);
  window.addEventListener('pointercancel', onTouchPointerUp);
  el.addEventListener('gesturestart', onSafariGestureStart, { passive: false });
  el.addEventListener('gesturechange', onSafariGestureChange, { passive: false });
  el.addEventListener('gestureend', onSafariGestureEnd);

  return {
    detach: () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEndOrCancel);
      el.removeEventListener('touchcancel', onTouchEndOrCancel);
      el.removeEventListener('pointerdown', onTouchPointerDown, { capture: true });
      window.removeEventListener('pointermove', onTouchPointerMove);
      window.removeEventListener('pointerup', onTouchPointerUp);
      window.removeEventListener('pointercancel', onTouchPointerUp);
      el.removeEventListener('gesturestart', onSafariGestureStart);
      el.removeEventListener('gesturechange', onSafariGestureChange);
      el.removeEventListener('gestureend', onSafariGestureEnd);
    },
    isMultiFingerActive: () =>
      touchState !== null || pointerState !== null || safariLastScale !== null,
    getActiveTouchPointerCount: () => activeTouchPointers.size,
  };
}
