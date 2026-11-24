// The splash character's blink (the prototype's components/splash-face.tsx): the first blink 2 s after
// the splash opens, then one after every 10 s without a touch; a blink steps through the eye layers.
export type EyeState = 'opened' | 'half-closed' | 'almost-closed' | 'closed';

export const START_DELAY_MS = 2000;
export const IDLE_BLINK_INTERVAL_MS = 10000;

// Each step holds for `hold` ms, ending back on "opened".
export const BLINK_SEQUENCE: { state: EyeState; hold: number }[] = [
  { state: 'half-closed', hold: 55 },
  { state: 'almost-closed', hold: 55 },
  { state: 'closed', hold: 90 },
  { state: 'almost-closed', hold: 55 },
  { state: 'half-closed', hold: 55 },
  { state: 'opened', hold: 0 },
];

export type Blinker = { touched: () => void; stop: () => void };

export function startBlinking(show: (state: EyeState) => void): Blinker {
  const pending = new Set<ReturnType<typeof setTimeout>>();
  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      pending.delete(id);
      fn();
    }, ms);
    pending.add(id);
  };
  const blink = () => {
    let elapsed = 0;
    for (const step of BLINK_SEQUENCE) {
      later(() => show(step.state), elapsed);
      elapsed += step.hold;
    }
  };
  // One self-rescheduling timeout drives the idle loop; a touch starts its 10 s over.
  let idle: ReturnType<typeof setTimeout> | undefined;
  let started = false;
  const scheduleIdle = () => {
    if (idle !== undefined) clearTimeout(idle);
    const tick = () => {
      blink();
      idle = setTimeout(tick, IDLE_BLINK_INTERVAL_MS);
    };
    idle = setTimeout(tick, IDLE_BLINK_INTERVAL_MS);
  };
  later(() => {
    started = true;
    blink();
    scheduleIdle();
  }, START_DELAY_MS);
  return {
    touched: () => {
      if (started) scheduleIdle();
    },
    stop: () => {
      pending.forEach(clearTimeout);
      pending.clear();
      if (idle !== undefined) clearTimeout(idle);
    },
  };
}
