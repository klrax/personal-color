// Spike A6 (throwaway): MediaPipe face detector + FaceMesh-V2 run with react-native-fast-tflite,
// with our own pre/post code. Ported from the Mac test (TensorFlow Lite 2.16, same model files).
// Not production code: the real version follows spec 3.2 once the spike is done.
import { AlphaType, ColorType, FilterMode, MipmapMode, Skia, type SkCanvas, type SkImage } from '@shopify/react-native-skia';
import type { TfliteModel } from 'react-native-fast-tflite';

export type Point = { x: number; y: number };
export type DetectedFace = {
  score: number;
  box: { x0: number; y0: number; x1: number; y1: number }; // image pixels
  keypoints: Point[]; // 6 detector key points (0, 1 = eyes), image pixels
};
export type FaceLandmarks = { points: { x: number; y: number; z: number }[]; presence: number };

const DETECTOR_SIZE = 128;
const LANDMARK_SIZE = 256;
const SCORE_THRESHOLD = 0.5;
const OVERLAP_THRESHOLD = 0.3;
const CROP_SCALE = 1.5;

// BlazeFace short range: 16×16 grid × 2 anchors (stride 8), then 8×8 × 6 (strides 16, 16, 16).
const ANCHORS: Point[] = (() => {
  const anchors: Point[] = [];
  for (const [stride, perCell] of [
    [8, 2],
    [16, 6],
  ]) {
    const cells = DETECTOR_SIZE / stride;
    for (let y = 0; y < cells; y += 1) {
      for (let x = 0; x < cells; x += 1) {
        for (let k = 0; k < perCell; k += 1) anchors.push({ x: (x + 0.5) / cells, y: (y + 0.5) / cells });
      }
    }
  }
  return anchors;
})();

// Draws `draw` onto a CPU sRGB surface and returns its RGBA pixels. Drawing onto an sRGB surface
// is also what converts a Display P3 photo to sRGB.
function renderPixels(width: number, height: number, draw: (canvas: SkCanvas) => void): Uint8Array {
  const surface = Skia.Surface.Make(width, height);
  if (!surface) throw new Error('Could not create a drawing surface');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('black'));
  draw(canvas);
  surface.flush();
  const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
    width,
    height,
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  if (!(pixels instanceof Uint8Array)) throw new Error('Could not read pixels');
  return pixels;
}

const fullRect = (image: SkImage) => Skia.XYWHRect(0, 0, image.width(), image.height());

// RGB float tensor from RGBA bytes: value × scale + offset.
function toTensor(rgba: Uint8Array, scale: number, offset: number): ArrayBuffer {
  const out = new Float32Array((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    out[j] = rgba[i] * scale + offset;
    out[j + 1] = rgba[i + 1] * scale + offset;
    out[j + 2] = rgba[i + 2] * scale + offset;
  }
  return out.buffer;
}

const outputNamed = (model: TfliteModel, outputs: ArrayBuffer[], name: string) =>
  new Float32Array(outputs[model.outputs.findIndex((tensor) => tensor.name === name)]);

const sigmoid = (value: number) => 1 / (1 + Math.exp(-Math.max(-100, Math.min(100, value))));

export function detectFaces(detector: TfliteModel, image: SkImage): DetectedFace[] {
  const width = image.width();
  const height = image.height();
  const scale = DETECTOR_SIZE / Math.max(width, height);
  const padX = (DETECTOR_SIZE - width * scale) / 2;
  const padY = (DETECTOR_SIZE - height * scale) / 2;
  const pixels = renderPixels(DETECTOR_SIZE, DETECTOR_SIZE, (canvas) =>
    canvas.drawImageRectOptions(
      image,
      fullRect(image),
      Skia.XYWHRect(padX, padY, width * scale, height * scale),
      FilterMode.Linear,
      MipmapMode.Linear,
    ),
  );
  const outputs = detector.runSync([toTensor(pixels, 1 / 127.5, -1)]);
  const raw = outputNamed(detector, outputs, 'regressors');
  const scores = outputNamed(detector, outputs, 'classificators');

  const toImage = (u: number, v: number): Point => ({ x: (u * DETECTOR_SIZE - padX) / scale, y: (v * DETECTOR_SIZE - padY) / scale });
  const candidates = ANCHORS.map((anchor, i) => ({ i, anchor, score: sigmoid(scores[i]) }))
    .filter((candidate) => candidate.score > SCORE_THRESHOLD)
    .sort((a, b) => b.score - a.score);

  const kept: { score: number; box: [number, number, number, number]; keypoints: Point[] }[] = [];
  const overlap = (a: number[], b: number[]) => {
    const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
    const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    const intersection = ix * iy;
    return intersection / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - intersection);
  };
  for (const { i, anchor, score } of candidates) {
    const r = (k: number) => raw[i * 16 + k] / DETECTOR_SIZE;
    const cx = r(0) + anchor.x;
    const cy = r(1) + anchor.y;
    const box: [number, number, number, number] = [cx - r(2) / 2, cy - r(3) / 2, cx + r(2) / 2, cy + r(3) / 2];
    if (kept.some((face) => overlap(face.box, box) > OVERLAP_THRESHOLD)) continue; // plain NMS (MediaPipe: weighted)
    const keypoints = [0, 1, 2, 3, 4, 5].map((k) => toImage(r(4 + 2 * k) + anchor.x, r(5 + 2 * k) + anchor.y));
    kept.push({ score, box, keypoints });
  }
  return kept.map(({ score, box, keypoints }) => {
    const topLeft = toImage(box[0], box[1]);
    const bottomRight = toImage(box[2], box[3]);
    return { score, box: { x0: topLeft.x, y0: topLeft.y, x1: bottomRight.x, y1: bottomRight.y }, keypoints };
  });
}

