/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Stage 3.2: the math with hand-made model outputs, and findFace end to end with fake models on a
// real Skia (CanvasKit) image. The real models are checked on a device (spike screen).
import { Skia, type SkImage } from '@shopify/react-native-skia';

import { CONTOURS } from '../contours';
import { pipelineConfig } from '../config';
import {
  ANCHORS,
  decodeDetections,
  detectFaces,
  detectLandmarks,
  faceFromLandmarks,
  findFace,
  landmarkCrop,
  letterbox,
  mainFace,
  mapLandmarks,
  overlap,
  removeOverlaps,
  sigmoid,
  type DetectedFace,
  type Model,
} from '../landmarks';
import { measureLandmarkShift } from '../quality';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

// Anchor 728: stride-16 grid cell (4, 4), center (72, 72) in detector pixels.
const ANCHOR = 728;
// Regressor values (detector pixels): box 32 × 32 on the anchor; eyes 8 px above and below its
// center, so the face is rotated 90°; the other key points on the anchor.
const FACE_VALUES = [0, 0, 32, 32, 0, -8, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0];

type Detection = { anchor: number; logit: number; values: number[] };

function detectorOutputs(detections: Detection[]) {
  const regressors = new Float32Array(896 * 16);
  const classificators = new Float32Array(896).fill(-10);
  for (const { anchor, logit, values } of detections) {
    classificators[anchor] = logit;
    regressors.set(values, anchor * 16);
  }
  return { regressors, classificators };
}

const face = (score: number, [x0, y0, x1, y1]: number[]): DetectedFace => ({
  score,
  box: { x0, y0, x1, y1 },
  keypoints: [],
});

// A model with outputs in `names` order, computed by `run` from the input; records its inputs.
function fakeModel(names: string[], run: (input: Float32Array) => Record<string, Float32Array>) {
  const inputs: Float32Array[] = [];
  const model: Model = {
    outputs: names.map((name) => ({ name })),
    runSync: ([input]) => {
      const tensor = new Float32Array(input);
      inputs.push(tensor);
      const values = run(tensor);
      return names.map((name) => values[name].buffer as ArrayBuffer);
    },
  };
  return { model, inputs };
}

// Outputs listed in a different order than the real model, so lookup by name is tested too.
const fakeDetector = (detections: Detection[]) =>
  fakeModel(['classificators', 'regressors'], () => detectorOutputs(detections));

// Center (u, v) of the red pixels in a 256 × 256 RGB 0…1 landmark input.
function redCenter(input: Float32Array): [number, number] {
  let sumU = 0;
  let sumV = 0;
  let count = 0;
  for (let p = 0; p < 256 * 256; p += 1) {
    if (input[p * 3] > 0.5 && input[p * 3 + 1] < 0.2) {
      sumU += (p % 256) + 0.5;
      sumV += Math.floor(p / 256) + 0.5;
      count += 1;
    }
  }
  return [sumU / count, sumV / count];
}

// "Finds" every landmark on the red dot it sees, except the cheek points 234 / 454, 30 crop px either
// side of it, so the landmarks span a box for the second pass to crop around.
const fakeLandmarker = (presenceLogit: number) =>
  fakeModel(['Identity_2', 'Identity', 'Identity_1'], (input) => {
    const [u, v] = redCenter(input);
    const points = new Float32Array(478 * 3);
    for (let p = 0; p < 478; p += 1) points.set([u, v, 0], p * 3);
    points.set([u - 30, v, 0], 234 * 3);
    points.set([u + 30, v, 0], 454 * 3);
    return { Identity: points, Identity_1: new Float32Array([presenceLogit]), Identity_2: new Float32Array(1) };
  });

// 400 × 200 black photo with a red 6 × 6 dot centered at (225, 162.5): 37.5 px below the face
// center (225, 125) that FACE_VALUES on ANCHOR decode to.
function photo() {
  const surface = Skia.Surface.Make(400, 200);
  if (!surface) throw new Error('No surface');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('black'));
  const paint = Skia.Paint();
  paint.setColor(Skia.Color('red'));
  canvas.drawRect(Skia.XYWHRect(222, 159.5, 6, 6), paint);
  return surface.makeImageSnapshot();
}

