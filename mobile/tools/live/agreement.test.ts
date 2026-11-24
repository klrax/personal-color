/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Live vs photo agreement (E3): each golden selfie and batch photo, analysed as a camera photo and as a
// live frame (the photo shrunk to live.frameWidth, liveChecks.ts). Per live check: how often both flag
// it, only live, only the photo (uncapped: every check below hintBelow); the eye-white values side by
// side for the photos that disagree. Writes <GOLDEN_DIR>/reports/live-1/ (index.html, agreement.json);
// photos stay local. Run: `npm run live:agree` (fills the model cache for the live frames as it goes).
import { AlphaType, ColorType, Skia, type SkImage } from '@shopify/react-native-skia';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveMeasurements } from '../../src/live/liveChecks';
import { analyzePhoto } from '../../src/pipeline/analyze';
import { qualityMeasurements } from '../../src/pipeline/assess';
import { scoreConfidence, type HintCode, type QualityMeasurements } from '../../src/pipeline/confidence';
import { pipelineConfig } from '../../src/pipeline/config';
import { drawSmooth, renderPixels } from '../../src/pipeline/pixels';
import { cachedModel, MissingModelOutputs } from '../models/cachedModel';
import { batchPhotos, GOLDEN_DIR, goldenPhotos, loadImage, MODEL_CACHE, type Photo } from '../photos';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

const OUT = join(GOLDEN_DIR, 'reports/live-1');
const models = { detector: cachedModel(MODEL_CACHE, 'detector'), landmarker: cachedModel(MODEL_CACHE, 'landmarker') };
const LIVE_CODES: HintCode[] = [
  'face-partly-hidden',
  'face-covered',
  'head-turned',
  'eyes-not-visible',
  'lips-not-visible',
  'low-light',
  'backlit',
  'side-light',
  'harsh-light',
  'face-too-small',
  'color-cast',
  'mixed-lighting',
  'eyes-in-shadow',
];
const EYE_WHITE = ['scleraPixels', 'eyeWhiteBalanceDisagreement', 'eyeWhiteToSkin'] as const;

type Side = HintCode[] | 'no-face' | 'face-hidden';
type Row = { name: string; photo: Side; live: Side; eyeWhites?: Record<string, unknown[]> };
type Tally = { both: number; liveOnly: number; photoOnly: number };

// The photo shrunk to a live frame's width (upright sRGB, as liveFrame.ts makes it).
function asLiveFrame(image: SkImage): SkImage {
  const scale = pipelineConfig.live.frameWidth / image.width();
  const [width, height] = [pipelineConfig.live.frameWidth, Math.round(image.height() * scale)];
  const pixels = renderPixels(width, height, (canvas) => {
    canvas.scale(scale, scale);
    drawSmooth(canvas, image);
  });
  const info = { width, height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul };
  return Skia.Image.MakeImage(info, Skia.Data.fromBytes(pixels), width * 4)!;
}

// Live checks below hintBelow, one per code, uncapped.
const flagged = (m: QualityMeasurements): HintCode[] => [
  ...new Set(
    scoreConfidence(m)
      .subScores.filter((s) => s.score < pipelineConfig.confidence.hintBelow && LIVE_CODES.includes(s.code))
      .map((s) => s.code),
  ),
];

function compare(photo: Photo): Row {
  const image = loadImage(photo.path);
  const frame = asLiveFrame(image);
  // Freed straight away: CanvasKit's memory can't hold ~300 full-size photos (as fill.test.ts).
  try {
    return compareImages(photo.name, image, frame);
  } finally {
    image.dispose();
    frame.dispose();
  }
}

