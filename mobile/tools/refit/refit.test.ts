/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Refit run (B9, spec section 7): the app's chain with the on-device models (cached, tools/models)
// over the prototype's accepted batch, the photos its population constants were fit on. Writes each
// photo's readings to <GOLDEN_DIR>/refit/batch.json and prints proposed constants next to the current
// ones; a regenerated shading table goes to <GOLDEN_DIR>/refit/shadingPopulation.ts for review.
// Nothing changes in src/ until a proposal is approved. Run: `npm run refit`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { analyzePhoto, type PhotoAnalysis } from '../../src/pipeline/analyze';
import { pipelineConfig } from '../../src/pipeline/config';
import { castStrength } from '../../src/pipeline/photoFlags';
import { PIGMENT_POPULATION } from '../../src/pipeline/pigmentPopulation';
import { lightReference, relativeLightness } from '../../src/pipeline/scores';
import { shadingGrid } from '../../src/pipeline/shading';
import { SHADING_POPULATION } from '../../src/pipeline/shadingPopulation';
import { cachedModel } from '../models/cachedModel';
import { batchPhotos, GOLDEN_DIR, loadImage, MODEL_CACHE } from '../photos';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

const OUT = join(GOLDEN_DIR, 'refit');
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]; // as the prototype's scripts
const round4 = (value: number) => Number(value.toFixed(4));
const mad = (values: number[]) => median(values.map((value) => Math.abs(value - median(values)))); // unscaled, as the prototype

// One photo's readings the refits use. The 16 × 20 lighting grid is on the app's scaled crop with the
// on-device landmarks, as the correction reads it; null cells have too little skin.
type Reading = {
  name: string;
  status: PhotoAnalysis['status'];
  faceCount?: number;
  presence?: number;
  rawPitchDegrees?: number; // before the baseline is subtracted
  cropScale?: number;
  eyesOpenEnough?: boolean;
  sclera?: { pixelCount: number; visibleShare: number; usable: boolean; disagreement: number | null } | null;
  illuminantSource?: string;
  noise?: number;
  lipChroma?: number | null; // photo flags (B11) and pigment (3.12): white-balanced lip C*
  warmCool?: number | null; // 3.12: lip b − g
  lipToLight?: number | null; // light/deep's raw value: lip lightness relative to the light
  cast?: number | null; // and the white-balance light's cast strength
  lipScale?: number;
  irisScale?: number;
  landmarkShift?: number | null;
  grid?: (number | null)[] | null;
};

function read(name: string, analysis: PhotoAnalysis): Reading {
  if (analysis.status === 'no-face') return { name, status: analysis.status };
  const face = {
    name,
    status: analysis.status,
    faceCount: analysis.faceCount,
    presence: analysis.presence,
    rawPitchDegrees: analysis.visibility.pitchDegrees + pipelineConfig.pose.pitchBaselineDegrees,
    cropScale: analysis.crop.scale,
    eyesOpenEnough: analysis.openness.eyesOpenEnough,
  };
  if (analysis.status !== 'analyzed') return face;
  const grid = shadingGrid(analysis.crop, analysis.crop.landmarks, pipelineConfig.lightingCorrection.grid);
  return {
    ...face,
    sclera: analysis.sclera && {
      pixelCount: analysis.sclera.pixelCount,
      visibleShare: analysis.sclera.visibleShare,
      usable: analysis.sclera.usable,
      disagreement: analysis.sclera.disagreement,
    },
    illuminantSource: analysis.whiteBalance.source,
    noise: analysis.detail.noise,
    lipChroma: analysis.lips.lab?.C ?? null,
    warmCool: analysis.lips.color ? analysis.lips.color.b - analysis.lips.color.g : null,
    lipToLight: analysis.lips.color
      ? relativeLightness(
          analysis.lips.color,
          analysis.lightingCorrection.lipScale,
          lightReference(
            analysis.whiteBalance.source === 'sclera' ? analysis.sclera?.brightness ?? null : null,
            analysis.whiteBalance.source !== 'sclera' && analysis.whiteBalance.applied ? analysis.whiteBalance.illuminant : null,
            analysis.visibility.highlightLightness,
          ),
        )
      : null,
    cast: analysis.whiteBalance.applied ? castStrength(analysis.whiteBalance.illuminant) : null,
    lipScale: analysis.lightingCorrection.lipScale,
    irisScale: analysis.lightingCorrection.irisScale,
    landmarkShift: analysis.landmarkShift,
    grid: grid && Array.from(grid.cells, (cell) => (Number.isFinite(cell) ? cell : null)),
  };
}

