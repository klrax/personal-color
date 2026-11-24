// Reading stability (3.15) on synthetic lips: skin everywhere, a lower lip, eyes only as landmark
// positions (eyes closed: the white balance falls back to the skin highlight).
import { isPointInPolygon } from '../geometry';
import type { Point3 } from '../landmarks';
import { coreColor, lipCore } from '../lips';
import type { Image } from '../masks';
import { downscale, pooledSpread, readingStability, type StabilityInput } from '../stability';

// Every lip pixel in the core, so a two-color lip's whole and halves are simple means.
jest.mock('../config', () => {
  const { pipelineConfig } = jest.requireActual('../config');
  return { pipelineConfig: { ...pipelineConfig, regions: { ...pipelineConfig.regions, lips: { ...pipelineConfig.regions.lips, coreTopFraction: 1 } } } };
});

const W = 200;
const H = 100;
const SKIN = [200, 150, 130];
const OUTER = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291];
const INNER = [308, 324, 318, 402, 317, 14, 87, 178, 88, 95, 78];
const LEFT_EYE = [263, 249, 390, 373, 374, 380, 381, 382, 466, 388, 387, 386, 385, 384, 398, 362];
const RIGHT_EYE = [33, 7, 163, 144, 145, 153, 154, 155, 246, 161, 160, 159, 158, 157, 173, 133];
const curve = (sag: number, fromX: number, step: number) =>
  Array.from({ length: 11 }, (_, i) => ({ x: fromX + step * i, y: 50 + sag * Math.sin((Math.PI * i) / 10), z: 0 }));
const outer = curve(20, 60, 8);
const inner = curve(4, 140, -8);
const polygon = [...outer, ...inner];

// Lip as above; the eyes' centres `eyeDistance` apart (0: no shift).
function landmarks(eyeDistance: number): Point3[] {
  const points: Point3[] = Array.from({ length: 478 }, () => ({ x: 100, y: 50, z: 0 }));
  OUTER.forEach((index, i) => (points[index] = outer[i]));
  INNER.forEach((index, i) => (points[index] = inner[i]));
  LEFT_EYE.forEach((index) => (points[index] = { x: 100 + eyeDistance / 2, y: 20, z: 0 }));
  RIGHT_EYE.forEach((index) => (points[index] = { x: 100 - eyeDistance / 2, y: 20, z: 0 }));
  return points;
}

function lipImage(lipAt: (x: number, y: number) => number[]): Image {
  const pixels = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i += 1) {
    const [x, y] = [i % W, Math.floor(i / W)];
    pixels.set([...(isPointInPolygon({ x, y }, polygon) ? lipAt(x, y) : SKIN), 255], i * 4);
  }
  return { pixels, width: W, height: H };
}

function input(image: Image, eyeDistance = 0): StabilityInput {
  return {
    crop: { ...image, landmarks: landmarks(eyeDistance) },
    balanced: image,
    eyesOpenEnough: false,
    skinColor: null,
    highlightLightness: 80,
    lipScale: 1,
    reference: 1,
  };
}

test('downscale: nearest pixel to 360 px wide, smaller images untouched', () => {
  const wide: Image = { width: 720, height: 2, pixels: new Uint8Array(720 * 2 * 4).map((_, i) => Math.floor(i / 4) % 256) };
  const { image, factor } = downscale(wide, 360);
  expect([image.width, image.height, factor]).toEqual([360, 1, 2]);
  expect(image.pixels[4]).toBe(2); // pixel 1 comes from source pixel 2
  expect(downscale(lipImage(() => [180, 90, 90]), 360).factor).toBe(1);
});

test('lip core halves: split at x', () => {
  const lip = lipCore(lipImage((x) => (x < 100 ? [180, 90, 90] : [180, 90, 140])), landmarks(0));
  expect(coreColor(lip, { splitX: 100, left: true })?.b).toBeCloseTo(90 / 255);
  expect(coreColor(lip, { splitX: 100, left: false })?.b).toBeCloseTo(140 / 255);
});

test('each group spreads around its own mean', () => {
  // Shifted 0 and 2 (variance 1); halves all 10 (variance 0): spread 1, not the 4.4 of one mean.
  expect(pooledSpread([[0, 0], [2, 0]], [[10, 0], [10, 0], [10, 0]], 0)).toBeCloseTo(1);
});

test('a uniform lip with no shift is perfectly stable', () => {
  const result = readingStability(input(lipImage(() => [180, 90, 90])));
  expect(result?.warmCool).toBeCloseTo(0, 12);
  expect(result?.lightDeep).toBeCloseTo(0, 12);
  expect(result?.variants).toBe(8);
});

test('different lip halves: warm/cool spread = √(var of whole, left, right) / 0.027667 (B19 refit)', () => {
  const result = readingStability(input(lipImage((x) => (x < 100 ? [180, 90, 90] : [180, 90, 140]))));
  const left = 0;
  const right = (140 - 90) / 255;
  const whole = coreColor(lipCore(lipImage((x) => (x < 100 ? [180, 90, 90] : [180, 90, 140])), landmarks(0)))!;
  const values = [whole.b - whole.g, left, right];
  const mean = values.reduce((s, v) => s + v, 0) / 3;
  const expected = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / 3) / 0.027667;
  expect(result?.warmCool).toBeCloseTo(expected, 6);
  expect(result?.lightDeep).toBeGreaterThan(0);
});

test('shifting the regions onto a different color makes the reading unstable', () => {
  // A lip whose bottom rows are bluer: the up / down shifts (2% of a 400 px eye distance = 8 px) read it differently.
  const result = readingStability(input(lipImage((_, y) => (y > 60 ? [180, 90, 150] : [180, 90, 90])), 400));
  expect(result?.warmCool).toBeGreaterThan(0.5);
});

test('no lip pixels: no stability', () => {
  const noLip: StabilityInput = { ...input(lipImage(() => [180, 90, 90])), balanced: { pixels: new Uint8Array(4), width: 1, height: 1 } };
  expect(readingStability(noLip)).toBeNull();
});
