// SPDX-License-Identifier: MIT

/**
 * Порог, выше которого считается, что браузер (Chromium/Thorium/Safari на macOS)
 * находится в режиме Visual Viewport Pinch-Zoom или Smart Zoom
 * (в меню браузера при этом всё ещё отображается «Zoom: 100%»).
 */
export const VISUAL_VIEWPORT_ZOOM_THRESHOLD = 1.02;

/**
 * Возвращает текущий коэффициент Visual Viewport zoom браузера (`1` в норме).
 */
export function getBrowserVisualViewportScale(): number {
  if (typeof window === 'undefined' || !window.visualViewport) return 1;
  const scale = window.visualViewport.scale;
  return typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/**
 * Если страница уже увеличена через Visual Viewport pinch-zoom / Smart Zoom (`scale > 1.02`),
 * пропускаем жест сведения двух пальцев (`ctrlKey/metaKey` + `deltaY > 0`) к браузеру без `preventDefault()`,
 * чтобы пользователь мог свободно вернуть масштаб страницы обратно к 100%, а не застревать в нём.
 */
export function shouldAllowBrowserPinchZoomOut(
  e: Pick<WheelEvent, 'ctrlKey' | 'metaKey' | 'deltaY'>,
): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.deltaY <= 0) return false;
  return getBrowserVisualViewportScale() > VISUAL_VIEWPORT_ZOOM_THRESHOLD;
}
