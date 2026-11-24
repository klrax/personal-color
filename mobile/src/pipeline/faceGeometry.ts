// Stages 3.3 (head roll, leveled landmarks) and 3.6 (eye and mouth openness): geometry on the
// landmarks only, no pixels. Ported from the prototype's estimate-head-roll.ts and
// compute-eye-openness.ts / compute-mouth-openness.ts.
import { pipelineConfig } from './config';
import { pick } from './contours';
import { centroid } from './geometry';
import type { Point } from './landmarks';

const config = pipelineConfig.openness;

export type Openness = {
  rollDegrees: number;
  eyeOpenness: number; // mean height / width of both eye contours
  eyesOpenEnough: boolean; // gates the eye-white stages (3.7, 3.8)
  mouthOpenness: number; // inner-lip gap / mouth width
  mouthOpen: boolean; // info only (`teeth-visible`)
};

// 3.3: angle of the line between the two iris centers, taken left to right in the image (radians;
// positive = turned clockwise on screen, as y points down). Sorting by x keeps the sign the same
// whichever iris the model calls left.
export function headRoll(landmarks: readonly Point[]): number {
  const [first, second] = [centroid(pick(landmarks, 'leftIris')), centroid(pick(landmarks, 'rightIris'))].sort(
    (a, b) => a.x - b.x,
  );
  return Math.atan2(second.y - first.y, second.x - first.x);
}

// 3.3: landmarks rotated by −roll about their centroid, so the eyes are level. Only for the
// openness ratios below (axis-aligned boxes aren't roll-invariant); color stages keep the original
// landmarks. Other fields (z) are kept.
export function levelLandmarks<P extends Point>(landmarks: readonly P[], roll: number): P[] {
  const center = centroid(landmarks);
  const cos = Math.cos(-roll);
  const sin = Math.sin(-roll);
  return landmarks.map((p) => {
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    return { ...p, x: center.x + cos * dx - sin * dy, y: center.y + sin * dx + cos * dy };
  });
}

// Height / width of the points' bounding box; 0 when they have no width.
function boxRatio(points: readonly Point[]): number {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const width = Math.max(...xs) - Math.min(...xs);
  return width > 0 ? (Math.max(...ys) - Math.min(...ys)) / width : 0;
}

// 3.6: both eyes' contour height / width, averaged (a natural blink closes both; a wink doesn't gate).
export const eyeOpenness = (leveled: readonly Point[]) =>
  (boxRatio(pick(leveled, 'leftEye')) + boxRatio(pick(leveled, 'rightEye'))) / 2;

// 3.6: gap between the inner lips / outer mouth width. The lips contour splits by position:
// outer lower [0, 10), outer upper [11, 20), inner lower [20, 30), inner upper [31, 41).
export function mouthOpenness(leveled: readonly Point[]): number {
  const lips = pick(leveled, 'lips');
  const gap = Math.max(...lips.slice(20, 30).map((p) => p.y)) - Math.min(...lips.slice(31, 41).map((p) => p.y));
  const outerX = [...lips.slice(0, 10), ...lips.slice(11, 20)].map((p) => p.x);
  const width = Math.max(...outerX) - Math.min(...outerX);
  return width > 0 ? gap / width : 0;
}

export function measureOpenness(landmarks: readonly Point[]): Openness {
  const roll = headRoll(landmarks);
  const leveled = levelLandmarks(landmarks, roll);
  const eyes = eyeOpenness(leveled);
  const mouth = mouthOpenness(leveled);
  return {
    rollDegrees: (roll * 180) / Math.PI,
    eyeOpenness: eyes,
    eyesOpenEnough: eyes >= config.minEyeOpennessRatio,
    mouthOpenness: mouth,
    mouthOpen: mouth > config.maxMouthOpennessRatio,
  };
}
