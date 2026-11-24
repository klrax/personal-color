// The splash bubbles' and sparkles' motion: the prototype's CSS keyframes (app/globals.css
// lc-bubble-rise, lc-twinkle) as functions of the phase (0..1 through one cycle), run as worklets.
export type Bubble = {
  x: number; // centre, share of the screen width
  size: number;
  durSec: number;
  delaySec: number;
  driftPx: number;
  peak: number; // max opacity
  restY: number; // top, share of the screen height, when motion is off
  spin: number; // start angle (deg) of the iridescent film
};

// Hand-set in the prototype (components/splash-decor.tsx); every x stays in the left (≤30%) or
// right (≥78%) gutter, so no bubble crosses the face.
export const BUBBLES: Bubble[] = [
  { x: 0.08, size: 120, durSec: 26, delaySec: -3, driftPx: 20, peak: 0.6, restY: 0.58, spin: 20 },
  { x: 0.18, size: 44, durSec: 17, delaySec: -11, driftPx: -16, peak: 0.85, restY: 0.34, spin: 200 },
  { x: 0.24, size: 66, durSec: 22, delaySec: -7, driftPx: 16, peak: 0.7, restY: 0.72, spin: 120 },
  { x: 0.3, size: 28, durSec: 15, delaySec: -1, driftPx: 10, peak: 0.9, restY: 0.2, spin: 300 },
  { x: 0.13, size: 52, durSec: 19, delaySec: -16, driftPx: 14, peak: 0.78, restY: 0.88, spin: 60 },
  { x: 0.21, size: 84, durSec: 24, delaySec: -14, driftPx: -18, peak: 0.6, restY: 0.46, spin: 240 },
  { x: 0.93, size: 114, durSec: 27, delaySec: -18, driftPx: 20, peak: 0.55, restY: 0.78, spin: 160 },
  { x: 0.83, size: 38, durSec: 18, delaySec: -5, driftPx: -14, peak: 0.85, restY: 0.4, spin: 340 },
  { x: 0.8, size: 44, durSec: 20, delaySec: -9, driftPx: 12, peak: 0.75, restY: 0.28, spin: 90 },
  { x: 0.88, size: 70, durSec: 21, delaySec: -12, driftPx: -16, peak: 0.65, restY: 0.55, spin: 270 },
  { x: 0.79, size: 24, durSec: 13, delaySec: -3, driftPx: 10, peak: 0.95, restY: 0.12, spin: 40 },
  { x: 0.96, size: 32, durSec: 14, delaySec: -6, driftPx: -10, peak: 0.9, restY: 0.63, spin: 210 },
];

export type Sparkle = { x: number; y: number; size: number; durSec: number; delaySec: number };

export const SPARKLES: Sparkle[] = [
  { x: 0.18, y: 0.26, size: 16, durSec: 3.6, delaySec: 0 },
  { x: 0.78, y: 0.2, size: 12, durSec: 3.1, delaySec: -1.4 },
  { x: 0.3, y: 0.62, size: 14, durSec: 4.2, delaySec: -2.6 },
  { x: 0.73, y: 0.6, size: 10, durSec: 2.8, delaySec: -0.8 },
  { x: 0.34, y: 0.12, size: 13, durSec: 3.9, delaySec: -3.1 },
  { x: 0.85, y: 0.7, size: 15, durSec: 4.6, delaySec: -1.9 },
];

// Where in its cycle an animation with this duration and (CSS) delay is at time t (s).
export function phaseAt(tSec: number, durSec: number, delaySec: number): number {
  'worklet';
  const p = ((tSec - delaySec) / durSec) % 1;
  return p < 0 ? p + 1 : p;
}

const lerp = (a: number, b: number, f: number) => {
  'worklet';
  return a + (b - a) * f;
};

// lc-bubble-rise (linear): rises 52% of the screen height by mid-cycle, 108% by the end, swaying
// by driftPx at mid-cycle; fades in over the first 10%, out after 85%.
export function bubbleAt(phase: number, bubble: Bubble, screenHeight: number) {
  'worklet';
  const first = phase <= 0.5;
  const f = first ? phase / 0.5 : (phase - 0.5) / 0.5;
  const dy = first ? lerp(0, -0.52 * screenHeight, f) : lerp(-0.52 * screenHeight, -1.08 * screenHeight, f);
  const dx = first ? lerp(0, bubble.driftPx, f) : lerp(bubble.driftPx, 0, f);
  const scale = first ? lerp(0.9, 1, f) : lerp(1, 1.06, f);
  let opacity = bubble.peak;
  if (phase < 0.1) opacity = lerp(0, bubble.peak, phase / 0.1);
  else if (phase > 0.85) opacity = lerp(bubble.peak, 0, (phase - 0.85) / 0.15);
  return { dx, dy, scale, opacity };
}

// lc-twinkle (ease-in-out, here smoothstep): invisible at a third of its size, full size and
// turned 45° at mid-cycle.
export function sparkleAt(phase: number) {
  'worklet';
  const f = phase <= 0.5 ? phase / 0.5 : (1 - phase) / 0.5;
  const e = f * f * (3 - 2 * f);
  return { opacity: e, scale: lerp(0.3, 1, e), rotateDeg: 45 * e };
}
