// E3: the camera screen's message from a run of live checks: smoothing, order, wording.
import type { HintCode } from '../../pipeline/confidence';
import type { LiveCheck } from '../liveChecks';
import { LIVE_MESSAGES, LOOKS_GOOD, nextGuidance, START, type LiveCode } from '../liveGuidance';

const checked = (...hints: HintCode[]): LiveCheck => ({ status: 'checked', hints, confidence: 80, unshadedEyeWhite: 30, warmLight: false });
const ok = checked();
const side = checked('side-light');
const SIDE = LIVE_MESSAGES['side-light'];

// The message after each check (null before there are two).
function run(checks: LiveCheck[]): (string | null)[] {
  let state = START;
  return checks.map((check) => {
    const next = nextGuidance(state, check);
    state = next.state;
    return next.guidance?.message ?? null;
  });
}

test('nothing until two checks; then "looks good" when nothing is wrong', () => {
  expect(run([ok, ok])).toEqual([null, LOOKS_GOOD]);
  expect(nextGuidance(nextGuidance(START, ok).state, ok).guidance).toEqual({ message: LOOKS_GOOD, warn: false, note: null });
});

test('a hint in only 1 of the last 3 checks does not show; in 2 of 3 it does', () => {
  expect(run([ok, side, ok, side])).toEqual([null, LOOKS_GOOD, LOOKS_GOOD, SIDE]);
});

test('a shown hint stays until it is missing from 2 checks in a row', () => {
  expect(run([side, side, ok, side, ok, ok])).toEqual([null, SIDE, SIDE, SIDE, SIDE, LOOKS_GOOD]);
});

test("between steady hints, the newest check's order (costliest first) wins", () => {
  expect(run([checked('low-light', 'side-light'), checked('side-light', 'low-light')])).toEqual([null, SIDE]);
});

test('no face and a hidden face have their own messages', () => {
  expect(run([{ status: 'no-face' }, { status: 'no-face' }])[1]).toBe('Bring your face into the outline');
  expect(run([{ status: 'face-hidden', covered: false }, { status: 'face-hidden', covered: false }])[1]).toBe('Move so your whole face is in the frame');
});

test('a cover: its hint goes first, and a face hidden by a cover says so (B13)', () => {
  const COVERED = 'Make sure nothing covers your face';
  // iPhone, forearm across the face: covered ranked third by cost.
  expect(run([checked('eyes-not-visible', 'backlit', 'face-covered'), checked('eyes-not-visible', 'face-covered')])[1]).toBe(COVERED);
  const hidden = (covered: boolean): LiveCheck => ({ status: 'face-hidden', covered });
  expect(run([hidden(true), hidden(true)])[1]).toBe(COVERED);
  expect(run([hidden(false), hidden(false)])[1]).toBe('Move so your whole face is in the frame');
});

test('codes without live wording (never raised live) are ignored', () => {
  expect(run([checked('blur'), checked('blur')])).toEqual([null, LOOKS_GOOD]);
});

test('every code the live checks can raise has wording', () => {
  const live: LiveCode[] = [
    'no-face',
    'face-hidden',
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
    'eyes-in-shadow',
  ];
  expect(live.filter((code) => !LIVE_MESSAGES[code])).toEqual([]);
});
