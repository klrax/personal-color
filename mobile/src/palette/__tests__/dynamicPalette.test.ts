// B21: palettes move with the reading's position. Reference values from the prototype's own code
// (lib/model/dynamic-palette.ts, run on Nov 4: 1152 of 1152 color shifts identical).
import { VARIANT_PALETTES } from '../../pipeline/palettes';
import { secondaryInfluence, variantRegions, type SeasonVariant } from '../../pipeline/season';
import { APPAREL_PARAMS, apparelFromParams, blendParams } from '../apparel';
import { offsetFromCenter, shiftColor, shiftPalette } from '../dynamicPalette';
import { hexToLch, hueGap, labDistance, labOf } from '../oklab';
import { SHIFT_RATES, VISIBILITY_GAIN, type ShiftCategory } from '../shiftCalibration';

const VARIANTS = Object.keys(VARIANT_PALETTES) as SeasonVariant[];
const hexes = (colors: { hex: string }[]) => colors.map((c) => c.hex);

test("at its region's center a palette is the stored one (makeup, jewelry, generated apparel)", () => {
  for (const variant of VARIANTS) {
    expect(shiftPalette(variant, variantRegions()[variant].center)).toEqual(VARIANT_PALETTES[variant]);
  }
});

test("the stored apparel is the recipes' output (so the names come from the same table)", () => {
  for (const variant of VARIANTS) expect(apparelFromParams(APPAREL_PARAMS[variant])).toEqual(hexes(VARIANT_PALETTES[variant].apparel));
});

test("color shifts match the prototype's", () => {
  const lips = (hex: string, warmCool: number, lightDeep: number) => shiftColor(hex, { warmCool, lightDeep }, SHIFT_RATES.lips, 1.3);
  expect(lips('#DEA588', -0.2, 0.1)).toBe('#E0AA88');
  expect(lips('#DEA588', 0.15, -0.2)).toBe('#D59B82');
  expect(lips('#6E3246', 0.05, 0.3)).toBe('#7C3F54');
  expect(lips('#8F323D', -0.2, 0.1)).toBe('#943739');
  expect(shiftColor('#8E8C86', { warmCool: 0.05, lightDeep: 0.3 }, SHIFT_RATES.eyeshadow, 1.3)).toBe('#95948E'); // a near-neutral
  const blended = apparelFromParams(blendParams(APPAREL_PARAMS['Soft Autumn'], APPAREL_PARAMS['Bright Spring'], 0.4));
  expect(blended.slice(0, 4)).toEqual(['#F6EDD7', '#E2CDB0', '#B99369', '#764F32']);
});

test('warmer turns a hue toward yellow, cooler away; lighter raises lightness; near-white keeps its tint', () => {
  const pink = '#D76072';
  const gapToYellow = (hex: string) => Math.abs(hueGap(hexToLch(hex).h, 85));
  const warmer = shiftColor(pink, { warmCool: -0.3, lightDeep: 0 }, SHIFT_RATES.apparel);
  const cooler = shiftColor(pink, { warmCool: 0.3, lightDeep: 0 }, SHIFT_RATES.apparel);
  expect(gapToYellow(warmer)).toBeLessThan(gapToYellow(pink));
  expect(gapToYellow(cooler)).toBeGreaterThan(gapToYellow(pink));
  expect(hexToLch(shiftColor(pink, { warmCool: 0, lightDeep: 0.3 }, SHIFT_RATES.apparel)).l).toBeGreaterThan(hexToLch(pink).l);
  // Warm Spring's Cream at the top of the region: lighter, but not clipped to pure white.
  expect(shiftColor('#FFF4D6', { warmCool: 0, lightDeep: 1 }, SHIFT_RATES.apparel, 2)).not.toBe('#FFFFFF');
});

// Mean OKLab change of a category's colors at the worst corner of the region (the prototype's gain
// calibration, calibrate-dynamic-shift.ts).
function edgeChange(variant: SeasonVariant, category: ShiftCategory): number {
  const region = variantRegions()[variant];
  const corners = region.warmCool.flatMap((x) => region.lightDeep.map((y) => ({ warmCool: x - region.center.warmCool, lightDeep: y - region.center.lightDeep })));
  const colors = VARIANT_PALETTES[variant][category];
  const meanChange = (offset: (typeof corners)[number]) =>
    colors.reduce((sum, c) => sum + labDistance(labOf(shiftColor(c.hex, offset, SHIFT_RATES[category], VISIBILITY_GAIN[variant][category])), labOf(c.hex)), 0) / colors.length;
  return Math.max(...corners.map(meanChange));
}

test("on the app's regions (core 0.582 vs 0.575) the gains still move a region's edge by ~0.06 OKLab", () => {
  const makeup = VARIANTS.flatMap((v) => (['lips', 'blush', 'eyeshadow'] as const).map((c) => edgeChange(v, c)));
  expect(Math.min(...makeup)).toBeGreaterThan(0.057);
  expect(Math.max(...makeup)).toBeLessThan(0.063);
  // Apparel runs a little over in the prototype too (Deep Winter 0.0698 on its own regions): its gains
  // predate the generated apparel. Same range here.
  const apparel = VARIANTS.map((v) => edgeChange(v, 'apparel'));
  expect(Math.min(...apparel)).toBeGreaterThan(0.057);
  expect(Math.max(...apparel)).toBeLessThan(0.071);
});

test('near the line to another sub-season the palette blends toward it; at the center it does not', () => {
  // Soft Autumn just inside the line to Bright Spring (light side).
  const point = { warmCool: -0.25, lightDeep: -0.03 };
  expect(secondaryInfluence(point).variant).toBe('Bright Spring');
  const blended = shiftPalette('Soft Autumn', point).lips[0].hex;
  const shiftOnly = shiftColor(VARIANT_PALETTES['Soft Autumn'].lips[0].hex, offsetFromCenter('Soft Autumn', point), SHIFT_RATES.lips, VISIBILITY_GAIN['Soft Autumn'].lips);
  expect(blended).not.toBe(shiftOnly);
  const chroma = (hex: string) => hexToLch(hex).c;
  expect(chroma(blended)).toBeGreaterThan(chroma(shiftOnly)); // toward Bright Spring's clearer red
});

test('jewelry: the warmest metals first for a warmer reading, the coolest first for a cooler one', () => {
  const center = variantRegions()['Soft Autumn'].center;
  const warmth = (hex: string) => hexToLch(hex).c * Math.cos((Math.abs(hueGap(hexToLch(hex).h, 85)) * Math.PI) / 180);
  const warmer = shiftPalette('Soft Autumn', { ...center, warmCool: center.warmCool - 0.2 }).jewelry.map((c) => warmth(c.hex));
  const cooler = shiftPalette('Soft Autumn', { ...center, warmCool: center.warmCool + 0.2 }).jewelry.map((c) => warmth(c.hex));
  expect(warmer).toEqual([...warmer].sort((a, b) => b - a));
  expect(cooler).toEqual([...cooler].sort((a, b) => a - b));
});

test('generated apparel: 20 named slots, no name twice', () => {
  const apparel = shiftPalette('Light Summer', { warmCool: 0.25, lightDeep: 0.95 }).apparel;
  expect(apparel).toHaveLength(20);
  expect(new Set(apparel.map((c) => c.name)).size).toBe(20);
});
