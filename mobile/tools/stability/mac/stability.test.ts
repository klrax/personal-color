/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// One pass of `npm run stability` (B10, Mode A): an evenly spaced sample of the local photos the
// pipeline accepts, each read again under every perturbation and compared with its first reading.
// Inputs the model cache lacks are saved for run_models.py and stability.sh runs another pass; the
// pass that finds them all writes <GOLDEN_DIR>/reports/stability-<date>-<photos>.{md,json}.
// Perturbations start from the photo's sRGB bytes, so Δ is against the reading of those bytes. The
// reading of the decoded file (the app's path) can differ for photos with a color profile: that gap
// is reported on its own, and the control reads the same bytes twice.
// Report only: readings moving never fails this; only a broken run does. Photos stay local.
import type { SkImage } from '@shopify/react-native-skia';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { analyzePhoto } from '../../../src/pipeline/analyze';
import { assessPhoto, type PhotoKind, type PhotoOutcome } from '../../../src/pipeline/assess';
import { cachedModel, MissingModelOutputs } from '../../models/cachedModel';
import { batchPhotos, GOLDEN_DIR, goldenPhotos, loadImage, MODEL_CACHE, type Photo } from '../../photos';
import { PERTURBATION_IDS, type PerturbationId, type Pixels } from '../perturbations';
import {
  evenSample,
  furthestMoves,
  reportMarkdown,
  sampleSize,
  summarize,
  type AcceptedReading,
  type Reading,
  type Row,
} from '../report';
import { imageFromPixels, perturbedImage, pixelsOf } from '../skiaImages';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

const OUT = join(GOLDEN_DIR, 'reports');
const CONTROL = 'unperturbed';
const DECODED_FILE = 'decoded-file'; // the file as decoded, against its sRGB bytes
const TOP_MOVES = 10;
const models = { detector: cachedModel(MODEL_CACHE, 'detector'), landmarker: cachedModel(MODEL_CACHE, 'landmarker') };

const log = (line: string) => process.stderr.write(`${line}\n`);

// Which face-share line the phone would use: golden selfies are camera photos; the prototype's batch
// (raw/, 1179 x 2556 PNGs) is screenshots, the default line.
const kindOf = (photo: Photo): PhotoKind => ({ cameraPhoto: photo.path.startsWith(join(GOLDEN_DIR, 'export/decoded')) });

function asReading(outcome: PhotoOutcome): Reading {
  if (outcome.status === 'rejected') return { status: 'rejected', reason: outcome.reason };
  const { season, variant, point } = outcome.reading;
  return { status: 'accepted', season, variant, warmCool: point.warmCool, lightDeep: point.lightDeep, confidence: outcome.confidence };
}

// The app's real chain on one image, or null while a model output isn't cached yet. Takes the image
// over and frees it.
function readImage(image: SkImage, kind: PhotoKind): Reading | null {
  try {
    return asReading(assessPhoto(analyzePhoto(models, image), kind));
  } catch (error) {
    if (error instanceof MissingModelOutputs) return null;
    throw error;
  } finally {
    image.dispose();
  }
}

function perturbedReading(id: string, pixels: Pixels, kind: PhotoKind): Reading | null {
  if (id === CONTROL) return readImage(imageFromPixels(pixels), kind);
  return readImage(perturbedImage(id as PerturbationId, pixels), kind);
}

type PhotoRows = { rows: Row[]; pending: number };

function runPhoto(photo: Photo, decoded: AcceptedReading): PhotoRows {
  const image = loadImage(photo.path);
  const kind = kindOf(photo);
  const pixels = pixelsOf(image);
  image.dispose();
  const base = readImage(imageFromPixels(pixels), kind);
  if (!base) return { rows: [], pending: 1 + PERTURBATION_IDS.length + 1 };
  const rows: Row[] = [{ photo: photo.name, perturbation: DECODED_FILE, base: decoded, result: base }];
  if (base.status === 'rejected') return { rows, pending: 0 }; // nothing to compare with
  let pending = 0;
  for (const perturbation of [CONTROL, ...PERTURBATION_IDS]) {
    const result = perturbedReading(perturbation, pixels, kind);
    if (result) rows.push({ photo: photo.name, perturbation, base, result });
    else pending += 1;
  }
  return { rows, pending };
}

