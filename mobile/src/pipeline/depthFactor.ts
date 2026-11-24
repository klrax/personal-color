// F8 (experimental): facial depth's pull on light/deep. A face with more depth (the nose standing out
// further) reads deeper: darker colours deepen its existing shadows; a flatter face reads lighter:
// lighter colours make it look fuller (user, 2026-10-31). Depth comes from a head-turn sequence (spike
// F7, `faceDepth.ts`): four measures in outer-canthal widths. The lips are left out (user,
// 2026-10-31).
import { pipelineConfig } from './config';
import type { RawScores } from './scores';

const settings = pipelineConfig.depthFactor;

export type DepthMeasures = Record<keyof typeof settings.measures, number>;

// Each measure standardised (0 = the reference average, +1 = one spread more depth), then averaged.
export function depthScore(measures: DepthMeasures): number {
  const keys = Object.keys(settings.measures) as (keyof DepthMeasures)[];
  const total = keys.reduce((sum, key) => {
    const { correction, center, spread } = settings.measures[key];
    return sum + (measures[key] * correction - center) / spread;
  }, 0);
  return total / keys.length;
}

// Light/deep pulled by the depth score: positive light/deep = light, so more depth subtracts.
export function withDepth(scores: RawScores, score: number, weight: number = settings.weight): RawScores {
  return { ...scores, lightDeep: scores.lightDeep - weight * score };
}
