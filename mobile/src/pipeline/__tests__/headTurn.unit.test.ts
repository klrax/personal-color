// D10 unit tests: the head-turn rules (angles, hold, photo check) and the depth measure. The face
// finder, pose and crop steps are replaced (they need Skia and the models); the depth fit, the depth
// score and the chart are real.
import type { SkImage } from '@shopify/react-native-skia';
import type { Models } from '../analyze';
import { pipelineConfig } from '../config';
import { chartPoint } from '../chart';
import { depthMeasures, LANDMARK, nasalProtrusion } from '../faceDepth';
import { depthScore, withDepth } from '../depthFactor';
import { findFace } from '../landmarks';
import { measureOpenness } from '../faceGeometry';
import { estimatePose, estimateVisibility } from '../visibility';
import type { RawScores } from '../scores';
import { classifySeason, secondaryVariant } from '../season';
import {
  checkFrontShot,
  checkTurnPhoto,
  focalPixels,
  frontIsStraight,
  frontView,
  liveTurn,
  measureDepth,
  nextHold,
  NO_HOLD,
  readingWithDepth,
  turnProblem,
  type FrontView,
  type Pose,
  type TurnView,
} from '../headTurn';

jest.mock('../landmarks', () => ({ findFace: jest.fn() }));
jest.mock('../visibility', () => ({ estimatePose: jest.fn(), estimateVisibility: jest.fn() }));
jest.mock('../faceGeometry', () => ({ measureOpenness: jest.fn() }));
jest.mock('../faceCrop', () => ({ cropFace: jest.fn(() => 'crop') }));

const settings = pipelineConfig.headTurn;
// The config is read-only; a few tests move one line and put it back.
const lines = settings as unknown as { lightRatioMax: number; misfitMax: number };
const models = {} as Models;
const image = {} as SkImage;
// Queued once-values a branch never used must not leak into the next test.
beforeEach(() => [findFace, estimatePose, estimateVisibility, measureOpenness].forEach((fn) => jest.mocked(fn).mockReset()));
const pose = (yaw: number, extra: Partial<Pose> = {}): Pose => ({ yawDegrees: yaw, pitchDegrees: 0, eyesOpenEnough: true, ...extra });

describe('turnProblem', () => {
  test.each([
    [18, null],
    [17.99, 'turn-more'],
    [35, null],
    [35.01, 'turn-less'],
    [-18, null],
    [-17.99, 'turn-more'],
    [-35, null],
    [-35.01, 'turn-less'],
    [0, 'turn-more'],
    [8, 'turn-more'],
  ])('first turn at yaw %s: %s', (yaw, expected) => {
    expect(turnProblem(pose(yaw), null)).toBe(expected);
  });

  test('the second turn must be on the opposite side', () => {
    expect(turnProblem(pose(-25), 25)).toBeNull();
    expect(turnProblem(pose(25), -25)).toBeNull();
    expect(turnProblem(pose(25), 25)).toBe('other-side');
    expect(turnProblem(pose(-25), -30)).toBe('other-side');
  });

  test('same side beyond the straight-ahead limit is other-side, even when it would also be too much', () => {
    expect(turnProblem(pose(40), 25)).toBe('other-side');
  });

  test('a barely turned head (under 8°) is turn-more, not other-side', () => {
    expect(turnProblem(pose(7.9), 25)).toBe('turn-more');
    expect(turnProblem(pose(8), 25)).toBe('other-side');
  });

  test('pitch: 20° is level, past it asks to level the head', () => {
    expect(turnProblem(pose(25, { pitchDegrees: 20 }), null)).toBeNull();
    expect(turnProblem(pose(25, { pitchDegrees: -20.01 }), null)).toBe('level-head');
  });

  test('eyes closed is reported first', () => {
    expect(turnProblem(pose(0, { eyesOpenEnough: false, pitchDegrees: 40 }), null)).toBe('open-eyes');
  });

  test('custom range', () => {
    expect(turnProblem(pose(20), null, 20, 32)).toBeNull();
    expect(turnProblem(pose(19.9), null, 20, 32)).toBe('turn-more');
    expect(turnProblem(pose(32.1), null, 20, 32)).toBe('turn-less');
  });
});

