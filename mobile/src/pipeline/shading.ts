// Shading grid (3.15 side light and contrast; 3.11 lighting correction at 16 × 20): the face
// split into cols × rows cells in a frame turned to the eye line, each cell's skin brightness as
// log(cell / the face's median cell). Raw crop, crop coordinates. Prototype:
// lib/pipeline/estimate-face-shading.ts (measureShadingGrid).
import { linearLuminanceAt } from './color';
import { pipelineConfig } from './config';
import { pick } from './contours';
import { boundsOf, centroid } from './geometry';
import type { Box, Point } from './landmarks';
import type { Image } from './masks';
import { inSkinArea, skinArea } from './visibility';

const settings = pipelineConfig.quality.shadingGrid;

export type GridSize = { cols: number; rows: number; samplesPerEyeDistance: number };
// Face-aligned frame: origin between the eye centers, x along the eye line, unit = eye distance.
export type Frame = { origin: Point; cos: number; sin: number; eyeDistance: number };
// A place on the grid: 0–1 across and down the face-oval box.
export type GridPosition = { u: number; v: number };
export type ShadingGrid = {
  cols: number;
  rows: number;
  cells: Float64Array; // log(cell / median cell), row by row; NaN where a cell has too little skin
  frame: Frame;
  box: Box; // the face oval's bounds in the frame
};

function eyeFrame(landmarks: readonly Point[]): Frame | null {
  const a = centroid(pick(landmarks, 'rightEye')); // subject's right eye = image left
  const b = centroid(pick(landmarks, 'leftEye'));
  const eyeDistance = Math.hypot(b.x - a.x, b.y - a.y);
  if (eyeDistance <= 0) return null;
  const origin = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return { origin, cos: (b.x - a.x) / eyeDistance, sin: (b.y - a.y) / eyeDistance, eyeDistance };
}

const alignedX = (f: Frame, x: number, y: number) => ((x - f.origin.x) * f.cos + (y - f.origin.y) * f.sin) / f.eyeDistance;
const alignedY = (f: Frame, x: number, y: number) => (-(x - f.origin.x) * f.sin + (y - f.origin.y) * f.cos) / f.eyeDistance;
export const toAligned = (f: Frame, p: Point): Point => ({ x: alignedX(f, p.x, p.y), y: alignedY(f, p.x, p.y) });

export function gridPosition({ frame, box }: ShadingGrid, p: Point): GridPosition {
  const aligned = toAligned(frame, p);
  return { u: (aligned.x - box.x0) / (box.x1 - box.x0), v: (aligned.y - box.y0) / (box.y1 - box.y0) };
}

// Cell number at a grid position; −1 outside the box.
export function cellAt({ cols, rows }: ShadingGrid, { u, v }: GridPosition): number {
  const [col, row] = [Math.floor(u * cols), Math.floor(v * rows)];
  return col < 0 || row < 0 || col >= cols || row >= rows ? -1 : row * cols + col;
}

// Cell number of a crop pixel: its place in the face-oval box (in the aligned frame); −1 outside.
function cellOf(frame: Frame, box: Box, size: GridSize, x: number, y: number): number {
  const col = Math.floor(((alignedX(frame, x, y) - box.x0) / (box.x1 - box.x0)) * size.cols);
  const row = Math.floor(((alignedY(frame, x, y) - box.y0) / (box.y1 - box.y0)) * size.rows);
  return col < 0 || row < 0 || col >= size.cols || row >= size.rows ? -1 : row * size.cols + col;
}

const maxChannelAt = (pixels: Uint8Array, offset: number) => Math.max(pixels[offset], pixels[offset + 1], pixels[offset + 2]);

// null when the eyes coincide or too few cells have enough skin.
export function shadingGrid(image: Image, landmarks: readonly Point[], size: GridSize = settings): ShadingGrid | null {
  const frame = eyeFrame(landmarks);
  if (!frame) return null;
  const area = skinArea(landmarks, 1); // whole oval, eyes / brows / lips cut out
  const box = boundsOf(area.oval.map((p) => toAligned(frame, p)));
  const cellCount = size.cols * size.rows;
  const [sums, counts, capacity] = [new Float64Array(cellCount), new Float64Array(cellCount), new Float64Array(cellCount)];
  const step = Math.max(1, Math.round(frame.eyeDistance / size.samplesPerEyeDistance));
  const across = Math.ceil(image.width / step);
  const samples = across * Math.ceil(image.height / step);
  const point = { x: 0, y: 0 };
  for (let i = 0; i < samples; i += 1) {
    point.x = (i % across) * step;
    point.y = Math.floor(i / across) * step;
    const cell = cellOf(frame, box, size, point.x, point.y);
    if (cell < 0) continue;
    capacity[cell] += 1;
    const offset = (point.y * image.width + point.x) * 4;
    if (!inSkinArea(point, area) || maxChannelAt(image.pixels, offset) >= settings.clippedAt) continue;
    sums[cell] += linearLuminanceAt(image.pixels, offset);
    counts[cell] += 1;
  }
  const enoughSkin = (i: number) => counts[i] >= settings.minCellSkinShare * capacity[i] && counts[i] >= settings.minCellSamples;
  const means = Float64Array.from(sums, (sum, i) => (enoughSkin(i) ? sum / counts[i] : NaN));
  const valid = Array.from(means).filter(Number.isFinite);
  if (valid.length < cellCount * settings.minValidCellShare) return null;
  const faceMedian = [...valid].sort((x, y) => x - y)[Math.floor(valid.length / 2)]; // upper middle, as the prototype
  if (faceMedian <= 0) return null;
  return { cols: size.cols, rows: size.rows, cells: means.map((mean) => Math.log(mean / faceMedian)), frame, box };
}
