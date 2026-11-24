// Raw scores (3.12) from a made-up lip reading, and the pigment percentile against a small table.
import { linearToSrgb, srgbToLinear, type Lab } from '../color';
import { pipelineConfig } from '../config';
import type { LipReading } from '../lips';
import { lightReference, pigmentPercentile, rawScores, relativeLightness, scaleLightness } from '../scores';

const MEAN = 57.0288;
const STD = 8.093;
const absolute = () => jest.replaceProperty(pipelineConfig.scores as { lightDeepRelativeToLight: boolean }, 'lightDeepRelativeToLight', false);
afterEach(() => jest.restoreAllMocks());
const lab: Lab = { L: 50, a: 30, b: 10, C: 31.6, h: 18.4 };
const lips = (color: { r: number; g: number; b: number } | null, reading: Lab | null = lab) =>
  ({ color, lab: reading, redness: 0, pixelCount: 100, cleanedPixelCount: 90 }) as LipReading;

test('warm/cool is blue minus green; red takes no part', () => {
  expect(rawScores(lips({ r: 0.6, g: 0.3, b: 0.32 }), 1, 1)?.warmCool).toBeCloseTo(0.02);
  expect(rawScores(lips({ r: 0.9, g: 0.3, b: 0.32 }), 1, 1)?.warmCool).toBeCloseTo(0.02);
});

test('scaleLightness: unchanged at scale 1, through luminance otherwise', () => {
  expect(scaleLightness(50, 1)).toBeCloseTo(50, 10);
  expect(scaleLightness(50, 2)).toBeCloseTo(67.1548, 4); // 116 · ∛(2 · (66 / 116)³) − 16
});

test('switch off (Part A): the prototype\'s lip L* z-score after the lipScale, and without it', () => {
  absolute();
  const scores = rawScores(lips({ r: 0.6, g: 0.3, b: 0.3 }), 2, 1);
  expect(scores?.lightDeepWithoutLipScale).toBeCloseTo((50 - MEAN) / STD);
  expect(scores?.lightDeep).toBeCloseTo((67.1548 - MEAN) / STD, 4);
  expect(scores?.pigment).toBe(31.6);
});

test('no lip reading: no scores', () => {
  expect(rawScores(lips(null, null), 1, 1)).toBeNull();
});

test('pigment percentile: clamped at the ends, exact at an entry, interpolated between', () => {
  const table = [10, 20, 30, 40, 50];
  expect(pigmentPercentile(5, table)).toBe(0);
  expect(pigmentPercentile(60, table)).toBe(1);
  expect(pigmentPercentile(30, table)).toBe(0.5);
  expect(pigmentPercentile(35, table)).toBeCloseTo(0.625);
});

describe('light/deep relative to the light', () => {
  // The eye-whites reference (the skin one: scores.unit.test.ts); pinned against a temporary config value.
  beforeEach(() => {
    jest.replaceProperty(pipelineConfig.scores as { lightReferenceSource: string }, 'lightReferenceSource', 'eye-whites');
  });
  // The same scene with the exposure scaled: every linear value × k.
  const exposed = (c: { r: number; g: number; b: number }, k: number) => ({
    r: linearToSrgb(srgbToLinear(c.r) * k),
    g: linearToSrgb(srgbToLinear(c.g) * k),
    b: linearToSrgb(srgbToLinear(c.b) * k),
  });
  const lip = { r: 0.55, g: 0.3, b: 0.3 };
  const light = { r: 0.8, g: 0.75, b: 0.7 };

  test('the same lip and light twice as bright: the same light/deep (eye whites and skin highlight)', () => {
    const eyes = (k: number) => lightReference(srgbToLinear(exposed(light, k).r), null, 0);
    expect(rawScores(lips(exposed(lip, 2)), 1, eyes(2))?.lightDeep).toBeCloseTo(rawScores(lips(lip), 1, eyes(1))!.lightDeep, 6);
    const skin = (k: number) => lightReference(null, exposed(light, k), 0);
    expect(rawScores(lips(exposed(lip, 2)), 1, skin(2))?.lightDeep).toBeCloseTo(rawScores(lips(lip), 1, skin(1))!.lightDeep, 6);
  });

  test('lipScale still lifts it; without lipScale is recorded too', () => {
    const reference = lightReference(null, light, 0);
    const scores = rawScores(lips(lip), 1.5, reference);
    const { mean, std } = pipelineConfig.scores.lipLightnessToLight;
    expect(scores?.lightDeep).toBeCloseTo((relativeLightness(lip, 1.5, reference) - mean) / std);
    expect(scores?.lightDeepWithoutLipScale).toBeCloseTo((relativeLightness(lip, 1, reference) - mean) / std);
    expect(scores!.lightDeep).toBeGreaterThan(scores!.lightDeepWithoutLipScale);
  });

  test('reference: the eye whites\' brightness as is; the skin highlight (or face highlight L*) × 0.596', () => {
    expect(lightReference(0.31, light, 70)).toBe(0.31);
    expect(lightReference(null, light, 70)).toBeCloseTo(srgbToLinear(0.8) * 0.596);
    expect(lightReference(null, null, 50)).toBeCloseTo((66 / 116) ** 3 * 0.596);
  });
});
