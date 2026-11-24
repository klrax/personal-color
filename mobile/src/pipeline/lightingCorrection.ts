// Lighting correction (3.11) on the raw crop: how much the light, not the person, makes the lower lip
// and the eyes darker or brighter than the face, as scales on their luminance. lipScale feeds
// light/deep (3.12); irisScale only feeds confidence. Both come from the 16 × 20 shading grid:
// - direct: this photo's grid against the population's typical face, read next to each iris;
// - light direction: one light fitted to the grid as ambient + n·l, n = surface normals from the 3D
//   landmarks, then read at the lower lip and the eyes.
// Prototype: lib/pipeline/lighting-correction.ts and estimate-face-shading.ts.
import { pipelineConfig } from './config';
import { CONTOURS, pick } from './contours';
import { centroid } from './geometry';
import type { Point3 } from './landmarks';
import { LOWER_LIP } from './lips';
import type { Image } from './masks';
import { cellAt, gridPosition, shadingGrid, toAligned, type GridPosition, type ShadingGrid } from './shading';
import { SHADING_POPULATION } from './shadingPopulation';

const settings = pipelineConfig.lightingCorrection;
const MESH_POINTS = 468; // normals use the face mesh, not the 10 iris points

export type Vector = [number, number, number];

// Predicted brightness relative to the face's median (ambient + n·l): > 1 = the light favors that spot.
export type Light = { directionalShare: number; lipShading: number; eyeShading: number };

export type LightingCorrection = {
  lipScale: number; // × lip luminance in light/deep
  irisScale: number; // confidence only
  clamped: boolean; // a scale hit scaleRange
  directIrisScale: number; // the direct part of irisScale, for diagnostics
  light: Light | null; // null: no grid, or too few cells for the fit
  // 'ok': both parts used. Otherwise the part left out: 'no-grid' (no correction at all),
  // 'too-few-fit-cells' or 'shading-too-low' (direct iris part only; lipScale 1).
  reason: 'ok' | 'no-grid' | 'too-few-fit-cells' | 'shading-too-low';
};

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

// A log correction map read at a grid position: Gaussian-weighted mean (σ in cells) of the readable
// cells within cutoffSigmas σ. 0 when none is near.
export function readAt(map: Float64Array, cols: number, position: GridPosition, readable: (cell: number) => boolean): number {
  const { sigmaCells, cutoffSigmas } = settings;
  let total = 0;
  let weight = 0;
  for (let cell = 0; cell < map.length; cell += 1) {
    if (!readable(cell)) continue;
    const du = ((cell % cols) + 0.5 - position.u * cols) / sigmaCells;
    const dv = (Math.floor(cell / cols) + 0.5 - position.v * (map.length / cols)) / sigmaCells;
    const d2 = du * du + dv * dv;
    if (d2 > cutoffSigmas * cutoffSigmas) continue;
    const w = Math.exp(-d2 / 2);
    total += w * map[cell];
    weight += w;
  }
  return weight ? total / weight : 0;
}

// Direct part: population median − this photo's cell (positive where the photo is darker than
// typical), read at both iris centers over cells that are skin in the population and valid here.
function directIrisScale(grid: ShadingGrid, landmarks: readonly Point3[]): number {
  const { cellMedian, usable } = SHADING_POPULATION;
  const own = (cell: number) => Number.isFinite(grid.cells[cell]);
  const map = Float64Array.from(cellMedian, (median, cell) => (own(cell) ? median - grid.cells[cell] : 0));
  const readable = (cell: number) => usable[cell] && own(cell);
  const eyes = (['leftIris', 'rightIris'] as const).map((iris) => gridPosition(grid, centroid(pick(landmarks, iris))));
  return Math.exp(mean(eyes.map((eye) => readAt(map, grid.cols, eye, readable))));
}

// Each point's surface normal: the smallest-variance direction of the point and its nearest
// neighbours (normalNeighbours in all, ties to the lower index, as the prototype's stable sort),
// turned to face the camera (smaller z = closer, so a facing normal has negative z).
export function surfaceNormals(points: readonly Vector[]): Vector[] {
  const k = Math.min(settings.normalNeighbours, points.length);
  return points.map((p) => {
    // Running selection of the k nearest, kept sorted by distance.
    const nearest: number[] = [];
    const distances: number[] = [];
    points.forEach((q, index) => {
      const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2;
      if (nearest.length === k && d >= distances[k - 1]) return;
      let at = nearest.length;
      while (at > 0 && distances[at - 1] > d) at -= 1; // after equal distances: earlier index first
      nearest.splice(at, 0, index);
      distances.splice(at, 0, d);
      if (nearest.length > k) [nearest.length, distances.length] = [k, k];
    });
    const neighbours = nearest.map((index) => points[index]);
    const c = [0, 1, 2].map((axis) => mean(neighbours.map((q) => q[axis])));
    const cov = [0, 1, 2].map((i) => [0, 1, 2].map((j) => mean(neighbours.map((q) => (q[i] - c[i]) * (q[j] - c[j])))));
    // Smallest eigenvector: power iteration on (trace·I − cov), whose largest it is.
    const trace = cov[0][0] + cov[1][1] + cov[2][2];
    const shifted = cov.map((row, i) => row.map((value, j) => (i === j ? trace : 0) - value));
    let v: number[] = [0, 0, -1];
    for (let iteration = 0; iteration < 60; iteration += 1) {
      const next = shifted.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
      const norm = Math.hypot(next[0], next[1], next[2]) || 1;
      v = next.map((value) => value / norm);
    }
    return (v[2] > 0 ? v.map((value) => -value) : v) as Vector;
  });
}

