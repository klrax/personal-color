// How far the palette colors move with the reading's position (B21). Copied from the prototype's
// lib/model/dynamic-shift-calibration.ts (made by its scripts/palette-sources/calibrate-dynamic-shift.ts
// from the palettes themselves; see its notes/palette-consensus.md, "Dynamic colors").

export type ShiftCategory = 'apparel' | 'lips' | 'blush' | 'eyeshadow';

// Per unit of chart distance: hue degrees toward the yellow pole when warmer, OKLab b* for
// near-neutrals, OKLab lightness when lighter. The median per-family difference between neighboring
// sub-seasons' palettes.
export type ShiftRates = { hueDegPerUnit: number; neutralBPerUnit: number; lightnessPerUnit: number };

const MAKEUP: ShiftRates = { hueDegPerUnit: 21.28, neutralBPerUnit: 0.0102, lightnessPerUnit: 0.1171 }; // pooled makeup

export const SHIFT_RATES: Record<ShiftCategory, ShiftRates> = {
  apparel: { hueDegPerUnit: 31.51, neutralBPerUnit: 0.0251, lightnessPerUnit: 0.1653 },
  lips: MAKEUP,
  blush: MAKEUP,
  eyeshadow: { hueDegPerUnit: 14.95, neutralBPerUnit: 0.0102, lightnessPerUnit: 0.0639 },
};

// Per sub-season and category: the multiplier that makes the farthest corner of the sub-season's
// region change the palette by a mean 0.06 OKLab (≈ 3 just-noticeable differences), so the shift is
// always visible. The rates set the warm-vs-light mix; this sets the size. Measured on the prototype's
// regions (core radius 0.575; the app's is 0.582, a test checks the size still holds).
export const VISIBILITY_GAIN: Record<string, Record<ShiftCategory, number>> = {
  'Warm Spring': { apparel: 0.874, lips: 0.852, blush: 0.99, eyeshadow: 1.825 },
  'Light Spring': { apparel: 1.381, lips: 1.588, blush: 1.826, eyeshadow: 3.044 },
  'Bright Spring': { apparel: 1.125, lips: 1.411, blush: 1.64, eyeshadow: 3.021 },
  'Cool Summer': { apparel: 0.888, lips: 0.888, blush: 1.022, eyeshadow: 1.693 },
  'Light Summer': { apparel: 1.432, lips: 1.737, blush: 1.88, eyeshadow: 3.539 },
  'Soft Summer': { apparel: 1.241, lips: 1.731, blush: 1.727, eyeshadow: 3.228 },
  'Warm Autumn': { apparel: 0.609, lips: 0.849, blush: 0.855, eyeshadow: 1.616 },
  'Deep Autumn': { apparel: 1.444, lips: 1.653, blush: 1.726, eyeshadow: 3.443 },
  'Soft Autumn': { apparel: 1.235, lips: 1.714, blush: 1.732, eyeshadow: 3.203 },
  'Cool Winter': { apparel: 0.638, lips: 0.878, blush: 0.844, eyeshadow: 1.674 },
  'Deep Winter': { apparel: 1.514, lips: 1.459, blush: 1.449, eyeshadow: 3.304 },
  'Bright Winter': { apparel: 1.244, lips: 1.5, blush: 1.508, eyeshadow: 3.123 },
};
