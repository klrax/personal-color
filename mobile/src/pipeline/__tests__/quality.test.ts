/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Face size and the landmark shift math (3.15). measureLandmarkShift itself runs the models; it is
// tested with the fake models in landmarks.test.ts and checked on a device. quality.ts imports Skia
// (through landmarks.ts), so this file needs the Skia test setup too.
import { CONTOURS, type ContourName } from '../contours';
import type { DetectedFace, Point } from '../landmarks';
import { measureFaceSize, outlineMovement, shiftFor } from '../quality';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

const face = (x0: number, y0: number, x1: number, y1: number): DetectedFace => ({ score: 1, box: { x0, y0, x1, y1 }, keypoints: [] });

// 478 landmarks at (100, 100), with the eye contours moved `eyeGap` px left and right of it.
function landmarks(eyeGap = 20): Point[] {
  const points: Point[] = Array.from({ length: 478 }, () => ({ x: 100, y: 100 }));
  const place = (contour: ContourName, dx: number) =>
    CONTOURS[contour].forEach((index) => {
      points[index] = { x: 100 + dx, y: 100 };
    });
  place('leftEye', eyeGap);
  place('rightEye', -eyeGap);
  return points;
}

// Every point moved by (dx, dy), and by −shift as the shifted photo would report it.
const moved = (points: Point[], dx: number, dy: number, shift: number) =>
  points.map((p) => ({ x: p.x + dx - shift, y: p.y + dy - shift }));

describe('measureFaceSize', () => {
  it('gives the box area over the photo area, and the box width', () => {
    expect(measureFaceSize(face(100, 50, 200, 250), 1000, 800)).toEqual({ faceShare: 0.025, faceWidthPx: 100 });
  });
});

describe('shiftFor', () => {
  it('is 3% of the box width, rounded, and at least 1 px', () => {
    expect(shiftFor(face(0, 0, 100, 100))).toBe(3);
    expect(shiftFor(face(0, 0, 250, 100))).toBe(8); // 7.5 rounds up
    expect(shiftFor(face(0, 0, 10, 10))).toBe(1); // 0.3 would round to 0
  });
});

describe('outlineMovement', () => {
  it('is 0 when the points only moved by the shift itself', () => {
    const before = landmarks();
    expect(outlineMovement(before, moved(before, 0, 0, 3), 3)).toBe(0);
  });

  it('is the mean movement of the lip and eye points over the eye distance', () => {
    const before = landmarks(20); // eye distance 40
    // 3 px right and 4 px down: 5 px for every point.
    expect(outlineMovement(before, moved(before, 3, 4, 2), 2)).toBeCloseTo(5 / 40, 12);
  });

  it('ignores points outside the lip and eye outlines', () => {
    const before = landmarks();
    const after = moved(before, 0, 0, 3);
    CONTOURS.faceOval.forEach((index) => {
      after[index] = { x: 0, y: 0 };
    });
    expect(outlineMovement(before, after, 3)).toBe(0);
  });

  it('counts each outline point, so one jumping eye moves the mean by its share', () => {
    const before = landmarks(20);
    const after = moved(before, 0, 0, 0);
    // Each point once: the contour lists its corner (263) twice.
    new Set(CONTOURS.leftEye).forEach((index) => {
      after[index] = { x: after[index].x + 10, y: after[index].y };
    });
    const points = CONTOURS.lips.length + CONTOURS.leftEye.length + CONTOURS.rightEye.length;
    expect(outlineMovement(before, after, 0)).toBeCloseTo((10 * CONTOURS.leftEye.length) / points / 40, 12);
  });

  it('is null when the eyes coincide', () => {
    const before = landmarks(0);
    expect(outlineMovement(before, before, 0)).toBeNull();
  });
});
