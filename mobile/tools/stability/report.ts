// The stability report's arithmetic and text (B10): pure, so tests can check it without photos.
// Report only: nothing here decides pass or fail. Limits come later (item F1).
import type { PerturbationId } from './perturbations';

export type AcceptedReading = {
  status: 'accepted';
  season: string;
  variant: string;
  warmCool: number;
  lightDeep: number;
  confidence: number;
};
export type Reading = AcceptedReading | { status: 'rejected'; reason: string };

// One photo under one perturbation, against its unperturbed reading.
export type Row = { photo: string; perturbation: string; base: AcceptedReading; result: Reading };
type BothAccepted = Row & { result: AcceptedReading };

export type Summary = {
  id: string;
  runs: number;
  accepted: number; // accepted both times: the base of every number below
  rejected: number; // accepted originally, rejected when perturbed
  rejectedBy: Record<string, number>;
  seasonFlips: number;
  variantFlips: number;
  seasonFlipRate: number;
  variantFlipRate: number;
  warmCool: AxisMove;
  lightDeep: AxisMove;
  medianConfidenceChange: number;
};
export type AxisMove = { medianAbs: number; p90Abs: number; meanSigned: number };

export type PhotoMove = {
  photo: string;
  perturbation: string; // the perturbation that moved it furthest
  from: string;
  to: string;
  dWarmCool: number;
  dLightDeep: number;
  distance: number;
  seasonFlips: number; // over all this photo's perturbations
};

// Empty input gives NaN, shown as "–" (and null in the JSON): no runs to measure.
// The prototype's quantile (nearest rank, rounding down), so its table compares like for like; the
// median of an even count is therefore the upper of the middle two.
export function quantile(values: number[], q: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}
export const median = (values: number[]) => quantile(values, 0.5);
export const mean = (values: number[]) =>
  values.length === 0 ? NaN : values.reduce((sum, value) => sum + value, 0) / values.length;

// Evenly spaced, so the sample is deterministic and spans the whole list.
export function evenSample<T>(items: T[], count: number): T[] {
  if (count >= items.length) return items;
  return Array.from({ length: count }, (_, i) => items[Math.floor((i * items.length) / count)]);
}

export function sampleSize(value: string | undefined, fallback = 30): number {
  if (value === undefined || value === '') return fallback;
  if (value === 'all') return Infinity;
  const size = Number(value);
  if (!Number.isInteger(size) || size < 1) throw new Error(`Sample size must be a whole number or "all", not "${value}"`);
  return size;
}

const axisMove = (deltas: number[]): AxisMove => {
  const absolute = deltas.map(Math.abs);
  return { medianAbs: median(absolute), p90Abs: quantile(absolute, 0.9), meanSigned: mean(deltas) };
};

const bothAccepted = (row: Row): row is BothAccepted => row.result.status === 'accepted';
const rate = (count: number, total: number) => (total === 0 ? NaN : count / total);

