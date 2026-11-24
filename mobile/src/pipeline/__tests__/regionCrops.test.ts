// Region crop confidence (3.15): a clean photo, then one factor at a time.
import type { IrisReading, ScleraReading } from '../eyes';
import type { Openness } from '../faceGeometry';
import type { LipReading } from '../lips';
import { regionCrops, type RegionCropInput } from '../regionCrops';
import type { FaceVisibility } from '../visibility';

const clean: RegionCropInput = {
  visibility: { mouth: 1, leftEye: 1, rightEye: 1 } as FaceVisibility,
  openness: { eyesOpenEnough: true } as Openness,
  lips: { redness: 0.1, pixelCount: 1000, cleanedPixelCount: 800 } as LipReading,
  sclera: { usable: true, pixelCount: 300 } as ScleraReading,
  iris: { usable: true, pixelCount: 300 } as IrisReading,
};
const crops = (changes: Partial<RegionCropInput>) => regionCrops({ ...clean, ...changes });
const lips = (changes: Partial<LipReading>) => crops({ lips: { ...clean.lips, ...changes } }).lips;

test('a clean photo: every crop 1', () => {
  expect(crops({})).toEqual({ lips: 1, sclera: 1, iris: 1 });
});

test('lips: blocked ×0.2, pale ×0.85, under half kept ×0.7, under 400 px ×0.7, mouth under 0.9 visible ×0.8', () => {
  expect(lips({ redness: 0.01 })).toBeCloseTo(0.2);
  expect(lips({ redness: 0.04 })).toBeCloseTo(0.85);
  expect(lips({ redness: 0.06 })).toBe(1);
  expect(lips({ cleanedPixelCount: 450 })).toBeCloseTo(0.7);
  expect(lips({ pixelCount: 500, cleanedPixelCount: 399 })).toBeCloseTo(0.7);
  expect(crops({ visibility: { ...clean.visibility, mouth: 0.85 } }).lips).toBeCloseTo(0.8);
  expect(lips({ redness: 0.01, pixelCount: 500, cleanedPixelCount: 200 })).toBeCloseTo(0.2 * 0.7 * 0.7);
});

test('eye whites: eyes closed 0, open but unusable ×0.3, under 60 px ×0.7, an eye under 0.9 visible ×0.8', () => {
  expect(crops({ openness: { eyesOpenEnough: false } as Openness, sclera: null }).sclera).toBe(0);
  expect(crops({ sclera: { usable: false, pixelCount: 0 } as ScleraReading }).sclera).toBeCloseTo(0.3);
  expect(crops({ sclera: { usable: true, pixelCount: 59 } as ScleraReading }).sclera).toBeCloseTo(0.7);
  expect(crops({ visibility: { ...clean.visibility, rightEye: 0.8 } }).sclera).toBeCloseTo(0.8);
});

test('iris: no reading 0, under 60 px ×0.7', () => {
  expect(crops({ iris: null }).iris).toBe(0);
  expect(crops({ iris: { usable: false, pixelCount: 500 } as IrisReading }).iris).toBe(0);
  expect(crops({ iris: { usable: true, pixelCount: 59 } as IrisReading }).iris).toBeCloseTo(0.7);
});
