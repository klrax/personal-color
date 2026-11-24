import { BUBBLES, bubbleAt, phaseAt, sparkleAt } from '../keyframes';

const bubble = BUBBLES[0]; // peak 0.6, drift 20

test('phase wraps, and a negative CSS delay starts the cycle partway', () => {
  expect(phaseAt(0, 26, -3)).toBeCloseTo(3 / 26);
  expect(phaseAt(26, 26, -3)).toBeCloseTo(3 / 26);
  expect(phaseAt(1, 4, 2)).toBeCloseTo(0.75);
});

test('a bubble rises 52% of the screen by mid-cycle and 108% by the end, swaying mid-cycle', () => {
  expect(bubbleAt(0, bubble, 1000)).toEqual({ dx: 0, dy: 0, scale: 0.9, opacity: 0 });
  expect(bubbleAt(0.5, bubble, 1000)).toEqual({ dx: 20, dy: -520, scale: 1, opacity: 0.6 });
  const end = bubbleAt(1, bubble, 1000);
  expect(end.dx).toBeCloseTo(0);
  expect(end.dy).toBeCloseTo(-1080);
  expect(end.scale).toBeCloseTo(1.06);
  expect(end.opacity).toBeCloseTo(0);
});

test('a bubble fades in over the first 10% and out after 85%', () => {
  expect(bubbleAt(0.05, bubble, 1000).opacity).toBeCloseTo(0.3);
  expect(bubbleAt(0.85, bubble, 1000).opacity).toBeCloseTo(0.6);
  expect(bubbleAt(0.925, bubble, 1000).opacity).toBeCloseTo(0.3);
});

test('a sparkle is hidden and small at the ends, full and turned 45° mid-cycle', () => {
  expect(sparkleAt(0)).toEqual({ opacity: 0, scale: 0.3, rotateDeg: 0 });
  expect(sparkleAt(0.5)).toEqual({ opacity: 1, scale: 1, rotateDeg: 45 });
  expect(sparkleAt(1)).toEqual({ opacity: 0, scale: 0.3, rotateDeg: 0 });
});
