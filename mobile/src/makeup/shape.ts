// How the try-on paints (D7), the same for every sub-season: edge softness, colour strength, the
// eyeshadow bands. Prototype: DEFAULT_MAKEUP_SHAPE in lib/image/apply-makeup-overlay.ts (the values
// its default drawing path uses, verbatim; tuner-only knobs left out).
import { rgbToLab } from '../pipeline/color';
import type { EyeshadowBand } from './geometry';

export const MAKEUP_SHAPE = {
  lip: { featherRatio: 0.05, intensityScale: 0.8 }, // lip colour 20% lighter (user, 2026-10-08)
  blush: { featherRatio: 0.3 },
  // Eyeshadow fits each eye's own lid. Dark shades: tight against the lash line, thinner toward the inner
  // corner, a small outer flick and a thin lower line on the outer half; light shades: feathered over
  // most of the lid plus a soft band under the lower lash line (user, 2026-10-05). Everything in
  // between interpolates by the shade's L* between darkL and lightL.
  eyeshadow: {
    defined: { upperCoverage: 0.3, innerTaper: 0.5, wing: 0.15, lowerDepth: 0.06, lowerFrom: 0.5, featherRatio: 0.08 },
    blended: { upperCoverage: 0.96, innerTaper: 0.85, wing: 0.1, lowerDepth: 0.216, lowerFrom: 0, featherRatio: 0.25 },
    definedIntensityScale: 2.85,
    blendedIntensityScale: 1.2,
    lightnessRange: { darkL: 30, lightL: 80 },
    eyeCutoutExpand: 1, // the eye opening erased from the band, × its own outline
    cutoutFeatherRatio: 0.1,
  },
} satisfies { eyeshadow: Record<'defined' | 'blended', EyeshadowBand & { featherRatio: number }> & Record<string, unknown> } & Record<string, unknown>;

export function hexLightness(color: string): number {
  const value = Number.parseInt(color.replace('#', '').slice(0, 6), 16);
  if (!Number.isFinite(value)) return 100;
  return rgbToLab(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255).L;
}

// How far a shade sits from the tight look (0) to the feathered one (1), by its lightness.
export function eyeshadowBlend(color: string): number {
  const { darkL, lightL } = MAKEUP_SHAPE.eyeshadow.lightnessRange;
  return Math.max(0, Math.min(1, (hexLightness(color) - darkL) / (lightL - darkL)));
}
