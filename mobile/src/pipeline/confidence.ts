// Section 4 (pipeline spec): confidence (0–100) and hints from a photo's quality measurements. Each
// sub-metric scores 0…1; a stage is the product of its sub-metrics; confidence = 100 × the weighted
// mean of the stages. A pure function of the measurements, so anchors can be retuned offline without
// re-running the photo. Confidence measures how trustworthy the photo and processing are, never how
// close a reading is to a season line. Ported from the prototype's score-stages.ts.
import { pipelineConfig } from './config';

const config = pipelineConfig.confidence;
const anchors = config.anchors;
const fixed = config.fixedScores;

// null = not measured for this photo (skipped, as in the prototype).
export type QualityMeasurements = {
  // Raw photo
  highlightLightness: number;
  noise: number;
  colorCastZ: number | null; // null when the white balance found no light
  framing: number; // inFrame × frontFacing
  detectorScore: number; // the face detector's score: drops when something covers the face (B13)
  eyeRegion: number; // min(leftEye, rightEye) visibility
  eyesOpenEnough: boolean;
  scleraUsable: boolean;
  mouthRegion: number;
  lipsBlocked: boolean;
  poseDegrees: number; // max(|yaw|, |pitch|)
  sideLight: number | null;
  backlight: number | null;
  contrast: number | null;
  cameraPhoto: boolean; // camera photo vs screenshot: picks the face-share line (B14)
  faceShare: number;
  faceWidthPx: number;
  eyesClipped: number;
  lipsClipped: number;
  lipsCrushed: number;
  sharpness: number;
  lipMakeup: boolean;
  // Region detection
  regionLips: number;
  regionSclera: number;
  regionIris: number;
  landmarkShift: number | null;
  // White balance
  usedEyeWhites: boolean;
  scleraPixels: number;
  eyeWhiteBalanceDisagreement: number | null;
  eyeWhiteToSkin: number | null; // eye-white / skin brightness (3.7)
  // Lighting adjustment
  directionalShare: number | null;
  correctionSize: number;
  correctionClamped: boolean;
  // Reading stability (null until B20 measures it)
  stabilityWarmCool: number | null;
  stabilityLightDeep: number | null;
  // Info only (notes, no effect on confidence)
  mouthOpen: boolean;
  multipleFaces: boolean;
  warmLight: boolean; // B26: warm indoor light (photoFlags)
};

export type StageName = keyof typeof config.stageWeights;

export type HintCode =
  | 'low-light'
  | 'color-cast'
  | 'face-partly-hidden'
  | 'face-covered'
  | 'eyes-not-visible'
  | 'lips-not-visible'
  | 'head-turned'
  | 'side-light'
  | 'backlit'
  | 'harsh-light'
  | 'face-too-small'
  | 'eye-glare'
  | 'feature-detail'
  | 'blur'
  | 'noise'
  | 'mixed-lighting'
  | 'eyes-in-shadow'
  | 'lip-makeup'
  | 'landmarks-unstable'
  | 'directional-light'
  | 'unstable-reading'
  | 'teeth-visible'
  | 'multiple-faces'
  | 'warm-light'
  | 'generic';

// App copy, ported verbatim from the prototype (multiple-faces: spec section 4, review 2026-10-12).
export const HINT_MESSAGES: Record<HintCode, string> = {
  'low-light': 'This photo is quite dark. Bright, natural light, like facing a window, gives the most reliable reading.',
  'color-cast': 'Colored light is tinting your face. Natural daylight gives a truer reading.',
  'face-partly-hidden': 'Part of your face is out of frame or turned away. Keep your whole face in view, facing the camera.',
  'face-covered': 'Something is covering part of your face. Move your hand, hair or anything else away from your face.',
  'eyes-not-visible':
    "We couldn't see your eyes clearly, so the lighting correction is less accurate. Look at the camera with your eyes open, without sunglasses.",
  'lips-not-visible': "Your lips aren't fully visible. Make sure nothing covers your mouth.",
  'head-turned': 'Your head is turned away from the camera. Face the camera straight on.',
  'side-light': 'Light is coming from one side of your face. Turn to face the light for an even reading.',
  backlit: "There's bright light behind you, which darkens your face. Turn around to face the light.",
  'harsh-light': 'The light is very strong and direct. Softer light, like a window without direct sun, gives a truer reading.',
  'face-too-small': 'Hold the phone a little closer so your face fills more of the frame.',
  'eye-glare': 'Bright reflections are covering your eyes. Tilt your glasses or take them off, or move away from the lamp.',
  'feature-detail': 'Your eyes or lips are too dark or too bright to read clearly. Even, bright light helps.',
  blur: 'This photo is a little blurry. Hold the phone still and let it focus on your face.',
  noise: 'This photo is grainy, which happens in dim light. Find brighter light.',
  'mixed-lighting': 'Your face is lit by two different kinds of light. Use one light source, ideally a window.',
  'eyes-in-shadow': 'Your eyes are in shadow, which tints the color reading. Face a window or a light at eye level.',
  'lip-makeup':
    'It looks like you might be wearing lip color, which will affect your results. Bare lips give the most accurate reading.',
  'landmarks-unstable': "We couldn't lock onto your features precisely. Face the camera straight on and hold still.",
  'directional-light':
    'The light on your face is very directional. Soft light from in front, like a window, gives a more reliable reading.',
  'unstable-reading':
    'Small differences in this photo change the reading a lot. A sharper, evenly lit photo facing the camera will be more reliable.',
  'teeth-visible': 'Mouth open (teeth visible). The lower-lip sample excludes teeth.',
  'multiple-faces': 'Only one face should be in the selfie. We analyzed the largest one.',
  // B26 (user, Nov 10): lamp light reads people deeper than daylight; white balance can't undo it.
  'warm-light':
    'Taken in warm indoor light. Lamps can make you read deeper than daylight. For the most reliable result, take your selfie by a window.',
  generic: 'Something in this photo makes the reading less certain. Try another photo in bright, natural light, facing the camera.',
};

