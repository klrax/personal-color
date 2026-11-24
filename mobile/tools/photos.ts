// Local photos for the Mac runs (B9): the golden selfies (A2 export) and the prototype's accepted
// batch, the population its constants were fit on. Paths default to this Mac's folders; GOLDEN_DIR
// and PROTOTYPE_DIR override them. Photos stay local; nothing here goes in git.
import { Skia, type SkImage } from '@shopify/react-native-skia';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';

export const GOLDEN_DIR = process.env.GOLDEN_DIR ?? join(homedir(), 'Documents/golden-photos');
export const PROTOTYPE_DIR = process.env.PROTOTYPE_DIR ?? join(homedir(), 'Documents/ct-prototype');
export const GOLDEN_JSON = join(GOLDEN_DIR, 'export/golden.json');
export const MODEL_CACHE = join(GOLDEN_DIR, 'model-cache');

export type Photo = { name: string; path: string };

// The export decoded each HEIC / JPEG selfie to an sRGB PNG; runs start from those pixels (spec 3.1).
const decodedSelfie = (file: string) => join(GOLDEN_DIR, 'export/decoded', `${basename(file, extname(file))}.png`);

export function goldenPhotos(): Photo[] {
  const { photos } = JSON.parse(readFileSync(GOLDEN_JSON, 'utf8')) as { photos: { file: string }[] };
  return photos.map(({ file }) => ({ name: file, path: decodedSelfie(file) }));
}

// The accepted batch (bareface-season-batch.json): PNGs in raw/, or a golden selfie's decoded PNG.
// Entries with neither (no original left) are listed in `missing`.
export function batchPhotos(): { photos: Photo[]; missing: string[] } {
  const listFile = join(PROTOTYPE_DIR, 'public/debug-data/bareface-season-batch.json');
  const batch = JSON.parse(readFileSync(listFile, 'utf8')) as { sourceFile: string }[];
  const photos: Photo[] = [];
  const missing: string[] = [];
  for (const { sourceFile } of batch) {
    const path = [join(PROTOTYPE_DIR, 'sample-bareface-data/raw', sourceFile), decodedSelfie(sourceFile)].find(existsSync);
    if (path) photos.push({ name: sourceFile, path });
    else missing.push(sourceFile);
  }
  return { photos, missing };
}

export function loadImage(path: string): SkImage {
  const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(new Uint8Array(readFileSync(path))));
  if (!image) throw new Error(`Can't decode ${path}`);
  return image;
}
