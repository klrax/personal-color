// The lower lip on a synthetic crop: a crescent between two curves, painted lip colors on skin.
import { rgbToLab } from '../color';
import { isPointInPolygon } from '../geometry';
import type { Point } from '../landmarks';
import { lipsBlocked, lowerLipMask, measureLips } from '../lips';
import type { Image, Mask } from '../masks';

const W = 200;
const H = 100;
const SKIN = [200, 150, 130];
const LIP = [180, 90, 90];
// Spec 3.9: outer edge 61 … 291, then inner edge 308 … 78.
const OUTER = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291];
const INNER = [308, 324, 318, 402, 317, 14, 87, 178, 88, 95, 78];

// Outer edge sags 20 px below y = 50, inner edge 4 px; both from x = 60 to 140.
const curve = (sag: number, fromX: number, step: number): Point[] =>
  Array.from({ length: 11 }, (_, i) => ({ x: fromX + step * i, y: 50 + sag * Math.sin((Math.PI * i) / 10) }));
const outer = curve(20, 60, 8);
const inner = curve(4, 140, -8);
const polygon = [...outer, ...inner];

function landmarks(): Point[] {
  const points: Point[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
  OUTER.forEach((index, i) => (points[index] = outer[i]));
  INNER.forEach((index, i) => (points[index] = inner[i]));
  return points;
}

// Skin everywhere, `lipAt` inside the lip.
function lipImage(lipAt: (x: number, y: number) => number[]): Image {
  const pixels = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i += 1) {
    const [x, y] = [i % W, Math.floor(i / W)];
    pixels.set([...(isPointInPolygon({ x, y }, polygon) ? lipAt(x, y) : SKIN), 255], i * 4);
  }
  return { pixels, width: W, height: H };
}

// Pixels of the mask at whose position `where` holds.
function countWhere(mask: Mask, where: (x: number, y: number) => boolean): number {
  let count = 0;
  for (let i = 0; i < mask.bits.length; i += 1) {
    if (mask.bits[i] && where(mask.x0 + (i % mask.width), mask.y0 + Math.floor(i / mask.width))) count += 1;
  }
  return count;
}

// Mean R − G of the whole image, 0–1.
const imageRedness = (image: Image) => {
  let sum = 0;
  for (let i = 0; i < image.pixels.length; i += 4) sum += image.pixels[i] - image.pixels[i + 1];
  return sum / (W * H) / 255;
};

const expectColor = (actual: { r: number; g: number; b: number } | null, rgb: number[]) => {
  expect(actual?.r).toBeCloseTo(rgb[0] / 255, 10);
  expect(actual?.g).toBeCloseTo(rgb[1] / 255, 10);
  expect(actual?.b).toBeCloseTo(rgb[2] / 255, 10);
};

describe('measureLips', () => {
  test('one lip color: the core mean is that color, nothing cleaned', () => {
    const lips = measureLips(lipImage(() => LIP), landmarks());
    expectColor(lips.color, LIP);
    expect(lips.lab?.L).toBeCloseTo(rgbToLab(LIP[0] / 255, LIP[1] / 255, LIP[2] / 255).L, 10);
    expect(lips.pixelCount).toBeGreaterThan(500);
    expect(lips.cleanedPixelCount).toBe(lips.pixelCount);
    expect(lips.redness).toBeCloseTo(90 / 255 - imageRedness(lipImage(() => LIP)), 10); // lip R − G = 90
  });

  test('dark gray crease pixels are dropped as shadow', () => {
    const image = lipImage((x, y) => (y < 56 ? [40, 38, 38] : LIP));
    const lips = measureLips(image, landmarks());
    const creased = countWhere(lowerLipMask(image, landmarks()), (x, y) => y < 56);
    expect(creased).toBeGreaterThan(0);
    expect(lips.cleanedPixelCount).toBe(lips.pixelCount - creased);
    expectColor(lips.color, LIP);
  });

  test('gloss: each pixel loses the excess of its min channel over the median (255,150,150 → 195,90,90)', () => {
    const image = lipImage((x, y) => (y > 60 ? [255, 150, 150] : [150, 90, 90]));
    const lips = measureLips(image, landmarks());
    const glossy = countWhere(lowerLipMask(image, landmarks()), (x, y) => y > 60);
    expect(glossy).toBeGreaterThan(0.2 * lips.pixelCount); // enough to fill the core
    expect(glossy).toBeLessThan(lips.pixelCount / 2); // so the median min channel is the plain 90
    // Corrected, the glossy pixels are brighter and redder than the plain ones, so they are the core.
    expectColor(lips.color, [195, 90, 90]);
  });

  test('core: the brighter, more colorful half wins the top 20%', () => {
    const lips = measureLips(lipImage((x) => (x < 100 ? [220, 80, 80] : [150, 90, 90])), landmarks());
    expectColor(lips.color, [220, 80, 80]);
  });

  test('no lip pixels: no color, redness 0', () => {
    const points: Point[] = Array.from({ length: 478 }, () => ({ x: 10, y: 10 }));
    expect(measureLips(lipImage(() => LIP), points)).toEqual({
      color: null,
      lab: null,
      redness: 0,
      pixelCount: 0,
      cleanedPixelCount: 0,
    });
  });
});

describe('lipsBlocked', () => {
  test('a red lip is not blocked; skin over the lip is', () => {
    expect(lipsBlocked(lipImage(() => LIP), landmarks())).toBe(false);
    expect(lipsBlocked(lipImage(() => SKIN), landmarks())).toBe(true);
  });
});
