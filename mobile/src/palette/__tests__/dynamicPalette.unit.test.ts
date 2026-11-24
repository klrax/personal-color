// B21 unit: the shift, the secondary blend and the assembled palette. Expected blends are worked out
// from the rule in the prototype's dynamic-palette.ts through the public helpers; the table at the end
// is from the prototype's own code, run with this app's core radius and its product snapping off
// (scratch run, Nov 7).
import type { ChartPoint } from '../../pipeline/chart';
import { VARIANT_PALETTES, type PaletteColor, type VariantPalette } from '../../pipeline/palettes';
import { classifySeason, secondaryInfluence, variantRegions, type SeasonVariant } from '../../pipeline/season';
import { APPAREL_PARAMS, apparelFromParams, blendParams, YELLOW_POLE } from '../apparel';
import namesJson from '../colorNames.json';
import { offsetFromCenter, shiftColor, shiftPalette } from '../dynamicPalette';
import { fromOklab, hexToLch, hueGap, labDistance, labOf, toGamutHex, type OkLab } from '../oklab';
import { SHIFT_RATES, VISIBILITY_GAIN } from '../shiftCalibration';

const VARIANTS = Object.keys(VARIANT_PALETTES) as SeasonVariant[];
const HEX = /^#[0-9A-F]{6}$/;
const MAKEUP = ['lips', 'blush', 'eyeshadow'] as const;
const CATEGORIES = ['apparel', ...MAKEUP] as const;
const ZERO: ChartPoint = { warmCool: 0, lightDeep: 0 };
const rates = SHIFT_RATES.apparel;
const hexes = (colors: PaletteColor[]) => colors.map((color) => color.hex);
const hueOf = (hex: string) => hexToLch(hex).h;
const gapToYellow = (hex: string) => Math.abs(hueGap(hueOf(hex), YELLOW_POLE));

// Points inside a variant's box: its center, the four corners, and part-way to each corner.
function pointsIn(variant: SeasonVariant): ChartPoint[] {
  const { warmCool, lightDeep, center } = variantRegions()[variant];
  const corners = warmCool.flatMap((x) => lightDeep.map((y) => ({ warmCool: x, lightDeep: y })));
  const halfway = corners.map((c) => ({ warmCool: (c.warmCool + center.warmCool) / 2, lightDeep: (c.lightDeep + center.lightDeep) / 2 }));
  return [center, ...corners, ...halfway];
}

const paletteColors = (palette: VariantPalette) => Object.values(palette).flat() as PaletteColor[];

describe('offsetFromCenter', () => {
  test.each(VARIANTS)('%s: zero at the center', (variant) => {
    expect(offsetFromCenter(variant, variantRegions()[variant].center)).toEqual({ warmCool: 0, lightDeep: 0 });
  });

  test.each(VARIANTS)('%s: inside the box, the plain difference from the center', (variant) => {
    const { center } = variantRegions()[variant];
    const point = { warmCool: center.warmCool + 0.02, lightDeep: center.lightDeep - 0.03 };
    const offset = offsetFromCenter(variant, point);
    expect(offset.warmCool).toBeCloseTo(0.02, 12);
    expect(offset.lightDeep).toBeCloseTo(-0.03, 12);
  });

  test.each(VARIANTS)('%s: outside the box, held at its edge', (variant) => {
    const { warmCool, lightDeep, center } = variantRegions()[variant];
    expect(offsetFromCenter(variant, { warmCool: -9, lightDeep: 9 })).toEqual({ warmCool: warmCool[0] - center.warmCool, lightDeep: lightDeep[1] - center.lightDeep });
    expect(offsetFromCenter(variant, { warmCool: 9, lightDeep: -9 })).toEqual({ warmCool: warmCool[1] - center.warmCool, lightDeep: lightDeep[0] - center.lightDeep });
  });
});