describe('detector math', () => {
  test('896 anchors: the stride-8 grid first, then stride 16', () => {
    expect(ANCHORS).toHaveLength(896);
    expect(ANCHORS[0]).toEqual({ x: 1 / 32, y: 1 / 32 });
    expect(ANCHORS[1]).toEqual({ x: 1 / 32, y: 1 / 32 });
    expect(ANCHORS[512]).toEqual({ x: 1 / 16, y: 1 / 16 });
    expect(ANCHORS[ANCHOR]).toEqual({ x: 72 / 128, y: 72 / 128 });
    expect(ANCHORS[895]).toEqual({ x: 15 / 16, y: 15 / 16 });
  });

  test('letterbox: a 400 × 200 photo fills the width, centered vertically', () => {
    const fit = letterbox(400, 200);
    expect(fit.scale).toBeCloseTo(0.32);
    expect(fit.padX).toBeCloseTo(0);
    expect(fit.padY).toBeCloseTo(32);
  });

  test('decoding: faces above the threshold, best first, in photo pixels', () => {
    const { regressors, classificators } = detectorOutputs([
      { anchor: ANCHOR, logit: 2, values: FACE_VALUES },
      { anchor: 0, logit: 4, values: FACE_VALUES },
      { anchor: 100, logit: 0, values: FACE_VALUES }, // score exactly 0.5: not above the threshold
    ]);
    const faces = decodeDetections(regressors, classificators, letterbox(400, 200));
    expect(faces).toHaveLength(2);
    expect(faces[0].score).toBeCloseTo(sigmoid(4));
    const { score, box, keypoints } = faces[1];
    expect(score).toBeCloseTo(sigmoid(2));
    [box.x0, box.y0, box.x1, box.y1].forEach((value, i) => expect(value).toBeCloseTo([175, 75, 275, 175][i]));
    expect(keypoints).toHaveLength(6);
    expect(keypoints[0].x).toBeCloseTo(225);
    expect(keypoints[0].y).toBeCloseTo(100);
    expect(keypoints[1].y).toBeCloseTo(150);
  });

  test('overlap is intersection over union', () => {
    expect(overlap(face(1, [0, 0, 2, 1]).box, face(1, [0, 0, 2, 1]).box)).toBe(1);
    expect(overlap(face(1, [0, 0, 2, 1]).box, face(1, [1, 0, 3, 1]).box)).toBeCloseTo(1 / 3);
    expect(overlap(face(1, [0, 0, 1, 1]).box, face(1, [5, 5, 6, 6]).box)).toBe(0);
  });

  test('overlap removal drops overlapping boxes and keeps at most 2', () => {
    const best = face(0.9, [0, 0, 10, 10]);
    const overlapping = face(0.8, [0, 0, 10, 5]); // IoU 0.5 with best
    const second = face(0.7, [20, 0, 30, 10]);
    const third = face(0.6, [40, 0, 50, 10]);
    expect(removeOverlaps([best, overlapping, second, third])).toEqual([best, second]);
  });

  test('main face is the largest box, not the best score', () => {
    const small = face(0.99, [0, 0, 10, 10]);
    const large = face(0.6, [20, 0, 50, 30]);
    expect(mainFace([small, large])).toBe(large);
    expect(mainFace([])).toBeUndefined();
  });
});

describe('landmark math', () => {
  test('crop: box center, eye angle, 1.5 × the longer side', () => {
    const crop = landmarkCrop({
      score: 1,
      box: { x0: 100, y0: 50, x1: 200, y1: 250 },
      keypoints: [
        { x: 100, y: 100 },
        { x: 200, y: 200 },
      ],
    });
    expect(crop.center).toEqual({ x: 150, y: 150 });
    expect(crop.angle).toBeCloseTo(Math.PI / 4);
    expect(crop.side).toBe(300);
  });

  test('second-pass face: eye-contour centers as key points, the points’ bounds as box', () => {
    const points = Array.from({ length: 478 }, () => ({ x: 100, y: 100 }));
    CONTOURS.rightEye.forEach((index) => (points[index] = { x: 80, y: 90 }));
    CONTOURS.leftEye.forEach((index) => (points[index] = { x: 80 + 40 * Math.cos(Math.PI / 6), y: 110 }));
    points[152] = { x: 100, y: 160 };
    // Eyes 30° apart → crop turned 30°; bounds x 80–114.6, y 90–160 → side 1.5 × 70.
    const crop = landmarkCrop(faceFromLandmarks(points));
    expect(crop.angle).toBeCloseTo(Math.PI / 6);
    expect(crop.center.x).toBeCloseTo(97.32, 1);
    expect(crop.center.y).toBeCloseTo(125);
    expect(crop.side).toBeCloseTo(105);
  });

  test('mapping back rotates, scales and moves crop pixels into the photo', () => {
    const raw = new Float32Array(478 * 3).fill(128);
    raw.set([138, 128, 3], 0); // 10 px right of the crop center
    raw.set([128, 138, 0], 3); // 10 px below it
    const points = mapLandmarks(raw, { center: { x: 500, y: 400 }, angle: Math.PI / 2, side: 512 });
    expect(points).toHaveLength(478);
    // k = 2; rotated 90° clockwise on screen: right → down, down → left.
    [500, 420, 6].forEach((value, i) => expect([points[0].x, points[0].y, points[0].z][i]).toBeCloseTo(value));
    [480, 400].forEach((value, i) => expect([points[1].x, points[1].y][i]).toBeCloseTo(value));
    expect(points[2].x).toBeCloseTo(500);
    expect(points[2].y).toBeCloseTo(400);
  });
});

