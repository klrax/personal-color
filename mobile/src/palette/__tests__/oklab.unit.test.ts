// B21 unit: sRGB ⇄ OKLab / OKLCH. Reference values: the CSS Color 4 OKLCH of the sRGB primaries and
// Björn Ottosson's definition, not this module's output.
import { VARIANT_PALETTES } from '../../pipeline/palettes';
import namesJson from '../colorNames.json';
import { fromOklab, hexToLch, hexToRgb, hueGap, labDistance, labOf, oklchToRgb, rgbToHex, rgbToOklch, toGamutHex, toOklab, type Rgb } from '../oklab';

const HEX = /^#[0-9A-F]{6}$/;

const channelSteps = (step: number) => Array.from({ length: Math.floor(255 / step) + 1 }, (_, i) => i * step);
const rgbGrid = (step: number): Rgb[] => {
  const steps = channelSteps(step);
  return steps.flatMap((r) => steps.flatMap((g) => steps.map((b): Rgb => [r, g, b])));
};
const paletteHexes = () =>
  Object.values(VARIANT_PALETTES).flatMap((palette) => Object.values(palette).flatMap((colors) => colors.map((color) => color.hex)));

describe('reference values', () => {
  test.each([
    ['#FF0000', 0.62796, 0.25768, 29.23],
    ['#00FF00', 0.86644, 0.29483, 142.5],
    ['#0000FF', 0.45201, 0.31321, 264.05],
    ['#FFFF00', 0.96798, 0.21101, 109.77],
    ['#00FFFF', 0.9054, 0.15455, 194.77],
    ['#FF00FF', 0.70167, 0.32249, 328.36],
  ])('%s has its published OKLCH', (hex, l, c, h) => {
    const lch = hexToLch(hex);
    expect(lch.l).toBeCloseTo(l, 3);
    expect(lch.c).toBeCloseTo(c, 3);
    expect(Math.abs(hueGap(lch.h, h))).toBeLessThan(0.05);
  });

  test('black is 0, white is 1, greys have no chroma', () => {
    expect(hexToLch('#000000')).toMatchObject({ l: 0, c: 0 });
    expect(hexToLch('#FFFFFF').l).toBeCloseTo(1, 3);
    for (const value of channelSteps(5)) expect(rgbToOklch([value, value, value]).c).toBeLessThan(1e-3);
  });

  test('lightness rises with every grey step', () => {
    const lightness = channelSteps(5).map((value) => rgbToOklch([value, value, value]).l);
    lightness.slice(1).forEach((l, i) => expect(l).toBeGreaterThan(lightness[i]));
  });
});

describe('hex parsing and printing', () => {
  test('accepts upper and lower case, with or without # and with spaces around', () => {
    for (const hex of ['#1A2B3C', '#1a2b3c', '1a2b3c', '  #1A2B3C  ']) expect(hexToRgb(hex)).toEqual([0x1a, 0x2b, 0x3c]);
  });

  test.each(['', '#', '#FFF', '#GGGGGG', '#12345', '#1234567', 'red'])('malformed %p reads as black', (hex) => {
    expect(hexToRgb(hex)).toEqual([0, 0, 0]);
  });

  test('prints upper case, zero padded, rounded and clamped', () => {
    expect(rgbToHex([0, 10, 255])).toBe('#000AFF');
    expect(rgbToHex([254.5, 0.4, 15.6])).toBe('#FF0010');
    expect(rgbToHex([300, -4, 128])).toBe('#FF0080');
  });
});

describe('round trips', () => {
  test('hex → OKLCH → gamut fit gives the same hex over a 4,096-color grid', () => {
    const changed = rgbGrid(17).filter((rgb) => toGamutHex(rgbToOklch(rgb)) !== rgbToHex(rgb));
    expect(changed).toEqual([]);
  });

  test('every 8-bit grey and every color on the edge of the sRGB cube survives', () => {
    const greys = channelSteps(1).map((value): Rgb => [value, value, value]);
    const edges = channelSteps(15).flatMap((value): Rgb[] => [[value, 0, 0], [0, value, 0], [0, 0, value], [255, value, 0], [value, 255, 0], [0, value, 255], [0, 255, value], [255, 0, value], [value, 0, 255]]);
    const changed = [...greys, ...edges].filter((rgb) => toGamutHex(rgbToOklch(rgb)) !== rgbToHex(rgb));
    expect(changed).toEqual([]);
  });

  test('every stored palette color and every named color survives', () => {
    const hexes = [...paletteHexes(), ...namesJson.names.map((entry) => entry.hex)];
    expect(hexes.filter((hex) => toGamutHex(hexToLch(hex)) !== hex.toUpperCase())).toEqual([]);
  });

  test('OKLCH ⇄ OKLab keeps the color, with the hue in 0–360', () => {
    for (const [l, a, b] of [[0.5, 0.1, 0.1], [0.5, -0.1, 0.1], [0.5, -0.1, -0.1], [0.5, 0.1, -0.1], [0.2, 0.2, -0.0001]]) {
      const lch = fromOklab(l, a, b);
      expect(lch.h).toBeGreaterThanOrEqual(0);
      expect(lch.h).toBeLessThan(360);
      const [l2, a2, b2] = toOklab(lch);
      expect([l2, a2, b2].map((value, i) => Math.abs(value - [l, a, b][i]))).toEqual([0, expect.closeTo(0, 12), expect.closeTo(0, 12)]);
    }
  });

  test('no chroma gives hue 0, not NaN', () => {
    expect(fromOklab(0.5, 0, 0)).toEqual({ l: 0.5, c: 0, h: 0 });
  });
});

