// E1: one live camera frame → an upright sRGB image for the photo pipeline's live checks (E2).
// Frames come as the camera streams them: BGRA (iOS) or RGBA (Android) rows, possibly wider than
// width × 4 (`bytesPerRow`), rotated (`orientation`) and unmirrored (`mirrored`); see VisionCamera's
// Frame.orientation / isMirrored. Turning them upright here is cheap at 480 px, unlike asking the
// camera to rotate every buffer.
import { AlphaType, ColorType, Skia, type SkImage } from '@shopify/react-native-skia';
import { pipelineConfig as config } from '../pipeline/config';
import { drawSmooth } from '../pipeline/pixels';

export type FrameOrientation = 'up' | 'right' | 'down' | 'left';

// What the frame worklet copies out of a VisionCamera Frame (which must be freed at once).
export type LiveFrame = {
  pixels: ArrayBuffer;
  width: number;
  height: number;
  bytesPerRow: number;
  pixelFormat: string; // 'rgb-bgra-8-bit' | 'rgb-rgba-8-bit'; anything else is skipped
  orientation: FrameOrientation;
  mirrored: boolean;
};

// Looked up per frame, not when the module loads: screens that only import this (route tests with a
// bare Skia stand-in) then don't need Skia's enums.
function colorTypeOf(pixelFormat: string): ColorType | undefined {
  const types: Record<string, ColorType> = { 'rgb-bgra-8-bit': ColorType.BGRA_8888, 'rgb-rgba-8-bit': ColorType.RGBA_8888 };
  return types[pixelFormat];
}

// Turn that makes the frame upright, in degrees clockwise. 'right' = the pixels must be turned 90°
// clockwise to be upright (confirmed on the iPhone, Nov 2: the opposite reading gave an upside-down
// face, which the landmark model can't find).
const UNDO_ROTATION: Record<FrameOrientation, number> = { up: 0, right: 90, down: 180, left: -90 };

// The frame upright and mirrored as the preview shows it, at most `frameWidth` wide; null for a pixel
// format it can't read.
export function uprightImage(frame: LiveFrame, frameWidth: number = config.live.frameWidth): SkImage | null {
  const colorType = colorTypeOf(frame.pixelFormat);
  if (colorType === undefined) return null;
  const info = { width: frame.width, height: frame.height, colorType, alphaType: AlphaType.Opaque };
  const source = Skia.Image.MakeImage(info, Skia.Data.fromBytes(new Uint8Array(frame.pixels)), frame.bytesPerRow);
  if (!source) return null;

  const sideways = frame.orientation === 'left' || frame.orientation === 'right';
  const uprightWidth = sideways ? frame.height : frame.width;
  const uprightHeight = sideways ? frame.width : frame.height;
  const scale = Math.min(1, frameWidth / uprightWidth);
  const width = Math.round(uprightWidth * scale);
  const height = Math.round(uprightHeight * scale);

  const surface = Skia.Surface.Make(width, height);
  if (!surface) return null;
  const canvas = surface.getCanvas();
  // Read bottom-up: centre the frame on the origin, scale, undo the rotation, mirror, move to the middle.
  canvas.translate(width / 2, height / 2);
  if (frame.mirrored) canvas.scale(-1, 1);
  canvas.rotate(UNDO_ROTATION[frame.orientation], 0, 0);
  canvas.scale(scale, scale);
  canvas.translate(-frame.width / 2, -frame.height / 2);
  drawSmooth(canvas, source);
  surface.flush();
  const upright = surface.makeImageSnapshot();
  // Freed at once: a few frames a second would otherwise wait for the garbage collector. The caller
  // frees the upright image when it's done (useLiveFrames).
  source.dispose();
  surface.dispose();
  return upright;
}
