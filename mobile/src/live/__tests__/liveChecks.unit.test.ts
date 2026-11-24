// B25: live checks carry the unshaded eye white, 0 when the eyes aren't open enough. The stages are replaced.
import type { SkImage } from '@shopify/react-native-skia';
import type { Models } from '../../pipeline/analyze';
import { unshadedEyeWhite } from '../../pipeline/eyes';
import { measureOpenness, type Openness } from '../../pipeline/faceGeometry';
import { findFace } from '../../pipeline/landmarks';
import { estimateVisibility, type FaceVisibility } from '../../pipeline/visibility';
import { photoFlags } from '../../pipeline/photoFlags';
import { liveCheck, liveMeasurements } from '../liveChecks';

jest.mock('../../pipeline/landmarks', () => ({ findFace: jest.fn() }));
jest.mock('../../pipeline/faceCrop', () => ({ cropFace: jest.fn(() => ({ landmarks: Array.from({ length: 478 }, (_, i) => ({ x: i, y: i, z: 0 })) })) }));
jest.mock('../../pipeline/lips', () => ({ lipsBlocked: jest.fn(() => false) }));
jest.mock('../../pipeline/visibility', () => ({ estimateVisibility: jest.fn() }));
jest.mock('../../pipeline/faceGeometry', () => ({ measureOpenness: jest.fn() }));
jest.mock('../../pipeline/eyes', () => ({
  eyeWhiteToSkin: jest.fn(() => 0.7),
  measureSclera: jest.fn(() => ({ usable: true, color: { r: 0.8, g: 0.8, b: 0.8 }, pixelCount: 500 })),
  unshadedEyeWhite: jest.fn(() => 24),
}));
jest.mock('../../pipeline/whiteBalance', () => ({ whiteBalance: jest.fn(() => ({ applied: true, source: 'sclera', illuminant: { r: 0.8, g: 0.8, b: 0.8 } })) }));
jest.mock('../../pipeline/lighting', () => ({ measureLighting: jest.fn(() => ({ sideLight: 0, backlight: 1, contrast: 1 })) }));
jest.mock('../../pipeline/photoFlags', () => ({ photoFlags: jest.fn(() => ({ colorCastZ: 0, warmLight: false })) }));
jest.mock('../../pipeline/quality', () => ({ measureFaceSize: jest.fn(() => ({ faceShare: 0.2 })) }));

const [models, image] = [{} as Models, { width: () => 480, height: () => 640 } as unknown as SkImage];

function frame(eyesOpenEnough: boolean) {
  jest.mocked(findFace).mockReturnValue({ ok: true, face: { score: 0.97 }, faceCount: 1, landmarks: [], presence: 1 } as unknown as ReturnType<typeof findFace>);
  jest.mocked(estimateVisibility).mockReturnValue({ faceHidden: false, inFrame: 1, frontFacing: 1, unobstructed: 1, leftEye: 1, rightEye: 1, mouth: 1, yawDegrees: 0, pitchDegrees: 0, highlightLightness: 60, skinColor: { r: 0.7, g: 0.5, b: 0.4 } } as FaceVisibility);
  jest.mocked(measureOpenness).mockReturnValue({ eyesOpenEnough, mouthOpen: false } as Openness);
}
beforeEach(() => jest.clearAllMocks());

test('eyes open: the measurement carries what unshadedEyeWhite found, measured on the crop and its landmarks', () => {
  frame(true);
  const result = liveMeasurements(models, image);
  expect(result).toMatchObject({ status: 'measured', unshadedEyeWhite: 24 });
  expect(unshadedEyeWhite).toHaveBeenCalledTimes(1);
  expect(jest.mocked(unshadedEyeWhite).mock.calls[0][1]).toHaveLength(478);
});

test('eyes not open enough: 0, and unshadedEyeWhite is not even run', () => {
  frame(false);
  expect(liveMeasurements(models, image)).toMatchObject({ status: 'measured', unshadedEyeWhite: 0 });
  expect(unshadedEyeWhite).not.toHaveBeenCalled();
});

test('liveCheck passes it through to the checked result, hints and confidence alongside', () => {
  frame(true);
  expect(liveCheck(models, image)).toEqual({ status: 'checked', hints: expect.any(Array), confidence: expect.any(Number), unshadedEyeWhite: 24, warmLight: false });
  frame(false);
  expect(liveCheck(models, image)).toMatchObject({ status: 'checked', unshadedEyeWhite: 0 });
});

test('no face and a hidden face carry no eye white', () => {
  jest.mocked(findFace).mockReturnValueOnce({ ok: false } as ReturnType<typeof findFace>);
  expect(liveCheck(models, image)).toEqual({ status: 'no-face' });
  frame(true);
  jest.mocked(estimateVisibility).mockReturnValue({ faceHidden: true, inFrame: 1, frontFacing: 1, unobstructed: 1 } as FaceVisibility);
  expect(liveCheck(models, image)).toEqual({ status: 'face-hidden', covered: false });
});

test('B26: warmLight comes from photoFlags on the white-balance light, and does not add a hint', () => {
  const flags = (warmLight: boolean) => ({ colorCastZ: 0, warmLight }) as unknown as ReturnType<typeof photoFlags>;
  frame(true);
  const baseline = liveCheck(models, image);
  jest.mocked(photoFlags).mockReturnValue(flags(true));
  const warm = liveCheck(models, image);
  expect(warm).toMatchObject({ status: 'checked', warmLight: true });
  expect(jest.mocked(photoFlags)).toHaveBeenLastCalledWith(null, { r: 0.8, g: 0.8, b: 0.8 });
  expect(warm).toMatchObject({ hints: (baseline as { hints: unknown }).hints, confidence: (baseline as { confidence: unknown }).confidence });
  jest.mocked(photoFlags).mockReturnValue(flags(false));
  expect(liveCheck(models, image)).toMatchObject({ warmLight: false });
});
