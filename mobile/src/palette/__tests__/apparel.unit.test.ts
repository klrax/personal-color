// B21 unit: the 20 apparel slots from their recipes and the nearest color name.
import { VARIANT_PALETTES } from '../../pipeline/palettes';
import type { SeasonVariant } from '../../pipeline/season';
import { APPAREL_PARAMS, apparelFromParams, blendParams, nearestColorName, YELLOW_POLE, type ApparelParams } from '../apparel';
import namesJson from '../colorNames.json';
import { hexToLch, hueGap, labDistance, labOf } from '../oklab';

const VARIANTS = Object.keys(VARIANT_PALETTES) as SeasonVariant[];
const WARM = VARIANTS.filter((variant) => APPAREL_PARAMS[variant].hueRotation > 0);
const COOL = VARIANTS.filter((variant) => APPAREL_PARAMS[variant].hueRotation < 0);
const HEX = /^#[0-9A-F]{6}$/;
const NEUTRAL_SLOTS = 6;
const SLOT = { white: 0, lightBeige: 1, camelTaupe: 2, brown: 3, grey: 4, darkest: 5, yellowLight: 10, yellowDeep: 11 };
const familySlot = (family: number, shade: 0 | 1) => NEUTRAL_SLOTS + family * 2 + shade;
const FAMILIES = [0, 1, 2, 3, 4, 5, 6];
const gapToYellow = (hex: string) => Math.abs(hueGap(hexToLch(hex).h, YELLOW_POLE));
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

describe('recipes', () => {
  test('a recipe for each of the 12 sub-seasons', () => {
    expect(Object.keys(APPAREL_PARAMS).sort()).toEqual([...VARIANTS].sort());
    expect(VARIANTS).toHaveLength(12);
  });

  test.each(VARIANTS)('%s: 20 valid slots, the same every time', (variant) => {
    const slots = apparelFromParams(APPAREL_PARAMS[variant]);
    expect(slots).toHaveLength(20);
    for (const hex of slots) expect(hex).toMatch(HEX);
    expect(apparelFromParams(APPAREL_PARAMS[variant])).toEqual(slots);
  });

  test.each(VARIANTS)('%s: white is the lightest neutral, darkest the darkest', (variant) => {
    const neutrals = apparelFromParams(APPAREL_PARAMS[variant]).slice(0, NEUTRAL_SLOTS).map((hex) => hexToLch(hex).l);
    expect(neutrals[SLOT.white]).toBe(Math.max(...neutrals));
    expect(neutrals[SLOT.darkest]).toBe(Math.min(...neutrals));
  });

  test.each(VARIANTS)('%s: each family has a lighter and a deeper shade', (variant) => {
    const slots = apparelFromParams(APPAREL_PARAMS[variant]);
    for (const family of FAMILIES) expect(hexToLch(slots[familySlot(family, 0)]).l).toBeGreaterThan(hexToLch(slots[familySlot(family, 1)]).l);
  });

  test.each(VARIANTS)("%s: deep yellow stops at mustard (lightness ≥ 0.6, 0.15 above the recipe's deep)", (variant) => {
    const params = APPAREL_PARAMS[variant];
    const l = hexToLch(apparelFromParams(params)[SLOT.yellowDeep]).l;
    expect(l).toBeGreaterThan(Math.max(params.deepL + 0.15, 0.6) - 0.006);
  });

  test('warm sub-seasons have their non-yellow families closer to yellow than the cool ones', () => {
    const redPinkPurple = [0, 5, 6];
    const gapOf = (variant: SeasonVariant) => mean(redPinkPurple.map((family) => gapToYellow(apparelFromParams(APPAREL_PARAMS[variant])[familySlot(family, 1)])));
    expect(Math.max(...WARM.map(gapOf))).toBeLessThan(Math.min(...COOL.map(gapOf)));
  });

  test('hue rotation never goes past the yellow pole, however large', () => {
    const params: ApparelParams = { ...APPAREL_PARAMS['Soft Summer'], chroma: 0.05, hueRotation: 1000 };
    const slots = apparelFromParams(params);
    for (const family of FAMILIES) expect(gapToYellow(slots[familySlot(family, 1)])).toBeLessThan(3);
  });

  test('a negative rotation moves every family away from yellow', () => {
    const base: ApparelParams = { ...APPAREL_PARAMS['Soft Summer'], chroma: 0.05, hueRotation: 0 };
    const [neutral, cool] = [apparelFromParams(base), apparelFromParams({ ...base, hueRotation: -20 })];
    for (const family of FAMILIES) expect(gapToYellow(cool[familySlot(family, 1)])).toBeGreaterThan(gapToYellow(neutral[familySlot(family, 1)]));
  });

  test('neutral lightness shift fades at white and darkest, and stops at 0.99 / 0.10', () => {
    const base = APPAREL_PARAMS['Cool Summer'];
    const lightnessOf = (params: ApparelParams, slot: number) => hexToLch(apparelFromParams(params)[slot]).l;
    const shifted = { ...base, neutralLightness: 0.02 };
    expect(lightnessOf(shifted, SLOT.grey) - lightnessOf(base, SLOT.grey)).toBeCloseTo(0.02, 2);
    expect(lightnessOf(shifted, SLOT.darkest) - lightnessOf(base, SLOT.darkest)).toBeCloseTo(0.006, 2);
    expect(lightnessOf({ ...base, neutralLightness: 5 }, SLOT.lightBeige)).toBeCloseTo(0.99, 2);
    expect(lightnessOf({ ...base, neutralLightness: -5 }, SLOT.brown)).toBeCloseTo(0.1, 2);
  });
});