describe('frontIsStraight', () => {
  test.each([
    [8, true],
    [-8, true],
    [0, true],
    [8.01, false],
    [-8.01, false],
  ])('yaw %s: %s', (yaw, expected) => expect(frontIsStraight({ yawDegrees: yaw })).toBe(expected));
});

describe('nextHold', () => {
  const seen = (yaw: number, extra: Partial<Pose> = {}) => ({ status: 'seen' as const, ...pose(yaw, extra) });
  const run = (yaws: number[], firstYaw: number | null = null) => {
    let hold = NO_HOLD;
    return yaws.map((yaw) => {
      const step = nextHold(hold, seen(yaw), firstYaw);
      hold = step.hold;
      return step;
    });
  };

  test('captures only after the set number of steady checks, never earlier', () => {
    const steps = run([25, 25.5, 26]);
    expect(settings.holdSamples).toBe(3);
    expect(steps.map((s) => s.capture)).toEqual([false, false, true]);
    expect(steps[0].problem).toBe('hold-still');
  });

  test('a spread of exactly holdSpreadDegrees is steady, a hair more is not', () => {
    expect(run([25, 27, 29]).map((s) => s.capture)).toEqual([false, false, true]);
    expect(run([25, 27, 29.01]).map((s) => s.capture)).toEqual([false, false, false]);
  });

  test('a wander starts the count again from that check', () => {
    const steps = run([25, 25, 31, 31, 31]);
    expect(steps.map((s) => s.capture)).toEqual([false, false, false, false, true]);
    expect(steps[2].hold.yaws).toEqual([31]);
  });

  test('a no-face check resets the hold', () => {
    const first = nextHold(NO_HOLD, seen(25), null);
    const second = nextHold(first.hold, seen(25), null);
    const lost = nextHold(second.hold, { status: 'no-face' }, null);
    expect(lost).toEqual({ hold: NO_HOLD, problem: 'no-face', capture: false });
    const again = nextHold(lost.hold, seen(25), null);
    expect(again.capture).toBe(false);
    expect(again.hold.yaws).toEqual([25]);
  });

  test('a problem resets the hold and says which', () => {
    const a = nextHold(NO_HOLD, seen(25), null);
    const b = nextHold(a.hold, seen(25), null);
    const bad = nextHold(b.hold, seen(25, { eyesOpenEnough: false }), null);
    expect(bad).toEqual({ hold: NO_HOLD, problem: 'open-eyes', capture: false });
    expect(nextHold(bad.hold, seen(25), null).capture).toBe(false);
  });

  test('auto-capture uses the narrower capture range (20–32), not the accepted one (18–35)', () => {
    expect(nextHold(NO_HOLD, seen(19), null).problem).toBe('turn-more');
    expect(nextHold(NO_HOLD, seen(20), null).problem).toBe('hold-still');
    expect(nextHold(NO_HOLD, seen(32), null).problem).toBe('hold-still');
    expect(nextHold(NO_HOLD, seen(33), null).problem).toBe('turn-less');
  });

  test('the second turn needs the opposite side', () => {
    expect(nextHold(NO_HOLD, seen(25), 25).problem).toBe('other-side');
    expect(run([-25, -25, -25], 25).map((s) => s.capture)).toEqual([false, false, true]);
  });

  test('the hold keeps only the last holdSamples checks', () => {
    const steps = run([25, 25, 25, 25, 25]);
    expect(steps.map((s) => s.hold.yaws.length)).toEqual([1, 2, 3, 3, 3]);
  });
});

describe('liveTurn', () => {
  test('no face', () => {
    jest.mocked(findFace).mockReturnValueOnce({ ok: false } as ReturnType<typeof findFace>);
    expect(liveTurn(models, image)).toEqual({ status: 'no-face' });
  });

  test('a face: its pose and whether the eyes are open', () => {
    jest.mocked(findFace).mockReturnValueOnce({ ok: true, landmarks: [] } as unknown as ReturnType<typeof findFace>);
    jest.mocked(estimatePose).mockReturnValueOnce({ yawDegrees: 22, pitchDegrees: 3 });
    jest.mocked(measureOpenness).mockReturnValueOnce({ eyesOpenEnough: false } as ReturnType<typeof measureOpenness>);
    expect(liveTurn(models, image)).toEqual({ status: 'seen', yawDegrees: 22, pitchDegrees: 3, eyesOpenEnough: false });
  });
});

