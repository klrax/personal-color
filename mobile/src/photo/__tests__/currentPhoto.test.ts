import type { SkImage } from '@shopify/react-native-skia';
import { clearCurrentPhoto, getCurrentPhoto, setCurrentPhoto } from '../currentPhoto';

const fakeImage = () => ({ dispose: jest.fn() }) as unknown as SkImage & { dispose: jest.Mock };

afterEach(() => clearCurrentPhoto());

test('a new photo replaces the old one and frees its image', () => {
  const first = fakeImage();
  const second = fakeImage();
  setCurrentPhoto({ image: first, format: 'jpeg', source: 'upload', cameraPhoto: true });
  setCurrentPhoto({ image: second, format: 'jpeg', source: 'upload', cameraPhoto: true });
  expect(first.dispose).toHaveBeenCalledTimes(1);
  expect(second.dispose).not.toHaveBeenCalled();
  expect(getCurrentPhoto()?.image).toBe(second);
});

test('clearing frees the image', () => {
  const image = fakeImage();
  setCurrentPhoto({ image, format: 'jpeg', source: 'upload', cameraPhoto: true });
  clearCurrentPhoto();
  expect(image.dispose).toHaveBeenCalledTimes(1);
  expect(getCurrentPhoto()).toBeNull();
});
