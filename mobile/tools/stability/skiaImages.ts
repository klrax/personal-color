// Between Skia images and the perturbations' pixels (B10). Every image returned here is the caller's
// to dispose: CanvasKit's memory can't hold hundreds of full-size photos (as fill.test.ts).
import { AlphaType, ColorType, ImageFormat, Skia, type SkImage } from '@shopify/react-native-skia';

import { readRegion } from '../../src/pipeline/pixels';
import { JPEG_QUALITY, PIXEL_PERTURBATIONS, type PerturbationId, type Pixels } from './perturbations';

// The photo's upright sRGB bytes, as every pipeline stage sees them.
export function pixelsOf(image: SkImage): Pixels {
  const [width, height] = [image.width(), image.height()];
  return { width, height, data: readRegion(image, { x: 0, y: 0, width, height }) };
}

export function imageFromPixels({ width, height, data }: Pixels): SkImage {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const info = { width, height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul };
  const image = Skia.Image.MakeImage(info, Skia.Data.fromBytes(bytes), width * 4);
  if (!image) throw new Error(`Could not make a ${width} x ${height} image`);
  return image;
}

// Heavy recompression through Skia's JPEG encoder (the prototype used jimp; see the report's note).
export function recompressJpeg(pixels: Pixels, quality = JPEG_QUALITY): SkImage {
  const source = imageFromPixels(pixels);
  try {
    const encoded = source.encodeToBytes(ImageFormat.JPEG, quality);
    const decoded = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(encoded));
    if (!decoded) throw new Error('Could not decode the recompressed JPEG');
    return decoded;
  } finally {
    source.dispose();
  }
}

export const perturbedImage = (id: PerturbationId, pixels: Pixels): SkImage =>
  id === 'jpeg-50' ? recompressJpeg(pixels) : imageFromPixels(PIXEL_PERTURBATIONS[id](pixels));
