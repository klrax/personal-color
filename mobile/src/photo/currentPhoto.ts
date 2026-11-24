// The decoded photo of the reading in progress, handed from Upload (or Camera, D4) to Analyzing: an
// SkImage can't travel in a route's address. Replacing it frees the previous image.
import type { SkImage } from '@shopify/react-native-skia';
import type { PhotoKind } from '../pipeline/assess';
import type { PhotoFormat } from '../pipeline/decode';
import type { FrontShot, TurnView } from '../pipeline/headTurn';

// `source`: where it came from, so "Try another photo" goes back there (D11). `cameraPhoto` (B14):
// taken with a camera (always for the in-app camera; for an upload, by its EXIF) vs a screenshot.
export type CurrentPhoto = PhotoKind & { image: SkImage; format: PhotoFormat; source: 'camera' | 'upload'; focal35?: number | null; headTurn?: { front: FrontShot; turns: [TurnView, TurnView] } };

let current: CurrentPhoto | null = null;

export function setCurrentPhoto(photo: CurrentPhoto) {
  if (current && current.image !== photo.image) current.image.dispose();
  current = photo;
}

export function getCurrentPhoto(): CurrentPhoto | null {
  return current;
}

export function clearCurrentPhoto() {
  current?.image.dispose();
  current = null;
}
