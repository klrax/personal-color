// Chart point (3.13): raw scores → a point on the season chart, [−1, 1] each way (x warm/cool, warm
// left; y light/deep, light up). Direction from the warm/cool and light/deep lines; distance from the
// center by lip pigment RANK (r = √percentile), so equal numbers of people get equal chart area and the
// Bright/Soft core holds exactly the people below its line. Prototype: lib/model/chart-position.ts,
// thresholds hand-set in manual-thresholds.ts.
import { pipelineConfig } from './config';
import { PIGMENT_POPULATION } from './pigmentPopulation';
import { pigmentPercentile, type RawScores } from './scores';

const settings = pipelineConfig.chart;

export type ChartPoint = { warmCool: number; lightDeep: number };

// Lips at the very bottom of the population keep a little distance, so their direction (and the
// season's quadrant) survives.
const MIN_RADIUS = 0.03;

// `table`: the population's pigment percentiles (the shipped one unless a test passes another).
export const pigmentRadius = (pigment: number, table: readonly number[] = PIGMENT_POPULATION) =>
  Math.max(MIN_RADIUS, Math.min(1, Math.sqrt(pigmentPercentile(pigment, table))));

// Edge of the Bright/Soft core.
export const coreRadius = (table: readonly number[] = PIGMENT_POPULATION) => pigmentRadius(settings.pigmentInner, table);

const clamp1 = (value: number) => Math.max(-1, Math.min(1, value));

export function chartPoint(scores: RawScores, table: readonly number[] = PIGMENT_POPULATION): ChartPoint {
  const r = pigmentRadius(scores.pigment, table);
  const x = (scores.warmCool - settings.warmCool.center) / settings.warmCool.spread;
  const y = (scores.lightDeep - settings.lightDeep.center) / settings.lightDeep.spread;
  const length = Math.max(Math.abs(x), Math.abs(y));
  // Exactly on both lines: no direction, so on the light/deep axis (light side) at the pigment distance.
  if (length === 0) return { warmCool: 0, lightDeep: r };
  return { warmCool: clamp1((r * x) / length), lightDeep: clamp1((r * y) / length) };
}
