// Saved readings (D8): every accepted reading is kept on the phone, so it can be reopened, renamed,
// compared with others on the same phone, or deleted. One JSON file in the app's documents folder plus,
// per reading, a small face thumbnail and the face photo the makeup try-on draws on (D7); nothing
// leaves the phone. Whether they go into phone backups is G5. Prototype: hooks/use-saved-results.ts
// (localStorage).
import { Directory, File, Paths } from 'expo-file-system';
import type { PhotoOutcome } from '../pipeline/assess';
import { PIPELINE_VERSION } from '../pipeline/config';
import type { FaceFeatures, FacePhotoData } from './thumbnail';

// 2 (D7): + `face`. 3 (D10): + `depth`. Older records still read, with no face photo / depth note.
export const SCHEMA_VERSION = 3;
const READABLE = [1, 2, 3];

type Accepted = Extract<PhotoOutcome, { status: 'accepted' }>;
// A reading saved with or without the head-turn photos (D10): absent on readings from before them.
export type DepthNote = { used: true; score: number } | { used: false };

export type SavedResult = {
  schemaVersion: number;
  pipelineVersion: string; // the pipeline that made the reading (PIPELINE_VERSION)
  id: string;
  name: string;
  savedAt: string; // ISO time
  // As read at the time, so an old reading shows unchanged after lines or scoring move.
  reading: Accepted['reading'];
  confidence: number;
  hints: Accepted['hints'];
  notes: Accepted['notes'];
  thumbnail: string | null; // file URI of the face thumbnail (JPEG)
  face: SavedFace | null; // the try-on's face photo; null without one (version 1, or Skia failed)
  depth: DepthNote | null;
};

export type SavedFace = { uri: string; width: number; height: number; features: FaceFeatures };

type SavedFile = { schemaVersion: number; results: SavedResult[] };

const savedFile = () => new File(Paths.document, 'saved-results.json');
const thumbnailDir = () => new Directory(Paths.document, 'saved');

// Newest first. A file this app can't read (broken, or written by a newer version) is kept aside as
// .bak rather than overwritten, and reads as empty.
export function listSaved(): SavedResult[] {
  const file = savedFile();
  if (!file.exists) return [];
  try {
    const parsed = JSON.parse(file.textSync()) as SavedFile;
    if (!READABLE.includes(parsed.schemaVersion) || !Array.isArray(parsed.results)) throw new Error('unknown schema');
    return parsed.results.map((entry) => ({ ...entry, face: entry.face ?? null, depth: entry.depth ?? null }));
  } catch {
    file.moveSync(new File(Paths.document, 'saved-results.json.bak'), { overwrite: true });
    return [];
  }
}

// Written to a temporary file first, then moved over the old one: a crash mid-write can't leave half
// a file behind.
function writeAll(results: SavedResult[]) {
  const temp = new File(Paths.document, 'saved-results.json.tmp');
  temp.write(JSON.stringify({ schemaVersion: SCHEMA_VERSION, results } satisfies SavedFile));
  temp.moveSync(savedFile(), { overwrite: true });
}

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function writePicture(name: string, jpeg: Uint8Array): string {
  thumbnailDir().create({ intermediates: true, idempotent: true });
  const file = new File(thumbnailDir(), name);
  file.write(jpeg);
  return file.uri;
}

// Named after its sub-season; renameable later.
export function saveReading(
  outcome: Accepted & { depth?: DepthNote },
  pictures: { thumbnail: Uint8Array | null; face: FacePhotoData | null },
  now = new Date(),
): SavedResult {
  const id = newId();
  const thumbnail = pictures.thumbnail && writePicture(`${id}.jpg`, pictures.thumbnail);
  const { face } = pictures;
  const savedFace = face && { uri: writePicture(`${id}-face.jpg`, face.jpeg), width: face.width, height: face.height, features: face.features };
  const saved: SavedResult = {
    schemaVersion: SCHEMA_VERSION,
    pipelineVersion: PIPELINE_VERSION,
    id,
    name: outcome.reading.variant,
    savedAt: now.toISOString(),
    reading: outcome.reading,
    confidence: outcome.confidence,
    hints: outcome.hints,
    notes: outcome.notes,
    thumbnail,
    face: savedFace,
    depth: outcome.depth ?? null,
  };
  writeAll([saved, ...listSaved()]);
  return saved;
}

export function renameSaved(id: string, name: string) {
  writeAll(listSaved().map((entry) => (entry.id === id ? { ...entry, name } : entry)));
}

export function deleteSaved(id: string) {
  const all = listSaved();
  const entry = all.find((candidate) => candidate.id === id);
  for (const uri of [entry?.thumbnail, entry?.face?.uri]) {
    if (!uri) continue;
    const file = new File(uri);
    if (file.exists) file.delete();
  }
  writeAll(all.filter((candidate) => candidate.id !== id));
}

// A saved reading as Results shows it.
export const savedToResult = (entry: SavedResult) => ({
  status: 'accepted' as const,
  reading: entry.reading,
  confidence: entry.confidence,
  hints: entry.hints,
  notes: entry.notes,
  savedId: entry.id,
  name: entry.name,
  face: entry.face,
  depth: entry.depth ?? undefined,
});