describe('shiftColor', () => {
  test('no offset or no strength leaves every color exactly as it was', () => {
    const all = [...namesJson.names.map((entry) => entry.hex), ...VARIANTS.flatMap((v) => hexes(paletteColors(VARIANT_PALETTES[v])))];
    expect(all.filter((hex) => shiftColor(hex, ZERO, rates) !== hex)).toEqual([]);
    expect(all.filter((hex) => shiftColor(hex, { warmCool: 0.4, lightDeep: -0.4 }, rates, 0) !== hex)).toEqual([]);
  });

  test('strength scales the offset', () => {
    const double = shiftColor('#D76072', { warmCool: 0.2, lightDeep: -0.1 }, rates, 2);
    expect(double).toBe(shiftColor('#D76072', { warmCool: 0.4, lightDeep: -0.2 }, rates));
  });

  test('a mid-tone turns by the rate, degrees per unit of warmth, and keeps its lightness', () => {
    const before = hexToLch('#7A8F5A'); // yellow-green, well inside the gamut
    const after = hexToLch(shiftColor('#7A8F5A', { warmCool: -0.2, lightDeep: 0 }, SHIFT_RATES.lips));
    const expectedTurn = 0.2 * SHIFT_RATES.lips.hueDegPerUnit;
    expect(Math.abs(Math.abs(hueGap(before.h, after.h)) - expectedTurn)).toBeLessThan(1.5);
    expect(after.l).toBeCloseTo(before.l, 2);
    expect(after.c).toBeCloseTo(before.c, 2);
  });

  test('warmer turns toward yellow and cooler away, on both sides of the pole', () => {
    for (const hex of ['#D76072', '#7A8F5A', '#4A7FB5', '#8E5AA8']) {
      expect(gapToYellow(shiftColor(hex, { warmCool: -0.2, lightDeep: 0 }, rates))).toBeLessThan(gapToYellow(hex));
      expect(gapToYellow(shiftColor(hex, { warmCool: 0.2, lightDeep: 0 }, rates))).toBeGreaterThan(gapToYellow(hex));
    }
  });

  test('warming never carries a hue past the yellow pole, from either side', () => {
    for (const hex of ['#C9A23F', '#B5A63A']) {
      const before = hueGap(hueOf(hex), YELLOW_POLE);
      const after = hueGap(hueOf(shiftColor(hex, { warmCool: -5, lightDeep: 0 }, rates)), YELLOW_POLE);
      expect(Math.abs(after)).toBeLessThan(1.5);
      expect(Math.abs(before)).toBeGreaterThan(Math.abs(after));
    }
  });

  test('a hue across the 0° line turns the short way and stays a valid hue', () => {
    const rose = '#D0608C'; // hue a little under 360
    expect(hueOf(rose)).toBeGreaterThan(330);
    const warmer = shiftColor(rose, { warmCool: -0.5, lightDeep: 0 }, rates);
    expect(warmer).toMatch(HEX);
    expect(gapToYellow(warmer)).toBeLessThan(gapToYellow(rose));
  });

  test('lighter raises lightness by the rate, deeper lowers it', () => {
    const before = hexToLch('#7A8F5A').l;
    const lighter = hexToLch(shiftColor('#7A8F5A', { warmCool: 0, lightDeep: 0.2 }, rates)).l;
    const deeper = hexToLch(shiftColor('#7A8F5A', { warmCool: 0, lightDeep: -0.2 }, rates)).l;
    expect(lighter - before).toBeCloseTo(0.2 * rates.lightnessPerUnit, 2);
    expect(before - deeper).toBeCloseTo(0.2 * rates.lightnessPerUnit, 2);
  });

  test('near white has no room to get lighter, near black no room to get deeper', () => {
    expect(shiftColor('#FFFFFF', { warmCool: 0, lightDeep: 1 }, rates)).toBe('#FFFFFF');
    expect(shiftColor('#FFF4D6', { warmCool: 0, lightDeep: 0.1 }, rates, 0)).toBe('#FFF4D6');
    expect(shiftColor('#000000', { warmCool: 0, lightDeep: -1 }, rates)).toBe('#000000');
    expect(shiftColor('#0A0A0A', { warmCool: 0, lightDeep: -1 }, rates)).toBe('#0A0A0A');
  });

  test('the taper only scales the move toward the limit: a near white can still go deeper by the full rate', () => {
    const before = hexToLch('#FFFFFF').l;
    const deeper = hexToLch(shiftColor('#FFFFFF', { warmCool: 0, lightDeep: -0.3 }, rates)).l;
    expect(before - deeper).toBeCloseTo(0.3 * rates.lightnessPerUnit, 2);
  });

  describe('near-neutrals (chroma under 0.03)', () => {
    const blueTilt = (hex: string) => {
      const { c, h } = hexToLch(hex);
      return c * Math.sin((h * Math.PI) / 180);
    };

    test('warmer raises b*, cooler lowers it, by the neutral rate', () => {
      const [warmer, cooler] = [shiftColor('#808080', { warmCool: -1, lightDeep: 0 }, rates), shiftColor('#808080', { warmCool: 1, lightDeep: 0 }, rates)];
      expect(blueTilt(warmer)).toBeCloseTo(rates.neutralBPerUnit, 2);
      expect(blueTilt(cooler)).toBeCloseTo(-rates.neutralBPerUnit, 2);
    });

    test('a color just under the line moves b*, one just over it turns its hue', () => {
      const under = '#958A7F'; // chroma ≈ 0.018, warm
      const over = '#A58A70'; // chroma ≈ 0.045, warm
      expect(hexToLch(under).c).toBeLessThan(0.03);
      expect(hexToLch(over).c).toBeGreaterThan(0.03);
      const after = hexToLch(shiftColor(over, { warmCool: 0.5, lightDeep: 0 }, rates));
      expect(after.c).toBeCloseTo(hexToLch(over).c, 2);
      const underAfter = hexToLch(shiftColor(under, { warmCool: 0.5, lightDeep: 0 }, rates));
      expect(underAfter.c).not.toBeCloseTo(hexToLch(under).c, 3);
    });
  });

  test('gives a valid color at extreme offsets (out-of-gamut results are fitted)', () => {
    const extremes = [-3, -1, 1, 3].flatMap((warmCool) => [-3, 3].map((lightDeep) => ({ warmCool, lightDeep })));
    for (const offset of extremes) {
      for (const hex of ['#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FFFFFF', '#000000']) expect(shiftColor(hex, offset, rates)).toMatch(HEX);
    }
  });
});

