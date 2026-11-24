import type { SkImage } from '@shopify/react-native-skia';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Linking } from 'react-native';
import { clearCurrentPhoto, getCurrentPhoto } from '../src/photo/currentPhoto';
import { loadCapturedPhoto } from '../src/photo/takePhoto';
import { pipelineConfig } from '../src/pipeline/config';

jest.mock('@expo-google-fonts/nunito-sans', () => ({ ...jest.requireActual('@expo-google-fonts/nunito-sans'), useFonts: () => [true, null] }));
jest.mock('../src/intro/SplashScene', () => ({ SplashScene: () => null }));
// expo-router's test setup swaps in Reanimated's mock, which needs Worklets' mock to load and has no
// useReducedMotion.
jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));
jest.requireMock<Record<string, unknown>>('react-native-reanimated').useReducedMotion = () => false;
jest.mock('@shopify/react-native-skia', () => ({ Canvas: () => null, Image: () => null }));
jest.mock('../src/photo/takePhoto', () => ({ loadCapturedPhoto: jest.fn() }));
// Analyzing would start the pipeline: here it never finishes.
jest.mock('../src/photo/analyzeOnPhone', () => ({ analyzeOnPhone: () => new Promise(() => {}) }));
jest.mock('../src/photo/AnalyzingBlob', () => ({ AnalyzingBlob: () => null }));
// Live frames (E1–E3): the test hands the screen its checks through the hook's callback.
const mockLive: { onSample: (sample: unknown) => void } = { onSample: () => {} };
jest.mock('../src/live/useLiveFrames', () => ({
  useLiveFrames: (onSample: (sample: unknown) => void) => {
    mockLive.onSample = onSample;
    return {};
  },
}));
// The camera screen tags each live result with the step it was checked on (D10); this file is the front step.
const liveSample = (result: unknown) => ({
  result: { status: 'front', check: result },
  ms: 40,
  frame: { width: 640, height: 480, bytesPerRow: 2560, pixelFormat: 'rgb-bgra-8-bit', orientation: 'right', mirrored: true },
});

// B25: the front photo is taken by itself once the live checks are clean (about three in a row) with
// enough unshaded eye white; the shutter button only shows after 4 s.
const ready = liveSample({ status: 'checked', hints: [], confidence: 100, unshadedEyeWhite: 30 });
const feedUntilShot = async () => {
  for (let i = 0; i < 4 && mockCamera.capturePhotoToFile.mock.calls.length === 0; i++) {
    await act(async () => {
      mockLive.onSample(ready);
    });
  }
};

// VisionCamera stand-in: the permission state and the photo output are set per test; the preview
// reports "started" when it mounts.
const mockCamera = {
  permission: { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() },
  capturePhotoToFile: jest.fn(),
};
jest.mock('react-native-vision-camera', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useCameraPermission: () => mockCamera.permission,
    useCameraDevice: () => ({ id: 'front' }),
    usePhotoOutput: () => ({ capturePhotoToFile: mockCamera.capturePhotoToFile }),
    useFrameOutput: () => ({}),
    Camera: ({ onStarted }: { onStarted: () => void }) => {
      useEffect(() => onStarted(), [onStarted]);
      return null;
    },
  };
});

const load = loadCapturedPhoto as jest.Mock;
const image = { width: () => 3024, height: () => 4032, dispose: jest.fn() } as unknown as SkImage;
const app = './src/app';

beforeEach(() => {
  jest.clearAllMocks();
  mockCamera.permission = { hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() };
});
afterEach(() => {
  (pipelineConfig.depthFactor as { enabled: boolean }).enabled = true;
  clearCurrentPhoto();
});

// D10: with the head-turn step on (the default) the shutter's photo is checked and the same screen goes on
// to the turns; those flows are in src/results/__tests__/HeadTurn.functional.test.tsx. With the step off
// the photo goes straight to Analyzing, which is what this checks.
test('a selfie is decoded, stored and opens Analyzing (head-turn step off)', async () => {
  (pipelineConfig.depthFactor as { enabled: boolean }).enabled = false;
  mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/selfie.jpg' });
  load.mockResolvedValueOnce({ ok: true, format: 'jpeg', image });
  const router = renderRouter(app, { initialUrl: '/camera' });
  await router;
  expect(screen.getByText('Fit your face in the outline · face the light')).toBeOnTheScreen();
  await feedUntilShot();
  await waitFor(() => expect(router.getPathname()).toBe('/analyzing'));
  expect(load).toHaveBeenCalledWith('/tmp/selfie.jpg');
  expect(getCurrentPhoto()).toEqual({ image, format: 'jpeg', source: 'camera', cameraPhoto: true, focal35: null });
});

test('a failed capture shows a message and keeps the camera open', async () => {
  mockCamera.capturePhotoToFile.mockRejectedValueOnce(new Error('busy'));
  const router = renderRouter(app, { initialUrl: '/camera' });
  await router;
  await feedUntilShot();
  expect(await screen.findByText("The photo couldn't be taken. Please try again.")).toBeOnTheScreen();
  expect(router.getPathname()).toBe('/camera');
  expect(getCurrentPhoto()).toBeNull();
});
test('live checks show as a message above the shutter: the hint once steady, then "looks good"', async () => {
  await renderRouter(app, { initialUrl: '/camera' });
  const side = liveSample({ status: 'checked', hints: ['side-light'], confidence: 88 });
  const ok = liveSample({ status: 'checked', hints: [], confidence: 100, unshadedEyeWhite: 30 });
  await act(async () => {
    mockLive.onSample(side);
    mockLive.onSample(side);
  });
  expect(screen.getByText('Light is coming from one side — turn to face it')).toBeOnTheScreen();
  await act(async () => {
    mockLive.onSample(ok);
    mockLive.onSample(ok);
  });
  expect(screen.getByText('Looks good — hold still')).toBeOnTheScreen();
});


test('first visit asks for the camera', async () => {
  mockCamera.permission = { hasPermission: false, canRequestPermission: true, requestPermission: jest.fn() };
  const router = renderRouter(app, { initialUrl: '/camera' });
  await router;
  expect(mockCamera.permission.requestPermission).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Starting camera…')).toBeOnTheScreen();
});

test('camera refused: settings or upload instead', async () => {
  mockCamera.permission = { hasPermission: false, canRequestPermission: false, requestPermission: jest.fn() };
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  const router = renderRouter(app, { initialUrl: '/camera' });
  await router;
  expect(screen.getByText('Camera access is off')).toBeOnTheScreen();
  await fireEvent.press(screen.getByText('Open settings'));
  expect(openSettings).toHaveBeenCalled();
  await act(() => fireEvent.press(screen.getByText('Upload a photo instead')));
  expect(router.getPathname()).toBe('/upload');
});