describe('findFace (fake models, real Skia drawing)', () => {
  afterEach(() => jest.restoreAllMocks());

  test('main face, rotated crop and mapping back agree', () => {
    const detector = fakeDetector([
      { anchor: ANCHOR, logit: 2, values: FACE_VALUES },
      { anchor: 0, logit: 4, values: [0, 0, 8, 8, ...FACE_VALUES.slice(4)] }, // smaller, apart
    ]);
    const landmarker = fakeLandmarker(5);
    const result = findFace({ detector: detector.model, landmarker: landmarker.model }, photo());
    if (!result.ok) throw new Error('No face found');
    expect(result.faceCount).toBe(2);
    expect(result.face.box.x0).toBeCloseTo(175);
    expect(result.presence).toBeCloseTo(sigmoid(5));

    // Model inputs: 128 × 128 RGB in −1…1, then 256 × 256 RGB in 0…1.
    expect(detector.inputs[0]).toHaveLength(128 * 128 * 3);
    expect(Math.min(...detector.inputs[0])).toBeCloseTo(-1);
    expect(landmarker.inputs[0]).toHaveLength(256 * 256 * 3);
    // The eyes are vertical, so the crop is turned 90° and the dot below the face center shows up
    // right of the crop center: 37.5 px × 256 / 150 = 64 crop px.
    const [u, v] = redCenter(landmarker.inputs[0]);
    expect(u).toBeCloseTo(192, 0);
    expect(v).toBeCloseTo(128, 0);
    // Mapped back, the landmark lands on the dot again.
    expect(result.landmarks[0].x).toBeCloseTo(225, 0);
    expect(result.landmarks[0].y).toBeCloseTo(162.5, 0);
  });

  test('second pass: a crop centered on the first landmarks, mapped back onto the dot', () => {
    const landmarker = fakeLandmarker(5);
    const detector = fakeDetector([{ anchor: ANCHOR, logit: 2, values: FACE_VALUES }]);
    const result = findFace({ detector: detector.model, landmarker: landmarker.model }, photo());
    if (!result.ok) throw new Error('No face found');
    expect(landmarker.inputs).toHaveLength(2);
    // The first landmarks' box is centered on the dot, so the second crop shows it in the middle.
    const [u, v] = redCenter(landmarker.inputs[1]);
    expect(u).toBeCloseTo(128, 0);
    expect(v).toBeCloseTo(128, 0);
    expect(result.landmarks[0].x).toBeCloseTo(225, 0);
    expect(result.landmarks[0].y).toBeCloseTo(162.5, 0);
  });

  test('second pass: skipped when switched off, or when the first pass is unsure', () => {
    const detector = () => fakeDetector([{ anchor: ANCHOR, logit: 2, values: FACE_VALUES }]).model;
    const unsure = fakeLandmarker(0); // presence 0.5
    findFace({ detector: detector(), landmarker: unsure.model }, photo());
    expect(unsure.inputs).toHaveLength(1);
    jest.replaceProperty(pipelineConfig.landmarks as { secondPass: boolean }, 'secondPass', false);
    const off = fakeLandmarker(5);
    findFace({ detector: detector(), landmarker: off.model }, photo());
    expect(off.inputs).toHaveLength(1);
  });

  test('no face: nothing detected, or presence below 0.9', () => {
    const none = findFace({ detector: fakeDetector([]).model, landmarker: fakeLandmarker(5).model }, photo());
    expect(none).toEqual({ ok: false, reason: 'no-face' });
    const unsure = findFace(
      {
        detector: fakeDetector([{ anchor: ANCHOR, logit: 2, values: FACE_VALUES }]).model,
        landmarker: fakeLandmarker(0).model, // presence 0.5
      },
      photo(),
    );
    expect(unsure).toEqual({ ok: false, reason: 'no-face' });
  });
});

