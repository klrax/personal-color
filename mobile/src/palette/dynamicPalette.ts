// A sub-season's palette adapted to where the reading falls on the chart (B21; prototype
// lib/model/dynamic-palette.ts, the user's design of 2026-10-08). Each palette describes its region's
// center; a reading off-center moves every color by its offset from it:
//   warmer / cooler  → hue turns toward / away from yellow (pink → coral / mauve); near-neutrals
//                      move OKLab b* instead
//   lighter / deeper → OKLab lightness up / down
// then blends toward the secondary sub-season's palette by how much of the suitable ring lies in it.
// Apparel is generated (apparel.ts), jewelry reordered by metal warmth, not recolored. The prototype
// then snapped makeup to real product shades; that is v1.1 (with the product data).
import type { ChartPoint } from '../pipeline/chart';
import type { PaletteColor, VariantPalette } from '../pipeline/palettes';
import { VARIANT_PALETTES } from '../pipeline/palettes';
import { secondaryInfluence, variantRegions, type SeasonVariant } from '../pipeline/season';
import { APPAREL_PARAMS, apparelFromParams, blendParams, nearestColorName, YELLOW_POLE } from './apparel';
import { fromOklab, hexToLch, hueGap, labDistance, labOf, toGamutHex, toOklab, type OkLab } from './oklab';
import { SHIFT_RATES, VISIBILITY_GAIN, type ShiftCategory, type ShiftRates } from './shiftCalibration';

const NEUTRAL_CHROMA = 0.03; // below this a color has no stable hue to turn
const clamp = (value: number, [min, max]: [number, number]) => Math.min(max, Math.max(min, value));

// Offset from the region's center, the point clamped to the region (outside it is another sub-season).
export function offsetFromCenter(variant: SeasonVariant, point: ChartPoint): ChartPoint {
  const region = variantRegions()[variant];
  return {
    warmCool: clamp(point.warmCool, region.warmCool) - region.center.warmCool,
    lightDeep: clamp(point.lightDeep, region.lightDeep) - region.center.lightDeep,
  };
}

// The lightness change shrinks near white (or black): a near-white has no room to get lighter, and
// pushing it clipped Warm Spring's Cream #FFF4D6 to pure #FFFFFF, the white warm types avoid.
const [LIGHT_LIMIT, DARK_LIMIT, TAPER_RANGE] = [0.97, 0.15, 0.25];

function taperLightness(l: number, delta: number): number {
  const room = delta > 0 ? (LIGHT_LIMIT - l) / TAPER_RANGE : (l - DARK_LIMIT) / TAPER_RANGE;
  return delta * Math.min(1, Math.max(0, room));
}

export function shiftColor(hex: string, offset: ChartPoint, rates: ShiftRates, strength = 1): string {
  const color = hexToLch(hex);
  const warming = -offset.warmCool * strength; // warmCool < 0 is warm
  const l = color.l + taperLightness(color.l, rates.lightnessPerUnit * offset.lightDeep * strength);
  if (color.c < NEUTRAL_CHROMA) {
    const [, a, b] = toOklab(color);
    return toGamutHex(fromOklab(l, a, b + rates.neutralBPerUnit * warming));
  }
  const gap = hueGap(color.h, YELLOW_POLE);
  const rotation = rates.hueDegPerUnit * warming * Math.sign(gap);
  // Warming never turns past the yellow pole (a hue already near yellow mustn't overshoot to green).
  const turn = warming > 0 ? Math.sign(rotation) * Math.min(Math.abs(rotation), Math.abs(gap)) : rotation;
  return toGamutHex({ l, c: color.c, h: (color.h + turn + 360) % 360 });
}

// --- Secondary blend ---

const FULL_PULL_AT = 0.7; // of the way from the region's own overlap to the line
const MAX_BLEND = 0.75;

// How strongly the secondary colors this reading (makeup and apparel alike): its share of the suitable
// ring above the region center's own share, full at FULL_PULL_AT of the way to the line, ≤ MAX_BLEND.
function secondaryPull(variant: SeasonVariant, point: ChartPoint, strength: number): { secondary: SeasonVariant; blendWeight: number } {
  const { variant: secondary, weight } = secondaryInfluence(point);
  const baseline = secondaryInfluence(variantRegions()[variant].center).weight;
  const pull = Math.min(1, Math.max(0, (weight - baseline) / Math.max(0.05, FULL_PULL_AT * (0.5 - baseline))));
  return { secondary, blendWeight: secondary === variant ? 0 : MAX_BLEND * pull * strength };
}

