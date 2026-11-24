// Polygon helpers for face regions (convex hulls of contours), ported from the prototype's
// lib/image/polygon-geometry.ts, iris-circle.ts and estimate-face-visibility.ts. Points are
// { x, y } in pixels.
import type { Box, Point } from './landmarks';

export const centroid = (points: readonly Point[]): Point => ({
  x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
  y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
});

// Smallest box around the points.
export const boundsOf = (points: readonly Point[]): Box => ({
  x0: Math.min(...points.map((point) => point.x)),
  y0: Math.min(...points.map((point) => point.y)),
  x1: Math.max(...points.map((point) => point.x)),
  y1: Math.max(...points.map((point) => point.y)),
});

// > 0 when o → a → b turns counter-clockwise (in x-right, y-up terms).
const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

// One half of the hull: walks the sorted points, dropping any that would make a non-left turn.
// The last point is left off; it starts the other half.
function halfHull(sorted: readonly Point[]): Point[] {
  const hull: Point[] = [];
  for (const point of sorted) {
    while (hull.length >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], point) <= 0) hull.pop();
    hull.push(point);
  }
  hull.pop();
  return hull;
}

// Convex hull (Andrew's monotone chain). Fewer than 3 points come back as given.
export function convexHull(points: readonly Point[]): Point[] {
  if (points.length < 3) return [...points];
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  return [...halfHull(sorted), ...halfHull([...sorted].reverse())];
}

// Moves every vertex toward (scale < 1) or away from (scale > 1) the vertices' mean.
export function scaleFromCentroid(polygon: readonly Point[], scale: number): Point[] {
  if (polygon.length === 0) return [];
  const center = centroid(polygon);
  return polygon.map((point) => ({
    x: center.x + (point.x - center.x) * scale,
    y: center.y + (point.y - center.y) * scale,
  }));
}

export type Circle = { x: number; y: number; radius: number };

// The iris as a circle (spec 2). Its 4 ring landmarks sit on the iris edge, so their hull (a
// diamond) would overshoot left/right and cut inside on the diagonals. Center = mean of the unique
// ring points (the contour lists the first one twice); radius = mean distance to them × scale.
export function irisCircle(ring: readonly Point[], scale: number): Circle {
  const unique = ring.filter((point, i) => ring.findIndex((other) => other.x === point.x && other.y === point.y) === i);
  const center = centroid(unique);
  const radius = unique.reduce((sum, point) => sum + Math.hypot(point.x - center.x, point.y - center.y), 0) / unique.length;
  return { ...center, radius: radius * scale };
}

// Squared distances: same answer as distance ≤ radius (both sides are ≥ 0), without a square root
// per pixel.
export const isInCircle = (point: Point, circle: Circle) =>
  (point.x - circle.x) ** 2 + (point.y - circle.y) ** 2 <= circle.radius ** 2;

// Even-odd rule: a ray from the point crosses the outline an odd number of times when inside.
export function isPointInPolygon(point: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses = a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
    inside = inside !== crosses;
  }
  return inside;
}

// Shoelace formula; either winding.
export function polygonArea(polygon: readonly Point[]): number {
  let twiceArea = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    twiceArea += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twiceArea) / 2;
}

// One edge of the clipping rectangle: which side is inside, and where a segment crosses it.
type ClipEdge = { inside: (p: Point) => boolean; crossing: (a: Point, b: Point) => Point };

// One Sutherland–Hodgman pass: the polygon's part on the inside of one edge.
function clipToEdge(polygon: readonly Point[], { inside, crossing }: ClipEdge): Point[] {
  const output: Point[] = [];
  for (let i = 0; i < polygon.length; i += 1) {
    const current = polygon[i];
    const previous = polygon[(i + polygon.length - 1) % polygon.length];
    if (inside(current) !== inside(previous)) output.push(crossing(previous, current));
    if (inside(current)) output.push(current);
  }
  return output;
}

// The part of a convex polygon inside the rectangle 0…width × 0…height.
export function clipToRect(polygon: readonly Point[], width: number, height: number): Point[] {
  const edges: ClipEdge[] = [
    { inside: (p) => p.x >= 0, crossing: (a, b) => ({ x: 0, y: a.y + ((b.y - a.y) * (0 - a.x)) / (b.x - a.x) }) },
    {
      inside: (p) => p.x <= width,
      crossing: (a, b) => ({ x: width, y: a.y + ((b.y - a.y) * (width - a.x)) / (b.x - a.x) }),
    },
    { inside: (p) => p.y >= 0, crossing: (a, b) => ({ x: a.x + ((b.x - a.x) * (0 - a.y)) / (b.y - a.y), y: 0 }) },
    {
      inside: (p) => p.y <= height,
      crossing: (a, b) => ({ x: a.x + ((b.x - a.x) * (height - a.y)) / (b.y - a.y), y: height }),
    },
  ];
  return edges.reduce(clipToEdge, [...polygon]);
}
