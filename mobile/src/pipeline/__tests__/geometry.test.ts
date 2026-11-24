// Polygon helpers on shapes whose answers are easy to check by hand.
import {
  boundsOf,
  centroid,
  clipToRect,
  convexHull,
  irisCircle,
  isInCircle,
  isPointInPolygon,
  polygonArea,
  scaleFromCentroid,
} from '../geometry';

const square = [
  { x: 0, y: 0 },
  { x: 2, y: 0 },
  { x: 2, y: 2 },
  { x: 0, y: 2 },
];
// A "C" opening to the right: the notch is the triangle (4, 1), (1, 2), (4, 3), outside the shape.
const cShape = [
  { x: 0, y: 0 },
  { x: 4, y: 0 },
  { x: 4, y: 1 },
  { x: 1, y: 2 },
  { x: 4, y: 3 },
  { x: 4, y: 4 },
  { x: 0, y: 4 },
];
const sortedKeys = (points: { x: number; y: number }[]) => points.map((p) => `${p.x},${p.y}`).sort();

describe('centroid', () => {
  test('is the mean of the points, a repeated point counting twice', () => {
    expect(centroid(square)).toEqual({ x: 1, y: 1 });
    expect(centroid([...square, square[0]])).toEqual({ x: 0.8, y: 0.8 });
  });
});

describe('convexHull', () => {
  test('keeps the corners and drops inside and edge points, without reordering the input', () => {
    const points = [{ x: 1, y: 1 }, ...square, { x: 1, y: 0 }];
    const before = JSON.stringify(points);
    expect(sortedKeys(convexHull(points))).toEqual(sortedKeys(square));
    expect(JSON.stringify(points)).toBe(before);
  });

  test('returns fewer than 3 points as given', () => {
    expect(convexHull([{ x: 3, y: 4 }])).toEqual([{ x: 3, y: 4 }]);
  });
});

describe('scaleFromCentroid', () => {
  test('shrinks and grows around the centroid', () => {
    expect(scaleFromCentroid(square, 0.5)).toEqual([
      { x: 0.5, y: 0.5 },
      { x: 1.5, y: 0.5 },
      { x: 1.5, y: 1.5 },
      { x: 0.5, y: 1.5 },
    ]);
    expect(scaleFromCentroid(square, 2)[2]).toEqual({ x: 3, y: 3 });
    expect(scaleFromCentroid([], 2)).toEqual([]);
  });
});

describe('isPointInPolygon', () => {
  test('inside, outside, and in the notch of a shape with a dent', () => {
    expect(isPointInPolygon({ x: 1, y: 1 }, square)).toBe(true);
    expect(isPointInPolygon({ x: 3, y: 1 }, square)).toBe(false);
    expect(isPointInPolygon({ x: 0.5, y: 2 }, cShape)).toBe(true);
    expect(isPointInPolygon({ x: 3, y: 2 }, cShape)).toBe(false); // in the notch
    expect(isPointInPolygon({ x: 3, y: 0.5 }, cShape)).toBe(true);
  });
});

describe('polygonArea', () => {
  test('shoelace area, the same for either winding', () => {
    expect(polygonArea(square)).toBe(4);
    expect(polygonArea([...square].reverse())).toBe(4);
    expect(
      polygonArea([
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 0, y: 3 },
      ]),
    ).toBe(6);
    // 4 × 4 square minus the notch triangle (base 2 along x = 4, tip at x = 1: 2 × 3 / 2 = 3).
    expect(polygonArea(cShape)).toBe(13);
  });
});

describe('clipToRect', () => {
  test('keeps the part inside the frame', () => {
    const halfOut = square.map((p) => ({ x: p.x + 1, y: p.y })); // x 1…3 in a 2-wide frame
    expect(polygonArea(clipToRect(halfOut, 2, 2))).toBe(2);
    expect(polygonArea(clipToRect(square, 10, 10))).toBe(4);
    expect(clipToRect(square.map((p) => ({ x: p.x + 5, y: p.y })), 2, 2)).toEqual([]);
  });

  test('cuts tips off at two frame edges', () => {
    // Diamond of area 8; a 3 × 3 frame cuts a triangle of area 1 off the right tip and one off the bottom.
    const diamond = [
      { x: 2, y: 0 },
      { x: 4, y: 2 },
      { x: 2, y: 4 },
      { x: 0, y: 2 },
    ];
    expect(polygonArea(clipToRect(diamond, 3, 3))).toBeCloseTo(6);
  });
});

describe('boundsOf', () => {
  test('smallest box around the points', () => {
    expect(
      boundsOf([
        { x: 3, y: -1 },
        { x: -2, y: 4 },
        { x: 5, y: 2 },
      ]),
    ).toEqual({ x0: -2, y0: -1, x1: 5, y1: 4 });
  });
});

describe('irisCircle', () => {
  // 474 … 477 on a circle of radius 10 around (100, 90), the first repeated.
  const ring = [
    { x: 110, y: 90 },
    { x: 100, y: 80 },
    { x: 90, y: 90 },
    { x: 100, y: 100 },
    { x: 110, y: 90 },
  ];

  test('center and radius from the unique points; the repeat does not pull the center', () => {
    expect(irisCircle(ring, 1)).toEqual({ x: 100, y: 90, radius: 10 });
    expect(irisCircle(ring.slice(0, 4), 1)).toEqual({ x: 100, y: 90, radius: 10 });
  });

  test('scale changes the radius only', () => {
    expect(irisCircle(ring, 0.4)).toEqual({ x: 100, y: 90, radius: 4 });
    expect(irisCircle(ring, 1.2).radius).toBeCloseTo(12);
  });
});

describe('isInCircle', () => {
  const circle = { x: 100, y: 90, radius: 10 };
  test('inside, on the edge (counts as inside), outside', () => {
    expect(isInCircle({ x: 105, y: 90 }, circle)).toBe(true);
    expect(isInCircle({ x: 100, y: 100 }, circle)).toBe(true);
    expect(isInCircle({ x: 108, y: 98 }, circle)).toBe(false); // √(64 + 64) ≈ 11.3
  });
});
