/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Stage 3.1 with real Skia decoding (CanvasKit, the same Skia as on the phone). Test images are made
// here: Skia encodes them (it embeds the Display P3 profile itself), EXIF orientation is added by hand.
import { Skia, type SkImage } from '@shopify/react-native-skia';
import type { CanvasKit as CanvasKitType } from 'canvaskit-wasm';

import { decodePhoto, detectFormat } from '../decode';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

const canvasKit = () => (globalThis as unknown as { CanvasKit: CanvasKitType }).CanvasKit;

type Rgb = [number, number, number];

// Encodes a width × height image; `colorAt` gives each pixel's color in `colorSpace`.
function encode(
  width: number,
  height: number,
  colorAt: (x: number, y: number) => Rgb,
  options: { format?: 'jpeg' | 'png'; displayP3?: boolean } = {},
): Uint8Array {
  const ck = canvasKit();
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) pixels.set([...colorAt(x, y), 255], (y * width + x) * 4);
  }
  const image = ck.MakeImage(
    {
      width,
      height,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: options.displayP3 ? ck.ColorSpace.DISPLAY_P3 : ck.ColorSpace.SRGB,
    },
    pixels,
    width * 4,
  );
  const bytes = image?.encodeToBytes(options.format === 'png' ? ck.ImageFormat.PNG : ck.ImageFormat.JPEG, 100);
  if (!bytes) throw new Error('Could not encode the test image');
  return bytes;
}

// Inserts an EXIF block with only an orientation tag right after the JPEG start marker.
function withOrientation(jpeg: Uint8Array, orientation: number): Uint8Array {
  // "Exif\0\0", big-endian TIFF header, one IFD entry: tag 0x0112 (orientation), SHORT, count 1.
  const exif = [
    0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0,
    orientation, 0, 0, 0, 0, 0, 0,
  ];
  const segment = [0xff, 0xe1, 0, exif.length + 2, ...exif];
  return new Uint8Array([...jpeg.subarray(0, 2), ...segment, ...jpeg.subarray(2)]);
}

// sRGB pixel colors, read the way the pipeline reads them (drawn onto an sRGB surface).
function srgbPixels(image: SkImage): (x: number, y: number) => Rgb {
  const width = image.width();
  const height = image.height();
  const surface = Skia.Surface.Make(width, height);
  if (!surface) throw new Error('No surface');
  surface.getCanvas().drawImage(image, 0, 0);
  const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
    width,
    height,
    colorType: canvasKit().ColorType.RGBA_8888.value,
    alphaType: canvasKit().AlphaType.Unpremul.value,
  }) as Uint8Array;
  return (x, y) => {
    const i = (y * width + x) * 4;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  };
}

const expectClose = (actual: Rgb, expected: Rgb) =>
  actual.forEach((value, channel) => expect(Math.abs(value - expected[channel])).toBeLessThanOrEqual(1));

const decoded = (bytes: Uint8Array) => {
  const result = decodePhoto(bytes, { allowHeic: false });
  if (!result.ok) throw new Error(`Decode failed: ${result.reason}`);
  return result.image;
};

// ISO base media header: box size, 'ftyp', major brand, minor version, compatible brands.
const ftyp = (major: string, compatible: string[]) => {
  const text = `ftyp${major}\0\0\0\0${compatible.join('')}`;
  return new Uint8Array([0, 0, 0, text.length + 4, ...Array.from(text, (c) => c.charCodeAt(0))]);
};

describe('detectFormat', () => {
  test('recognizes JPEG and HEIC by their bytes', () => {
    expect(detectFormat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(detectFormat(ftyp('heic', ['mif1', 'heic']))).toBe('heic');
    expect(detectFormat(ftyp('mif1', ['mif1', 'heic']))).toBe('heic');
  });

  test('treats AVIF, PNG and empty files as other', () => {
    expect(detectFormat(ftyp('avif', ['mif1', 'miaf']))).toBe('other');
    expect(detectFormat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('other');
    expect(detectFormat(new Uint8Array())).toBe('other');
  });
});

describe('decodePhoto', () => {
  test('decodes a JPEG at its size', () => {
    const image = decoded(encode(8, 6, () => [200, 120, 100]));
    expect([image.width(), image.height()]).toEqual([8, 6]);
  });

  test('applies the EXIF orientation (6 = rotate 90° clockwise)', () => {
    // Stored 4×2: left half red, right half blue. Upright: 2×4, red on top.
    const jpeg = encode(4, 2, (x) => (x < 2 ? [255, 0, 0] : [0, 0, 255]));
    const image = decoded(withOrientation(jpeg, 6));
    expect([image.width(), image.height()]).toEqual([2, 4]);
    const pixel = srgbPixels(image);
    expectClose(pixel(0, 0), [254, 0, 0]);
    expectClose(pixel(1, 3), [0, 0, 254]);
  });

  test('converts Display P3 to sRGB, leaves untagged JPEGs as sRGB', () => {
    expectClose(srgbPixels(decoded(encode(8, 8, () => [200, 120, 100], { displayP3: true })))(4, 4), [214, 115, 96]);
    expectClose(srgbPixels(decoded(encode(8, 8, () => [200, 120, 100])))(4, 4), [201, 120, 101]);
  });

  test('refuses other formats, and HEIC unless allowed', () => {
    const png = encode(8, 8, () => [200, 120, 100], { format: 'png' });
    expect(decodePhoto(png, { allowHeic: true })).toEqual({ ok: false, reason: 'unsupported-format' });
    expect(decodePhoto(ftyp('avif', ['mif1']), { allowHeic: true })).toEqual({ ok: false, reason: 'unsupported-format' });
    expect(decodePhoto(ftyp('heic', ['heic']), { allowHeic: false })).toEqual({ ok: false, reason: 'unsupported-format' });
  });

  test('reports damaged files as unreadable', () => {
    expect(decodePhoto(new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), { allowHeic: false })).toEqual({
      ok: false,
      reason: 'unreadable',
    });
    expect(decodePhoto(ftyp('heic', ['heic']), { allowHeic: true })).toEqual({ ok: false, reason: 'unreadable' });
  });
});
