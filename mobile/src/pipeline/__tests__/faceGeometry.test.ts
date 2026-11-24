// Head roll, leveling and openness on a made-up face: only the contour landmarks are placed, with
// sizes chosen so every ratio can be worked out by hand. Then the face is tilted.
import { CONTOURS, type ContourName } from '../contours';
import { eyeOpenness, headRoll, levelLandmarks, measureOpenness, mouthOpenness } from '../faceGeometry';
import type { Point, Point3 } from '../landmarks';

const lin = (from: number, to: number, count: number) =>
  Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1));

// Eye contour in list order: corner, 7 lower-lid points, the same corner again, 7 upper-lid points,
// the other corner. Box: 2 × 20 wide, up + low tall.
const eye = (cx: number, up: number, low: number): Point[] => [
  { x: cx - 20, y: -20 },
  ...lin(-15, 15, 7).map((dx) => ({ x: cx + dx, y: -20 + low })),
  { x: cx - 20, y: -20 },
  ...lin(-15, 15, 7).map((dx) => ({ x: cx + dx, y: -20 - up })),
  { x: cx + 20, y: -20 },
];

// 4 points around the iris center, the first repeated (as the contour lists it).
const iris = (cx: number): Point[] => [
  { x: cx + 6, y: -20 },
  { x: cx, y: -26 },
  { x: cx - 6, y: -20 },
  { x: cx, y: -14 },
  { x: cx + 6, y: -20 },
];

// Lips contour by position: outer lower [0, 10), outer upper [11, 20), inner lower [20, 30),
// inner upper [31, 41). Outer width 80; inner gap exactly `gap`.
const lips = (gap: number): Point[] => [
  { x: -40, y: 60 },
  ...lin(-32, 40, 9).map((x) => ({ x, y: 60 + gap / 2 + 10 })),
  { x: -40, y: 60 },
  ...lin(-32, 32, 9).map((x) => ({ x, y: 60 - gap / 2 - 8 })),
  { x: -30, y: 60 },
  ...lin(-24, 24, 9).map((x) => ({ x, y: 60 + gap / 2 })),
  { x: -30, y: 60 },
  ...lin(-24, 30, 10).map((x) => ({ x, y: 60 - gap / 2 })),
];

type FaceOptions = { tiltDegrees?: number; eyeUp?: number; eyeLow?: number; mouthGap?: number; swapIrises?: boolean };

// 478 landmarks: the contours above placed, all others at the origin; z = 5 everywhere. Tilted
// clockwise on screen by tiltDegrees around the origin.
function face({ tiltDegrees = 0, eyeUp = 8, eyeLow = 4, mouthGap = 10, swapIrises = false }: FaceOptions = {}): Point3[] {
  const points: Point3[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0, z: 5 }));
  const place = (contour: ContourName, positions: Point[]) =>
    CONTOURS[contour].forEach((index, i) => {
      points[index] = { ...positions[i], z: 5 };
    });
  place('leftEye', eye(50, eyeUp, eyeLow));
  place('rightEye', eye(-50, eyeUp, eyeLow));
  place('leftIris', iris(swapIrises ? -50 : 50));
  place('rightIris', iris(swapIrises ? 50 : -50));
  place('lips', lips(mouthGap));
  const angle = (tiltDegrees * Math.PI) / 180;
  return points.map(({ x, y, z }) => ({
    x: x * Math.cos(angle) - y * Math.sin(angle),
    y: x * Math.sin(angle) + y * Math.cos(angle),
    z,
  }));
}

const degrees = (radians: number) => (radians * 180) / Math.PI;

describe('headRoll', () => {
  test('0 on a level face, the tilt on a tilted one, whichever iris is called left', () => {
    expect(degrees(headRoll(face()))).toBeCloseTo(0);
    expect(degrees(headRoll(face({ tiltDegrees: 20 })))).toBeCloseTo(20);
    expect(degrees(headRoll(face({ tiltDegrees: -12 })))).toBeCloseTo(-12);
    expect(degrees(headRoll(face({ tiltDegrees: 20, swapIrises: true })))).toBeCloseTo(20);
  });
});

describe('levelLandmarks', () => {
  test('turns the face level, keeps z and distances, leaves the input alone', () => {
    const tilted = face({ tiltDegrees: 25 });
    const before = JSON.stringify(tilted);
    const leveled = levelLandmarks(tilted, headRoll(tilted));
    expect(degrees(headRoll(leveled))).toBeCloseTo(0);
    expect(leveled[263].z).toBe(5);
    const span = (points: Point[]) => Math.hypot(points[263].x - points[33].x, points[263].y - points[33].y);
    expect(span(leveled)).toBeCloseTo(span(tilted));
    expect(JSON.stringify(tilted)).toBe(before);
  });
});

describe('openness', () => {
  test('eye: box height / width, both eyes averaged', () => {
    expect(eyeOpenness(face({ eyeUp: 8, eyeLow: 4 }))).toBeCloseTo(12 / 40);
  });

  test('mouth: inner-lip gap / outer width', () => {
    expect(mouthOpenness(face({ mouthGap: 10 }))).toBeCloseTo(10 / 80);
    expect(mouthOpenness(face({ mouthGap: 24 }))).toBeCloseTo(24 / 80);
  });

  test('measureOpenness levels first, so a tilt does not change the ratios', () => {
    const level = measureOpenness(face());
    const tilted = measureOpenness(face({ tiltDegrees: 25 }));
    expect(tilted.rollDegrees).toBeCloseTo(25);
    expect(tilted.eyeOpenness).toBeCloseTo(level.eyeOpenness);
    expect(tilted.mouthOpenness).toBeCloseTo(level.mouthOpenness);
  });

  test('gates: eyes open at 0.24 or more, mouth open above 0.22', () => {
    expect(measureOpenness(face({ eyeUp: 8, eyeLow: 4 }))).toMatchObject({ eyesOpenEnough: true, mouthOpen: false });
    expect(measureOpenness(face({ eyeUp: 4, eyeLow: 2, mouthGap: 24 }))).toMatchObject({
      eyesOpenEnough: false,
      mouthOpen: true,
    });
  });

  test('without leveling, nearly closed eyes on a tilted head would pass as open', () => {
    const tilted = face({ tiltDegrees: 25, eyeUp: 4, eyeLow: 2 }); // 6 / 40 = 0.15 when level
    expect(eyeOpenness(tilted)).toBeGreaterThan(0.24);
    expect(measureOpenness(tilted).eyesOpenEnough).toBe(false);
  });
});
