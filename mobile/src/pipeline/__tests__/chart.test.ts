// Chart point (3.13) from made-up raw scores, with the configured lines.
import { chartPoint, coreRadius, pigmentRadius } from '../chart';
import { pipelineConfig } from '../config';
import { PIGMENT_POPULATION } from '../pigmentPopulation';
import { pigmentPercentile, type RawScores } from '../scores';
import { classifySeason } from '../season';

const { warmCool, lightDeep, pigmentInner } = pipelineConfig.chart;
// Raw scores whose unit direction is (dx, dy) in spreads from the lines, at a given pigment.
const raw = (dx: number, dy: number, pigment = 30): RawScores => ({
  warmCool: warmCool.center + dx * warmCool.spread,
  lightDeep: lightDeep.center + dy * lightDeep.spread,
  lightDeepWithoutLipScale: 0,
  pigment,
});

test('the direction is scaled so the larger axis sits at the pigment radius', () => {
  const r = pigmentRadius(30);
  const point = chartPoint(raw(-2, 1));
  expect(point.warmCool).toBeCloseTo(-r);
  expect(point.lightDeep).toBeCloseTo(r / 2);
});

test('45° stays 45°; both on the lines → light side at the pigment radius', () => {
  const diagonal = chartPoint(raw(0.3, 0.3));
  expect(diagonal.warmCool).toBeCloseTo(diagonal.lightDeep);
  expect(chartPoint(raw(0, 0))).toEqual({ warmCool: 0, lightDeep: pigmentRadius(30) });
});

test('radius: √ of the pigment percentile, at least 0.03; the core edge is the inner line', () => {
  expect(pigmentRadius(30)).toBeCloseTo(Math.sqrt(pigmentPercentile(30)));
  expect(pigmentRadius(0)).toBe(0.03);
  expect(pigmentRadius(100)).toBe(1);
  expect(coreRadius()).toBeCloseTo(Math.sqrt(pigmentPercentile(pigmentInner)));
});

// B19: the pigment table only sets distances. Any other population (here a shifted and stretched
// one) leaves every season and sub-season as it was: the dot and the core edge go through the same
// ranks, so "inside the core" stays "pigment ≤ the inner line". (Exactly on a diagonal, warm/cool and
// light/deep tie and rounding may break the tie either way; the sweep stays off the diagonals.)
test('another pigment table moves points but never changes a season or sub-season', () => {
  const other = PIGMENT_POPULATION.map((value) => value * 1.15 - 2);
  let moved = 0;
  for (let n = 0; n < 21 * 21 * 9; n += 1) {
    const scores = raw(-2 + (n % 21) * 0.2, -1.93 + (Math.floor(n / 21) % 21) * 0.2, 14 + Math.floor(n / 441) * 3.5);
    const [a, b] = [chartPoint(scores), chartPoint(scores, other)];
    expect(classifySeason(b, coreRadius(other)).variant).toBe(classifySeason(a, coreRadius()).variant);
    if (Math.hypot(a.warmCool - b.warmCool, a.lightDeep - b.lightDeep) > 0.01) moved += 1;
  }
  expect(moved).toBeGreaterThan(1000);
});
