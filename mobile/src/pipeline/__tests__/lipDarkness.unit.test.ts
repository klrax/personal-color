// B12: lip darkness z, the new either-rule lipMakeup flag, and the skin handling in photoFlags.
import { type Lab, rgbToLab } from '../color';
import { pipelineConfig } from '../config';
import { lipDarknessZ, photoFlags } from '../photoFlags';
import { balanceColor } from '../whiteBalance';

const settings = pipelineConfig.photoFlags;
const { skinMean, gapMean, slope, median, sigma } = settings.lipDarkness;
const minZ = settings.lipDarknessMinZ;

const lip = (L: number, C = 10): Lab => ({ L, a: C, b: 0, C, h: 0 }); // C = 10 is far below the chroma line
const CHROMA_LINE = settings.lipChroma.median + settings.lipMakeupMinZ * 1.4826 * settings.lipChroma.mad;
const skin = { r: 0.8, g: 0.6, b: 0.5 };
const skinLRaw = rgbToLab(skin.r, skin.g, skin.b).L;
// The lip L* that gives exactly `z` on a skin of lightness `skinL`.
const lipLAt = (z: number, skinL: number) => skinL - (gapMean + slope * (skinL - skinMean)) - median - z * sigma;

test('configured constants and line', () => {
  expect(settings.lipDarkness).toEqual({ skinMean: 67.5019, gapMean: 12.9822, slope: 0.30676, median: 0.6829, sigma: 5.8798 });
  expect(minZ).toBe(1.75);
});

describe('lipDarknessZ', () => {
  test('is (gap - (gapMean + slope * (skinL - skinMean)) - median) / sigma', () => {
    expect(lipDarknessZ(50, 70)).toBeCloseTo((20 - (12.9822 + 0.30676 * 2.4981) - 0.6829) / 5.8798, 10);
  });
  test('is 0 for the typical lip at the skin mean: gap = gapMean + median', () => {
    expect(lipDarknessZ(skinMean - gapMean - median, skinMean)).toBeCloseTo(0, 12);
  });
  test('each sigma of extra darkness adds exactly 1', () => {
    expect(lipDarknessZ(40 - sigma, 70) - lipDarknessZ(40, 70)).toBeCloseTo(1, 12);
  });
  test('the same gap reads lower on lighter skin (slope > 0), higher on deeper skin', () => {
    const gap = 20;
    const deep = lipDarknessZ(50 - gap, 50);
    const mid = lipDarknessZ(70 - gap, 70);
    const light = lipDarknessZ(90 - gap, 90);
    expect(deep).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(light);
    expect(mid - light).toBeCloseTo((slope * 20) / sigma, 10);
  });
});

describe('photoFlags lipMakeup, either rule', () => {
  const noLight = null;
  test('darkness exactly at 1.75 flags, just under does not (chroma rule off)', () => {
    const at = lipLAt(minZ, skinLRaw);
    const justDark = photoFlags(lip(at - 1e-6), noLight, skin);
    expect(justDark.lipDarknessZ).toBeGreaterThanOrEqual(minZ);
    expect(justDark.lipMakeup).toBe(true);
    const justLight = photoFlags(lip(at + 1e-6), noLight, skin);
    expect(justLight.lipDarknessZ).toBeLessThan(minZ);
    expect(justLight.lipMakeup).toBe(false);
  });
  test('1e-9 L* points either side of the line (z within 2e-10 of 1.75)', () => {
    const at = lipLAt(minZ, skinLRaw);
    expect(photoFlags(lip(at), noLight, skin).lipDarknessZ).toBeCloseTo(minZ, 9);
    expect(photoFlags(lip(at - 1e-9), noLight, skin).lipMakeup).toBe(true);
    expect(photoFlags(lip(at + 1e-9), noLight, skin).lipMakeup).toBe(false);
  });
  test('well under the line, nothing flags', () => {
    expect(photoFlags(lip(lipLAt(0, skinLRaw)), noLight, skin).lipMakeup).toBe(false);
  });
  test('chroma rule alone flags (dark rule off, lips as light as the skin)', () => {
    const f = photoFlags(lip(skinLRaw, CHROMA_LINE + 0.01), noLight, skin);
    expect(f.lipDarknessZ as number).toBeLessThan(minZ);
    expect(f.lipMakeup).toBe(true);
  });
  test('darkness rule alone flags (chroma below its line)', () => {
    const f = photoFlags(lip(lipLAt(3, skinLRaw)), noLight, skin);
    expect(f.lipChromaZ as number).toBeLessThan(settings.lipMakeupMinZ);
    expect(f.lipMakeup).toBe(true);
  });
  test('both rules together flag', () => {
    expect(photoFlags(lip(lipLAt(3, skinLRaw), CHROMA_LINE + 1), noLight, skin).lipMakeup).toBe(true);
  });
  test('neither rule: no flag', () => {
    expect(photoFlags(lip(skinLRaw, CHROMA_LINE - 0.5), noLight, skin).lipMakeup).toBe(false);
  });
  test('chroma line unchanged: just under does not flag, at it flags (no skin)', () => {
    expect(photoFlags(lip(50, CHROMA_LINE + 1e-6), null).lipMakeup).toBe(true);
    expect(photoFlags(lip(50, CHROMA_LINE - 1e-6), null).lipMakeup).toBe(false);
  });
});

