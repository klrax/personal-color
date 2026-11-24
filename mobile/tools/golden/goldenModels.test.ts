/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Golden test Part B (B9, spec section 8), model comparison: the app's whole chain with the on-device
// models (cached, tools/models) and the app's own constants, against the prototype's exported values.
// Warnings only (modelComparison.ts). Skipped when the local golden data is missing (CI).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { analyzePhoto } from '../../src/pipeline/analyze';
import { cachedModel } from '../models/cachedModel';
import { GOLDEN_DIR, loadImage, MODEL_CACHE } from '../photos';
import { golden, goldenPaths, haveGolden } from './goldenData';
import { compare, growth, type Flip, type Gaps } from './modelComparison';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

(haveGolden ? describe : describe.skip)('golden Part B, model comparison', () => {
  // Warnings only: printed and written to <GOLDEN_DIR>/reports/. GOLDEN_UPDATE_BASELINE=1 records
  // this run's gaps as the new baseline (after the warnings have been looked at).
  it('Part B, on-device models (warns, never fails)', () => {
    if (!existsSync(join(MODEL_CACHE, 'models.json'))) {
      console.log('Part B skipped: no model cache yet (`npm run models:fill`).');
      return;
    }
    const models = { detector: cachedModel(MODEL_CACHE, 'detector'), landmarker: cachedModel(MODEL_CACHE, 'landmarker') };
    const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Gaps;
    const flips: Flip[] = [];
    const grown: ReturnType<typeof growth> = [];
    const gaps: Gaps = {};
    for (const photo of golden) {
      const image = loadImage(goldenPaths.get(photo.file) as string);
      const result = compare(analyzePhoto(models, image), photo);
      image.dispose();
      flips.push(...result.flips.map((flip) => ({ photo: photo.file, ...flip })));
      grown.push(...growth(photo.file, result.gaps, baseline));
      for (const [value, [gap]] of Object.entries(result.gaps)) (gaps[value] ??= {})[photo.file] = Number(gap.toPrecision(8));
    }
    const report = modelReport(flips, grown, gaps);
    mkdirSync(join(GOLDEN_DIR, 'reports'), { recursive: true });
    writeFileSync(join(GOLDEN_DIR, 'reports', `golden-${new Date().toISOString().slice(0, 10)}.md`), report);
    if (process.env.GOLDEN_UPDATE_BASELINE) writeFileSync(BASELINE, `${JSON.stringify(gaps, null, 2)}\n`);
    console.log(`Part B: ${flips.filter((f) => !f.note).length} decision flips (${flips.filter((f) => f.note).length} notes), ${grown.length} gaps past the baseline.\n${report.split('## Gaps (median')[0]}`);
  });
});

const BASELINE = join(__dirname, 'baseline.json');

// Markdown: warnings first, then each value's median and max gap over the photos.
function modelReport(flips: Flip[], grown: ReturnType<typeof growth>, gaps: Gaps): string {
  const lines = [`# Golden Part B, ${new Date().toISOString().slice(0, 10)}`, '', '## Decision flips', ''];
  const line = (f: Flip) => `- ${f.photo}: ${f.value} app ${String(f.app)}, prototype ${String(f.prototype)}`;
  const warned = flips.filter((f) => !f.note);
  const notes = flips.filter((f) => f.note);
  lines.push(...(warned.length ? warned.map(line) : ['none']));
  lines.push('', '## Notes (variant flips within 0.1 of a region boundary)', '', ...(notes.length ? notes.map(line) : ['none']));
  lines.push('', '## Gaps past the baseline (+ section 8 minimum)', '');
  lines.push(...(grown.length ? grown.map((g) => `- ${g.photo}: ${g.value} ${g.gap.toPrecision(3)} (baseline ${g.baseline?.toPrecision(3) ?? 'none'}, margin ${g.margin})`) : ['none']));
  lines.push('', '## Gaps (median / max over photos)', '', '| Value | Median | Max | Photo |', '|---|---|---|---|');
  for (const [value, byPhoto] of Object.entries(gaps)) {
    const sorted = Object.entries(byPhoto).sort((a, b) => a[1] - b[1]);
    const [worstPhoto, worst] = sorted[sorted.length - 1];
    lines.push(`| ${value} | ${sorted[Math.floor(sorted.length / 2)][1]} | ${worst} | ${worstPhoto} |`);
  }
  return `${lines.join('\n')}\n`;
}
