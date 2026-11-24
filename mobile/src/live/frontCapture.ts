// B25: when the camera takes the front photo by itself. It waits for enough unshaded eye white (the
// light reference moved up to 17% with how open the eyes were) and no other live hint, held for a
// few checks. If that doesn't come within a few seconds, a hint and the shutter show; auto-capture
// keeps going, so nobody is stuck and anyone can still take it by hand.
import { pipelineConfig } from '../pipeline/config';
import type { LiveCheck } from './liveChecks';

const settings = pipelineConfig.live.frontCapture;

export const EYES_HINT = 'Open your eyes a little wider and look at the camera';

// `since`: when the face was first seen (Date.now() ms); `steady`: ready checks in a row.
export type FrontState = { since: number | null; steady: number };
export const FRONT_START: FrontState = { since: null, steady: 0 };

export type FrontStep = { state: FrontState; capture: boolean; fallback: boolean; eyesShort: boolean };

// `warned`: live guidance is showing a hint (or none yet), which comes first.
export function nextFront(state: FrontState, check: LiveCheck, warned: boolean, now: number): FrontStep {
  const late = state.since !== null && now - state.since >= settings.fallbackMs;
  if (check.status !== 'checked') return { state: { ...state, steady: 0 }, capture: false, fallback: late, eyesShort: false };
  const since = state.since ?? now;
  const eyesShort = check.unshadedEyeWhite < settings.minUnshadedEyeWhite;
  const steady = !warned && !eyesShort ? state.steady + 1 : 0;
  return { state: { since, steady }, capture: steady >= settings.holdChecks, fallback: now - since >= settings.fallbackMs, eyesShort };
}
