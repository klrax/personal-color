// The lower lip (3.9) and lip redness (3.5) on a face crop. Prototype: extract-lip-region.ts,
// classify-lip-outlier-pixels.ts, remove-lip-outliers.ts, select-lip-core-pixels.ts and
// computeLipRegionRedness in assess-lip-region-confidence.ts.
import { rgbToLab, type Lab } from './color';
import { pipelineConfig } from './config';
import { isPointInPolygon } from './geometry';
import type { Point } from './landmarks';
import {
  brightnessAt,
  colorSum,
  dropPixels,
  maskCount,
  maskedPixels,
  maskedXs,
  maskWhere,
  meanColor,
  polygonBox,
  saturationAt,
  type Image,
  type Mask,
  type Rgb,
} from './masks';

// Lower lip as one closed ring: the outer edge from corner 61 to corner 291, then the inner edge
// back from 308 to 78. Not convex (the seam curves), so it's tested as is, not hulled.
export const LOWER_LIP = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95, 78];

export type LipReading = {
  color: Rgb | null; // mean of the core pixels; null when no lip pixel is left
  lab: Lab | null;
  redness: number; // cleaned lip vs the whole crop
  pixelCount: number; // in the lower-lip mask
  cleanedPixelCount: number; // after shadow removal
};

export function lowerLipMask(image: Image, landmarks: readonly Point[]): Mask {
  const polygon = LOWER_LIP.map((index) => landmarks[index]);
  return maskWhere(image, polygonBox(polygon), (p) => isPointInPolygon(p, polygon));
}

// Mean R − G of the whole crop, 0–1.
function cropRedness(image: Image): number {
  let difference = 0;
  for (let offset = 0; offset < image.pixels.length; offset += 4) difference += image.pixels[offset] - image.pixels[offset + 1];
  return difference / (image.width * image.height) / 255;
}

// (lip R − G) − (crop R − G), 0–1; 0 when there is no lip.
const redness = (lip: Rgb | null, image: Image) => (lip ? lip.r - lip.g - cropRedness(image) : 0);

// 3.5: the lips count as blocked (hand, mask, scarf) when the raw lower lip is barely redder than
// the face.
export function lipsBlocked(image: Image, landmarks: readonly Point[]): boolean {
  const lip = meanColor(colorSum(image, lowerLipMask(image, landmarks)));
  return redness(lip, image) < pipelineConfig.regions.lips.blockedBelowRedness;
}

// The crease and corner shadows: dark AND gray.
function isShadow(pixels: Uint8Array, offset: number): boolean {
  const { shadowMaxBrightness, shadowMaxSaturation } = pipelineConfig.regions.lips;
  return brightnessAt(pixels, offset) <= shadowMaxBrightness && saturationAt(pixels, offset) <= shadowMaxSaturation;
}

// The value at `position` (0-based) in sorted order, read from a 256-bin histogram.
function histogramValueAt(histogram: Uint32Array, position: number): number {
  let seen = 0;
  for (let value = 0; value < 256; value += 1) {
    seen += histogram[value];
    if (seen > position) return value;
  }
  return 255;
}

// Median of each pixel's smallest channel. Channels are whole numbers 0–255, so counting them in
// 256 bins gives the exact median without sorting.
function medianMinChannel(rgb: Uint8Array): number {
  const count = rgb.length / 3;
  if (count === 0) return 0;
  const histogram = new Uint32Array(256);
  for (let i = 0; i < rgb.length; i += 3) histogram[Math.min(rgb[i], rgb[i + 1], rgb[i + 2])] += 1;
  const upper = histogramValueAt(histogram, Math.floor(count / 2));
  return count % 2 === 1 ? upper : (histogramValueAt(histogram, count / 2 - 1) + upper) / 2;
}

