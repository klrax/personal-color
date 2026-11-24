// D10: an accepted reading waiting for its head-turn photos. It's saved and shown only when the step is
// done (or skipped, on an upload), so a selfie left half way leaves nothing behind.
import { readingWithDepth, type FrontView } from '../pipeline/headTurn';
import type { PhotoOutcome } from '../pipeline/assess';
import { saveReading, type DepthNote } from '../saved/savedResults';
import type { FacePhotoData } from '../saved/thumbnail';
import { setCurrentResult } from './currentResult';

type Accepted = Extract<PhotoOutcome, { status: 'accepted' }>;
export type PendingReading = {
  outcome: Accepted;
  ms: number;
  thumbnail: Uint8Array | null;
  face: FacePhotoData | null;
  front: FrontView | null;
  focal35: number | null;
};

let pending: PendingReading | null = null;

export function setPendingReading(reading: PendingReading) {
  pending = reading;
}

export function getPendingReading(): PendingReading | null {
  return pending;
}

function trySave(...args: Parameters<typeof saveReading>) {
  try {
    return saveReading(...args);
  } catch {
    return null; // Saving failing shouldn't take the result away.
  }
}

// `score`: the depth score, or null for a reading without it. Results shows what this sets.
export function finishReading(reading: PendingReading, score: number | null, depthAsked = true) {
  const { outcome, front, thumbnail, face, ms } = reading;
  const withDepth = score !== null && front ? readingWithDepth(front.scores, score) : null;
  const asked: DepthNote = withDepth ? { used: true, score: score! } : { used: false };
  const note = depthAsked ? asked : undefined;
  const final = { ...outcome, reading: withDepth ?? outcome.reading, depth: note };
  const saved = trySave(final, { thumbnail, face });
  setCurrentResult({ ...final, ms, savedId: saved?.id, name: saved?.name, face: saved?.face ?? null });
  pending = null;
}
