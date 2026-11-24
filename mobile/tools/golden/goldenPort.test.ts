/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Golden test Part A (B9, spec section 8), port parity: each golden selfie's stages, run on the
// prototype's own full-resolution crop and landmarks and with the prototype's constants
// (prototypeConstants.ts), must give the prototype's exported values (A2) to float precision.
// Skipped when the local golden data is missing (CI).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { measureDetail } from '../../src/pipeline/detail';
import { measureIris, measureSclera } from '../../src/pipeline/eyes';
import { faceCropGeometry, toCropLandmarks } from '../../src/pipeline/faceCrop';
import { measureOpenness } from '../../src/pipeline/faceGeometry';
import type { Point3 } from '../../src/pipeline/landmarks';
import { measureLighting } from '../../src/pipeline/lighting';
import { lightingCorrection } from '../../src/pipeline/lightingCorrection';
import { lipsBlocked, measureLips } from '../../src/pipeline/lips';
import { photoFlags } from '../../src/pipeline/photoFlags';
import { chartPoint } from '../../src/pipeline/chart';
import { rawScores } from '../../src/pipeline/scores';
import { classifySeason } from '../../src/pipeline/season';
import { readRegion } from '../../src/pipeline/pixels';
import { measureFaceSize } from '../../src/pipeline/quality';
import { qualityMeasurements } from '../../src/pipeline/assess';
import { estimateVisibility } from '../../src/pipeline/visibility';
import { whiteBalance } from '../../src/pipeline/whiteBalance';
import { GOLDEN_JSON, loadImage } from '../photos';
import { golden, goldenPaths, haveGolden, type GoldenPhoto, type Rgb } from './goldenData';
import record from './record.json';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);
// The prototype's constants instead of the app's refit ones.
jest.mock('../../src/pipeline/config', () => {
  const { pipelineConfig } = jest.requireActual('../../src/pipeline/config');
  return { pipelineConfig: jest.requireActual('./prototypeConstants').prototypeConfig(pipelineConfig) };
});
jest.mock('../../src/pipeline/pigmentPopulation', () => ({
  PIGMENT_POPULATION: jest.requireActual('./prototypeConstants').PROTOTYPE_PIGMENT_POPULATION,
}));
jest.mock('../../src/pipeline/shadingPopulation', () => ({
  SHADING_POPULATION: jest.requireActual('./prototypeConstants').PROTOTYPE_SHADING_POPULATION,
}));

const VISIBILITY_KEYS = ['overall', 'inFrame', 'frontFacing', 'unobstructed', 'yawDegrees', 'pitchDegrees', 'leftEye', 'rightEye', 'mouth', 'highlightLightness'] as const;
const DETAIL_KEYS = ['eyesClipped', 'lipsClipped', 'lipsCrushed', 'sharpness', 'noise'] as const;
const LIGHTING_KEYS = ['sideLight', 'contrast', 'backlight'] as const;
// D5's confidence inputs (assess.ts) where the stages feeding them are compared above. Not
// `scleraPixels`: the prototype counted its loose eye-white region there (e.g. 1844 vs the tight
// region's 818 on big-smile), hence the white-balance anchors' B9 refit.
const QUALITY_KEYS = ['framing', 'eyeRegion', 'mouthRegion', 'poseDegrees', 'usedEyeWhites', 'eyeWhiteBalanceDisagreement', 'regionSclera', 'directionalShare', 'correctionSize', 'correctionClamped'] as const;
const QUALITY_COLOR_KEYS = ['regionLips', 'regionIris'] as const;
const FLOAT_TOLERANCE = 1e-9; // the observed gaps are ≤ 4.4e-16 (float order in sums)

