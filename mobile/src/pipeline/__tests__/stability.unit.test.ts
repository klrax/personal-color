// B25: which reference the shifted variants of the reading stability use. The scores call is watched, the
// rest is real; both settings are set here.
import { pipelineConfig } from '../config';
import { isPointInPolygon } from '../geometry';
import type { Point3 } from '../landmarks';
import type { Image } from '../masks';
import { lightReference, rawScores } from '../scores';
import { readingStability, type StabilityInput } from '../stability';

jest.mock('../scores', () => {
  const actual = jest.requireActual('../scores');
  return { ...actual, rawScores: jest.fn(actual.rawScores) };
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

function input(image: Image, reference: number, highlightLightness: number): StabilityInput {
  return { crop: { ...image, landmarks: landmarks(30) }, balanced: image, eyesOpenEnough: false, skinColor: null, highlightLightness, lipScale: 1, reference };
}

const references = () => jest.mocked(rawScores).mock.calls.map((call) => call[2]);
let pinned: { restore: () => void };
const source = (value: 'eye-whites' | 'skin') => {
  pinned = jest.replaceProperty(pipelineConfig.scores as { lightReferenceSource: string }, 'lightReferenceSource', value);
};
beforeEach(() => jest.mocked(rawScores).mockClear());
afterEach(() => pinned.restore());

test("'skin': every variant, shifted or not, keeps the photo's own reference", () => {
  source('skin');
  readingStability(input(lipImage(() => [180, 90, 90]), 0.37, 80));
  const used = references();
  expect(used.length).toBe(8); // the whole lip, 5 shifted variants, 2 halves
  expect(used.every((reference) => reference === 0.37)).toBe(true);
});

test("'eye-whites': the shifted variants find their own reference; the whole lip and halves keep the photo's", () => {
  source('eye-whites');
  readingStability(input(lipImage(() => [180, 90, 90]), 0.37, 80));
  const used = references();
  expect(used.length).toBe(8);
  const own = used.filter((reference) => reference !== 0.37);
  expect(own.length).toBe(5);
  // Eyes closed, white balance on the skin highlight: with no eye whites the reference is lightReference's fallback.
  own.forEach((reference) => expect(Number.isFinite(reference)).toBe(true));
  expect(lightReference(null, null, 80)).not.toBe(0.37);
});

test("'skin': the highlight L* no longer reaches the reading (two photos differing only in it read the same)", () => {
  source('skin');
  const a = readingStability(input(lipImage(() => [180, 90, 90]), 0.5, 30));
  const b = readingStability(input(lipImage(() => [180, 90, 90]), 0.5, 95));
  expect(a).toEqual(b);
});
