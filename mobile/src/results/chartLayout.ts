// Geometry of the results chart (D6, D11): chart units (−1..1, light up) → px, the sub-season regions
// as exact polygons, where the "You" label and the region pills go, the suitable ring. Prototype:
// lib/chart/result-chart-model.ts, components/chart-regions.tsx, lib/chart/region-labels.ts.
import { coreRadius, type ChartPoint } from '../pipeline/chart';
import { isPointInPolygon } from '../pipeline/geometry';
import { SUITABLE_RING_RADIUS, type Season, type SeasonVariant } from '../pipeline/season';

export type Px = { x: number; y: number };
export type Box = { l: number; t: number; r: number; b: number };

const clamp1 = (value: number) => Math.max(-1, Math.min(1, value));

export const toPx = (point: ChartPoint, size: number): Px => ({
  x: ((clamp1(point.warmCool) + 1) / 2) * size,
  y: ((1 - clamp1(point.lightDeep)) / 2) * size,
});

// The ring is SUITABLE_RING_RADIUS in chart units; the −1..1 span is the chart's width.
export const ringDiameterPx = (size: number) => SUITABLE_RING_RADIUS * size;

// The dot, kept this far inside the chart's edge: a reading at ±1 would otherwise sit half outside.
const DOT_INSET = 12;
export const dotPx = (point: ChartPoint, size: number): Px => {
  const at = toPx(point, size);
  const inside = (v: number) => Math.max(DOT_INSET, Math.min(size - DOT_INSET, v));
  return { x: inside(at.x), y: inside(at.y) };
};

const QUADRANT: Record<Season, [number, number]> = { Spring: [-1, 1], Summer: [1, 1], Autumn: [-1, -1], Winter: [1, -1] };
const SEASON_OF: Record<SeasonVariant, Season> = {
  'Warm Spring': 'Spring', 'Light Spring': 'Spring', 'Bright Spring': 'Spring',
  'Cool Summer': 'Summer', 'Light Summer': 'Summer', 'Soft Summer': 'Summer',
  'Warm Autumn': 'Autumn', 'Deep Autumn': 'Autumn', 'Soft Autumn': 'Autumn',
  'Cool Winter': 'Winter', 'Deep Winter': 'Winter', 'Bright Winter': 'Winter',
};
const KIND: Record<SeasonVariant, 'chroma' | 'undertone' | 'depth'> = {
  'Warm Spring': 'undertone', 'Light Spring': 'depth', 'Bright Spring': 'chroma',
  'Cool Summer': 'undertone', 'Light Summer': 'depth', 'Soft Summer': 'chroma',
  'Warm Autumn': 'undertone', 'Deep Autumn': 'depth', 'Soft Autumn': 'chroma',
  'Cool Winter': 'undertone', 'Deep Winter': 'depth', 'Bright Winter': 'chroma',
};

// A sub-season's region as an exact polygon in px. `classifySeason`'s rule: the quadrant is the
// season; within it (u = |x|, v = |y|) the core is the square max(u, v) ≤ core (chroma type), and
// outside it the diagonal u = v splits the undertone type (u ≥ v) from the depth type.
export function regionPolygon(variant: SeasonVariant, size: number, core: number = coreRadius()): Px[] {
  const [sx, sy] = QUADRANT[SEASON_OF[variant]];
  const c = core;
  const local = {
    chroma: [[0, 0], [c, 0], [c, c], [0, c]],
    undertone: [[c, 0], [1, 0], [1, 1], [c, c]],
    depth: [[0, c], [c, c], [1, 1], [0, 1]],
  }[KIND[variant]];
  return local.map(([u, v]) => toPx({ warmCool: sx * u, lightDeep: sy * v }, size));
}

// Points inside a region every `step` px, for placing its pill (as the cells' centres were before).
export function regionSamples(polygon: Px[], size: number, step = size / 36): Px[] {
  const samples: Px[] = [];
  const n = Math.floor(size / step);
  for (let k = 0; k < n * n; k += 1) {
    const p = { x: ((k % n) + 0.5) * step, y: (Math.floor(k / n) + 0.5) * step };
    if (isPointInPolygon(p, polygon)) samples.push(p);
  }
  return samples;
}

// Season corner labels on a 300 px chart (measured on the prototype's results screen), scaled.
export const seasonLabelBoxes = (size: number): Box[] =>
  [
    { l: 208, t: 16, r: 284, b: 36 },
    { l: 16, t: 16, r: 75, b: 36 },
    { l: 16, t: 262, r: 96, b: 284 },
    { l: 221, t: 264, r: 284, b: 284 },
  ].map(({ l, t, r, b }) => ({ l: (l * size) / 300, t: (t * size) / 300, r: (r * size) / 300, b: (b * size) / 300 }));

