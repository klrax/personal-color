// B26: warm light is a note only: it never changes confidence, hints, stages or sub-scores.
import { HINT_MESSAGES, scoreConfidence, type QualityMeasurements } from '../confidence';
import { qualityMeasurements } from '../assess';

const base: QualityMeasurements = {
  highlightLightness: 60, noise: 0.01, colorCastZ: 0, framing: 1, detectorScore: 0.97, eyeRegion: 1,
  eyesOpenEnough: true, scleraUsable: true, mouthRegion: 1, lipsBlocked: false, poseDegrees: 5, sideLight: 0,
  backlight: 1, contrast: 1, cameraPhoto: false, faceShare: 0.2, faceWidthPx: 600, eyesClipped: 0, lipsClipped: 0,
  lipsCrushed: 0, sharpness: 0.6, lipMakeup: false, regionLips: 1, regionSclera: 1, regionIris: 1, landmarkShift: 0,
  usedEyeWhites: true, scleraPixels: 500, eyeWhiteBalanceDisagreement: 0, eyeWhiteToSkin: 0.74, directionalShare: 0.3,
  correctionSize: 0.2, correctionClamped: false, stabilityWarmCool: 0.2, stabilityLightDeep: 0.2, mouthOpen: false,
  multipleFaces: false, warmLight: false,
};
const score = (changes: Partial<QualityMeasurements>) => scoreConfidence({ ...base, ...changes });

test('warm light adds the "warm-light" note and nothing else', () => {
  const warm = score({ warmLight: true });
  expect(warm.notes).toEqual(['warm-light']);
  expect(warm.hints).toEqual([]);
  expect(score({}).notes).toEqual([]);
});

test('confidence, lowConfidence, stages and sub-scores are identical with warm light on or off', () => {
  for (const changes of [{}, { highlightLightness: 30 }, { colorCastZ: 6, sideLight: 0.5 }, { mouthOpen: true }]) {
    const off = score({ ...changes, warmLight: false });
    const on = score({ ...changes, warmLight: true });
    expect(on.confidence).toBe(off.confidence);
    expect(on.lowConfidence).toBe(off.lowConfidence);
    expect(on.stages).toEqual(off.stages);
    expect(on.subScores).toEqual(off.subScores);
    expect(on.hints).toEqual(off.hints);
    expect(on.hints).not.toContain('warm-light');
  }
});

test('a low-confidence photo with warm light still gets only its real hints, never "warm-light"', () => {
  const result = score({ highlightLightness: 20, warmLight: true });
  expect(result.hints.length).toBeGreaterThan(0);
  expect(result.hints).not.toContain('warm-light');
  expect(result.notes).toContain('warm-light');
});

test('notes keep their order: teeth-visible, multiple-faces, warm-light', () => {
  expect(score({ mouthOpen: true, multipleFaces: true, warmLight: true }).notes).toEqual(['teeth-visible', 'multiple-faces', 'warm-light']);
  expect(score({ multipleFaces: true, warmLight: true }).notes).toEqual(['multiple-faces', 'warm-light']);
  expect(score({ mouthOpen: true, warmLight: true }).notes).toEqual(['teeth-visible', 'warm-light']);
  expect(score({ mouthOpen: true, multipleFaces: true }).notes).toEqual(['teeth-visible', 'multiple-faces']);
});

test('the warm-light message exists and mentions warm light and a window', () => {
  expect(HINT_MESSAGES['warm-light']).toMatch(/warm/i);
  expect(HINT_MESSAGES['warm-light']).toMatch(/window/i);
});

test('assess.qualityMeasurements passes the flags warmLight through, true and false', () => {
  const analysis = (warmLight: boolean) =>
    ({
      status: 'analyzed', face: { score: 0.96 }, faceCount: 1, openness: { eyesOpenEnough: true, mouthOpen: false }, lipsBlocked: false,
      visibility: { inFrame: 1, frontFacing: 1, leftEye: 1, rightEye: 1, mouth: 1, yawDegrees: 0, pitchDegrees: 0, highlightLightness: 60 },
      sclera: { usable: true, pixelCount: 500, disagreement: 0 }, eyeWhiteToSkin: 0.74, whiteBalance: { source: 'sclera' },
      lips: { redness: 0.1, pixelCount: 1000, cleanedPixelCount: 800 }, iris: { usable: true, pixelCount: 300 },
      lightingCorrection: { lipScale: 1, irisScale: 1, clamped: false, light: { directionalShare: 0.4 } },
      flags: { colorCastZ: 0, lipMakeup: false, warmLight }, faceSize: { faceShare: 0.2, faceWidthPx: 900 },
      lighting: { sideLight: 0, backlight: 1, contrast: 1 }, detail: { noise: 0.01, eyesClipped: 0, lipsClipped: 0, lipsCrushed: 0, sharpness: 0.6 },
      landmarkShift: 0, stability: null, reading: {},
    }) as unknown as Parameters<typeof qualityMeasurements>[0];
  expect(qualityMeasurements(analysis(true)).warmLight).toBe(true);
  expect(qualityMeasurements(analysis(false)).warmLight).toBe(false);
});