export function detectLandmarks(landmarker: TfliteModel, image: SkImage, face: DetectedFace): FaceLandmarks {
  const [rightEye, leftEye] = face.keypoints;
  const angle = Math.atan2(leftEye.y - rightEye.y, leftEye.x - rightEye.x);
  const cx = (face.box.x0 + face.box.x1) / 2;
  const cy = (face.box.y0 + face.box.y1) / 2;
  const k = (Math.max(face.box.x1 - face.box.x0, face.box.y1 - face.box.y0) * CROP_SCALE) / LANDMARK_SIZE;
  const half = LANDMARK_SIZE / 2;

  // Crop: crop (u, v) = half + R(−angle) · (image − center) / k.
  const pixels = renderPixels(LANDMARK_SIZE, LANDMARK_SIZE, (canvas) => {
    canvas.translate(half, half);
    canvas.scale(1 / k, 1 / k);
    canvas.rotate((-angle * 180) / Math.PI, 0, 0);
    canvas.translate(-cx, -cy);
    canvas.drawImageRectOptions(image, fullRect(image), fullRect(image), FilterMode.Linear, MipmapMode.Linear);
  });
  const outputs = landmarker.runSync([toTensor(pixels, 1 / 255, 0)]);
  const raw = outputNamed(landmarker, outputs, 'Identity');
  const presence = sigmoid(outputNamed(landmarker, outputs, 'Identity_1')[0]);

  // Back to the image: image = center + R(angle) · k · ((u, v) − half).
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const points = [];
  for (let p = 0; p < 478; p += 1) {
    const u = raw[p * 3] - half;
    const v = raw[p * 3 + 1] - half;
    points.push({ x: cx + k * (cos * u - sin * v), y: cy + k * (sin * u + cos * v), z: raw[p * 3 + 2] * k });
  }
  return { points, presence };
}

// sRGB pixels of a region. scale 1 draws it 1:1 (no resampling, used by the exact-match decode
// check); a smaller scale shrinks it with mipmaps (the per-pixel stages work on a face scaled to a
// fixed width). Output size: region size × scale.
export function readRegion(
  image: SkImage,
  x: number,
  y: number,
  width: number,
  height: number,
  scale = 1,
): Uint8Array {
  return renderPixels(Math.round(width * scale), Math.round(height * scale), (canvas) => {
    canvas.scale(scale, scale);
    canvas.translate(-x, -y);
    if (scale === 1) canvas.drawImage(image, 0, 0);
    else canvas.drawImageRectOptions(image, fullRect(image), fullRect(image), FilterMode.Linear, MipmapMode.Linear);
  });
}
