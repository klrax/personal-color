// Side light, contrast and backlight (and the shading grid under them) on a synthetic crop: a face
// oval with eyes, lit evenly or brighter on one side, in front of a dark or bright background.
import { srgbToLinear } from '../color';
import { CONTOURS, type ContourName } from '../contours';
import type { Point } from '../landmarks';
import { measureLighting } from '../lighting';
import type { Image } from '../masks';
import { shadingGrid } from '../shading';

const SIZE = 300;
const CENTER = 150; // face oval center, and the point between the eyes in x

const ellipse = (cx: number, cy: number, rx: number, ry: number, count: number): Point[] =>
  Array.from({ length: count }, (_, i) => {
    const t = (i / count) * 2 * Math.PI;
    return { x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) };
  });

// Face oval 160 × 200 px; eyes 70 px apart. Brows and lips stay at (0, 0), outside the face.
function landmarks(ovalScale = 1, eyeGap = 35): Point[] {
  const points: Point[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
  const place = (contour: ContourName, positions: Point[]) =>
    CONTOURS[contour].forEach((index, i) => {
      points[index] = positions[i];
    });
  place('faceOval', ellipse(CENTER, CENTER, 80 * ovalScale, 100 * ovalScale, CONTOURS.faceOval.length));
  place('leftEye', ellipse(CENTER + eyeGap, 120, 15, 6, CONTOURS.leftEye.length));
  place('rightEye', ellipse(CENTER - eyeGap, 120, 15, 6, CONTOURS.rightEye.length));
  return points;
}

const insideOval = (x: number, y: number) => ((x - CENTER) / 80) ** 2 + ((y - CENTER) / 100) ** 2 <= 1;

// Gray image: `face(x)` inside the oval, `background` outside.
function image(face: (x: number) => number, background = 40): Image {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i += 1) {
    const [x, y] = [i % SIZE, Math.floor(i / SIZE)];
    const value = insideOval(x, y) ? face(x) : background;
    pixels.set([value, value, value, 255], i * 4);
  }
  return { pixels, width: SIZE, height: SIZE };
}

const even = () => 150;
const brighterRight = (x: number) => (x >= CENTER ? 200 : 100);
const linear = (byte: number) => srgbToLinear(byte / 255);

describe('shadingGrid', () => {
  it('gives every skin cell 0 (log of 1) on an evenly lit face, and NaN where there is too little skin', () => {
    const grid = shadingGrid(image(even), landmarks());
    expect(grid).not.toBeNull();
    const cells = Array.from(grid!.cells);
    expect(cells.filter(Number.isFinite).every((value) => Math.abs(value) < 1e-12)).toBe(true);
    expect(cells.some(Number.isNaN)).toBe(true); // the oval's corners in its box
  });

  it('skips blown-out samples instead of counting them as bright skin', () => {
    const grid = shadingGrid(image((x) => (x >= CENTER ? 255 : 150)), landmarks());
    expect(Array.from(grid!.cells).filter(Number.isFinite).every((value) => Math.abs(value) < 1e-12)).toBe(true);
  });

  it('is null when the eyes coincide', () => {
    expect(shadingGrid(image(even), landmarks(1, 0))).toBeNull();
  });
});

describe('measureLighting', () => {
  it('reads no side light and no contrast on an evenly lit face', () => {
    const { sideLight, contrast } = measureLighting(image(even), landmarks());
    expect(sideLight).toBeCloseTo(0, 10);
    expect(contrast).toBeCloseTo(0, 10);
  });

  it('reads side light as log(right / left) in linear light, positive when the image right is brighter', () => {
    const expected = Math.log(linear(200) / linear(100));
    const right = measureLighting(image(brighterRight), landmarks());
    expect(right.sideLight).toBeCloseTo(expected, 6);
    const left = measureLighting(image((x) => brighterRight(2 * CENTER - 1 - x)), landmarks());
    expect(left.sideLight).toBeCloseTo(-expected, 6);
    // Half the cells on each level: p90 − p10 spans both.
    expect(right.contrast).toBeCloseTo(expected, 6);
  });

  it('reads contrast as p90 − p10 of the grid cells, whatever their order', () => {
    // Brightness rising left to right: cells differ by column, so grid order isn't value order.
    const ramp = image((x) => Math.round(60 + (x - 70) * 1.1));
    const cells = Float64Array.from(Array.from(shadingGrid(ramp, landmarks())!.cells).filter(Number.isFinite)).sort();
    const expected = cells[Math.floor(cells.length * 0.9)] - cells[Math.floor(cells.length * 0.1)];
    expect(expected).toBeGreaterThan(0.5);
    expect(measureLighting(ramp, landmarks()).contrast).toBeCloseTo(expected, 10);
  });

  it('reads backlight as background p75 over face p95, in linear light', () => {
    expect(measureLighting(image(even, 150), landmarks()).backlight).toBeCloseTo(1, 10);
    const backlit = measureLighting(image(() => 128, 255), landmarks()).backlight;
    expect(backlit).toBeCloseTo(linear(255) / linear(128), 6);
  });

  it('has no backlight reading when the face fills the crop', () => {
    // Oval × 2.5, grown × 1.15 for the background test: covers the whole 300 px crop.
    expect(measureLighting(image(even), landmarks(2.5)).backlight).toBeNull();
  });

  it('is all null without a shading grid', () => {
    expect(measureLighting(image(even), landmarks(1, 0))).toEqual({ sideLight: null, contrast: null, backlight: null });
  });
});