// Elimination step: row −= f × pivot row (from the pivot column on), on both sides.
function subtractRow(ata: number[][], atb: number[], row: number, pivot: number, f: number) {
  for (let j = pivot; j < ata.length; j += 1) ata[row][j] -= f * ata[pivot][j];
  atb[row] -= f * atb[pivot];
}

// Least squares for a small system: normal equations, Gaussian elimination.
function leastSquares(rows: number[][], targets: number[]): number[] {
  const k = rows[0].length;
  const ata = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => rows.reduce((sum, row) => sum + row[i] * row[j], 0)));
  const atb = Array.from({ length: k }, (_, i) => rows.reduce((sum, row, n) => sum + row[i] * targets[n], 0));
  for (let col = 0; col < k; col += 1) {
    const pivot = ata[col][col] || 1e-12;
    for (let row = col + 1; row < k; row += 1) subtractRow(ata, atb, row, col, ata[row][col] / pivot);
  }
  const x = new Array<number>(k).fill(0);
  for (let row = k - 1; row >= 0; row -= 1) {
    let sum = atb[row];
    for (let j = row + 1; j < k; j += 1) sum -= ata[row][j] * x[j];
    x[row] = sum / (ata[row][row] || 1e-12);
  }
  return x;
}

// One light: exp(cell) ≈ ambient + n·l over cells with at least minLandmarksPerCell mesh points,
// n = the cell's mean normal (z flipped so +z faces the camera). null with fewer than minFitCells.
export function fitLight(grid: ShadingGrid, landmarks: readonly Point3[]): Light | null {
  const mesh = landmarks.slice(0, MESH_POINTS);
  const points = mesh.map((p): Vector => {
    const aligned = toAligned(grid.frame, p);
    return [aligned.x, aligned.y, p.z / grid.frame.eyeDistance];
  });
  const normals = surfaceNormals(points);
  const sums = new Float64Array(grid.cells.length * 3);
  const counts = new Float64Array(grid.cells.length);
  mesh.forEach((p, i) => {
    const cell = cellAt(grid, gridPosition(grid, p));
    if (cell < 0) return;
    for (let axis = 0; axis < 3; axis += 1) sums[cell * 3 + axis] += normals[i][axis];
    counts[cell] += 1;
  });
  const rows: number[][] = [];
  const targets: number[] = [];
  grid.cells.forEach((value, cell) => {
    if (!Number.isFinite(value) || counts[cell] < settings.minLandmarksPerCell) return;
    const [x, y, z] = [sums[cell * 3], sums[cell * 3 + 1], sums[cell * 3 + 2]];
    const length = Math.hypot(x, y, z);
    rows.push([1, x / length, y / length, -z / length]);
    targets.push(Math.exp(value));
  });
  if (rows.length < settings.minFitCells) return null;

  const [ambient, lx, ly, lz] = leastSquares(rows, targets);
  const shadingAt = (indices: readonly number[]) => {
    const [x, y, z] = [0, 1, 2].map((axis) => mean(indices.map((index) => normals[index][axis])));
    return ambient + (lx * x + ly * y - lz * z) / Math.hypot(x, y, z);
  };
  const directional = Math.hypot(lx, ly, lz);
  return {
    directionalShare: directional / (directional + Math.abs(ambient)),
    lipShading: shadingAt(LOWER_LIP),
    eyeShading: shadingAt([...CONTOURS.leftEye, ...CONTOURS.rightEye]),
  };
}

// `landmarks`: crop coordinates with depth (FaceCrop.landmarks).
export function lightingCorrection(image: Image, landmarks: readonly Point3[]): LightingCorrection {
  const grid = shadingGrid(image, landmarks, settings.grid);
  if (!grid) return { lipScale: 1, irisScale: 1, clamped: false, directIrisScale: 1, light: null, reason: 'no-grid' };
  const direct = directIrisScale(grid, landmarks);
  const light = fitLight(grid, landmarks);
  // The light-direction part needs both shadings usable, as when it was measured.
  const useLight = light !== null && light.lipShading > settings.minShading && light.eyeShading > settings.minShading;
  const rawLip = useLight ? 1 / light.lipShading : 1;
  const rawIris = direct * (useLight ? 1 / light.eyeShading : 1);
  const { min, max } = settings.scaleRange;
  const clamp = (value: number) => Math.min(max, Math.max(min, value));
  return {
    lipScale: clamp(rawLip),
    irisScale: clamp(rawIris),
    clamped: clamp(rawLip) !== rawLip || clamp(rawIris) !== rawIris,
    directIrisScale: direct,
    light,
    reason: light === null ? 'too-few-fit-cells' : useLight ? 'ok' : 'shading-too-low',
  };
}
