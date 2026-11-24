// Stage 3.1 (pipeline spec): photo bytes → upright image. Skia's decoder applies the EXIF
// orientation; colors are converted to sRGB (from the embedded ICC profile) when a stage draws the
// image onto an sRGB surface. Skia decodes HEIC on neither platform (Android: A6; iOS: A8), so callers
// refuse it and the iOS picker asks for JPEG (spec 3.1).
import { Skia, type SkImage } from '@shopify/react-native-skia';

export type PhotoFormat = 'jpeg' | 'heic' | 'other';

export type DecodeResult =
  | { ok: true; format: PhotoFormat; image: SkImage }
  | { ok: false; reason: 'unsupported-format' | 'unreadable' };

// HEIF brands for HEVC-coded images (ISO/IEC 23008-12). AVIF uses the same container but never
// lists these, so it counts as 'other'.
const HEIC_BRANDS = new Set(['heic', 'heix', 'heim', 'heis']);

const ascii = (bytes: Uint8Array, start: number) => String.fromCharCode(...bytes.subarray(start, start + 4));

// ISO base media file: box size (4 bytes), 'ftyp', major brand, minor version, compatible brands.
function hasHeicBrand(bytes: Uint8Array): boolean {
  if (bytes.length < 12 || ascii(bytes, 4) !== 'ftyp') return false;
  if (HEIC_BRANDS.has(ascii(bytes, 8))) return true;
  const boxSize = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  const end = Math.min(bytes.length, boxSize);
  for (let offset = 16; offset + 4 <= end; offset += 4) {
    if (HEIC_BRANDS.has(ascii(bytes, offset))) return true;
  }
  return false;
}

// Format from the file's first bytes, not its name or reported type.
export function detectFormat(bytes: Uint8Array): PhotoFormat {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  return hasHeicBrand(bytes) ? 'heic' : 'other';
}

export function decodePhoto(bytes: Uint8Array, options: { allowHeic: boolean }): DecodeResult {
  const format = detectFormat(bytes);
  if (format === 'other' || (format === 'heic' && !options.allowHeic)) {
    return { ok: false, reason: 'unsupported-format' };
  }
  const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(bytes));
  return image ? { ok: true, format, image } : { ok: false, reason: 'unreadable' };
}
