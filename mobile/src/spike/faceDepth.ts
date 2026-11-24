// Spike F7's other depth fits, kept for its screen and tests: weak-perspective factorization (Tomasi &
// Kanade 1992) and a turn-only grid search. The app uses the perspective fit (`src/pipeline/faceDepth.ts`).
import { cross, dot, norm, symmetricEigen, type DepthFit, type Vec3 } from '../pipeline/faceDepth';
import type { Point } from '../pipeline/landmarks';

// Least squares by normal equations + Gaussian elimination.
function solveLeastSquares(rows: number[][], rhs: number[]): number[] {
  const n = rows[0].length;
  const ata = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => rows.reduce((s, r) => s + r[i] * r[j], 0)));
  const atb = Array.from({ length: n }, (_, i) => rows.reduce((s, r, k) => s + r[i] * rhs[k], 0));
  for (let col = 0; col < n; col += 1) {
    const pivot = ata.slice(col).reduce((best, row, k) => (Math.abs(row[col]) > Math.abs(ata[best][col]) ? col + k : best), col);
    [ata[col], ata[pivot]] = [ata[pivot], ata[col]];
    [atb[col], atb[pivot]] = [atb[pivot], atb[col]];
    for (let r = col + 1; r < n; r += 1) {
      const f = ata[r][col] / ata[col][col];
      for (let k = col; k < n; k += 1) ata[r][k] -= f * ata[col][k];
      atb[r] -= f * atb[col];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r -= 1) x[r] = (atb[r] - ata[r].slice(r + 1).reduce((s, value, k) => s + value * x[r + 1 + k], 0)) / ata[r][r];
  return x;
}

// Coefficients of a·L·b for symmetric L = [l11 l12 l13; l12 l22 l23; l13 l23 l33].
const quad = (a: number[], b: number[]) => [a[0] * b[0], a[0] * b[1] + a[1] * b[0], a[0] * b[2] + a[2] * b[0], a[1] * b[1], a[1] * b[2] + a[2] * b[1], a[2] * b[2]];

// 3×3 Cholesky; null if L isn't positive definite (the views don't fit one rigid shape).
function cholesky(l: number[][]): number[][] | null {
  const q = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j <= i; j += 1) {
      const s = l[i][j] - q[i].slice(0, j).reduce((sum, value, k) => sum + value * q[j][k], 0);
      if (i === j) {
        if (s <= 0) return null;
        q[i][i] = Math.sqrt(s);
      } else q[i][j] = s / q[j][j];
    }
  }
  return q;
}

// `views`: the same landmarks (photo pixels) in each photo, the front view first. `points`: which
// landmarks to use (rigid face points); `eyes`: two landmark numbers for the scale.
// Rotates a view in the image plane so its eye line is horizontal (eyes[0] on the left): photos may
// be stored sideways or the phone held tilted; that roll carries no depth.
function level(view: Point[], eyes: [number, number]): Point[] {
  const [a, b] = [view[eyes[0]], view[eyes[1]]];
  const angle = -Math.atan2(b.y - a.y, b.x - a.x);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return view.map((p) => ({ x: c * p.x - s * p.y, y: s * p.x + c * p.y }));
}

