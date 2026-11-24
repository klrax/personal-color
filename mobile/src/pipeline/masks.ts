// Region masks on the face crop (spec 2), each sized to its region's box. A mask is built by
// testing the pixels in that box; filters clear bytes, never set them.
// Prototype: the extract-*-region.ts and filter-*-pixels.ts files, which copied the image per step.
import { boundsOf, type Circle } from './geometry';
import type { Box, Point } from './landmarks';

export type Image = { pixels: Uint8Array; width: number; height: number }; // RGBA, like FaceCrop
// A region mask: one byte per pixel of the region's box (1 = in the region), placed at (x0, y0) in
// the crop. Sized to the box, so every pass touches only the region's own pixels.
export type Mask = { x0: number; y0: number; width: number; height: number; bits: Uint8Array };
// Channel sums (0–255 values) and pixel count, so per-eye sums can be added before averaging.
export type ColorSum = { r: number; g: number; b: number; count: number };
export type Rgb = { r: number; g: number; b: number }; // 0–1 channels

export const circleBox = (circle: Circle): Box => ({
  x0: circle.x - circle.radius,
  y0: circle.y - circle.radius,
  x1: circle.x + circle.radius,
  y1: circle.y + circle.radius,
});
export const polygonBox = boundsOf;

// The pixels in `box` (clamped to the image; empty when outside it) for which `inside` holds. One
// flat loop over the box; one reused point object, so nothing is allocated per pixel (TS-4).
export function maskWhere(image: Image, box: Box, inside: (point: Point) => boolean): Mask {
  const x0 = Math.max(0, Math.floor(box.x0));
  const y0 = Math.max(0, Math.floor(box.y0));
  const width = Math.max(0, Math.min(image.width - 1, Math.ceil(box.x1)) - x0 + 1);
  const height = Math.max(0, Math.min(image.height - 1, Math.ceil(box.y1)) - y0 + 1);
  const bits = new Uint8Array(width * height);
  const point = { x: 0, y: 0 };
  for (let i = 0; i < bits.length; i += 1) {
    point.x = x0 + (i % width);
    point.y = y0 + Math.floor(i / width);
    bits[i] = inside(point) ? 1 : 0;
  }
  return { x0, y0, width, height, bits };
}

// Byte offset in the image of the mask's i-th pixel.
const imageOffset = (mask: Mask, image: Image, i: number) =>
  ((mask.y0 + Math.floor(i / mask.width)) * image.width + mask.x0 + (i % mask.width)) * 4;

// Brightness and saturation of the pixel at byte `offset` (spec 2), 0–1.
const maxChannel = (pixels: Uint8Array, offset: number) => Math.max(pixels[offset], pixels[offset + 1], pixels[offset + 2]);
const minChannel = (pixels: Uint8Array, offset: number) => Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2]);
export const brightnessAt = (pixels: Uint8Array, offset: number) =>
  (maxChannel(pixels, offset) + minChannel(pixels, offset)) / 2 / 255;
export const saturationAt = (pixels: Uint8Array, offset: number) =>
  (maxChannel(pixels, offset) - minChannel(pixels, offset)) / 255;

// Clears the masked pixels for which `drop(pixels, offset)` holds.
export function dropPixels(mask: Mask, image: Image, drop: (pixels: Uint8Array, offset: number) => boolean): void {
  for (let i = 0; i < mask.bits.length; i += 1) {
    if (mask.bits[i] && drop(image.pixels, imageOffset(mask, image, i))) mask.bits[i] = 0;
  }
}

export function colorSum(image: Image, mask: Mask): ColorSum {
  const sum = { r: 0, g: 0, b: 0, count: 0 };
  for (let i = 0; i < mask.bits.length; i += 1) {
    if (!mask.bits[i]) continue;
    const offset = imageOffset(mask, image, i);
    sum.r += image.pixels[offset];
    sum.g += image.pixels[offset + 1];
    sum.b += image.pixels[offset + 2];
    sum.count += 1;
  }
  return sum;
}

export const maskCount = (mask: Mask) => mask.bits.reduce((count, bit) => count + bit, 0);

// The masked pixels' colors, packed [r0, g0, b0, r1, g1, b1, …] (0–255): a copy that later steps
// can change (lip gloss correction) and rank pixel by pixel (lip core).
export function maskedPixels(image: Image, mask: Mask): Uint8Array {
  const rgb = new Uint8Array(maskCount(mask) * 3);
  let next = 0;
  for (let i = 0; i < mask.bits.length; i += 1) {
    if (!mask.bits[i]) continue;
    const offset = imageOffset(mask, image, i);
    rgb[next] = image.pixels[offset];
    rgb[next + 1] = image.pixels[offset + 1];
    rgb[next + 2] = image.pixels[offset + 2];
    next += 3;
  }
  return rgb;
}

// The x (image column) of each masked pixel, in maskedPixels' order.
export function maskedXs(mask: Mask): number[] {
  const xs: number[] = [];
  for (let i = 0; i < mask.bits.length; i += 1) if (mask.bits[i]) xs.push(mask.x0 + (i % mask.width));
  return xs;
}

export const addSums =(a: ColorSum, b: ColorSum): ColorSum => ({
  r: a.r + b.r,
  g: a.g + b.g,
  b: a.b + b.b,
  count: a.count + b.count,
});

// Mean color as 0–1 channels; null when the region is empty.
export const meanColor = (sum: ColorSum): Rgb | null =>
  sum.count === 0 ? null : { r: sum.r / sum.count / 255, g: sum.g / sum.count / 255, b: sum.b / sum.count / 255 };
