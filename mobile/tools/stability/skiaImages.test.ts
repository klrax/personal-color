/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Between Skia images and the perturbations' pixels (B10), with real Skia (CanvasKit), no photos.
import { ImageFormat, Skia } from '@shopify/react-native-skia';

import { PIXEL_PERTURBATIONS, type Pixels } from './perturbations';
import { imageFromPixels, perturbedImage, pixelsOf, recompressJpeg } from './skiaImages';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

// A smooth gradient with fine checker noise on top: JPEG keeps the first and loses the second.
function testImage(width: number, height: number, noise: number): Pixels {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    const [x, y] = [(i / 4) % width, Math.floor(i / 4 / width)];
    const checker = (x + y) % 2 === 0 ? noise : -noise;
    data[i] = 60 + 2 * x + checker;
    data[i + 1] = 90 + y + checker;
    data[i + 2] = 120 + x + checker;
    data[i + 3] = 255;
  }
  return { width, height, data };
}

function meanDifference(a: Pixels['data'], b: Pixels['data']): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

// The bytes the image holds; frees it.
function taken(image: ReturnType<typeof imageFromPixels>): Pixels {
  try {
    return pixelsOf(image);
  } finally {
    image.dispose();
  }
}

it('bytes survive pixels → image → pixels exactly', () => {
  const pixels = testImage(32, 24, 7);
  const back = taken(imageFromPixels(pixels));
  expect([back.width, back.height]).toEqual([32, 24]);
  expect([...back.data]).toEqual([...pixels.data]);
});

describe('jpeg-50', () => {
  it('keeps the size and the picture, and loses the fine detail', () => {
    const pixels = testImage(64, 48, 6);
    const back = taken(recompressJpeg(pixels, 50));
    expect([back.width, back.height]).toEqual([64, 48]);
    const flat = testImage(64, 48, 0);
    // Checker noise of ±6 gone: closer to the noiseless picture than to the input, and changed.
    expect(meanDifference(back.data, pixels.data)).toBeGreaterThan(2);
    expect(meanDifference(back.data, flat.data)).toBeLessThan(meanDifference(back.data, pixels.data));
    expect(meanDifference(back.data, flat.data)).toBeLessThan(4);
  });

  it('is really quality-dependent: quality 50 loses more than quality 95', () => {
    const pixels = testImage(64, 48, 6);
    const low = meanDifference(taken(recompressJpeg(pixels, 50)).data, pixels.data);
    const high = meanDifference(taken(recompressJpeg(pixels, 95)).data, pixels.data);
    expect(low).toBeGreaterThan(high);
  });

  it('is the encoder at quality 50', () => {
    const pixels = testImage(64, 48, 6);
    const source = imageFromPixels(pixels);
    const decoded = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(source.encodeToBytes(ImageFormat.JPEG, 50)))!;
    source.dispose();
    expect([...taken(perturbedImage('jpeg-50', pixels)).data]).toEqual([...taken(decoded).data]);
  });
});

it('every other id draws its pixel perturbation', () => {
  const pixels = testImage(20, 20, 3);
  const expected = PIXEL_PERTURBATIONS.crop(pixels);
  const back = taken(perturbedImage('crop', pixels));
  expect([back.width, back.height]).toEqual([expected.width, expected.height]);
  expect([...back.data]).toEqual([...expected.data]);
});
