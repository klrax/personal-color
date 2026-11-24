// Stage 3.11: the Gaussian read, surface normals and the one-light fit on hand-made grids and
// points, then the whole correction on a synthetic face (contours on ellipses, every mesh point on a
// hemisphere facing the camera) lit evenly, darker around the eyes, or from one side.
import { srgbToLinear } from '../color';
import { pipelineConfig } from '../config';
import { CONTOURS } from '../contours';
import type { Point3 } from '../landmarks';
import { fitLight, lightingCorrection, readAt, surfaceNormals, type Vector } from '../lightingCorrection';
import { LOWER_LIP } from '../lips';
import type { Image } from '../masks';
import { centroid } from '../geometry';
import { cellAt, gridPosition, shadingGrid, type ShadingGrid } from '../shading';
import { SHADING_POPULATION } from '../shadingPopulation';

const settings = pipelineConfig.lightingCorrection;

afterEach(() => jest.restoreAllMocks());

const unit = (v: number[]) => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return v.map((x) => x / length);
};
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe('readAt', () => {
  const map = Float64Array.from({ length: 16 }, (_, cell) => cell); // 4 × 4, value = cell number
  const all = () => true;

  it('weights cells by a Gaussian of their distance in cells', () => {
    // At cell 0's center, with cells 0 and 1 readable: weights 1 and exp(−½).
    const w = Math.exp(-0.5);
    expect(readAt(map, 4, { u: 0.125, v: 0.125 }, (cell) => cell <= 1)).toBeCloseTo((0 + 1 * w) / (1 + w), 12);
    // Halfway between cells 5 and 6 on a symmetric map, the two sides balance.
    const symmetric = Float64Array.from({ length: 16 }, (_, cell) => (cell % 4 < 2 ? 1 : 3));
    expect(readAt(symmetric, 4, { u: 0.5, v: 0.5 }, all)).toBeCloseTo(2, 12);
  });

  it('skips cells beyond the cutoff and cells that are not readable; 0 when none is left', () => {
    expect(readAt(map, 4, { u: 0.125, v: 0.125 }, (cell) => cell === 3)).toBe(0); // 3 cells away > 2.5σ
    expect(readAt(map, 4, { u: 0.125, v: 0.125 }, (cell) => cell === 2)).toBeCloseTo(2, 12); // 2 cells: in
    expect(readAt(map, 4, { u: 0.5, v: 0.5 }, () => false)).toBe(0);
  });
});

