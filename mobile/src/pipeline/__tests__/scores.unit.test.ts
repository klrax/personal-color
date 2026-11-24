// B25: the skin-highlight light reference and the switch (`scores.lightReferenceSource`) that chooses it.
// Both settings are set explicitly; the config's current value is never relied on.
import { linearToSrgb, srgbToLinear, type Lab } from '../color';
import { pipelineConfig } from '../config';
import type { LipReading } from '../lips';
import { rawScores, relativeLightness, skinReference, usesSkinReference } from '../scores';

const scoresConfig = pipelineConfig.scores as { lightReferenceSource: string; lightDeepRelativeToLight: boolean };
const source = (value: 'eye-whites' | 'skin') => jest.replaceProperty(scoresConfig, 'lightReferenceSource', value);
afterEach(() => jest.restoreAllMocks());

const lab: Lab = { L: 50, a: 30, b: 10, C: 31.6, h: 18.4 };
const lip = { r: 0.55, g: 0.3, b: 0.3 };
const lips = { color: lip, lab, redness: 0, pixelCount: 1, cleanedPixelCount: 1 } as LipReading;

describe('skinReference', () => {
  test('the mean of the three linear channels (the tint set aside)', () => {
    const light = { r: 0.8, g: 0.6, b: 0.4 };
    expect(skinReference(light, 50)).toBeCloseTo((srgbToLinear(0.8) + srgbToLinear(0.6) + srgbToLinear(0.4)) / 3, 12);
  });

  test('white is 1, black is 0, grey is its own linear value', () => {
    expect(skinReference({ r: 1, g: 1, b: 1 }, 0)).toBeCloseTo(1, 12);
    expect(skinReference({ r: 0, g: 0, b: 0 }, 100)).toBe(0);
    expect(skinReference({ r: 0.5, g: 0.5, b: 0.5 }, 0)).toBeCloseTo(srgbToLinear(0.5), 12);
  });

  test('the highlight light, when there is one, ignores the highlight L*', () => {
    const light = { r: 0.8, g: 0.6, b: 0.4 };
    expect(skinReference(light, 10)).toBe(skinReference(light, 90));
  });

  test('without a highlight light: the face highlight L* as luminance, ((L + 16) / 116)^3', () => {
    expect(skinReference(null, 100)).toBeCloseTo(1, 12);
    expect(skinReference(null, 50)).toBeCloseTo((66 / 116) ** 3, 12);
    expect(skinReference(null, 0)).toBeCloseTo((16 / 116) ** 3, 12);
  });

  test('twice the exposure on every channel doubles it', () => {
    const at = (k: number) => ({ r: linearToSrgb(srgbToLinear(0.5) * k), g: linearToSrgb(srgbToLinear(0.4) * k), b: linearToSrgb(srgbToLinear(0.3) * k) });
    expect(skinReference(at(0.5), 0) * 2).toBeCloseTo(skinReference(at(1), 0), 8);
  });
});

test('usesSkinReference follows the switch, both ways', () => {
  source('skin');
  expect(usesSkinReference()).toBe(true);
  source('eye-whites');
  expect(usesSkinReference()).toBe(false);
});

describe('rawScores: which lip L* line', () => {
  const { lipLightnessToLight, lipLightnessToSkin, lipLightness } = pipelineConfig.scores;

  test('the config values are the ones the user set', () => {
    expect(lipLightnessToSkin).toEqual({ mean: 69.99, std: 8.79 });
    expect(lipLightnessToLight).toEqual({ mean: 79.425, std: 12.07 });
  });

  test("'eye-whites': the eye-white line (79.425 / 12.07)", () => {
    source('eye-whites');
    const reference = 0.5;
    expect(rawScores(lips, 1.2, reference)?.lightDeep).toBeCloseTo((relativeLightness(lip, 1.2, reference) - 79.425) / 12.07, 10);
    expect(rawScores(lips, 1.2, reference)?.lightDeepWithoutLipScale).toBeCloseTo((relativeLightness(lip, 1, reference) - 79.425) / 12.07, 10);
  });

  test("'skin': the skin line (69.99 / 8.79), for both scores", () => {
    source('skin');
    const reference = 0.5;
    expect(rawScores(lips, 1.2, reference)?.lightDeep).toBeCloseTo((relativeLightness(lip, 1.2, reference) - 69.99) / 8.79, 10);
    expect(rawScores(lips, 1.2, reference)?.lightDeepWithoutLipScale).toBeCloseTo((relativeLightness(lip, 1, reference) - 69.99) / 8.79, 10);
  });

  test('the two settings differ for the same lip and reference', () => {
    source('skin');
    const skin = rawScores(lips, 1, 0.5)!.lightDeep;
    jest.restoreAllMocks();
    source('eye-whites');
    expect(rawScores(lips, 1, 0.5)!.lightDeep).not.toBeCloseTo(skin, 3);
  });

  test('warm/cool and pigment are the same in both settings', () => {
    source('skin');
    const a = rawScores(lips, 1, 0.5)!;
    jest.restoreAllMocks();
    source('eye-whites');
    const b = rawScores(lips, 1, 0.5)!;
    expect([a.warmCool, a.pigment]).toEqual([b.warmCool, b.pigment]);
  });

  test("with the relative-to-light switch off, neither line is used (the prototype's absolute lip L*), in either setting", () => {
    jest.replaceProperty(scoresConfig, 'lightDeepRelativeToLight', false);
    for (const value of ['skin', 'eye-whites'] as const) {
      source(value);
      expect(rawScores(lips, 1, 0.5)?.lightDeep).toBeCloseTo((50 - lipLightness.mean) / lipLightness.std, 10);
    }
  });

  test('no lip reading gives no scores in the skin setting too', () => {
    source('skin');
    expect(rawScores({ ...lips, color: null, lab: null } as LipReading, 1, 0.5)).toBeNull();
  });
});
