// E2: the live checks on one upright camera frame (liveFrame.ts), scored by the photo's own confidence
// code (spec section 4), so "no hint live" means the photo shouldn't get that hint either. The early
// stages run as in analyzePhoto (analyze.ts); what a ~480 px frame can't measure (blur, noise, glare,
// lip clipping, the lip / iris crops, landmark shift, the lighting adjustment, stability) is filled
// with a value that scores 1, so only the live checks can raise a hint.
import type { SkImage } from '@shopify/react-native-skia';
import type { Models } from '../pipeline/analyze';
import { scoreConfidence, type HintCode, type QualityMeasurements } from '../pipeline/confidence';
import { pipelineConfig } from '../pipeline/config';
import { eyeWhiteToSkin, measureSclera, unshadedEyeWhite } from '../pipeline/eyes';
import { cropFace } from '../pipeline/faceCrop';
import { measureOpenness } from '../pipeline/faceGeometry';
import { findFace } from '../pipeline/landmarks';
import { measureLighting } from '../pipeline/lighting';
import { lipsBlocked } from '../pipeline/lips';
import { photoFlags } from '../pipeline/photoFlags';
import { measureFaceSize } from '../pipeline/quality';
import { estimateVisibility } from '../pipeline/visibility';
import { whiteBalance } from '../pipeline/whiteBalance';

export type LiveCheck =
  | { status: 'no-face' }
  | FaceHidden
  | { status: 'checked'; hints: HintCode[]; confidence: number; unshadedEyeWhite: number; warmLight: boolean };
// `unshadedEyeWhite` (B25): 0 when the eyes aren't open enough. `warmLight` (B26): a note, never a hint.
export type LiveMeasurements = { status: 'no-face' } | FaceHidden | { status: 'measured'; measured: QualityMeasurements; unshadedEyeWhite: number };
// covered: the skin check hid the face (a hand or arm over it), not the frame edge or a turned head.
type FaceHidden = { status: 'face-hidden'; covered: boolean };

// What a live frame doesn't measure: each value scores 1 in confidence.ts, or null skips it.
// Face width in pixels is left out too: a 480 px frame's face is always narrower than a photo's,
// so only the face share speaks for "too small" live (as the prototype's live guidance).
export const NOT_MEASURED_LIVE = {
  noise: 0,
  eyesClipped: 0,
  lipsClipped: 0,
  lipsCrushed: 0,
  sharpness: 1,
  lipMakeup: false,
  faceWidthPx: Number.MAX_SAFE_INTEGER,
  regionLips: 1,
  regionSclera: 1,
  regionIris: 1,
  landmarkShift: null,
  directionalShare: null,
  correctionSize: 0,
  correctionClamped: false,
  stabilityWarmCool: null,
  stabilityLightDeep: null,
  // Mixed light (eye whites vs skin highlight) is left out live (user, Nov 3): at 480 px it agreed
  // with the photo on only 56% of 287 photos (5 false alarms of 14; reports/live-1). The photo keeps it.
  eyeWhiteBalanceDisagreement: null,
} satisfies Partial<QualityMeasurements>;

// Eye-white pixel counts scale with the face's size in the crop; the photo's crop is scaled to
// faceCrop.faceWidthPx (600) wide, the live crop isn't enlarged, so its count is scaled up to match.
function photoScaleScleraPixels(count: number, cropLandmarks: readonly { x: number; y: number }[]): number {
  const [a, b] = [cropLandmarks[234], cropLandmarks[454]];
  const faceWidth = Math.hypot(b.x - a.x, b.y - a.y);
  return count * (pipelineConfig.faceCrop.faceWidthPx / Math.min(faceWidth, pipelineConfig.faceCrop.faceWidthPx)) ** 2;
}

// The live frame's measurements, as a photo's (the agreement tool, E3, compares them directly).
export function liveMeasurements(models: Models, image: SkImage): LiveMeasurements {
  const found = findFace(models, image);
  if (!found.ok) return { status: 'no-face' };
  const crop = cropFace(image, found.landmarks);
  const blocked = lipsBlocked(crop, crop.landmarks);
  const visibility = estimateVisibility(crop, blocked);
  // B13 (iPhone): an arm across the face is rejected here (skin share ~0.63), before face-covered.
  const covered = visibility.unobstructed < Math.min(visibility.inFrame, visibility.frontFacing);
  if (visibility.faceHidden) return { status: 'face-hidden', covered };
  const openness = measureOpenness(found.landmarks);

  // Eye whites and the light, picked as analyzePhoto picks them (3.7–3.8).
  const sclera = openness.eyesOpenEnough ? measureSclera(crop, crop.landmarks) : null;
  const skin = visibility.skinColor;
  const eyeLight = sclera?.color && skin ? eyeWhiteToSkin(sclera.color, skin) : null;
  const lit = eyeLight === null || eyeLight >= pipelineConfig.regions.sclera.minEyeWhiteToSkin;
  const balanced = whiteBalance(crop, sclera?.usable && lit ? sclera.color : null);
  const lighting = measureLighting(crop, crop.landmarks);
  const flags = photoFlags(null, balanced.applied ? balanced.illuminant : null);
  const faceSize = measureFaceSize(found.face, image.width(), image.height());

  const measured: QualityMeasurements = {
    ...NOT_MEASURED_LIVE,
    highlightLightness: visibility.highlightLightness,
    colorCastZ: flags.colorCastZ,
    framing: visibility.inFrame * visibility.frontFacing,
    detectorScore: found.face.score,
    eyeRegion: Math.min(visibility.leftEye, visibility.rightEye),
    eyesOpenEnough: openness.eyesOpenEnough,
    scleraUsable: sclera?.usable ?? false,
    mouthRegion: visibility.mouth,
    lipsBlocked: blocked,
    poseDegrees: Math.max(Math.abs(visibility.yawDegrees), Math.abs(visibility.pitchDegrees)),
    sideLight: lighting.sideLight,
    backlight: lighting.backlight,
    contrast: lighting.contrast,
    cameraPhoto: true, // the in-app camera: B14's face-share line
    faceShare: faceSize.faceShare,
    usedEyeWhites: balanced.source !== 'skin-highlight',
    scleraPixels: photoScaleScleraPixels(sclera?.pixelCount ?? 0, crop.landmarks),
    eyeWhiteToSkin: eyeLight,
    mouthOpen: openness.mouthOpen,
    multipleFaces: found.faceCount > 1,
    warmLight: flags.warmLight,
  };
  const unshaded = openness.eyesOpenEnough ? unshadedEyeWhite(crop, crop.landmarks) : 0;
  return { status: 'measured', measured, unshadedEyeWhite: unshaded };
}

export function liveCheck(models: Models, image: SkImage): LiveCheck {
  const live = liveMeasurements(models, image);
  if (live.status !== 'measured') return live;
  const result = scoreConfidence(live.measured);
  // `generic` (many small shortfalls) has no action to show live.
  return {
    status: 'checked',
    hints: result.hints.filter((hint) => hint !== 'generic'),
    confidence: result.confidence,
    unshadedEyeWhite: live.unshadedEyeWhite,
    warmLight: live.measured.warmLight,
  };
}
