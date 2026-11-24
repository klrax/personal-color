// B26: the warm-light note: steadied in 2 of the last 3 checks, beside any hint, never a hint.
import type { HintCode } from '../../pipeline/confidence';
import type { LiveCheck } from '../liveChecks';
import { LIVE_MESSAGES, LOOKS_GOOD, nextGuidance, START, WARM_LIGHT_NOTE, type Guidance } from '../liveGuidance';

const checked = (warmLight: boolean, ...hints: HintCode[]): LiveCheck => ({ status: 'checked', hints, confidence: 80, unshadedEyeWhite: 30, warmLight });
const W = checked(true);
const N = checked(false);
const SIDE = LIVE_MESSAGES['side-light'];

// The guidance after each check.
function run(checks: LiveCheck[]): (Guidance | null)[] {
  let state = START;
  return checks.map((check) => {
    const next = nextGuidance(state, check);
    state = next.state;
    return next.guidance;
  });
}
const notes = (checks: LiveCheck[]) => run(checks).map((g) => (g ? g.note : 'none'));

test('the note wording is fixed', () => {
  expect(WARM_LIGHT_NOTE).toBe('Warm lamp light — a window gives a truer reading');
});

test('warm in 1 of 3 checks: no note; in 2 of 3: note', () => {
  expect(notes([N, W, N])).toEqual(['none', null, null]);
  expect(notes([W, N, N])).toEqual(['none', null, null]);
  expect(notes([W, W])).toEqual(['none', WARM_LIGHT_NOTE]);
  expect(notes([W, N, W])).toEqual(['none', null, WARM_LIGHT_NOTE]);
  expect(notes([N, W, W])).toEqual(['none', null, WARM_LIGHT_NOTE]);
});

test('the first check alone gives no guidance, even when warm (needs 2 checks)', () => {
  expect(run([W])).toEqual([null]);
});

test('the note drops when warm is in fewer than 2 of the last 3 (window slides)', () => {
  // warm flags: W W N -> 2 of 3 (note); W W N N -> last 3 are W N N -> 1 (no note)
  expect(notes([W, W, N, N])).toEqual(['none', WARM_LIGHT_NOTE, WARM_LIGHT_NOTE, null]);
  expect(notes([W, W, N, N, W])).toEqual(['none', WARM_LIGHT_NOTE, WARM_LIGHT_NOTE, null, null]);
  expect(notes([W, W, N, N, W, W])[5]).toBe(WARM_LIGHT_NOTE);
});

test('the note is not a hint: warm light alone keeps warn false and the "looks good" message', () => {
  const guidance = run([W, W, W]);
  expect(guidance[1]).toEqual({ message: LOOKS_GOOD, warn: false, note: WARM_LIGHT_NOTE });
  expect(guidance[2]).toEqual({ message: LOOKS_GOOD, warn: false, note: WARM_LIGHT_NOTE });
});

test('the note coexists with a hint, which keeps the message and warn', () => {
  const guidance = run([checked(true, 'side-light'), checked(true, 'side-light')]);
  expect(guidance[1]).toEqual({ message: SIDE, warn: true, note: WARM_LIGHT_NOTE });
});

test('a hint without warm light carries no note', () => {
  expect(run([checked(false, 'side-light'), checked(false, 'side-light')])[1]).toEqual({ message: SIDE, warn: true, note: null });
});

test('hint and note smooth independently', () => {
  // hint in checks 1,2; warm in checks 2,3 only
  const guidance = run([checked(false, 'side-light'), checked(true, 'side-light'), checked(true)]);
  expect(guidance[1]).toEqual({ message: SIDE, warn: true, note: null });
  expect(guidance[2]).toEqual({ message: SIDE, warn: true, note: WARM_LIGHT_NOTE });
});

test('no-face and face-hidden checks count as not warm', () => {
  expect(notes([W, { status: 'no-face' }, W])).toEqual(['none', null, WARM_LIGHT_NOTE]);
  expect(notes([W, { status: 'face-hidden', covered: false }, { status: 'no-face' }])).toEqual(['none', null, null]);
});

test('state keeps the last 3 warm flags only', () => {
  let state = START;
  for (const check of [W, N, W, N, N]) state = nextGuidance(state, check).state;
  expect(state.warm).toEqual([true, false, false]);
});

test('guidance with a note never marks warn; frontCapture would see warn false', () => {
  const g = run([W, W])[1];
  expect(g?.warn).toBe(false);
});
