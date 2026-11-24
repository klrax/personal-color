import type { SkImage } from '@shopify/react-native-skia';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { clearCurrentPhoto, getCurrentPhoto } from '../src/photo/currentPhoto';
import { loadPhoto, pickPhoto } from '../src/photo/loadPhoto';

jest.mock('@expo-google-fonts/nunito-sans', () => ({ ...jest.requireActual('@expo-google-fonts/nunito-sans'), useFonts: () => [true, null] }));
jest.mock('../src/intro/SplashScene', () => ({ SplashScene: () => null }));
// expo-router's test setup swaps in Reanimated's mock, which needs Worklets' mock to load and has no
// useReducedMotion.
jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));
jest.requireMock<Record<string, unknown>>('react-native-reanimated').useReducedMotion = () => false;
jest.mock('../src/photo/loadPhoto', () => ({ pickPhoto: jest.fn(), loadPhoto: jest.fn() }));
jest.mock('@shopify/react-native-skia', () => ({ Canvas: () => null, Image: () => null }));
// Analyzing would start the pipeline: here it never finishes.
jest.mock('../src/photo/analyzeOnPhone', () => ({ analyzeOnPhone: () => new Promise(() => {}) }));
jest.mock('../src/photo/AnalyzingBlob', () => ({ AnalyzingBlob: () => null }));

const pick = pickPhoto as jest.Mock;
const load = loadPhoto as jest.Mock;
const image = { width: () => 3024, height: () => 4032, dispose: jest.fn() } as unknown as SkImage;
const app = './src/app';

beforeEach(() => jest.clearAllMocks());
afterEach(() => clearCurrentPhoto());

// Returns the router inside an object: renderRouter's getters sit on testing-library's render promise,
// and returning that promise from an async function would unwrap them away.
async function chooseOnUpload(pickResult: unknown, loadResult?: unknown) {
  pick.mockResolvedValueOnce(pickResult);
  if (loadResult instanceof Error) load.mockRejectedValueOnce(loadResult);
  else if (loadResult) load.mockResolvedValueOnce(loadResult);
  const router = renderRouter(app, { initialUrl: '/upload' });
  await router;
  await fireEvent.press(screen.getByText('Choose a photo'));
  return { router };
}

test('a decoded photo is stored with its kind and opens Analyzing', async () => {
  const { router } = await chooseOnUpload({ canceled: false, uri: 'file:///a.jpg', cameraPhoto: true }, { ok: true, format: 'jpeg', image });
  await waitFor(() => expect(router.getPathname()).toBe('/analyzing'));
  expect(load).toHaveBeenCalledWith('file:///a.jpg');
  expect(getCurrentPhoto()).toMatchObject({ image, source: 'upload', cameraPhoto: true });
  expect(screen.getByText('Analyzing your undertone')).toBeOnTheScreen();
});

test('a photo without a camera in its EXIF keeps the screenshot face-share line (B14)', async () => {
  const { router } = await chooseOnUpload({ canceled: false, uri: 'file:///saved.jpg', cameraPhoto: false }, { ok: true, format: 'jpeg', image });
  await waitFor(() => expect(router.getPathname()).toBe('/analyzing'));
  expect(getCurrentPhoto()?.cameraPhoto).toBe(false);
});

test('a refused format shows the camera-photo message and stays on Upload', async () => {
  const { router } = await chooseOnUpload({ canceled: false, uri: 'file:///shot.png' }, { ok: false, reason: 'unsupported-format' });
  expect(await screen.findByText('Please choose a photo taken with your camera.')).toBeOnTheScreen();
  expect(router.getPathname()).toBe('/upload');
  expect(getCurrentPhoto()).toBeNull();
});

test('an unreadable photo, or a failed file read, shows the could-not-open message', async () => {
  await chooseOnUpload({ canceled: false, uri: 'file:///bad.jpg' }, { ok: false, reason: 'unreadable' });
  expect(await screen.findByText("This photo couldn't be opened. Please choose another one.")).toBeOnTheScreen();
  await screen.unmount();
  await chooseOnUpload({ canceled: false, uri: 'file:///gone.jpg' }, new Error('file missing'));
  expect(await screen.findByText("This photo couldn't be opened. Please choose another one.")).toBeOnTheScreen();
});

test('a cancelled picker leaves Upload as it was', async () => {
  const { router } = await chooseOnUpload({ canceled: true });
  expect(load).not.toHaveBeenCalled();
  expect(router.getPathname()).toBe('/upload');
  expect(screen.getByText('Choose a photo')).toBeOnTheScreen();
});

test('Analyzing without a photo goes to Upload', async () => {
  const router = renderRouter(app, { initialUrl: '/analyzing' });
  await router;
  expect(router.getPathname()).toBe('/upload');
});