describe('shiftCalibration', () => {
  test('a positive gain for each sub-season and category', () => {
    expect(Object.keys(VISIBILITY_GAIN).sort()).toEqual([...VARIANTS].sort());
    for (const variant of VARIANTS) {
      for (const category of CATEGORIES) expect(VISIBILITY_GAIN[variant][category]).toBeGreaterThan(0);
    }
  });
});

describe('shiftPalette: shape, for each sub-season at center, corners and part-way', () => {
  test.each(VARIANTS)('%s', (variant) => {
    const base = VARIANT_PALETTES[variant];
    for (const point of pointsIn(variant)) {
      const palette = shiftPalette(variant, point);
      expect(paletteColors(palette).filter((color) => !HEX.test(color.hex))).toEqual([]);
      expect(palette.apparel).toHaveLength(20);
      expect(new Set(palette.apparel.map((color) => color.name)).size).toBe(20);
      for (const category of MAKEUP) expect(palette[category].map((color) => color.name)).toEqual(base[category].map((color) => color.name));
      expect([...palette.jewelry].sort((a, b) => a.name.localeCompare(b.name))).toEqual([...base.jewelry].sort((a, b) => a.name.localeCompare(b.name)));
    }
  });
});

describe('shiftPalette: the center and strength', () => {
  test.each(VARIANTS)('%s: strength 0 anywhere is the stored palette', (variant) => {
    const { warmCool, lightDeep } = variantRegions()[variant];
    expect(shiftPalette(variant, { warmCool: warmCool[0], lightDeep: lightDeep[1] }, 0)).toEqual(VARIANT_PALETTES[variant]);
    expect(shiftPalette(variant, { warmCool: warmCool[1], lightDeep: lightDeep[0] }, 0)).toEqual(VARIANT_PALETTES[variant]);
  });

  test.each(VARIANTS)('%s: every category moves off-center, more the farther out', (variant) => {
    const { warmCool, lightDeep, center } = variantRegions()[variant];
    const far = { warmCool: warmCool[0], lightDeep: lightDeep[0] };
    const mid = { warmCool: (far.warmCool + center.warmCool) / 2, lightDeep: (far.lightDeep + center.lightDeep) / 2 };
    const change = (point: ChartPoint, category: (typeof MAKEUP)[number]) => {
      const offset = offsetFromCenter(variant, point);
      const base = VARIANT_PALETTES[variant][category];
      const moved = base.map((color) => shiftColor(color.hex, offset, SHIFT_RATES[category], VISIBILITY_GAIN[variant][category]));
      return moved.reduce((sum, hex, i) => sum + labDistance(labOf(hex), labOf(base[i].hex)), 0);
    };
    for (const category of MAKEUP) {
      expect(change(mid, category)).toBeGreaterThan(0);
      expect(change(far, category)).toBeGreaterThan(change(mid, category));
    }
    expect(hexes(shiftPalette(variant, far).apparel)).not.toEqual(hexes(VARIANT_PALETTES[variant].apparel));
  });
});

