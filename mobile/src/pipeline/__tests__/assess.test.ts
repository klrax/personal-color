// The outcome (spec section 1) and the measurement mapping, on a made-up analysis.
import type { PhotoAnalysis } from '../analyze';
import { assessPhoto, qualityMeasurements } from '../assess';

type Analyzed = Extract<PhotoAnalysis, { status: 'analyzed' }>;

const reading = { season: 'Spring', variant: 'Light Spring' } as unknown as NonNullable<Analyzed['reading']>;

// A clean photo: every confidence sub-metric scores 1.
function analysis(changes: Partial<Analyzed> = {}): Analyzed {
  return {
    status: 'analyzed',
    face: { score: 0.96 },
    faceCount: 1,
    openness: { eyesOpenEnough: true, mouthOpen: false },
    lipsBlocked: false,
    visibility: { inFrame: 1, frontFacing: 0.98, leftEye: 1, rightEye: 0.97, mouth: 1, yawDegrees: -4, pitchDegrees: 7, highlightLightness: 60 },
    sclera: { usable: true, pixelCount: 500, disagreement: 0.05 },
    eyeWhiteToSkin: 0.74,
    whiteBalance: { source: 'sclera' },
    lips: { redness: 0.1, pixelCount: 1000, cleanedPixelCount: 800 },
    iris: { usable: true, pixelCount: 300 },
    lightingCorrection: { lipScale: 1.1, irisScale: 0.9, clamped: false, light: { directionalShare: 0.4 } },
    flags: { colorCastZ: 0.5, lipMakeup: false, warmLight: false },
    faceSize: { faceShare: 0.2, faceWidthPx: 900 },
    lighting: { sideLight: 0.1, backlight: 1, contrast: 1.2 },
    detail: { noise: 0.01, eyesClipped: 0, lipsClipped: 0, lipsCrushed: 0, sharpness: 0.6 },
    landmarkShift: 0.01,
    stability: { warmCool: 0.3, lightDeep: 0.2, variants: 8 },
    reading,
    ...changes,
  } as unknown as Analyzed;
}

describe('qualityMeasurements', () => {
  test('maps the stages as the prototype', () => {
    const m = qualityMeasurements(analysis());
    expect(m).toMatchObject({
      framing: 0.98,
      detectorScore: 0.96,
      eyeRegion: 0.97,
      poseDegrees: 7,
      scleraUsable: true,
      usedEyeWhites: true,
      scleraPixels: 500,
      eyeWhiteBalanceDisagreement: 0.05,
      regionLips: 1,
      regionSclera: 1,
      regionIris: 1,
      directionalShare: 0.4,
      colorCastZ: 0.5,
      multipleFaces: false,
      warmLight: false,
    });
    expect(m.correctionSize).toBeCloseTo(Math.log(1.1) - Math.log(0.9));
  });

  test('reading stability per axis; none without a lip reading', () => {
    expect(qualityMeasurements(analysis())).toMatchObject({ stabilityWarmCool: 0.3, stabilityLightDeep: 0.2 });
    expect(qualityMeasurements(analysis({ stability: null }))).toMatchObject({ stabilityWarmCool: null, stabilityLightDeep: null });
  });

  test('the skin-highlight light means no eye whites used; two faces is a note', () => {
    const m = qualityMeasurements(analysis({ whiteBalance: { source: 'skin-highlight' } as Analyzed['whiteBalance'], faceCount: 2 }));
    expect(m.usedEyeWhites).toBe(false);
    expect(m.multipleFaces).toBe(true);
  });
});

describe('assessPhoto', () => {
  test('the stages’ rejections pass through', () => {
    expect(assessPhoto({ status: 'no-face' })).toEqual({ status: 'rejected', reason: 'no-face' });
    expect(assessPhoto({ ...analysis(), status: 'face-hidden' } as unknown as PhotoAnalysis)).toEqual({ status: 'rejected', reason: 'face-hidden' });
  });

  test('a clean photo is accepted with its reading and confidence', () => {
    expect(assessPhoto(analysis())).toEqual({ status: 'accepted', reading, confidence: 100, hints: [], notes: [] });
  });

  test('below 55 it is rejected as low confidence, with the hints', () => {
    // Raw photo 0 (too dark), weak lip crop, no iris, skin-highlight light: 46.
    const dark = analysis({
      visibility: { ...analysis().visibility, highlightLightness: 30 },
      lips: { redness: 0.01, pixelCount: 1000, cleanedPixelCount: 800 } as Analyzed['lips'],
      iris: null,
      whiteBalance: { source: 'skin-highlight' } as Analyzed['whiteBalance'],
    });
    const outcome = assessPhoto(dark);
    expect(outcome.status === 'rejected' && outcome.reason).toBe('low-confidence');
    expect(outcome.status === 'rejected' && outcome.reason === 'low-confidence' && outcome.confidence.hints).toContain('low-light');
  });

  test('confidence 55 is accepted, 54 rejected', () => {
    // highlightLightness alone moves the raw-photo stage (weight 0.35 of the 0.8 measured).
    const at = (L: number) => assessPhoto(analysis({ visibility: { ...analysis().visibility, highlightLightness: L } }));
    const results = [35, 36, 37, 38, 39, 40, 41].map((L) => at(L));
    const confidences = results.map((r) => (r.status === 'accepted' ? r.confidence : r.status === 'rejected' && r.reason === 'low-confidence' ? r.confidence.confidence : -1));
    results.forEach((r, i) => expect(r.status).toBe(confidences[i] >= 55 ? 'accepted' : 'rejected'));
  });

  test('no lip reading: rejected as low confidence', () => {
    expect(assessPhoto(analysis({ reading: null })).status).toBe('rejected');
  });

  test('the photo kind picks the face-share line; the default is the screenshot line (B14)', () => {
    const smallFace = analysis({ faceSize: { faceShare: 0.104, faceWidthPx: 863 } });
    expect(qualityMeasurements(smallFace).cameraPhoto).toBe(false);
    expect(assessPhoto(smallFace)).toMatchObject({ status: 'accepted', confidence: 100, hints: [] });
    expect(assessPhoto(smallFace, { cameraPhoto: true })).toMatchObject({ status: 'accepted', confidence: 94, hints: ['face-too-small'] });
  });
});
