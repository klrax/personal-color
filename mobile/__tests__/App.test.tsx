import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { setCurrentResult, type AcceptedResult } from '../src/photo/currentResult';

jest.mock('@expo-google-fonts/nunito-sans', () => ({ ...jest.requireActual('@expo-google-fonts/nunito-sans'), useFonts: () => [true, null] }));
jest.mock('@shopify/react-native-skia', () => ({ Canvas: () => null, Image: () => null }));
jest.mock('../src/intro/SplashScene', () => ({ SplashScene: () => null }));
// expo-router's test setup swaps in Reanimated's mock, which needs Worklets' mock to load and has no
// useReducedMotion.
jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));
jest.requireMock<Record<string, unknown>>('react-native-reanimated').useReducedMotion = () => false;

// renderRouter attaches its getters to testing-library's render promise (async in v14): await the
// render, then read the getters from the returned object itself (awaiting it unwraps them away).
const app = './src/app';

test('opens on the splash; a tap goes to take-or-upload with the first-time copy', async () => {
  const router = renderRouter(app, { initialUrl: '/' });
  await router;
  await fireEvent.press(screen.getByLabelText('Tap to play'));
  expect(router.getPathname()).toBe('/start');
  expect(screen.getByText('One photo, analyzed on your device')).toBeOnTheScreen();
});

test('take-or-upload: the buttons reach camera and upload', async () => {
  const camera = renderRouter(app, { initialUrl: '/start' });
  await camera;
  await fireEvent.press(screen.getByText('Take a selfie'));
  expect(camera.getPathname()).toBe('/camera');
  await screen.unmount();
  const upload = renderRouter(app, { initialUrl: '/start' });
  await upload;
  await fireEvent.press(screen.getByText('Upload from photos'));
  expect(upload.getPathname()).toBe('/upload');
});

test('Back on take-or-upload returns to the splash', async () => {
  const router = renderRouter(app, { initialUrl: '/' });
  await router;
  await fireEvent.press(screen.getByLabelText('Tap to play'));
  await fireEvent.press(screen.getByText('← Back'));
  expect(router.getPathname()).toBe('/');
});

test('Results shows the reading, in the tabs Results and Saved', async () => {
  const point = { warmCool: -0.2, lightDeep: 0.7 };
  const reading = { point, season: 'Spring', variant: 'Light Spring', subDescriptor: 'Light and warm', paragraph: 'Warm and luminous.', secondaryVariant: 'Warm Spring' };
  setCurrentResult({ status: 'accepted', reading, confidence: 87, hints: ['side-light'], notes: [], ms: 2400 } as unknown as AcceptedResult);
  const router = renderRouter(app, { initialUrl: '/results' });
  await router;
  expect(screen.getAllByText('Light Spring')[0]).toBeOnTheScreen();
  expect(screen.getAllByText('Warm Spring')[0]).toBeOnTheScreen();
  expect(screen.getByText('87%')).toBeOnTheScreen();
  expect(screen.getByText(/Light is coming from one side of your face\. Turn to face the light for an even reading\./)).toBeOnTheScreen();
  expect(screen.getByLabelText('Results')).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText('Saved'));
  expect(router.getPathname()).toBe('/saved');
});

test('the spike route redirects to the intro without its flag', async () => {
  const router = renderRouter(app, { initialUrl: '/spike' });
  await router;
  expect(screen.getByLabelText('Tap to play')).toBeOnTheScreen();
  expect(router.getPathname()).toBe('/');
});
