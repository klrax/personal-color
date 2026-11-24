import { renderHook } from '@testing-library/react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { startBlinking } from '../src/intro/blink';
import { useBlink } from '../src/intro/SplashFace';

jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));
jest.mock('react-native-reanimated', () => ({ ...require('react-native-reanimated/mock'), useReducedMotion: jest.fn() }));
jest.mock('@shopify/react-native-skia', () => ({}));
jest.mock('../src/intro/blink', () => ({ startBlinking: jest.fn(() => ({ touched: jest.fn(), stop: jest.fn() })) }));

const reduceMotion = useReducedMotion as jest.Mock;
const blinking = startBlinking as jest.Mock;

beforeEach(() => jest.clearAllMocks());

test('the character blinks, and a touch restarts the wait', async () => {
  reduceMotion.mockReturnValue(false);
  const hook = await renderHook(({ touches }: { touches: number }) => useBlink(touches), { initialProps: { touches: 0 } });
  expect(blinking).toHaveBeenCalledTimes(1);
  const blinker = blinking.mock.results[0].value;
  await hook.rerender({ touches: 1 });
  expect(blinker.touched).toHaveBeenCalledTimes(1);
  await hook.unmount();
  expect(blinker.stop).toHaveBeenCalled();
});

test('with Reduce Motion the character never blinks', async () => {
  reduceMotion.mockReturnValue(true);
  await renderHook(() => useBlink(0));
  expect(blinking).not.toHaveBeenCalled();
});
