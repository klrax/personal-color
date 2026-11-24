// The photo's outcome (spec section 1): rejected `no-face` / `face-hidden` from the stages,
// `low-confidence` below 55, else accepted with the reading, confidence and hints (section 4). The
// measurements are mapped as the prototype's buildQualityMeasurements (lib/pipeline/
// assess-photo-quality.ts).
import type { PhotoAnalysis } from './analyze';
import { scoreConfidence, type ConfidenceResult, type HintCode, type QualityMeasurements } from './confidence';
import { regionCrops } from './regionCrops';

type Analyzed = Extract<PhotoAnalysis, { status: 'analyzed' }>;

export type QualityInput = Pick<
  Analyzed,
  | 'face'
  | 'faceCount'
  | 'openness'
  | 'lipsBlocked'
  | 'visibility'
  | 'sclera'
  | 'eyeWhiteToSkin'
  | 'whiteBalance'
  | 'lips'
  | 'iris'
  | 'lightingCorrection'
  | 'flags'
  | 'stability'
  | 'faceSize'
  | 'lighting'
  | 'detail'
  | 'landmarkShift'
>;

// Which face-share line applies (B14). The default is the screenshot line: the prototype's only one,
// so golden comparisons stay like for like. The phone always says which kind it has.
export type PhotoKind = { cameraPhoto: boolean };
const SCREENSHOT: PhotoKind = { cameraPhoto: false };

export function qualityMeasurements(a: QualityInput, kind: PhotoKind = SCREENSHOT): QualityMeasurements {
  const v = a.visibility;
  const regions = regionCrops(a);
  const { lipScale, irisScale, clamped, light } = a.lightingCorrection;
  return {
    highlightLightness: v.highlightLightness,
    noise: a.detail.noise,
    colorCastZ: a.flags.colorCastZ,
    framing: v.inFrame * v.frontFacing,
    detectorScore: a.face.score,
    eyeRegion: Math.min(v.leftEye, v.rightEye),
    eyesOpenEnough: a.openness.eyesOpenEnough,
    scleraUsable: a.sclera?.usable ?? false,
    mouthRegion: v.mouth,
    lipsBlocked: a.lipsBlocked,
    poseDegrees: Math.max(Math.abs(v.yawDegrees), Math.abs(v.pitchDegrees)),
    sideLight: a.lighting.sideLight,
    backlight: a.lighting.backlight,
    contrast: a.lighting.contrast,
    cameraPhoto: kind.cameraPhoto,
    faceShare: a.faceSize.faceShare,
    faceWidthPx: a.faceSize.faceWidthPx,
    eyesClipped: a.detail.eyesClipped,
    lipsClipped: a.detail.lipsClipped,
    lipsCrushed: a.detail.lipsCrushed,
    sharpness: a.detail.sharpness,
    lipMakeup: a.flags.lipMakeup,
    regionLips: regions.lips,
    regionSclera: regions.sclera,
    regionIris: regions.iris,
    landmarkShift: a.landmarkShift,
    usedEyeWhites: a.whiteBalance.source !== 'skin-highlight',
    scleraPixels: a.sclera?.pixelCount ?? 0,
    eyeWhiteBalanceDisagreement: a.sclera?.disagreement ?? null,
    eyeWhiteToSkin: a.eyeWhiteToSkin,
    directionalShare: light?.directionalShare ?? null,
    correctionSize: Math.abs(Math.log(lipScale)) + Math.abs(Math.log(irisScale)),
    correctionClamped: clamped,
    stabilityWarmCool: a.stability?.warmCool ?? null,
    stabilityLightDeep: a.stability?.lightDeep ?? null,
    mouthOpen: a.openness.mouthOpen,
    multipleFaces: a.faceCount > 1,
    warmLight: a.flags.warmLight,
  };
}

export type PhotoOutcome =
  | { status: 'rejected'; reason: 'no-face' | 'face-hidden' }
  | { status: 'rejected'; reason: 'low-confidence'; confidence: ConfidenceResult }
  | {
      status: 'accepted';
      reading: NonNullable<Analyzed['reading']>;
      confidence: number;
      hints: HintCode[];
      notes: HintCode[];
    };

export function assessPhoto(analysis: PhotoAnalysis, kind: PhotoKind = SCREENSHOT): PhotoOutcome {
  if (analysis.status !== 'analyzed') return { status: 'rejected', reason: analysis.status };
  const confidence = scoreConfidence(qualityMeasurements(analysis, kind));
  // No lip reading leaves no season to show: rejected as low-confidence too (not in the spec's
  // outcomes, which assume a lip reading past face-hidden).
  if (confidence.lowConfidence || !analysis.reading) return { status: 'rejected', reason: 'low-confidence', confidence };
  return {
    status: 'accepted',
    reading: analysis.reading,
    confidence: confidence.confidence,
    hints: confidence.hints,
    notes: confidence.notes,
  };
}
