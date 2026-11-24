// Stage 3.5 (pipeline spec): how much of the face the photo shows, 0…1, and the `face-hidden` reject
// below 0.7. FaceMesh places all landmarks even on hidden parts, so visibility is the product of
// three measured factors:
//   inFrame:      share of the face-oval hull inside the photo
//   frontFacing:  share left after the head turns (yaw and pitch from landmark depth)
//   unobstructed: share of central-face grid cells whose color matches the face's own skin
// Ported from the prototype's estimate-face-visibility.ts. Everything runs on the face crop (3.4):
// the crop holds the whole face-oval box except where the photo ends, so in-frame shares are the
// same as on the photo.
import { rgbToLab } from './color';
import { pipelineConfig } from './config';
import { pick, type ContourName } from './contours';
import type { FaceCrop } from './faceCrop';
import { clipToRect, convexHull, isPointInPolygon, polygonArea, scaleFromCentroid } from './geometry';
import type { Point, Point3 } from './landmarks';
import type { Rgb } from './masks';

const config = pipelineConfig.visibility;
const grid = config.skinGrid;

// Cheek edges (234 subject's right, 454 left) for yaw, forehead (10) and chin (152) for pitch.
const RIGHT_CHEEK = 234;
const LEFT_CHEEK = 454;
const FOREHEAD = 10;
const CHIN = 152;
const NOSE_TIP = 1;

export type FaceVisibility = {
  overall: number; // inFrame × frontFacing × unobstructed
  inFrame: number;
  frontFacing: number;
  unobstructed: number;
  yawDegrees: number; // positive = subject's left cheek (454) further away
  pitchDegrees: number; // relative to a straight-on face
  leftEye: number; // per region: in-frame share × facing (subject's left / right)
  rightEye: number;
  mouth: number;
  highlightLightness: number; // L* of the 95th-percentile luma over the central face (low light)
  skinColor: Rgb | null; // the face's own skin: mean color of the reference cluster (raw crop, 0–1)
  faceHidden: boolean; // reject: overall below rejectBelow
};

const toDegrees = (radians: number) => (radians * 180) / Math.PI;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

// Share of the contour's hull inside the width × height frame.
export function inFrameRatio(points: readonly Point[], width: number, height: number): number {
  const hull = convexHull(points);
  const total = polygonArea(hull);
  return total > 0 ? clamp01(polygonArea(clipToRect(hull, width, height)) / total) : 0;
}

// Visible share of a roughly round surface turned by `degrees`: 1 facing the camera, 0.5 in profile.
export const turnedVisible = (degrees: number) => (1 + Math.cos((Math.abs(degrees) * Math.PI) / 180)) / 2;

// Yaw and pitch from how much deeper (z) one side of the face is than the other, over its 2D span.
export function estimatePose(landmarks: readonly Point3[]): { yawDegrees: number; pitchDegrees: number } {
  const span = (a: Point3, b: Point3) => Math.hypot(b.x - a.x, b.y - a.y);
  const [right, left, top, chin] = [RIGHT_CHEEK, LEFT_CHEEK, FOREHEAD, CHIN].map((i) => landmarks[i]);
  return {
    yawDegrees: toDegrees(Math.atan2(left.z - right.z, span(right, left))),
    pitchDegrees: toDegrees(Math.atan2(chin.z - top.z, span(top, chin))) - pipelineConfig.pose.pitchBaselineDegrees,
  };
}

// --- Skin grid ---

// Where skin is sampled: the face-oval hull (here shrunk to the central face, so hair at the edges
// and shadow on a turned cheek don't count), minus enlarged eyes, brows and lips (their own checks
// cover them). Also used by the shading grid (shading.ts), with the whole oval.
export type SkinArea = { oval: Point[]; excluded: Point[][] };
type CellBox = { x0: number; y0: number; width: number; height: number };
type Cell = { L: number; a: number; b: number; rgb: Rgb; weight: number; centerY: number };
type LabColor = { L: number; a: number; b: number };

const scaledHull = (landmarks: readonly Point[], contour: ContourName, scale: number) =>
  scaleFromCentroid(convexHull(pick(landmarks, contour)), scale);

