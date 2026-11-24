// Stage 3.2 (pipeline spec): find faces with MediaPipe's face detector, then 478 landmarks for the
// main face with FaceMesh-V2. The math (anchors, decoding, overlap removal, crop geometry, mapping
// back) is plain functions, tested with fake model outputs; detectFaces, detectLandmarks,
// faceLandmarks and findFace add the Skia drawing and the model calls.
import { ClipOp, Skia, type SkCanvas, type SkImage } from '@shopify/react-native-skia';

import { pipelineConfig } from './config';
import { pick } from './contours';
import { boundsOf, centroid } from './geometry';
import { drawSmooth, renderPixels } from './pixels';

const config = pipelineConfig.landmarks;
const DETECTOR_SIZE = 128;
const LANDMARK_SIZE = 256;
const LANDMARK_COUNT = 478;

export type Point = { x: number; y: number };
export type Point3 = { x: number; y: number; z: number };
export type Box = { x0: number; y0: number; x1: number; y1: number };
// Photo pixels. Key points 0 and 1 are the eyes.
export type DetectedFace = { score: number; box: Box; keypoints: Point[] };

// The part of a react-native-fast-tflite model we use, so tests can pass fakes.
export type Model = {
  readonly outputs: readonly { name: string }[];
  runSync(input: ArrayBuffer[]): ArrayBuffer[];
};

export type FaceResult =
  | { ok: true; face: DetectedFace; faceCount: number; landmarks: Point3[]; presence: number }
  | { ok: false; reason: 'no-face' };

// One anchor grid: `perCell` anchors on the center of each cell of a (128 / stride)² grid, row by
// row (anchor i belongs to cell ⌊i / perCell⌋).
function anchorGrid(stride: number, perCell: number): Point[] {
  const cells = DETECTOR_SIZE / stride;
  return Array.from({ length: cells * cells * perCell }, (_, i) => {
    const cell = Math.floor(i / perCell);
    return { x: ((cell % cells) + 0.5) / cells, y: (Math.floor(cell / cells) + 0.5) / cells };
  });
}

// Step 2: 16×16 grid × 2 anchors (stride 8), then 8×8 × 6 (stride 16); centers only, 0…1.
export const ANCHORS: readonly Point[] = [...anchorGrid(8, 2), ...anchorGrid(16, 6)];

export const sigmoid = (logit: number) => 1 / (1 + Math.exp(-Math.max(-100, Math.min(100, logit))));

// Step 1: the photo scaled to fit the square detector input, keeping its aspect ratio, centered.
export type Letterbox = { scale: number; padX: number; padY: number };
export function letterbox(width: number, height: number): Letterbox {
  const scale = DETECTOR_SIZE / Math.max(width, height);
  return { scale, padX: (DETECTOR_SIZE - width * scale) / 2, padY: (DETECTOR_SIZE - height * scale) / 2 };
}

// Step 3: detector outputs → faces in photo pixels with scores above the threshold, best first.
export function decodeDetections(regressors: Float32Array, classificators: Float32Array, fit: Letterbox): DetectedFace[] {
  const toPhoto = (u: number, v: number): Point => ({
    x: (u * DETECTOR_SIZE - fit.padX) / fit.scale,
    y: (v * DETECTOR_SIZE - fit.padY) / fit.scale,
  });
  const faces: DetectedFace[] = [];
  ANCHORS.forEach((anchor, i) => {
    const score = sigmoid(classificators[i]);
    if (score <= config.faceScoreThreshold) return;
    const r = (k: number) => regressors[i * 16 + k] / DETECTOR_SIZE;
    const cx = anchor.x + r(0);
    const cy = anchor.y + r(1);
    const topLeft = toPhoto(cx - r(2) / 2, cy - r(3) / 2);
    const bottomRight = toPhoto(cx + r(2) / 2, cy + r(3) / 2);
    const keypoints = [0, 1, 2, 3, 4, 5].map((k) => toPhoto(anchor.x + r(4 + 2 * k), anchor.y + r(5 + 2 * k)));
    faces.push({ score, box: { x0: topLeft.x, y0: topLeft.y, x1: bottomRight.x, y1: bottomRight.y }, keypoints });
  });
  return faces.sort((a, b) => b.score - a.score);
}

