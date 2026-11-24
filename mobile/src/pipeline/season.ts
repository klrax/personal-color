// Season and sub-season (3.14) from the chart point: the quadrant gives the season (warm & light
// Spring, warm & deep Autumn, cool & light Summer, cool & deep Winter); inside the core the chroma type
// (Bright / Soft), else the stronger axis: undertone type (Warm / Cool) or depth type (Light / Deep).
// The secondary sub-season is the one the suitable ring around the point overlaps most. Prototype:
// lib/model/season-classifier.ts; its regions and the secondary's influence feed the dynamic palettes (B21).
import { coreRadius, type ChartPoint } from './chart';

export type Season = 'Spring' | 'Summer' | 'Autumn' | 'Winter';
export type SeasonVariant =
  | 'Warm Spring'
  | 'Light Spring'
  | 'Bright Spring'
  | 'Cool Summer'
  | 'Light Summer'
  | 'Soft Summer'
  | 'Warm Autumn'
  | 'Deep Autumn'
  | 'Soft Autumn'
  | 'Cool Winter'
  | 'Deep Winter'
  | 'Bright Winter';
export type SeasonReading = { season: Season; variant: SeasonVariant; subDescriptor: string; paragraph: string };

const SEASON_PARAGRAPHS: Record<Season, string> = {
  Spring:
    'Warm and luminous. Fresh, clear shades light you up — coral, peach, warm ivory and golden greens.',
  Summer:
    'Cool and soft-lit. Gentle, muted shades suit you best — dusty rose, soft lavender, cool taupe and powder blue.',
  Autumn:
    'Warm and richly pigmented. Earthy, saturated shades feel most like you — rust, olive, terracotta and warm chocolate.',
  Winter:
    'Cool and high-contrast. Bold, saturated shades match your intensity — true red, emerald, icy blue and jet black.',
};

const UNDERTONE_VARIANT: Record<Season, SeasonVariant> = {
  Spring: 'Warm Spring',
  Summer: 'Cool Summer',
  Autumn: 'Warm Autumn',
  Winter: 'Cool Winter',
};

const DEPTH_VARIANT: Record<Season, SeasonVariant> = {
  Spring: 'Light Spring',
  Summer: 'Light Summer',
  Autumn: 'Deep Autumn',
  Winter: 'Deep Winter',
};

const CHROMA_VARIANT: Record<Season, SeasonVariant> = {
  Spring: 'Bright Spring',
  Summer: 'Soft Summer',
  Autumn: 'Soft Autumn',
  Winter: 'Bright Winter',
};

const VARIANT_SUBDESCRIPTORS: Record<SeasonVariant, string> = {
  'Warm Spring': 'Warm · Light · Golden',
  'Light Spring': 'Warm · Light · Soft',
  'Bright Spring': 'Warm · Light · Vivid',
  'Cool Summer': 'Cool · Light · Icy',
  'Light Summer': 'Cool · Light · Airy',
  'Soft Summer': 'Cool · Light · Muted',
  'Warm Autumn': 'Warm · Deep · Golden',
  'Deep Autumn': 'Warm · Deep · Rich',
  'Soft Autumn': 'Warm · Deep · Muted',
  'Cool Winter': 'Cool · Deep · Icy',
  'Deep Winter': 'Cool · Deep · Bold',
  'Bright Winter': 'Cool · Deep · Vivid',
};

export function classifySeason(point: ChartPoint, core: number = coreRadius()): SeasonReading {
  const { warmCool: x, lightDeep: y } = point;
  const season: Season = x < 0 ? (y >= 0 ? 'Spring' : 'Autumn') : y >= 0 ? 'Summer' : 'Winter';
  const [u, v] = [Math.abs(x), Math.abs(y)];
  const variant =
    Math.max(u, v) <= core ? CHROMA_VARIANT[season] : u >= v ? UNDERTONE_VARIANT[season] : DEPTH_VARIANT[season];
  return { season, variant, subDescriptor: VARIANT_SUBDESCRIPTORS[variant], paragraph: SEASON_PARAGRAPHS[season] };
}

export const SUITABLE_RING_RADIUS = 0.4; // chart units; also the results chart's ring (D6)
const RING_SAMPLES_PER_SIDE = 120;

// The variant at (x, y), or null off the chart.
const variantAt = (x: number, y: number, core: number) =>
  Math.abs(x) <= 1 && Math.abs(y) <= 1 ? classifySeason({ warmCool: x, lightDeep: y }, core).variant : null;

// Samples of the ring (a grid over its square, those inside the circle) per variant other than `primary`.
function ringOverlap(point: ChartPoint, primary: SeasonVariant, core: number): Map<SeasonVariant, number> {
  const overlap = new Map<SeasonVariant, number>();
  const r = SUITABLE_RING_RADIUS;
  const step = (2 * r) / RING_SAMPLES_PER_SIDE;
  for (let n = 0; n < RING_SAMPLES_PER_SIDE ** 2; n += 1) {
    // x is the outer axis, as the prototype: the first variant met wins a tie in `secondaryVariant`.
    const dx = -r + (Math.floor(n / RING_SAMPLES_PER_SIDE) + 0.5) * step;
    const dy = -r + ((n % RING_SAMPLES_PER_SIDE) + 0.5) * step;
    const hit = dx * dx + dy * dy <= r * r ? variantAt(point.warmCool + dx, point.lightDeep + dy, core) : null;
    if (hit && hit !== primary) overlap.set(hit, (overlap.get(hit) ?? 0) + 1);
  }
  return overlap;
}

