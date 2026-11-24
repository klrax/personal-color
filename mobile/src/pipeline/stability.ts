// 3.15 reading stability (prototype lib/pipeline/score-reading-stability.ts): how much the raw
// warm/cool and light/deep scores move under small, realistic disturbances of the measurement,
// never how close the reading sits to a season line (a reading near a line is the person's coloring,
// not unreliability). Two groups, each spread around its own mean:
// (a) landmarks shifted ±2% of the eye distance (the regions take in a little skin, teeth or lid),
//     re-running eye whites → white balance → lips → scores on the raw crop scaled to 360 px wide;
// (b) the lip core whole, left half and right half, on the white-balanced crop already measured.
// The prototype's iris variants had no effect (weight 0) and aren't ported.
import { rgbToLab } from './color';
import { pipelineConfig } from './config';
import { pick } from './contours';
import { eyeWhiteToSkin, measureSclera } from './eyes';
import { centroid } from './geometry';
import type { Point3 } from './landmarks';
import { coreColor, lipCore } from './lips';
import type { Image, Rgb } from './masks';
import { lightReference, rawScores } from './scores';
import { whiteBalance } from './whiteBalance';

export type ReadingStability = { warmCool: number; lightDeep: number; variants: number };

export type StabilityInput = {
  crop: Image & { landmarks: Point3[] }; // raw 600 px face crop
  balanced: Image; // the white-balanced crop the lips were measured on
  eyesOpenEnough: boolean;
  skinColor: Rgb | null;
  highlightLightness: number;
  lipScale: number;
  reference: number; // the photo's light (lightReference), for group (b)
};

type Reading = [warmCool: number, lightDeep: number];

const DOWNSCALE_WIDTH = 360;
const SHIFT_EYE_DISTANCE = 0.02;

// Nearest-pixel downscale to `width` (never enlarged), as the prototype.
export function downscale(image: Image, width: number): { image: Image; factor: number } {
  if (image.width <= width) return { image, factor: 1 };
  const factor = image.width / width;
  const height = Math.max(1, Math.round(image.height / factor));
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const sy = Math.min(image.height - 1, Math.floor(y * factor));
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(image.width - 1, Math.floor(x * factor));
      pixels.set(image.pixels.subarray((sy * image.width + sx) * 4, (sy * image.width + sx) * 4 + 4), (y * width + x) * 4);
    }
  }
  return { image: { pixels, width, height }, factor };
}

const readingOf = (color: Rgb | null, lipScale: number, reference: number): Reading | null => {
  const scores = color && rawScores({ color, lab: rgbToLab(color.r, color.g, color.b) }, lipScale, reference);
  return scores && [scores.warmCool, scores.lightDeep];
};

// One shifted variant: the photo pipeline's eye-white → white balance → lip → score chain.
function shiftedReading(input: StabilityInput, image: Image, landmarks: Point3[]): Reading | null {
  const sclera = input.eyesOpenEnough ? measureSclera(image, landmarks) : null;
  const eyeLight = sclera?.color && input.skinColor ? eyeWhiteToSkin(sclera.color, input.skinColor) : null;
  const lit = eyeLight === null || eyeLight >= pipelineConfig.regions.sclera.minEyeWhiteToSkin;
  const eyeWhites = sclera?.usable && lit ? sclera : null;
  const balanced = whiteBalance(image, eyeWhites?.color ?? null);
  // The skin reference doesn't depend on the landmarks: the photo's own is kept (B25).
  const reference = pipelineConfig.scores.lightReferenceSource === 'skin'
    ? input.reference
    : lightReference(eyeWhites?.brightness ?? null, !eyeWhites && balanced.applied ? balanced.illuminant : null, input.highlightLightness);
  return readingOf(coreColor(lipCore(balanced.image, landmarks)), input.lipScale, reference);
}

// Population variance of one axis; 0 for fewer than two readings.
function variance(group: Reading[], axis: 0 | 1): number {
  if (group.length < 2) return 0;
  const mean = group.reduce((sum, r) => sum + r[axis], 0) / group.length;
  return group.reduce((sum, r) => sum + (r[axis] - mean) ** 2, 0) / group.length;
}

// Each group around its own mean: the shifts run at 360 px, the halves at 600 px, and pooling them
// would count that resolution difference as instability on every photo.
export const pooledSpread = (shifted: Reading[], split: Reading[], axis: 0 | 1) =>
  Math.sqrt(variance(shifted, axis) + variance(split, axis));

export function readingStability(input: StabilityInput): ReadingStability | null {
  const { crop } = input;
  const lip = lipCore(input.balanced, crop.landmarks);
  const whole = readingOf(coreColor(lip), input.lipScale, input.reference);
  if (!whole) return null;

  // (a) Shifted, on the downscaled raw crop.
  const { image: small, factor } = downscale(crop, DOWNSCALE_WIDTH);
  const [leftEye, rightEye] = [centroid(pick(crop.landmarks, 'leftEye')), centroid(pick(crop.landmarks, 'rightEye'))];
  const shift = (SHIFT_EYE_DISTANCE * Math.hypot(leftEye.x - rightEye.x, leftEye.y - rightEye.y)) / factor;
  const moved = (dx: number, dy: number) => crop.landmarks.map((p) => ({ x: p.x / factor + dx, y: p.y / factor + dy, z: p.z / factor }));
  const offsets: [number, number][] = [[0, 0], [shift, 0], [-shift, 0], [0, shift], [0, -shift]];
  const shifted = offsets.map(([dx, dy]) => shiftedReading(input, small, moved(dx, dy))).filter((r): r is Reading => r !== null);

  // (b) Lip halves, split at the face mesh's centroid.
  const splitX = centroid(crop.landmarks.slice(0, 468)).x;
  const halves = [true, false].map((left) => readingOf(coreColor(lip, { splitX, left }), input.lipScale, input.reference));
  const split = [whole, ...halves.filter((r): r is Reading => r !== null)];

  const { warmCool, lightDeep } = pipelineConfig.stability.populationStd;
  return {
    warmCool: pooledSpread(shifted, split, 0) / warmCool,
    lightDeep: pooledSpread(shifted, split, 1) / lightDeep,
    variants: shifted.length + split.length,
  };
}
