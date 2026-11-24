// The face's 3D shape (spike F7, moved here for D10) from a head-turn sequence (front, turned left, turned right), so
// how far the nose, lips and brow stand out can be measured; one photo's landmark depth is too noisy
// for that (B22 investigation, 2026-10-31). Weak-perspective factorization (Tomasi & Kanade 1992):
// the centred 2D landmarks of all views form a rank-3 matrix = camera rows × shape; a metric upgrade
// makes each view's camera rows orthogonal and equally long, so the shape comes out in true
// proportions (up to scale, fixed here by the eye distance).
import type { Point3 } from './landmarks';

export type Vec3 = [number, number, number];

// One Jacobi rotation, zeroing a[p][q].
function jacobiRotate(a: number[][], v: number[][], p: number, q: number) {
  if (Math.abs(a[p][q]) < 1e-30) return;
  const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
  const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
  const c = 1 / Math.sqrt(t * t + 1);
  const s = t * c;
  for (let k = 0; k < a.length; k += 1) {
    const [akp, akq] = [a[k][p], a[k][q]];
    a[k][p] = c * akp - s * akq;
    a[k][q] = s * akp + c * akq;
  }
  for (let k = 0; k < a.length; k += 1) {
    const [apk, aqk] = [a[p][k], a[q][k]];
    a[p][k] = c * apk - s * aqk;
    a[q][k] = s * apk + c * aqk;
  }
  for (let k = 0; k < a.length; k += 1) {
    const [vkp, vkq] = [v[k][p], v[k][q]];
    v[k][p] = c * vkp - s * vkq;
    v[k][q] = s * vkp + c * vkq;
  }
}

// Symmetric eigen decomposition (Jacobi rotations): eigenvalues and eigenvectors as columns.
export function symmetricEigen(matrix: number[][]): { values: number[]; vectors: number[][] } {
  const n = matrix.length;
  const a = matrix.map((row) => [...row]);
  const v: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => (i === j ? 1 : 0)));
  const pairs = a.flatMap((_, p) => a.slice(p + 1).map((__, offset) => [p, p + 1 + offset]));
  for (let sweep = 0; sweep < 100; sweep += 1) {
    const off = pairs.reduce((sum, [p, q]) => sum + a[p][q] ** 2, 0);
    if (off < 1e-20) break;
    pairs.forEach(([p, q]) => jacobiRotate(a, v, p, q));
  }
  return { values: a.map((row, i) => row[i]), vectors: v };
}

function pivotRow(a: number[][], col: number): number {
  let pivot = col;
  for (let r = col + 1; r < a.length; r += 1) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
  return pivot;
}

function eliminateBelow(a: number[][], col: number, n: number) {
  for (let r = col + 1; r < n; r += 1) {
    const f = a[r][col] / a[col][col];
    for (let k = col; k <= n; k += 1) a[r][k] -= f * a[col][k];
  }
}

// Square linear system by Gaussian elimination with partial pivoting.
export function solveLinear(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < n; col += 1) {
    const pivot = pivotRow(a, col);
    [a[col], a[pivot]] = [a[pivot], a[col]];
    eliminateBelow(a, col, n);
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r -= 1) x[r] = (a[r][n] - a[r].slice(r + 1, n).reduce((s, value, k) => s + value * x[r + 1 + k], 0)) / a[r][r];
  return x;
}

function invert3(m: number[][]): number[][] {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  return [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ];
}

export const dot = (a: number[], b: number[]) => a.reduce((s, value, i) => s + value * b[i], 0);
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: number[]) => Math.sqrt(dot(a, a));
export type DepthFit = {
  shape: Map<number, Vec3>; // by landmark number; the front view's camera frame, eye distance 1, +z toward the camera
  yawDegrees: number[]; // each view's turn relative to the front view
  residual: number; // RMS reprojection error / eye distance (high: expression or face changed)
};

// MediaPipe face mesh landmark numbers.
export const LANDMARK = { noseTip: 1, upperLip: 13, glabella: 9, rightEyeOuter: 33, leftEyeOuter: 263, rightEyeInner: 133, leftEyeInner: 362, rightCheek: 50, leftCheek: 280, rightFaceEdge: 234, leftFaceEdge: 454 };

// Nasal protrusion as anthropometry measures it (subnasale → pronasale, the 3D distance) ÷ outer-canthal
// width (exocanthion to exocanthion), for comparing with FaceBase's 3D Facial Norms (F8). Mesh points
// nearest the landmarks: pronasale 1, subnasale 2, exocanthion 33 / 263.
export function nasalProtrusion(point: (landmark: number) => readonly number[]): number {
  const distance = (a: number, b: number) => Math.hypot(...point(a).map((value, i) => value - point(b)[i]));
  return distance(2, 1) / distance(LANDMARK.rightEyeOuter, LANDMARK.leftEyeOuter);
}

