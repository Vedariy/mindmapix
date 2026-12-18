// SPDX-License-Identifier: MIT
// Keep the same landmark when switching from the personal Home to notes or sky.
// Match the centred .thought-body width and the portal's horizontal padding.
export function horizonZone(w: number, h: number) {
  const inset = w >= 1600 ? Math.max(w * 0.09, (w - 2220) / 2) : Math.min(92, w * 0.045);
  return {
    x: w < 780 ? w - 64 : w - inset - 54,
    // Lower the previous centre by a quarter of the new disc diameter.
    y: h - (w < 780 ? 27 : 26),
    radius: Math.min(106, w * 0.13, h * 0.23),
  };
}