describe('checkTurnPhoto', () => {
  const front = { brightness: 0.6 };
  const setup = (yaw: number, options: { eyes?: boolean; pitch?: number; skin?: number | null; found?: boolean } = {}) => {
    const landmarks = [{ x: 1, y: 2, z: 3 }];
    jest.mocked(findFace).mockReturnValueOnce((options.found === false ? { ok: false } : { ok: true, landmarks }) as unknown as ReturnType<typeof findFace>);
    jest.mocked(estimatePose).mockReturnValueOnce({ yawDegrees: yaw, pitchDegrees: options.pitch ?? 0 });
    jest.mocked(measureOpenness).mockReturnValueOnce({ eyesOpenEnough: options.eyes ?? true } as ReturnType<typeof measureOpenness>);
    const skin = options.skin === undefined ? 0.6 : options.skin;
    jest.mocked(estimateVisibility).mockReturnValueOnce({ skinColor: skin === null ? null : { r: skin, g: skin, b: skin } } as ReturnType<typeof estimateVisibility>);
    return landmarks;
  };

  test('no face', () => {
    setup(25, { found: false });
    expect(checkTurnPhoto(models, image, front, null)).toEqual({ ok: false, problem: 'no-face' });
  });

  test.each([
    ['eyes closed', 25, { eyes: false }, 'open-eyes'],
    ['head tilted', 25, { pitch: 25 }, 'level-head'],
    ['not turned enough', 10, {}, 'turn-more'],
    ['turned too far', 40, {}, 'turn-less'],
  ])('%s fails with its reason', (_, yaw, options, problem) => {
    setup(yaw, options);
    expect(checkTurnPhoto(models, image, front, null)).toEqual({ ok: false, problem });
  });

  test('the same side as the first turn', () => {
    setup(25);
    expect(checkTurnPhoto(models, image, front, 20)).toEqual({ ok: false, problem: 'other-side' });
  });

  test('uses the accepted range, not the narrower capture range: 18° and 35° pass', () => {
    setup(18);
    expect(checkTurnPhoto(models, image, front, null).ok).toBe(true);
    setup(-35);
    expect(checkTurnPhoto(models, image, front, null).ok).toBe(true);
  });

  test('light: a ratio over lightRatioMax either way is different-light, the line itself passes', () => {
    expect(settings.lightRatioMax).toBe(1.35);
    setup(25, { skin: 0.6 * 1.36 });
    expect(checkTurnPhoto(models, image, front, null)).toEqual({ ok: false, problem: 'different-light' });
    setup(25, { skin: 0.6 / 1.36 });
    expect(checkTurnPhoto(models, image, front, null)).toEqual({ ok: false, problem: 'different-light' });
    setup(25, { skin: 0.6 * 1.3 });
    expect(checkTurnPhoto(models, image, front, null).ok).toBe(true);
    setup(25, { skin: 0.6 / 1.3 });
    expect(checkTurnPhoto(models, image, front, null).ok).toBe(true);
  });

  test('a ratio exactly on lightRatioMax is still the same light (line set to the ratio, so no rounding)', () => {
    const original = settings.lightRatioMax;
    try {
      lines.lightRatioMax = 1.5;
      setup(25, { skin: 1.5 });
      expect(checkTurnPhoto(models, image, { brightness: 1 }, null).ok).toBe(true);
      setup(25, { skin: 1 });
      expect(checkTurnPhoto(models, image, { brightness: 1.5 }, null).ok).toBe(true);
      setup(25, { skin: 1.51 });
      expect(checkTurnPhoto(models, image, { brightness: 1 }, null)).toEqual({ ok: false, problem: 'different-light' });
    } finally {
      lines.lightRatioMax = original;
    }
  });

  test('light is not judged when the brightness is unknown (either photo) or zero', () => {
    setup(25, { skin: null });
    expect(checkTurnPhoto(models, image, front, null).ok).toBe(true);
    setup(25, { skin: 0.9 });
    expect(checkTurnPhoto(models, image, { brightness: null }, null).ok).toBe(true);
    setup(25, { skin: 0.9 });
    expect(checkTurnPhoto(models, image, { brightness: 0 }, null).ok).toBe(true);
  });

  test('an accepted photo gives its landmarks, yaw and brightness', () => {
    const landmarks = setup(-24, { skin: 0.62 });
    const result = checkTurnPhoto(models, image, front, 25);
    expect(result).toEqual({ ok: true, view: { landmarks, yawDegrees: -24, brightness: expect.closeTo(0.62, 10) } });
  });
});

