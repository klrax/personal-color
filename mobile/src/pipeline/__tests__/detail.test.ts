// Photo detail on a synthetic crop: two eyes, lips and cheeks placed on a painted image, so each
// measurement can be pushed one way (blown out, black, striped, grainy) and checked.
import { pipelineConfig } from '../config';
import { CONTOURS, type ContourName } from '../contours';
import { measureDetail } from '../detail';
import type { Point } from '../landmarks';
import type { Image } from '../masks';

const W = 300;
const H = 200;
const EYES = [
  { cx: 200, cy: 60 }, // subject's left
  { cx: 100, cy: 60 }, // subject's right
];
const LIPS = { cx: 150, cy: 160 };
const [RIGHT_CHEEK, LEFT_CHEEK] = pipelineConfig.quality.detail.noiseCheeks;
const CHEEKS = { [RIGHT_CHEEK]: { x: 100, y: 110 }, [LEFT_CHEEK]: { x: 200, y: 110 } };

const ellipse = (cx: number, cy: number, rx: number, ry: number, count: number): Point[] =>
  Array.from({ length: count }, (_, i) => {
    const t = (i / count) * 2 * Math.PI;
    return { x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) };
  });

// 478 landmarks: eyes 30 × 12 px half-axes, lips 40 × 15, face oval 250 px wide (noise radius 10 px).
function landmarks(): Point[] {
  const points: Point[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
  const place = (contour: ContourName, positions: Point[]) =>
    CONTOURS[contour].forEach((index, i) => {
      points[index] = positions[i];
    });
  place('faceOval', ellipse(150, 100, 125, 95, CONTOURS.faceOval.length));
  place('leftEye', ellipse(EYES[0].cx, EYES[0].cy, 30, 12, CONTOURS.leftEye.length));
  place('rightEye', ellipse(EYES[1].cx, EYES[1].cy, 30, 12, CONTOURS.rightEye.length));
  place('lips', ellipse(LIPS.cx, LIPS.cy, 40, 15, CONTOURS.lips.length));
  Object.entries(CHEEKS).forEach(([index, point]) => (points[Number(index)] = point));
  return points;
}

// Gray image, value `at(x, y)` in every channel.
function image(at: (x: number, y: number) => number): Image {
  const pixels = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i += 1) {
    const value = at(i % W, Math.floor(i / W));
    pixels.set([value, value, value, 255], i * 4);
  }
  return { pixels, width: W, height: H };
}

const nearEye = (x: number, y: number) => EYES.some(({ cx, cy }) => Math.abs(x - cx) <= 31 && Math.abs(y - cy) <= 13);
const nearLips = (x: number, y: number) => Math.abs(x - LIPS.cx) <= 41 && Math.abs(y - LIPS.cy) <= 16;
// Vertical stripes 8 px wide: hard edges.
const stripes = (x: number) => (Math.floor(x / 8) % 2 ? 200 : 60);
// The same period as a smooth wave: soft edges.
const wave = (x: number) => Math.round(130 + 70 * Math.sin((Math.PI * x) / 8));

describe('measureDetail', () => {
  it('finds nothing on an evenly lit, mid-gray face', () => {
    const detail = measureDetail(image(() => 128), landmarks());
    expect(detail).toMatchObject({ eyesClipped: 0, lipsClipped: 0, lipsCrushed: 0, noise: 0 });
  });

  it('reports the share of blown-out eye pixels over both eyes together', () => {
    // Half of one eye (subject's left, x < its center) at 255: about a quarter of all eye pixels.
    const glare = image((x, y) => (nearEye(x, y) && x < EYES[0].cx && x > EYES[0].cx - 40 ? 255 : 128));
    const detail = measureDetail(glare, landmarks());
    expect(detail.eyesClipped).toBeGreaterThan(0.2);
    expect(detail.eyesClipped).toBeLessThan(0.3);
    expect(detail.lipsClipped).toBe(0);
  });

  it('counts lip pixels at 250 or more as clipped and at 8 or less as crushed', () => {
    const top = (y: number) => y < LIPS.cy;
    const glossy = measureDetail(image((x, y) => (nearLips(x, y) && top(y) ? 250 : 128)), landmarks());
    expect(glossy.lipsClipped).toBeGreaterThan(0.4);
    expect(glossy.lipsClipped).toBeLessThan(0.6);
    expect(glossy.lipsCrushed).toBe(0);
    const dark = measureDetail(image((x, y) => (nearLips(x, y) ? 8 : 128)), landmarks());
    expect(dark.lipsCrushed).toBe(1);
    // Just inside the limits: neither.
    const edges = measureDetail(image((x, y) => (nearLips(x, y) ? (top(y) ? 249 : 9) : 128)), landmarks());
    expect(edges).toMatchObject({ lipsClipped: 0, lipsCrushed: 0 });
  });

  it('scores hard edges sharper than soft ones, and a flat region 0', () => {
    const sharp = measureDetail(image(stripes), landmarks()).sharpness;
    const soft = measureDetail(image(wave), landmarks()).sharpness;
    expect(soft).toBeGreaterThan(0);
    expect(sharp).toBeGreaterThan(soft);
    expect(measureDetail(image(() => 128), landmarks()).sharpness).toBe(0);
  });

  it('takes the blurriest region: one flat eye makes the whole score 0', () => {
    const oneFlatEye = image((x, y) => (Math.abs(x - EYES[1].cx) <= 40 && Math.abs(y - EYES[1].cy) <= 20 ? 128 : stripes(x)));
    expect(measureDetail(oneFlatEye, landmarks()).sharpness).toBe(0);
  });

  it('measures grain as the spread of each pixel minus its 3×3 mean', () => {
    // Checkerboard 128 ± 9: centre and diagonals share a value, the 4 sides have the other, so every
    // residual is ±4 × 18 / 9 = ±8 → noise 8 / 255 (less a hair: the 21 × 21 patch has one extra +8).
    const grainy = image((x, y) => ((x + y) % 2 ? 137 : 119));
    expect(measureDetail(grainy, landmarks()).noise).toBeCloseTo(8 / 255, 4);
  });

  it('clamps a cheek patch at the crop edge instead of reading outside it', () => {
    const points = landmarks();
    points[RIGHT_CHEEK] = { x: 0, y: 0 };
    const detail = measureDetail(image((x, y) => ((x + y) % 2 ? 137 : 119)), points);
    expect(Number.isFinite(detail.noise)).toBe(true);
    expect(detail.noise).toBeGreaterThan(0);
  });
});
