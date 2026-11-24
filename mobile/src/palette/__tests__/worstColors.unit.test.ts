// B21 unit: worst colors. Rule: x → −sign(x)·(1 − |x|), the best colors of that opposite point
// (prototype lib/model/worst-colors.ts). The per-center table comes from the prototype's own code, run
// with this app's core radius (scratch run, Nov 7).
import { chartPoint, type ChartPoint } from '../../pipeline/chart';
import { VARIANT_PALETTES } from '../../pipeline/palettes';
import { classifySeason, variantRegions, type SeasonVariant } from '../../pipeline/season';
import { shiftPalette } from '../dynamicPalette';
import { worstPalette, worstPoint } from '../worstColors';

const VARIANTS = Object.keys(VARIANT_PALETTES) as SeasonVariant[];
const STRICTLY_INSIDE = [-0.97, -0.81, -0.62, -0.37, -0.11, 0.09, 0.33, 0.58, 0.83, 0.96];
const offDiagonalGrid = STRICTLY_INSIDE.flatMap((warmCool) => STRICTLY_INSIDE.map((lightDeep) => ({ warmCool, lightDeep }))).filter(
  (p) => Math.abs(Math.abs(p.warmCool) - Math.abs(p.lightDeep)) > 1e-3,
);

describe('worstPoint', () => {
  test('flips each axis and inverts its strength, off any diagonal', () => {
    for (const point of offDiagonalGrid) {
      const opposite = worstPoint(point);
      expect(opposite.warmCool).toBeCloseTo(-Math.sign(point.warmCool) * (1 - Math.abs(point.warmCool)), 12);
      expect(opposite.lightDeep).toBeCloseTo(-Math.sign(point.lightDeep) * (1 - Math.abs(point.lightDeep)), 12);
    }
  });

  test('applying it twice comes back to the reading', () => {
    for (const point of offDiagonalGrid) {
      const back = worstPoint(worstPoint(point));
      expect(back.warmCool).toBeCloseTo(point.warmCool, 12);
      expect(back.lightDeep).toBeCloseTo(point.lightDeep, 12);
    }
  });

  test("on an axis it goes to the far side from the sub-season's center", () => {
    expect(worstPoint({ warmCool: 0, lightDeep: -0.3 }, 'Soft Autumn').warmCool).toBe(1); // its center is warm
    expect(worstPoint({ warmCool: 0, lightDeep: -0.3 }, 'Bright Winter').warmCool).toBe(-1); // its center is cool
    expect(worstPoint({ warmCool: -0.3, lightDeep: 0 }, 'Soft Autumn').lightDeep).toBe(1); // deep
    expect(worstPoint({ warmCool: -0.3, lightDeep: 0 }, 'Bright Spring').lightDeep).toBe(-1); // light
  });

  test('on an axis without a sub-season it goes warm and deep', () => {
    expect(worstPoint({ warmCool: 0, lightDeep: 0 })).toEqual({ warmCool: expect.closeTo(-1, 3), lightDeep: -1 });
  });

  test('only an exact diagonal gets the warm/cool nudge, and the nudge is tiny', () => {
    const onDiagonal = worstPoint({ warmCool: 0.3, lightDeep: 0.3 });
    expect(onDiagonal.lightDeep).toBeCloseTo(-0.7, 12);
    expect(Math.abs(onDiagonal.warmCool)).toBeGreaterThan(Math.abs(onDiagonal.lightDeep));
    expect(Math.abs(onDiagonal.warmCool) - 0.7).toBeLessThan(1e-3);
    expect(worstPoint({ warmCool: 0.3, lightDeep: 0.31 }).warmCool).toBeCloseTo(-0.7, 12);
  });

  test('the nudge breaks a diagonal tie to the undertone type', () => {
    expect(classifySeason(worstPoint({ warmCool: -0.3, lightDeep: -0.3 })).variant).toBe('Cool Summer');
    expect(classifySeason(worstPoint({ warmCool: 0.2, lightDeep: 0.2 })).variant).toBe('Warm Autumn');
  });
});

