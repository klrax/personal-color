// B25: when the camera takes the front photo by itself, and when it shows the hint and the shutter.
import { pipelineConfig } from '../../pipeline/config';
import type { HintCode } from '../../pipeline/confidence';
import { FRONT_START, nextFront, type FrontState, type FrontStep } from '../frontCapture';
import type { LiveCheck } from '../liveChecks';

const line = pipelineConfig.live.frontCapture;
const checked = (unshadedEyeWhite: number, hints: HintCode[] = []): LiveCheck => ({ status: 'checked', hints, confidence: 90, unshadedEyeWhite, warmLight: false });

// A run of [check, warned, now] steps; the step after each.
function run(steps: [LiveCheck, boolean, number][], from: FrontState = FRONT_START): FrontStep[] {
  const out: FrontStep[] = [];
  let state = from;
  for (const [check, warned, now] of steps) {
    const step = nextFront(state, check, warned, now);
    out.push(step);
    state = step.state;
  }
  return out;
}

test('the lines are the user\'s: 16, 2 checks in a row, 4000 ms', () => {
  expect(line).toEqual({ minUnshadedEyeWhite: 16, holdChecks: 2, fallbackMs: 4000 });
});

describe('enough eye white', () => {
  test('15.99 is short, 16 is enough', () => {
    expect(nextFront(FRONT_START, checked(15.99), false, 0).eyesShort).toBe(true);
    expect(nextFront(FRONT_START, checked(16), false, 0).eyesShort).toBe(false);
    expect(nextFront(FRONT_START, checked(0), false, 0).eyesShort).toBe(true);
  });

  test('captures on the second ready check in a row, never the first', () => {
    const steps = run([[checked(16), false, 0], [checked(16), false, 200], [checked(40), false, 400]]);
    expect(steps.map((s) => s.capture)).toEqual([false, true, true]);
    expect(steps.map((s) => s.state.steady)).toEqual([1, 2, 3]);
  });

  test('short eye white never captures and resets the count', () => {
    const steps = run([[checked(20), false, 0], [checked(15.99), false, 200], [checked(20), false, 400]]);
    expect(steps.map((s) => s.capture)).toEqual([false, false, false]);
    expect(steps.map((s) => s.state.steady)).toEqual([1, 0, 1]);
  });

  test('another live hint (warned) comes first: no capture, count reset, eye white not blamed', () => {
    const steps = run([[checked(20), false, 0], [checked(20, ['side-light']), true, 200], [checked(20), false, 400]]);
    expect(steps.map((s) => s.capture)).toEqual([false, false, false]);
    expect(steps[1].state.steady).toBe(0);
    expect(steps[1].eyesShort).toBe(false);
  });

  test('warned and short together: eyesShort is still reported', () => {
    expect(nextFront(FRONT_START, checked(5), true, 0)).toMatchObject({ capture: false, eyesShort: true });
  });
});

describe('a check without a usable face', () => {
  test.each([{ status: 'no-face' } as LiveCheck, { status: 'face-hidden', covered: false } as LiveCheck])('%j resets the count and never captures', (check) => {
    const steps = run([[checked(20), false, 0], [check, false, 200], [checked(20), false, 400]]);
    expect(steps.map((s) => s.capture)).toEqual([false, false, false]);
    expect(steps.map((s) => s.state.steady)).toEqual([1, 0, 1]);
    expect(steps[1].eyesShort).toBe(false);
  });

  test('a face never seen keeps the clock stopped: no fallback however late', () => {
    const [step] = run([[{ status: 'no-face' }, false, 999_999]]);
    expect(step).toEqual({ state: { since: null, steady: 0 }, capture: false, fallback: false, eyesShort: false });
  });

  test('a lost face does not restart the clock', () => {
    const steps = run([[checked(5), true, 1000], [{ status: 'no-face' }, false, 3000], [{ status: 'no-face' }, false, 5000]]);
    expect(steps[1].state.since).toBe(1000);
    expect(steps.map((s) => s.fallback)).toEqual([false, false, true]);
  });
});

describe('the fallback after 4 s', () => {
  const start = 10_000;

  test('the clock starts when the face is first seen; 3999 ms is not late, 4000 is', () => {
    const steps = run([[checked(5), true, start], [checked(5), true, start + 3999], [checked(5), true, start + 4000]]);
    expect(steps[0].state.since).toBe(start);
    expect(steps.map((s) => s.fallback)).toEqual([false, false, true]);
  });

  test('stays late afterwards, and capture is still possible after it', () => {
    const steps = run([[checked(5), true, start], [checked(5), true, start + 9000], [checked(20), false, start + 9200], [checked(20), false, start + 9400]]);
    expect(steps.map((s) => s.fallback)).toEqual([false, true, true, true]);
    expect(steps.map((s) => s.capture)).toEqual([false, false, false, true]);
  });

  test('being ready does not stop the clock', () => {
    expect(run([[checked(20), false, start], [checked(20), false, start + 4000]])[1].fallback).toBe(true);
  });

  test('the clock is kept as given (a state from earlier)', () => {
    expect(nextFront({ since: 1000, steady: 0 }, checked(5), true, 5000).fallback).toBe(true);
    expect(nextFront({ since: 1000, steady: 0 }, checked(5), true, 4999).fallback).toBe(false);
  });
});
