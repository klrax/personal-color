// E1: the frame worklet's throttle, skip-while-busy and frame freeing, with VisionCamera, worklets,
// the models and the landmark step replaced; the clock is Jest's fake one.
import { act, renderHook } from '@testing-library/react-native';
import type { Frame } from 'react-native-vision-camera';
import { useFrameOutput } from 'react-native-vision-camera';
import { loadModels } from '../../photo/analyzeOnPhone';
import { liveCheck } from '../liveChecks';
import { uprightImage } from '../liveFrame';
import { useLiveFrames, type LiveSample } from '../useLiveFrames';

let mockOnFrame: (frame: Frame) => void = () => {};
jest.mock('react-native-vision-camera', () => ({
  useFrameOutput: jest.fn((options: { onFrame: (frame: unknown) => void }) => {
    mockOnFrame = options.onFrame;
    return 'frame-output';
  }),
}));
// One thread in tests: a synchronizable is a plain box, scheduleOnRN a direct call.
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
jest.mock('../liveChecks', () => ({ liveCheck: jest.fn(() => ({ status: 'checked', hints: ['side-light'], confidence: 90 })) }));

const fakeFrame = (changes: Record<string, unknown> = {}) =>
  ({
    hasPixelBuffer: true,
    isPlanar: false,
    width: 640,
    height: 480,
    bytesPerRow: 2560,
    pixelFormat: 'rgb-bgra-8-bit',
    orientation: 'right',
    isMirrored: true,
    getPixelBuffer: () => new ArrayBuffer(8),
    dispose: jest.fn(),
    ...changes,
  }) as unknown as Frame & { dispose: jest.Mock };

// Sends a frame and lets its check finish.
async function send(frame = fakeFrame()) {
  await act(async () => mockOnFrame(frame));
  return frame;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: 10_000 });
});
afterEach(() => jest.useRealTimers());

test('RGB frames about preview size', async () => {
  await renderHook(() => useLiveFrames(() => {}));
  expect(useFrameOutput).toHaveBeenCalledWith(expect.objectContaining({ pixelFormat: 'rgb', enablePreviewSizedOutputBuffers: true }));
});

test('re-renders keep the same frame-output options, so the camera is not set up again (iPhone, Nov 2)', async () => {
  const { rerender } = await renderHook(() => useLiveFrames(() => {}));
  await rerender({});
  const [first, second] = jest.mocked(useFrameOutput).mock.calls.map(([options]) => options);
  expect(second.targetResolution).toBe(first.targetResolution);
  expect(second.onFrame).toBe(first.onFrame);
});

test('a frame is copied, freed at once and checked; the sample carries what the camera sent', async () => {
  const samples: LiveSample[] = [];
  await renderHook(() => useLiveFrames((sample) => samples.push(sample)));
  const frame = await send();
  expect(frame.dispose).toHaveBeenCalledTimes(1);
  expect(uprightImage).toHaveBeenCalledWith(expect.objectContaining({ pixels: expect.any(ArrayBuffer), orientation: 'right', mirrored: true }));
  expect(liveCheck).toHaveBeenCalledWith('models', mockUpright);
  expect(mockUpright.dispose).toHaveBeenCalledTimes(1); // the upright image is freed after the check
  expect(samples).toEqual([
    {
      result: { status: 'checked', hints: ['side-light'], confidence: 90 },
      ms: expect.any(Number),
      frame: { width: 640, height: 480, bytesPerRow: 2560, pixelFormat: 'rgb-bgra-8-bit', orientation: 'right', mirrored: true },
    },
  ]);
});

test('one frame per intervalMs (200): earlier ones are freed unchecked', async () => {
  await renderHook(() => useLiveFrames(() => {}));
  await send();
  jest.advanceTimersByTime(150);
  const early = await send();
  expect(early.dispose).toHaveBeenCalledTimes(1);
  expect(liveCheck).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(50);
  await send();
  expect(liveCheck).toHaveBeenCalledTimes(2);
});

test('while a frame is still being checked, new ones are skipped', async () => {
  let finish: (models: never) => void = () => {}; // the models are a stand-in string
  jest.mocked(loadModels).mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)) as ReturnType<typeof loadModels>);
  await renderHook(() => useLiveFrames(() => {}));
  await send();
  jest.advanceTimersByTime(1000);
  const skipped = await send();
  expect(skipped.dispose).toHaveBeenCalledTimes(1);
  expect(liveCheck).not.toHaveBeenCalled();
  await act(async () => finish('models' as never));
  expect(liveCheck).toHaveBeenCalledTimes(1);
});

test('a planar (YUV) frame or one without CPU pixels is freed unchecked', async () => {
  await renderHook(() => useLiveFrames(() => {}));
  const planar = await send(fakeFrame({ isPlanar: true }));
  const gpuOnly = await send(fakeFrame({ hasPixelBuffer: false }));
  expect([planar.dispose.mock.calls.length, gpuOnly.dispose.mock.calls.length]).toEqual([1, 1]);
  expect(liveCheck).not.toHaveBeenCalled();
});

test('a frame it cannot turn into an image counts as no face, without running the checks', async () => {
  const samples: LiveSample[] = [];
  jest.mocked(uprightImage).mockReturnValueOnce(null);
  await renderHook(() => useLiveFrames((sample) => samples.push(sample)));
  await send();
  expect(liveCheck).not.toHaveBeenCalled();
  expect(samples[0].result).toEqual({ status: 'no-face' });
});

test('a failed check is logged and the next frame is still taken', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.mocked(liveCheck).mockImplementationOnce(() => {
    throw new Error('model failed');
  });
  await renderHook(() => useLiveFrames(() => {}));
  await send();
  expect(warn).toHaveBeenCalledWith('[live] frame check failed', 'Error: model failed');
  jest.advanceTimersByTime(200);
  await send();
  expect(liveCheck).toHaveBeenCalledTimes(2);
  warn.mockRestore();
});
