// B25: which light reference analyzePhoto hands to the scores, under each setting of
// `scores.lightReferenceSource` (set here, never read from the config's current value). The stages are
// replaced as in analyze.test.ts; skinReference is the real one.
import type { SkImage } from '@shopify/react-native-skia';
import { analyzePhoto, type Models } from '../analyze';
import { srgbToLinear } from '../color';
import { pipelineConfig } from '../config';
import { eyeWhiteToSkin, measureIris, measureSclera, type ScleraReading } from '../eyes';
import { cropFace, type FaceCrop } from '../faceCrop';
import { measureOpenness, type Openness } from '../faceGeometry';
import { findFace } from '../landmarks';
import { lightingCorrection, type LightingCorrection } from '../lightingCorrection';
import { lipsBlocked, measureLips, type LipReading } from '../lips';
import { lightReference, rawScores, skinReference } from '../scores';
import { readingStability } from '../stability';
import { estimateVisibility, type FaceVisibility } from '../visibility';
import { skinHighlight, whiteBalance, type WhiteBalance } from '../whiteBalance';

jest.mock('../detail', () => ({ measureDetail: jest.fn() }));
jest.mock('../eyes', () => ({ eyeWhiteToSkin: jest.fn(), measureIris: jest.fn(), measureSclera: jest.fn() }));
jest.mock('../faceCrop', () => ({ cropFace: jest.fn() }));
jest.mock('../faceGeometry', () => ({ measureOpenness: jest.fn() }));
jest.mock('../landmarks', () => ({ findFace: jest.fn() }));
jest.mock('../lighting', () => ({ measureLighting: jest.fn() }));
jest.mock('../lightingCorrection', () => ({ lightingCorrection: jest.fn() }));
jest.mock('../lips', () => ({ lipsBlocked: jest.fn(), measureLips: jest.fn() }));
jest.mock('../photoFlags', () => ({ photoFlags: jest.fn() }));
jest.mock('../scores', () => ({
  rawScores: jest.fn(),
  pigmentPercentile: jest.fn(),
  lightReference: jest.fn(),
  skinReference: jest.fn(jest.requireActual('../scores').skinReference),
}));
jest.mock('../chart', () => ({ chartPoint: jest.fn() }));
jest.mock('../season', () => ({ classifySeason: jest.fn(), secondaryVariant: jest.fn() }));
jest.mock('../stability', () => ({ readingStability: jest.fn() }));
jest.mock('../quality', () => ({ measureFaceSize: jest.fn(), measureLandmarkShift: jest.fn() }));
jest.mock('../visibility', () => ({ estimateVisibility: jest.fn() }));
jest.mock('../whiteBalance', () => ({ whiteBalance: jest.fn(), skinHighlight: jest.fn() }));

const models = {} as Models;
const image = { width: () => 400, height: () => 300 } as unknown as SkImage;
const crop = { pixels: new Uint8Array(4), width: 1, height: 1, region: { x: 0, y: 0, width: 1, height: 1 }, scale: 1, landmarks: [{ x: 1, y: 1, z: 0 }] } as FaceCrop;
const eyeWhite = { r: 0.8, g: 0.75, b: 0.7 };
const highlight = { r: 0.9, g: 0.7, b: 0.5 };

function stages(options: { highlightFound?: boolean } = {}) {
  const { highlightFound = true } = options;
  jest.mocked(findFace).mockReturnValue({ ok: true, face: {}, faceCount: 1, landmarks: [], presence: 1 } as unknown as ReturnType<typeof findFace>);
  jest.mocked(cropFace).mockReturnValue(crop);
  jest.mocked(lipsBlocked).mockReturnValue(false);
  jest.mocked(measureOpenness).mockReturnValue({ eyesOpenEnough: true } as Openness);
  jest.mocked(estimateVisibility).mockReturnValue({ faceHidden: false, skinColor: { r: 0.7, g: 0.5, b: 0.4 }, highlightLightness: 80 } as FaceVisibility);
  jest.mocked(eyeWhiteToSkin).mockReturnValue(0.7);
  jest.mocked(measureSclera).mockReturnValue({ usable: true, color: eyeWhite, brightness: 0.33 } as ScleraReading);
  jest.mocked(whiteBalance).mockReturnValue({ applied: true, image: crop, illuminant: eyeWhite, source: 'sclera' } as WhiteBalance);
  jest.mocked(skinHighlight).mockReturnValue((highlightFound ? { hasHighlight: true, illuminant: highlight } : { hasHighlight: false, reason: 'too-faint' }) as ReturnType<typeof skinHighlight>);
  jest.mocked(measureLips).mockReturnValue({ lab: { L: 50 } } as LipReading);
  jest.mocked(lightingCorrection).mockReturnValue({ lipScale: 1.2 } as LightingCorrection);
  jest.mocked(lightReference).mockReturnValue(0.9);
}

let pinned: { restore: () => void };
const source = (value: 'eye-whites' | 'skin') => {
  pinned = jest.replaceProperty(pipelineConfig.scores as { lightReferenceSource: string }, 'lightReferenceSource', value);
};
beforeEach(() => jest.clearAllMocks());
afterEach(() => pinned.restore());

describe("'skin'", () => {
  test('the reference is the crop\'s skin highlight light, through skinReference; the eye-white reference is not used', () => {
    source('skin');
    stages();
    analyzePhoto(models, image);
    expect(skinHighlight).toHaveBeenCalledWith(crop);
    expect(skinReference).toHaveBeenCalledWith(highlight, 80);
    expect(lightReference).not.toHaveBeenCalled();
    const want = (srgbToLinear(0.9) + srgbToLinear(0.7) + srgbToLinear(0.5)) / 3;
    expect(rawScores).toHaveBeenCalledWith({ lab: { L: 50 } }, 1.2, expect.closeTo(want, 10));
    expect(readingStability).toHaveBeenCalledWith(expect.objectContaining({ reference: expect.closeTo(want, 10) }));
  });

  test('no skin highlight: the face highlight L* (80) stands in', () => {
    source('skin');
    stages({ highlightFound: false });
    analyzePhoto(models, image);
    expect(skinReference).toHaveBeenCalledWith(null, 80);
    expect(rawScores).toHaveBeenCalledWith(expect.anything(), 1.2, expect.closeTo((96 / 116) ** 3, 10));
  });

  test('the eye whites still set the white balance', () => {
    source('skin');
    stages();
    analyzePhoto(models, image);
    expect(whiteBalance).toHaveBeenCalledWith(crop, eyeWhite);
  });

  test('closed eyes make no difference to the reference', () => {
    source('skin');
    stages();
    jest.mocked(measureOpenness).mockReturnValue({ eyesOpenEnough: false } as Openness);
    analyzePhoto(models, image);
    expect(skinReference).toHaveBeenCalledWith(highlight, 80);
  });
});

describe("'eye-whites'", () => {
  test('exactly as before: lightReference with the eye whites\' brightness; no skin highlight is measured', () => {
    source('eye-whites');
    stages();
    analyzePhoto(models, image);
    expect(lightReference).toHaveBeenCalledWith(0.33, null, 80);
    expect(skinReference).not.toHaveBeenCalled();
    expect(skinHighlight).not.toHaveBeenCalled();
    expect(rawScores).toHaveBeenCalledWith({ lab: { L: 50 } }, 1.2, 0.9);
  });
});
