/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// The picker call and the file read are mocked; decoding is real Skia (CanvasKit).
import type { CanvasKit as CanvasKitType } from 'canvaskit-wasm';
import * as ImagePicker from 'expo-image-picker';
import { exifNamesCamera, loadPhoto, pickPhoto } from '../loadPhoto';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));
const mockFiles = new Map<string, Uint8Array>();
jest.mock('expo-file-system', () => ({
  File: class {
    mockUri: string;
    constructor(mockUri: string) {
      this.mockUri = mockUri;
    }
    arrayBuffer() {
      const bytes = mockFiles.get(this.mockUri)!;
      return Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    }
  },
}));

const launch = ImagePicker.launchImageLibraryAsync as jest.Mock;

function encode(format: 'JPEG' | 'PNG', width = 6, height = 4): Uint8Array {
  const ck = (globalThis as unknown as { CanvasKit: CanvasKitType }).CanvasKit;
  const pixels = new Uint8Array(width * height * 4).fill(200);
  const image = ck.MakeImage(
    { width, height, alphaType: ck.AlphaType.Unpremul, colorType: ck.ColorType.RGBA_8888, colorSpace: ck.ColorSpace.SRGB },
    pixels,
    width * 4,
  )!;
  const bytes = image.encodeToBytes(ck.ImageFormat[format], 95)!;
  image.delete();
  return bytes;
}

test('the picker asks for the compatible representation at quality 1, with EXIF', async () => {
  launch.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///a.jpg' }] });
  expect(await pickPhoto()).toEqual({ canceled: false, uri: 'file:///a.jpg', cameraPhoto: false, focal35: null });
  expect(launch).toHaveBeenCalledWith({ mediaTypes: 'images', quality: 1, preferredAssetRepresentationMode: 'compatible', exif: true });
});

test('a picked photo with a camera maker in its EXIF is a camera photo (B14)', async () => {
  launch.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///b.jpg', exif: { '{TIFF}': { Make: 'Apple' } } }] });
  expect(await pickPhoto()).toEqual({ canceled: false, uri: 'file:///b.jpg', cameraPhoto: true, focal35: null });
});

test('the camera maker: iOS nests it under {TIFF}, Android has it at the top; blanks and screenshots are not cameras', () => {
  expect(exifNamesCamera({ '{TIFF}': { Make: 'Apple', Model: 'iPhone 15' } })).toBe(true);
  expect(exifNamesCamera({ Make: 'Xiaomi' })).toBe(true);
  expect(exifNamesCamera({ UserComment: 'Screenshot' })).toBe(false);
  expect(exifNamesCamera({ Make: '  ' })).toBe(false);
  expect(exifNamesCamera(null)).toBe(false);
  expect(exifNamesCamera(undefined)).toBe(false);
});

test('a cancelled picker returns canceled', async () => {
  launch.mockResolvedValueOnce({ canceled: true, assets: null });
  expect(await pickPhoto()).toEqual({ canceled: true });
});

test('a JPEG file decodes to its full size', async () => {
  mockFiles.set('file:///selfie.jpg', encode('JPEG'));
  const result = await loadPhoto('file:///selfie.jpg');
  expect(result.ok && [result.format, result.image.width(), result.image.height()]).toEqual(['jpeg', 6, 4]);
});

test('a PNG (screenshot) is refused', async () => {
  mockFiles.set('file:///shot.png', encode('PNG'));
  expect(await loadPhoto('file:///shot.png')).toEqual({ ok: false, reason: 'unsupported-format' });
});

test('HEIC that reaches the decoder is refused', async () => {
  const ftyp = new Uint8Array([0, 0, 0, 24, ...[...'ftypheic'].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, ...[...'mif1heic'].map((c) => c.charCodeAt(0))]);
  mockFiles.set('file:///raw.heic', ftyp);
  expect(await loadPhoto('file:///raw.heic')).toEqual({ ok: false, reason: 'unsupported-format' });
});