// Gloss: lowers all three channels by how far the pixel's smallest channel sits above the median,
// pulling whitish sheen back toward the lip's color. Written through a clamped view of the same
// bytes, so a .5 (median of an even count) rounds as in the prototype's Uint8ClampedArray.
function removeGloss(rgb: Uint8Array): void {
  const baseline = medianMinChannel(rgb);
  const clamped = new Uint8ClampedArray(rgb.buffer, rgb.byteOffset, rgb.length);
  for (let i = 0; i < rgb.length; i += 3) {
    const excess = Math.max(0, Math.min(rgb[i], rgb[i + 1], rgb[i + 2]) - baseline);
    clamped[i] = rgb[i] - excess;
    clamped[i + 1] = rgb[i + 1] - excess;
    clamped[i + 2] = rgb[i + 2] - excess;
  }
}

// Each value's rank (0 = smallest) / count. Ties keep pixel order, like the prototype's stable sort.
function ranks(values: Float64Array): Float64Array {
  const order = Array.from({ length: values.length }, (_, k) => k).sort((a, b) => values[a] - values[b]);
  const rank = new Float64Array(values.length);
  order.forEach((pixel, position) => {
    rank[pixel] = position / values.length;
  });
  return rank;
}

// 3.9 core: the pixel numbers of the top share by L* rank + C* rank (best lit and most colorful).
function corePixels(rgb: Uint8Array): number[] {
  const count = rgb.length / 3;
  const lightness = new Float64Array(count);
  const chroma = new Float64Array(count);
  for (let k = 0; k < count; k += 1) {
    const lab = rgbToLab(rgb[3 * k] / 255, rgb[3 * k + 1] / 255, rgb[3 * k + 2] / 255);
    lightness[k] = lab.L;
    chroma[k] = lab.C;
  }
  const [lightnessRank, chromaRank] = [ranks(lightness), ranks(chroma)];
  const score = (k: number) => lightnessRank[k] + chromaRank[k];
  const keep = Math.max(1, Math.round(count * pipelineConfig.regions.lips.coreTopFraction));
  return Array.from({ length: count }, (_, k) => k)
    .sort((a, b) => score(b) - score(a))
    .slice(0, keep);
}

// Mean color (0–1) of the listed pixels of a packed RGB array; null for none.
function packedMean(rgb: Uint8Array, pixels: readonly number[]): Rgb | null {
  if (pixels.length === 0) return null;
  const sum = { r: 0, g: 0, b: 0 };
  for (const k of pixels) {
    sum.r += rgb[3 * k];
    sum.g += rgb[3 * k + 1];
    sum.b += rgb[3 * k + 2];
  }
  return { r: sum.r / pixels.length / 255, g: sum.g / pixels.length / 255, b: sum.b / pixels.length / 255 };
}

// The lip core: the cleaned lip pixels (packed RGB, gloss corrected), which of them are core, and
// each one's x in the crop (reading stability splits the core into halves).
export type LipCore = { rgb: Uint8Array; core: number[]; xs: number[]; pixelCount: number };

// 3.9: mask → shadows out → gloss corrected → core pixels.
export function lipCore(image: Image, landmarks: readonly Point[]): LipCore {
  const mask = lowerLipMask(image, landmarks);
  const pixelCount = maskCount(mask);
  dropPixels(mask, image, isShadow);
  const rgb = maskedPixels(image, mask);
  removeGloss(rgb);
  return { rgb, core: corePixels(rgb), xs: maskedXs(mask), pixelCount };
}

// Mean color of the core pixels, or of those left (or right) of `splitX`; null for none.
export function coreColor({ rgb, core, xs }: LipCore, side?: { splitX: number; left: boolean }): Rgb | null {
  return packedMean(rgb, side ? core.filter((k) => xs[k] < side.splitX === side.left) : core);
}

// 3.9 on the white-balanced crop: the core's mean color.
export function measureLips(image: Image, landmarks: readonly Point[]): LipReading {
  const lip = lipCore(image, landmarks);
  const { rgb, pixelCount } = lip;
  const cleanedPixelCount = rgb.length / 3;
  const color = coreColor(lip);
  const everyPixel = Array.from({ length: cleanedPixelCount }, (_, k) => k);
  return {
    color,
    lab: color ? rgbToLab(color.r, color.g, color.b) : null,
    redness: redness(packedMean(rgb, everyPixel), image),
    pixelCount,
    cleanedPixelCount,
  };
}