// The nearest other variant, by widening a circle from the ring's radius outward.
function nearestOther(point: ChartPoint, primary: SeasonVariant, core: number): SeasonVariant {
  const radii = Math.floor((3 - SUITABLE_RING_RADIUS) / 0.02) + 1;
  for (let n = 0; n < radii * 180; n += 1) {
    const radius = SUITABLE_RING_RADIUS + Math.floor(n / 180) * 0.02;
    const angle = ((n % 180) / 180) * 2 * Math.PI;
    const hit = variantAt(point.warmCool + radius * Math.cos(angle), point.lightDeep + radius * Math.sin(angle), core);
    if (hit && hit !== primary) return hit;
  }
  return primary;
}

// The other sub-season the suitable ring overlaps most; when the ring lies inside the primary region,
// the nearest other one.
export function secondaryVariant(point: ChartPoint, core: number = coreRadius()): SeasonVariant {
  const primary = classifySeason(point, core).variant;
  const overlap = ringOverlap(point, primary, core);
  if (overlap.size === 0) return nearestOther(point, primary, core);
  return [...overlap].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
}

// --- Regions and the secondary's influence (B21: the dynamic palettes) ---

// A sub-season's region on the chart: its bounding box and centroid (the palette's home point).
// Measured from classifySeason on a grid, so they can't drift from it (the regions aren't rectangles).
export type VariantRegion = { warmCool: [number, number]; lightDeep: [number, number]; center: ChartPoint };
type RegionSums = { x0: number; x1: number; y0: number; y1: number; sx: number; sy: number; n: number };

const REGION_GRID = 240;
const REGION_START: RegionSums = { x0: 1, x1: -1, y0: 1, y1: -1, sx: 0, sy: 0, n: 0 };

function addToRegion(sums: RegionSums, x: number, y: number): RegionSums {
  return { x0: Math.min(sums.x0, x), x1: Math.max(sums.x1, x), y0: Math.min(sums.y0, y), y1: Math.max(sums.y1, y), sx: sums.sx + x, sy: sums.sy + y, n: sums.n + 1 };
}

export function measureVariantRegions(core: number = coreRadius(), grid = REGION_GRID): Record<SeasonVariant, VariantRegion> {
  const sums = new Map<SeasonVariant, RegionSums>();
  for (let n = 0; n < grid * grid; n += 1) {
    const x = -1 + (((n % grid) + 0.5) * 2) / grid;
    const y = -1 + ((Math.floor(n / grid) + 0.5) * 2) / grid;
    const variant = classifySeason({ warmCool: x, lightDeep: y }, core).variant;
    sums.set(variant, addToRegion(sums.get(variant) ?? REGION_START, x, y));
  }
  const half = 1 / grid;
  const region = (a: RegionSums): VariantRegion => ({
    warmCool: [Math.max(-1, a.x0 - half), Math.min(1, a.x1 + half)],
    lightDeep: [Math.max(-1, a.y0 - half), Math.min(1, a.y1 + half)],
    center: { warmCool: a.sx / a.n, lightDeep: a.sy / a.n },
  });
  return Object.fromEntries([...sums].map(([variant, a]) => [variant, region(a)])) as Record<SeasonVariant, VariantRegion>;
}

// The shipped chart's regions, measured once on first use (~58k classifications).
let shippedRegions: Record<SeasonVariant, VariantRegion> | null = null;
export const variantRegions = () => (shippedRegions ??= measureVariantRegions());

const INFLUENCE_SAMPLES_PER_SIDE = 40;

// How much the secondary sub-season colors a reading's palette: the share of the suitable ring (on the
// chart) inside the secondary's region. 0 when the ring sits wholly in the primary region, about 0.5
// on the line between the two. Prototype: secondaryInfluence in season-classifier.ts.
export function secondaryInfluence(point: ChartPoint, core: number = coreRadius()): { variant: SeasonVariant; weight: number } {
  const variant = secondaryVariant(point, core);
  const r = SUITABLE_RING_RADIUS;
  const step = (2 * r) / INFLUENCE_SAMPLES_PER_SIDE;
  let [inRing, inSecondary] = [0, 0];
  for (let n = 0; n < INFLUENCE_SAMPLES_PER_SIDE ** 2; n += 1) {
    const dx = -r + ((n % INFLUENCE_SAMPLES_PER_SIDE) + 0.5) * step;
    const dy = -r + (Math.floor(n / INFLUENCE_SAMPLES_PER_SIDE) + 0.5) * step;
    const hit = dx * dx + dy * dy <= r * r ? variantAt(point.warmCool + dx, point.lightDeep + dy, core) : null;
    inRing += hit ? 1 : 0;
    inSecondary += hit === variant ? 1 : 0;
  }
  return { variant, weight: inRing ? inSecondary / inRing : 0 };
}