// The photo without its first `shift` rows and columns, as a real copy.
function shiftedCopy(image: SkImage, shift: number) {
  const surface = Skia.Surface.Make(image.width() - shift, image.height() - shift);
  if (!surface) throw new Error('No surface');
  surface.getCanvas().drawImage(image, -shift, -shift);
  return surface.makeImageSnapshot();
}

// photo() with a white band over its top 3 rows: the rows a 3 px shift removes, so they show up in
// the detector's letterbox padding if the clip is missing.
function bandedPhoto() {
  const surface = Skia.Surface.Make(400, 200);
  if (!surface) throw new Error('No surface');
  const canvas = surface.getCanvas();
  canvas.drawImage(photo(), 0, 0);
  const paint = Skia.Paint();
  paint.setColor(Skia.Color('white'));
  canvas.drawRect(Skia.XYWHRect(0, 0, 400, 3), paint);
  return surface.makeImageSnapshot();
}

const largestDifference = (a: Float32Array, b: Float32Array) => a.reduce((max, value, i) => Math.max(max, Math.abs(value - b[i])), 0);

describe('shifted detection (landmark shift, 3.15)', () => {
  const models = () => ({
    detector: fakeDetector([{ anchor: ANCHOR, logit: 2, values: FACE_VALUES }]),
    landmarker: fakeLandmarker(5),
  });

  // The first run on photo(). The fake landmarker puts every point on the dot (225, 162.5); the eye
  // contours are moved 10 px either side of it, so the eye distance is 20.
  function firstRun() {
    const { detector, landmarker } = models();
    const result = findFace({ detector: detector.model, landmarker: landmarker.model }, photo());
    if (!result.ok) throw new Error('No face found');
    const before = result.landmarks.map((p) => ({ x: p.x, y: p.y }));
    CONTOURS.leftEye.forEach((index) => (before[index] = { x: 235, y: 162.5 }));
    CONTOURS.rightEye.forEach((index) => (before[index] = { x: 215, y: 162.5 }));
    return { face: result.face, before, detector, landmarker };
  }

  test('drawing through a clip gives the models the same input as a shifted copy', () => {
    const [clipped, copied] = [models(), models()];
    detectFaces(clipped.detector.model, bandedPhoto(), 3);
    detectFaces(copied.detector.model, shiftedCopy(bandedPhoto(), 3), 0);
    expect(clipped.detector.inputs[0]).toHaveLength(128 * 128 * 3);
    expect(largestDifference(clipped.detector.inputs[0], copied.detector.inputs[0])).toBeLessThan(0.02);
    const [face] = detectFaces(models().detector.model, shiftedCopy(photo(), 3));
    detectLandmarks(clipped.landmarker.model, photo(), face, 3);
    detectLandmarks(copied.landmarker.model, shiftedCopy(photo(), 3), face, 0);
    expect(largestDifference(clipped.landmarker.inputs[0], copied.landmarker.inputs[0])).toBeLessThan(0.02);
  });

  test('finds the dot again and adds the shift back', () => {
    const { face, before, detector, landmarker } = firstRun();
    const shift = measureLandmarkShift({ detector: detector.model, landmarker: landmarker.model }, photo(), face, before);
    expect(detector.inputs).toHaveLength(2); // the first run and the shifted one
    // The 34 eye points sit 10 px from where the second run puts them, the 41 lip points 0 px.
    expect(shift).toBeCloseTo(340 / 75 / 20, 2);
  });

  test('no reading when the shifted photo has no face, or its landmarks are unsure', () => {
    const { face, before, landmarker, detector } = firstRun();
    const noFace = { detector: fakeDetector([]).model, landmarker: landmarker.model };
    expect(measureLandmarkShift(noFace, photo(), face, before)).toBeNull();
    const unsure = { detector: detector.model, landmarker: fakeLandmarker(0).model }; // presence 0.5
    expect(measureLandmarkShift(unsure, photo(), face, before)).toBeNull();
  });
});