// Stages 3.3–3.11 and 3.15 as `analyzePhoto` chains them, but on the prototype's crop (golden
// faceCrop, full resolution) and landmarks, so only the port is under test. Values the app defines
// differently on purpose are left out:
// - eye / mouth openness: the prototype rotated the image and detected again (spec 3.3);
// - lip color and iris color with the skin-highlight light: the prototype's fallback also scaled
//   brightness (spec 3.8); their pixel counts are still compared;
// - landmark shift (needs the models: Part B), the loose eye-white region and the legacy white
//   balance (not ported), makeup / overexposure / cast (B11), confidence (B19).
function portValues(photo: GoldenPhoto, path: string): Record<string, [unknown, unknown]> {
  const image = loadImage(path);
  const keypoints: Point3[] = photo.landmarks.keypoints.map(([x, y, z]) => ({ x, y, z }));
  const region = photo.faceCrop;
  const landmarks = toCropLandmarks(keypoints, region, 1);
  const crop = { pixels: readRegion(image, region, 1), width: region.width, height: region.height, region, scale: 1, landmarks };
  const geometry = faceCropGeometry(keypoints, image.width(), image.height());
  const { box } = photo.landmarks;
  // The prototype's box; it exported no detector score (confidence, which reads it, isn't compared).
  const face = { score: 1, keypoints: [], box: { x0: box.x, y0: box.y, x1: box.x + box.width, y1: box.y + box.height } };
  const faceSize = measureFaceSize(face, image.width(), image.height());
  image.dispose();

  const openness = measureOpenness(keypoints);
  const blocked = lipsBlocked(crop, landmarks);
  const visibility = estimateVisibility(crop, blocked);
  const sclera = openness.eyesOpenEnough ? measureSclera(crop, landmarks) : null;
  const balanced = whiteBalance(crop, sclera?.usable ? sclera.color : null);
  const lips = measureLips(balanced.image, landmarks);
  const iris = openness.eyesOpenEnough ? measureIris(balanced.image, landmarks) : null;
  const correction = lightingCorrection(crop, landmarks);
  const scores = rawScores(lips, correction.lipScale, 1); // Part A runs the prototype's absolute lip L*
  const point = scores && chartPoint(scores);
  const reading = point && classifySeason(point);
  const lighting = measureLighting(crop, landmarks);
  const detail = measureDetail(crop, landmarks);
  const m = photo.quality.measurements;
  const flags = photoFlags(lips.lab, balanced.applied ? balanced.illuminant : null);
  const quality = qualityMeasurements({
    face,
    faceCount: 1,
    openness,
    lipsBlocked: blocked,
    visibility,
    sclera,
    eyeWhiteToSkin: null,
    whiteBalance: balanced,
    lips,
    iris,
    lightingCorrection: correction,
    flags,
    stability: null, // not comparable: the prototype's variants used its legacy white balance
    faceSize,
    lighting,
    detail,
    landmarkShift: null,
  });
  const tight = photo.eyeWhites.tightRegion;
  const exactColors = balanced.source === 'sclera';

  return {
    faceCrop: [geometry.region, region],
    rollDegrees: [openness.rollDegrees, photo.headRoll.rollDegrees],
    eyesOpenEnough: [openness.eyesOpenEnough, photo.eyeWhites.eyesOpenEnough],
    lipsBlocked: [blocked, m.lipsBlocked],
    ...Object.fromEntries(VISIBILITY_KEYS.map((key) => [`visibility.${key}`, [visibility[key], photo.visibility[key]]])),
    scleraPixels: [sclera?.pixelCount ?? 0, tight?.pixelCount ?? 0],
    scleraShare: [sclera?.visibleShare ?? 0, tight?.visiblePixelRatio ?? 0],
    scleraUsable: [sclera?.usable ?? false, m.scleraUsable],
    ...(sclera?.usable && tight ? { scleraColor: [sclera.color, tight.color] } : {}),
    illuminantSource: [balanced.source, photo.whiteBalance.illuminantSource],
    illuminant: [balanced.applied ? scale255(balanced.illuminant) : null, photo.whiteBalance.applied ? photo.whiteBalance.illuminantColor : null],
    colorCastZ: [photoFlags(null, balanced.applied ? balanced.illuminant : null).colorCastZ, m.colorCastZ],
    lipPixels: [lips.pixelCount, photo.lips.rawPixelCount],
    lipCleanedPixels: [lips.cleanedPixelCount, photo.lips.cleanedPixelCount],
    irisUsable: [iris?.usable ?? false, photo.iris.usable],
    ...(exactColors
      ? {
          lipL: [lips.lab?.L, photo.lips.coreLabL],
          lipC: [lips.lab?.C, photo.lips.coreLabC],
          lipRedness: [lips.redness, photo.lips.rednessDelta],
          warmCool: [scores?.warmCool, photo.scores.raw.warmCool],
          lightDeep: [scores?.lightDeep, photo.scores.raw.lightDeep],
          lightDeepWithoutLipScale: [scores?.lightDeepWithoutLipScale, photo.scores.rawLightDeepWithoutLipScale],
          pigment: [scores?.pigment, photo.scores.raw.pigment],
          chartPoint: [point, photo.scores.chartPoint],
          season: [reading?.season, photo.scores.season],
          variant: [reading?.variant, photo.scores.variant],
          irisColor: [iris?.color ?? null, photo.iris.usable ? photo.iris.color : null],
          irisPixels: [iris?.pixelCount ?? 0, photo.iris.pixelCount],
        }
      : {}),
    lipScale: [correction.lipScale, photo.lightingCorrection?.lipScale],
    irisScale: [correction.irisScale, photo.lightingCorrection?.irisScale],
    directIrisScale: [correction.directIrisScale, photo.lightingCorrection?.directIrisScale],
    ...Object.fromEntries(LIGHTING_KEYS.map((key) => [key, [lighting[key], m[key]]])),
    ...Object.fromEntries(DETAIL_KEYS.map((key) => [key, [detail[key], m[key]]])),
    ...Object.fromEntries(QUALITY_KEYS.map((key) => [`quality.${key}`, [quality[key], m[key]]])),
    ...(exactColors ? Object.fromEntries(QUALITY_COLOR_KEYS.map((key) => [`quality.${key}`, [quality[key], m[key]]])) : {}),
    faceShare: [faceSize.faceShare, m.faceShare],
    faceWidthPx: [faceSize.faceWidthPx, m.faceWidthPx],
  };
}

