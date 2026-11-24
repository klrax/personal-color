// E2: what a live frame doesn't measure never raises a hint; face width in pixels doesn't count live;
// the no-face and face-hidden statuses (stages replaced).
import type { SkImage } from '@shopify/react-native-skia';
import type { Models } from '../../pipeline/analyze';
import { scoreConfidence, type QualityMeasurements } from '../../pipeline/confidence';
import { findFace } from '../../pipeline/landmarks';
import { estimateVisibility } from '../../pipeline/visibility';
import { liveCheck, NOT_MEASURED_LIVE } from '../liveChecks';

jest.mock('../../pipeline/landmarks', () => ({ findFace: jest.fn(() => ({ ok: false, reason: 'no-face' })) }));
jest.mock('../../pipeline/faceCrop', () => ({ cropFace: jest.fn(() => ({ landmarks: [] })) }));
jest.mock('../../pipeline/lips', () => ({ lipsBlocked: jest.fn(() => false) }));
jest.mock('../../pipeline/visibility', () => ({ estimateVisibility: jest.fn(() => ({ faceHidden: true })) }));

// The measurements a live frame does make, all fine (as confidence.test.ts's perfect photo). Typed so
// that, with NOT_MEASURED_LIVE, every QualityMeasurements field is covered: a new field fails here.
const measuredFine = {
  highlightLightness: 60,
  colorCastZ: 0,
  framing: 1,
  detectorScore: 0.97,
  eyeRegion: 1,
  eyesOpenEnough: true,
  scleraUsable: true,
  mouthRegion: 1,
  lipsBlocked: false,
  poseDegrees: 5,
  sideLight: 0,
  backlight: 1,
  contrast: 1,
  cameraPhoto: true,
  faceShare: 0.2,
  usedEyeWhites: true,
  scleraPixels: 500,
  eyeWhiteToSkin: 0.74,
  mouthOpen: false,
  multipleFaces: false,
  warmLight: false,
} satisfies Omit<QualityMeasurements, keyof typeof NOT_MEASURED_LIVE>;
const live = (changes: Partial<QualityMeasurements> = {}) => scoreConfidence({ ...measuredFine, ...NOT_MEASURED_LIVE, ...changes });

test('the values filled in for what a live frame does not measure all score 1', () => {
  expect(live()).toMatchObject({ confidence: 100, hints: [], subScores: [] });
});

test('"too small" live goes by face share on the camera line, not pixel width', () => {
  // small-face.HEIC's share: (0.104 − 0.04) / 0.08 = 0.8 → hint; any pixel width passes.
  expect(live({ faceShare: 0.104 }).hints).toEqual(['face-too-small']);
});

test('a covered face lowers the detector score: "face covered" live too (B13)', () => {
  expect(live({ detectorScore: 0.76 }).hints).toEqual(['face-covered']);
});

test('a face hidden by a cover (the skin share lowest) says so; one past the frame edge does not', () => {
  const found = { ok: true, face: { score: 0.75 }, faceCount: 1, landmarks: [], presence: 1 } as unknown as ReturnType<typeof findFace>;
  const hidden = (inFrame: number, unobstructed: number) => ({ faceHidden: true, inFrame, frontFacing: 0.98, unobstructed }) as unknown as ReturnType<typeof estimateVisibility>;
  const [models, image] = [{} as Models, {} as SkImage];
  jest.mocked(findFace).mockReturnValueOnce(found).mockReturnValueOnce(found);
  jest.mocked(estimateVisibility).mockReturnValueOnce(hidden(1, 0.63)).mockReturnValueOnce(hidden(0.6, 1));
  expect(liveCheck(models, image)).toEqual({ status: 'face-hidden', covered: true });
  expect(liveCheck(models, image)).toEqual({ status: 'face-hidden', covered: false });
});

test('no face found, or a hidden face, stop before any checks', () => {
  const [models, image] = [{} as Models, {} as SkImage];
  expect(liveCheck(models, image)).toEqual({ status: 'no-face' });
  jest.mocked(findFace).mockReturnValueOnce({ ok: true, face: {}, faceCount: 1, landmarks: [], presence: 1 } as unknown as ReturnType<typeof findFace>);
  expect(liveCheck(models, image)).toEqual({ status: 'face-hidden', covered: false });
  expect(estimateVisibility).toHaveBeenCalledTimes(3);
});