describe('shiftPalette: repeat calls', () => {
  const point = { warmCool: -0.4, lightDeep: 0.7 };

  test('the same reading gives the same palette', () => {
    expect(shiftPalette('Light Spring', point)).toEqual(shiftPalette('Light Spring', point));
  });

  test('the stored palettes are left as they were', () => {
    const before = JSON.stringify(VARIANT_PALETTES);
    for (const variant of VARIANTS) shiftPalette(variant, point);
    expect(JSON.stringify(VARIANT_PALETTES)).toBe(before);
  });

  test('changing a result does not reach the next one', () => {
    const first = shiftPalette('Light Spring', point);
    first.lips[0].hex = '#123456';
    first.apparel.pop();
    const second = shiftPalette('Light Spring', point);
    expect(second.lips[0].hex).not.toBe('#123456');
    expect(second.apparel).toHaveLength(20);
    expect(VARIANT_PALETTES['Light Spring'].lips[0].hex).not.toBe('#123456');
  });
});

describe('shiftPalette: points outside the region or the chart', () => {
  test.each(VARIANTS)('%s: a far point moves the colors no more than the box edge', (variant) => {
    const { warmCool, lightDeep } = variantRegions()[variant];
    const palette = shiftPalette(variant, { warmCool: warmCool[1] + 4, lightDeep: lightDeep[1] + 4 });
    const edge = offsetFromCenter(variant, { warmCool: warmCool[1], lightDeep: lightDeep[1] });
    // Off the chart there is no ring, so no blend: only the edge's shift.
    const shifted = VARIANT_PALETTES[variant].lips.map((color) => shiftColor(color.hex, edge, SHIFT_RATES.lips, VISIBILITY_GAIN[variant].lips));
    expect(hexes(palette.lips)).toEqual(shifted);
  });

  test('a palette asked for its own secondary region never blends toward itself', () => {
    const point = { warmCool: -0.8, lightDeep: 0.75 }; // reads Warm Spring; its secondary is Light Spring
    expect(secondaryInfluence(point).variant).toBe('Light Spring');
    const offset = offsetFromCenter('Light Spring', point);
    const expected = apparelFromParams(APPAREL_PARAMS['Light Spring']).map((hex) => shiftColor(hex, offset, rates, VISIBILITY_GAIN['Light Spring'].apparel));
    const palette = shiftPalette('Light Spring', point);
    expect(hexes(palette.apparel)).toEqual(expected);
    const lipsAlone = VARIANT_PALETTES['Light Spring'].lips.map((color) => shiftColor(color.hex, offset, SHIFT_RATES.lips, VISIBILITY_GAIN['Light Spring'].lips));
    expect(hexes(palette.lips)).toEqual(lipsAlone);
  });
});

// --- The blend, worked out from the rule ---
const [FULL_PULL_AT, MAX_BLEND, NEUTRAL_CHROMA, LIGHT_TIE] = [0.7, 0.75, 0.03, 40];

function expectedBlend(variant: SeasonVariant, point: ChartPoint): { secondary: SeasonVariant; weight: number } {
  const { variant: secondary, weight } = secondaryInfluence(point);
  const baseline = secondaryInfluence(variantRegions()[variant].center).weight;
  const pull = Math.min(1, Math.max(0, (weight - baseline) / Math.max(0.05, FULL_PULL_AT * (0.5 - baseline))));
  return { secondary, weight: secondary === variant ? 0 : MAX_BLEND * pull };
}