export function skinArea(landmarks: readonly Point[], ovalScale: number = grid.centralFaceScale): SkinArea {
  const { eye, brow, lips } = grid.excludedRegionScale;
  return {
    oval: scaledHull(landmarks, 'faceOval', ovalScale),
    excluded: [
      scaledHull(landmarks, 'leftEye', eye),
      scaledHull(landmarks, 'rightEye', eye),
      scaledHull(landmarks, 'leftEyebrow', brow),
      scaledHull(landmarks, 'rightEyebrow', brow),
      scaledHull(landmarks, 'lips', lips),
    ],
  };
}

export const inSkinArea = (point: Point, area: SkinArea) =>
  isPointInPolygon(point, area.oval) && !area.excluded.some((polygon) => isPointInPolygon(point, polygon));

// Mean color of one cell's skin-area samples (every sampleStepPx), adding each sample's luma to
// `lumas`. null when less than minCellCoverage of the cell's samples are skin area.
function sampleCell(crop: FaceCrop, area: SkinArea, box: CellBox, lumas: number[]): Cell | null {
  const step = grid.sampleStepPx;
  const columns = Math.ceil(box.width / step);
  const samples = columns * Math.ceil(box.height / step);
  let red = 0;
  let green = 0;
  let blue = 0;
  let inside = 0;
  for (let i = 0; i < samples; i += 1) {
    const point = { x: box.x0 + (i % columns) * step, y: box.y0 + Math.floor(i / columns) * step };
    if (!inSkinArea(point, area)) continue;
    const offset = (Math.floor(point.y) * crop.width + Math.floor(point.x)) * 4;
    red += crop.pixels[offset];
    green += crop.pixels[offset + 1];
    blue += crop.pixels[offset + 2];
    lumas.push(0.299 * crop.pixels[offset] + 0.587 * crop.pixels[offset + 1] + 0.114 * crop.pixels[offset + 2]);
    inside += 1;
  }
  if (samples === 0 || inside / samples < grid.minCellCoverage) return null;
  const lab = rgbToLab(red / inside / 255, green / inside / 255, blue / inside / 255);
  const rgb = { r: red / inside / 255, g: green / inside / 255, b: blue / inside / 255 };
  return { L: lab.L, a: lab.a, b: lab.b, rgb, weight: inside, centerY: box.y0 + box.height / 2 };
}

// gridSize × gridSize cells over the central face's box (clamped to the crop), row by row.
function sampleGrid(crop: FaceCrop, area: SkinArea): { cells: Cell[]; lumas: number[] } {
  const xs = area.oval.map((p) => p.x);
  const ys = area.oval.map((p) => p.y);
  const minX = Math.max(0, Math.min(...xs));
  const minY = Math.max(0, Math.min(...ys));
  const width = (Math.min(crop.width - 1, Math.max(...xs)) - minX) / grid.gridSize;
  const height = (Math.min(crop.height - 1, Math.max(...ys)) - minY) / grid.gridSize;
  const cells: Cell[] = [];
  const lumas: number[] = [];
  for (let i = 0; i < grid.gridSize ** 2; i += 1) {
    const box = { x0: minX + (i % grid.gridSize) * width, y0: minY + Math.floor(i / grid.gridSize) * height, width, height };
    const cell = sampleCell(crop, area, box, lumas);
    if (cell) cells.push(cell);
  }
  return { cells, lumas };
}

const median = (values: number[]) => [...values].sort((x, y) => x - y)[Math.floor(values.length / 2)];
const chromaDistance = (x: LabColor, y: LabColor) => Math.hypot(x.a - y.a, x.b - y.b);

// The face's own skin: the densest color cluster of cells, not all cells, so a mask or phone over
// much of the face doesn't become the reference. Cells above the nose tip count upperFaceWeight times
// (masks cover the lower face).
function skinCluster(cells: Cell[], noseTipY: number): Cell[] {
  const isNear = (x: Cell, y: Cell) =>
    chromaDistance(x, y) <= grid.maxChromaDistance && Math.abs(x.L - y.L) <= grid.clusterMaxLDistance;
  const weight = (cell: Cell) => cell.weight * (cell.centerY < noseTipY ? grid.upperFaceWeight : 1);
  const densities = cells.map((cell) => cells.filter((other) => isNear(cell, other)).reduce((sum, c) => sum + weight(c), 0));
  const seed = cells[densities.indexOf(Math.max(...densities))];
  return cells.filter((cell) => isNear(seed, cell));
}

const referenceSkin = (cluster: Cell[]): LabColor => ({
  L: median(cluster.map((c) => c.L)),
  a: median(cluster.map((c) => c.a)),
  b: median(cluster.map((c) => c.b)),
});

