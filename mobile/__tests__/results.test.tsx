import { render, screen } from '@testing-library/react-native';
import Results from '../src/app/(results)/results';
import { chartPoint } from '../src/pipeline/chart';
import { classifySeason, secondaryVariant } from '../src/pipeline/season';
import { getCurrentResult, type AcceptedResult } from '../src/photo/currentResult';

jest.mock('expo-router', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn() },
    Redirect: ({ href }: { href: string }) => <Text>{`redirect ${href}`}</Text>,
    // A screen in focus: the callback runs after render, its cleanup when the screen goes away.
    useFocusEffect: (callback: () => void | (() => void)) => useEffect(callback, [callback]),
  };
});
jest.mock('@shopify/react-native-skia', () => ({ Canvas: () => null, Picture: () => null, useImage: () => null, createPicture: () => null }));
jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));
jest.mock('../src/photo/currentResult', () => ({ getCurrentResult: jest.fn() }));

const point = chartPoint({ warmCool: 0.01, lightDeep: 1.2, lightDeepWithoutLipScale: 1.2, pigment: 30 });
const result: AcceptedResult = {
  status: 'accepted',
  reading: { point, ...classifySeason(point), secondaryVariant: secondaryVariant(point) },
  confidence: 82,
  hints: [],
  notes: [],
  ms: 2200,
};

test('shows the reading: variant, primary and secondary pills, the chart and its "You" dot', async () => {
  jest.mocked(getCurrentResult).mockReturnValue(result);
  await render(<Results />);
  expect(result.reading.variant).toBe('Light Spring');
  expect(screen.getAllByText('Light Spring').length).toBeGreaterThanOrEqual(2); // title, pill, region pill
  expect(screen.getAllByText(result.reading.secondaryVariant).length).toBeGreaterThanOrEqual(1);
  expect(screen.getByLabelText(`Season chart: Light Spring, close to ${result.reading.secondaryVariant}`)).toBeTruthy();
  expect(screen.getByText('You')).toBeTruthy();
  expect(screen.getByText('82%')).toBeTruthy();
  expect(screen.getByText(/Two independent traits placed you here/)).toBeTruthy();
  expect(screen.getByText('Your colors')).toBeTruthy();
  expect(screen.getByText('See your colors')).toBeTruthy();
});

test('without a reading it goes back to the start', async () => {
  jest.mocked(getCurrentResult).mockReturnValue(null);
  await render(<Results />);
  expect(screen.getByText('redirect /start')).toBeTruthy();
});
