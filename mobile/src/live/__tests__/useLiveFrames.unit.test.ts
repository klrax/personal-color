// D10: `run`, the check a screen gives the frame hook (the head-turn step has its own). The camera,
// worklets, models and image steps are replaced as in useLiveFrames.test.ts.
import { act, renderHook } from '@testing-library/react-native';
import type { Frame } from 'react-native-vision-camera';
import { uprightImage } from '../liveFrame';
import { liveCheck } from '../liveChecks';
import { useLiveFrames } from '../useLiveFrames';

let mockOnFrame: (frame: Frame) => void = () => {};
jest.mock('react-native-vision-camera', () => ({
  useFrameOutput: jest.fn((options: { onFrame: (frame: unknown) => void }) => {
    mockOnFrame = options.onFrame;
    return 'frame-output';
  }),
}));
jest.mock('react-native-worklets', () => ({
  createSynchronizable: (initial: number) => {
    let value = initial;
    return { getDirty: () => value, getBlocking: () => value, setBlocking: (next: number) => (value = next) };
  },
  scheduleOnRN: (fn: (...args: unknown[]) => unknown, ...args: unknown[]) => fn(...args),
}));
jest.mock('../../photo/analyzeOnPhone', () => ({ loadModels: jest.fn(async () => 'models') }));
const mockUpright = { dispose: jest.fn() };
jest.mock('../liveFrame', () => ({ uprightImage: jest.fn(() => mockUpright) }));
jest.mock('../liveChecks', () => ({ liveCheck: jest.fn(() => ({ status: 'checked' })) }));

const frame = () =>
  ({ hasPixelBuffer: true, isPlanar: false, width: 640, height: 480, bytesPerRow: 2560, pixelFormat: 'rgb', orientation: 'up', isMirrored: false, getPixelBuffer: () => new ArrayBuffer(8), dispose: jest.fn() }) as unknown as Frame;
const send = () => act(async () => mockOnFrame(frame()));

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: 10_000 });
});
afterEach(() => jest.useRealTimers());

test('a given run replaces the live checks: it gets the models and the upright image, its result is the sample', async () => {
  const run = jest.fn(() => ({ status: 'seen', yaw: 20 }));
  const samples: unknown[] = [];
  await renderHook(() => useLiveFrames((sample) => samples.push(sample.result), run as never));
  await send();
  expect(run).toHaveBeenCalledWith('models', mockUpright);
  expect(liveCheck).not.toHaveBeenCalled();
  expect(samples).toEqual([{ status: 'seen', yaw: 20 }]);
  expect(mockUpright.dispose).toHaveBeenCalledTimes(1);
});

test('without run it is still the live check', async () => {
  await renderHook(() => useLiveFrames(() => {}));
  await send();
  expect(liveCheck).toHaveBeenCalledWith('models', mockUpright);
});

test('a new run after a re-render is used for the next frame, without a new frame output', async () => {
  const first = jest.fn(() => ({ status: 'a' }));
  const second = jest.fn(() => ({ status: 'b' }));
  let run = first;
  const { rerender } = await renderHook(() => useLiveFrames(() => {}, run as never));
  const onFrameBefore = mockOnFrame;
  await send();
  run = second;
  await rerender({});
  expect(mockOnFrame).toBe(onFrameBefore);
  jest.advanceTimersByTime(200);
  await send();
  expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1]);
});

test('a frame that cannot become an image is no-face and the given run is not called', async () => {
  jest.mocked(uprightImage).mockReturnValueOnce(null);
  const run = jest.fn(() => ({ status: 'seen' }));
  const samples: unknown[] = [];
  await renderHook(() => useLiveFrames((sample) => samples.push(sample.result), run as never));
  await send();
  expect(run).not.toHaveBeenCalled();
  expect(samples).toEqual([{ status: 'no-face' }]);
});

test('a given run that throws is logged, no sample is sent, and the next frame is still taken', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const run = jest
    .fn()
    .mockImplementationOnce(() => {
      throw new Error('boom');
    })
    .mockReturnValue({ status: 'seen' });
  const samples: unknown[] = [];
  await renderHook(() => useLiveFrames((sample) => samples.push(sample.result), run as never));
  await send();
  expect(warn).toHaveBeenCalledWith('[live] frame check failed', 'Error: boom');
  expect(samples).toEqual([]);
  jest.advanceTimersByTime(200);
  await send();
  expect(samples).toEqual([{ status: 'seen' }]);
  warn.mockRestore();
});