describe('worstPalette', () => {
  test('strictly inside the chart the opposite is on the other side of both axes', () => {
    const sameSide = offDiagonalGrid.filter((point) => {
      const { point: opposite } = worstPalette(point);
      return Math.sign(opposite.warmCool) === Math.sign(point.warmCool) || Math.sign(opposite.lightDeep) === Math.sign(point.lightDeep);
    });
    expect(sameSide).toEqual([]);
  });

  test('the sub-season is the one the opposite point classifies as, and the palette is its shifted one', () => {
    const point = { warmCool: -0.31, lightDeep: 0.72 };
    const worst = worstPalette(point, 'Light Spring');
    expect(worst.point).toEqual(worstPoint(point, 'Light Spring'));
    expect(worst.variant).toBe(classifySeason(worst.point).variant);
    expect(worst.palette).toEqual(shiftPalette(worst.variant, worst.point));
  });

  test.each<[SeasonVariant, SeasonVariant]>([
    ['Warm Spring', 'Deep Winter'],
    ['Light Spring', 'Cool Winter'],
    ['Bright Spring', 'Cool Winter'],
    ['Cool Summer', 'Deep Autumn'],
    ['Light Summer', 'Warm Autumn'],
    ['Soft Summer', 'Warm Autumn'],
    ['Warm Autumn', 'Light Summer'],
    ['Deep Autumn', 'Cool Summer'],
    ['Soft Autumn', 'Cool Summer'],
    ['Cool Winter', 'Light Spring'],
    ['Deep Winter', 'Warm Spring'],
    ['Bright Winter', 'Warm Spring'],
  ])("at %s's center the worst colors are %s's", (variant, opposite) => {
    expect(worstPalette(variantRegions()[variant].center, variant).variant).toBe(opposite);
  });

  test.each(VARIANTS)('%s: a full palette, with the opposite season never the reading’s own', (variant) => {
    const { center } = variantRegions()[variant];
    const worst = worstPalette(center, variant);
    expect(classifySeason(center).season).not.toBe(classifySeason(worst.point).season);
    expect(worst.palette.apparel).toHaveLength(20);
    expect(worst.palette.lips).toHaveLength(VARIANT_PALETTES[worst.variant].lips.length);
  });

  test('the worst colors move with the reading', () => {
    const a = worstPalette({ warmCool: -0.31, lightDeep: 0.72 }, 'Light Spring');
    const b = worstPalette({ warmCool: -0.41, lightDeep: 0.82 }, 'Light Spring');
    expect(a.palette.lips).not.toEqual(b.palette.lips);
  });
});

// The user's rule (Nov 7): the worst colors are always on the opposite side of each axis, also for a
// reading exactly on a chart edge. On the +1 edges this intentionally differs from the prototype.
describe('readings exactly on a chart edge', () => {
  // Season quadrants (3.14): Spring warm & light, Summer cool & light, Autumn warm & deep, Winter cool & deep.
  const sides = (point: ChartPoint) => {
    const { season } = classifySeason(point);
    return { warm: season === 'Spring' || season === 'Autumn', light: season === 'Spring' || season === 'Summer' };
  };
  const expectOpposite = (reading: ChartPoint, opposite: ChartPoint) => {
    expect(sides(opposite)).toEqual({ warm: !sides(reading).warm, light: !sides(reading).light });
  };

  test.each([
    [1, 0.5],
    [0.5, 1],
    [1, 1],
    [1, -0.5],
    [-0.5, 1],
    [1, -1],
    [-1, 1],
    [-1, 0.5],
    [0.5, -1],
    [-1, -0.5],
    [-0.5, -1],
    [-1, -1],
  ])('(%d, %d): the worst point is on the opposite side of both axes', (warmCool, lightDeep) => {
    const reading = { warmCool, lightDeep };
    expectOpposite(reading, worstPoint(reading));
    expectOpposite(reading, worstPoint(reading, classifySeason(reading).variant));
  });

  test.each([
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ])("(%d, %d), an edge and an axis: opposite too, given the reading's sub-season", (warmCool, lightDeep) => {
    const reading = { warmCool, lightDeep };
    expectOpposite(reading, worstPoint(reading, classifySeason(reading).variant));
  });

  test.each([
    [1, 0.5],
    [0.5, 1],
    [1, 1],
    [-1, 0.5],
    [0.5, -1],
    [-1, -1],
  ])('(%d, %d): the palette returned is that of the opposite season, in full', (warmCool, lightDeep) => {
    const reading = { warmCool, lightDeep };
    const worst = worstPalette(reading, classifySeason(reading).variant);
    expect(classifySeason(worst.point).variant).toBe(worst.variant);
    expectOpposite(reading, worst.point);
    expect(worst.palette.apparel).toHaveLength(20);
    expect(worst.palette.lips.map((color) => color.hex).join('')).toMatch(/^(#[0-9A-F]{6})+$/);
  });

  test('a full-strength trait still maps to a weak opposite, right beside the axis', () => {
    const edge = [{ warmCool: 1, lightDeep: 0.5 }, { warmCool: 0.5, lightDeep: 1 }, { warmCool: -1, lightDeep: 0.5 }, { warmCool: 0.5, lightDeep: -1 }];
    const strongest = edge.map((reading) => worstPoint(reading)).map((point) => Math.min(Math.abs(point.warmCool), Math.abs(point.lightDeep)));
    for (const distance of strongest) expect(distance).toBeLessThan(1e-3);
  });

  test('the other axis of an edge reading still follows the rule', () => {
    expect(worstPoint({ warmCool: 1, lightDeep: 0.5 }).lightDeep).toBeCloseTo(-0.5, 12);
    expect(worstPoint({ warmCool: 0.5, lightDeep: 1 }).warmCool).toBeCloseTo(-0.5, 12);
  });

  test('just inside the +1 edge the plain rule applies', () => {
    expect(worstPoint({ warmCool: 0.999, lightDeep: 0.5 }).warmCool).toBeCloseTo(-0.001, 12);
    expect(worstPoint({ warmCool: 0.5, lightDeep: 0.99 }).lightDeep).toBeCloseTo(-0.01, 12);
  });

  test('a reading at the top of the pigment population reaches the edge, and still gets the opposite', () => {
    const reading = chartPoint({ warmCool: 100, lightDeep: 20, lightDeepWithoutLipScale: 0, pigment: 1000 });
    expect(reading.warmCool).toBe(1);
    expectOpposite(reading, worstPoint(reading, classifySeason(reading).variant));
  });
});
