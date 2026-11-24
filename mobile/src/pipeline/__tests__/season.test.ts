// Season and sub-season (3.14) from chart points, and the secondary sub-season.
import { classifySeason, secondaryVariant } from '../season';

const CORE = 0.5;
const at = (warmCool: number, lightDeep: number) => classifySeason({ warmCool, lightDeep }, CORE);

test('quadrants: warm (x < 0) & light (y ≥ 0) Spring, warm & deep Autumn, cool & light Summer, cool & deep Winter', () => {
  expect(at(-0.8, 0.2).season).toBe('Spring');
  expect(at(-0.8, -0.2).season).toBe('Autumn');
  expect(at(0.8, 0.2).season).toBe('Summer');
  expect(at(0.8, -0.2).season).toBe('Winter');
});

test('on the lines: x = 0 counts as cool, y = 0 as light', () => {
  expect(at(0, 0.8).season).toBe('Summer');
  expect(at(-0.8, 0).season).toBe('Spring');
});

test('inside the core the chroma type; outside, the stronger axis', () => {
  expect(at(-0.3, 0.2).variant).toBe('Bright Spring');
  expect(at(0.3, 0.2).variant).toBe('Soft Summer');
  expect(at(-0.3, -0.2).variant).toBe('Soft Autumn');
  expect(at(0.3, -0.2).variant).toBe('Bright Winter');
  expect(at(-0.9, 0.6).variant).toBe('Warm Spring');
  expect(at(-0.6, 0.9).variant).toBe('Light Spring');
  expect(at(0.6, -0.9).variant).toBe('Deep Winter');
  expect(at(-0.9, 0.6).subDescriptor).toBe('Warm · Light · Golden');
});

test('secondary: the neighbor across the nearby edge, never the primary', () => {
  // Warm Spring just below the diagonal to Light Spring.
  expect(secondaryVariant({ warmCool: -0.8, lightDeep: 0.75 }, CORE)).toBe('Light Spring');
  // Deep in Bright Winter's core, near its warm edge.
  expect(secondaryVariant({ warmCool: 0.05, lightDeep: -0.3 }, CORE)).toBe('Soft Autumn');
});
