// B25: unshadedEyeWhite on a synthetic crop (the fixture of eyes.test.ts: two eyes, every pixel a painted
// color), worked by hand: the count of candidate pixels bright enough, per eye distance squared times 10^4.
import { pipelineConfig } from '../config';
import { CONTOURS, type ContourName } from '../contours';
import { measureSclera, unshadedEyeWhite } from '../eyes';
import type { Point } from '../landmarks';
import type { Image } from '../masks';

const W = 200;
const H = 100;
const IRIS_RADIUS = 8;
const EYES = [
  { cx: 140, cy: 50 }, // subject's left
  { cx: 60, cy: 50 }, // subject's right
];
const WHITE = [240, 235, 230];
const BROWN = [90, 60, 40];
const PUPIL = [10, 10, 10];

const ellipse = (cx: number, cy: number, rx: number, ry: number, count: number): Point[] =>
  Array.from({ length: count }, (_, i) => {
    const t = (i / count) * 2 * Math.PI;
    return { x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) };
  });

// Right, top, left, bottom on the iris edge, the first repeated (as the contour lists it).
const irisRing = (cx: number, cy: number): Point[] => [
  { x: cx + IRIS_RADIUS, y: cy },
  { x: cx, y: cy - IRIS_RADIUS },
  { x: cx - IRIS_RADIUS, y: cy },
  { x: cx, y: cy + IRIS_RADIUS },
  { x: cx + IRIS_RADIUS, y: cy },
];

// 478 landmarks: eye contours (30 px half-width, `eyeHalfHeight` tall) and iris rings placed.
function landmarks(eyeHalfHeight = 12): Point[] {
  const points: Point[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
  const place = (contour: ContourName, positions: Point[]) =>
    CONTOURS[contour].forEach((index, i) => {
      points[index] = positions[i];
    });
  place('leftEye', ellipse(EYES[0].cx, EYES[0].cy, 30, eyeHalfHeight, 17));
  place('rightEye', ellipse(EYES[1].cx, EYES[1].cy, 30, eyeHalfHeight, 17));
  place('leftIris', irisRing(EYES[0].cx, EYES[0].cy));
  place('rightIris', irisRing(EYES[1].cx, EYES[1].cy));
  return points;
}

type Paint = { whiteAt?: (x: number) => number[]; extra?: (x: number, y: number) => number[] | null };

// Pupil (radius 0.3 × iris), brown iris out to the iris edge, eye white everywhere else.
function eyeImage({ whiteAt = () => WHITE, extra = () => null }: Paint = {}): Image {
  const pixels = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i += 1) {
    const [x, y] = [i % W, Math.floor(i / W)];
    const distance = Math.min(...EYES.map(({ cx, cy }) => Math.hypot(x - cx, y - cy)));
    const base = distance <= 0.3 * IRIS_RADIUS ? PUPIL : distance <= IRIS_RADIUS ? BROWN : whiteAt(x);
    pixels.set([...(extra(x, y) ?? base), 255], i * 4);
  }
  return { pixels, width: W, height: H };
}


const settings = pipelineConfig.regions.sclera;
const lines = settings.unshaded as { fraction: number; percentile: number };
const eyeDistanceSquared = (points: Point[]) => (points[263].x - points[33].x) ** 2 + (points[263].y - points[33].y) ** 2;
const per = (count: number, points: Point[]) => (count / eyeDistanceSquared(points)) * 1e4;