function countBy(values: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

export function summarize(rows: Row[], id: string): Summary {
  const group = rows.filter((row) => row.perturbation === id);
  const accepted = group.filter(bothAccepted);
  const reasons = group.flatMap((row) => (row.result.status === 'rejected' ? [row.result.reason] : []));
  const seasonFlips = accepted.filter((row) => row.result.season !== row.base.season).length;
  const variantFlips = accepted.filter((row) => row.result.variant !== row.base.variant).length;
  return {
    id,
    runs: group.length,
    accepted: accepted.length,
    rejected: reasons.length,
    rejectedBy: countBy(reasons),
    seasonFlips,
    variantFlips,
    seasonFlipRate: rate(seasonFlips, accepted.length),
    variantFlipRate: rate(variantFlips, accepted.length),
    warmCool: axisMove(accepted.map((row) => row.result.warmCool - row.base.warmCool)),
    lightDeep: axisMove(accepted.map((row) => row.result.lightDeep - row.base.lightDeep)),
    medianConfidenceChange: median(accepted.map((row) => row.result.confidence - row.base.confidence)),
  };
}

const moveOf = (row: BothAccepted, seasonFlips: number): PhotoMove => {
  const dWarmCool = row.result.warmCool - row.base.warmCool;
  const dLightDeep = row.result.lightDeep - row.base.lightDeep;
  return {
    photo: row.photo,
    perturbation: row.perturbation,
    from: row.base.variant,
    to: row.result.variant,
    dWarmCool,
    dLightDeep,
    distance: Math.hypot(dWarmCool, dLightDeep),
    seasonFlips,
  };
};

// Each photo's furthest move on the chart, largest first.
export function furthestMoves(rows: Row[], limit: number): PhotoMove[] {
  const accepted = rows.filter(bothAccepted);
  const flips = countBy(accepted.filter((row) => row.result.season !== row.base.season).map((row) => row.photo));
  const furthest = new Map<string, PhotoMove>();
  for (const row of accepted) {
    const move = moveOf(row, flips[row.photo] ?? 0);
    const best = furthest.get(row.photo);
    if (!best || move.distance > best.distance) furthest.set(row.photo, move);
  }
  return [...furthest.values()].sort((a, b) => b.distance - a.distance).slice(0, limit);
}

// The prototype's Round 1 results (notes/stability-testing.md, 2026-09-28): 30 photos through ITS
// pipeline and models, from its raw/ + real-data/ folders. For orientation, not a target.
export const PROTOTYPE_ROUND_1: Record<
  PerturbationId,
  { season: number; variant: number; warmCool: [number, number]; lightDeep: [number, number]; meanLightDeep: number }
> = {
  'warm-mild': { season: 0.03, variant: 0.2, warmCool: [0.024, 0.258], lightDeep: [0.036, 0.357], meanLightDeep: 0.079 },
  'warm-strong': { season: 0.1, variant: 0.3, warmCool: [0.089, 1.397], lightDeep: [0.052, 0.513], meanLightDeep: 0.093 },
  'cool-mild': { season: 0.07, variant: 0.13, warmCool: [0.031, 0.149], lightDeep: [0.033, 0.219], meanLightDeep: -0.048 },
  'cool-strong': { season: 0.07, variant: 0.13, warmCool: [0.031, 0.203], lightDeep: [0.05, 0.281], meanLightDeep: -0.059 },
  darker: { season: 0.1, variant: 0.2, warmCool: [0.036, 0.161], lightDeep: [0.054, 0.229], meanLightDeep: -0.037 },
  brighter: { season: 0.13, variant: 0.27, warmCool: [0.052, 0.216], lightDeep: [0.101, 0.35], meanLightDeep: -0.001 },
  smooth: { season: 0.07, variant: 0.13, warmCool: [0.03, 0.126], lightDeep: [0.05, 0.271], meanLightDeep: 0.063 },
  'jpeg-50': { season: 0.17, variant: 0.27, warmCool: [0.055, 0.377], lightDeep: [0.059, 0.472], meanLightDeep: 0.004 },
  'half-res': { season: 0.07, variant: 0.13, warmCool: [0.016, 0.132], lightDeep: [0.059, 0.255], meanLightDeep: -0.022 },
  crop: { season: 0.13, variant: 0.17, warmCool: [0.047, 0.143], lightDeep: [0.128, 0.525], meanLightDeep: -0.011 },
};

export const fmt = (value: number) => (Number.isFinite(value) ? value.toFixed(3) : '–');
const signed = (value: number) => (Number.isFinite(value) && value >= 0 ? `+${value.toFixed(3)}` : fmt(value));
const pct = (value: number) => (Number.isFinite(value) ? `${Math.round(value * 100)}%` : '–');
const reasonsText = (s: Summary) =>
  s.rejected === 0
    ? '0'
    : `${s.rejected} (${Object.entries(s.rejectedBy)
        .map(([reason, count]) => `${reason} ${count}`)
        .join(', ')})`;

const resultLine = (s: Summary) =>
  `| ${s.id} | ${s.accepted}/${s.runs} | ${reasonsText(s)} | ${s.seasonFlips} (${pct(s.seasonFlipRate)}) | ${s.variantFlips} (${pct(s.variantFlipRate)}) | ` +
  `${fmt(s.warmCool.medianAbs)} / ${fmt(s.warmCool.p90Abs)} | ${signed(s.warmCool.meanSigned)} | ` +
  `${fmt(s.lightDeep.medianAbs)} / ${fmt(s.lightDeep.p90Abs)} | ${signed(s.lightDeep.meanSigned)} | ${signed(s.medianConfidenceChange)} |`;

const pair = ([med, p90]: [number, number]) => `${fmt(med)} / ${fmt(p90)}`;

function comparisonLine(s: Summary): string {
  const old = PROTOTYPE_ROUND_1[s.id as PerturbationId];
  return (
    `| ${s.id} | ${pct(s.seasonFlipRate)} | ${pct(old.season)} | ${pct(s.variantFlipRate)} | ${pct(old.variant)} | ` +
    `${fmt(s.warmCool.medianAbs)} / ${fmt(s.warmCool.p90Abs)} | ${pair(old.warmCool)} | ` +
    `${fmt(s.lightDeep.medianAbs)} / ${fmt(s.lightDeep.p90Abs)} | ${pair(old.lightDeep)} | ` +
    `${signed(s.lightDeep.meanSigned)} | ${signed(old.meanLightDeep)} |`
  );
}

const moveLine = (m: PhotoMove) =>
  `| ${m.photo} | ${m.perturbation} | ${m.from} → ${m.to} | ${signed(m.dWarmCool)} | ${signed(m.dLightDeep)} | ${fmt(m.distance)} | ${m.seasonFlips} |`;

// The control reads the same sRGB bytes twice, down the path every perturbation takes. Any move is
// the tool's or the pipeline's own error (the model outputs come from the cache in both readings).
export function controlLine(control: Summary): string {
  const moved = control.warmCool.p90Abs !== 0 || control.lightDeep.p90Abs !== 0 || control.rejected + control.seasonFlips + control.variantFlips > 0;
  const worst = `|ΔwarmCool| p90 ${fmt(control.warmCool.p90Abs)}, |ΔlightDeep| p90 ${fmt(control.lightDeep.p90Abs)}, ${control.rejected} rejected, ${control.seasonFlips} season flips, ${control.variantFlips} variant flips`;
  return moved
    ? `**Control FAILED to reproduce:** the unperturbed re-run moved (${worst}). Numbers below include this error.`
    : `Control: the same bytes read twice gave Δ = 0 on all ${control.runs} photos (${worst}).`;
}

// The decoded file against its sRGB bytes: not in the tables, which start from the bytes.
export function decodedFileLine(s: Summary): string {
  return (
    `Decoded file vs its sRGB bytes (the perturbations' starting point, so not in the tables): ` +
    `|ΔwarmCool| p90 ${fmt(s.warmCool.p90Abs)}, |ΔlightDeep| p90 ${fmt(s.lightDeep.p90Abs)}, ` +
    `${s.seasonFlips} season flips, ${s.variantFlips} variant flips, ${s.rejected} rejected as bytes (left out of the tables), over ${s.runs} photos.`
  );
}

export type ReportInput = {
  date: string;
  sampleAsked: number;
  candidates: number;
  acceptedPhotos: number;
  photos: string[];
  summaries: Summary[];
  control: Summary;
  decodedFile: Summary;
  moves: PhotoMove[];
};

export function reportMarkdown(input: ReportInput): string {
  const { summaries, moves } = input;
  return [
    `# Stability report: synthetic perturbations, ${input.date}`,
    '',
    `${input.photos.length} photos, evenly spaced over the ${input.acceptedPhotos} of ${input.candidates} local photos the pipeline accepts. Report only: no limits yet (item F1).`,
    '',
    'Δ = perturbed − original, on the chart\'s −1…1 axes. Positive warmCool = cooler, positive lightDeep = lighter. Flip rates and Δ count only runs accepted both times. Median and p90 use the prototype\'s nearest-rank quantile.',
    '',
    controlLine(input.control),
    '',
    decodedFileLine(input.decodedFile),
    '',
    '## By perturbation',
    '',
    '| perturbation | accepted | rejected | season flip | variant flip | \\|ΔwarmCool\\| med / p90 | mean ΔwarmCool | \\|ΔlightDeep\\| med / p90 | mean ΔlightDeep | median Δconfidence |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...summaries.map(resultLine),
    '',
    `## Photos that jump furthest (top ${moves.length})`,
    '',
    '| photo | under | variant | ΔwarmCool | ΔlightDeep | distance | season flips (of 10) |',
    '|---|---|---|---|---|---|---|',
    ...moves.map(moveLine),
    '',
    '## Beside the prototype\'s Round 1',
    '',
    'The prototype column is from a **different pipeline and sample** (notes/stability-testing.md, 2026-09-28: its own models and code, 30 photos from raw/ + real-data/). For orientation only. Its jpeg-50 used jimp; here it is Skia\'s JPEG encoder at quality 50.',
    '',
    '| perturbation | season flip (app) | (prototype) | variant flip (app) | (prototype) | \\|ΔwarmCool\\| med / p90 (app) | (prototype) | \\|ΔlightDeep\\| med / p90 (app) | (prototype) | mean ΔlightDeep (app) | (prototype) |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...summaries.map(comparisonLine),
    '',
  ].join('\n');
}
