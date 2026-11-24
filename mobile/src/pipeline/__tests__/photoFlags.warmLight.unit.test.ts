// B26: lightWarmth = ln(linear red ÷ linear blue); warmLight is inclusive at warmLightMin (0.5).
import { linearToSrgb } from '../color';
import { pipelineConfig } from '../config';
import { lightWarmth, photoFlags } from '../photoFlags';

// A light (sRGB-encoded channels) whose linear red ÷ blue is exp(warmth).
const lightWithWarmth = (warmth: number) => ({ r: linearToSrgb(0.2 * Math.exp(warmth)), g: 0.5, b: linearToSrgb(0.2) });

test('the cutoff is 0.5', () => {
  expect(pipelineConfig.photoFlags.warmLightMin).toBe(0.5);
});

test('neutral light (equal channels, any brightness) has warmth 0', () => {
  expect(lightWarmth({ r: 0.3, g: 0.3, b: 0.3 })).toBe(0);
  expect(lightWarmth({ r: 0.9, g: 0.9, b: 0.9 })).toBe(0);
  expect(photoFlags(null, { r: 0.6, g: 0.6, b: 0.6 })).toMatchObject({ lightWarmth: 0, warmLight: false });
});

test('warm is positive, cool is negative, with the sign from red versus blue', () => {
  expect(lightWarmth({ r: 0.8, g: 0.6, b: 0.4 })).toBeGreaterThan(0);
  expect(lightWarmth({ r: 0.4, g: 0.6, b: 0.8 })).toBeLessThan(0);
  expect(lightWarmth({ r: 0.8, g: 0.6, b: 0.4 })).toBeCloseTo(-lightWarmth({ r: 0.4, g: 0.6, b: 0.8 }), 12);
});

test('channels are linearised: the log ratio is of linear light, not of the encoded values', () => {
  const expected = Math.log(((0.8 + 0.055) / 1.055) ** 2.4 / ((0.4 + 0.055) / 1.055) ** 2.4);
  expect(lightWarmth({ r: 0.8, g: 0.5, b: 0.4 })).toBeCloseTo(expected, 12);
  expect(lightWarmth({ r: 0.8, g: 0.5, b: 0.4 })).not.toBeCloseTo(Math.log(0.8 / 0.4), 2);
});

test('green does not matter', () => {
  expect(lightWarmth({ r: 0.7, g: 0.1, b: 0.5 })).toBe(lightWarmth({ r: 0.7, g: 0.9, b: 0.5 }));
});

test('zero channels are floored at 1e-6 (finite, no NaN or Infinity)', () => {
  expect(lightWarmth({ r: 0, g: 0.5, b: 0 })).toBe(0);
  expect(lightWarmth({ r: 0.5, g: 0.5, b: 0 })).toBeCloseTo(Math.log(0.2140411404 / 1e-6), 5);
  expect(lightWarmth({ r: 0, g: 0.5, b: 0.5 })).toBeCloseTo(Math.log(1e-6 / 0.2140411404), 5);
});

test('just below the cutoff is not a warm light; just above is', () => {
  const below = photoFlags(null, lightWithWarmth(0.49));
  expect(below.lightWarmth).toBeCloseTo(0.49, 6);
  expect(below.warmLight).toBe(false);
  const above = photoFlags(null, lightWithWarmth(0.51));
  expect(above.lightWarmth).toBeCloseTo(0.51, 6);
  expect(above.warmLight).toBe(true);
});

test('exactly at the cutoff counts (inclusive)', () => {
  const light = lightWithWarmth(0.5);
  const settings = pipelineConfig.photoFlags as { warmLightMin: number };
  const original = settings.warmLightMin;
  try {
    settings.warmLightMin = lightWarmth(light); // the measured value is exactly the line
    expect(photoFlags(null, light).warmLight).toBe(true);
    settings.warmLightMin = lightWarmth(light) + Number.EPSILON * 4;
    expect(photoFlags(null, light).warmLight).toBe(false);
  } finally {
    settings.warmLightMin = original;
  }
});

test('no light: lightWarmth is null and warmLight false', () => {
  expect(photoFlags(null, null)).toMatchObject({ lightWarmth: null, warmLight: false });
});

test('the other flags are unchanged by the warmth fields', () => {
  const flags = photoFlags(null, lightWithWarmth(1));
  expect(flags.warmLight).toBe(true);
  expect(flags.lipChromaZ).toBeNull();
  expect(flags.lipMakeup).toBe(false);
  expect(flags.colorCastZ).not.toBeNull();
});
