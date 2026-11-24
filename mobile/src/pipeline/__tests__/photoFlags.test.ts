// Photo flags (3.15, B11): robust z-scores against the refit population, and the strict lines.
import type { Lab } from '../color';
import { pipelineConfig } from '../config';
import { castStrength, photoFlags, robustZ } from '../photoFlags';

const settings = pipelineConfig.photoFlags;
const lipWithChroma = (C: number): Lab => ({ L: 50, a: C, b: 0, C, h: 0 });
// A light whose cast strength is `strength` (all of it in ln r/g).
const lightWithCast = (strength: number) => ({ r: 0.5 * Math.exp(strength), g: 0.5, b: 0.5 });

test('robust z: (value − median) / (1.4826 × MAD)', () => {
  expect(robustZ(10, { median: 4, mad: 2 })).toBeCloseTo(6 / (1.4826 * 2));
  expect(robustZ(4, { median: 4, mad: 2 })).toBe(0);
});

test('cast strength: 0 for gray at any brightness, log-chromaticity distance otherwise', () => {
  expect(castStrength({ r: 0.2, g: 0.2, b: 0.2 })).toBe(0);
  expect(castStrength({ r: 0.9, g: 0.9, b: 0.9 })).toBe(0);
  expect(castStrength({ r: 0.6, g: 0.5, b: 0.4 })).toBeCloseTo(Math.hypot(Math.log(1.2), Math.log(0.8)));
});

test('lines are inclusive at the configured z', () => {
  const atLine = (minZ: number, { median, mad }: { median: number; mad: number }) => median + minZ * 1.4826 * mad;
  const flags = photoFlags(lipWithChroma(atLine(settings.lipMakeupMinZ, settings.lipChroma)), lightWithCast(atLine(settings.colorCastMinZ, settings.cast)));
  expect(flags.lipMakeup).toBe(true);
  expect(flags.colorCast).toBe(true);
  const below = photoFlags(lipWithChroma(atLine(settings.lipMakeupMinZ, settings.lipChroma) - 0.01), lightWithCast(settings.cast.median));
  expect(below.lipMakeup).toBe(false);
  expect(below.colorCast).toBe(false);
});

test('the two tinted lips above 3.0 in the by-eye marks are flagged (lip C* 51.5 and 50.3)', () => {
  expect(photoFlags(lipWithChroma(51.5), null).lipMakeup).toBe(true);
  expect(photoFlags(lipWithChroma(50.3), null).lipMakeup).toBe(true);
  expect(photoFlags(lipWithChroma(46.9), null).lipMakeup).toBe(false); // next one down, marked bare
});

test('no lip reading or no light: that z is null and its flag off', () => {
  expect(photoFlags(null, null)).toEqual({ lipChromaZ: null, colorCastZ: null, lipDarknessZ: null, lipMakeup: false, colorCast: false, lightWarmth: null, warmLight: false });
});
