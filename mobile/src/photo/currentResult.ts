// The reading Results shows: the photo just analyzed (from Analyzing) or a saved one (from Saved or
// the intro, D8).
import type { PhotoOutcome } from '../pipeline/assess';
import type { DepthNote, SavedFace } from '../saved/savedResults';

// `ms`: how long the analysis took (a fresh reading only); `savedId` / `name`: its saved record (D8).
// `face`: the saved face photo for the makeup try-on (D7), null or absent without one.
export type AcceptedResult = Extract<PhotoOutcome, { status: 'accepted' }> & { ms?: number; savedId?: string; name?: string; face?: SavedFace | null; depth?: DepthNote };

let current: AcceptedResult | null = null;

export function setCurrentResult(result: AcceptedResult) {
  current = result;
}

export function getCurrentResult(): AcceptedResult | null {
  return current;
}

export function clearCurrentResult() {
  current = null;
}
