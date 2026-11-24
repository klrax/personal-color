// Visibility on a synthetic face crop: a skin-colored ellipse on a gray wall, contours placed on it,
// so each factor can be checked on its own (frame, pose, covering).
import { rgbToLab } from '../color';
import { pipelineConfig } from '../config';
import { CONTOURS, type ContourName } from '../contours';
import type { FaceCrop } from '../faceCrop';
import type { Point, Point3 } from '../landmarks';
import { estimatePose, estimateVisibility, inFrameRatio, turnedVisible } from '../visibility';

const W = 300;
const H = 360;
const FACE = { cx: 150, cy: 180, rx: 100, ry: 130 };
const SKIN = [220, 170, 140];
const WALL = [90, 90, 90];
const MASK = [170, 200, 225];
const NOSE_TIP_Y = 190;
// A straight-on face reads the baseline raw pitch (forehead 10 vs chin 152), so the chin gets the
// depth that makes the corrected pitch 0. 260 = forehead-to-chin span.
const CHIN_Z = 260 * Math.tan((pipelineConfig.pose.pitchBaselineDegrees * Math.PI) / 180);

const ellipse = (cx: number, cy: number, rx: number, ry: number, count: number): Point[] =>
  Array.from({ length: count }, (_, i) => {
    const t = (i / count) * 2 * Math.PI - Math.PI / 2;
    return { x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) };
  });

// 478 landmarks: the contours used by visibility placed on the face, the rest on its center.
// `shiftX` moves the whole face sideways; `cheekZ` sets the depth of 454 (and −cheekZ for 234).
function landmarks(shiftX = 0, cheekZ = 0): Point3[] {
  const points: Point3[] = Array.from({ length: 478 }, () => ({ x: FACE.cx + shiftX, y: FACE.cy, z: 0 }));
  const place = (contour: ContourName, positions: Point[]) =>
    CONTOURS[contour].forEach((index, i) => {
      const p = positions[i % positions.length];
      points[index] = { x: p.x + shiftX, y: p.y, z: 0 };
    });
  place('faceOval', ellipse(FACE.cx, FACE.cy, FACE.rx, FACE.ry, 36));
  place('leftEye', ellipse(195, 140, 20, 8, 17));
  place('rightEye', ellipse(105, 140, 20, 8, 17));
  place('leftEyebrow', ellipse(195, 115, 24, 4, 9));
  place('rightEyebrow', ellipse(105, 115, 24, 4, 9));
  place('lips', ellipse(150, 245, 30, 10, 41));
  points[1] = { x: FACE.cx + shiftX, y: NOSE_TIP_Y, z: -40 };
  points[152] = { ...points[152], z: CHIN_Z };
  points[454] = { ...points[454], z: cheekZ };
  points[234] = { ...points[234], z: -cheekZ };
  return points;
}

const inFace = (x: number, y: number, shiftX = 0) =>
  ((x - FACE.cx - shiftX) / FACE.rx) ** 2 + ((y - FACE.cy) / FACE.ry) ** 2 <= 1;

// W × H crop: skin inside the face ellipse, wall outside; `cover` paints over some pixels.
function crop(
  { shiftX = 0, cheekZ = 0, cover }: { shiftX?: number; cheekZ?: number; cover?: (x: number, y: number) => boolean } = {},
): FaceCrop {
  const pixels = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i += 1) {
    const [x, y] = [i % W, Math.floor(i / W)];
    const color = cover?.(x, y) ? MASK : inFace(x, y, shiftX) ? SKIN : WALL;
    pixels.set([...color, 255], i * 4);
  }
  return { pixels, width: W, height: H, region: { x: 0, y: 0, width: W, height: H }, scale: 1, landmarks: landmarks(shiftX, cheekZ) };
}

const maskBelowNose = (x: number, y: number) => y > NOSE_TIP_Y && inFace(x, y);