// The secondary color a color blends toward: the one in the same role, by closest hue (lightness breaks
// near-ties), chroma ignored, so the blend carries what makes the secondary different (a Soft Autumn
// red pairs with Bright Spring's bold red, not its muted nude). Near-neutrals pair by OKLab distance.
const HUE_TIE_LIGHTNESS_WEIGHT = 40; // degrees per unit of OKLab L

function counterpart(lab: OkLab, secondary: PaletteColor[]): OkLab | null {
  if (!secondary.length) return null;
  const source = fromOklab(...lab);
  const candidates = secondary.map((color) => ({ lch: hexToLch(color.hex), lab: labOf(color.hex) }));
  type Candidate = (typeof candidates)[number];
  const closest = (pool: Candidate[], score: (c: Candidate) => number) => pool.reduce((best, c) => (score(c) < score(best) ? c : best)).lab;
  if (source.c < NEUTRAL_CHROMA) return closest(candidates, (c) => labDistance(lab, c.lab));
  const chromatic = candidates.filter((c) => c.lch.c >= NEUTRAL_CHROMA);
  const score = (c: Candidate) => Math.abs(hueGap(c.lch.h, source.h)) + HUE_TIE_LIGHTNESS_WEIGHT * Math.abs(c.lch.l - source.l);
  return closest(chromatic.length ? chromatic : candidates, score);
}

function blendToward(lab: OkLab, secondary: PaletteColor[], weight: number): OkLab {
  const target = weight > 0 ? counterpart(lab, secondary) : null;
  return target ? (lab.map((value, i) => value + (target[i] - value) * weight) as OkLab) : lab;
}

// --- Jewelry ---

// Warmth of a metal / gem display color: closeness to yellow, weighted by chroma (silver ≈ 0).
function metalWarmth(hex: string): number {
  const { c, h } = hexToLch(hex);
  return c * Math.cos((Math.abs(hueGap(h, YELLOW_POLE)) * Math.PI) / 180);
}

const JEWELRY_REORDER_MIN = 0.08; // tiny offsets near the center keep the curated order

function reorderJewelry(colors: PaletteColor[], warming: number): PaletteColor[] {
  if (Math.abs(warming) < JEWELRY_REORDER_MIN) return colors;
  const ranked = colors.map((color, index) => ({ color, index, warmth: metalWarmth(color.hex) }));
  // Warmest first when warmer, coolest first when cooler; the palette's own order breaks ties.
  ranked.sort((a, b) => (warming > 0 ? b.warmth - a.warmth : a.warmth - b.warmth) || a.index - b.index);
  return ranked.map((entry) => entry.color);
}

// --- The palette ---

const gainOf = (variant: SeasonVariant, category: ShiftCategory) => VISIBILITY_GAIN[variant]?.[category] ?? 1;

// Apparel, generated: the sub-season's parameters blended toward the secondary's, the 20 slots shifted
// by the offset, then named (nearest color-name.com name, none used twice).
function apparel(variant: SeasonVariant, point: ChartPoint, pull: ReturnType<typeof secondaryPull>, strength: number): PaletteColor[] {
  const params = blendParams(APPAREL_PARAMS[variant], APPAREL_PARAMS[pull.secondary], pull.blendWeight);
  const offset = offsetFromCenter(variant, point);
  const hexes = apparelFromParams(params).map((hex) => shiftColor(hex, offset, SHIFT_RATES.apparel, strength * gainOf(variant, 'apparel')));
  const used = new Set<string>();
  return hexes.map((hex) => {
    const name = nearestColorName(hex, used);
    used.add(name);
    return { name, hex };
  });
}

type MakeupCategory = Exclude<ShiftCategory, 'apparel'>;

// Position-adjusted palette for a reading. `strength` scales the whole move (0 = the stored palette).
// List order is kept, so the first lip stays the try-on's default shade.
export function shiftPalette(variant: SeasonVariant, point: ChartPoint, strength = 1): VariantPalette {
  const base = VARIANT_PALETTES[variant];
  const offset = offsetFromCenter(variant, point);
  const pull = secondaryPull(variant, point, strength);
  const makeup = (category: MakeupCategory): PaletteColor[] =>
    base[category].map((color) => {
      const shifted = shiftColor(color.hex, offset, SHIFT_RATES[category], strength * gainOf(variant, category));
      const lab = blendToward(labOf(shifted), VARIANT_PALETTES[pull.secondary][category], pull.blendWeight);
      return { ...color, hex: toGamutHex(fromOklab(...lab)) };
    });
  return {
    apparel: apparel(variant, point, pull, strength),
    lips: makeup('lips'),
    blush: makeup('blush'),
    eyeshadow: makeup('eyeshadow'),
    jewelry: reorderJewelry(base.jewelry, -offset.warmCool * strength),
  };
}
