// The photo pipeline in order (spec section 3): from a decoded photo to the corrected colors and the
// raw-photo measurements, stages 3.2–3.11 and 3.15. Each stage's own result is kept, so the golden
// test and the refit (B9) read every stage; scoring (3.12–3.14, B7/B8) and confidence (section 4)
// build on it.
import type { SkImage } from '@shopify/react-native-skia';

import { pipelineConfig } from './config';
import { measureDetail, type PhotoDetail } from './detail';
import { eyeWhiteToSkin, measureIris, measureSclera, type IrisReading, type ScleraReading } from './eyes';
import { cropFace, type FaceCrop } from './faceCrop';
import { measureOpenness, type Openness } from './faceGeometry';
import { findFace, type DetectedFace, type Model, type Point3 } from './landmarks';
import { measureLighting, type LightingConditions } from './lighting';
import { lightingCorrection, type LightingCorrection } from './lightingCorrection';
import { lipsBlocked, measureLips, type LipReading } from './lips';
import { photoFlags, type PhotoFlags } from './photoFlags';
import { lightReference, pigmentPercentile, rawScores, skinReference, type RawScores } from './scores';
import { classifySeason, secondaryVariant, type SeasonReading, type SeasonVariant } from './season';
import { chartPoint, type ChartPoint } from './chart';
import { measureFaceSize, measureLandmarkShift, type FaceSize } from './quality';
import { readingStability, type ReadingStability } from './stability';
import { estimateVisibility, type FaceVisibility } from './visibility';
import { skinHighlight, whiteBalance, type WhiteBalance } from './whiteBalance';

export type Models = { detector: Model; landmarker: Model };

// 3.2–3.6: the face, and everything up to the first reject (face-hidden).
export type FaceStages = {
  face: DetectedFace;
  faceCount: number;
  presence: number;
  landmarks: Point3[]; // photo pixels
  openness: Openness; // 3.3 + 3.6, on the leveled landmarks
  crop: FaceCrop; // 3.4, raw: the stages marked "raw crop" read it before white balance
  lipsBlocked: boolean;
  visibility: FaceVisibility; // 3.5
};

export type ColorStages = {
  sclera: ScleraReading | null; // 3.7, raw crop; null when the eyes aren't open enough (3.6 gate)
  eyeWhiteToSkin: number | null; // 3.7: eye-white / skin brightness; null without both colors
  whiteBalance: WhiteBalance; // 3.8: the eye whites if usable and lit, else a skin highlight
  lips: LipReading; // 3.9, white-balanced crop
  iris: IrisReading | null; // 3.10, white-balanced crop; null when the eyes aren't open enough
  lightingCorrection: LightingCorrection; // 3.11, raw crop
  scores: RawScores | null; // 3.12: null without a lip reading
  pigmentPercentile: number | null; // 3.13's input: rank of the lip pigment in the population
  reading: (SeasonReading & { point: ChartPoint; secondaryVariant: SeasonVariant }) | null; // 3.13–3.14; null without scores
  stability: ReadingStability | null; // 3.15: null without a lip reading
  flags: PhotoFlags; // 3.15: lip makeup (white-balanced lips), color cast (the white balance's light)
};

// The 3.15 measurements made here; the others come from the stages above or later items.
export type PhotoMeasurements = {
  faceSize: FaceSize;
  lighting: LightingConditions; // raw crop
  detail: PhotoDetail; // raw crop
  landmarkShift: number | null;
};

export type PhotoAnalysis =
  | { status: 'no-face' }
  | ({ status: 'face-hidden' } & FaceStages)
  | ({ status: 'analyzed' } & FaceStages & ColorStages & PhotoMeasurements);

// B25: the skin highlight's light, for the skin reference (null without a highlight).
function skinLightOf(image: FaceCrop) {
  const highlight = skinHighlight(image);
  return highlight.hasHighlight ? highlight.illuminant : null;
}

export function analyzePhoto(models: Models, image: SkImage): PhotoAnalysis {
  const found = findFace(models, image);
  if (!found.ok) return { status: 'no-face' };
  const crop = cropFace(image, found.landmarks);
  const blocked = lipsBlocked(crop, crop.landmarks);
  const face: FaceStages = {
    face: found.face,
    faceCount: found.faceCount,
    presence: found.presence,
    landmarks: found.landmarks,
    openness: measureOpenness(found.landmarks),
    crop,
    lipsBlocked: blocked,
    visibility: estimateVisibility(crop, blocked),
  };
  if (face.visibility.faceHidden) return { status: 'face-hidden', ...face };

  const sclera = face.openness.eyesOpenEnough ? measureSclera(crop, crop.landmarks) : null;
  const skin = face.visibility.skinColor;
  const eyeLight = sclera?.color && skin ? eyeWhiteToSkin(sclera.color, skin) : null;
  // Eye whites in deep shadow read the skin's bounce light: skin-highlight fallback instead.
  const lit = eyeLight === null || eyeLight >= pipelineConfig.regions.sclera.minEyeWhiteToSkin;
  const eyeWhites = sclera?.usable && lit ? sclera : null;
  const balanced = whiteBalance(crop, eyeWhites?.color ?? null);
  const lips = measureLips(balanced.image, crop.landmarks);
  const correction = lightingCorrection(crop, crop.landmarks);
  const reference = pipelineConfig.scores.lightReferenceSource === 'skin'
    ? skinReference(skinLightOf(crop), face.visibility.highlightLightness)
    : lightReference(
      eyeWhites?.brightness ?? null,
      !eyeWhites && balanced.applied ? balanced.illuminant : null,
      face.visibility.highlightLightness,
    );
  const scores = rawScores(lips, correction.lipScale, reference);
  const point = scores && chartPoint(scores);
  return {
    status: 'analyzed',
    ...face,
    sclera,
    eyeWhiteToSkin: eyeLight,
    whiteBalance: balanced,
    lips,
    iris: face.openness.eyesOpenEnough ? measureIris(balanced.image, crop.landmarks) : null,
    lightingCorrection: correction,
    scores,
    pigmentPercentile: scores && pigmentPercentile(scores.pigment),
    reading: point && { point, ...classifySeason(point), secondaryVariant: secondaryVariant(point) },
    stability: readingStability({
      crop,
      balanced: balanced.image,
      eyesOpenEnough: face.openness.eyesOpenEnough,
      skinColor: skin,
      highlightLightness: face.visibility.highlightLightness,
      lipScale: correction.lipScale,
      reference,
    }),
    flags: photoFlags(lips.lab, balanced.applied ? balanced.illuminant : null, skin),
    faceSize: measureFaceSize(found.face, image.width(), image.height()),
    lighting: measureLighting(crop, crop.landmarks),
    detail: measureDetail(crop, crop.landmarks),
    landmarkShift: measureLandmarkShift(models, image, found.face, found.landmarks),
  };
}
