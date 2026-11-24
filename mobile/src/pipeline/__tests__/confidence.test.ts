// Confidence and hints from made-up measurements: a perfect photo, then one change at a time.
import { HINT_MESSAGES, ramp, scoreConfidence, type QualityMeasurements } from '../confidence';

// Every sub-metric scores 1.
const perfect: QualityMeasurements = {
  highlightLightness: 60,
  noise: 0.01,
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
  cameraPhoto: false, // the screenshot line, as the made-up values below were set on
  faceShare: 0.2,
  faceWidthPx: 600,
  eyesClipped: 0,
  lipsClipped: 0,
  lipsCrushed: 0,
  sharpness: 0.6,
  lipMakeup: false,
  regionLips: 1,
  regionSclera: 1,
  regionIris: 1,
  landmarkShift: 0,
  usedEyeWhites: true,
  scleraPixels: 500,
  eyeWhiteBalanceDisagreement: 0,
  eyeWhiteToSkin: 0.74,
  directionalShare: 0.3,
  correctionSize: 0.2,
  correctionClamped: false,
  stabilityWarmCool: 0.2,
  stabilityLightDeep: 0.2,
  mouthOpen: false,
  multipleFaces: false,
  warmLight: false,
};
const score = (changes: Partial<QualityMeasurements>) => scoreConfidence({ ...perfect, ...changes });

describe('ramp', () => {
  test('1 at good, 0 at bad, linear between, clamped, in either direction', () => {
    const lowLight = { good: 47, bad: 35 }; // bigger is better
    expect(ramp(60, lowLight)).toBe(1);
    expect(ramp(41, lowLight)).toBeCloseTo(0.5);
    expect(ramp(30, lowLight)).toBe(0);
    const pose = { good: 22, bad: 42 }; // bigger is worse
    expect(ramp(10, pose)).toBe(1);
    expect(ramp(32, pose)).toBeCloseTo(0.5);
    expect(ramp(50, pose)).toBe(0);
  });
});