describe('oklchToRgb', () => {
  test('is null outside the gamut and a color inside it', () => {
    expect(oklchToRgb(0.7, 0.4, 150)).toBeNull();
    expect(oklchToRgb(1.2, 0, 0)).toBeNull();
    expect(oklchToRgb(-0.1, 0, 0)).toBeNull();
    expect(oklchToRgb(0.7, 0.05, 150)).not.toBeNull();
  });

  test('any lightness in 0–1 with no chroma is in gamut, whatever the hue', () => {
    const lightness = Array.from({ length: 21 }, (_, i) => i / 20);
    for (const l of lightness) expect(oklchToRgb(l, 0, l * 359)).not.toBeNull();
  });

  test('channels stay within 0–255 even within the gamut tolerance', () => {
    const channels = oklchToRgb(1, 0, 0) ?? [];
    for (const channel of channels) {
      expect(channel).toBeGreaterThanOrEqual(0);
      expect(channel).toBeLessThanOrEqual(255);
    }
  });
});

describe('toGamutHex on out-of-gamut colors', () => {
  const HUES = Array.from({ length: 24 }, (_, i) => i * 15);
  const fitCases = [0.25, 0.4, 0.55, 0.7, 0.85].flatMap((l) => HUES.map((h) => ({ l, c: 0.45, h })));

  test('always gives a real color', () => {
    for (const lch of fitCases) expect(toGamutHex(lch)).toMatch(HEX);
  });

  test('keeps the lightness', () => {
    const off = fitCases.filter((lch) => Math.abs(hexToLch(toGamutHex(lch)).l - lch.l) > 0.006);
    expect(off).toEqual([]);
  });

  test('keeps the hue, to within what 8-bit rounding allows', () => {
    // One 8-bit step moves a dark teal's hue by about 2.4° (#002C2F 201.9°, #002D2F 199.4°).
    const off = fitCases.filter((lch) => Math.abs(hueGap(hexToLch(toGamutHex(lch)).h, lch.h)) > 3);
    expect(off).toEqual([]);
  });

  test('pulls chroma in only as far as it must', () => {
    const tooFar = fitCases.filter((lch) => oklchToRgb(lch.l, hexToLch(toGamutHex(lch)).c + 0.012, lch.h) !== null);
    expect(tooFar).toEqual([]);
  });

  test('an in-gamut color is not desaturated', () => {
    const lch = hexToLch('#D76072');
    expect(hexToLch(toGamutHex(lch)).c).toBeCloseTo(lch.c, 2);
  });

  test('lightness outside 0–1 clamps to white or black', () => {
    expect(toGamutHex({ l: 1.4, c: 0.2, h: 40 })).toBe('#FFFFFF');
    expect(toGamutHex({ l: -0.4, c: 0.2, h: 40 })).toBe('#000000');
  });

  test('chroma below one step still lands on the grey of that lightness', () => {
    expect(toGamutHex({ l: 1, c: 0.002, h: 200 })).toBe('#FFFFFF');
    expect(toGamutHex({ l: 0.5, c: -0.1, h: 200 })).toBe(toGamutHex({ l: 0.5, c: 0, h: 0 }));
  });
});

describe('labDistance, labOf', () => {
  test('zero to itself, symmetric, about 1 from black to white', () => {
    const [red, blue] = [labOf('#FF0000'), labOf('#0000FF')];
    expect(labDistance(red, red)).toBe(0);
    expect(labDistance(red, blue)).toBe(labDistance(blue, red));
    expect(labDistance(labOf('#000000'), labOf('#FFFFFF'))).toBeCloseTo(1, 3);
  });

  test('is the straight line in OKLab', () => {
    expect(labDistance([0, 0, 0], [0.3, 0.4, 0])).toBeCloseTo(0.5, 12);
  });
});

describe('hueGap', () => {
  test.each([
    [0, 85, 85],
    [85, 85, 0],
    [350, 85, 95],
    [200, 85, -115],
    [86, 85, -1],
    [84, 85, 1],
    [359.5, 0.5, 1],
    [0.5, 359.5, -1],
  ])('from %d to %d is %d', (h, pole, gap) => {
    expect(hueGap(h, pole)).toBeCloseTo(gap, 9);
  });

  test('never exceeds half a turn', () => {
    const gaps = Array.from({ length: 720 }, (_, i) => Math.abs(hueGap(i / 2, 85)));
    expect(Math.max(...gaps)).toBe(180);
  });
});
