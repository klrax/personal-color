// Lighting a user can fix (3.15), measured relative to the face so skin tone doesn't read as
// lighting. Raw crop, crop coordinates. Prototype: lib/pipeline/assess-lighting-conditions.ts.
import { linearLuminanceAt } from './color';
import { pipelineConfig } from './config';
import { pick } from './contours';
import { convexHull, isPointInPolygon, scaleFromCentroid } from './geometry';
import type { Point } from './landmarks';
import type { Image } from './masks';
import { shadingGrid, type ShadingGrid } from './shading';

const quality = pipelineConfig.quality;

export type LightingConditions = {
  // Log brightness of the grid columns just right of the face's center minus those just left
  // (inner columns only: hair over an outer cheek isn't side light). + = brighter on image right.
  sideLight: number | null;
  contrast: number | null; // p90 − p10 of the grid: how hard the light is
  backlight: number | null; // background p75 / face-highlight p95
};

// Mean of the finite cells in `count` columns starting at `from`; NaN when there are none.
function columnsMean(grid: ShadingGrid, from: number, count: number): number {
  const values = Array.from(grid.cells).filter((value, i) => Number.isFinite(value) && i % grid.cols >= from && i % grid.cols < from + count);
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function sideLight(grid: ShadingGrid): number | null {
  const middle = grid.cols / 2;
  const side = columnsMean(grid, middle, quality.sideLightColumns) - columnsMean(grid, middle - quality.sideLightColumns, quality.sideLightColumns);
  return Number.isFinite(side) ? side : null;
}

// A typed array's sort() is numeric (a plain array's default sort compares as strings).
const quantile = (values: Float64Array, q: number) => values.sort()[Math.floor(values.length * q)];

function contrast(grid: ShadingGrid): number {
  const sorted = Float64Array.from(Array.from(grid.cells).filter(Number.isFinite)).sort();
  const { low, high } = quality.contrastQuantiles;
  return sorted[Math.floor(sorted.length * high)] - sorted[Math.floor(sorted.length * low)];
}

// Background brightness (outside the oval × 1.15, top 60% of the crop) over the face's highlights
// (inside the oval × 0.7). Highlights reach similar levels for any skin tone in decent light; the
// face's median would flag deep skin as backlit. null when the face fills the crop.
function backlight(image: Image, landmarks: readonly Point[]): number | null {
  const settings = quality.backlight;
  const oval = convexHull(pick(landmarks, 'faceOval'));
  const [inner, outer] = [scaleFromCentroid(oval, settings.faceScale), scaleFromCentroid(oval, settings.backgroundScale)];
  const step = Math.max(1, Math.round(Math.sqrt((image.width * image.height) / settings.targetSamples)));
  const across = Math.ceil(image.width / step);
  const samples = across * Math.ceil(image.height / step);
  const [face, background] = [new Float64Array(samples), new Float64Array(samples)];
  let faceCount = 0;
  let backgroundCount = 0;
  const point = { x: 0, y: 0 };
  for (let i = 0; i < samples; i += 1) {
    point.x = (i % across) * step;
    point.y = Math.floor(i / across) * step;
    const luminance = linearLuminanceAt(image.pixels, (point.y * image.width + point.x) * 4);
    if (isPointInPolygon(point, inner)) {
      face[faceCount] = luminance;
      faceCount += 1;
    } else if (point.y < image.height * settings.backgroundTopShare && !isPointInPolygon(point, outer)) {
      background[backgroundCount] = luminance;
      backgroundCount += 1;
    }
  }
  if (backgroundCount < settings.minBackgroundSamples || faceCount === 0) return null;
  const highlight = quantile(face.subarray(0, faceCount), settings.faceQuantile);
  return highlight > 0 ? quantile(background.subarray(0, backgroundCount), settings.backgroundQuantile) / highlight : null;
}

// All null when there is no shading grid, as in the prototype.
export function measureLighting(image: Image, landmarks: readonly Point[]): LightingConditions {
  const grid = shadingGrid(image, landmarks);
  if (!grid) return { sideLight: null, contrast: null, backlight: null };
  return { sideLight: sideLight(grid), contrast: contrast(grid), backlight: backlight(image, landmarks) };
}
