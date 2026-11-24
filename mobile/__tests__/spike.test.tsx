import { Text as MockText } from 'react-native';
import { renderRouter, screen } from 'expo-router/testing-library';

// Own file: the spike route reads its flag when the route module loads, so it needs a fresh module
// registry. The real screen loads native modules, so it is replaced.
jest.mock('@expo-google-fonts/nunito-sans', () => ({ ...jest.requireActual('@expo-google-fonts/nunito-sans'), useFonts: () => [true, null] }));
jest.mock('../src/intro/SplashScene', () => ({ SplashScene: () => null }));
// expo-router's test setup swaps in Reanimated's mock, which needs Worklets' mock to load and has no
// useReducedMotion.
jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));
jest.requireMock<Record<string, unknown>>('react-native-reanimated').useReducedMotion = () => false;
jest.mock('../src/spike/SpikeScreen', () => ({ SpikeScreen: () => <MockText>Spike screen</MockText> }));

beforeAll(() => {
  process.env.EXPO_PUBLIC_SPIKE = '1';
});

afterAll(() => {
  delete process.env.EXPO_PUBLIC_SPIKE;
});

test('with the spike flag the app opens on the spike screen', async () => {
  const router = renderRouter('./src/app', { initialUrl: '/' });
  await router;
  expect(screen.getByText('Spike screen')).toBeOnTheScreen();
  expect(router.getPathname()).toBe('/spike');
});