describe('blendParams', () => {
  const [a, b] = [APPAREL_PARAMS['Soft Autumn'], APPAREL_PARAMS['Bright Winter']];

  test('zero or negative weight returns the first recipe', () => {
    expect(blendParams(a, b, 0)).toBe(a);
    expect(blendParams(a, b, -1)).toBe(a);
  });

  test('half way is the midpoint of every number', () => {
    const half = blendParams(a, b, 0.5);
    const fields = ['lightL', 'deepL', 'chroma', 'hueRotation', 'neutralLightness', 'neutralChroma'] as const;
    for (const field of fields) expect(half[field]).toBeCloseTo((a[field] + b[field]) / 2, 12);
  });

  test.each(VARIANTS)('full weight toward %s gives its slots', (variant) => {
    const slots = apparelFromParams(blendParams(APPAREL_PARAMS['Warm Spring'], APPAREL_PARAMS[variant], 1));
    expect(slots).toEqual(apparelFromParams(APPAREL_PARAMS[variant]));
  });

  test('a neutral with no chroma does not drag the hue round the wheel', () => {
    const halfway = blendParams(APPAREL_PARAMS['Cool Winter'], APPAREL_PARAMS['Warm Spring'], 0.5).neutrals.white;
    expect(halfway.h).toBeCloseTo(APPAREL_PARAMS['Warm Spring'].neutrals.white.h, 6);
    expect(halfway.c).toBeCloseTo(APPAREL_PARAMS['Warm Spring'].neutrals.white.c / 2, 6);
  });

  test('neutral hues stay in 0–360', () => {
    const neutrals = VARIANTS.flatMap((variant) => Object.values(blendParams(APPAREL_PARAMS['Light Summer'], APPAREL_PARAMS[variant], 0.3).neutrals));
    for (const neutral of neutrals) {
      expect(neutral.h).toBeGreaterThanOrEqual(0);
      expect(neutral.h).toBeLessThan(360);
    }
  });

  test('leaves the stored recipes as they were', () => {
    const before = JSON.stringify(APPAREL_PARAMS);
    blendParams(a, b, 0.4);
    expect(JSON.stringify(APPAREL_PARAMS)).toBe(before);
  });
});

describe('nearestColorName', () => {
  const NAMES = namesJson.names;
  const allNames = new Set(NAMES.map((entry) => entry.name));

  test('the name table is well formed', () => {
    expect(NAMES).toHaveLength(1303);
    for (const entry of NAMES) {
      expect(entry.hex).toMatch(HEX);
      expect(entry.name.trim()).not.toBe('');
    }
  });

  test("a color in the table gets a name for exactly that color", () => {
    const hexesByName = new Map<string, string[]>();
    for (const entry of NAMES) hexesByName.set(entry.name, [...(hexesByName.get(entry.name) ?? []), entry.hex]);
    const wrong = NAMES.filter((entry) => !hexesByName.get(nearestColorName(entry.hex, new Set()))?.includes(entry.hex));
    expect(wrong).toEqual([]);
  });

  test('no entry in the table is closer than the one chosen', () => {
    for (const hex of ['#123456', '#D76072', '#7F7F7F', '#F0E0C0', '#001100']) {
      const name = nearestColorName(hex, new Set());
      const distances = NAMES.map((entry) => labDistance(labOf(hex), labOf(entry.hex)));
      const chosen = Math.min(...NAMES.flatMap((entry, i) => (entry.name === name ? [distances[i]] : [])));
      expect(chosen).toBe(Math.min(...distances));
    }
  });

  test('skips used names and moves to the next nearest', () => {
    const first = nearestColorName('#D76072', new Set());
    const second = nearestColorName('#D76072', new Set([first]));
    const third = nearestColorName('#D76072', new Set([first, second]));
    expect(new Set([first, second, third]).size).toBe(3);
  });

  test('does not change the used set', () => {
    const used = new Set(['Camel']);
    nearestColorName('#BE9668', used);
    expect([...used]).toEqual(['Camel']);
  });

  test('with every name used it falls back to the hex itself', () => {
    expect(nearestColorName('#ABCDEF', allNames)).toBe('#ABCDEF');
  });

  test('case of the hex does not matter', () => {
    expect(nearestColorName('#d76072', new Set())).toBe(nearestColorName('#D76072', new Set()));
  });
});
