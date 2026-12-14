// SPDX-License-Identifier: Apache-2.0

export type ShorePhase = 'rhythm' | 'rest' | 'score';
export const SHORE_RATE = 24000;
const seconds = 24;
const tau = Math.PI * 2;

// The same four breakers form the pulse and the score. The ebb leaves room
// between the two remaining waves. Times wrap around the loop boundary.
const crests = [1.3, 7.1, 13.4, 19.25];
const strengths = [1, 0.79, 1.08, 0.87];
const notes = [293.66, 440, 587.33, 659.26, 493.88, 440, 369.99, 220];

function envelope(t: number, channel: number, rest: boolean) {
  let swell = 0,
    foam = 0;
  for (let i = 0; i < crests.length; i += rest ? 2 : 1) {
    const travel = (channel - 0.5) * (i < 2 ? 0.36 : -0.4);
    const age = ((t + seconds + 4 - crests[i] - travel) % seconds) - 4;
    const amp = strengths[i];
    // Low water arrives before the spray. A smaller returning wash follows it.
    swell += amp * Math.exp(-Math.abs(age + 0.36) / (age < -0.36 ? 0.91 : 1.34));
    const surge = age < 0 ? Math.exp(6 * age) : Math.exp(-age / (rest ? 1.1 : 1.95));
    foam += amp * (surge + 0.16 * Math.exp(-Math.abs(age - 2.25) / 0.55));
  }
  const ripples =
    1 +
    0.12 * Math.sin(tau * ((t * 29) / seconds + 0.1 * channel)) +
    0.09 * Math.sin((tau * t * 79) / seconds) +
    0.05 * Math.sin((tau * t * 137) / seconds);
  return [swell + (rest ? 0.025 : 0.18), foam * ripples + (rest ? 0.004 : 0.032)];
}

// Pure PCM synthesis. Fixed seeds keep the shoreline spatially stable between
// perspectives. No microphone, downloaded samples or audio work on page load.
export function renderShore(phase: ShorePhase, channel: number): Float32Array {
  const length = SHORE_RATE * seconds;
  const out = new Float32Array(length);
  let seed = 71261 + channel * 98251;
  let deep = 0,
    wash = 0,
    mist = 0,
    drift = 0;
  const block = 96;
  let [water, foam] = envelope(0, channel, phase === 'rest');
  for (let offset = 0; offset < length; offset += block) {
    const [w, f] = envelope((offset + block) / SHORE_RATE, channel, phase === 'rest');
    const dw = (w - water) / block,
      df = (f - foam) / block;
    for (let i = offset; i < offset + block; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const noise = seed / 2147483648 - 1;
      deep += 0.045 * (noise - deep);
      drift += 0.012 * (deep - drift);
      wash += 0.21 * (noise - wash);
      mist += 0.63 * (noise - mist);
      out[i] = (deep - drift) * water * 0.91 + ((wash - deep) * 0.39 + (mist - wash) * 0.14) * foam;
      water += dw;
      foam += df;
    }
  }
  if (phase === 'score') {
    notes.forEach((pitch, i) => {
      const onset = crests[Math.floor(i / 2)] + (i % 2 ? 2.15 : -0.65);
      const gain = i % 2 === channel ? 0.078 : 0.051;
      for (let j = 0; j < SHORE_RATE * 6; j++) {
        const t = j / SHORE_RATE;
        const a = tau * pitch * t;
        const env = (1 - Math.exp(-t * 9)) * Math.exp(-t * 0.86);
        const idx = (Math.round(onset * SHORE_RATE) + j) % length;
        out[idx] +=
          gain * env * (Math.sin(a) + 0.31 * Math.sin(a * 2.002) + 0.13 * Math.sin(3 * a));
      }
    });
  }
  // Join at zero amplitude during the quiet lead-in.
  for (let i = 0; i < 240; i++) {
    out[i] *= i / 240;
    out[length - 1 - i] *= i / 240;
  }
  return out;
}
