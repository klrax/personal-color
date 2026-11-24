import { fireEvent, render, screen } from '@testing-library/react-native';
import { HINT_MESSAGES } from '../../pipeline/confidence';
import { ReadingConfidence } from '../ReadingConfidence';

test('lists what lowered confidence, and offers a retake below 75', async () => {
  const onRetake = jest.fn();
  await render(<ReadingConfidence confidence={68.4} hints={['low-light', 'side-light']} notes={['teeth-visible']} onRetake={onRetake} />);
  expect(screen.getByText('68%')).toBeTruthy();
  expect(screen.getByText(HINT_MESSAGES['low-light'], { exact: false })).toBeTruthy();
  expect(screen.getByText(HINT_MESSAGES['side-light'], { exact: false })).toBeTruthy();
  expect(screen.getByText(HINT_MESSAGES['teeth-visible'])).toBeTruthy();
  expect(screen.queryByText(/Good photo/)).toBeNull();
  await fireEvent.press(screen.getByText('Retake to raise your confidence'));
  expect(onRetake).toHaveBeenCalledTimes(1);
});

test('a good photo: the good-photo note and no retake at 75 or more', async () => {
  await render(<ReadingConfidence confidence={75} hints={[]} notes={[]} onRetake={jest.fn()} />);
  expect(screen.getByText(/Good photo/)).toBeTruthy();
  expect(screen.queryByText('Retake to raise your confidence')).toBeNull();
});