const inRegion = (variant: SeasonVariant) => pointsIn(variant).filter((point) => classifySeason(point).variant === variant);

function expectedApparel(variant: SeasonVariant, point: ChartPoint): string[] {
  const { secondary, weight } = expectedBlend(variant, point);
  const offset = offsetFromCenter(variant, point);
  const params = blendParams(APPAREL_PARAMS[variant], APPAREL_PARAMS[secondary], weight);
  return apparelFromParams(params).map((hex) => shiftColor(hex, offset, rates, VISIBILITY_GAIN[variant].apparel));
}

function counterpartLab(lab: OkLab, colors: PaletteColor[]): OkLab {
  const source = fromOklab(...lab);
  const candidates = colors.map((color) => color.hex);
  const closest = (pool: string[], score: (hex: string) => number) => pool.reduce((best, hex) => (score(hex) < score(best) ? hex : best));
  if (source.c < NEUTRAL_CHROMA) return labOf(closest(candidates, (hex) => labDistance(lab, labOf(hex))));
  const chromatic = candidates.filter((hex) => hexToLch(hex).c >= NEUTRAL_CHROMA);
  const score = (hex: string) => Math.abs(hueGap(hexToLch(hex).h, source.h)) + LIGHT_TIE * Math.abs(hexToLch(hex).l - source.l);
  return labOf(closest(chromatic.length ? chromatic : candidates, score));
}

function expectedMakeup(variant: SeasonVariant, point: ChartPoint, category: (typeof MAKEUP)[number]): string[] {
  const { secondary, weight } = expectedBlend(variant, point);
  const offset = offsetFromCenter(variant, point);
  return VARIANT_PALETTES[variant][category].map((color) => {
    const lab = labOf(shiftColor(color.hex, offset, SHIFT_RATES[category], VISIBILITY_GAIN[variant][category]));
    const target = weight > 0 ? counterpartLab(lab, VARIANT_PALETTES[secondary][category]) : lab;
    const mixed = lab.map((value, i) => value + (target[i] - value) * weight) as OkLab;
    return toGamutHex(fromOklab(...mixed));
  });
}

describe('shiftPalette: the secondary blend', () => {
  test.each(VARIANTS)('%s: apparel recipes blend by the pull', (variant) => {
    for (const point of inRegion(variant)) expect(hexes(shiftPalette(variant, point).apparel)).toEqual(expectedApparel(variant, point));
  });

  test.each(VARIANTS)('%s: makeup blends toward the counterpart by the pull', (variant) => {
    for (const point of inRegion(variant)) {
      const palette = shiftPalette(variant, point);
      for (const category of MAKEUP) expect(hexes(palette[category])).toEqual(expectedMakeup(variant, point, category));
    }
  });

  // Warm Autumn's region on a fine grid, sorted into the pull's three regimes.
  const VARIANT = 'Warm Autumn';
  const { warmCool: boxX, lightDeep: boxY } = variantRegions()[VARIANT];
  const steps = Array.from({ length: 13 }, (_, i) => i / 12);
  const regionGrid = steps
    .flatMap((a) => steps.map((b) => ({ warmCool: boxX[0] + (boxX[1] - boxX[0]) * a, lightDeep: boxY[0] + (boxY[1] - boxY[0]) * b })))
    .filter((point) => classifySeason(point).variant === VARIANT);
  const weights = regionGrid.map((point) => ({ point, weight: expectedBlend(VARIANT, point).weight }));
  const noPull = weights.filter((entry) => entry.weight === 0).map((entry) => entry.point);
  const fullPull = weights.filter((entry) => entry.weight === MAX_BLEND).map((entry) => entry.point);
  const partPull = weights.filter((entry) => entry.weight > 0 && entry.weight < MAX_BLEND).map((entry) => entry.point);
  const shiftedLips = (point: ChartPoint) =>
    VARIANT_PALETTES[VARIANT].lips.map((color) => shiftColor(color.hex, offsetFromCenter(VARIANT, point), SHIFT_RATES.lips, VISIBILITY_GAIN[VARIANT].lips));

  test('the grid reaches all three regimes: no pull, part pull, full pull', () => {
    expect(noPull.length).toBeGreaterThan(0);
    expect(partPull.length).toBeGreaterThan(0);
    expect(fullPull.length).toBeGreaterThan(0);
  });

  test('zero pull: makeup is the shift alone, apparel the unblended recipe', () => {
    for (const point of noPull) {
      const palette = shiftPalette(VARIANT, point);
      expect(hexes(palette.lips)).toEqual(shiftedLips(point));
      const unblended = apparelFromParams(APPAREL_PARAMS[VARIANT]).map((hex) => shiftColor(hex, offsetFromCenter(VARIANT, point), rates, VISIBILITY_GAIN[VARIANT].apparel));
      expect(hexes(palette.apparel)).toEqual(unblended);
    }
  });

  test('part pull: makeup and apparel match the worked-out blend', () => {
    for (const point of partPull) {
      const palette = shiftPalette(VARIANT, point);
      expect(hexes(palette.lips)).toEqual(expectedMakeup(VARIANT, point, 'lips'));
      expect(hexes(palette.apparel)).toEqual(expectedApparel(VARIANT, point));
    }
  });

  test('full pull stops at 0.75 of the way: the secondary never replaces the palette', () => {
    for (const point of fullPull) {
      const { secondary } = expectedBlend(VARIANT, point);
      const blended = hexes(shiftPalette(VARIANT, point).lips);
      const secondaryLips = VARIANT_PALETTES[secondary].lips;
      const ratios = shiftedLips(point).flatMap((hex, i) => {
        const from = labOf(hex);
        const span = labDistance(counterpartLab(from, secondaryLips), from);
        return span > 0.03 ? [labDistance(labOf(blended[i]), from) / span] : [];
      });
      expect(ratios.length).toBeGreaterThan(0);
      for (const ratio of ratios) expect(Math.abs(ratio - MAX_BLEND)).toBeLessThan(0.1);
    }
  });
});

