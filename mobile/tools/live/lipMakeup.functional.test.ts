/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// B12 functional (Mac only): the real pipeline (analyzePhoto -> assessPhoto / qualityMeasurements ->
// scoreConfidence) on the accepted batch and the golden selfies: which photos get the lip-makeup flag
// (skin-adjusted lip darkness z >= 1.75, or lip chroma z >= 3), the user's tinted/bare marks, the hint
// and the Results message, the live checks and the saved reading's pipeline version. Prints names and
// numbers only; no pixels. Skipped when the local photos, model cache or marks file are missing.
// Run: npx jest -c jest.tools.config.js tools/live/lipMakeup.functional
import { render, screen } from '@testing-library/react-native';
import { createElement } from 'react';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { liveMeasurements } from '../../src/live/liveChecks';
import { analyzePhoto, type PhotoAnalysis } from '../../src/pipeline/analyze';
import { assessPhoto, qualityMeasurements } from '../../src/pipeline/assess';
import { HINT_MESSAGES, scoreConfidence, type HintCode } from '../../src/pipeline/confidence';
import { PIPELINE_VERSION, pipelineConfig } from '../../src/pipeline/config';
import { ReadingConfidence } from '../../src/results/ReadingConfidence';
import { saveReading } from '../../src/saved/savedResults';
import { cachedModel } from '../models/cachedModel';
import { batchPhotos, GOLDEN_JSON, goldenPhotos, loadImage, MODEL_CACHE, PROTOTYPE_DIR, type Photo } from '../photos';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

const mockDisk = new Map<string, string | Uint8Array>();
jest.mock('expo-file-system', () => {
  const join = (...parts: (string | { uri: string })[]) => parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(...parts);
    }
    create() {}
  }
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(...parts);
    }
    get exists() {
      return mockDisk.has(this.uri);
    }
    textSync() {
      return mockDisk.get(this.uri) as string;
    }
    write(content: string | Uint8Array) {
      mockDisk.set(this.uri, content);
    }
    moveSync(to: File) {
      mockDisk.set(to.uri, mockDisk.get(this.uri)!);
      mockDisk.delete(this.uri);
    }
    delete() {
      mockDisk.delete(this.uri);
    }
  }
  return { File, Directory, Paths: { document: new Directory('docs') } };
});

const MARKS = join(homedir(), 'Downloads/b11-lip-marks.json');
const BATCH_LIST = join(PROTOTYPE_DIR, 'public/debug-data/bareface-season-batch.json');
const have = existsSync(GOLDEN_JSON) && existsSync(join(MODEL_CACHE, 'models.json')) && existsSync(BATCH_LIST);

type Models = Parameters<typeof analyzePhoto>[0];
type Analyzed = Extract<PhotoAnalysis, { status: 'analyzed' }>;
type Row =
  | { status: 'no-analysis'; why: string }
  | {
      status: 'analyzed';
      flagged: boolean;
      chromaZ: number | null;
      darkZ: number | null;
      lipsBlocked: boolean;
      subScoreHint: boolean; // 'lip-makeup' among the sub-scores
      inHints: boolean;
      hintCount: number;
      accepted: boolean;
      confidence: number;
      confidenceWithoutFlag: number;
      outcomeHints: HintCode[] | null;
    };

function measure(models: Models, photo: Photo): Row {
  const image = loadImage(photo.path);
  try {
    const analysis = analyzePhoto(models, image);
    if (analysis.status !== 'analyzed') return { status: 'no-analysis', why: analysis.status };
    const measured = qualityMeasurements(analysis, { cameraPhoto: true });
    const scored = scoreConfidence(measured);
    const without = scoreConfidence({ ...measured, lipMakeup: false });
    const outcome = assessPhoto(analysis, { cameraPhoto: true });
    return {
      status: 'analyzed',
      flagged: analysis.flags.lipMakeup,
      chromaZ: analysis.flags.lipChromaZ,
      darkZ: analysis.flags.lipDarknessZ,
      lipsBlocked: analysis.lipsBlocked,
      subScoreHint: scored.subScores.some((s) => s.code === 'lip-makeup'),
      inHints: scored.hints.includes('lip-makeup'),
      hintCount: scored.hints.length,
      accepted: outcome.status === 'accepted',
      confidence: scored.confidence,
      confidenceWithoutFlag: without.confidence,
      outcomeHints: outcome.status === 'accepted' ? outcome.hints : null,
    };
  } finally {
    image.dispose();
  }
}

const batchRows = new Map<string, Row>();
const goldenRows = new Map<string, Row>();
let models: Models;
let batchSize = 0;

