// Apparel as a full color range (B21; prototype lib/model/apparel-recipes.ts and color-names.ts): every
// reading shows the same 20 slots, 6 neutrals then 7 hue families in a light and a deep shade, with
// hue, lightness and chroma set by the sub-season. dynamicPalette.ts blends the parameters toward the
// secondary sub-season and moves the colors by the reading's position. At a region's center with no
// blend they give the stored apparel of palettes.ts (the prototype wrote those lists from these).
import type { SeasonVariant } from '../pipeline/season';
import namesJson from './colorNames.json';
import { hueGap, labDistance, labOf, toGamutHex, toOklab, type Lch, type OkLab } from './oklab';

export const YELLOW_POLE = 85; // OKLCH hue of yellow: "warmer" turns a hue toward it

const HUE_FAMILIES = [
  { id: 'red', hue: 25 },
  { id: 'orange', hue: 52 },
  { id: 'yellow', hue: 95 },
  { id: 'green', hue: 150 },
  { id: 'blue', hue: 252 },
  { id: 'purple', hue: 305 },
  { id: 'pink', hue: 355 },
] as const;

const NEUTRALS = ['white', 'lightBeige', 'camelTaupe', 'brown', 'grey', 'darkest'] as const;
type NeutralId = (typeof NEUTRALS)[number];

export type ApparelParams = {
  // Hue families: lightness of the light / deep shade, chroma of the deep shade (the light shade has
  // LIGHT_CHROMA of it), rotation toward the yellow pole in degrees (+ warm, − cool).
  lightL: number;
  deepL: number;
  chroma: number;
  hueRotation: number;
  // The season's neutrals, before the sub-season's lightness shift and chroma scale.
  neutrals: Record<NeutralId, Lch>;
  neutralLightness: number;
  neutralChroma: number;
};

const LIGHT_CHROMA = 0.78;

// Warm seasons ivory / cream, camel, golden brown; cool seasons soft or pure white, greige / taupe,
// rose-brown, cool grey. Darkest: Spring warm navy, Summer slate navy, Autumn chocolate, Winter black.
const SEASON_NEUTRALS: Record<'Spring' | 'Summer' | 'Autumn' | 'Winter', Record<NeutralId, Lch>> = {
  Spring: {
    white: { l: 0.965, c: 0.03, h: 92 },
    lightBeige: { l: 0.87, c: 0.045, h: 78 },
    camelTaupe: { l: 0.7, c: 0.075, h: 70 },
    brown: { l: 0.5, c: 0.075, h: 60 },
    grey: { l: 0.66, c: 0.012, h: 85 },
    darkest: { l: 0.34, c: 0.07, h: 262 },
  },
  Summer: {
    white: { l: 0.955, c: 0.008, h: 260 },
    lightBeige: { l: 0.85, c: 0.018, h: 50 },
    camelTaupe: { l: 0.66, c: 0.025, h: 35 },
    brown: { l: 0.47, c: 0.035, h: 20 },
    grey: { l: 0.64, c: 0.014, h: 255 },
    darkest: { l: 0.36, c: 0.055, h: 262 },
  },
  Autumn: {
    white: { l: 0.93, c: 0.035, h: 85 },
    lightBeige: { l: 0.83, c: 0.05, h: 75 },
    camelTaupe: { l: 0.66, c: 0.08, h: 68 },
    brown: { l: 0.42, c: 0.07, h: 55 },
    grey: { l: 0.6, c: 0.014, h: 90 },
    darkest: { l: 0.29, c: 0.045, h: 50 },
  },
  Winter: {
    white: { l: 0.99, c: 0, h: 0 },
    lightBeige: { l: 0.88, c: 0.012, h: 250 },
    camelTaupe: { l: 0.62, c: 0.02, h: 40 },
    brown: { l: 0.38, c: 0.035, h: 15 },
    grey: { l: 0.6, c: 0.012, h: 260 },
    darkest: { l: 0.17, c: 0.006, h: 260 },
  },
};

const p = (
  season: keyof typeof SEASON_NEUTRALS,
  lightL: number,
  deepL: number,
  chroma: number,
  hueRotation: number,
  neutralLightness: number,
  neutralChroma: number,
): ApparelParams => ({ lightL, deepL, chroma, hueRotation, neutrals: SEASON_NEUTRALS[season], neutralLightness, neutralChroma });