describe('frontView', () => {
  const analysis = (scores: unknown, skinColor: unknown, yaw = 3) =>
    ({ status: 'analyzed', scores, landmarks: [{ x: 0, y: 0, z: 0 }], visibility: { skinColor, yawDegrees: yaw } }) as unknown as Parameters<typeof frontView>[0];

  test('a photo without scores has no front view', () => {
    expect(frontView(analysis(null, { r: 1, g: 1, b: 1 }), 100, 200)).toBeNull();
  });

  test('keeps the scores, landmarks, size, yaw and the skin brightness (mean of r, g, b)', () => {
    const scores = { lightDeep: 0.1 };
    expect(frontView(analysis(scores, { r: 0.3, g: 0.6, b: 0.9 }, -4), 100, 200)).toEqual({
      scores,
      landmarks: [{ x: 0, y: 0, z: 0 }],
      width: 100,
      height: 200,
      brightness: expect.closeTo(0.6, 10),
      yawDegrees: -4,
    });
  });

  test('no skin colour gives null brightness', () => {
    expect(frontView(analysis({}, null), 1, 1)?.brightness).toBeNull();
  });
});

// A pinhole camera, as the app's depth tests: the face (eye distance 1) at `distance` eye distances.
type Vec3 = [number, number, number];
const L = LANDMARK;
function syntheticFace(noseDepth = 0.35, seed = 13): Vec3[] {
  let state = seed;
  const random = () => ((state = (state * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const face: Vec3[] = Array.from({ length: 478 }, () => {
    const [x, y] = [random() * 0.8, random() * 0.9];
    return [x, y, -0.4 * (x * x + y * y)];
  });
  const put = (i: number, p: Vec3) => (face[i] = p);
  put(L.rightEyeOuter, [-0.5, -0.25, -0.12]);
  put(L.leftEyeOuter, [0.5, -0.25, -0.12]);
  put(L.rightEyeInner, [-0.17, -0.25, -0.02]);
  put(L.leftEyeInner, [0.17, -0.25, -0.02]);
  put(L.glabella, [0, -0.38, 0.08]);
  put(1, [0, 0.12, noseDepth]);
  put(2, [0, 0.2, 0.12]);
  put(L.upperLip, [0, 0.45, 0.18]);
  put(L.rightCheek, [-0.38, 0.15, -0.02]);
  put(L.leftCheek, [0.38, 0.15, -0.02]);
  put(L.rightFaceEdge, [-0.75, 0, -0.35]);
  put(L.leftFaceEdge, [0.75, 0, -0.35]);
  return face;
}
const [W, H] = [2316, 3088];
const FOCAL35 = 30;
function shoot(face: Vec3[], yawDegrees: number, distance: number, shift = [0, 0], warp = 0) {
  const a = (yawDegrees * Math.PI) / 180;
  const f = focalPixels(FOCAL35, W, H);
  return face.map(([x, y, z], i) => {
    const x1 = x * Math.cos(a) + z * Math.sin(a) + shift[0];
    const z1 = -(-x * Math.sin(a) + z * Math.cos(a)) + distance;
    const wobble = warp * Math.sin(i * 12.9898);
    return { x: W / 2 + (f * (x1 + wobble)) / z1, y: H / 2 + (f * (y + shift[1] + warp * Math.cos(i * 78.233))) / z1, z: 0 };
  });
}
const scores0 = {} as RawScores;
const front = (landmarks: ReturnType<typeof shoot>): FrontView => ({ scores: {} as RawScores, landmarks, width: W, height: H, brightness: 0.6, yawDegrees: 0 });
const turn = (landmarks: ReturnType<typeof shoot>, yaw: number): TurnView => ({ landmarks, yawDegrees: yaw, brightness: 0.6 });

describe('focalPixels', () => {
  test('35 mm equivalent over the 43.27 mm film diagonal times the photo diagonal', () => {
    expect(focalPixels(30, 2316, 3088)).toBeCloseTo((30 / 43.27) * 3860, 0);
    expect(focalPixels(43.27, 3, 4)).toBeCloseTo(5, 10);
  });
});

describe('measureDepth', () => {
  const sequence = (face: Vec3[], warp = 0) => {
    const f = front(shoot(face, 0, 3.2));
    return { f, turns: [turn(shoot(face, 25, 2.8, [0.3, 0.1], warp), 25), turn(shoot(face, -25, 3.8, [-0.2, 0], warp), -25)] as [TurnView, TurnView] };
  };

  test('a clean synthetic sequence through the real fit gives the face\'s own depth score and a tiny misfit', () => {
    const face = syntheticFace();
    const { f, turns } = sequence(face);
    const result = measureDepth(f, turns, FOCAL35);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const truth = depthScore({ ...depthMeasures((i) => face[i][2]), nasalProtrusion: nasalProtrusion((i) => face[i]) });
    expect(result.score).toBeCloseTo(truth, 1);
    expect(result.misfit).toBeLessThan(0.01);
  });

  test('a deeper nose scores higher than a flatter one', () => {
    const score = (nose: number) => {
      const { f, turns } = sequence(syntheticFace(nose));
      const result = measureDepth(f, turns, FOCAL35);
      return result.ok ? result.score : NaN;
    };
    expect(score(0.45)).toBeGreaterThan(score(0.25));
  });

  test('the same face in all three photos (no turn) has no fit', () => {
    const face = syntheticFace();
    const same = shoot(face, 0, 3.2);
    expect(measureDepth(front(same), [turn(same, 25), turn(same, -25)], FOCAL35)).toEqual({ ok: false, reason: 'no-fit' });
  });

  test('a face that changed between photos (misfit over the line) is refused as an expression change', () => {
    const { f, turns } = sequence(syntheticFace(), 0.3);
    const result = measureDepth(f, turns, FOCAL35);
    expect(result).toEqual({ ok: false, reason: 'expression' });
  });

  test('the misfit line is misfitMax: just under the measured misfit refuses, just over accepts', () => {
    const { f, turns } = sequence(syntheticFace(), 0.02);
    const clear = measureDepth(f, turns, FOCAL35);
    expect(clear.ok).toBe(true);
    if (!clear.ok) return;
    expect(clear.misfit).toBeGreaterThan(0.0005);
    const original = settings.misfitMax;
    try {
      lines.misfitMax = clear.misfit * 0.99;
      expect(measureDepth(f, turns, FOCAL35)).toEqual({ ok: false, reason: 'expression' });
      lines.misfitMax = clear.misfit * 1.01;
      expect(measureDepth(f, turns, FOCAL35).ok).toBe(true);
    } finally {
      lines.misfitMax = original;
    }
  });
});

describe('readingWithDepth', () => {
  const scores: RawScores = { warmCool: -0.3, lightDeep: 0.4, lightDeepWithoutLipScale: 0.4, pigment: 30 };

  test('at score 0 it is the end of analyzePhoto: chart point, season, secondary variant', () => {
    const point = chartPoint(scores);
    expect(readingWithDepth(scores, 0)).toEqual({ point, ...classifySeason(point), secondaryVariant: secondaryVariant(point) });
  });

  test('more depth reads deeper, less reads lighter, by the configured weight', () => {
    const base = readingWithDepth(scores, 0).point.lightDeep;
    expect(readingWithDepth(scores, 1).point.lightDeep).toBeLessThan(base);
    expect(readingWithDepth(scores, -1).point.lightDeep).toBeGreaterThan(base);
    expect(readingWithDepth(scores, 1).point).toEqual(chartPoint(withDepth(scores, 1, pipelineConfig.depthFactor.weight)));
    expect(withDepth(scores, 1).lightDeep).toBeCloseTo(scores.lightDeep - pipelineConfig.depthFactor.weight, 10);
  });

  test('warm/cool is not touched by depth', () => {
    expect(withDepth(scores, 2).warmCool).toBe(scores.warmCool);
  });
});

describe('checkFrontShot', () => {
  const sized = (width: number, height: number) => ({ width: () => width, height: () => height }) as unknown as SkImage;
  const found = (landmarks: unknown) => jest.mocked(findFace).mockReturnValueOnce({ ok: true, landmarks } as unknown as ReturnType<typeof findFace>);

  test('no face gives null, without reading pose or skin', () => {
    jest.mocked(findFace).mockReturnValueOnce({ ok: false } as ReturnType<typeof findFace>);
    expect(checkFrontShot(models, sized(10, 20))).toBeNull();
    expect(estimatePose).not.toHaveBeenCalled();
    expect(estimateVisibility).not.toHaveBeenCalled();
  });

  test('a face: its landmarks, yaw from estimatePose, skin brightness (mean of r, g, b), and the image size', () => {
    const landmarks = [{ x: 1, y: 2, z: 3 }];
    found(landmarks);
    jest.mocked(estimatePose).mockReturnValueOnce({ yawDegrees: -3.5, pitchDegrees: 2 });
    jest.mocked(estimateVisibility).mockReturnValueOnce({ skinColor: { r: 0.3, g: 0.6, b: 0.9 } } as ReturnType<typeof estimateVisibility>);
    expect(checkFrontShot(models, sized(2316, 3088))).toEqual({ landmarks, width: 2316, height: 3088, brightness: expect.closeTo(0.6, 10), yawDegrees: -3.5 });
    expect(estimatePose).toHaveBeenCalledWith(landmarks);
  });

  test('no skin colour gives null brightness', () => {
    found([]);
    jest.mocked(estimatePose).mockReturnValueOnce({ yawDegrees: 0, pitchDegrees: 0 });
    jest.mocked(estimateVisibility).mockReturnValueOnce({ skinColor: null } as ReturnType<typeof estimateVisibility>);
    expect(checkFrontShot(models, sized(1, 1))?.brightness).toBeNull();
  });

  test('measureDepth on a FrontShot gives the same result as on the frontView of the same photo', () => {
    const face = syntheticFace();
    const landmarks = shoot(face, 0, 3.2);
    const turns: [TurnView, TurnView] = [turn(shoot(face, 25, 2.8, [0.3, 0.1]), 25), turn(shoot(face, -25, 3.8, [-0.2, 0]), -25)];
    found(landmarks);
    jest.mocked(estimatePose).mockReturnValueOnce({ yawDegrees: 0, pitchDegrees: 0 });
    jest.mocked(estimateVisibility).mockReturnValueOnce({ skinColor: { r: 0.6, g: 0.6, b: 0.6 } } as ReturnType<typeof estimateVisibility>);
    const shot = checkFrontShot(models, sized(W, H))!;
    const analysis = { status: 'analyzed', scores: scores0, landmarks, visibility: { skinColor: { r: 0.6, g: 0.6, b: 0.6 }, yawDegrees: 0 } } as unknown as Parameters<typeof frontView>[0];
    const view = frontView(analysis, W, H)!;
    const fromShot = measureDepth(shot, turns, FOCAL35);
    expect(fromShot.ok).toBe(true);
    expect(fromShot).toEqual(measureDepth(view, turns, FOCAL35));
  });

  test('the image size sets the camera: a different size gives a different score', () => {
    const face = syntheticFace();
    const landmarks = shoot(face, 0, 3.2);
    const turns: [TurnView, TurnView] = [turn(shoot(face, 25, 2.8), 25), turn(shoot(face, -25, 3.8), -25)];
    const base = { landmarks, brightness: 0.6, yawDegrees: 0 };
    const right = measureDepth({ ...base, width: W, height: H }, turns, FOCAL35);
    const wrong = measureDepth({ ...base, width: W * 2, height: H * 2 }, turns, FOCAL35);
    expect(right).not.toEqual(wrong);
  });
});
