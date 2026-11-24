// Reading pixels out of a decoded photo. Everything is drawn onto a CPU sRGB surface first, which is
// also what converts a Display P3 photo to sRGB (spec 3.1), so every stage sees sRGB bytes.
import {
  AlphaType,
  ColorType,
  FilterMode,
  MipmapMode,
  Skia,
  type SkCanvas,
  type SkImage,
} from '@shopify/react-native-skia';

export type Rect = { x: number; y: number; width: number; height: number };

// RGBA bytes (4 per pixel, row by row) of a width × height surface after `draw` paints onto it.
// The surface starts black, so anything `draw` leaves empty (letterbox bars, crop edges) is black.
export function renderPixels(width: number, height: number, draw: (canvas: SkCanvas) => void): Uint8Array {
  const surface = Skia.Surface.Make(width, height);
  if (!surface) throw new Error('Could not create a drawing surface');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('black'));
  draw(canvas);
  surface.flush();
  const snapshot = surface.makeImageSnapshot();
  const pixels = snapshot.readPixels(0, 0, {
    width,
    height,
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  // Freed at once rather than when the garbage collector gets to them: live checks (E2) render
  // several times a second, and CanvasKit on the Mac runs out of memory over ~300 photos (E3).
  snapshot.dispose();
  surface.dispose();
  if (!(pixels instanceof Uint8Array)) throw new Error('Could not read pixels');
  return pixels;
}

// Draws the whole image with its current canvas transform, smoothing when it is scaled or rotated.
export function drawSmooth(canvas: SkCanvas, image: SkImage): void {
  const full = Skia.XYWHRect(0, 0, image.width(), image.height());
  canvas.drawImageRectOptions(image, full, full, FilterMode.Linear, MipmapMode.Linear);
}

// sRGB pixels of `region` (image pixels), scaled by `scale`. Output size: region size × scale,
// rounded. scale 1 copies pixels 1:1 (no resampling); smaller scales shrink with mipmaps.
export function readRegion(image: SkImage, region: Rect, scale = 1): Uint8Array {
  return renderPixels(Math.round(region.width * scale), Math.round(region.height * scale), (canvas) => {
    canvas.scale(scale, scale);
    canvas.translate(-region.x, -region.y);
    if (scale === 1) canvas.drawImage(image, 0, 0);
    else drawSmooth(canvas, image);
  });
}
