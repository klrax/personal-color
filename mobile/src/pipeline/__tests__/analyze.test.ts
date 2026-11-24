// The pipeline chain (analyze.ts): which stages run, on which image and landmarks, and where the chain
// stops. The stages are mocked here; each has its own tests, and the golden test (B9) runs the real
// chain on photos.
import type { SkImage } from '@shopify/react-native-skia';

import { analyzePhoto, type Models } from '../analyze';
import { pipelineConfig } from '../config';
import { measureDetail } from '../detail';
import { eyeWhiteToSkin, measureIris, measureSclera, type ScleraReading } from '../eyes';
import { cropFace, type FaceCrop } from '../faceCrop';
import { measureOpenness, type Openness } from '../faceGeometry';
import { findFace, type DetectedFace } from '../landmarks';
import { measureLighting } from '../lighting';
import { lightingCorrection, type LightingCorrection } from '../lightingCorrection';
import { lipsBlocked, measureLips, type LipReading } from '../lips';
import { photoFlags } from '../photoFlags';
import { lightReference, rawScores } from '../scores';
import { chartPoint } from '../chart';
import { classifySeason, secondaryVariant, type SeasonReading } from '../season';
import { measureFaceSize, measureLandmarkShift } from '../quality';
import { readingStability } from '../stability';
import { estimateVisibility, type FaceVisibility } from '../visibility';
import { whiteBalance, type WhiteBalance } from '../whiteBalance';

// Factories, so the real modules (and Skia behind landmarks.ts) never load.
jest.mock('../detail', () => ({ measureDetail: jest.fn() }));
jest.mock('../eyes', () => ({ eyeWhiteToSkin: jest.fn(), measureIris: jest.fn(), measureSclera: jest.fn() }));
jest.mock('../faceCrop', () => ({ cropFace: jest.fn() }));
jest.mock('../faceGeometry', () => ({ measureOpenness: jest.fn() }));
jest.mock('../landmarks', () => ({ findFace: jest.fn() }));
jest.mock('../lighting', () => ({ measureLighting: jest.fn() }));
jest.mock('../lightingCorrection', () => ({ lightingCorrection: jest.fn() }));
jest.mock('../lips', () => ({ lipsBlocked: jest.fn(), measureLips: jest.fn() }));
jest.mock('../photoFlags', () => ({ photoFlags: jest.fn() }));
jest.mock('../scores', () => ({ rawScores: jest.fn(), pigmentPercentile: jest.fn(), lightReference: jest.fn() }));
jest.mock('../chart', () => ({ chartPoint: jest.fn() }));
jest.mock('../season', () => ({ classifySeason: jest.fn(), secondaryVariant: jest.fn() }));
jest.mock('../stability', () => ({ readingStability: jest.fn() }));
jest.mock('../quality', () => ({ measureFaceSize: jest.fn(), measureLandmarkShift: jest.fn() }));
jest.mock('../visibility', () => ({ estimateVisibility: jest.fn() }));
jest.mock('../whiteBalance', () => ({ whiteBalance: jest.fn() }));

const models = { detector: {}, landmarker: {} } as Models;
const image = { width: () => 400, height: () => 300 } as unknown as SkImage;
const face: DetectedFace = { score: 0.9, box: { x0: 100, y0: 50, x1: 300, y1: 250 }, keypoints: [] };
const photoLandmarks = [{ x: 150, y: 120, z: -10 }];
const crop: FaceCrop = {
  pixels: new Uint8Array(4),
  width: 1,
  height: 1,
  region: { x: 50, y: 0, width: 300, height: 300 },
  scale: 0.5,
  landmarks: [{ x: 50, y: 60, z: -5 }],
};
const balanced = { pixels: new Uint8Array(4), width: 1, height: 1 };
const eyeWhite = { r: 0.8, g: 0.75, b: 0.7 };
const skin = { r: 0.75, g: 0.55, b: 0.45 };
const lipLab = { L: 50, a: 30, b: 10, C: 31.6, h: 18.4 };

// Each stage returns a marker; `options` choose the branches.
function stages(
  options: { found?: boolean; hidden?: boolean; eyesOpen?: boolean; scleraUsable?: boolean; eyeLight?: number } = {},
) {
  const { found = true, hidden = false, eyesOpen = true, scleraUsable = true, eyeLight = 0.7 } = options;
  jest.mocked(findFace).mockReturnValue(
    found ? { ok: true, face, faceCount: 1, landmarks: photoLandmarks, presence: 0.99 } : { ok: false, reason: 'no-face' },
  );
  jest.mocked(cropFace).mockReturnValue(crop);
  jest.mocked(lipsBlocked).mockReturnValue(true);
  jest.mocked(measureOpenness).mockReturnValue({ eyesOpenEnough: eyesOpen } as Openness);
  jest.mocked(estimateVisibility).mockReturnValue({ faceHidden: hidden, skinColor: skin, highlightLightness: 80 } as FaceVisibility);
  jest.mocked(eyeWhiteToSkin).mockReturnValue(eyeLight);
  jest.mocked(measureSclera).mockReturnValue({ usable: scleraUsable, color: scleraUsable ? eyeWhite : null, brightness: scleraUsable ? 0.33 : null } as ScleraReading);
  jest.mocked(whiteBalance).mockReturnValue({ applied: true, image: balanced, illuminant: eyeWhite } as WhiteBalance);
  jest.mocked(measureLips).mockReturnValue({ lab: lipLab } as LipReading);
  jest.mocked(lightingCorrection).mockReturnValue({ lipScale: 1.2 } as LightingCorrection);
  jest.mocked(lightReference).mockReturnValue(0.9);
}