describe('parts', () => {
  test('turnedVisible: 1 facing the camera, 0.75 at 60°, 0.5 in profile', () => {
    expect(turnedVisible(0)).toBe(1);
    expect(turnedVisible(-60)).toBeCloseTo(0.75);
    expect(turnedVisible(90)).toBeCloseTo(0.5);
  });

  test('inFrameRatio: share of the hull inside the frame', () => {
    const square = [
      { x: -1, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 2 },
      { x: -1, y: 2 },
    ];
    expect(inFrameRatio(square, 10, 10)).toBeCloseTo(0.5);
  });

  test('estimatePose: yaw from the cheeks’ depth difference, pitch relative to straight on', () => {
    const straight = estimatePose(landmarks());
    expect(straight.yawDegrees).toBeCloseTo(0);
    expect(straight.pitchDegrees).toBeCloseTo(0);
    const points = landmarks();
    const span = Math.hypot(points[454].x - points[234].x, points[454].y - points[234].y);
    const turned = estimatePose(landmarks(0, (span / 2) * Math.tan(Math.PI / 6)));
    expect(turned.yawDegrees).toBeCloseTo(30);
  });
});

describe('estimateVisibility', () => {
  test('a clear, straight-on face is fully visible', () => {
    const visibility = estimateVisibility(crop(), false);
    expect(visibility).toMatchObject({ inFrame: 1, unobstructed: 1, leftEye: 1, rightEye: 1, mouth: 1, faceHidden: false });
    expect(visibility.overall).toBeCloseTo(1);
    // Every sample is the same skin color, so the 95th-percentile luma is that color's luma.
    const luma = (0.299 * SKIN[0] + 0.587 * SKIN[1] + 0.114 * SKIN[2]) / 255;
    expect(visibility.highlightLightness).toBeCloseTo(rgbToLab(luma, luma, luma).L);
  });

  test('a face partly out of frame: in-frame share of the oval, the far eye mostly gone', () => {
    // Face center 30 px from the left edge: the edge cuts the ellipse 0.3 radii left of its center.
    const visibility = estimateVisibility(crop({ shiftX: -120 }), false);
    const cutOff = (Math.acos(0.3) - 0.3 * Math.sqrt(1 - 0.09)) / Math.PI;
    expect(visibility.inFrame).toBeCloseTo(1 - cutOff, 2);
    expect(visibility.rightEye).toBeLessThan(0.1);
    expect(visibility.leftEye).toBe(1);
    expect(visibility.faceHidden).toBe(true);
  });

  test('a turned head lowers facing and the far eye only', () => {
    const points = landmarks();
    const span = Math.hypot(points[454].x - points[234].x, points[454].y - points[234].y);
    const visibility = estimateVisibility(crop({ cheekZ: (span / 2) * Math.tan(Math.PI / 6) }), false);
    expect(visibility.frontFacing).toBeCloseTo(turnedVisible(30));
    expect(visibility.leftEye).toBeCloseTo(turnedVisible(30));
    expect(visibility.rightEye).toBe(1);
  });

  test('a mask below the nose: the skin reference stays the face, the masked cells count as hidden', () => {
    const visibility = estimateVisibility(crop({ cover: maskBelowNose }), false);
    expect(visibility.unobstructed).toBeGreaterThan(0.3);
    expect(visibility.unobstructed).toBeLessThan(0.6);
    expect(visibility.faceHidden).toBe(true);
  });

  test('skin color: the face’s own skin, also with a mask over the lower face', () => {
    for (const cover of [undefined, maskBelowNose]) {
      const { skinColor } = estimateVisibility(crop({ cover }), false);
      expect(skinColor?.r).toBeCloseTo(SKIN[0] / 255, 2);
      expect(skinColor?.g).toBeCloseTo(SKIN[1] / 255, 2);
      expect(skinColor?.b).toBeCloseTo(SKIN[2] / 255, 2);
    }
  });

  test('lips blocked: the share of the face below the nose tip is taken off as well', () => {
    const masked = estimateVisibility(crop({ cover: maskBelowNose }), false);
    const blocked = estimateVisibility(crop({ cover: maskBelowNose }), true);
    expect(blocked.unobstructed).toBeLessThan(masked.unobstructed * 0.7);
  });
});