function compareImages(name: string, image: SkImage, frame: SkImage): Row {
  const analysis = analyzePhoto(models, image);
  const live = liveMeasurements(models, frame);
  const photoM = analysis.status === 'analyzed' ? qualityMeasurements(analysis, { cameraPhoto: true }) : null;
  const liveM = live.status === 'measured' ? live.measured : null;
  const eyeWhites = photoM && liveM ? Object.fromEntries(EYE_WHITE.map((key) => [key, [photoM[key], liveM[key]]])) : undefined;
  return {
    name,
    photo: photoM ? flagged(photoM) : (analysis.status as Side),
    live: live.status === 'measured' ? flagged(live.measured) : live.status,
    eyeWhites,
  };
}

// One photo, or null while its live frame's model outputs aren't cached yet (agree.sh fills them).
function tryCompare(photo: Photo): Row | null {
  try {
    return compare(photo);
  } catch (error) {
    if (error instanceof MissingModelOutputs) return null;
    throw error;
  }
}

function tally(rows: Row[]): Record<string, Tally> {
  const counts = Object.fromEntries(LIVE_CODES.map((code) => [code, { both: 0, liveOnly: 0, photoOnly: 0 }]));
  for (const { photo, live } of rows.filter((r) => Array.isArray(r.photo) && Array.isArray(r.live))) {
    for (const code of LIVE_CODES) {
      const [p, l] = [(photo as HintCode[]).includes(code), (live as HintCode[]).includes(code)];
      counts[code].both += p && l ? 1 : 0;
      counts[code].liveOnly += l && !p ? 1 : 0;
      counts[code].photoOnly += p && !l ? 1 : 0;
    }
  }
  return counts;
}

const show = (side: Side) => (Array.isArray(side) ? side.join(', ') || '—' : side);
const round = (value: unknown) => (typeof value === 'number' ? Number(value.toFixed(3)) : String(value));
const differs = (row: Row) => show(row.photo) !== show(row.live);

function page(rows: Row[], counts: Record<string, Tally>, pending: string[]): string {
  const summary = LIVE_CODES.map(
    (code) => `<tr><td>${code}</td><td>${counts[code].both}</td><td>${counts[code].liveOnly}</td><td>${counts[code].photoOnly}</td></tr>`,
  ).join('');
  const eye = (row: Row) =>
    EYE_WHITE.map((key) => `<td>${row.eyeWhites ? row.eyeWhites[key].map(round).join(' → ') : '–'}</td>`).join('');
  const detail = rows
    .filter(differs)
    .map((row) => `<tr><td>${row.name}</td><td>${show(row.photo)}</td><td>${show(row.live)}</td>${eye(row)}</tr>`)
    .join('');
  return `<!doctype html><meta charset="utf-8"><title>E3 live vs photo</title>
<style>body{font:13px system-ui;margin:24px;color:#222}table{border-collapse:collapse;margin-bottom:24px}td,th{border:1px solid #ddd;padding:4px 8px}</style>
<h1>E3: live frame vs photo</h1><p>${rows.length} photos (camera line, live at ${pipelineConfig.live.frameWidth} px); ${pending.length} still waiting for model outputs.</p>
<table><tr><th>check</th><th>both</th><th>live only</th><th>photo only</th></tr>${summary}</table>
<h2>Photos that disagree (${rows.filter(differs).length})</h2>
<table><tr><th>photo</th><th>photo flags</th><th>live flags</th>${EYE_WHITE.map((key) => `<th>${key} (photo → live)</th>`).join('')}</tr>${detail}</table>`;
}

test('live vs photo agreement', () => {
  const byName = new Map([...goldenPhotos(), ...batchPhotos().photos].map((photo) => [photo.name, photo]));
  const rows: Row[] = [];
  const pending: string[] = [];
  for (const photo of byName.values()) {
    const row = tryCompare(photo);
    if (row) rows.push(row);
    else pending.push(photo.name);
  }
  const counts = tally(rows);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'agreement.json'), JSON.stringify({ date: new Date().toISOString(), counts, rows, pending }));
  writeFileSync(join(OUT, 'index.html'), page(rows, counts, pending));
  console.log(`${rows.length} compared, ${rows.filter(differs).length} disagree, ${pending.length} pending → ${OUT}`);
});