export type SubScore = { stage: StageName; code: HintCode; score: number };

export type ConfidenceResult = {
  confidence: number; // 0–100
  lowConfidence: boolean; // reject: confidence below rejectBelow
  stages: Record<StageName, number>;
  hints: HintCode[]; // at most maxHints, costliest first
  notes: HintCode[]; // info only: teeth-visible, multiple-faces, warm-light
  subScores: SubScore[]; // below 1, lowest first (diagnostics)
};

// 1 at `good`, 0 at `bad`, straight line between, clamped; works in either direction.
export function ramp(value: number, anchor: { good: number; bad: number }): number {
  return Math.min(1, Math.max(0, (value - anchor.bad) / (anchor.good - anchor.bad)));
}

// Screenshots show the face smaller than camera photos do, so they keep their own, lower line (B14).
const faceShareLine = (m: QualityMeasurements) => (m.cameraPhoto ? anchors.faceShareCamera : anchors.faceShare);

const sub = (stage: StageName, code: HintCode, score: number): SubScore => ({ stage, code, score });
const isPresent = <T>(value: T | null): value is T => value !== null;

function rawPhotoScores(m: QualityMeasurements): SubScore[] {
  const raw = (code: HintCode, score: number) => sub('rawPhoto', code, score);
  return [
    raw('low-light', ramp(m.highlightLightness, anchors.highlightLightness)),
    raw('noise', ramp(m.noise, anchors.noise)),
    m.colorCastZ === null ? null : raw('color-cast', ramp(m.colorCastZ, anchors.colorCastZ)),
    raw('face-partly-hidden', ramp(m.framing, anchors.framing)),
    raw('face-covered', ramp(m.detectorScore, anchors.detectorScore)),
    raw(
      'eyes-not-visible',
      m.eyesOpenEnough && m.scleraUsable ? ramp(m.eyeRegion, anchors.eyeRegion) : fixed.eyesClosedOrUnusable,
    ),
    raw('lips-not-visible', m.lipsBlocked ? fixed.lipsBlocked : ramp(m.mouthRegion, anchors.mouthRegion)),
    raw('head-turned', ramp(m.poseDegrees, anchors.poseDegrees)),
    m.sideLight === null ? null : raw('side-light', ramp(Math.abs(m.sideLight), anchors.sideLight)),
    m.backlight === null ? null : raw('backlit', ramp(m.backlight, anchors.backlight)),
    m.contrast === null ? null : raw('harsh-light', ramp(m.contrast, anchors.contrast)),
    raw('face-too-small', Math.min(ramp(m.faceShare, faceShareLine(m)), ramp(m.faceWidthPx, anchors.faceWidthPx))),
    raw('eye-glare', ramp(m.eyesClipped, anchors.eyesClipped)),
    raw('feature-detail', Math.min(ramp(m.lipsClipped, anchors.lipsClipped), ramp(m.lipsCrushed, anchors.lipsCrushed))),
    raw('blur', ramp(m.sharpness, anchors.sharpness)),
    m.lipMakeup && !m.lipsBlocked ? raw('lip-makeup', fixed.lipMakeup) : null,
  ].filter(isPresent);
}

// Region detection is a weighted mean of the region crops (× landmark stability), not a product;
// the per-crop scores are recorded for hints only.
const { regionWeights } = config;
const regionMean = (m: QualityMeasurements) =>
  regionWeights.lips * m.regionLips + regionWeights.sclera * m.regionSclera + regionWeights.iris * m.regionIris;