// Weighted mean color of the cluster's cells.
function clusterColor(cluster: Cell[]): Rgb {
  const total = cluster.reduce((sum, cell) => sum + cell.weight, 0);
  const mean = (channel: keyof Rgb) => cluster.reduce((sum, cell) => sum + cell.rgb[channel] * cell.weight, 0) / total;
  return { r: mean('r'), g: mean('g'), b: mean('b') };
}

const isSkin = (cell: Cell, reference: LabColor) =>
  chromaDistance(cell, reference) <= grid.maxChromaDistance &&
  cell.L >= reference.L - grid.maxDarkerL &&
  cell.L <= reference.L + grid.maxLighterL;

// L* of a gray at the 95th-percentile luma: highlights reach a decent level in good light for any
// skin tone, and stay dim in a dark scene.
function highlightLightness(lumas: number[]): number {
  const sorted = Float64Array.from(lumas).sort();
  const luma = sorted[Math.floor(sorted.length * 0.95)] / 255;
  return rgbToLab(luma, luma, luma).L;
}

export function measureSkinGrid(crop: FaceCrop): { unobstructed: number; highlightLightness: number; skinColor: Rgb | null } {
  const { cells, lumas } = sampleGrid(crop, skinArea(crop.landmarks));
  if (cells.length === 0) return { unobstructed: 0, highlightLightness: 0, skinColor: null };
  const cluster = skinCluster(cells, crop.landmarks[NOSE_TIP].y);
  const reference = referenceSkin(cluster);
  const totalWeight = cells.reduce((sum, cell) => sum + cell.weight, 0);
  const skinWeight = cells.filter((cell) => isSkin(cell, reference)).reduce((sum, cell) => sum + cell.weight, 0);
  return { unobstructed: skinWeight / totalWeight, highlightLightness: highlightLightness(lumas), skinColor: clusterColor(cluster) };
}

// Share of the face-oval hull below the nose tip. Counted as hidden when the lips read as covered:
// the skin grid leaves out the lips and most of the lower face, so it can't see a mask there.
function lowerFaceShare(landmarks: readonly Point[]): number {
  const oval = convexHull(pick(landmarks, 'faceOval'));
  const total = polygonArea(oval);
  if (total === 0) return 0;
  const noseTipY = landmarks[NOSE_TIP].y;
  const minX = Math.min(...oval.map((p) => p.x)) - 1;
  const maxX = Math.max(...oval.map((p) => p.x)) + 1;
  const maxY = Math.max(...oval.map((p) => p.y)) + 1;
  // Shift so the nose tip is y = 0, then keep the part inside a frame below it.
  const below = clipToRect(oval.map((p) => ({ x: p.x - minX, y: p.y - noseTipY })), maxX - minX, maxY - noseTipY);
  return polygonArea(below) / total;
}

// `lipsBlocked` comes from the lip crop (3.9, B4); until then callers pass false.
export function estimateVisibility(crop: FaceCrop, lipsBlocked: boolean): FaceVisibility {
  const { landmarks, width, height } = crop;
  const { yawDegrees, pitchDegrees } = estimatePose(landmarks);
  const inFrame = inFrameRatio(pick(landmarks, 'faceOval'), width, height);
  const frontFacing = turnedVisible(yawDegrees) * turnedVisible(pitchDegrees);
  const skin = measureSkinGrid(crop);
  const unobstructed = skin.unobstructed * (lipsBlocked ? 1 - lowerFaceShare(landmarks) : 1);
  const overall = inFrame * frontFacing * unobstructed;
  const regionVisible = (contour: ContourName, facing: number) =>
    inFrameRatio(pick(landmarks, contour), width, height) * facing;
  return {
    overall,
    inFrame,
    frontFacing,
    unobstructed,
    yawDegrees,
    pitchDegrees,
    // The eye on the side turned away loses visibility first; yaw > 0 turns the subject's left away.
    leftEye: regionVisible('leftEye', yawDegrees > 0 ? turnedVisible(yawDegrees) : 1),
    rightEye: regionVisible('rightEye', yawDegrees < 0 ? turnedVisible(yawDegrees) : 1),
    mouth: regionVisible('lips', frontFacing),
    highlightLightness: skin.highlightLightness,
    skinColor: skin.skinColor,
    faceHidden: overall < config.rejectBelow,
  };
}
