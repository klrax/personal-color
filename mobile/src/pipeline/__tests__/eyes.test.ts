// Eye whites and iris on a synthetic crop: two eyes with a brown iris, black pupil and colored
// eye whites, so every expected color is a color that was painted.
import { srgbToLinear } from '../color';
import { CONTOURS, type ContourName } from '../contours';
import { eyeWhiteToSkin, measureIris, measureSclera } from '../eyes';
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

const as01 = (rgb: number[]) => ({ r: rgb[0] / 255, g: rgb[1] / 255, b: rgb[2] / 255 });
const expectColor = (actual: { r: number; g: number; b: number } | null, rgb: number[]) => {
  const expected = as01(rgb);
  expect(actual?.r).toBeCloseTo(expected.r, 10);
  expect(actual?.g).toBeCloseTo(expected.g, 10);
  expect(actual?.b).toBeCloseTo(expected.b, 10);
};

describe('measureSclera', () => {
  test('open eyes: the eye-white color exactly (no iris or pupil), usable, both eyes agree', () => {
    const sclera = measureSclera(eyeImage(), landmarks());
    expectColor(sclera.color, WHITE);
    expect(sclera.pixelCount).toBeGreaterThan(100);
    expect(sclera.visibleShare).toBeCloseTo(sclera.pixelCount / (W * H));
    expect(sclera.usable).toBe(true);
    expect(sclera.disagreement).toBeCloseTo(0);
  });

  test('colorful pixels (tear duct) are dropped', () => {
    const clean = measureSclera(eyeImage(), landmarks());
    const tearDuct = (x: number, y: number) => (x >= 117 && x <= 120 && y >= 48 && y <= 52 ? [200, 60, 60] : null);
    const withDuct = measureSclera(eyeImage({ extra: tearDuct }), landmarks());
    expect(withDuct.pixelCount).toBeLessThan(clean.pixelCount);
    expectColor(withDuct.color, WHITE);
  });

  test('warm light: eye whites kept and read as the light, the tear duct still dropped', () => {
    const WARM = [250, 215, 180]; // saturation 0.27: an absolute 0.15 limit dropped every pixel
    const tearDuct = (x: number, y: number) => (x >= 117 && x <= 120 && y >= 48 && y <= 52 ? [220, 40, 40] : null);
    const sclera = measureSclera(eyeImage({ whiteAt: () => WARM, extra: tearDuct }), landmarks());
    expect(sclera.usable).toBe(true);
    expect(sclera.pixelCount).toBeGreaterThan(100);
    expectColor(sclera.color, WARM);
  });

  test('brightness: the brighter half of the eye whites, so darker lid pixels in the region don\'t lower it', () => {
    const clean = measureSclera(eyeImage(), landmarks());
    expect(clean.brightness).toBeCloseTo(srgbToLinear(240 / 255));
    // A grey shadow (a lid edge) over the lower part of each eye: the mean color darkens, the
    // brightness doesn't.
    const lid = (_: number, y: number) => (y >= 52 ? [150, 147, 144] : null);
    const shaded = measureSclera(eyeImage({ extra: lid }), landmarks());
    expect(shaded.color!.r).toBeLessThan(clean.color!.r - 0.02);
    expect(shaded.brightness).toBeCloseTo(clean.brightness!, 6);
  });

  test('a bluer right eye and a yellower left: disagreement = √2 × ln(240 / 230)', () => {
    const sclera = measureSclera(eyeImage({ whiteAt: (x) => (x < W / 2 ? [230, 235, 240] : WHITE) }), landmarks());
    expect(sclera.disagreement).toBeCloseTo(Math.SQRT2 * Math.log(240 / 230), 10);
  });

  test('closed eyes (flat contour): no pixels, not usable, no color or disagreement', () => {
    expect(measureSclera(eyeImage(), landmarks(0))).toEqual({
      color: null,
      brightness: null,
      pixelCount: 0,
      visibleShare: 0,
      usable: false,
      disagreement: null,
    });
  });
});

describe('measureIris', () => {
  test('the ring between 0.4 and 0.9 of the iris: brown only, no pupil or eye white', () => {
    const iris = measureIris(eyeImage(), landmarks());
    expectColor(iris.color, BROWN);
    expect(iris.usable).toBe(true);
  });

  test('a catchlight in the ring is dropped', () => {
    const plain = measureIris(eyeImage(), landmarks());
    const glint = (x: number, y: number) => (x === 145 && y === 50 ? [255, 255, 255] : null);
    const withGlint = measureIris(eyeImage({ extra: glint }), landmarks());
    expect(withGlint.pixelCount).toBe(plain.pixelCount - 1);
    expectColor(withGlint.color, BROWN);
  });
});

describe('eyeWhiteToSkin', () => {
  test('linear luminance of the eye white over the skin', () => {
    const gray = (value: number) => ({ r: value, g: value, b: value });
    expect(eyeWhiteToSkin(gray(0.5), gray(0.5))).toBeCloseTo(1);
    expect(eyeWhiteToSkin(gray(0.5), gray(1))).toBeCloseTo(srgbToLinear(0.5));
  });
});
