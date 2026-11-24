import { startBlinking, type EyeState } from '../blink';

// The prototype's timing (components/splash-face.tsx), written out so the test checks the values too.
const START_DELAY_MS = 2000;
const IDLE_BLINK_INTERVAL_MS = 10000;
const BLINK_SEQUENCE: { state: EyeState; hold: number }[] = [
  { state: 'half-closed', hold: 55 },
  { state: 'almost-closed', hold: 55 },
  { state: 'closed', hold: 90 },
  { state: 'almost-closed', hold: 55 },
  { state: 'half-closed', hold: 55 },
  { state: 'opened', hold: 0 },
];
const BLINK_MS = 310;
const BLINK_FRAMES = BLINK_SEQUENCE.map((step) => step.state);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function watch() {
  const shown: EyeState[] = [];
  const blinker = startBlinking((state) => shown.push(state));
  return { shown, blinker };
}

// Each frame shows at its offset from the blink's start (a 0 ms timer runs 1 ms late, as in Node).
test('the first blink comes 2 s in, each eye layer held for its time', () => {
  const { shown, blinker } = watch();
  let now = 0;
  let offset = 0;
  BLINK_SEQUENCE.forEach((step, i) => {
    const at = START_DELAY_MS + Math.max(offset, 1);
    jest.advanceTimersByTime(at - 1 - now);
    expect(shown).toHaveLength(i);
    jest.advanceTimersByTime(1);
    now = at;
    expect(shown).toEqual(BLINK_FRAMES.slice(0, i + 1));
    offset += step.hold;
  });
  blinker.stop();
});

test('then one blink per 10 s without touches', () => {
  const { shown, blinker } = watch();
  jest.advanceTimersByTime(START_DELAY_MS + IDLE_BLINK_INTERVAL_MS);
  expect(shown).toHaveLength(BLINK_FRAMES.length);
  jest.advanceTimersByTime(1 + BLINK_MS);
  expect(shown).toEqual([...BLINK_FRAMES, ...BLINK_FRAMES]);
  blinker.stop();
});

test('a touch starts the 10 s wait over', () => {
  const { shown, blinker } = watch();
  jest.advanceTimersByTime(START_DELAY_MS + 8000);
  blinker.touched();
  jest.advanceTimersByTime(IDLE_BLINK_INTERVAL_MS - 1);
  expect(shown).toHaveLength(BLINK_FRAMES.length);
  jest.advanceTimersByTime(2);
  expect(shown).toHaveLength(BLINK_FRAMES.length + 1);
  blinker.stop();
});

test('stop cancels everything pending', () => {
  const { shown, blinker } = watch();
  blinker.stop();
  jest.advanceTimersByTime(60000);
  expect(shown).toEqual([]);
});
