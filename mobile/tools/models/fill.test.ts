/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// One pass of `npm run models:fill` (B9): the pipeline on every local photo (golden selfies and the
// refit batch) with the cached models. A photo whose model outputs aren't all cached stops at the
// first miss, after saving that input for run_models.py; fill.sh repeats until a pass saves none.
import { analyzePhoto, type Models } from '../../src/pipeline/analyze';
import { batchPhotos, goldenPhotos, loadImage, MODEL_CACHE, type Photo } from '../photos';
import { cachedModel, MissingModelOutputs } from './cachedModel';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

// true when the photo ran through; false when it stopped at a model output not cached yet.
function runPhoto(models: Models, photo: Photo): boolean {
  const image = loadImage(photo.path);
  try {
    analyzePhoto(models, image);
    return true;
  } catch (error) {
    if (error instanceof MissingModelOutputs) return false;
    throw new Error(`${photo.name}: ${(error as Error).message}`);
  } finally {
    image.dispose(); // CanvasKit memory, ~300 full-size photos
  }
}

it('runs every photo, or saves the model inputs it is missing', () => {
  const photos = new Map([...goldenPhotos(), ...batchPhotos().photos].map((photo) => [photo.path, photo]));
  const models = { detector: cachedModel(MODEL_CACHE, 'detector'), landmarker: cachedModel(MODEL_CACHE, 'landmarker') };
  const waiting = [...photos.values()].filter((photo) => !runPhoto(models, photo)).length;
  process.stdout.write(`${photos.size} photos, ${waiting} waiting for model outputs\n`);
});
