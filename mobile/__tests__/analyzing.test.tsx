import type { SkImage } from '@shopify/react-native-skia';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import type { PhotoOutcome } from '../src/pipeline/assess';
import type { ConfidenceResult } from '../src/pipeline/confidence';
import { analyzeOnPhone } from '../src/photo/analyzeOnPhone';
import { clearCurrentPhoto, setCurrentPhoto } from '../src/photo/currentPhoto';
import { clearCurrentResult, getCurrentResult } from '../src/photo/currentResult';
import { pipelineConfig } from '../src/pipeline/config';
import { saveReading } from '../src/saved/savedResults';

jest.mock('@expo-google-fonts/nunito-sans', () => ({ ...jest.requireActual('@expo-google-fonts/nunito-sans'), useFonts: () => [true, null] }));
jest.mock('@shopify/react-native-skia', () => ({ Canvas: () => null, Image: () => null }));
jest.mock('../src/intro/SplashScene', () => ({ SplashScene: () => null }));
jest.mock('../src/photo/AnalyzingBlob', () => ({ AnalyzingBlob: () => null }));
jest.mock('../src/photo/analyzeOnPhone', () => ({ analyzeOnPhone: jest.fn() }));
jest.mock('../src/saved/savedResults', () => ({ ...jest.requireActual('../src/saved/savedResults'), saveReading: jest.fn() }));
// pipelineConfig is read-only to the compiler; a test flips the switch through this handle.
const depthFactor = pipelineConfig.depthFactor as { enabled: boolean };
// expo-router's test setup swaps in Reanimated's mock, which needs Worklets' mock to load and has no
// useReducedMotion.
// Results draws all three colour pages (and the try-on) at once: give the first render room on a busy Mac.
jest.setTimeout(20000);
jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));
jest.requireMock<Record<string, unknown>>('react-native-reanimated').useReducedMotion = () => false;

const analyze = analyzeOnPhone as jest.Mock;
const image = { width: () => 4, height: () => 3, dispose: () => {} } as unknown as SkImage;
const reading = { point: { warmCool: -0.2, lightDeep: 0.7 }, season: 'Spring', variant: 'Light Spring', subDescriptor: 'Light and warm', paragraph: 'Warm.', secondaryVariant: 'Warm Spring' };

beforeEach(() => {
  jest.clearAllMocks();
  setCurrentPhoto({ image, format: 'jpeg', source: 'upload', cameraPhoto: true });
});
afterEach(() => {
  depthFactor.enabled = true;
  clearCurrentPhoto();
  clearCurrentResult();
});

// Opens Analyzing and lets its analysis (mocked: a result, or an error) finish. The router comes
// back inside an object: its getters sit on testing-library's render promise.
async function analyzeWith(result: unknown) {
  if (result instanceof Error) analyze.mockRejectedValueOnce(result);
  else analyze.mockResolvedValueOnce(result);
  const router = renderRouter('./src/app', { initialUrl: '/analyzing' });
  await router;
  expect(screen.getByText('Analyzing your undertone')).toBeOnTheScreen();
  await act(async () => {
    jest.advanceTimersByTime(100);
  });
  return { router };
}

// D10: with the head-turn step on (the default), an accepted photo waits for it: nothing saved, no
// result. These two tests cover the saving path itself, which `depthFactor.enabled: false` still takes
// straight away (requirement 7); the step's own flows are in src/results/__tests__/HeadTurn.functional.test.tsx.
test('an accepted photo (head-turn step off): saved under its sub-season, kept, and Results opens', async () => {
  depthFactor.enabled = false;
  const outcome = { status: 'accepted', reading, confidence: 90, hints: [], notes: [] };
  const thumbnail = new Uint8Array([1]);
  const face = { jpeg: new Uint8Array([2]), width: 600, height: 720, features: {} };
  const savedFace = { uri: 'file:///face.jpg', width: 600, height: 720, features: {} };
  jest.mocked(saveReading).mockReturnValueOnce({ id: 's1', name: 'Light Spring', face: savedFace } as unknown as ReturnType<typeof saveReading>);
  const { router } = await analyzeWith({ outcome, ms: 1500, thumbnail, face });
  expect(analyze).toHaveBeenCalledWith(image, { cameraPhoto: true });
  expect(saveReading).toHaveBeenCalledWith(outcome, { thumbnail, face });
  expect(router.getPathname()).toBe('/results');
  expect(getCurrentResult()).toEqual({ ...outcome, ms: 1500, savedId: 's1', name: 'Light Spring', face: savedFace });
});

test('a reading that fails to save still opens Results, without a name (head-turn step off)', async () => {
  depthFactor.enabled = false;
  const outcome = { status: 'accepted', reading, confidence: 90, hints: [], notes: [] };
  jest.mocked(saveReading).mockImplementationOnce(() => {
    throw new Error('disk full');
  });
  const { router } = await analyzeWith({ outcome, ms: 1500, thumbnail: null, face: null });
  expect(router.getPathname()).toBe('/results');
  expect(getCurrentResult()).toEqual({ ...outcome, ms: 1500, face: null });
});

test.each([
  ['no-face', "We couldn't find a face in that photo — make sure your whole face is visible and well lit, then try again."],
  ['face-hidden', 'Too much of your face is hidden or turned away. Face the camera with your whole face in the frame, then try again.'],
])('rejected %s: its message and Try another photo', async (reason, message) => {
  const { router } = await analyzeWith({ outcome: { status: 'rejected', reason }, ms: 900 });
  expect(screen.getByText(message)).toBeOnTheScreen();
  expect(router.getPathname()).toBe('/analyzing');
  expect(getCurrentResult()).toBeNull();
});

test.each([
  ['upload', '/upload'],
  ['camera', '/camera'],
] as const)('Try another photo goes back to the %s', async (source, path) => {
  setCurrentPhoto({ image, format: 'jpeg', source, cameraPhoto: true });
  const { router } = await analyzeWith({ outcome: { status: 'rejected', reason: 'no-face' }, ms: 900 });
  await fireEvent.press(screen.getByText('Try another photo'));
  expect(router.getPathname()).toBe(path);
});

test('rejected for low confidence: the message lists what lowered it', async () => {
  const confidence = { confidence: 40, hints: ['low-light', 'blur'] } as unknown as ConfidenceResult;
  const outcome: PhotoOutcome = { status: 'rejected', reason: 'low-confidence', confidence };
  await analyzeWith({ outcome, ms: 900 });
  expect(
    screen.getByText(
      "We couldn't get a reliable reading from this photo. This photo is quite dark. Bright, natural light, like facing a window, gives the most reliable reading. This photo is a little blurry. Hold the phone still and let it focus on your face. Please retake it or upload another photo.",
    ),
  ).toBeOnTheScreen();
});

test('an error during the analysis: the could-not-analyze message', async () => {
  await analyzeWith(new Error('model failed'));
  expect(screen.getByText('Something went wrong analyzing this photo. Please try another one.')).toBeOnTheScreen();
});

test('Results without a reading goes to take-or-upload', async () => {
  const router = renderRouter('./src/app', { initialUrl: '/results' });
  await router;
  expect(router.getPathname()).toBe('/start');
});
