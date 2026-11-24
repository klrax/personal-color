// B21: worst colors are the best colors of the reading's opposite (prototype lib/model/worst-colors.ts;
// expected points from its own code, Nov 4).
import { variantRegions } from '../../pipeline/season';
import { worstPalette, worstPoint } from '../worstColors';

test("each axis flips and its strength inverts (the prototype's points)", () => {
  const close = (p: { warmCool: number; lightDeep: number }) => [Number(p.warmCool.toFixed(5)), Number(p.lightDeep.toFixed(5))];
  expect(close(worstPoint({ warmCool: -0.3, lightDeep: 0.4 }))).toEqual([0.7, -0.6]);
  expect(close(worstPoint({ warmCool: 0.62, lightDeep: -0.1 }))).toEqual([-0.38, 0.9]);
  expect(close(worstPoint({ warmCool: 0.3, lightDeep: 0.3 }))).toEqual([-0.70007, -0.7]); // a diagonal leans warm/cool
  expect(close(worstPoint({ warmCool: 0, lightDeep: 0.5 }))).toEqual([-1, -0.5]); // on an axis: away from (1, 1)
});

test('near-center readings get a strong opposite: Soft Autumn → Cool Summer, Light Spring → Cool Winter', () => {
  const regions = variantRegions();
  expect(worstPalette(regions['Soft Autumn'].center, 'Soft Autumn').variant).toBe('Cool Summer');
  expect(worstPalette(regions['Light Spring'].center, 'Light Spring').variant).toBe('Cool Winter');
});

test('the worst palette is a full palette', () => {
  const { palette } = worstPalette({ warmCool: -0.5, lightDeep: 0.2 }, 'Warm Spring');
  expect(palette.apparel).toHaveLength(20);
  expect(palette.lips.length).toBeGreaterThan(0);
});