// Same statistics as the prototype's scripts/fit-shading-grid-population.ts: per cell, the median over
// the photos with a grid, and usable when at least half of them have that cell.
function shadingTable(grids: (number | null)[][]) {
  const cells = SHADING_POPULATION.cols * SHADING_POPULATION.rows;
  const cellMedian: number[] = [];
  const usable: boolean[] = [];
  for (let cell = 0; cell < cells; cell += 1) {
    const values = grids.map((grid) => grid[cell]).filter((value): value is number => value !== null);
    cellMedian.push(values.length ? round4(median(values)) : 0);
    usable.push(values.length / grids.length >= 0.5);
  }
  return { cellMedian, usable };
}

function shadingSource(table: ReturnType<typeof shadingTable>, photos: number): string {
  const { cols, rows } = SHADING_POPULATION;
  const lines = (values: (number | boolean)[]) =>
    Array.from({ length: rows }, (_, row) => `    ${values.slice(row * cols, (row + 1) * cols).map(Number).join(', ')},`).join('\n');
  return `// Population shading table for the lighting correction (3.11): per cell of the 16 × 20 grid
// (row-major, shading.ts), the median of log(cell / face median) over ${photos} photos (the face's
// typical light and dark pattern), and whether the cell is skin in at least half of faces. Refit
// (B9, ${new Date().toISOString().slice(0, 10)}) by tools/refit/refit.test.ts on the on-device landmarks (two passes, 3.2 step 7b)
// and the 600 px face crop, over the prototype's accepted batch, with the prototype's statistics
// (scripts/fit-shading-grid-population.ts). Cells skin in too few faces have median 0.
export const SHADING_POPULATION = {
  cols: ${cols},
  rows: ${rows},
  cellMedian: [
${lines(table.cellMedian)}
  ],
  usable: [
${lines(table.usable)}
  ].map(Boolean),
} as const;
`;
}

// The 0th … 100th percentiles of lip C*, as the prototype's scripts/refit-lip-population-stats.ts
// (linear between sorted values, 4 decimals).
function pigmentTable(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return Array.from({ length: 101 }, (_, k) => {
    const x = (k / 100) * (sorted.length - 1);
    const i = Math.floor(x);
    const t = x - i;
    return round4(i + 1 < sorted.length ? sorted[i] * (1 - t) + sorted[i + 1] * t : sorted[i]);
  });
}

function pigmentSource(table: number[], photos: number): string {
  const rows = Array.from({ length: Math.ceil(table.length / 10) }, (_, row) => `  ${table.slice(row * 10, row * 10 + 10).join(', ')},`).join('\n');
  return `// Population lip pigment (C* of the white-balanced core lip pixels, 3.12): the 0th … 100th
// percentiles of ${photos} batch photos on the app's pipeline (B19, ${new Date().toISOString().slice(0, 10)}; tools/refit/refit.test.ts,
// the same photos as the light/deep mean / std, prototype statistics). Places pigment on the chart by
// rank (3.13). The prototype's table (235 photos, its pipeline) is kept for golden Part A.
export const PIGMENT_POPULATION: readonly number[] = [
${rows}
];
`;
}

const std = (values: number[]) => {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1));
};

