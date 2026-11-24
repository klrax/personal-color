// Raw scores (3.12): from the white-balanced core lip color (3.9) and the lighting correction's lipScale
// (3.11). warm/cool = b − g (red is neutral: warm is a shift toward yellow, cool toward blue), light/
// deep = the z-score of the lip's lightness after scaling its luminance by lipScale, pigment = lip C*.
// Light/deep is measured against the white-balance light (user, 2026-10-29): the prototype's absolute
// lip L* followed photo exposure (r 0.62) and skin lightness (0.67) on the batch; relative to the light
// 0.10 / 0.04. The prototype's lip C* and iris terms of light/deep have weight 0 and are not ported.
// Prototype: default-axis-definitions.ts, scale-lightness.ts, pigmentPercentile in chart-position.ts.
import { srgbToLinear } from './color';
import { pipelineConfig } from './config';
import type { LipReading } from './lips';
import type { Rgb } from './masks';
import { PIGMENT_POPULATION } from './pigmentPopulation';

const settings = pipelineConfig.scores;

export type RawScores = {
  warmCool: number; // negative = warm
  lightDeep: number; // positive = light
  lightDeepWithoutLipScale: number; // recorded to see what the correction does (B9)
  pigment: number;
};

// L* → relative luminance, × scale, → L*.
export const scaleLightness = (lightness: number, scale: number) =>
  116 * Math.cbrt(Math.max(0, ((lightness + 16) / 116) ** 3 * scale)) - 16;

const luminance = (c: Rgb) => 0.2126 * srgbToLinear(c.r) + 0.7152 * srgbToLinear(c.g) + 0.0722 * srgbToLinear(c.b);

// Brightness of the light the photo was balanced to, on one scale for both sources (B22). Eye whites:
// their brighter half's brightness (`ScleraReading.brightness`). Otherwise the skin highlight's
// brightest linear channel (without one, the face's highlight L* → luminance), × the batch's median
// eye-white / skin-highlight ratio: the highlight is the brightest ~1% of skin, about 1.7× the eye
// whites, so skin-highlight photos read ~2 z deeper without it (B22).
export function lightReference(eyeWhiteBrightness: number | null, skinLight: Rgb | null, highlightLightness: number): number {
  if (eyeWhiteBrightness !== null) return eyeWhiteBrightness;
  const skin = skinLight
    ? Math.max(srgbToLinear(skinLight.r), srgbToLinear(skinLight.g), srgbToLinear(skinLight.b))
    : ((highlightLightness + 16) / 116) ** 3;
  return skin * settings.skinHighlightToEyeWhite;
}

// B25: the skin highlight's mean linear channel (its tint set aside); without one, the face's
// highlight L* → luminance. Used when `lightReferenceSource` is 'skin'.
export function skinReference(skinLight: Rgb | null, highlightLightness: number): number {
  if (!skinLight) return ((highlightLightness + 16) / 116) ** 3;
  return (srgbToLinear(skinLight.r) + srgbToLinear(skinLight.g) + srgbToLinear(skinLight.b)) / 3;
}

export const usesSkinReference = () => settings.lightReferenceSource === 'skin';

// L* of the lip luminance × scale relative to the light: exposure cancels.
export const relativeLightness = (color: Rgb, scale: number, reference: number) =>
  116 * Math.cbrt(Math.max(0, (luminance(color) * scale) / reference)) - 16;

// null without a lip reading. `reference`: the light's brightness (lightReference).
export function rawScores(lips: Pick<LipReading, 'color' | 'lab'>, lipScale: number, reference: number): RawScores | null {
  const { color, lab } = lips;
  if (!color || !lab) return null;
  const relative = settings.lightDeepRelativeToLight;
  const toLight = usesSkinReference() ? settings.lipLightnessToSkin : settings.lipLightnessToLight;
  const { mean, std } = relative ? toLight : settings.lipLightness;
  const lightness = (scale: number) => (relative ? relativeLightness(color, scale, reference) : scaleLightness(lab.L, scale));
  return {
    warmCool: color.b - color.g,
    lightDeep: (lightness(lipScale) - mean) / std,
    lightDeepWithoutLipScale: (lightness(1) - mean) / std,
    pigment: lab.C,
  };
}

// Share of the population with less pigment (0–1), interpolated between the table's percentiles.
export function pigmentPercentile(pigment: number, table: readonly number[] = PIGMENT_POPULATION): number {
  const last = table.length - 1;
  if (pigment <= table[0]) return 0;
  if (pigment >= table[last]) return 1;
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (table[mid] <= pigment) lo = mid;
    else hi = mid;
  }
  const span = table[hi] - table[lo];
  return (lo + (span > 0 ? (pigment - table[lo]) / span : 0)) / last;
}
