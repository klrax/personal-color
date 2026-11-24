// Pictures kept with a saved reading, from the analysis' face crop (3.4, raw colours, at most 600 px):
// the 160 px list thumbnail (D8) and the face photo the makeup try-on draws on (D7), with the feature
// outlines it needs in the photo's pixels. null if Skia can't make the JPEG; the reading is saved
// without that picture then.
import { AlphaType, ColorType, ImageFormat, Skia } from '@shopify/react-native-skia';
import { pick } from '../pipeline/contours';
import type { FaceCrop } from '../pipeline/faceCrop';
import type { Point } from '../pipeline/landmarks';

type Crop = Pick<FaceCrop, 'pixels' | 'width' | 'height'>;

// The crop at `width` px wide (never enlarged), as JPEG bytes.
function cropJpeg(crop: Crop, width: number, quality: number): Uint8Array | null {
  const image = Skia.Image.MakeImage(
    { width: crop.width, height: crop.height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul },
    Skia.Data.fromBytes(crop.pixels),
    crop.width * 4,
  );
  const scale = Math.min(1, width / crop.width);
  const surface = Skia.Surface.Make(Math.round(crop.width * scale), Math.max(1, Math.round(crop.height * scale)));
  if (!image || !surface) return null;
  const canvas = surface.getCanvas();
  canvas.scale(scale, scale);
  canvas.drawImage(image, 0, 0);
  surface.flush();
  const bytes = surface.makeImageSnapshot().encodeToBytes(ImageFormat.JPEG, quality);
  image.dispose();
  return bytes.length > 0 ? bytes : null;
}

export const faceThumbnail = (crop: Crop) => cropJpeg(crop, 160, 85);

// The outlines the try-on uses (the prototype's FacePhoto), in the face photo's pixels.
export type FaceFeatures = Record<'lips' | 'leftEye' | 'rightEye' | 'leftEyebrow' | 'rightEyebrow', Point[]>;
export type FacePhotoData = { jpeg: Uint8Array; width: number; height: number; features: FaceFeatures };

export function facePhoto(crop: Crop & Pick<FaceCrop, 'landmarks'>): FacePhotoData | null {
  const jpeg = cropJpeg(crop, crop.width, 90);
  if (!jpeg) return null;
  const outline = (name: keyof FaceFeatures) => pick(crop.landmarks, name).map(({ x, y }) => ({ x, y }));
  return {
    jpeg,
    width: crop.width,
    height: crop.height,
    features: {
      lips: outline('lips'),
      leftEye: outline('leftEye'),
      rightEye: outline('rightEye'),
      leftEyebrow: outline('leftEyebrow'),
      rightEyebrow: outline('rightEyebrow'),
    },
  };
}
