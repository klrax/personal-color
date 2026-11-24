import { pipelineConfig } from '../config';
import { depthScore, withDepth, type DepthMeasures } from '../depthFactor';
import type { RawScores } from '../scores';

const { measures } = pipelineConfig.depthFactor;
const scores: RawScores = { warmCool: 0.02, lightDeep: 0.3, lightDeepWithoutLipScale: 0.2, pigment: 28 };
// Measures at the reference averages (each centre undone by its correction).
const average: DepthMeasures = {
  nasalProtrusion: measures.nasalProtrusion.center / measures.nasalProtrusion.correction,
  noseVsCheeks: measures.noseVsCheeks.center,
  noseVsFaceEdge: measures.noseVsFaceEdge.center,
  browVsEyeCorners: measures.browVsEyeCorners.center,
};

test('the reference averages score 0; one spread more on any one measure adds a quarter', () => {
  expect(depthScore(average)).toBeCloseTo(0);
  for (const key of Object.keys(average) as (keyof DepthMeasures)[]) {
    const { correction, spread } = measures[key];
    expect(depthScore({ ...average, [key]: average[key] + spread / correction })).toBeCloseTo(0.25);
  }
});

test('the first head-turn sequence (flatter than the references) scores about −1.2', () => {
  expect(depthScore({ nasalProtrusion: 0.143, noseVsCheeks: 0.377, noseVsFaceEdge: 1.108, browVsEyeCorners: 0.202 })).toBeCloseTo(-1.21, 1);
});

test('more depth pulls light/deep deeper, less depth lighter, by weight × score; nothing else moves', () => {
  expect(withDepth(scores, 1, 0.5)).toEqual({ ...scores, lightDeep: 0.3 - 0.5 });
  expect(withDepth(scores, -1, 0.5).lightDeep).toBeCloseTo(0.8);
  expect(withDepth(scores, 2, 0)).toEqual(scores);
});

// D10 (user, 2026-11-07): on, because the head-turn step now supplies the depth score (was off for single photos).
test('on, so the head-turn step runs', () => {
  expect(pipelineConfig.depthFactor.enabled).toBe(true);
});