describe('shiftPalette: jewelry', () => {
  const VARIANT = 'Soft Autumn';
  const { center } = variantRegions()[VARIANT];
  const stored = VARIANT_PALETTES[VARIANT].jewelry;
  const atWarmth = (warming: number) => shiftPalette(VARIANT, { warmCool: center.warmCool - warming, lightDeep: center.lightDeep }).jewelry;
  const warmth = (hex: string) => hexToLch(hex).c * Math.cos((gapToYellow(hex) * Math.PI) / 180);
  const warmestFirst = [...stored].sort((a, b) => warmth(b.hex) - warmth(a.hex));
  const coolestFirst = [...stored].sort((a, b) => warmth(a.hex) - warmth(b.hex));

  test('the warm and cool orders differ from the stored one, so the checks below can tell them apart', () => {
    expect(warmestFirst).not.toEqual(coolestFirst);
    expect([warmestFirst, coolestFirst].some((order) => JSON.stringify(order) !== JSON.stringify(stored))).toBe(true);
  });

  test('colors are reordered, never recolored', () => {
    expect(atWarmth(0.2).map((color) => color.hex).sort()).toEqual(hexes(stored).sort());
  });

  test('just under 0.08 of warmth keeps the curated order', () => {
    expect(atWarmth(0.0799)).toEqual(stored);
    expect(atWarmth(-0.0799)).toEqual(stored);
  });

  test('from 0.08 up it reorders: warmest first when warmer, coolest first when cooler', () => {
    expect(atWarmth(0.0801)).toEqual(warmestFirst);
    expect(atWarmth(-0.0801)).toEqual(coolestFirst);
  });

  test('strength counts toward the 0.08: half strength needs twice the offset', () => {
    const point = { warmCool: center.warmCool - 0.12, lightDeep: center.lightDeep };
    expect(shiftPalette(VARIANT, point, 0.5).jewelry).toEqual(stored);
    expect(shiftPalette(VARIANT, point).jewelry).toEqual(warmestFirst);
  });
});

