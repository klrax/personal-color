// E3: what the camera screen says, from the live checks (E2). One message at a time, the costliest
// first; a hint shows once it's in 2 of the last 3 checks and stays until it's missing from 2 in a
// row, so a single noisy frame neither shows nor hides one. Wording: the prototype's live guidance
// (components/camera-live-screen.tsx, lib/pipeline/assess-live-guidance.ts) plus lines for the
// checks it didn't have (color cast, harsh light). Mixed light isn't checked live (liveChecks.ts).
import type { HintCode } from '../pipeline/confidence';
import type { LiveCheck } from './liveChecks';

export type LiveCode = HintCode | 'no-face' | 'face-hidden';
// `note` (B26): shown when nothing is wrong; it never holds the shutter back.
export type Guidance = { message: string; warn: boolean; note: string | null };
export type GuidanceState = { recent: LiveCode[][]; shown: LiveCode | null; warm: boolean[] };

export const LOOKS_GOOD = 'Looks good — take your photo';
export const LIVE_MESSAGES: Partial<Record<LiveCode, string>> = {
  'no-face': 'Bring your face into the outline',
  'face-hidden': 'Move so your whole face is in the frame',
  'face-partly-hidden': 'Move so your whole face is in the frame',
  'face-covered': 'Make sure nothing covers your face',
  'head-turned': 'Face the camera straight on',
  'eyes-not-visible': 'Open your eyes and look at the camera',
  'lips-not-visible': 'Make sure nothing covers your mouth',
  backlit: 'Light is behind you — turn to face the light',
  'side-light': 'Light is coming from one side — turn to face it',
  'eyes-in-shadow': 'Light is coming from above — face a window or lamp at eye level',
  'low-light': "It's too dark — find brighter, natural light",
  'face-too-small': 'Move a little closer so your face fills more of the frame',
  'color-cast': 'Colored light on your face — try daylight',
  'harsh-light': 'The light is very harsh — try softer, even light',
};

const WINDOW = 3; // checks remembered
const SHOW_AFTER = 2; // in this many of them before a hint shows

export const START: GuidanceState = { recent: [], shown: null, warm: [] };
export const WARM_LIGHT_NOTE = 'Warm lamp light — a window gives a truer reading';

// A cover causes other hints too (eyes not visible, backlit), so moving it comes first (B13).
const FIRST: LiveCode[] = ['face-covered'];
const coverFirst = (codes: LiveCode[]) => [...codes.filter((c) => FIRST.includes(c)), ...codes.filter((c) => !FIRST.includes(c))];

// Codes with live wording, costliest first (the order scoreConfidence gives), a cover before them.
function codesOf(check: LiveCheck): LiveCode[] {
  if (check.status === 'checked') return coverFirst(check.hints.filter((code) => code in LIVE_MESSAGES));
  return check.status === 'face-hidden' && check.covered ? ['face-covered'] : [check.status];
}

// The next state and message after one more check; no message until there are SHOW_AFTER checks.
export function nextGuidance(state: GuidanceState, check: LiveCheck): { state: GuidanceState; guidance: Guidance | null } {
  const recent = [...state.recent, codesOf(check)].slice(-WINDOW);
  const warm = [...state.warm, check.status === 'checked' && check.warmLight].slice(-WINDOW);
  if (recent.length < SHOW_AFTER) return { state: { recent, shown: null, warm }, guidance: null };

  const before = state.shown;
  const keep = before !== null && recent.slice(-2).some((codes) => codes.includes(before));
  const seenIn = (code: LiveCode) => recent.filter((codes) => codes.includes(code)).length;
  // Newest check first, so its order (costliest first) wins between steady hints.
  const steady = [...new Set([...recent].reverse().flat())].filter((code) => seenIn(code) >= SHOW_AFTER);
  const shown = keep ? before : (steady[0] ?? null);
  // The note steadies like a hint: in 2 of the last 3 checks.
  const note = warm.filter(Boolean).length >= SHOW_AFTER ? WARM_LIGHT_NOTE : null;
  const guidance = shown
    ? { message: LIVE_MESSAGES[shown] ?? LOOKS_GOOD, warn: true, note }
    : { message: LOOKS_GOOD, warn: false, note };
  return { state: { recent, shown, warm }, guidance };
}
