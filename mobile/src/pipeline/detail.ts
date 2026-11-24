// Photo detail (3.15): blown-out / crushed pixels in the eyes and lips, sharpness, cheek noise.
// Raw crop, crop coordinates. Prototype: lib/image/measure-photo-detail.ts.
import { pipelineConfig } from './config';
import { pick } from './contours';
import { boundsOf, convexHull, isPointInPolygon } from './geometry';
import type { Point } from './landmarks';
import { maskWhere, polygonBox, type Image } from './masks';

const settings = pipelineConfig.quality.detail;

export type PhotoDetail = {
  eyesClipped: number; // share of eye pixels with a channel ≥ 250 (blown out, or glasses glare)
  lipsClipped: number;
  lipsCrushed: number; // share of lip pixels with every channel ≤ 8 (lost in shadow)
  sharpness: number; // min over both eyes and the lips
  noise: number; // cheek grain, 0–1 of full scale
};

// Luma on 0–255 bytes (Rec. 601 weights), as the prototype's detail checks.
const lumaAt = (pixels: Uint8Array, offset: number) =>
  0.299 * pixels[offset] + 0.587 * pixels[offset + 1] + 0.114 * pixels[offset + 2];

function std(values: Float64Array): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

type ExposureCounts = { clipped: number; crushed: number; total: number };

// Clipped, crushed and all pixels inside one polygon.
function exposureCounts(image: Image, polygon: readonly Point[]): ExposureCounts {
  const mask = maskWhere(image, polygonBox(polygon), (p) => isPointInPolygon(p, polygon));
  const counts = { clipped: 0, crushed: 0, total: 0 };
  for (let i = 0; i < mask.bits.length; i += 1) {
    if (!mask.bits[i]) continue;
    const offset = ((mask.y0 + Math.floor(i / mask.width)) * image.width + mask.x0 + (i % mask.width)) * 4;
    const max = Math.max(image.pixels[offset], image.pixels[offset + 1], image.pixels[offset + 2]);
    counts.clipped += max >= settings.clippedAt ? 1 : 0;
    counts.crushed += max <= settings.crushedAt ? 1 : 0;
    counts.total += 1;
  }
  return counts;
}

// Shares of clipped and crushed pixels over all the polygons together; 0 when they hold no pixel.
function exposureShares(image: Image, polygons: readonly Point[][]): { clipped: number; crushed: number } {
  const { clipped, crushed, total } = polygons
    .map((polygon) => exposureCounts(image, polygon))
    .reduce((a, b) => ({ clipped: a.clipped + b.clipped, crushed: a.crushed + b.crushed, total: a.total + b.total }));
  return total ? { clipped: clipped / total, crushed: crushed / total } : { clipped: 0, crushed: 0 };
}

// Mean luma of the source pixels [x0, x1) × [y0, y1).
function boxMean(image: Image, x0: number, y0: number, x1: number, y1: number): number {
  let sum = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) sum += lumaAt(image.pixels, (y * image.width + x) * 4);
  }
  return sum / ((x1 - x0) * (y1 - y0));
}

