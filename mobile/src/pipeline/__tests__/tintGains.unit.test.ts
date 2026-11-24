// B12: tintGains / balanceColor, and tintTables staying byte-identical after the refactor onto tintGains.
import { linearToSrgb, SRGB_BYTE_TO_LINEAR, srgbToLinear } from '../color';
import { pipelineConfig } from '../config';
import type { Rgb } from '../masks';
import { balanceColor, tintGains, tintTables } from '../whiteBalance';

// The pre-B12 implementation (21e90e3~1), kept as the reference.
function oldTintTables(illuminant: Rgb): Uint8Array[] {
  const linear = [illuminant.r, illuminant.g, illuminant.b].map(srgbToLinear);
  const neutral = (linear[0] + linear[1] + linear[2]) / 3;
  const maxGain = pipelineConfig.whiteBalance.maxGain ** 2.2;
  return linear.map((value) => {
    const gain = value > 0 ? Math.min(maxGain, neutral / value) : 1;
    return Uint8Array.from({ length: 256 }, (_, level) =>
      Math.round(linearToSrgb(Math.min(1, SRGB_BYTE_TO_LINEAR[level] * gain)) * 255),
    );
  });
}

const illuminants: [string, Rgb][] = [
  ['neutral', { r: 0.5, g: 0.5, b: 0.5 }],
  ['warm', { r: 0.9, g: 0.7, b: 0.4 }],
  ['cool', { r: 0.4, g: 0.6, b: 0.9 }],
  ['green cast', { r: 0.5, g: 0.8, b: 0.5 }],
  ['zero channel', { r: 0.8, g: 0.6, b: 0 }],
  ['two zero channels', { r: 0.7, g: 0, b: 0 }],
  ['all zero', { r: 0, g: 0, b: 0 }],
  ['capped gain', { r: 0.95, g: 0.9, b: 0.01 }],
  ['white', { r: 1, g: 1, b: 1 }],
];
const maxGain = pipelineConfig.whiteBalance.maxGain ** 2.2;

describe('tintTables is byte-identical to the pre-refactor version', () => {
  test.each(illuminants)('%s', (_name, light) => {
    const now = tintTables(light);
    const before = oldTintTables(light);
    expect(now).toHaveLength(3);
    now.forEach((table, c) => expect(Array.from(table)).toEqual(Array.from(before[c])));
  });
});

describe('tintGains', () => {
  test('neutral light: all gains 1', () => {
    tintGains({ r: 0.4, g: 0.4, b: 0.4 }).forEach((g) => expect(g).toBeCloseTo(1, 12));
  });
  test('gain = mean of linear channels / channel', () => {
    const light = { r: 0.9, g: 0.6, b: 0.5 };
    const lin = [light.r, light.g, light.b].map(srgbToLinear);
    const mean = (lin[0] + lin[1] + lin[2]) / 3;
    tintGains(light).forEach((g, i) => expect(g).toBeCloseTo(mean / lin[i], 12));
  });
  test('brighter channel gets gain < 1, dimmer > 1', () => {
    const [r, , b] = tintGains({ r: 0.9, g: 0.6, b: 0.4 });
    expect(r).toBeLessThan(1);
    expect(b).toBeGreaterThan(1);
  });
  test('a zero channel gets gain 1, the others use the mean that includes it', () => {
    const g = tintGains({ r: 0.8, g: 0.6, b: 0 });
    expect(g[2]).toBe(1);
    const lin = [0.8, 0.6].map(srgbToLinear);
    expect(g[0]).toBeCloseTo((lin[0] + lin[1]) / 3 / lin[0], 12);
  });
  test('gain is capped at maxGain^2.2', () => {
    const g = tintGains({ r: 0.95, g: 0.9, b: 0.01 });
    expect(g[2]).toBe(maxGain);
    expect(g[0]).toBeLessThan(maxGain);
  });
  test('all zero light: gains all 1', () => {
    expect(tintGains({ r: 0, g: 0, b: 0 })).toEqual([1, 1, 1]);
  });
});

describe('balanceColor', () => {
  test('neutral light leaves the color unchanged', () => {
    const c = { r: 0.8, g: 0.6, b: 0.5 };
    const out = balanceColor(c, { r: 0.5, g: 0.5, b: 0.5 });
    expect(out.r).toBeCloseTo(c.r, 9);
    expect(out.g).toBeCloseTo(c.g, 9);
    expect(out.b).toBeCloseTo(c.b, 9);
  });
  test('applies each channel gain in linear light', () => {
    const light = { r: 0.9, g: 0.7, b: 0.4 };
    const c = { r: 0.3, g: 0.3, b: 0.3 };
    const gains = tintGains(light);
    const out = balanceColor(c, light);
    expect(out.r).toBeCloseTo(linearToSrgb(srgbToLinear(0.3) * gains[0]), 12);
    expect(out.g).toBeCloseTo(linearToSrgb(srgbToLinear(0.3) * gains[1]), 12);
    expect(out.b).toBeCloseTo(linearToSrgb(srgbToLinear(0.3) * gains[2]), 12);
    expect(out.b).toBeGreaterThan(out.r); // warm light is cooled
  });
  test('clips at 1 in linear light', () => {
    const out = balanceColor({ r: 1, g: 1, b: 1 }, { r: 0.9, g: 0.7, b: 0.4 });
    expect(srgbToLinear(1) * tintGains({ r: 0.9, g: 0.7, b: 0.4 })[2]).toBeGreaterThan(1); // unclipped would exceed 1
    expect(out.b).toBeCloseTo(1, 12);
    expect(out.r).toBeLessThan(1); // gain < 1 pulls red down
    expect(Math.max(out.r, out.g, out.b)).toBeLessThanOrEqual(1);
  });
  test('agrees with tintTables on a byte value', () => {
    const light = { r: 0.9, g: 0.7, b: 0.4 };
    const tables = tintTables(light);
    const out = balanceColor({ r: 100 / 255, g: 150 / 255, b: 200 / 255 }, light);
    expect(Math.round(out.r * 255)).toBe(tables[0][100]);
    expect(Math.round(out.g * 255)).toBe(tables[1][150]);
    expect(Math.round(out.b * 255)).toBe(tables[2][200]);
  });
  test('zero channel light leaves that channel unscaled; black stays black', () => {
    expect(balanceColor({ r: 0, g: 0, b: 0 }, { r: 0.8, g: 0.6, b: 0.3 })).toEqual({ r: 0, g: 0, b: 0 });
    const out = balanceColor({ r: 0.4, g: 0.4, b: 0.4 }, { r: 0.8, g: 0.6, b: 0 });
    expect(out.b).toBeCloseTo(0.4, 12);
  });
});
