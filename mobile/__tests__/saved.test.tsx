import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Alert } from 'react-native';
import { clearCurrentResult, getCurrentResult, setCurrentResult } from '../src/photo/currentResult';
import { deleteSaved, listSaved, renameSaved, type SavedResult } from '../src/saved/savedResults';

jest.mock('@expo-google-fonts/nunito-sans', () => ({ ...jest.requireActual('@expo-google-fonts/nunito-sans'), useFonts: () => [true, null] }));
jest.mock('@shopify/react-native-skia', () => ({ Canvas: () => null, Image: () => null }));
jest.mock('../src/intro/SplashScene', () => ({ SplashScene: () => null }));
jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));
jest.requireMock<Record<string, unknown>>('react-native-reanimated').useReducedMotion = () => false;
jest.mock('../src/saved/savedResults', () => ({
  ...jest.requireActual('../src/saved/savedResults'),
  listSaved: jest.fn(),
  deleteSaved: jest.fn(),
  renameSaved: jest.fn(),
}));

const entry = (id: string, name: string, variant: string, point: { warmCool: number; lightDeep: number }): SavedResult => ({
  schemaVersion: 1,
  pipelineVersion: '2026-11-01',
  id,
  name,
  savedAt: '2026-11-01T10:00:00.000Z',
  reading: { point, season: 'Spring', variant, secondaryVariant: 'Warm Spring', subDescriptor: 'Warm · Light · Soft', paragraph: 'Warm and luminous.' },
  confidence: 81,
  hints: [],
  notes: [],
  thumbnail: null,
} as unknown as SavedResult);
const mom = entry('a', 'Mom', 'Light Spring', { warmCool: -0.2, lightDeep: 0.7 });
const me = entry('b', 'Deep Autumn', 'Deep Autumn', { warmCool: -0.4, lightDeep: -0.6 });
const app = './src/app';

beforeEach(() => jest.clearAllMocks());
afterEach(() => clearCurrentResult());

test('Saved: nothing yet', async () => {
  jest.mocked(listSaved).mockReturnValue([]);
  await renderRouter(app, { initialUrl: '/saved' });
  expect(screen.getByText('Nothing saved yet')).toBeOnTheScreen();
});

test('Saved lists every reading on the chart and as cards; a card reopens it on Results', async () => {
  jest.mocked(listSaved).mockReturnValue([mom, me]);
  const router = renderRouter(app, { initialUrl: '/saved' });
  await router;
  expect(screen.getByText('2 saved results')).toBeOnTheScreen();
  expect(screen.getByLabelText("View Mom's result")).toBeOnTheScreen();
  expect(screen.getByLabelText("View Deep Autumn's result")).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText('Open Mom'));
  expect(router.getPathname()).toBe('/results');
  expect(getCurrentResult()).toMatchObject({ savedId: 'a', name: 'Mom', confidence: 81, reading: mom.reading });
});

test('deleting asks first, then removes it', async () => {
  jest.mocked(listSaved).mockReturnValueOnce([mom, me]).mockReturnValue([me]);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await renderRouter(app, { initialUrl: '/saved' });
  await fireEvent.press(screen.getByLabelText('Delete Mom'));
  expect(deleteSaved).not.toHaveBeenCalled();
  const buttons = alert.mock.calls[0][2]!;
  await act(async () => buttons.find((button) => button.text === 'Delete')!.onPress!());
  expect(deleteSaved).toHaveBeenCalledWith('a');
  expect(screen.queryByText('Mom')).toBeNull();
});

test('Results renames a saved reading', async () => {
  setCurrentResult({ status: 'accepted', reading: me.reading, confidence: 81, hints: [], notes: [], savedId: 'b', name: 'Deep Autumn' });
  await renderRouter(app, { initialUrl: '/results' });
  await fireEvent.changeText(screen.getByLabelText('Result name'), '  Me  ');
  await fireEvent.press(screen.getByText('Save name'));
  expect(renameSaved).toHaveBeenCalledWith('b', 'Me');
  expect(screen.getByText('Renamed to "Me".')).toBeOnTheScreen();
  expect(getCurrentResult()?.name).toBe('Me');
});

test('the intro opens the latest saved reading', async () => {
  jest.mocked(listSaved).mockReturnValue([me, mom]);
  const router = renderRouter(app, { initialUrl: '/' });
  await router;
  await fireEvent.press(screen.getByLabelText('Tap to play'));
  expect(router.getPathname()).toBe('/results');
  expect(getCurrentResult()?.savedId).toBe('b');
});

test('without saved readings the intro opens take-or-upload', async () => {
  jest.mocked(listSaved).mockReturnValue([]);
  const router = renderRouter(app, { initialUrl: '/' });
  await router;
  await fireEvent.press(screen.getByLabelText('Tap to play'));
  expect(router.getPathname()).toBe('/start');
});
