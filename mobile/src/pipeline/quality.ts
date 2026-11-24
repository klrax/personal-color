// Face size and landmark shift (3.15), on the photo (not the crop). Landmark shift runs detection
// again on the photo moved up and left by a few % of the face width and measures how far the lip
// and eye outlines move once moved back: landmarks that jump on a tiny shift can't be trusted.
// Prototype: assess-photo-quality.ts (face size), measureLandmarkShift in process-bareface-photo.ts.
import type { SkImage } from '@shopify/react-native-skia';

import { pipelineConfig } from './config';
import { pick } from './contours';
import { centroid } from './geometry';
import { detectFaces, faceLandmarks, type DetectedFace, type Model, type Point } from './landmarks';

const settings = pipelineConfig.quality.landmarkShift;
const config = pipelineConfig.landmarks;
const MIN_SHIFTED_SIDE = 32; // px; a smaller shifted photo gives no reading (prototype)

export type FaceSize = { faceShare: number; faceWidthPx: number };

// Detector box area over photo area, and the box width in photo pixels.
export function measureFaceSize(face: DetectedFace, imageWidth: number, imageHeight: number): FaceSize {
  const width = face.box.x1 - face.box.x0;
  return { faceShare: (width * (face.box.y1 - face.box.y0)) / (imageWidth * imageHeight), faceWidthPx: width };
}

// Shift in photo pixels: a share of the detector box width, at least 1 px.
export const shiftFor = (face: DetectedFace) =>
  Math.max(1, Math.round((face.box.x1 - face.box.x0) * settings.shiftFaceWidthFraction));

const boxCenter = (face: DetectedFace): Point => ({ x: (face.box.x0 + face.box.x1) / 2, y: (face.box.y0 + face.box.y1) / 2 });

// The face whose box center is nearest `target`; undefined for no faces.
function nearestFace(faces: readonly DetectedFace[], target: Point): DetectedFace | undefined {
  const distance = (face: DetectedFace) => Math.hypot(boxCenter(face).x - target.x, boxCenter(face).y - target.y);
  return faces.reduce<DetectedFace | undefined>((best, face) => (!best || distance(face) < distance(best) ? face : best), undefined);
}

const outline = (landmarks: readonly Point[]) => [
  ...pick(landmarks, 'lips'),
  ...pick(landmarks, 'leftEye'),
  ...pick(landmarks, 'rightEye'),
];

// Mean distance the lip and eye outline points moved, in eye distances (between the eye contours'
// centers in `before`). `after` is in the shifted photo's pixels, so `shift` is added back first.
// null when the eyes coincide.
export function outlineMovement(before: readonly Point[], after: readonly Point[], shift: number): number | null {
  const eyeDistance = Math.hypot(
    centroid(pick(before, 'leftEye')).x - centroid(pick(before, 'rightEye')).x,
    centroid(pick(before, 'leftEye')).y - centroid(pick(before, 'rightEye')).y,
  );
  if (eyeDistance <= 0) return null;
  const [from, to] = [outline(before), outline(after)];
  const moved = from.reduce((sum, p, i) => sum + Math.hypot(to[i].x + shift - p.x, to[i].y + shift - p.y), 0) / from.length;
  return moved / eyeDistance;
}

// Detect again on the shifted photo (drawn through a clip, no copy), take the face nearest the
// expected place, and compare outlines. null when switched off, the photo is too small, or the
// shifted photo has no face (nothing detected, or landmark presence below the usual threshold).
export function measureLandmarkShift(
  models: { detector: Model; landmarker: Model },
  image: SkImage,
  face: DetectedFace,
  landmarks: readonly Point[],
): number | null {
  if (!settings.enabled) return null;
  const shift = shiftFor(face);
  if (image.width() - shift < MIN_SHIFTED_SIDE || image.height() - shift < MIN_SHIFTED_SIDE) return null;
  const center = boxCenter(face);
  const again = nearestFace(detectFaces(models.detector, image, shift), { x: center.x - shift, y: center.y - shift });
  if (!again) return null;
  const { points, presence } = faceLandmarks(models.landmarker, image, again, shift);
  if (presence < config.facePresenceThreshold) return null;
  return outlineMovement(landmarks, points, shift);
}