it('reads the batch and proposes the stage-level constants', () => {
  const { photos, missing } = batchPhotos();
  const models = { detector: cachedModel(MODEL_CACHE, 'detector'), landmarker: cachedModel(MODEL_CACHE, 'landmarker') };
  const readings = photos.map((photo) => {
    const image = loadImage(photo.path);
    const reading = read(photo.name, analyzePhoto(models, image));
    image.dispose();
    return reading;
  });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'batch.json'), JSON.stringify({ date: new Date().toISOString(), missing, readings }));

  const analyzed = readings.filter((r) => r.status === 'analyzed');
  const grids = analyzed.flatMap((r) => (r.grid ? [r.grid] : []));
  const table = shadingTable(grids);
  writeFileSync(join(OUT, 'shadingPopulation.ts'), shadingSource(table, grids.length));
  const bothUsable = table.usable.flatMap((usable, cell) => (usable && SHADING_POPULATION.usable[cell] ? [cell] : []));
  const shift = bothUsable.map((cell) => Math.abs(table.cellMedian[cell] - SHADING_POPULATION.cellMedian[cell]));

  const values = (key: 'lipChroma' | 'cast' | 'lipToLight' | 'warmCool') => analyzed.flatMap((r) => (typeof r[key] === 'number' ? [r[key]] : []));
  const flagLine = (label: string, key: 'lipChroma' | 'cast', now: { median: number; mad: number }) =>
    `${label}: median ${median(values(key)).toFixed(4)}, MAD ${mad(values(key)).toFixed(4)} (now ${now.median} / ${now.mad})`;
  const lines = [
    `${photos.length} photos (${missing.length} missing: ${missing.join(', ')}): ` +
      Object.entries(readings.reduce<Record<string, number>>((n, r) => ({ ...n, [r.status]: (n[r.status] ?? 0) + 1 }), {}))
        .map(([status, n]) => `${n} ${status}`)
        .join(', '),
    `no face: ${readings.filter((r) => r.status === 'no-face').map((r) => r.name).join(', ') || 'none'}`,
    `face presence: lowest ${Math.min(...readings.flatMap((r) => (r.presence === undefined ? [] : [r.presence]))).toFixed(4)} (threshold ${pipelineConfig.landmarks.facePresenceThreshold})`,
    `pitch baseline: ${median(readings.flatMap((r) => (r.rawPitchDegrees === undefined ? [] : [r.rawPitchDegrees]))).toFixed(2)}° (now ${pipelineConfig.pose.pitchBaselineDegrees}°)`,
    `shading table: ${grids.length} grids; usable cells ${table.usable.filter(Boolean).length} (now ${SHADING_POPULATION.usable.filter(Boolean).length}), ` +
      `${bothUsable.length} usable in both; median |Δ| ${median(shift).toFixed(4)}, max ${Math.max(...shift).toFixed(4)} → ${join(OUT, 'shadingPopulation.ts')}`,
    flagLine('photo flags, lip C*', 'lipChroma', pipelineConfig.photoFlags.lipChroma),
    flagLine('photo flags, light cast', 'cast', pipelineConfig.photoFlags.cast),
    (() => {
      const v = values('lipToLight');
      const m = v.reduce((a, b) => a + b, 0) / v.length;
      const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
      const now = pipelineConfig.scores.lipLightnessToLight;
      return `light/deep, lip lightness vs the light: mean ${m.toFixed(3)}, std ${sd.toFixed(3)} (now ${now.mean} / ${now.std})`;
    })(),
  ];
  const pigment = pigmentTable(values('lipChroma'));
  writeFileSync(join(OUT, 'pigmentPopulation.ts'), pigmentSource(pigment, values('lipChroma').length));
  lines.push(
    `pigment table: ${values('lipChroma').length} photos; p10 / p50 / p90 ${pigment[10]} / ${pigment[50]} / ${pigment[90]} ` +
      `(now ${PIGMENT_POPULATION[10]} / ${PIGMENT_POPULATION[50]} / ${PIGMENT_POPULATION[90]}) → ${join(OUT, 'pigmentPopulation.ts')}`,
    `stability population std: warm/cool ${std(values('warmCool')).toFixed(6)} (now ${pipelineConfig.stability.populationStd.warmCool}), ` +
      `light/deep ${std(values('lipToLight').map((v) => (v - pipelineConfig.scores.lipLightnessToLight.mean) / pipelineConfig.scores.lipLightnessToLight.std)).toFixed(4)} (now ${pipelineConfig.stability.populationStd.lightDeep})`,
  );
  console.log(lines.join('\n'));
});
