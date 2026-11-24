// Stage 3.8: the tint tables, the skin-highlight light and the choice between the two light sources,
// on small hand-made images (100 pixels: 5 highlight pixels chosen from a pool of the brightest 20).
import { linearToSrgb, SRGB_BYTE_TO_LINEAR, srgbToLinear } from '../color';
import { pipelineConfig } from '../config';
import type { Image, Rgb } from '../masks';
import { skinHighlight, tintTables, whiteBalance } from '../whiteBalance';

type Pixel = [number, number, number];

// One row of pixels: each [color, count] run in order. Alpha is 200, so a change to it shows.
function image(runs: [Pixel, number][]): Image {
  const colors = runs.flatMap(([color, count]) => Array.from({ length: count }, () => color));
  const pixels = new Uint8Array(colors.length * 4);
  colors.forEach((color, i) => pixels.set([...color, 200], i * 4));
  return { pixels, width: colors.length, height: 1 };
}

const asRgb = ([r, g, b]: Pixel): Rgb => ({ r: r / 255, g: g / 255, b: b / 255 });
const pixelAt = ({ pixels }: Image, i: number) => Array.from(pixels.slice(i * 4, i * 4 + 4));

const DARK: Pixel = [100, 80, 70];
const BRIGHT_SKIN: Pixel = [240, 150, 120];
const SHINE: Pixel = [230, 220, 200]; // a warm light's reflection
// 80 dark pixels, 15 bright colored ones, 5 bright and nearly gray ones (the shine).
const FACE = image([
  [DARK, 80],
  [BRIGHT_SKIN, 15],
  [SHINE, 5],
]);

describe('tintTables', () => {
  it('leaves every level unchanged under a gray light', () => {
    for (const light of [{ r: 1, g: 1, b: 1 }, { r: 0.5, g: 0.5, b: 0.5 }]) {
      for (const table of tintTables(light)) expect(Array.from(table)).toEqual(Array.from({ length: 256 }, (_, level) => level));
    }
  });

  it('turns a warm light gray at its own linear brightness: red down, blue up', () => {
    const light = { r: 0.9, g: 0.8, b: 0.6 };
    const [red, green, blue] = tintTables(light);
    const levels = [light.r, light.g, light.b].map((channel) => Math.round(channel * 255));
    const neutral = levels.reduce((sum, level) => sum + SRGB_BYTE_TO_LINEAR[level], 0) / 3;
    const expected = linearToSrgb(neutral) * 255;
    [red[levels[0]], green[levels[1]], blue[levels[2]]].forEach((level) => expect(Math.abs(level - expected)).toBeLessThanOrEqual(1));
    for (let level = 1; level < 255; level += 1) {
      expect(red[level]).toBeLessThanOrEqual(level);
      expect(blue[level]).toBeGreaterThanOrEqual(level);
    }
  });

  it('caps a channel gain at maxGain^2.2 in linear light', () => {
    const light = { r: 1, g: 0.05, b: 0.05 };
    const neutral = (1 + 2 * srgbToLinear(0.05)) / 3;
    const cap = pipelineConfig.whiteBalance.maxGain ** 2.2;
    expect(neutral / srgbToLinear(0.05)).toBeGreaterThan(cap); // the uncapped gain would be larger
    const [, green] = tintTables(light);
    expect(green[10]).toBe(Math.round(linearToSrgb(SRGB_BYTE_TO_LINEAR[10] * cap) * 255));
    expect(green[255]).toBe(255); // clipped at 1
  });
});

describe('skinHighlight', () => {
  it('takes the least colorful of the brightest pixels, not the brightest or the darkest', () => {
    expect(skinHighlight(FACE)).toEqual({ hasHighlight: true, illuminant: asRgb(SHINE) });
  });

  it('takes earlier pixels first on ties, as the prototype stable sorts did', () => {
    // 20 bright pixels with the same max channel and spread: all in the pool, the first 5 are picked.
    const first: Pixel = [200, 190, 180];
    const second: Pixel = [200, 180, 190];
    const tied = image([
      [[50, 50, 50], 80],
      [first, 10],
      [second, 10],
    ]);
    expect(skinHighlight(tied)).toEqual({ hasHighlight: true, illuminant: asRgb(first) });
  });

  it('reports an empty image', () => {
    expect(skinHighlight({ pixels: new Uint8Array(0), width: 0, height: 0 })).toEqual({ hasHighlight: false, reason: 'empty-image' });
  });

  it('reports no highlight when nothing stands out from the median pixel', () => {
    expect(skinHighlight(image([[[128, 120, 110], 100]]))).toEqual({ hasHighlight: false, reason: 'too-faint' });
  });
});

describe('whiteBalance', () => {
  const corrected = (input: Image, light: Rgb, i: number) => {
    const tables = tintTables(light);
    const pixel = pixelAt(input, i);
    return [tables[0][pixel[0]], tables[1][pixel[1]], tables[2][pixel[2]], pixel[3]];
  };

  it('corrects for the eye whites when there are any, even with a skin highlight', () => {
    const eyeWhite = { r: 0.9, g: 0.85, b: 0.95 };
    const result = whiteBalance(FACE, eyeWhite);
    expect(result).toMatchObject({ applied: true, source: 'sclera', illuminant: eyeWhite });
    for (const i of [0, 85, 99]) expect(pixelAt(result.image, i)).toEqual(corrected(FACE, eyeWhite, i));
  });

  it('falls back to the skin highlight without eye whites', () => {
    const result = whiteBalance(FACE, null);
    expect(result).toMatchObject({ applied: true, source: 'skin-highlight', illuminant: asRgb(SHINE) });
    for (const i of [0, 85, 99]) expect(pixelAt(result.image, i)).toEqual(corrected(FACE, asRgb(SHINE), i));
    const [r, g, b] = pixelAt(result.image, 99); // the shine itself comes out (nearly) gray
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(1);
  });

  it('changes nothing, and says why, when there is no light reference', () => {
    const flat = image([[[128, 120, 110], 100]]);
    const result = whiteBalance(flat, null);
    expect(result).toEqual({ applied: false, image: flat, source: 'skin-highlight', reason: 'too-faint' });
    expect(result.image).toBe(flat);
  });

  it('never changes the input, and keeps alpha', () => {
    const before = Array.from(FACE.pixels);
    for (const eyeWhite of [null, { r: 0.9, g: 0.85, b: 0.95 }]) {
      const result = whiteBalance(FACE, eyeWhite);
      expect(result.image).not.toBe(FACE);
      expect(Array.from(FACE.pixels)).toEqual(before);
      for (let i = 0; i < 100; i += 1) expect(result.image.pixels[i * 4 + 3]).toBe(200);
    }
  });
});
