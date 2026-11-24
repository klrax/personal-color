// The factorization on a synthetic face: a known 3D shape turned to known angles and projected
// (weak perspective), with and without landmark jitter.
import { fitDepth, fitDepthTurn } from '../../spike/faceDepth';
import { alignRotation, depthMeasures, fitDepthPerspective, LANDMARK, nasalProtrusion, symmetricEigen } from '../faceDepth';

type Vec3 = [number, number, number];
const L = LANDMARK;
const POINTS = Array.from({ length: 468 }, (_, i) => i);

// A face-like point cloud: a curved surface (x, y in −1…1, z = −0.4 (x² + y²)) with features placed
// at their landmarks; eye distance 1 (outer corners at x ±0.5).
function syntheticFace(seed = 1): Vec3[] {
  let state = seed;
  const random = () => ((state = (state * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const face: Vec3[] = Array.from({ length: 478 }, () => {
    const [x, y] = [random() * 0.8, random() * 0.9];
    return [x, y, -0.4 * (x * x + y * y)];
  });
  const put = (i: number, p: Vec3) => (face[i] = p);
  put(L.rightEyeOuter, [-0.5, -0.25, -0.12]);
  put(L.leftEyeOuter, [0.5, -0.25, -0.12]);
  put(L.rightEyeInner, [-0.17, -0.25, -0.02]);
  put(L.leftEyeInner, [0.17, -0.25, -0.02]);
  put(L.glabella, [0, -0.38, 0.08]);
  put(L.noseTip, [0, 0.12, 0.35]);
  put(L.upperLip, [0, 0.45, 0.18]);
  put(L.rightCheek, [-0.38, 0.15, -0.02]);
  put(L.leftCheek, [0.38, 0.15, -0.02]);
  put(L.rightFaceEdge, [-0.75, 0, -0.35]);
  put(L.leftFaceEdge, [0.75, 0, -0.35]);
  return face;
}

// Turned by `yaw` (and a little pitch), scaled to pixels, shifted; image y down, as photos.
function photo(face: Vec3[], yawDegrees: number, pitchDegrees: number, scale: number, jitter = 0, seed = 7) {
  let state = seed;
  const random = () => ((state = (state * 48271) % 2147483647) / 2147483647) * 2 - 1;
  const [a, b] = [(yawDegrees * Math.PI) / 180, (pitchDegrees * Math.PI) / 180];
  return face.map(([x, y, z]) => {
    const x1 = x * Math.cos(a) + z * Math.sin(a);
    const z1 = -x * Math.sin(a) + z * Math.cos(a);
    const y1 = y * Math.cos(b) - z1 * Math.sin(b);
    return { x: 500 + scale * x1 + jitter * random(), y: 600 + scale * y1 + jitter * random() };
  });
}

const truth = (face: Vec3[]) => depthMeasures((i) => face[i][2]);

test('symmetric eigen decomposition', () => {
  const { values } = symmetricEigen([[2, 1], [1, 2]]);
  expect([...values].sort()).toEqual([expect.closeTo(1), expect.closeTo(3)]);
});

test('recovers the depth and the turns of a face seen straight, 25° left and 25° right', () => {
  const face = syntheticFace();
  const fit = fitDepth([photo(face, 0, 0, 400), photo(face, 25, 0, 380), photo(face, -25, 0, 420)], POINTS, [L.rightEyeOuter, L.leftEyeOuter], L.noseTip)!;
  const got = depthMeasures((i) => fit.shape.get(i)![2]);
  const want = truth(face);
  for (const key of Object.keys(want) as (keyof typeof want)[]) expect(got[key]).toBeCloseTo(want[key], 6);
  expect(fit.yawDegrees.map(Math.abs)).toEqual([expect.closeTo(0, 0), expect.closeTo(25, 0), expect.closeTo(25, 0)]);
  expect(fit.residual).toBeLessThan(1e-6);
});

test('a head tilted 3° up or down in every photo moves the depth by under 2%', () => {
  const face = syntheticFace();
  const fit = fitDepth([photo(face, 0, 3, 400), photo(face, 25, 3, 400), photo(face, -25, 3, 400)], POINTS, [L.rightEyeOuter, L.leftEyeOuter], L.noseTip)!;
  expect(Math.abs(depthMeasures((i) => fit.shape.get(i)![2]).noseVsCheeks / truth(face).noseVsCheeks - 1)).toBeLessThan(0.02);
});

test('with 1 px landmark jitter (eye distance 400 px) the nose depth stays within 5%', () => {
  const face = syntheticFace(3);
  const fit = fitDepth([photo(face, 0, 0, 400, 1, 11), photo(face, 25, 0, 400, 1, 13), photo(face, -25, 0, 400, 1, 17)], POINTS, [L.rightEyeOuter, L.leftEyeOuter], L.noseTip)!;
  const got = depthMeasures((i) => fit.shape.get(i)![2]).noseVsCheeks;
  expect(Math.abs(got / truth(face).noseVsCheeks - 1)).toBeLessThan(0.05);
});

test('photos stored sideways or upside down give the same depth and turns', () => {
  const face = syntheticFace();
  const views = [photo(face, 0, 0, 400), photo(face, 25, 0, 400), photo(face, -25, 0, 400)];
  const turn = (view: { x: number; y: number }[], degrees: number) => {
    const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
    return view.map((p) => ({ x: c * p.x - s * p.y, y: s * p.x + c * p.y }));
  };
  const fit = fitDepth([turn(views[0], 90), turn(views[1], 90), turn(views[2], -90)], POINTS, [L.rightEyeOuter, L.leftEyeOuter], L.noseTip)!;
  expect(depthMeasures((i) => fit.shape.get(i)![2]).noseVsCheeks).toBeCloseTo(truth(face).noseVsCheeks, 6);
  expect(fit.yawDegrees.map(Math.abs)).toEqual([expect.closeTo(0, 0), expect.closeTo(25, 0), expect.closeTo(25, 0)]);
});

test('a flatter face measures flatter', () => {
  const deep = syntheticFace(5);
  const flat = deep.map(([x, y, z]) => [x, y, z * 0.6] as Vec3);
  const nose = (face: Vec3[]) => {
    const fit = fitDepth([photo(face, 0, 2, 400), photo(face, 22, 2, 400), photo(face, -22, 2, 400)], POINTS, [L.rightEyeOuter, L.leftEyeOuter], L.noseTip)!;
    return depthMeasures((i) => fit.shape.get(i)![2]).noseVsCheeks;
  };
  expect(nose(flat) / nose(deep)).toBeCloseTo(0.6, 2);
});

test('the same face in every photo (no turn) gives no depth: no fit', () => {
  const face = syntheticFace();
  expect(fitDepth([photo(face, 0, 0, 400), photo(face, 0, 0, 400), photo(face, 0, 0, 400)], POINTS, [L.rightEyeOuter, L.leftEyeOuter], L.noseTip)).toBeNull();
});

test('turn-only fit: recovers the depth with both turns on one side, and with jitter', () => {
  const face = syntheticFace(9);
  const sameSide = fitDepthTurn([photo(face, 0, 0, 400), photo(face, 25, 0, 400), photo(face, 34, 0, 400)], POINTS, [L.rightEyeOuter, L.leftEyeOuter], L.noseTip)!;
  expect(depthMeasures((i) => sameSide.shape.get(i)![2]).noseVsCheeks / truth(face).noseVsCheeks).toBeCloseTo(1, 1);
  const jitter = fitDepthTurn([photo(face, 0, 0, 400, 1, 3), photo(face, 25, 0, 400, 1, 5), photo(face, -25, 0, 400, 1, 7)], POINTS, [L.rightEyeOuter, L.leftEyeOuter], L.noseTip)!;
  expect(Math.abs(depthMeasures((i) => jitter.shape.get(i)![2]).noseVsCheeks / truth(face).noseVsCheeks - 1)).toBeLessThan(0.05);
  expect(jitter.yawDegrees.map(Math.abs)).toEqual([0, expect.closeTo(25, 0), expect.closeTo(25, 0)]);
});

// A pinhole camera (iPhone 14 Pro front: 30 mm equivalent ≈ 2676 px on a 3088 × 2316 photo); the
// face (eye distance 1 ≈ 9.5 cm) at `distance` eye distances, turned by `yaw`, shifted in the frame.
const CAMERA = { focal: 2676, width: 2316, height: 3088 };
function closePhoto(face: Vec3[], yawDegrees: number, distance: number, shift = [0, 0]) {
  const a = (yawDegrees * Math.PI) / 180;
  return face.map(([x, y, z]) => {
    const x1 = x * Math.cos(a) + z * Math.sin(a) + shift[0];
    const z1 = -(-x * Math.sin(a) + z * Math.cos(a)) + distance; // the face looks toward the camera (−z)
    return { x: CAMERA.width / 2 + (CAMERA.focal * x1) / z1, y: CAMERA.height / 2 + (CAMERA.focal * (y + shift[1])) / z1, z: 0 };
  });
}

test('perspective fit: close photos at changing distances, turns both ways or one way', () => {
  const face = syntheticFace(13);
  const want = truth(face).noseVsCheeks;
  const bothWays = fitDepthPerspective([closePhoto(face, 0, 3.2), closePhoto(face, 25, 2.8, [0.3, 0.1]), closePhoto(face, -25, 3.8, [-0.2, 0])], POINTS, [L.rightEyeOuter, L.leftEyeOuter], L.noseTip, CAMERA)!;
  expect(Math.abs(depthMeasures((i) => bothWays.shape.get(i)![2]).noseVsCheeks / want - 1)).toBeLessThan(0.02);
  expect(bothWays.yawDegrees.map(Math.abs)).toEqual([0, expect.closeTo(25, 0), expect.closeTo(25, 0)]);
  const oneWay = fitDepthPerspective([closePhoto(face, 0, 3.4), closePhoto(face, 26, 3.4), closePhoto(face, 34, 4.2)], POINTS, [L.rightEyeOuter, L.leftEyeOuter], L.noseTip, CAMERA)!;
  expect(Math.abs(depthMeasures((i) => oneWay.shape.get(i)![2]).noseVsCheeks / want - 1)).toBeLessThan(0.02);
});

test('alignRotation finds a known rotation between two point clouds', () => {
  const cloud = syntheticFace(21).slice(0, 50);
  const a = (30 * Math.PI) / 180;
  const turned = cloud.map(([x, y, z]) => [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)] as Vec3);
  const r = alignRotation(cloud, turned);
  expect(Math.hypot(...r)).toBeCloseTo(a, 6);
  expect(Math.abs(r[1])).toBeCloseTo(a, 6);
});

test('nasal protrusion: subnasale → nose tip in 3D ÷ outer eye distance', () => {
  const points: Record<number, number[]> = { 1: [0, 0.1, 0.3], 2: [0, 0.25, 0.1], 33: [-0.5, -0.2, 0], 263: [0.5, -0.2, 0] };
  expect(nasalProtrusion((i) => points[i])).toBeCloseTo(Math.hypot(0.15, 0.2));
});
