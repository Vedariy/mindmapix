// SPDX-License-Identifier: MIT
const events = new EventTarget();
export function libraryChanged() {
  events.dispatchEvent(new Event('change'));
}
export function watchLibrary(fn: () => void) {
  events.addEventListener('change', fn);
  return () => events.removeEventListener('change', fn);
}