export function fitDepth(sequence: Point[][], points: number[], eyes: [number, number], nose: number): DepthFit | null {
  const f = sequence.length;
  // In front-view eye distances, so the matrices stay near 1 (pixel units squared reach 1e13 and the
  // metric upgrade's least squares loses its precision).
  const front = sequence[0];
  const unitLength = Math.hypot(front[eyes[0]].x - front[eyes[1]].x, front[eyes[0]].y - front[eyes[1]].y);
  const views = sequence.map((view) => level(view, eyes).map((p) => ({ x: p.x / unitLength, y: p.y / unitLength })));
  const centred = views.map((view) => {
    const sel = points.map((i) => view[i]);
    const cx = sel.reduce((s, p) => s + p.x, 0) / sel.length;
    const cy = sel.reduce((s, p) => s + p.y, 0) / sel.length;
    return { xs: sel.map((p) => p.x - cx), ys: sel.map((p) => p.y - cy) };
  });
  const w = centred.flatMap(({ xs, ys }) => [xs, ys]); // 2F × P
  const m = w.map((a) => w.map((b) => dot(a, b))); // 2F × 2F
  const { values, vectors } = symmetricEigen(m);
  const order = values.map((value, i) => [value, i] as const).sort((x, y) => y[0] - x[0]).slice(0, 3);
  // No depth information (the head didn't turn): the third component is only rounding noise.
  if (order[2][0] <= 1e-9 * order[0][0]) return null;
  // Camera rows R̂ = U √Λ (2F × 3), shape Ŝ = Λ^-½ Uᵀ W (3 × P).
  const motion = w.map((_, r) => order.map(([value, i]) => vectors[r][i] * Math.sqrt(value)));
  const shapeHat = order.map(([value, i]) => w[0].map((__, p) => w.reduce((s, row, r) => s + vectors[r][i] * row[p], 0) / Math.sqrt(value)));
  // Metric upgrade: each view's rows i, j with i·L·i = j·L·j and i·L·j = 0; the front view's i·L·i = 1.
  const rows: number[][] = [];
  const rhs: number[] = [];
  for (let k = 0; k < f; k += 1) {
    const [i, j] = [motion[2 * k], motion[2 * k + 1]];
    rows.push(quad(i, i).map((value, n) => value - quad(j, j)[n]), quad(i, j));
    rhs.push(0, 0);
  }
  rows.push(quad(motion[0], motion[0]));
  rhs.push(1);
  const [l11, l12, l13, l22, l23, l33] = solveLeastSquares(rows, rhs);
  const q = cholesky([[l11, l12, l13], [l12, l22, l23], [l13, l23, l33]]);
  if (!q) return null;
  // Metric camera rows R = R̂ Q; shape S = Q⁻¹ Ŝ, so R S = R̂ Ŝ.
  const cams = motion.map((row) => [0, 1, 2].map((c) => row[0] * q[0][c] + row[1] * q[1][c] + row[2] * q[2][c]));
  // Q is lower triangular: solve Q x = ŝ by forward substitution for each point (S = Q⁻¹ Ŝ).
  const raw: Vec3[] = shapeHat[0].map((_, p) => {
    const s0 = shapeHat[0][p] / q[0][0];
    const s1 = (shapeHat[1][p] - q[1][0] * s0) / q[1][1];
    const s2 = (shapeHat[2][p] - q[2][0] * s0 - q[2][1] * s1) / q[2][2];
    return [s0, s1, s2];
  });
  // Front view's frame: x = its i row, y = its j row, z = i × j (unit vectors).
  const unit = (a: number[]) => a.map((value) => value / norm(a)) as Vec3;
  const xAxis = unit(cams[0]);
  const yAxis = unit(cams[1]);
  let zAxis = unit(cross(xAxis, yAxis));
  const toFront = (s: Vec3): Vec3 => [dot(s, xAxis), dot(s, yAxis), dot(s, zAxis)];
  let shape: Vec3[] = raw.map(toFront);
  // Depth sign is ambiguous under weak perspective: the nose tip stands out toward the camera.
  const noseAt = points.indexOf(nose);
  const meanZ = shape.reduce((s, p) => s + p[2], 0) / shape.length;
  if (shape[noseAt][2] < meanZ) {
    zAxis = zAxis.map((value) => -value) as Vec3;
    shape = raw.map(toFront);
  }
  const [e0, e1] = [points.indexOf(eyes[0]), points.indexOf(eyes[1])];
  const eye = norm(shape[e0].map((value, i) => value - shape[e1][i]));
  shape = shape.map((p) => p.map((value) => value / eye) as Vec3);
  // Turn of each view: its camera's x row against the front view's frame.
  const yawDegrees = Array.from({ length: f }, (_, k) => {
    const i = unit(cams[2 * k]);
    return (Math.atan2(dot(i, zAxis), dot(i, xAxis)) * 180) / Math.PI;
  });
  // Reprojection error in eye distances.
  let sq = 0;
  for (let r = 0; r < 2 * f; r += 1) for (let p = 0; p < raw.length; p += 1) sq += (dot(cams[r], raw[p]) - w[r][p]) ** 2;
  const frontScale = norm(cams[0]);
  const residual = Math.sqrt(sq / (2 * f * raw.length)) / (frontScale * norm(raw[e0].map((value, i) => value - raw[e1][i])));
  return { shape: new Map(points.map((index, n) => [index, shape[n]])), yawDegrees, residual };
}

