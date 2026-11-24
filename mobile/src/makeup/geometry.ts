// Where the try-on puts colour (D7), from the face's own outlines: the eyeshadow band around each eye
// (its thickness varies along the lid, from the lash line toward the brow) and the anchors for blush,
// eyeshadow and the side dots. Prototype: lib/image/eyeshadow-geometry.ts and
// computeMakeupAnchorPoints in apply-makeup-overlay.ts (landmark eyeshadow placement, the default
// there; its traced-eyeshadow and soft-circle paths are tuner-only and not ported).
import { centroid } from '../pipeline/geometry';
import type { Point } from '../pipeline/landmarks';
import type { FaceFeatures } from '../saved/thumbnail';
import { MAKEUP_SHAPE } from './shape';
import type { MakeupStyle } from './style';

export type EyeshadowBand = {
  upperCoverage: number; // share of the eyelid (lash line → brow) the upper band covers
  innerTaper: number; // thickness at the inner corner (1 = even)
  wing: number; // past the outer corner, × eye width
  lowerDepth: number; // below the lower lash line, × eye width
  lowerFrom: number; // where along the lower lid (0 inner → 1 outer) the lower band starts
};

export type EyeGeometry = {
  inner: Point;
  outer: Point;
  upper: Point[]; // inner → outer corner, corners included
  lower: Point[];
  width: number;
  lidHeight: number[]; // lash line → brow, per upper-lid point
};

// Lash line to brow when the brow reading is implausible, × eye width.
const FALLBACK_LID_HEIGHT = 0.55;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (v: number) => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};

// The brow's lower edge as y(x): the brow points below a straight-line fit through all of them (the
// contour mixes upper and lower edge), joined in x, interpolated, clamped at the ends.
function browLowerEdge(brow?: Point[]): ((x: number) => number) | undefined {
  if (!brow || brow.length < 4) return undefined;
  const { x: mx, y: my } = centroid(brow);
  const sxx = brow.reduce((s, p) => s + (p.x - mx) ** 2, 0);
  const slope = sxx > 0 ? brow.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / sxx : 0;
  const fit = (x: number) => my + slope * (x - mx);
  let edge = brow.filter((p) => p.y >= fit(p.x)).sort((a, b) => a.x - b.x);
  if (edge.length < 2) edge = [...brow].sort((a, b) => a.x - b.x);
  return (x: number) => {
    if (x <= edge[0].x) return edge[0].y;
    if (x >= edge[edge.length - 1].x) return edge[edge.length - 1].y;
    const i = edge.findIndex((p) => p.x >= x);
    return lerp(edge[i - 1].y, edge[i].y, (x - edge[i - 1].x) / (edge[i].x - edge[i - 1].x || 1));
  };
}

// An eye contour split into upper and lower lid, both inner → outer. The corners are the extreme points
// in x; the inner one is the one nearer the face's centre line.
export function eyeGeometry({ eye, brow }: { eye: Point[]; brow?: Point[] }, faceCenterX: number): EyeGeometry | null {
  const unique = eye.filter((p, i) => eye.findIndex((q) => q.x === p.x && q.y === p.y) === i);
  if (unique.length < 5) return null;
  const left = unique.reduce((a, b) => (b.x < a.x ? b : a));
  const right = unique.reduce((a, b) => (b.x > a.x ? b : a));
  const inner = Math.abs(left.x - faceCenterX) < Math.abs(right.x - faceCenterX) ? left : right;
  const outer = inner === left ? right : left;
  const [ax, ay] = [outer.x - inner.x, outer.y - inner.y];
  const width = Math.hypot(ax, ay);
  if (width === 0) return null;
  const along = (p: Point) => ((p.x - inner.x) * ax + (p.y - inner.y) * ay) / (width * width);
  // Signed distance from the corner-to-corner line (image y points down).
  const side = (p: Point) => (ax * (p.y - inner.y) - ay * (p.x - inner.x)) / width;
  const rest = unique.filter((p) => p !== inner && p !== outer);
  const above = rest.filter((p) => side(p) < 0).sort((a, b) => along(a) - along(b));
  const below = rest.filter((p) => side(p) >= 0).sort((a, b) => along(a) - along(b));
  // The upper lid is the half with the smaller mean y (the line may run either way).
  const meanY = (ps: Point[]) => (ps.length ? ps.reduce((s, p) => s + p.y, 0) / ps.length : Infinity);
  const [upperMid, lowerMid] = meanY(above) <= meanY(below) ? [above, below] : [below, above];
  const upper = [inner, ...upperMid, outer];
  const lower = [inner, ...lowerMid, outer];
  const browY = browLowerEdge(brow);
  const lidHeight = upper.map((p) => {
    const h = browY ? p.y - browY(p.x) : NaN;
    return Number.isFinite(h) && h > 0.2 * width && h < 1.2 * width ? h : FALLBACK_LID_HEIGHT * width;
  });
  return { inner, outer, upper, lower, width, lidHeight };
}

