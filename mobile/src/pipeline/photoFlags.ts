// Photo flags (3.15, B11; lip darkness B12): robust z-scores of the lip chroma and lip darkness
// (lip makeup) and of the white-balance light's cast (color cast) against the population's median
// and MAD (tint-only white balance, 274 batch photos). Ported from the prototype's calibration-outlier-rule.ts. Its washed-out flag is
// dropped: it came from the old brightness-scaling white balance (B11).
import { rgbToLab, srgbToLinear, type Lab } from './color';
import { pipelineConfig } from './config';
import type { Rgb } from './masks';
import { balanceColor } from './whiteBalance';

const settings = pipelineConfig.photoFlags;
const MAD_TO_SIGMA = 1.4826;

export const robustZ = (value: number, { median, mad }: { median: number; mad: number }) =>
  (value - median) / (MAD_TO_SIGMA * mad);

// How far the light is from neutral gray in log chromaticity (red and blue against green): scale-free,
// so exposure alone isn't a cast.
export function castStrength(light: Rgb): number {
  const green = Math.max(light.g, 1e-6);
  return Math.hypot(Math.log(Math.max(light.r, 1e-6) / green), Math.log(Math.max(light.b, 1e-6) / green));
}

// B26: how warm the light is, ln(red ÷ blue) in linear light; 0 is neutral, above 0 warmer (lamps).
export function lightWarmth(light: Rgb): number {
  return Math.log(Math.max(srgbToLinear(light.r), 1e-6) / Math.max(srgbToLinear(light.b), 1e-6));
}

// B12: how much darker the lips are than the skin (L* points, both white-balanced), against what's
// typical for that skin lightness: the batch's straight line of the gap on skin L*, so lighter and
// deeper skin are measured against their own typical gap. Robust z of what's left.
export function lipDarknessZ(lipL: number, skinL: number): number {
  const { skinMean, gapMean, slope, median, sigma } = settings.lipDarkness;
  const expected = gapMean + slope * (skinL - skinMean);
  return (skinL - lipL - expected - median) / sigma;
}

// The skin's L* as the white balance leaves it (the lips are measured on the balanced crop).
const balancedSkinL = (skin: Rgb, light: Rgb | null) => {
  const c = light ? balanceColor(skin, light) : skin;
  return rgbToLab(c.r, c.g, c.b).L;
};

export type PhotoFlags = {
  lipChromaZ: number | null; // null without a lip reading
  lipDarknessZ: number | null; // B12; null without a lip reading or skin color
  colorCastZ: number | null; // null when the white balance found no light
  lipMakeup: boolean;
  colorCast: boolean;
  lightWarmth: number | null; // null when the white balance found no light
  warmLight: boolean; // B26: warm indoor light, a note only
};

// `skin`: the face's own skin color on the raw crop (visibility), null when unknown (live frames).
export function photoFlags(lipLab: Lab | null, light: Rgb | null, skin: Rgb | null = null): PhotoFlags {
  const lipChromaZ = lipLab ? robustZ(lipLab.C, settings.lipChroma) : null;
  const darknessZ = lipLab && skin ? lipDarknessZ(lipLab.L, balancedSkinL(skin, light)) : null;
  const chromaMakeup = lipChromaZ !== null && lipChromaZ >= settings.lipMakeupMinZ;
  const darkMakeup = darknessZ !== null && darknessZ >= settings.lipDarknessMinZ;
  const colorCastZ = light ? robustZ(castStrength(light), settings.cast) : null;
  const warmth = light ? lightWarmth(light) : null;
  return {
    lipChromaZ,
    colorCastZ,
    lipDarknessZ: darknessZ,
    // B12 (user, Nov 10): either line; the chroma line stays as a backup.
    lipMakeup: chromaMakeup || darkMakeup,
    colorCast: colorCastZ !== null && colorCastZ >= settings.colorCastMinZ,
    lightWarmth: warmth,
    warmLight: warmth !== null && warmth >= settings.warmLightMin,
  };
}