describe('null inputs', () => {
  test('no skin: lipDarknessZ null, dark lips do not flag by darkness', () => {
    const f = photoFlags(lip(5), null, null);
    expect(f.lipDarknessZ).toBeNull();
    expect(f.lipMakeup).toBe(false);
    expect(photoFlags(lip(5), null).lipDarknessZ).toBeNull(); // third argument defaults to null
  });
  test('no skin but a light: still null', () => {
    expect(photoFlags(lip(5), { r: 0.9, g: 0.8, b: 0.7 }).lipDarknessZ).toBeNull();
  });
  test('no lip: lipDarknessZ and lipChromaZ null, no makeup flag, even with skin', () => {
    const f = photoFlags(null, null, skin);
    expect(f.lipDarknessZ).toBeNull();
    expect(f.lipChromaZ).toBeNull();
    expect(f.lipMakeup).toBe(false);
  });
  test('no lip and no skin: other fields unaffected', () => {
    expect(photoFlags(null, null)).toMatchObject({ lipDarknessZ: null, lipMakeup: false, colorCastZ: null, warmLight: false });
  });
});

describe('skin white balance', () => {
  const light = { r: 0.9, g: 0.6, b: 0.3 };
  const balanced = balanceColor(skin, light);
  const skinLBalanced = rgbToLab(balanced.r, balanced.g, balanced.b).L;
  const lipL = 45;

  test('light null: skin is used raw', () => {
    expect(photoFlags(lip(lipL), null, skin).lipDarknessZ).toBeCloseTo(lipDarknessZ(lipL, skinLRaw), 12);
  });
  test('light given: skin is white-balanced before its L*', () => {
    expect(Math.abs(skinLBalanced - skinLRaw)).toBeGreaterThan(2); // the light matters for this fixture
    expect(photoFlags(lip(lipL), light, skin).lipDarknessZ).toBeCloseTo(lipDarknessZ(lipL, skinLBalanced), 12);
  });
  test('light changes the z compared with raw skin', () => {
    expect(photoFlags(lip(lipL), light, skin).lipDarknessZ).not.toBeCloseTo(photoFlags(lip(lipL), null, skin).lipDarknessZ as number, 3);
  });
  test('neutral light leaves the skin as is', () => {
    expect(photoFlags(lip(lipL), { r: 0.6, g: 0.6, b: 0.6 }, skin).lipDarknessZ).toBeCloseTo(lipDarknessZ(lipL, skinLRaw), 9);
  });
  test('the flag follows the balanced skin: lip dark enough only against the balanced skin flags', () => {
    const lipHere = lipLAt(minZ, skinLBalanced) - 0.01;
    expect(photoFlags(lip(lipHere), light, skin).lipMakeup).toBe(true);
    expect(photoFlags(lip(lipHere), null, skin).lipMakeup).toBe(skinLRaw - lipHere - (gapMean + slope * (skinLRaw - skinMean)) - median >= minZ * sigma);
  });
});
