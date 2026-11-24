// 3.15 region crop confidence (prototype lib/pipeline/assess-region-crops.ts): how trustworthy the
// lip, eye-white and iris crops are, 0–1, as the product of the factors that apply.
import { pipelineConfig } from './config';
import type { IrisReading, ScleraReading } from './eyes';
import type { Openness } from './faceGeometry';
import type { LipReading } from './lips';
import type { FaceVisibility } from './visibility';

export type RegionCrops = { lips: number; sclera: number; iris: number };

export type RegionCropInput = {
  visibility: FaceVisibility;
  openness: Openness;
  lips: LipReading;
  sclera: ScleraReading | null; // null when the eyes aren't open enough
  iris: IrisReading | null;
};

const product = (factors: [applies: boolean, factor: number][]) =>
  factors.reduce((total, [applies, factor]) => (applies ? total * factor : total), 1);

export function regionCrops({ visibility, openness, lips, sclera, iris }: RegionCropInput): RegionCrops {
  const settings = pipelineConfig.regionConfidence;
  const { blockedBelowRedness } = pipelineConfig.regions.lips;
  const kept = lips.pixelCount > 0 ? lips.cleanedPixelCount / lips.pixelCount : 0;
  const scleraUsable = sclera?.usable ?? false;
  const irisUsable = iris?.usable ?? false;
  return {
    lips: product([
      [lips.redness < blockedBelowRedness, 0.2],
      [lips.redness >= blockedBelowRedness && lips.redness < settings.lips.paleBelowRedness, 0.85],
      [kept < settings.lips.minKeptRatio, 0.7],
      [lips.cleanedPixelCount < settings.lips.minPixels, 0.7],
      [visibility.mouth < settings.visibleBelow, 0.8],
    ]),
    sclera: product([
      [!openness.eyesOpenEnough, 0],
      [openness.eyesOpenEnough && !scleraUsable, 0.3],
      [scleraUsable && (sclera?.pixelCount ?? 0) < settings.sclera.minPixels, 0.7],
      [Math.min(visibility.leftEye, visibility.rightEye) < settings.visibleBelow, 0.8],
    ]),
    iris: product([
      [!irisUsable, 0],
      [irisUsable && (iris?.pixelCount ?? 0) < settings.iris.minPixels, 0.7],
    ]),
  };
}