// [variant, warmCool, lightDeep, secondary, weight, lips[0], blush[0], eyeshadow[0], apparel[0] name, hex,
//  apparel[6] name, hex, jewelry[0], worst variant, worst lips[0]]
type Row = [SeasonVariant, number, number, SeasonVariant, number, string, string, string, string, string, string, string, string, SeasonVariant, string];
const PROTOTYPE: Row[] = [
  ['Warm Spring', -0.6754, 0.4399, 'Bright Spring', 0.266277, '#E2A387', '#F0A98B', '#F4B18F', 'Pastel Champagne', '#FAF4DB', 'Wax Flower', '#FEBDAB', 'Rose Gold', 'Bright Winter', '#D385A2'],
  ['Warm Spring', -0.918, 0.342, 'Bright Spring', 0.055556, '#DBA385', '#E5A587', '#EFB087', 'Pastel Champagne', '#F9EFD9', 'Wax Flower', '#F9BFA4', 'Gold', 'Deep Winter', '#D58293'],
  ['Light Spring', -0.3302, 0.884, 'Bright Spring', 0.105991, '#EEBCA6', '#F7C9AB', '#F8DBC3', 'Pure Linen', '#FDF7E5', 'Nora', '#FDD5CB', 'Rose Gold', 'Cool Winter', '#F0A4C1'],
  ['Light Spring', -0.4632, 0.665, 'Bright Spring', 0.270492, '#E3AC91', '#E7B18A', '#E9CFB5', 'Kawaii Cream', '#F2EBD4', 'Ham', '#F2BFAF', 'Rose Gold', 'Bright Winter', '#E8A0C1'],
  ['Bright Spring', -0.2349, 0.3138, 'Soft Summer', 0.139241, '#E69E86', '#F6A98A', '#EFAC8D', 'Pastel Champagne', '#FAF3DE', 'Sensational Peach', '#FEB0A4', 'Gold', 'Cool Winter', '#D18AA3'],
  ['Bright Spring', -0.3377, 0.2503, 'Warm Spring', 0.139241, '#E49A7A', '#FAAB81', '#EFAF88', 'Pastel Champagne', '#FAF0D6', 'Sensational Peach', '#FBB19D', 'Gold', 'Deep Winter', '#DE9CB8'],
  ['Cool Summer', 0.7014, 0.4407, 'Soft Summer', 0.25, '#CBA7A8', '#F0BFC7', '#F0999C', 'Athens Gray', '#EEF0F3', 'Emily', '#F0B7BC', 'White Gold', 'Soft Autumn', '#AF8971'],
  ['Cool Summer', 0.896, 0.3426, 'Soft Summer', 0.079518, '#C8A4A7', '#EFBBC6', '#F2919B', 'Athens Gray', '#E9EDF4', 'Sheer Rose', '#F2B4C1', 'Silver', 'Deep Autumn', '#B98A79'],
  ['Light Summer', 0.3555, 0.884, 'Soft Summer', 0.103687, '#EBBEC0', '#F5C0C8', '#F5C7DA', 'Tech White', '#F2F4F8', 'Cute Pink', '#FFD4D4', 'Silver', 'Warm Autumn', '#CA9180'],
  ['Light Summer', 0.4403, 0.665, 'Soft Summer', 0.282787, '#D7AEB1', '#E7B8C2', '#EABED4', 'Pale Silver', '#E3E7ED', 'Emily', '#E9BABE', 'Silver', 'Soft Autumn', '#C7987F'],
  ['Soft Summer', 0.2609, 0.3138, 'Bright Spring', 0.116297, '#CEA5A7', '#E8C1C7', '#DCA9AD', 'Athens Gray', '#ECEFF0', 'Subtle Pastel Pink', '#DFB2B3', 'Silver', 'Warm Autumn', '#AF6A4F'],
  ['Soft Summer', 0.3157, 0.2503, 'Bright Winter', 0.116297, '#C79DA1', '#E4BCC7', '#DAA3AA', 'Athens Gray', '#EAECF1', 'Subtle Pastel Pink', '#DCAEB1', 'Silver', 'Deep Autumn', '#BE937D'],
  ['Warm Autumn', -0.6754, -0.4547, 'Soft Autumn', 0.254591, '#C38D7B', '#C5876F', '#E5BB9C', 'Spanish White', '#F2E5CE', 'Light Copper', '#E29E88', 'Bronze', 'Soft Summer', '#E4B9BC'],
  ['Warm Autumn', -0.918, -0.3086, 'Warm Spring', 0.083333, '#C89883', '#CD9275', '#EABF98', 'Kawaii Cream', '#F4E7CE', 'Light Copper', '#E8A080', 'Gold', 'Light Summer', '#E7AFA5'],
  ['Deep Autumn', -0.3295, -0.898, 'Soft Autumn', 0.079518, '#A5816D', '#A0715E', '#CBAB84', 'Subtle Beige', '#E5DBC1', 'Chocolate Cream', '#C07E71', 'Copper', 'Cool Summer', '#C39FA0'],
  ['Deep Autumn', -0.4623, -0.631, 'Soft Autumn', 0.308065, '#C0977D', '#B98E78', '#CCAE85', 'Kawaii Cream', '#F2E7D1', 'Bare Blush', '#DDA390', 'Copper', 'Soft Summer', '#D28C97'],
  ['Soft Autumn', -0.2349, -0.3278, 'Bright Winter', 0.139241, '#D29079', '#C69587', '#D8BDA4', 'Kawaii Cream', '#F1E9D9', 'Bare Blush', '#E0A89C', 'Antique Gold', 'Cool Summer', '#DBA4A8'],
  ['Soft Autumn', -0.3377, -0.2163, 'Bright Spring', 0.158228, '#DDA27C', '#D3A58C', '#E9D0B4', 'Kawaii Cream', '#F5ECD7', 'Georgia', '#E7AE9C', 'Antique Gold', 'Light Summer', '#DA96A1'],
  ['Cool Winter', 0.7014, -0.4538, 'Bright Winter', 0.238908, '#E8A0BC', '#E48398', '#C4BCB8', 'Luxury White', '#FBFAF9', 'Shimmer Rojo', '#FDA2AE', 'White Gold', 'Bright Spring', '#E7A689'],
  ['Cool Winter', 0.896, -0.3079, 'Bright Winter', 0.079518, '#E7A6C3', '#EC90A9', '#C7C0BD', 'Luxury White', '#FCFCFD', 'Pink Edge', '#FEA1B6', 'Silver', 'Light Spring', '#EBA794'],
  ['Deep Winter', 0.3562, -0.898, 'Bright Winter', 0.079518, '#C88097', '#CE6981', '#A69FAA', 'Athens Gray', '#EFEFED', 'Misty Red', '#CF7E81', 'Silver', 'Warm Spring', '#DB9C80'],
  ['Deep Winter', 0.4412, -0.631, 'Bright Winter', 0.321774, '#EC6CA1', '#DF5482', '#B1A9B4', 'Luxury White', '#F8F8F9', 'Shimmer Rojo', '#FEA2AA', 'Silver', 'Bright Spring', '#E1A585'],
  ['Bright Winter', 0.2609, -0.3278, 'Deep Winter', 0.116297, '#F292B9', '#E96EA1', '#C2BBB7', 'Luxury White', '#F9F9F8', 'Sundown', '#FCB3B3', 'Silver', 'Warm Spring', '#E3A68A'],
  ['Bright Winter', 0.3157, -0.2163, 'Soft Summer', 0.162184, '#F69AC1', '#EC7BAC', '#CAC1BD', 'Luxury White', '#F9F9FB', 'Light Pink', '#FFB7BB', 'Silver', 'Light Spring', '#E0AA8D'],
];

describe("the prototype's own results, on this app's regions", () => {
  test.each(PROTOTYPE)('%s at (%f, %f)', (variant, warmCool, lightDeep, secondary, weight, lip, blush, shadow, whiteName, white, redName, red, jewelry) => {
    const point = { warmCool, lightDeep };
    const influence = secondaryInfluence(point);
    const palette = shiftPalette(variant, point);
    expect(influence.variant).toBe(secondary);
    expect(influence.weight).toBeCloseTo(weight, 5);
    expect([palette.lips[0].hex, palette.blush[0].hex, palette.eyeshadow[0].hex]).toEqual([lip, blush, shadow]);
    expect(palette.apparel[0]).toEqual({ name: whiteName, hex: white });
    expect(palette.apparel[6]).toEqual({ name: redName, hex: red });
    expect(palette.jewelry[0].name).toBe(jewelry);
  });
});
