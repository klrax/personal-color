// Region masks on tiny images whose pixels are set by hand.
import { isInCircle } from '../geometry';
import {
  addSums,
  brightnessAt,
  circleBox,
  colorSum,
  dropPixels,
  maskCount,
  maskedPixels,
  maskWhere,
  meanColor,
  saturationAt,
  type Image,
} from '../masks';

// width × height RGBA image; colorAt(x, y) gives each pixel's RGB.
function image(width: number, height: number, colorAt: (x: number, y: number) => number[]): Image {
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) pixels.set([...colorAt(i % width, Math.floor(i / width)), 255], i * 4);
  return { pixels, width, height };
}
const black = image(10, 8, () => [0, 0, 0]);

describe('maskWhere', () => {
  test('covers the box rounded out to whole pixels and clamped to the image', () => {
    const mask = maskWhere(black, { x0: -2.5, y0: 5.2, x1: 3.4, y1: 12 }, () => true);
    expect(mask).toMatchObject({ x0: 0, y0: 5, width: 5, height: 3 }); // x 0…4, y 5…7
    expect(maskCount(mask)).toBe(15);
  });

  test('a box outside the image gives an empty mask', () => {
    const mask = maskWhere(black, { x0: 20, y0: 0, x1: 30, y1: 5 }, () => true);
    expect(mask.bits.length).toBe(0);
    expect(meanColor(colorSum(black, mask))).toBeNull();
  });

  test('a circle of radius 1 around a pixel: that pixel and its 4 neighbours', () => {
    const circle = { x: 5, y: 5, radius: 1 };
    expect(maskCount(maskWhere(black, circleBox(circle), (p) => isInCircle(p, circle)))).toBe(5);
  });
});

describe('pixel values', () => {
  test('brightness = (max + min) / 2, saturation = max − min, as 0–1', () => {
    const pixels = new Uint8Array([255, 0, 0, 255, 51, 102, 153, 255]);
    expect(brightnessAt(pixels, 0)).toBeCloseTo(0.5);
    expect(saturationAt(pixels, 0)).toBeCloseTo(1);
    expect(brightnessAt(pixels, 4)).toBeCloseTo(0.4);
    expect(saturationAt(pixels, 4)).toBeCloseTo(0.4);
  });
});

describe('filters and sums', () => {
  const row = [
    [255, 0, 0],
    [100, 100, 100],
    [200, 100, 0],
    [10, 20, 30],
  ];
  const strip = image(4, 1, (x) => row[x]);

  test('dropPixels clears matching pixels; colorSum and maskedPixels see only the rest', () => {
    const mask = maskWhere(strip, { x0: 0, y0: 0, x1: 3, y1: 0 }, () => true);
    dropPixels(mask, strip, (pixels, offset) => saturationAt(pixels, offset) > 0.5);
    expect(colorSum(strip, mask)).toEqual({ r: 110, g: 120, b: 130, count: 2 });
    expect(Array.from(maskedPixels(strip, mask))).toEqual([100, 100, 100, 10, 20, 30]);
    const mean = meanColor(colorSum(strip, mask));
    expect(mean?.r).toBeCloseTo(55 / 255);
    expect(mean?.b).toBeCloseTo(65 / 255);
  });

  test('a mask away from the corner reads the right pixels, row by row', () => {
    const grid = image(4, 3, (x, y) => [x * 10, y * 10, 0]);
    const mask = maskWhere(grid, { x0: 1, y0: 1, x1: 2, y1: 2 }, () => true);
    expect(Array.from(maskedPixels(grid, mask))).toEqual([10, 10, 0, 20, 10, 0, 10, 20, 0, 20, 20, 0]);
  });

  test('addSums adds channels and counts', () => {
    expect(addSums({ r: 1, g: 2, b: 3, count: 1 }, { r: 10, g: 20, b: 30, count: 2 })).toEqual({ r: 11, g: 22, b: 33, count: 3 });
  });
});