// These tests cover the eye-whites reference; the skin reference has its own tests (analyze.unit.test.ts).
// Pinned, so a temporary `lightReferenceSource` in the config doesn't change what is checked.
let pinned: { restore: () => void };
beforeEach(() => {
  jest.clearAllMocks();
  pinned = jest.replaceProperty(pipelineConfig.scores as { lightReferenceSource: string }, 'lightReferenceSource', 'eye-whites');
});
afterEach(() => pinned.restore());

it('stops after detection when there is no face', () => {
  stages({ found: false });
  expect(analyzePhoto(models, image)).toEqual({ status: 'no-face' });
  expect(cropFace).not.toHaveBeenCalled();
});

it('stops after visibility when the face is hidden, keeping the face stages', () => {
  stages({ hidden: true });
  const result = analyzePhoto(models, image);
  expect(result).toMatchObject({ status: 'face-hidden', face, landmarks: photoLandmarks, crop, lipsBlocked: true });
  expect(estimateVisibility).toHaveBeenCalledWith(crop, true);
  for (const stage of [measureSclera, whiteBalance, measureLips, lightingCorrection, measureLandmarkShift]) {
    expect(stage).not.toHaveBeenCalled();
  }
});

it('runs each stage on the image and landmarks the spec gives it', () => {
  stages();
  const result = analyzePhoto(models, image);
  expect(result.status).toBe('analyzed');
  // Photo landmarks: openness and landmark shift.
  expect(measureOpenness).toHaveBeenCalledWith(photoLandmarks);
  expect(measureLandmarkShift).toHaveBeenCalledWith(models, image, face, photoLandmarks);
  expect(measureFaceSize).toHaveBeenCalledWith(face, 400, 300);
  // Raw crop.
  for (const stage of [lipsBlocked, measureSclera, lightingCorrection, measureLighting, measureDetail]) {
    expect(stage).toHaveBeenCalledWith(crop, crop.landmarks);
  }
  expect(whiteBalance).toHaveBeenCalledWith(crop, eyeWhite);
  // White-balanced crop, crop landmarks.
  expect(measureLips).toHaveBeenCalledWith(balanced, crop.landmarks);
  expect(measureIris).toHaveBeenCalledWith(balanced, crop.landmarks);
  // Reading stability: the raw crop for the shifted variants, the balanced one for the lip halves.
  expect(readingStability).toHaveBeenCalledWith({
    crop,
    balanced,
    eyesOpenEnough: true,
    skinColor: skin,
    highlightLightness: 80,
    lipScale: 1.2,
    reference: 0.9,
  });
});

it('skips the eye whites and the iris when the eyes are not open enough', () => {
  stages({ eyesOpen: false });
  expect(analyzePhoto(models, image)).toMatchObject({ status: 'analyzed', sclera: null });
  expect(measureSclera).not.toHaveBeenCalled();
  expect(measureIris).not.toHaveBeenCalled();
  expect(whiteBalance).toHaveBeenCalledWith(crop, null);
});

it('measures but does not use eye whites that are not usable', () => {
  stages({ scleraUsable: false });
  expect(analyzePhoto(models, image)).toMatchObject({ sclera: { usable: false } });
  expect(whiteBalance).toHaveBeenCalledWith(crop, null);
});

it('does not balance on eye whites in deep shadow, and records how lit they were', () => {
  stages({ eyeLight: 0.2 });
  expect(analyzePhoto(models, image)).toMatchObject({ status: 'analyzed', eyeWhiteToSkin: 0.2 });
  expect(eyeWhiteToSkin).toHaveBeenCalledWith(eyeWhite, skin);
  expect(whiteBalance).toHaveBeenCalledWith(crop, null);
});

it('flags from the white-balanced lips and the light of the white balance, or no light when none was found', () => {
  stages();
  analyzePhoto(models, image);
  expect(photoFlags).toHaveBeenCalledWith(lipLab, eyeWhite, skin);
  jest.mocked(whiteBalance).mockReturnValue({ applied: false, image: balanced } as WhiteBalance);
  analyzePhoto(models, image);
  expect(photoFlags).toHaveBeenLastCalledWith(lipLab, null, skin);
});

it('scores the white-balanced lips with the lighting correction lipScale', () => {
  stages();
  analyzePhoto(models, image);
  // Eye whites used: their brightness, no skin light.
  expect(lightReference).toHaveBeenCalledWith(0.33, null, 80);
  // Eye whites in shadow: the skin-highlight light the white balance found.
  stages({ eyeLight: 0.2 });
  analyzePhoto(models, image);
  expect(lightReference).toHaveBeenLastCalledWith(null, eyeWhite, 80);
  jest.mocked(lightReference).mockReturnValue(0.6);
  analyzePhoto(models, image);
  expect(rawScores).toHaveBeenLastCalledWith({ lab: lipLab }, 1.2, 0.6);
});

it('reads the season from the chart point of the scores, or none without scores', () => {
  stages();
  const scores = { warmCool: 0, lightDeep: 0, lightDeepWithoutLipScale: 0, pigment: 30 };
  const point = { warmCool: -0.5, lightDeep: 0.4 };
  jest.mocked(rawScores).mockReturnValue(scores);
  jest.mocked(chartPoint).mockReturnValue(point);
  jest.mocked(classifySeason).mockReturnValue({ season: 'Spring', variant: 'Warm Spring' } as SeasonReading);
  jest.mocked(secondaryVariant).mockReturnValue('Light Spring');
  expect(analyzePhoto(models, image)).toMatchObject({ reading: { point, season: 'Spring', variant: 'Warm Spring', secondaryVariant: 'Light Spring' } });
  expect(chartPoint).toHaveBeenCalledWith(scores);
  jest.mocked(rawScores).mockReturnValue(null);
  expect(analyzePhoto(models, image)).toMatchObject({ reading: null });
});