// The prototype's normals (full stable sort per point), to check the one-pass selection against.
function sortedNormals(points: Vector[]): number[][] {
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  return points.map((p) => {
    const neighbours = points
      .map((q) => [q, (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2] as const)
      .sort((x, y) => x[1] - y[1])
      .slice(0, settings.normalNeighbours)
      .map(([q]) => q);
    const c = [0, 1, 2].map((k) => mean(neighbours.map((q) => q[k])));
    const cov = [0, 1, 2].map((i) => [0, 1, 2].map((j) => mean(neighbours.map((q) => (q[i] - c[i]) * (q[j] - c[j])))));
    const trace = cov[0][0] + cov[1][1] + cov[2][2];
    const shifted = cov.map((row, i) => row.map((v, j) => (i === j ? trace : 0) - v));
    let v = [0, 0, -1];
    for (let iteration = 0; iteration < 60; iteration += 1) {
      const next = shifted.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
      const norm = Math.hypot(next[0], next[1], next[2]) || 1;
      v = next.map((x) => x / norm);
    }
    return v[2] > 0 ? v.map((x) => -x) : v;
  });
}

const lattice = (z: (x: number, y: number) => number): Vector[] =>
  Array.from({ length: 100 }, (_, i): Vector => {
    const [x, y] = [(i % 10) / 10, Math.floor(i / 10) / 10];
    return [x, y, z(x, y)];
  });

describe('surfaceNormals', () => {
  it('gives a plane its normal, turned to the camera (negative z)', () => {
    const expected = unit([0.3, 0.1, -1]); // z = 0.3x + 0.1y
    for (const normal of surfaceNormals(lattice((x, y) => 0.3 * x + 0.1 * y))) {
      expect(normal[2]).toBeLessThan(0);
      expect(dot(normal, expected)).toBeCloseTo(1, 6);
    }
  });

  it('gives a sphere facing the camera its outward (radial) normals', () => {
    const points = lattice((x, y) => -Math.sqrt(4 - (x - 0.5) ** 2 - (y - 0.5) ** 2)); // radius 2 around (0.5, 0.5, 0)
    surfaceNormals(points).forEach((normal, i) => {
      const [x, y, z] = points[i];
      // Within ~5°: at the lattice corners the neighbours all sit on one side of the point.
      expect(dot(normal, unit([x - 0.5, y - 0.5, z]))).toBeCloseTo(1, 2);
    });
  });

  it('picks the same neighbours as a full stable sort, ties included', () => {
    // A flat lattice: every point has many equally distant neighbours. Bumps make the choice matter.
    const points = lattice((x, y) => ((x * 10 + y * 7) % 3) * 0.05);
    const ours = surfaceNormals(points);
    sortedNormals(points).forEach((normal, i) => normal.forEach((value, axis) => expect(ours[i][axis]).toBeCloseTo(value, 9)));
  });

  it('breaks exact distance ties toward the lower index', () => {
    // 14 points all exactly 3 from the origin (integer offsets), more than the 10 neighbour slots:
    // the first 10 by index must be the ones used.
    const offsets: Vector[] = [
      [3, 0, 0], [2, 2, 1], [2, 1, 2], [1, 2, 2], [-2, 2, 1], [0, 3, 0], [2, -2, 1],
      [0, 0, 3], [-1, 2, 2], [2, 2, -1], [-3, 0, 0], [0, -3, 0], [-2, -2, -1], [0, 0, -3],
    ];
    const points: Vector[] = [[0, 0, 0], ...offsets];
    expect(surfaceNormals(points)[0]).toEqual(sortedNormals(points)[0]);
    const reversed: Vector[] = [[0, 0, 0], ...[...offsets].reverse()]; // other neighbours, other normal
    expect(dot(surfaceNormals(reversed)[0], surfaceNormals(points)[0])).toBeLessThan(0.999);
  });
});

// A hand-made 16 × 20 grid over [−1, 1]² in an unrotated frame with unit eye distance, so landmark
// crop coordinates are frame coordinates.
function handGrid(cells: Float64Array): ShadingGrid {
  return {
    cols: 16,
    rows: 20,
    cells,
    frame: { origin: { x: 0, y: 0 }, cos: 1, sin: 0, eyeDistance: 1 },
    box: { x0: -1, y0: -1, x1: 1, y1: 1 },
  };
}

// 478 points spread over the disk of radius 0.9 (golden-angle spiral) on a unit hemisphere.
const hemisphere: Point3[] = Array.from({ length: 478 }, (_, i) => {
  const r = 0.9 * Math.sqrt((i + 0.5) / 478);
  const t = i * 2.399963;
  const [x, y] = [r * Math.cos(t), r * Math.sin(t)];
  return { x, y, z: -Math.sqrt(1 - x * x - y * y) };
});

describe('fitLight', () => {
  const ambient = 0.6;
  const light = [0.3, -0.2, 0.25]; // + x, + y (down), + toward the camera
  const normals = surfaceNormals(hemisphere.slice(0, 468).map((p): Vector => [p.x, p.y, p.z]));
  const shade = (n: number[]) => ambient + (light[0] * n[0] + light[1] * n[1] - light[2] * n[2]) / Math.hypot(n[0], n[1], n[2]);
  const meanNormal = (indices: readonly number[]) => [0, 1, 2].map((k) => indices.reduce((s, i) => s + normals[i][k], 0) / indices.length);

  // Each cell = log(ambient + n·l) at its mean normal; NaN without enough landmarks.
  function litGrid(): ShadingGrid {
    const grid = handGrid(new Float64Array(320).fill(NaN));
    const members = new Map<number, number[]>();
    hemisphere.slice(0, 468).forEach((p, i) => {
      const cell = cellAt(grid, gridPosition(grid, p));
      members.set(cell, [...(members.get(cell) ?? []), i]);
    });
    members.forEach((indices, cell) => {
      if (cell >= 0 && indices.length >= settings.minLandmarksPerCell) grid.cells[cell] = Math.log(shade(meanNormal(indices)));
    });
    return grid;
  }

  it('recovers a known ambient + light, and reads it at the lower lip and the eyes', () => {
    const fitted = fitLight(litGrid(), hemisphere);
    const strength = Math.hypot(...light);
    expect(fitted?.directionalShare).toBeCloseTo(strength / (strength + ambient), 6);
    expect(fitted?.lipShading).toBeCloseTo(shade(meanNormal(LOWER_LIP)), 6);
    expect(fitted?.eyeShading).toBeCloseTo(shade(meanNormal([...CONTOURS.leftEye, ...CONTOURS.rightEye])), 6);
  });

  it('gives up with fewer than minFitCells usable cells', () => {
    const grid = litGrid();
    const usable = Array.from(grid.cells.keys()).filter((cell) => Number.isFinite(grid.cells[cell]));
    usable.slice(settings.minFitCells - 1).forEach((cell) => (grid.cells[cell] = NaN));
    expect(fitLight(grid, hemisphere)).toBeNull();
  });
});

// Synthetic face, 300 × 300: oval 160 × 200 around (150, 150), eyes 70 px apart at y = 120, irises
// in them, brows above, lips below; every other mesh point inside the oval. z: a hemisphere over the
// oval, 80 px deep, so normals face the camera in the middle and turn out toward the edge.
const SIZE = 300;
const ellipse = (cx: number, cy: number, rx: number, ry: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ x: cx + rx * Math.cos((i / count) * 2 * Math.PI), y: cy + ry * Math.sin((i / count) * 2 * Math.PI) }));
const depth = (x: number, y: number) => -80 * Math.sqrt(Math.max(0, 1 - ((x - 150) / 80) ** 2 - ((y - 150) / 100) ** 2));