// The LIGHT / DEEP / WARM / COOL labels at the axes' ends, on a 300 px chart, scaled.
export const axisLabelBoxes = (size: number): Box[] =>
  [
    { l: 128, t: 4, r: 172, b: 19 },
    { l: 130, t: 281, r: 170, b: 296 },
    { l: 5, t: 142, r: 44, b: 158 },
    { l: 256, t: 142, r: 295, b: 158 },
  ].map(({ l, t, r, b }) => ({ l: (l * size) / 300, t: (t * size) / 300, r: (r * size) / 300, b: (b * size) / 300 }));

const dotBox = (dot: Px): Box => ({ l: dot.x - 10, r: dot.x + 10, t: dot.y - 10, b: dot.y + 10 });
export const YOU_SIZE = { w: 44, h: 22 };

// The "You" label: above the dot if there's room, else the next free spot around it: the first spot on
// the chart clear of the season and axis labels. Its centre in px.
export function youLabel(dot: Px, size: number): Px {
  const { w, h } = YOU_SIZE;
  const blocked = [...seasonLabelBoxes(size), ...axisLabelBoxes(size)];
  // Close spots first (above, below, right, left), then a step further and diagonal, for readings at
  // the top or bottom edge where the season corner labels take the close ones.
  // Each spot is slid inside the chart before it's checked (at a corner every spot sticks out).
  const keep = (at: Px) => ({
    x: Math.max(w / 2 + 2, Math.min(size - w / 2 - 2, at.x)),
    y: Math.max(h / 2 + 2, Math.min(size - h / 2 - 2, at.y)),
  });
  const candidates = [
    [0, -26], [0, 26], [36, 0], [-36, 0],
    [0, -50], [0, 50], [40, -26], [-40, -26], [40, 26], [-40, 26],
  ].map(([dx, dy]) => keep({ x: dot.x + dx, y: dot.y + dy }));
  const box = (at: Px): Box => ({ l: at.x - w / 2, r: at.x + w / 2, t: at.y - h / 2, b: at.y + h / 2 });
  // Not on the dot itself either.
  const onDot = (b: Box) => overlap(b, dotBox(dot));
  return candidates.find((at) => !onDot(box(at)) && !blocked.some((o) => overlap(box(at), o))) ?? candidates[0];
}
export const youBox = (at: Px): Box => ({ l: at.x - YOU_SIZE.w / 2, r: at.x + YOU_SIZE.w / 2, t: at.y - YOU_SIZE.h / 2, b: at.y + YOU_SIZE.h / 2 });

// Rough pill size for 10 px bold text (~6.6 px per character + 16 px padding, ~19 px tall).
export const pillSize = (text: string) => ({ w: text.length * 6.6 + 16, h: 19 });

export const overlap = (a: Box, b: Box) => !(a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t);
const PAD = 3;

// Each pill takes the first spot inside its own region (nearest the region's middle), then anywhere on
// the chart (thin Light / Deep bands may have no clear spot), that is clear of the dot, its label, the
// season and axis labels, the other pill and the chart edge. `cells` are sample points' top-left corners
// (cellPx apart). Centres in px; null for a region with no samples.
export function placeRegionLabels(options: { size: number; cellPx: number; regions: { text: string; cells: Px[] }[]; dot: Px; you: Px }): (Px | null)[] {
  const { size, cellPx, regions, dot, you } = options;
  const blocked: Box[] = [...seasonLabelBoxes(size), ...axisLabelBoxes(size), dotBox(dot), youBox(you)];
  const anywhere: Px[] = [];
  for (let n = 0; n < Math.floor(size / 4) ** 2; n += 1) anywhere.push({ x: 4 + (n % Math.floor(size / 4)) * 4, y: 4 + Math.floor(n / Math.floor(size / 4)) * 4 });
  return regions.map(({ text, cells }) => {
    if (!cells.length) return null;
    const { w, h } = pillSize(text);
    const mid = { x: cells.reduce((s, c) => s + c.x, 0) / cells.length + cellPx / 2, y: cells.reduce((s, c) => s + c.y, 0) / cells.length + cellPx / 2 };
    const distance = (p: Px) => Math.hypot(p.x - mid.x, p.y - mid.y);
    const inside = cells.map((c) => ({ x: c.x + cellPx / 2, y: c.y + cellPx / 2 })).sort((a, b) => distance(a) - distance(b));
    const near = [...anywhere].sort((a, b) => distance(a) - distance(b));
    const boxAt = (at: Px): Box => ({ l: at.x - w / 2 - PAD, r: at.x + w / 2 + PAD, t: at.y - h / 2 - PAD, b: at.y + h / 2 + PAD });
    const fits = (box: Box) => box.l >= 2 && box.t >= 2 && box.r <= size - 2 && box.b <= size - 2 && !blocked.some((o) => overlap(box, o));
    const at = [...inside, ...near].find((p) => fits(boxAt(p)));
    if (at) {
      blocked.push(boxAt(at));
      return at;
    }
    // Nothing fully clear (a tiny region): the middle, kept on the chart.
    return { x: Math.min(size - w / 2 - 2, Math.max(w / 2 + 2, mid.x)), y: Math.min(size - h / 2 - 2, Math.max(h / 2 + 2, mid.y)) };
  });
}