describe('scoreConfidence', () => {
  test('a perfect photo: 100, every stage 1, no hints or notes', () => {
    const result = score({});
    expect(result).toMatchObject({ confidence: 100, lowConfidence: false, hints: [], notes: [], subScores: [] });
    Object.values(result.stages).forEach((stage) => expect(stage).toBe(1));
  });

  test('one dim photo: raw-photo stage 0.75 → 100 × (0.35 × 0.75 + 0.65) = 91, low-light hint', () => {
    const result = score({ highlightLightness: 44 });
    expect(result.stages.rawPhoto).toBeCloseTo(0.75);
    expect(result.confidence).toBe(91);
    expect(result.hints).toEqual(['low-light']);
  });

  test('face share: camera photos have their own line (B14), shown on small-face.HEIC (0.104, 863 px)', () => {
    const smallFace = { faceShare: 0.104, faceWidthPx: 863 };
    // Screenshot line 0.05 → 0.015: well above good, no hint.
    expect(score(smallFace)).toMatchObject({ confidence: 100, hints: [] });
    // Camera line 0.12 → 0.03: (0.104 − 0.03) / 0.09 = 0.822 → 100 × (0.35 × 0.822 + 0.65) = 94.
    const camera = score({ ...smallFace, cameraPhoto: true });
    expect(camera.stages.rawPhoto).toBeCloseTo(0.822);
    expect(camera.confidence).toBe(94);
    expect(camera.hints).toEqual(['face-too-small']);
    // The ends of the camera line.
    expect(score({ faceShare: 0.12, cameraPhoto: true }).stages.rawPhoto).toBe(1);
    expect(score({ faceShare: 0.03, cameraPhoto: true }).stages.rawPhoto).toBe(0);
  });

  test('face covered (B13): the detector score ramps from 1 at 0.85 to 0 at 0.70, hint below ~0.83', () => {
    // A hand over the lower face (iPhone frame, 0.76): (0.76 − 0.70) / 0.15 = 0.4 → 100 × (0.35 × 0.4 + 0.65) = 79.
    const covered = score({ detectorScore: 0.76 });
    expect(covered.stages.rawPhoto).toBeCloseTo(0.4);
    expect(covered.confidence).toBe(79);
    expect(covered.hints).toEqual(['face-covered']);
    // The lowest golden photo (0.837): 0.913, a little confidence lost but no hint.
    expect(score({ detectorScore: 0.837 })).toMatchObject({ confidence: 97, hints: [] });
    expect(score({ detectorScore: 0.85 }).stages.rawPhoto).toBe(1);
    expect(score({ detectorScore: 0.7 }).stages.rawPhoto).toBe(0);
  });

  test('sub-metrics in one stage multiply', () => {
    expect(score({ highlightLightness: 44, poseDegrees: 32 }).stages.rawPhoto).toBeCloseTo(0.75 * 0.5);
  });

  test('hints go costliest first: stage weight × shortfall', () => {
    // low-light 0.35 × 0.25 = 0.0875 vs unstable-reading 0.2 × 0.5 = 0.1
    expect(score({ highlightLightness: 44, stabilityWarmCool: 0.875 }).hints).toEqual(['unstable-reading', 'low-light']);
  });

  test('at most 3 hints', () => {
    expect(score({ highlightLightness: 30, poseDegrees: 42, sharpness: 0.1, noise: 0.07 }).hints).toEqual([
      'low-light',
      'noise',
      'head-turned',
    ]);
  });

  test('directional-light is dropped when side light gives the same advice', () => {
    const result = score({ sideLight: 0.5, directionalShare: 0.9 });
    expect(result.stages.lightingAdjustment).toBeLessThan(0.85);
    expect(result.hints).toEqual(['side-light']);
  });

  test('measurements that are null are skipped', () => {
    expect(score({ sideLight: null, backlight: null, contrast: null, landmarkShift: null, directionalShare: null }).confidence).toBe(100);
  });

  test('fixed scores: closed eyes, blocked lips (lip makeup then skipped)', () => {
    expect(score({ eyesOpenEnough: false }).stages.rawPhoto).toBeCloseTo(0.3);
    const blocked = score({ lipsBlocked: true, lipMakeup: true });
    expect(blocked.stages.rawPhoto).toBeCloseTo(0.1);
    expect(blocked.hints).toEqual(['lips-not-visible']);
  });

  test('lip makeup: 0.5, with the warning that it affects the results', () => {
    const tinted = score({ lipMakeup: true });
    expect(tinted.stages.rawPhoto).toBeCloseTo(0.5);
    expect(tinted.hints).toEqual(['lip-makeup']);
    expect(HINT_MESSAGES['lip-makeup']).toContain('will affect your results');
  });

  test('eyes in shadow: the white-balance stage ramps from 1 at 0.55 to 0 at 0.30, with the shadow hint', () => {
    expect(score({ eyeWhiteToSkin: 0.6 }).hints).toEqual([]);
    const shaded = score({ eyeWhiteToSkin: 0.4 });
    expect(shaded.stages.whiteBalance).toBeCloseTo(0.4);
    expect(shaded.hints).toContain('eyes-in-shadow');
  });

  test('eye whites too dark to use: the skin-highlight score, with the shadow hint instead of eyes-not-visible', () => {
    const gated = score({ usedEyeWhites: false, eyeWhiteToSkin: 0.2 });
    expect(gated.stages.whiteBalance).toBeCloseTo(0.4);
    expect(gated.hints).toContain('eyes-in-shadow');
    expect(gated.hints).not.toContain('eyes-not-visible');
  });

  test('region detection is a weighted mean of the crops, times landmark stability', () => {
    expect(score({ regionLips: 0.5 }).stages.regionDetection).toBeCloseTo(0.75);
    expect(score({ landmarkShift: 0.05 }).stages.regionDetection).toBe(0);
  });

  test('many small problems: no single hint, so `generic` below 75', () => {
    // 13 raw-photo sub-metrics at 0.9 each: 0.9^13 = 0.254 → 100 × (0.35 × 0.254 + 0.65) = 74.
    const result = score({
      highlightLightness: 45.8,
      noise: 0.0348,
      colorCastZ: 2.87,
      faceShare: 0.0465,
      framing: 0.925,
      eyeRegion: 0.925,
      mouthRegion: 0.925,
      poseDegrees: 24,
      sideLight: 0.333,
      backlight: 1.45,
      contrast: 1.65,
      eyesClipped: 0.0305,
      sharpness: 0.327,
    });
    expect(result.confidence).toBe(74);
    expect(result.hints).toEqual(['generic']);
  });

  test('below 55 the photo is rejected as low confidence', () => {
    const result = score({ highlightLightness: 30, stabilityWarmCool: 2 }); // raw photo 0, stability 0
    expect(result.confidence).toBe(45);
    expect(result.lowConfidence).toBe(true);
  });

  test('without a reading-stability measurement (until B20) that stage is skipped', () => {
    const result = score({ stabilityWarmCool: null, stabilityLightDeep: null, sideLight: 0.465 });
    expect(result.stages.readingStability).toBe(1);
    expect(result.subScores.map((s) => s.code)).not.toContain('unstable-reading');
    expect(result.confidence).toBe(score({ sideLight: 0.465 }).confidence);
  });

  test('the line is 55: 55 accepted, 54 rejected', () => {
    // Stability 0; the raw-photo stage from highlight L* alone: 100 × (0.35 × ramp + 0.45).
    expect(score({ stabilityWarmCool: 2, highlightLightness: 38.5 })).toMatchObject({ confidence: 55, lowConfidence: false });
    expect(score({ stabilityWarmCool: 2, highlightLightness: 38.2 })).toMatchObject({ confidence: 54, lowConfidence: true });
  });

  test('notes are info only: no effect on confidence or hints', () => {
    const result = score({ mouthOpen: true, multipleFaces: true });
    expect(result).toMatchObject({ confidence: 100, hints: [], notes: ['teeth-visible', 'multiple-faces'] });
  });

  test('every hint and note has app copy', () => {
    const codes = [score({ highlightLightness: 30 }).hints, score({ mouthOpen: true, multipleFaces: true }).notes].flat();
    codes.forEach((code) => expect(HINT_MESSAGES[code].length).toBeGreaterThan(20));
  });
});