function faceLandmarks(): Point3[] {
  const points: Point3[] = Array.from({ length: 478 }, (_, i) => {
    const r = 0.9 * Math.sqrt((i + 0.5) / 478);
    const t = i * 2.399963;
    return { x: 150 + 80 * r * Math.cos(t), y: 150 + 100 * r * Math.sin(t), z: 0 };
  });
  const place = (contour: keyof typeof CONTOURS, positions: { x: number; y: number }[]) =>
    CONTOURS[contour].forEach((index, i) => (points[index] = { ...positions[i % positions.length], z: 0 }));
  place('faceOval', ellipse(150, 150, 80, 100, CONTOURS.faceOval.length - 1));
  place('leftEye', ellipse(185, 120, 15, 6, CONTOURS.leftEye.length));
  place('rightEye', ellipse(115, 120, 15, 6, CONTOURS.rightEye.length));
  place('leftIris', ellipse(185, 120, 5, 5, 4));
  place('rightIris', ellipse(115, 120, 5, 5, 4));
  place('leftEyebrow', ellipse(185, 98, 18, 3, CONTOURS.leftEyebrow.length));
  place('rightEyebrow', ellipse(115, 98, 18, 3, CONTOURS.rightEyebrow.length));
  place('lips', ellipse(150, 200, 25, 8, CONTOURS.lips.length));
  return points.map((p) => ({ ...p, z: depth(p.x, p.y) }));
}

// Gray face: `value(x, y)` (sRGB byte) inside the oval, 40 outside.
function face(value: (x: number, y: number) => number): Image {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i += 1) {
    const [x, y] = [i % SIZE, Math.floor(i / SIZE)];
    const v = ((x - 150) / 80) ** 2 + ((y - 150) / 100) ** 2 <= 1 ? value(x, y) : 40;
    pixels.set([v, v, v, 255], i * 4);
  }
  return { pixels, width: SIZE, height: SIZE };
}

const evenly = () => 150;
// Byte whose linear light is `share` of byte 200's.
const byteFor = (share: number) => {
  let byte = 0;
  while (byte < 255 && srgbToLinear((byte + 1) / 255) <= share * srgbToLinear(200 / 255)) byte += 1;
  return byte;
};