// How far features stand out (toward the camera) from the cheeks or eyes, in eye distances. `depth`
// gives a landmark's depth (toward the camera = larger).
export function depthMeasures(depth: (landmark: number) => number) {
  const mean = (...landmarks: number[]) => landmarks.reduce((s, i) => s + depth(i), 0) / landmarks.length;
  const L = LANDMARK;
  const cheeks = mean(L.rightCheek, L.leftCheek);
  return {
    noseVsCheeks: depth(L.noseTip) - cheeks,
    noseVsFaceEdge: depth(L.noseTip) - mean(L.rightFaceEdge, L.leftFaceEdge),
    lipsVsCheeks: depth(L.upperLip) - cheeks,
    browVsEyeCorners: depth(L.glabella) - mean(L.rightEyeInner, L.leftEyeInner),
  };
}

// Perspective version (distance-independent): a pinhole camera with the photo's focal length, each
// photo its own head pose and distance. The face's 3D points and every photo's rotation + position are
// solved together so the landmarks reproject (bundle adjustment, alternating: every pose given the
// points, then every point given the poses). The front photo's rotation is fixed (it defines the
// axes); the overall size is set by the eye distance (= 1), so how close each photo was drops out.
type Pose = { rotation: Vec3; translation: Vec3 }; // Rodrigues vector, camera-frame position

function rotate([rx, ry, rz]: Vec3, p: Vec3): Vec3 {
  const angle = Math.hypot(rx, ry, rz);
  if (angle < 1e-12) return [p[0] + ry * p[2] - rz * p[1], p[1] + rz * p[0] - rx * p[2], p[2] + rx * p[1] - ry * p[0]];
  const k: Vec3 = [rx / angle, ry / angle, rz / angle];
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const kxp = cross(k, p);
  const kdp = dot(k, p);
  return [0, 1, 2].map((i) => p[i] * c + kxp[i] * s + k[i] * kdp * (1 - c)) as Vec3;
}

// Pixel offset from the image centre of point p seen by a camera with this pose.
function project(pose: Pose, p: Vec3, focal: number): [number, number] {
  const q = rotate(pose.rotation, p).map((v, i) => v + pose.translation[i]);
  return [(focal * q[0]) / q[2], (focal * q[1]) / q[2]];
}

// The rotation (Rodrigues vector) that best turns point cloud `from` onto `to` (Horn's quaternion
// method: the top eigenvector of a 4 × 4 matrix built from the cross-covariance).
export function alignRotation(from: Vec3[], to: Vec3[]): Vec3 {
  const mean = (cloud: Vec3[]) => [0, 1, 2].map((i) => cloud.reduce((s, p) => s + p[i], 0) / cloud.length);
  const [ma, mb] = [mean(from), mean(to)];
  const c = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  from.forEach((p, n) => {
    for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) c[i][j] += (p[i] - ma[i]) * (to[n][j] - mb[j]);
  });
  const [[sxx, sxy, sxz], [syx, syy, syz], [szx, szy, szz]] = c;
  const n = [
    [sxx + syy + szz, syz - szy, szx - sxz, sxy - syx],
    [syz - szy, sxx - syy - szz, sxy + syx, szx + sxz],
    [szx - sxz, sxy + syx, -sxx + syy - szz, syz + szy],
    [sxy - syx, szx + sxz, syz + szy, -sxx - syy + szz],
  ];
  const { values, vectors } = symmetricEigen(n);
  const top = values.indexOf(Math.max(...values));
  const [w, x, y, z] = vectors.map((row) => row[top]);
  const half = Math.acos(Math.max(-1, Math.min(1, Math.abs(w))));
  const sign = w < 0 ? -1 : 1;
  const sinHalf = Math.sin(half);
  if (sinHalf < 1e-12) return [0, 0, 0];
  const angle = 2 * half;
  return [(sign * x * angle) / sinHalf, (sign * y * angle) / sinHalf, (sign * z * angle) / sinHalf];
}

