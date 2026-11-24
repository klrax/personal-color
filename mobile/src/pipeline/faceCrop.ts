// Stage 3.4 (pipeline spec): the face crop every per-pixel stage works on. The face-oval box plus a
// margin, clamped to the photo, then scaled so the face is faceWidthPx wide (never enlarged).
// Landmarks come along in crop pixels.
import type { SkImage } from '@shopify/react-native-skia';

import { pipelineConfig } from './config';
import { pick } from './contours';
import type { Point3 } from './landmarks';
import { readRegion, type Rect } from './pixels';

const config = pipelineConfig.faceCrop;

// Cheek edges: the face width is the distance between these two landmarks.
const FACE_EDGES = [234, 454] as const;

export type FaceCrop = {
  pixels: Uint8Array; // RGBA, sRGB, width × height
  width: number;
  height: number;
  region: Rect; // the cropped part of the photo, photo pixels
  scale: number; // crop pixels per photo pixel (≤ 1)
  landmarks: Point3[]; // crop pixels; z scaled the same way
};

// Where to crop and how much to shrink, from landmarks in photo pixels.
export function faceCropGeometry(
  landmarks: Point3[],
  photoWidth: number,
  photoHeight: number,
): { region: Rect; scale: number } {
  const oval = pick(landmarks, 'faceOval');
  const xs = oval.map((point) => point.x);
  const ys = oval.map((point) => point.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const marginX = (maxX - minX) * config.boundingBoxMarginRatio;
  const marginY = (maxY - minY) * config.boundingBoxMarginRatio;
  // Whole pixels, clamped to the photo, at least 1 × 1 (as the prototype).
  const x = Math.max(0, Math.floor(minX - marginX));
  const y = Math.max(0, Math.floor(minY - marginY));
  const right = Math.min(photoWidth, Math.ceil(maxX + marginX));
  const bottom = Math.min(photoHeight, Math.ceil(maxY + marginY));
  const region = { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };

  const [a, b] = FACE_EDGES.map((i) => landmarks[i]);
  const faceWidth = Math.hypot(b.x - a.x, b.y - a.y);
  return { region, scale: Math.min(1, config.faceWidthPx / faceWidth) };
}

// Landmarks from photo pixels to crop pixels.
export function toCropLandmarks(landmarks: Point3[], region: Rect, scale: number): Point3[] {
  return landmarks.map(({ x, y, z }) => ({ x: (x - region.x) * scale, y: (y - region.y) * scale, z: z * scale }));
}

export function cropFace(image: SkImage, landmarks: Point3[]): FaceCrop {
  const { region, scale } = faceCropGeometry(landmarks, image.width(), image.height());
  return {
    pixels: readRegion(image, region, scale),
    width: Math.round(region.width * scale),
    height: Math.round(region.height * scale),
    region,
    scale,
    landmarks: toCropLandmarks(landmarks, region, scale),
  };
}