// Turn-only variant for this capture (front, then turned left / right): after levelling, each view is
// the face turned about the vertical axis by θ, scaled and shifted. The front view gives each point's
// x; the turned views give x·cos θ + z·sin θ. A grid search over the turn angles (0.5° steps) with
// each point's depth by least squares at every pair; the best pair has the smallest misfit. Steadier
// than the full factorization when both turns go the same way or perspective bends the views.
export function fitDepthTurn(sequence: Point[][], points: number[], eyes: [number, number], nose: number): DepthFit | null {
  const front = sequence[0];
  const unitLength = Math.hypot(front[eyes[0]].x - front[eyes[1]].x, front[eyes[0]].y - front[eyes[1]].y);
  const views = sequence.map((view) => {
    const sel = level(view, eyes).filter((_, i) => points.includes(i));
    const cx = sel.reduce((s, p) => s + p.x, 0) / sel.length;
    const cy = sel.reduce((s, p) => s + p.y, 0) / sel.length;
    return sel.map((p) => ({ x: (p.x - cx) / unitLength, y: (p.y - cy) / unitLength }));
  });
  // Each view's scale from its vertical spread (a turn about the vertical axis leaves y alone).
  const spread = (view: { y: number }[]) => Math.sqrt(view.reduce((s, p) => s + p.y * p.y, 0) / view.length);
  const xs = views.map((view) => view.map((p) => (p.x * spread(views[0])) / spread(view)));
  const x0 = xs[0];
  const turned = xs.slice(1);
  if (turned.length < 2) return null;
  let best: { misfit: number; angles: number[]; depth: number[] } | null = null;
  const grid = Array.from({ length: 181 }, (_, k) => -45 + k * 0.5).filter((a) => Math.abs(a) >= 3);
  for (const a1 of grid) {
    for (const a2 of grid) {
      const angles = [a1, a2].map((a) => (a * Math.PI) / 180);
      const [c, s] = [angles.map(Math.cos), angles.map(Math.sin)];
      const ss = s[0] * s[0] + s[1] * s[1];
      let misfit = 0;
      const depth = x0.map((x, p) => {
        const z = (s[0] * (turned[0][p] - c[0] * x) + s[1] * (turned[1][p] - c[1] * x)) / ss;
        misfit += (turned[0][p] - c[0] * x - s[0] * z) ** 2 + (turned[1][p] - c[1] * x - s[1] * z) ** 2;
        return z;
      });
      if (!best || misfit < best.misfit) best = { misfit, angles: [a1, a2], depth };
    }
  }
  if (!best) return null;
  // Depth sign: the nose stands out toward the camera (the turn directions flip with it).
  const noseAt = points.indexOf(nose);
  const meanZ = best.depth.reduce((s, z) => s + z, 0) / best.depth.length;
  const flip = best.depth[noseAt] < meanZ ? -1 : 1;
  const shape = new Map(points.map((index, n) => [index, [x0[n], views[0][n].y, flip * best!.depth[n]] as Vec3]));
  return { shape, yawDegrees: [0, ...best.angles.map((a) => flip * a)], residual: Math.sqrt(best.misfit / (2 * x0.length)) };
}