// A failure names the photo: a broken run is the one thing that fails this tool.
function withPhotoName<T>(photo: Photo, run: () => T): T {
  try {
    return run();
  } catch (error) {
    throw new Error(`${photo.name}: ${(error as Error).message}`, { cause: error });
  }
}

type Scanned = { accepted: { photo: Photo; base: AcceptedReading }[]; pending: number };

function scan(photos: Photo[]): Scanned {
  const accepted: Scanned['accepted'] = [];
  let pending = 0;
  for (const photo of photos) {
    const reading = withPhotoName(photo, () => readImage(loadImage(photo.path), kindOf(photo)));
    if (!reading) pending += 1;
    else if (reading.status === 'accepted') accepted.push({ photo, base: reading });
  }
  return { accepted, pending };
}

// A finished scan is kept for this run's later passes (stability.sh's temporary file): it takes
// minutes, and the perturbed runs don't change its answer.
function scanOnce(photos: Photo[]): Scanned {
  const file = process.env.STABILITY_SCAN_FILE;
  if (file && existsSync(file) && readFileSync(file, 'utf8')) return JSON.parse(readFileSync(file, 'utf8')) as Scanned;
  const scanned = scan(photos);
  if (file && scanned.pending === 0) writeFileSync(file, JSON.stringify(scanned));
  return scanned;
}

function writeReport(rows: Row[], sampleAsked: number, candidates: number, acceptedPhotos: number, photos: string[]) {
  const date = new Date().toISOString().slice(0, 10);
  const summaries = PERTURBATION_IDS.map((id) => summarize(rows, id));
  const control = summarize(rows, CONTROL);
  const decodedFile = summarize(rows, DECODED_FILE);
  const measured = rows.filter((row) => (PERTURBATION_IDS as string[]).includes(row.perturbation));
  const moves = furthestMoves(measured, TOP_MOVES);
  const input = { date, sampleAsked, candidates, acceptedPhotos, photos, summaries, control, decodedFile, moves };
  const name = `stability-${date}-${photos.length}`;
  mkdirSync(OUT, { recursive: true });
  const markdown = reportMarkdown(input);
  writeFileSync(join(OUT, `${name}.md`), markdown);
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ ...input, rows }, null, 1));
  process.stdout.write(`${markdown}\nWrote ${join(OUT, name)}.md and .json\n`);
  return join(OUT, `${name}.md`);
}

it(
  'measures how far readings move under the perturbations',
  () => {
    const limit = sampleSize(process.env.STABILITY_SAMPLE);
    const byName = new Map([...goldenPhotos(), ...batchPhotos().photos].map((photo) => [photo.name, photo]));
    const candidates = [...byName.values()];
    const started = Date.now();
    const { accepted, pending: scanPending } = scanOnce(candidates);
    log(`${candidates.length} photos scanned in ${Math.round((Date.now() - started) / 1000)} s: ${accepted.length} accepted, ${scanPending} waiting for model outputs`);
    if (scanPending > 0) return; // the sample isn't known yet; run_models.py, then the next pass

    const sample = evenSample(accepted, limit);
    const rows: Row[] = [];
    let pending = 0;
    sample.forEach(({ photo, base }, index) => {
      const done = withPhotoName(photo, () => runPhoto(photo, base));
      rows.push(...done.rows);
      pending += done.pending;
      log(`[${index + 1}/${sample.length}] ${photo.name} (${done.pending} waiting, ${Math.round((Date.now() - started) / 1000)} s)`);
    });
    if (pending > 0) {
      log(`${pending} perturbed runs waiting for model outputs; no report this pass`);
      return;
    }
    const report = writeReport(rows, limit, candidates.length, accepted.length, sample.map(({ photo }) => photo.name));
    if (process.env.STABILITY_DONE_FILE) writeFileSync(process.env.STABILITY_DONE_FILE, report);
  },
  12 * 60 * 60 * 1000, // --all over ~270 photos × 11 runs
);