export function fitDepthPerspective(
  sequence: Point3[][],
  points: number[],
  eyes: [number, number],
  nose: number,
  camera: { focal: number; width: number; height: number }, // focal in pixels
  rounds = 15,
): DepthFit | null {
  const { focal } = camera;
  const centre = { x: camera.width / 2, y: camera.height / 2 };
  const seen = sequence.map((view) => points.map((i) => [view[i].x - centre.x, view[i].y - centre.y] as [number, number]));
  const eyeAt = [points.indexOf(eyes[0]), points.indexOf(eyes[1])];
  const eyePx = (v: number) => Math.hypot(seen[v][eyeAt[0]][0] - seen[v][eyeAt[1]][0], seen[v][eyeAt[0]][1] - seen[v][eyeAt[1]][1]);
  // Start: the front photo's landmarks back-projected at the distance its eye distance implies (eye
  // distance = 1), flat; each other photo rolled by its eye-line angle and at its own distance.
  const front = sequence[0];
  const distance0 = focal / eyePx(0);
  let shape: Vec3[] = points.map((i, n) => {
    const z = distance0 + front[i].z / eyePx(0);
    return [(seen[0][n][0] * z) / focal, (seen[0][n][1] * z) / focal, z - distance0];
  });
  // Each photo's starting rotation: its own 3D landmarks (the model's per-photo guess) rigidly aligned
  // to the front photo's, so the solver starts on the right side of the turn (a weak start can settle
  // in the mirror-image solution).
  const cloud = (v: number): Vec3[] => points.map((i) => [sequence[v][i].x / eyePx(v), sequence[v][i].y / eyePx(v), sequence[v][i].z / eyePx(v)]);
  const poses: Pose[] = sequence.map((_, v) => {
    const centroid = seen[v].reduce((s, p) => [s[0] + p[0] / points.length, s[1] + p[1] / points.length], [0, 0]);
    const z = focal / eyePx(v);
    return { rotation: v === 0 ? [0, 0, 0] : alignRotation(cloud(0), cloud(v)), translation: [(centroid[0] * z) / focal, (centroid[1] * z) / focal, z] };
  });
  const reprojection = (pose: Pose, p: Vec3, n: number, v: number) => {
    const [u, w] = project(pose, p, focal);
    return [(u - seen[v][n][0]) / eyePx(v), (w - seen[v][n][1]) / eyePx(v)];
  };
  // Joint Levenberg–Marquardt over every pose and point. Parameters: the front photo's position (3),
  // each other photo's rotation + position (6); each point (3). Each residual pair (one point in one
  // photo) depends on one pose and one point, so the normal equations are solved through the poses
  // only (Schur complement) and the points follow.
  const poseSize = (v: number) => (v === 0 ? 3 : 6);
  const poseOffset = sequence.map((_, v) => (v === 0 ? 0 : 3 + 6 * (v - 1)));
  const poseCount = 3 + 6 * (sequence.length - 1);
  const posePack = (v: number, pose: Pose) => (v === 0 ? [...pose.translation] : [...pose.rotation, ...pose.translation]);
  const poseUnpack = (v: number, x: number[]): Pose =>
    v === 0 ? { rotation: poses[0].rotation, translation: x as Vec3 } : { rotation: x.slice(0, 3) as Vec3, translation: x.slice(3, 6) as Vec3 };
  const totalCost = (ps: Pose[], sh: Vec3[]) => {
    let cost = 0;
    ps.forEach((pose, v) => sh.forEach((pt, n) => reprojection(pose, pt, n, v).forEach((r) => (cost += r * r))));
    return cost;
  };
  let lambda = 1e-3;
  let cost = totalCost(poses, shape);
  // One accepted Levenberg–Marquardt step, raising the damping until the cost falls (8 tries at most).
  const dampedStep = ({ U, gc, Ws, Vs, gps }: { U: number[][]; gc: number[]; Ws: number[][][]; Vs: number[][][]; gps: number[][] }): boolean => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const S = U.map((row, i) => row.map((value, j) => (i === j ? value * (1 + lambda) + 1e-12 : value)));
      const rhs = [...gc];
      const Vinv = Vs.map((V) => invert3(V.map((row, i) => row.map((value, j) => (i === j ? value * (1 + lambda) + 1e-12 : value)))));
      shape.forEach((_, n) => {
        const WV = Ws[n].map((w) => [0, 1, 2].map((c) => dot(w, Vinv[n].map((row) => row[c]))));
        for (let i = 0; i < poseCount; i += 1) {
          rhs[i] -= dot(WV[i], gps[n]);
          for (let j = 0; j < poseCount; j += 1) S[i][j] -= dot(WV[i], Ws[n][j]);
        }
      });
      const dc = solveLinear(S, rhs);
      const nextPoses = sequence.map((_, v) => poseUnpack(v, posePack(v, poses[v]).map((value, j) => value + dc[poseOffset[v] + j])));
      const nextShape = shape.map((pt, n) => {
        const rest = [0, 1, 2].map((c) => gps[n][c] - Ws[n].reduce((sum, w, i) => sum + w[c] * dc[i], 0));
        const dp = Vinv[n].map((row) => dot(row, rest));
        return pt.map((value, c) => value + dp[c]) as Vec3;
      });
      const nextCost = totalCost(nextPoses, nextShape);
      if (!Number.isFinite(nextCost) || nextCost >= cost) {
        lambda *= 10;
        continue;
      }
      poses.splice(0, poses.length, ...nextPoses);
      shape = nextShape;
      const improved = cost - nextCost > 1e-12 * cost;
      cost = nextCost;
      lambda = Math.max(1e-9, lambda / 3);
      return improved;
    }
    return false;
  };
  for (let iteration = 0; iteration < rounds * 4; iteration += 1) {
    const U = Array.from({ length: poseCount }, () => new Array(poseCount).fill(0));
    const gc = new Array(poseCount).fill(0);
    const Ws = shape.map(() => Array.from({ length: poseCount }, () => [0, 0, 0]));
    const Vs = shape.map(() => [[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
    const gps = shape.map(() => [0, 0, 0]);
    sequence.forEach((_, v) => {
      const base = posePack(v, poses[v]);
      const size = poseSize(v);
      const off = poseOffset[v];
      shape.forEach((pt, n) => {
        const r = reprojection(poses[v], pt, n, v);
        const step = 1e-6;
        const A = Array.from({ length: size }, (__, j) => {
          const moved = [...base];
          moved[j] += step * Math.max(1, Math.abs(base[j]));
          return reprojection(poseUnpack(v, moved), pt, n, v).map((value, k) => (value - r[k]) / (step * Math.max(1, Math.abs(base[j]))));
        });
        const B = [0, 1, 2].map((j) => {
          const moved = [...pt] as Vec3;
          moved[j] += step;
          return reprojection(poses[v], moved, n, v).map((value, k) => (value - r[k]) / step);
        });
        for (let a = 0; a < size; a += 1) {
          gc[off + a] -= dot(A[a], r);
          for (let b = 0; b < size; b += 1) U[off + a][off + b] += dot(A[a], A[b]);
          for (let c = 0; c < 3; c += 1) Ws[n][off + a][c] += dot(A[a], B[c]);
        }
        for (let c = 0; c < 3; c += 1) {
          gps[n][c] -= dot(B[c], r);
          for (let d = 0; d < 3; d += 1) Vs[n][c][d] += dot(B[c], B[d]);
        }
      });
    });
    const improved = dampedStep({ U, gc, Ws, Vs, gps });
    // Size: eye distance 1 (positions scale with it, so the photos look the same).
    const size = norm(shape[eyeAt[0]].map((value, i) => value - shape[eyeAt[1]][i]));
    shape = shape.map((p) => p.map((value) => value / size) as Vec3);
    poses.forEach((pose) => (pose.translation = pose.translation.map((value) => value / size) as Vec3));
    if (!improved) break;
  }
  // Depth in the front camera's frame, toward the camera = larger (the camera looks along +z).
  const frontShape = shape.map((p) => rotate(poses[0].rotation, p).map((value, i) => value + poses[0].translation[i]) as Vec3);
  const meanZ = frontShape.reduce((s, p) => s + p[2], 0) / frontShape.length;
  const result = new Map(points.map((index, n) => [index, [frontShape[n][0], frontShape[n][1], meanZ - frontShape[n][2]] as Vec3]));
  let sq = 0;
  sequence.forEach((_, v) => shape.forEach((p, n) => reprojection(poses[v], p, n, v).forEach((r) => (sq += r * r))));
  // Turn of each photo against the front one: the angle between the face's forward directions (roll
  // in the image plane doesn't count).
  const frontAhead = rotate(poses[0].rotation, [0, 0, 1]);
  const yawDegrees = poses.map((pose) => {
    const ahead = rotate(pose.rotation, [0, 0, 1]);
    const angle = (Math.acos(Math.min(1, dot(ahead, frontAhead))) * 180) / Math.PI;
    // Sign: toward the face's own left (eyes[1]) is positive, whatever way the photo is stored.
    const eyeAxis = frontShape[eyeAt[1]].map((value, i) => value - frontShape[eyeAt[0]][i]);
    return dot(ahead, eyeAxis) < 0 ? -angle : angle;
  });
  if (!Number.isFinite(sq) || result.get(nose)![2] <= 0) return null;
  return { shape: result, yawDegrees, residual: Math.sqrt(sq / (2 * sequence.length * points.length)) };
}