const fmt = (n: number | null) => (n === null ? 'null' : n.toFixed(2));
const describeRow = ([name, r]: [string, Row]) =>
  r.status === 'analyzed'
    ? `${name}: flag ${r.flagged} chromaZ ${fmt(r.chromaZ)} darkZ ${fmt(r.darkZ)} blocked ${r.lipsBlocked} accepted ${r.accepted} conf ${r.confidence.toFixed(1)} (no flag ${r.confidenceWithoutFlag.toFixed(1)}) hint ${r.inHints}`
    : `${name}: ${r.why}`;

(have ? describe : describe.skip)('lip-makeup flag, end to end on real photos', () => {
  beforeAll(() => {
    models = { detector: cachedModel(MODEL_CACHE, 'detector'), landmarker: cachedModel(MODEL_CACHE, 'landmarker') };
    const { photos, missing } = batchPhotos();
    batchSize = photos.length;
    for (const photo of photos) batchRows.set(photo.name, measure(models, photo));
    for (const photo of goldenPhotos()) goldenRows.set(photo.name, measure(models, photo));
    const flagged = [...batchRows].filter(([, r]) => r.status === 'analyzed' && r.flagged);
    console.log(
      `batch listed ${batchSize + missing.length}, missing ${missing.length}, analyzed ${[...batchRows.values()].filter((r) => r.status === 'analyzed').length}\nflagged:\n${flagged.map(describeRow).join('\n')}`,
    );
    console.log(`golden:\n${[...goldenRows].map(describeRow).join('\n')}`);
  });

  const analyzedBatch = () => [...batchRows].filter((e): e is [string, Extract<Row, { status: 'analyzed' }>] => e[1].status === 'analyzed');

  describe('batch', () => {
    test('274 photos analyzed; about 5 flagged, and they are the claimed ones', () => {
      expect(analyzedBatch().length).toBe(274);
      const flagged = analyzedBatch().filter(([, r]) => r.flagged).map(([name]) => name.replace(/\.[^.]+$/, ''));
      expect(flagged.sort()).toEqual(['IMG_7858', 'IMG_7861', 'IMG_7864', 'IMG_7874', 'IMG_8140']);
    });

    test('the flag is exactly "darkness z >= 1.75 or chroma z >= 3"', () => {
      const { lipMakeupMinZ, lipDarknessMinZ } = pipelineConfig.photoFlags;
      expect([lipMakeupMinZ, lipDarknessMinZ]).toEqual([3, 1.75]);
      for (const [name, r] of analyzedBatch()) {
        const expected = (r.chromaZ !== null && r.chromaZ >= 3) || (r.darkZ !== null && r.darkZ >= 1.75);
        expect([name, r.flagged]).toEqual([name, expected]);
      }
    });

    test("the user's marks: 4 tinted flagged, 0 bare flagged", () => {
      if (!existsSync(MARKS)) return console.log('marks file missing: skipped');
      const marks = JSON.parse(readFileSync(MARKS, 'utf8')) as Record<string, string>;
      const byMark = (mark: string) => Object.entries(marks).filter(([, m]) => m === mark).map(([name]) => name);
      const flaggedOf = (mark: string) =>
        byMark(mark).filter((name) => {
          const r = batchRows.get(name);
          return r?.status === 'analyzed' && r.flagged;
        });
      const notAnalyzed = Object.keys(marks).filter((name) => batchRows.get(name)?.status !== 'analyzed');
      console.log(`marked tinted ${byMark('tinted').length}, bare ${byMark('bare').length}, not analyzed in batch ${notAnalyzed.length}`);
      console.log(`tinted flagged: ${flaggedOf('tinted').join(', ')}; bare flagged: ${flaggedOf('bare').join(', ') || 'none'}; unsure flagged: ${flaggedOf('unsure').join(', ') || 'none'}`);
      expect(flaggedOf('bare')).toEqual([]);
      expect(flaggedOf('tinted').length).toBe(4);
    });

    test("flagged photos: 'lip-makeup' sub-score unless lips are blocked; unflagged never", () => {
      for (const [name, r] of analyzedBatch()) {
        expect([name, r.subScoreHint]).toEqual([name, r.flagged && !r.lipsBlocked]);
        if (!r.flagged) expect([name, r.inHints]).toEqual([name, false]);
      }
    });

    test('a flagged photo lowers confidence (or ties) and an accepted one lists the hint in its outcome', () => {
      for (const [name, r] of analyzedBatch().filter(([, row]) => row.flagged)) {
        expect([name, r.confidence <= r.confidenceWithoutFlag]).toEqual([name, true]);
        if (r.accepted && !r.lipsBlocked && r.hintCount < pipelineConfig.confidence.maxHints) {
          expect([name, r.outcomeHints]).toEqual([name, expect.arrayContaining(['lip-makeup'])]);
        }
      }
    });
  });

  describe('golden', () => {
    test('no golden photo is flagged (makeup.HEIC is a known miss)', () => {
      for (const [name, r] of goldenRows) if (r.status === 'analyzed') expect([name, r.flagged]).toEqual([name, false]);
    });

    test('ceiling-light and two-people are analyzed and unflagged', () => {
      for (const name of ['ceiling-light.HEIC', 'two-people.HEIC']) {
        const r = goldenRows.get(name);
        expect(r?.status).toBe('analyzed');
        if (r?.status === 'analyzed') expect([name, r.flagged]).toEqual([name, false]);
      }
    });
  });

  describe('Results screen', () => {
    test('shows the lip-makeup message for a flagged accepted photo, not for an unflagged one', async () => {
      const entries = [...batchRows, ...goldenRows].filter((e): e is [string, Extract<Row, { status: 'analyzed' }>] => e[1].status === 'analyzed' && e[1].accepted);
      const flagged = entries.find(([, r]) => r.flagged && r.outcomeHints?.includes('lip-makeup'));
      const plain = entries.find(([, r]) => !r.flagged);
      expect(flagged).toBeDefined();
      expect(plain).toBeDefined();
      await render(createElement(ReadingConfidence, { confidence: flagged![1].confidence, hints: flagged![1].outcomeHints!, notes: [], onRetake: jest.fn() }));
      expect(screen.getByText(HINT_MESSAGES['lip-makeup'], { exact: false })).toBeTruthy();
      expect(HINT_MESSAGES['lip-makeup']).toContain('It looks like you might be wearing lip color');
    });

    test('an unflagged photo shows no lip-makeup message', async () => {
      const plain = [...batchRows].find((e): e is [string, Extract<Row, { status: 'analyzed' }>] => e[1].status === 'analyzed' && e[1].accepted && !e[1].flagged);
      expect(plain).toBeDefined();
      await render(createElement(ReadingConfidence, { confidence: plain![1].confidence, hints: plain![1].outcomeHints!, notes: [], onRetake: jest.fn() }));
      expect(screen.queryByText(/wearing lip color/)).toBeNull();
    });
  });

  describe('live checks', () => {
    test('a golden frame measures with no skin: lipMakeup false, no darkness z', () => {
      const photo = goldenPhotos().find((p) => p.name === 'indoor-natural-sunlight.jpg') ?? goldenPhotos()[0];
      const image = loadImage(photo.path);
      try {
        const live = liveMeasurements(models, image);
        expect(live.status).toBe('measured');
        if (live.status === 'measured') expect(live.measured.lipMakeup).toBe(false);
      } finally {
        image.dispose();
      }
    });

    test('live frames of the flagged batch photos still never flag lip makeup', () => {
      const names = [...batchRows].filter(([, r]) => r.status === 'analyzed' && r.flagged).map(([name]) => name);
      const photos = batchPhotos().photos.filter((p) => names.includes(p.name));
      expect(photos.length).toBeGreaterThan(0);
      for (const photo of photos) {
        const image = loadImage(photo.path);
        try {
          const live = liveMeasurements(models, image);
          if (live.status === 'measured') expect([photo.name, live.measured.lipMakeup]).toEqual([photo.name, false]);
        } finally {
          image.dispose();
        }
      }
    });
  });

  describe('saved readings', () => {
    test("record PIPELINE_VERSION '2026-11-10'", () => {
      expect(PIPELINE_VERSION).toBe('2026-11-10');
      const accepted = [...batchRows.entries()].find(([, r]) => r.status === 'analyzed' && r.accepted && r.flagged);
      expect(accepted).toBeDefined();
      const photo = batchPhotos().photos.find((p) => p.name === accepted![0])!;
      const image = loadImage(photo.path);
      try {
        const outcome = assessPhoto(analyzePhoto(models, image), { cameraPhoto: true });
        if (outcome.status !== 'accepted') throw new Error('expected accepted');
        const saved = saveReading(outcome, { thumbnail: null, face: null });
        expect(saved.pipelineVersion).toBe('2026-11-10');
        expect(saved.hints).toEqual(outcome.hints);
      } finally {
        image.dispose();
      }
    });
  });
});