// The region's box resampled (box average) to sharpnessWidthPx wide, then std of a 4-neighbour
// Laplacian at the cells inside the polygon over std of their luma, so resolution and exposure
// cancel. 0 for a tiny or flat region.
function sharpness(image: Image, polygon: readonly Point[]): number {
  const box = boundsOf(polygon);
  const [x0, y0] = [Math.max(0, Math.floor(box.x0)), Math.max(0, Math.floor(box.y0))];
  const [x1, y1] = [Math.min(image.width - 1, Math.ceil(box.x1)), Math.min(image.height - 1, Math.ceil(box.y1))];
  const width = settings.sharpnessWidthPx;
  const scale = (x1 - x0 + 1) / width;
  if (scale <= 0) return 0;
  const height = Math.max(3, Math.round((y1 - y0 + 1) / scale));
  const grid = new Float64Array(width * height);
  const inside = new Uint8Array(width * height);
  const center = { x: 0, y: 0 };
  for (let i = 0; i < grid.length; i += 1) {
    const [gx, gy] = [i % width, Math.floor(i / width)];
    // This cell's source pixels, at least one.
    const sx0 = Math.min(x1, Math.floor(x0 + gx * scale));
    const sy0 = Math.min(y1, Math.floor(y0 + gy * scale));
    const sx1 = Math.min(x1 + 1, Math.max(sx0 + 1, Math.floor(x0 + (gx + 1) * scale)));
    const sy1 = Math.min(y1 + 1, Math.max(sy0 + 1, Math.floor(y0 + (gy + 1) * scale)));
    grid[i] = boxMean(image, sx0, sy0, sx1, sy1);
    center.x = x0 + (gx + 0.5) * scale;
    center.y = y0 + (gy + 0.5) * scale;
    inside[i] = isPointInPolygon(center, polygon) ? 1 : 0;
  }
  const [laplacians, values] = [new Float64Array(grid.length), new Float64Array(grid.length)];
  let count = 0;
  for (let i = 0; i < grid.length; i += 1) {
    const [gx, gy] = [i % width, Math.floor(i / width)];
    if (!inside[i] || gx === 0 || gy === 0 || gx === width - 1 || gy === height - 1) continue;
    laplacians[count] = 4 * grid[i] - grid[i - 1] - grid[i + 1] - grid[i - width] - grid[i + width];
    values[count] = grid[i];
    count += 1;
  }
  if (count < settings.minSharpnessCells) return 0;
  const contrast = std(values.subarray(0, count));
  return contrast > settings.minSharpnessContrast ? std(laplacians.subarray(0, count)) / contrast : 0;
}

// Luma at (x, y) minus the mean of its 3×3 neighbourhood. (x, y) is at least 1 px from the edge.
function residualAt(image: Image, x: number, y: number): number {
  let neighbourhood = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) neighbourhood += lumaAt(image.pixels, ((y + dy) * image.width + x + dx) * 4);
  }
  return lumaAt(image.pixels, (y * image.width + x) * 4) - neighbourhood / 9;
}

// Grain in a square patch around `center`: std of the 3×3 residuals, / 255. 0 for an empty patch.
function patchNoise(image: Image, center: Point, radius: number): number {
  const [x0, y0] = [Math.max(1, Math.round(center.x - radius)), Math.max(1, Math.round(center.y - radius))];
  const x1 = Math.floor(Math.min(image.width - 2, center.x + radius));
  const y1 = Math.floor(Math.min(image.height - 2, center.y + radius));
  const across = x1 - x0 + 1;
  const count = Math.max(0, across) * Math.max(0, y1 - y0 + 1);
  if (count === 0) return 0;
  const residuals = new Float64Array(count);
  for (let i = 0; i < count; i += 1) residuals[i] = residualAt(image, x0 + (i % across), y0 + Math.floor(i / across));
  return std(residuals) / 255;
}

export function measureDetail(image: Image, landmarks: readonly Point[]): PhotoDetail {
  const eyes = [convexHull(pick(landmarks, 'leftEye')), convexHull(pick(landmarks, 'rightEye'))];
  const lips = convexHull(pick(landmarks, 'lips'));
  const eyeExposure = exposureShares(image, eyes);
  const lipExposure = exposureShares(image, [lips]);
  const oval = boundsOf(pick(landmarks, 'faceOval'));
  const radius = (oval.x1 - oval.x0) * settings.noiseRadiusFaceShare;
  const noise = settings.noiseCheeks.map((index) => patchNoise(image, landmarks[index], radius));
  return {
    eyesClipped: eyeExposure.clipped,
    lipsClipped: lipExposure.clipped,
    lipsCrushed: lipExposure.crushed,
    sharpness: Math.min(...eyes.map((eye) => sharpness(image, eye)), sharpness(image, lips)),
    noise: (noise[0] + noise[1]) / 2,
  };
}