const scale255 = ({ r, g, b }: Rgb): Rgb => ({ r: r * 255, g: g * 255, b: b * 255 });

// Equal, or numbers within FLOAT_TOLERANCE (also inside objects such as colors and rectangles).
function sameValue(app: unknown, prototype: unknown): boolean {
  if (typeof app === 'number' && typeof prototype === 'number') return Math.abs(app - prototype) <= FLOAT_TOLERANCE;
  if (app && prototype && typeof app === 'object' && typeof prototype === 'object') {
    const keys = Object.keys(prototype);
    const [a, p] = [app as Record<string, unknown>, prototype as Record<string, unknown>];
    return keys.length === Object.keys(a).length && keys.every((key) => sameValue(a[key], p[key]));
  }
  return app === prototype;
}

(haveGolden ? describe : describe.skip)('golden Part A, port parity', () => {
  it('uses the recorded export', () => {
    expect(createHash('sha256').update(readFileSync(GOLDEN_JSON)).digest('hex')).toBe(record.goldenJsonSha256);
  });

  // face-covered has no stage values past visibility (rejected `face-hidden` before them).
  const analyzed = golden.filter((photo) => photo.lightingCorrection);

  it.each(analyzed.map((photo) => [photo.file, photo] as const))('%s', (file, photo) => {
    const values = portValues(photo, goldenPaths.get(file) as string);
    const different = Object.entries(values).filter(([, [app, prototype]]) => !sameValue(app, prototype));
    expect(different).toEqual([]); // [name, [app, prototype]] for each value that differs
  });
});