export const APPAREL_PARAMS: Record<SeasonVariant, ApparelParams> = {
  'Warm Spring': p('Spring', 0.86, 0.64, 0.15, 18, 0, 1.05),
  'Light Spring': p('Spring', 0.9, 0.74, 0.105, 12, 0.04, 0.9),
  'Bright Spring': p('Spring', 0.83, 0.57, 0.2, 8, 0, 1.2),
  'Cool Summer': p('Summer', 0.84, 0.56, 0.095, -18, 0, 1),
  'Light Summer': p('Summer', 0.9, 0.7, 0.075, -10, 0.04, 0.9),
  'Soft Summer': p('Summer', 0.8, 0.56, 0.06, -10, -0.02, 0.75),
  'Warm Autumn': p('Autumn', 0.76, 0.5, 0.125, 18, 0, 1.05),
  'Deep Autumn': p('Autumn', 0.68, 0.38, 0.11, 10, -0.06, 1),
  'Soft Autumn': p('Autumn', 0.78, 0.56, 0.072, 12, 0.02, 0.75),
  'Cool Winter': p('Winter', 0.8, 0.43, 0.17, -18, 0, 1),
  'Deep Winter': p('Winter', 0.7, 0.32, 0.13, -10, -0.06, 1),
  'Bright Winter': p('Winter', 0.85, 0.46, 0.21, -8, 0, 1.2),
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// Neutrals blend in OKLab, so a near-zero-chroma hue can't swing round the wheel.
function lerpLch(x: Lch, y: Lch, t: number): Lch {
  const [[l1, a1, b1], [l2, a2, b2]] = [toOklab(x), toOklab(y)];
  const [l, a, b] = [lerp(l1, l2, t), lerp(a1, a2, t), lerp(b1, b2, t)];
  return { l, c: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

export function blendParams(a: ApparelParams, b: ApparelParams, t: number): ApparelParams {
  if (t <= 0) return a;
  const neutrals = Object.fromEntries(NEUTRALS.map((id) => [id, lerpLch(a.neutrals[id], b.neutrals[id], t)]));
  return {
    lightL: lerp(a.lightL, b.lightL, t),
    deepL: lerp(a.deepL, b.deepL, t),
    chroma: lerp(a.chroma, b.chroma, t),
    hueRotation: lerp(a.hueRotation, b.hueRotation, t),
    neutralLightness: lerp(a.neutralLightness, b.neutralLightness, t),
    neutralChroma: lerp(a.neutralChroma, b.neutralChroma, t),
    neutrals: neutrals as Record<NeutralId, Lch>,
  };
}

// Toward (+) or away from (−) the yellow pole the shorter way, never past it.
function rotate(h: number, degrees: number): number {
  const gap = hueGap(h, YELLOW_POLE);
  const step = degrees > 0 ? Math.min(degrees, Math.abs(gap)) : degrees;
  return (h + (Math.sign(gap) || 1) * step + 360) % 360;
}

function neutralHex(params: ApparelParams, id: NeutralId): string {
  const base = params.neutrals[id];
  const room = id === 'white' || id === 'darkest' ? 0.3 : 1; // the shift fades at the ends: white stays white
  const l = Math.min(0.99, Math.max(0.1, base.l + params.neutralLightness * room));
  return toGamutHex({ l, c: base.c * params.neutralChroma, h: base.h });
}

function familyHexes(params: ApparelParams, family: (typeof HUE_FAMILIES)[number]): string[] {
  const h = rotate(family.hue, params.hueRotation);
  // Yellow can't go deep without turning olive (Winter's came out #515502): it stops at mustard / gold.
  const deepL = family.id === 'yellow' ? Math.max(params.deepL + 0.15, 0.6) : params.deepL;
  return [toGamutHex({ l: params.lightL, c: params.chroma * LIGHT_CHROMA, h }), toGamutHex({ l: deepL, c: params.chroma, h })];
}

// The 20 slots, unnamed: neutrals (white → darkest), then each hue family light, deep.
export const apparelFromParams = (params: ApparelParams): string[] => [
  ...NEUTRALS.map((id) => neutralHex(params, id)),
  ...HUE_FAMILIES.flatMap((family) => familyHexes(params, family)),
];

// --- Names (color-name.com "Closest Name"s, the user's naming rule) ---

type NamedLab = { name: string; lab: OkLab };
let names: NamedLab[] | null = null;
const namesTable = () => (names ??= namesJson.names.map((n) => ({ name: n.name, lab: labOf(n.hex) })));

// The nearest name not already used in the list being built (the hex itself if every name is used).
export function nearestColorName(hex: string, used: ReadonlySet<string>): string {
  const lab = labOf(hex);
  const free = namesTable().filter((entry) => !used.has(entry.name));
  if (free.length === 0) return hex;
  return free.reduce((best, entry) => (labDistance(lab, entry.lab) < labDistance(lab, best.lab) ? entry : best)).name;
}
