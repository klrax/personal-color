/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// B26 functional (Mac only): the real pipeline on the golden selfies from the model cache. Which photos
// get the info-only 'warm-light' note, and that it never changes confidence. Prints names and light
// warmth only; no pixels. Skipped when the local golden data or model cache is missing.
// Run: npx jest -c jest.tools.config.js tools/live/warmLight.functional
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { analyzePhoto } from '../../src/pipeline/analyze';
import { qualityMeasurements } from '../../src/pipeline/assess';
import { scoreConfidence } from '../../src/pipeline/confidence';
import { pipelineConfig } from '../../src/pipeline/config';
import { cachedModel } from '../models/cachedModel';
import { GOLDEN_JSON, goldenPhotos, loadImage, MODEL_CACHE, type Photo } from '../photos';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

const have = existsSync(GOLDEN_JSON) && existsSync(join(MODEL_CACHE, 'models.json'));
type Row = { warmth: number | null; note: boolean; confidence: number; confidenceWithoutNote: number } | { status: string };
const rows = new Map<string, Row>();

(have ? describe : describe.skip)('warm-light note on the golden selfies', () => {
  function measure(models: Parameters<typeof analyzePhoto>[0], photo: Photo): Row {
    const image = loadImage(photo.path);
    try {
      const analysis = analyzePhoto(models, image);
      if (analysis.status !== 'analyzed') return { status: analysis.status };
      const measured = qualityMeasurements(analysis, { cameraPhoto: true });
      const scored = scoreConfidence(measured);
      const without = scoreConfidence({ ...measured, warmLight: false });
      return { warmth: analysis.flags.lightWarmth, note: scored.notes.includes('warm-light'), confidence: scored.confidence, confidenceWithoutNote: without.confidence };
    } finally {
      image.dispose();
    }
  }

  beforeAll(() => {
    const models = { detector: cachedModel(MODEL_CACHE, 'detector'), landmarker: cachedModel(MODEL_CACHE, 'landmarker') };
    for (const photo of goldenPhotos()) rows.set(photo.name, measure(models, photo));
    console.log([...rows].map(([name, r]) => `${name}: ${'status' in r ? r.status : `warmth ${r.warmth?.toFixed(2)} note ${r.note} conf ${r.confidence}`}`).join('\n'));
  });

  const analyzed = (name: string) => {
    const row = rows.get(name);
    if (!row) throw new Error(`${name} not in the golden set`);
    return row;
  };

  test.each(['ceiling-light.HEIC', 'indoor-warm-light.jpg'])('%s gets the warm-light note', (name) => {
    const row = analyzed(name);
    expect('status' in row ? row.status : row.note).toBe(true);
  });

  test('dim-light-one-lamp.HEIC: note if it is analysed (a rejection is allowed)', () => {
    const row = analyzed('dim-light-one-lamp.HEIC');
    if ('status' in row) return console.log(`dim-light-one-lamp: ${row.status}`);
    expect(row.note).toBe(true);
  });

  test('no daylight photo (indoor-natural-*, outdoor-*) gets the note, and the window photo is under the cutoff', () => {
    const daylight = [...rows].filter(([name]) => /^(indoor-natural|outdoor)-/.test(name));
    expect(daylight.length).toBeGreaterThanOrEqual(5);
    for (const [name, row] of daylight) {
      if ('status' in row) continue;
      expect([name, row.note]).toEqual([name, false]);
    }
    const window = analyzed('indoor-natural-sun-light-near-window.jpg');
    if (!('status' in window)) expect(window.warmth).toBeLessThan(pipelineConfig.photoFlags.warmLightMin);
  });

  test('the note never changes confidence', () => {
    for (const row of rows.values()) if (!('status' in row)) expect(row.confidence).toBe(row.confidenceWithoutNote);
  });
});
