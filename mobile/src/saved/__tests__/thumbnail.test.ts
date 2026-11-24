/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Real Skia (CanvasKit): the thumbnail is a JPEG 160 px wide, the crop's shape and colour kept.
import { AlphaType, ColorType, Skia } from '@shopify/react-native-skia';
import { pick } from '../../pipeline/contours';
import { facePhoto, faceThumbnail } from '../thumbnail';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

test('a 320 × 400 crop becomes a 160 × 200 JPEG of the same colour', () => {
  const pixels = new Uint8Array(320 * 400 * 4);
  for (let i = 0; i < pixels.length; i += 4) pixels.set([200, 120, 100, 255], i);
  const jpeg = faceThumbnail({ pixels, width: 320, height: 400 })!;
  expect([jpeg[0], jpeg[1]]).toEqual([0xff, 0xd8]); // JPEG start marker
  const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(jpeg))!;
  expect([image.width(), image.height()]).toEqual([160, 200]);
  const centre = image.readPixels(80, 100, { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul }) as Uint8Array;
  expect(Math.abs(centre[0] - 200)).toBeLessThan(6);
  expect(Math.abs(centre[1] - 120)).toBeLessThan(6);
  expect(Math.abs(centre[2] - 100)).toBeLessThan(6);
});

test('the face photo keeps the crop full size and the outlines of lips, eyes and brows', () => {
  const pixels = new Uint8Array(300 * 360 * 4).fill(180);
  const landmarks = Array.from({ length: 478 }, (_, i) => ({ x: i % 300, y: Math.floor(i / 2), z: 0 }));
  const photo = facePhoto({ pixels, width: 300, height: 360, landmarks })!;
  const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(photo.jpeg))!;
  expect([image.width(), image.height(), photo.width, photo.height]).toEqual([300, 360, 300, 360]);
  expect(photo.features.lips).toEqual(pick(landmarks, 'lips').map(({ x, y }) => ({ x, y })));
  expect(photo.features.leftEyebrow).toHaveLength(pick(landmarks, 'leftEyebrow').length);
  expect(Object.keys(photo.features).sort()).toEqual(['leftEye', 'leftEyebrow', 'lips', 'rightEye', 'rightEyebrow']);
});