describe('lightingCorrection', () => {
  const landmarks = faceLandmarks();

  it('leaves the lip alone on an evenly lit face; the iris part is the population pattern only', () => {
    const result = lightingCorrection(face(evenly), landmarks);
    expect(result.reason).toBe('ok');
    expect(result.light?.directionalShare).toBeLessThan(1e-6);
    expect(result.lipScale).toBeCloseTo(1, 6);
    expect(result.irisScale).toBeCloseTo(result.directIrisScale, 6);
    expect(result.clamped).toBe(false);
  });

  it('reads the direct part from the population map at both irises, over cells usable in both', () => {
    const image = face((_, y) => (y >= 105 && y <= 135 ? 110 : 150));
    const grid = shadingGrid(image, landmarks, settings.grid);
    if (!grid) throw new Error('no grid');
    const own = (cell: number) => Number.isFinite(grid.cells[cell]);
    const map = Float64Array.from(SHADING_POPULATION.cellMedian, (median, cell) => (own(cell) ? median - grid.cells[cell] : 0));
    const read = (iris: 'leftIris' | 'rightIris') =>
      readAt(map, 16, gridPosition(grid, centroid(CONTOURS[iris].map((i) => landmarks[i]))), (cell) => SHADING_POPULATION.usable[cell] && own(cell));
    expect(lightingCorrection(image, landmarks).directIrisScale).toBeCloseTo(Math.exp((read('leftIris') + read('rightIris')) / 2), 12);
  });

  it('raises the direct iris scale when the skin around the eyes is darker than usual', () => {
    const even = lightingCorrection(face(evenly), landmarks).directIrisScale;
    const darkEyes = lightingCorrection(
      face((_, y) => (y >= 105 && y <= 135 ? 110 : 150)),
      landmarks,
    ).directIrisScale;
    expect(darkEyes).toBeGreaterThan(even * 1.2);
  });

  it('finds directional light on a face lit from one side, and corrects the lip with it', () => {
    // Lambertian hemisphere lit from image right and the front: ambient 0.3 + 0.7 n·l.
    const l = unit([0.8, 0, 0.6]);
    const lit = face((x, y) => {
      const n = unit([(x - 150) / 80, (y - 150) / 100, depth(x, y) / 80]);
      return byteFor(0.3 + 0.7 * Math.max(0, l[0] * n[0] + l[1] * n[1] - l[2] * n[2]));
    });
    const result = lightingCorrection(lit, landmarks);
    expect(result.reason).toBe('ok');
    expect(result.light?.directionalShare).toBeGreaterThan(0.3);
    expect(result.lipScale).toBeCloseTo(1 / (result.light?.lipShading ?? NaN), 9);
    expect(result.irisScale).toBeCloseTo(result.directIrisScale / (result.light?.eyeShading ?? NaN), 9);
  });

  it('uses the direct iris part only when either shading is too low to trust', () => {
    jest.replaceProperty(settings as { minShading: number }, 'minShading', 10);
    const result = lightingCorrection(face(evenly), landmarks);
    expect(result).toMatchObject({ reason: 'shading-too-low', lipScale: 1 });
    expect(result.irisScale).toBe(result.directIrisScale);
  });

  it('needs both shadings above minShading, not just one', () => {
    const l = unit([0, -0.8, 0.6]); // from above: the eyes (higher up) get more light than the lip
    const lit = face((x, y) => {
      const n = unit([(x - 150) / 80, (y - 150) / 100, depth(x, y) / 80]);
      return byteFor(0.3 + 0.7 * Math.max(0, l[0] * n[0] + l[1] * n[1] - l[2] * n[2]));
    });
    const { light } = lightingCorrection(lit, landmarks);
    if (!light) throw new Error('no light');
    expect(Math.abs(light.lipShading - light.eyeShading)).toBeGreaterThan(0.01);
    jest.replaceProperty(settings as { minShading: number }, 'minShading', (light.lipShading + light.eyeShading) / 2);
    expect(lightingCorrection(lit, landmarks)).toMatchObject({ reason: 'shading-too-low', lipScale: 1 });
  });

  it('clamps the scales to scaleRange and says so', () => {
    const { directIrisScale } = lightingCorrection(face(evenly), landmarks);
    jest.replaceProperty(settings as { scaleRange: { min: number; max: number } }, 'scaleRange', { min: 1, max: 1 });
    const result = lightingCorrection(face(evenly), landmarks);
    expect(directIrisScale).not.toBeCloseTo(1, 3); // the population pattern alone moves it
    expect(result).toMatchObject({ irisScale: 1, clamped: true });
  });

  it('makes no correction without a grid (eyes on top of each other)', () => {
    expect(lightingCorrection(face(evenly), landmarks.map(() => ({ x: 150, y: 150, z: 0 })))).toEqual({
      lipScale: 1,
      irisScale: 1,
      clamped: false,
      directIrisScale: 1,
      light: null,
      reason: 'no-grid',
    });
  });
});