const area = (box: Box) => (box.x1 - box.x0) * (box.y1 - box.y0);

// Intersection over union of two boxes: 0 = apart, 1 = identical.
export function overlap(a: Box, b: Box): number {
  const width = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const height = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const intersection = width * height;
  return intersection / (area(a) + area(b) - intersection);
}

// Step 4: plain non-maximum suppression on faces sorted best first; keeps at most maxFaces.
export function removeOverlaps(faces: DetectedFace[]): DetectedFace[] {
  const kept: DetectedFace[] = [];
  for (const face of faces) {
    if (kept.length === config.maxFaces) break;
    if (kept.every((other) => overlap(other.box, face.box) <= config.overlapThreshold)) kept.push(face);
  }
  return kept;
}

// Step 5: the largest box.
export function mainFace(faces: DetectedFace[]): DetectedFace | undefined {
  return faces.reduce<DetectedFace | undefined>(
    (best, face) => (!best || area(face.box) > area(best.box) ? face : best),
    undefined,
  );
}

// Step 6: the rotated square around the face that the landmark model sees (photo pixels, radians).
export type LandmarkCrop = { center: Point; angle: number; side: number };
export function landmarkCrop(face: DetectedFace): LandmarkCrop {
  const [eye0, eye1] = face.keypoints;
  const { x0, y0, x1, y1 } = face.box;
  return {
    center: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 },
    angle: Math.atan2(eye1.y - eye0.y, eye1.x - eye0.x),
    side: Math.max(x1 - x0, y1 - y0) * config.cropScale,
  };
}

// Step 7: landmark output (crop pixels) → photo pixels: center + R(angle) · k · ((u, v) − 128),
// z × k, with k = side / 256.
export function mapLandmarks(raw: Float32Array, crop: LandmarkCrop): Point3[] {
  const k = crop.side / LANDMARK_SIZE;
  const half = LANDMARK_SIZE / 2;
  const cos = Math.cos(crop.angle);
  const sin = Math.sin(crop.angle);
  const points: Point3[] = [];
  for (let p = 0; p < LANDMARK_COUNT; p += 1) {
    const u = raw[p * 3] - half;
    const v = raw[p * 3 + 1] - half;
    points.push({
      x: crop.center.x + k * (cos * u - sin * v),
      y: crop.center.y + k * (sin * u + cos * v),
      z: raw[p * 3 + 2] * k,
    });
  }
  return points;
}