// The band polygon around the eye opening (the overlay erases the opening itself).
export function eyeshadowBandPolygon(geometry: EyeGeometry, band: EyeshadowBand): Point[] {
  const { upper, lower, inner, outer, width, lidHeight } = geometry;
  const last = upper.length - 1;
  // Thickness along the lid: tapers in at both corners, thinner still at the inner one.
  const offset = (i: number) => {
    const t = i / last;
    return band.upperCoverage * lidHeight[i] * lerp(band.innerTaper, 1, t) * (0.3 + 0.7 * Math.sqrt(Math.sin(Math.PI * t)));
  };
  // The outer corner is left out of the upper edge: it runs straight into the outer sweep.
  const top = upper.slice(0, last).map((p, i) => ({ x: p.x, y: p.y - offset(i) }));
  const [dx, dy] = [(outer.x - inner.x) / width, (outer.y - inner.y) / width];
  const outerLift = 0.5 * offset(Math.round(last * 0.8));
  const wingTip = { x: outer.x + dx * band.wing * width, y: outer.y + dy * band.wing * width - 0.35 * band.wing * width - outerLift };
  const lastLower = lower.length - 1;
  const bottom = lower
    .map((p, i) => ({ x: p.x, y: p.y + band.lowerDepth * width * smooth((i / lastLower - band.lowerFrom) / Math.max(0.15, 1 - band.lowerFrom)) }))
    .reverse();
  return [...top, wingTip, ...bottom];
}

// The middle of the upper eyelid band: where the eyeshadow dot points.
export function upperLidCenter(geometry: EyeGeometry, coverage: number): Point {
  const mid = Math.floor(geometry.upper.length / 2);
  return { x: geometry.upper[mid].x, y: geometry.upper[mid].y - 0.5 * coverage * geometry.lidHeight[mid] };
}

export type MakeupAnchors = {
  lip: Point;
  blushLeft: Point;
  blushRight: Point;
  blushCenter: Point; // the side at the larger x, where the blush dot points
  eyeshadowCenter: Point;
  interocularDistance: number; // between the eye centres
  leftDirection: 1 | -1; // outward from the face centre, for mirroring the blush shape
  rightDirection: 1 | -1;
  faceCenterX: number;
};

// Every feature's position, shared by the overlay and the dots so the two can't drift apart.
export function makeupAnchors(features: FaceFeatures, style: MakeupStyle): MakeupAnchors | null {
  const { lips, leftEye, rightEye } = features;
  if (lips.length < 3 || leftEye.length === 0 || rightEye.length === 0) return null;
  const [l, r] = [centroid(leftEye), centroid(rightEye)];
  const faceCenterX = (l.x + r.x) / 2;
  const interocularDistance = Math.hypot(r.x - l.x, r.y - l.y);
  const direction = (eye: Point): 1 | -1 => (eye.x >= faceCenterX ? 1 : -1);
  const blush = (eye: Point) => ({
    x: eye.x + style.blushOffsetX * interocularDistance * direction(eye),
    y: eye.y + style.blushOffsetY * interocularDistance,
  });
  const useRight = r.x >= l.x;
  const geometry = eyeGeometry(useRight ? { eye: rightEye, brow: features.rightEyebrow } : { eye: leftEye, brow: features.leftEyebrow }, faceCenterX);
  const eye = useRight ? r : l;
  return {
    lip: centroid(lips),
    blushLeft: blush(l),
    blushRight: blush(r),
    blushCenter: blush(eye),
    eyeshadowCenter: geometry
      ? upperLidCenter(geometry, MAKEUP_SHAPE.eyeshadow.blended.upperCoverage)
      : { x: eye.x, y: eye.y - style.eyeshadowOffsetY * interocularDistance },
    interocularDistance,
    leftDirection: direction(l),
    rightDirection: direction(r),
    faceCenterX,
  };
}
