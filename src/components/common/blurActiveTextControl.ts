/**
 * Снимает фокус с внешнего текстового контрола (заголовка карты, инспектора, переименования снимка и т.д.)
 * при клике по нефокусируемой SVG-сцене холста, чтобы штатно срабатывал `onBlur` (применение текста как по Enter),
 * в том числе внутри контейнеров с `user-select: none` или при `preventDefault()` панорамирования.
 */
export function blurActiveExternalTextControl(clickedTarget?: EventTarget | null): void {
  if (typeof document === 'undefined') return;
  const active = document.activeElement as HTMLElement | null;
  if (!active || active === document.body || active === document.documentElement) return;
  if (clickedTarget instanceof Node && active.contains(clickedTarget)) return;

  const tag = active.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || active.isContentEditable) {
    active.blur();
  }
}