const landmarkShiftScore = (m: QualityMeasurements) =>
  m.landmarkShift === null ? 1 : ramp(m.landmarkShift, anchors.landmarkShift);

function laterStageScores(m: QualityMeasurements): SubScore[] {
  const eyeRegions =
    (regionWeights.sclera * m.regionSclera + regionWeights.iris * m.regionIris) /
    (regionWeights.sclera + regionWeights.iris);
  // Eye whites too dark to use (3.7): the skin-highlight fallback's score, with the shadow hint.
  const shadowed =
    !m.usedEyeWhites && m.eyeWhiteToSkin !== null && m.eyeWhiteToSkin < pipelineConfig.regions.sclera.minEyeWhiteToSkin;
  return [
    sub('regionDetection', 'lips-not-visible', m.regionLips),
    sub('regionDetection', 'eyes-not-visible', eyeRegions),
    m.landmarkShift === null ? null : sub('regionDetection', 'landmarks-unstable', landmarkShiftScore(m)),
    sub(
      'whiteBalance',
      shadowed ? 'eyes-in-shadow' : 'eyes-not-visible',
      m.usedEyeWhites ? ramp(m.scleraPixels, anchors.scleraPixels) : fixed.skinHighlightFallback,
    ),
    m.usedEyeWhites && m.eyeWhiteToSkin !== null
      ? sub('whiteBalance', 'eyes-in-shadow', ramp(m.eyeWhiteToSkin, anchors.eyeWhiteToSkin))
      : null,
    m.eyeWhiteBalanceDisagreement === null
      ? null
      : sub('whiteBalance', 'mixed-lighting', ramp(m.eyeWhiteBalanceDisagreement, anchors.eyeWhiteBalanceDisagreement)),
    m.directionalShare === null
      ? null
      : sub('lightingAdjustment', 'directional-light', ramp(m.directionalShare, anchors.directionalShare)),
    sub(
      'lightingAdjustment',
      'directional-light',
      m.correctionClamped ? fixed.correctionClamped : ramp(m.correctionSize, anchors.correctionSize),
    ),
    m.stabilityWarmCool === null || m.stabilityLightDeep === null
      ? null
      : sub('readingStability', 'unstable-reading', ramp(Math.max(m.stabilityWarmCool, m.stabilityLightDeep), anchors.stabilitySpread)),
  ].filter(isPresent);
}

// A directional-light hint gives the same advice as these, so it's dropped when one of them is low.
const SAME_ADVICE: Partial<Record<HintCode, HintCode[]>> = {
  'directional-light': ['side-light', 'harsh-light', 'backlit'],
};

// Sub-metrics below hintBelow, costliest first (stage weight × shortfall), one per code.
function pickHints(subScores: SubScore[], confidence: number): HintCode[] {
  const cost = (s: SubScore) => config.stageWeights[s.stage] * (1 - s.score);
  const low = subScores.filter((s) => s.score < config.hintBelow).sort((x, y) => cost(y) - cost(x));
  const lowCodes = new Set(low.map((s) => s.code));
  const hints: HintCode[] = [];
  for (const s of low) {
    if (hints.length === config.maxHints) break;
    const sameAdviceShown = SAME_ADVICE[s.code]?.some((code) => lowCodes.has(code)) ?? false;
    if (!hints.includes(s.code) && !sameAdviceShown) hints.push(s.code);
  }
  if (hints.length === 0 && confidence < config.genericHintBelow) hints.push('generic');
  return hints;
}

export function scoreConfidence(m: QualityMeasurements): ConfidenceResult {
  const subScores = [...rawPhotoScores(m), ...laterStageScores(m)];
  const names = Object.keys(config.stageWeights) as StageName[];
  const product = (stage: StageName) =>
    subScores.filter((s) => s.stage === stage).reduce((total, s) => total * s.score, 1);
  const stages = Object.fromEntries(names.map((stage) => [stage, product(stage)])) as Record<StageName, number>;
  stages.regionDetection = regionMean(m) * landmarkShiftScore(m);

  const totalWeight = names.reduce((total, stage) => total + config.stageWeights[stage], 0);
  const weighted = names.reduce((total, stage) => total + config.stageWeights[stage] * stages[stage], 0);
  const confidence = Math.round((100 * weighted) / totalWeight);
  const possibleNotes: (HintCode | null)[] = [
    m.mouthOpen ? 'teeth-visible' : null,
    m.multipleFaces ? 'multiple-faces' : null,
    m.warmLight ? 'warm-light' : null,
  ];
  const notes = possibleNotes.filter(isPresent);
  return {
    confidence,
    lowConfidence: confidence < config.rejectBelow,
    stages,
    hints: pickHints(subScores, confidence),
    notes,
    subScores: subScores.filter((s) => s.score < 1).sort((x, y) => x.score - y.score),
  };
}
