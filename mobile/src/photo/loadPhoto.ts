// Stage 3.1's input on the phone: a photo from the library, read and decoded. The picker asks iOS for
// the "compatible" representation, so HEIC photos arrive as JPEG (orientation and Display P3 profile
// kept, A8); anything that still isn't JPEG is refused by decodePhoto (spec 3.1).
// B14: the picker also returns EXIF, read only for the camera maker and focal length (nothing is kept).
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { decodePhoto, type DecodeResult } from '../pipeline/decode';

export type PickResult = { canceled: true } | { canceled: false; uri: string; cameraPhoto: boolean; focal35: number | null };

// A camera writes its maker (EXIF Make): iOS nests it under {TIFF}, Android has it at the top.
export function exifNamesCamera(exif: Record<string, unknown> | null | undefined): boolean {
  const tiff = exif?.['{TIFF}'] as Record<string, unknown> | undefined;
  const make = exif?.Make ?? tiff?.Make;
  return typeof make === 'string' && make.trim() !== '';
}

// D10: the 35 mm-equivalent focal length, for the depth fit. iOS nests it under {Exif}.
export function exifFocal35(exif: Record<string, unknown> | null | undefined): number | null {
  const nested = exif?.['{Exif}'] as Record<string, unknown> | undefined;
  const focal = Number(exif?.FocalLenIn35mmFilm ?? nested?.FocalLenIn35mmFilm);
  return focal > 0 ? focal : null;
}

export async function pickPhoto(): Promise<PickResult> {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: 'images',
    // quality 1 = least JPEG compression in iOS's HEIC → JPEG conversion.
    quality: 1,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    exif: true,
  });
  if (picked.canceled) return { canceled: true };
  const asset = picked.assets[0];
  return { canceled: false, uri: asset.uri, cameraPhoto: exifNamesCamera(asset.exif), focal35: exifFocal35(asset.exif) };
}

export async function loadPhoto(uri: string): Promise<DecodeResult> {
  const bytes = new Uint8Array(await new File(uri).arrayBuffer());
  return decodePhoto(bytes, { allowHeic: false });
}