describe('unshadedEyeWhite', () => {
  test('uniform eye white: every candidate pixel counts, per eye distance squared x 10^4', () => {
    const points = landmarks();
    const candidates = measureSclera(eyeImage(), points).pixelCount;
    expect(candidates).toBeGreaterThan(100);
    expect(unshadedEyeWhite(eyeImage(), points)).toBeCloseTo(per(candidates, points), 8);
  });

  test('a shaded half (under 70% of the top brightness) is not counted; about half remains', () => {
    const points = landmarks();
    const lid = (_: number, y: number) => (y >= 50 ? [150, 147, 144] : null); // linear 0.30 vs 0.87: 35% as bright
    const all = unshadedEyeWhite(eyeImage(), points);
    const half = unshadedEyeWhite(eyeImage({ extra: lid }), points);
    expect(half).toBeGreaterThan(0.4 * all);
    expect(half).toBeLessThan(0.6 * all);
  });

  test('the fraction line: pixels at exactly the line count, just under do not', () => {
    const points = landmarks();
    const GREY = [150, 150, 150];
    const lid = (_: number, y: number) => (y >= 50 ? GREY : null);
    const ratio = ((150 / 255 + 0.055) / 1.055) ** 2.4 / (((240 / 255 + 0.055) / 1.055) ** 2.4); // grey / white, linear
    const original = lines.fraction;
    try {
      lines.fraction = ratio * 0.999;
      const counted = unshadedEyeWhite(eyeImage({ extra: lid }), points);
      expect(counted).toBeCloseTo(unshadedEyeWhite(eyeImage(), points), 8); // all pass
      lines.fraction = ratio * 1.001;
      const dropped = unshadedEyeWhite(eyeImage({ extra: lid }), points);
      expect(dropped).toBeLessThan(0.6 * counted);
    } finally {
      lines.fraction = original;
    }
  });

  test('the top is the 95th percentile, so a few very bright pixels (a glint) do not set the bar', () => {
    const points = landmarks();
    const dim = [150, 150, 150];
    const base = () => dim;
    const glints = (share: number) => eyeImage({ whiteAt: base, extra: (x, y) => ((x * 7 + y * 13) % 100 < share ? [255, 255, 255] : null) });
    const dimOnly = unshadedEyeWhite(eyeImage({ whiteAt: base }), points);
    expect(unshadedEyeWhite(glints(2), points)).toBeCloseTo(dimOnly, 8); // 2% bright: top is still the dim level
    expect(unshadedEyeWhite(glints(30), points)).toBeLessThan(0.6 * dimOnly); // 30% bright: the dim pixels fall under 70%
  });

  test('closed eyes: no candidates, 0', () => {
    expect(unshadedEyeWhite(eyeImage(), landmarks(0))).toBe(0);
  });

  test('colorful pixels (tear duct) are not eye white and not counted', () => {
    const points = landmarks();
    const tearDuct = (x: number, y: number) => (x >= 117 && x <= 120 && y >= 48 && y <= 52 ? [200, 60, 60] : null);
    expect(unshadedEyeWhite(eyeImage({ extra: tearDuct }), points)).toBeLessThan(unshadedEyeWhite(eyeImage(), points));
  });

  test('a pixel exactly at the line counts (fraction 1: every uniform pixel equals the top)', () => {
    const points = landmarks();
    const original = lines.fraction;
    try {
      lines.fraction = 1;
      expect(unshadedEyeWhite(eyeImage(), points)).toBeCloseTo(per(measureSclera(eyeImage(), points).pixelCount, points), 8);
    } finally {
      lines.fraction = original;
    }
  });

  test('eye distance counts the vertical too: one eye lower (a tilted head)', () => {
    const original = EYES[0].cy;
    try {
      EYES[0].cy = 62;
      const points = landmarks();
      expect(points[263].y).not.toBeCloseTo(points[33].y, 0);
      expect(unshadedEyeWhite(eyeImage(), points)).toBeCloseTo(per(measureSclera(eyeImage(), points).pixelCount, points), 8);
    } finally {
      EYES[0].cy = original;
    }
  });

  test('no candidates and no eye distance (all landmarks on one point): 0, not NaN', () => {
    const points = landmarks(0).map(() => ({ x: 5, y: 5 }));
    expect(unshadedEyeWhite(eyeImage(), points)).toBe(0);
  });
});