// Model input: RGB floats (value × scale + offset) from RGBA bytes.
function toTensor(rgba: Uint8Array, scale: number, offset: number): ArrayBuffer {
  const out = new Float32Array((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    out[j] = rgba[i] * scale + offset;
    out[j + 1] = rgba[i + 1] * scale + offset;
    out[j + 2] = rgba[i + 2] * scale + offset;
  }
  return out.buffer;
}

function output(model: Model, outputs: ArrayBuffer[], name: string): Float32Array {
  const index = model.outputs.findIndex((tensor) => tensor.name === name);
  if (index < 0) throw new Error(`Model has no output named ${name}`);
  return new Float32Array(outputs[index]);
}

// The photo moved up and left by `shift` px, for the landmark shift check (3.15): the same as a
// copy without its first `shift` rows and columns, but drawn through a clip, so no second
// full-size photo is made. Faces and landmarks found this way are in the shifted photo's pixels.
// shift 0 is the photo itself.
const shiftedSize = (image: SkImage, shift: number) => ({ width: image.width() - shift, height: image.height() - shift });

function drawShifted(canvas: SkCanvas, image: SkImage, shift: number): void {
  if (shift > 0) {
    const { width, height } = shiftedSize(image, shift);
    canvas.clipRect(Skia.XYWHRect(0, 0, width, height), ClipOp.Intersect, false);
    canvas.translate(-shift, -shift);
  }
  drawSmooth(canvas, image);
}

// Steps 1–4 on a photo: up to maxFaces faces, best score first.
export function detectFaces(detector: Model, image: SkImage, shift = 0): DetectedFace[] {
  const { width, height } = shiftedSize(image, shift);
  const fit = letterbox(width, height);
  const pixels = renderPixels(DETECTOR_SIZE, DETECTOR_SIZE, (canvas) => {
    canvas.translate(fit.padX, fit.padY);
    canvas.scale(fit.scale, fit.scale);
    drawShifted(canvas, image, shift);
  });
  const outputs = detector.runSync([toTensor(pixels, 1 / 127.5, -1)]);
  const faces = decodeDetections(output(detector, outputs, 'regressors'), output(detector, outputs, 'classificators'), fit);
  return removeOverlaps(faces);
}

// Steps 6–7 for one face.
export function detectLandmarks(
  landmarker: Model,
  image: SkImage,
  face: DetectedFace,
  shift = 0,
): { points: Point3[]; presence: number } {
  const crop = landmarkCrop(face);
  const half = LANDMARK_SIZE / 2;
  const pixels = renderPixels(LANDMARK_SIZE, LANDMARK_SIZE, (canvas) => {
    // Crop pixel (u, v) = half + R(−angle) · (photo − center) × 256 / side.
    canvas.translate(half, half);
    canvas.scale(LANDMARK_SIZE / crop.side, LANDMARK_SIZE / crop.side);
    canvas.rotate((-crop.angle * 180) / Math.PI, 0, 0);
    canvas.translate(-crop.center.x, -crop.center.y);
    drawShifted(canvas, image, shift);
  });
  const outputs = landmarker.runSync([toTensor(pixels, 1 / 255, 0)]);
  return {
    points: mapLandmarks(output(landmarker, outputs, 'Identity'), crop),
    presence: sigmoid(output(landmarker, outputs, 'Identity_1')[0]),
  };
}

// Step 7b: a detection-shaped face from landmarks, so landmarkCrop gives MediaPipe's tracking crop:
// box = the points' bounds, key points 0 / 1 = the eye-contour centers in the detector's order
// (subject's right eye first). On a tilted face the detector's eye key points can be 10–19° off
// (B9, IMG_7891); the landmarks' eyes are not.
export function faceFromLandmarks(points: readonly Point[]): DetectedFace {
  return { score: 1, box: boundsOf(points), keypoints: [centroid(pick(points, 'rightEye')), centroid(pick(points, 'leftEye'))] };
}

// Steps 6–7b: landmarks on the detector's crop, then again on the crop those landmarks give (when
// `secondPass` is on and the first pass is sure of a face). Points in the drawn photo's pixels.
export function faceLandmarks(
  landmarker: Model,
  image: SkImage,
  face: DetectedFace,
  shift = 0,
): { points: Point3[]; presence: number } {
  const first = detectLandmarks(landmarker, image, face, shift);
  if (!config.secondPass || first.presence < config.facePresenceThreshold) return first;
  return detectLandmarks(landmarker, image, faceFromLandmarks(first.points), shift);
}

// The whole stage in one pass (steps 1–9): the main face and its landmarks, or no face.
export function findFace(models: { detector: Model; landmarker: Model }, image: SkImage): FaceResult {
  const faces = detectFaces(models.detector, image);
  const face = mainFace(faces);
  if (!face) return { ok: false, reason: 'no-face' };
  const { points, presence } = faceLandmarks(models.landmarker, image, face);
  if (presence < config.facePresenceThreshold) return { ok: false, reason: 'no-face' };
  return { ok: true, face, faceCount: faces.length, landmarks: points, presence };
}
