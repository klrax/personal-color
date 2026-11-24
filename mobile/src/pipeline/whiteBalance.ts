// White balance (3.8) on the raw crop: one correction for both light sources, tint-only in linear
// light. The light's color comes from the eye whites (3.7) when they are usable, else from the crop's
// skin highlights. Each channel is scaled so the light becomes neutral at its own brightness, so the
// photo's color cast goes and its brightness stays. Prototype: apply-white-balance.ts (linear
// tint-only path) and estimate-illuminant-color.ts.
import { linearToSrgb, SRGB_BYTE_TO_LINEAR, srgbToLinear } from './color';
import { pipelineConfig } from './config';
import type { Image, Rgb } from './masks';

const settings = pipelineConfig.whiteBalance;

export type IlluminantSource = 'sclera' | 'skin-highlight';
export type NoHighlightReason = 'empty-image' | 'too-faint';

// The skin's highlights as a light reference, or why there is none (TS-1).
export type SkinHighlight = { hasHighlight: true; illuminant: Rgb } | { hasHighlight: false; reason: NoHighlightReason };

export type WhiteBalance =
  // A corrected copy of the crop, and the light's color it was corrected for (0–1 sRGB).
  | { applied: true; image: Image; source: IlluminantSource; illuminant: Rgb }
  // Nothing changed: no eye whites and no usable skin highlight. `image` is the input itself.
  | { applied: false; image: Image; source: 'skin-highlight'; reason: NoHighlightReason };

const maxChannelAt = (pixels: Uint8Array, offset: number) => Math.max(pixels[offset], pixels[offset + 1], pixels[offset + 2]);
const spreadAt = (pixels: Uint8Array, offset: number) =>
  maxChannelAt(pixels, offset) - Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2]);

// Each channel's gain in linear light: mean of the light's linear channels / this channel, capped at
// maxGain^2.2.
export function tintGains(illuminant: Rgb): number[] {
  const linear = [illuminant.r, illuminant.g, illuminant.b].map(srgbToLinear);
  const neutral = (linear[0] + linear[1] + linear[2]) / 3;
  const maxGain = settings.maxGain ** 2.2;
  return linear.map((value) => (value > 0 ? Math.min(maxGain, neutral / value) : 1));
}

// One color (0–1 sRGB) as the white balance would leave it: each channel's linear light × its gain,
// clipped at 1 (B12: the skin's color next to the white-balanced lips).
export function balanceColor(color: Rgb, illuminant: Rgb): Rgb {
  const gains = tintGains(illuminant);
  const [r, g, b] = [color.r, color.g, color.b].map((channel, i) =>
    linearToSrgb(Math.min(1, srgbToLinear(channel) * gains[i])),
  );
  return { r, g, b };
}

// One 256-entry table per channel: byte → byte after scaling that channel's linear light by its
// gain, clipped at 1.
export function tintTables(illuminant: Rgb): Uint8Array[] {
  return tintGains(illuminant).map((gain) =>
    Uint8Array.from({ length: 256 }, (_, level) =>
      Math.round(linearToSrgb(Math.min(1, SRGB_BYTE_TO_LINEAR[level] * gain)) * 255),
    ),
  );
}

function applyTables(image: Image, [red, green, blue]: Uint8Array[]): Image {
  const pixels = new Uint8Array(image.pixels);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    pixels[offset] = red[pixels[offset]];
    pixels[offset + 1] = green[pixels[offset + 1]];
    pixels[offset + 2] = blue[pixels[offset + 2]];
  }
  return { pixels, width: image.width, height: image.height };
}

// Counting from level 255 down: the level where the first `count` pixels end, and how many pixels of
// that level are among them.
function levelFromTop(histogram: Uint32Array, count: number): { level: number; taken: number } {
  let remaining = count;
  for (let level = 255; level > 0; level -= 1) {
    if (histogram[level] >= remaining) return { level, taken: remaining };
    remaining -= histogram[level];
  }
  return { level: 0, taken: remaining };
}

// The same from level 0 up.
function levelFromBottom(histogram: Uint32Array, count: number): { level: number; taken: number } {
  let remaining = count;
  for (let level = 0; level < 255; level += 1) {
    if (histogram[level] >= remaining) return { level, taken: remaining };
    remaining -= histogram[level];
  }
  return { level: 255, taken: remaining };
}

// The skin-highlight light: mean color of the least colorful 5% of the crop among its brightest 20%
// (by max channel). A shine reflects the light; bright but colorful pixels are the skin's own color.
// Not a real highlight when it is under minHighlightContrast levels brighter than the median pixel.
// Counted with histograms instead of sorts (~0.8 MP per crop); ties go to the earlier pixel, as the
// prototype's stable sorts did, so the same pixels are picked. Least colorful beat "closest to white"
// against the eye-white light on 19 golden photos (sprint 2 log, 2026-10-28).
export function skinHighlight(image: Image): SkinHighlight {
  const { pixels } = image;
  const count = image.width * image.height;
  if (count === 0) return { hasHighlight: false, reason: 'empty-image' };
  const brightness = new Uint32Array(256);
  for (let i = 0; i < count; i += 1) brightness[maxChannelAt(pixels, i * 4)] += 1;
  const medianMaxChannel = levelFromTop(brightness, Math.floor(count / 2) + 1).level;
  const highlightCount = Math.max(1, Math.round(count * settings.brightestPixelFraction));
  const poolCount = Math.min(count, Math.max(highlightCount, Math.round(highlightCount * settings.brightPoolMultiplier)));

  // Stage 1: the brightest poolCount pixels.
  const poolEdge = levelFromTop(brightness, poolCount);
  const inPool = new Uint8Array(count);
  const spread = new Uint32Array(256);
  let edgeTaken = 0;
  for (let i = 0; i < count; i += 1) {
    const max = maxChannelAt(pixels, i * 4);
    if (max < poolEdge.level || (max === poolEdge.level && edgeTaken >= poolEdge.taken)) continue;
    edgeTaken += max === poolEdge.level ? 1 : 0;
    inPool[i] = 1;
    spread[spreadAt(pixels, i * 4)] += 1;
  }

  // Stage 2: of those, the highlightCount least colorful. Pixels on the edge level are taken in the
  // pool's order (brightest first, then earliest).
  const highlightEdge = levelFromBottom(spread, highlightCount);
  const sum = { r: 0, g: 0, b: 0 };
  const add = (i: number) => {
    sum.r += pixels[i * 4];
    sum.g += pixels[i * 4 + 1];
    sum.b += pixels[i * 4 + 2];
  };
  const onEdge: number[] = [];
  for (let i = 0; i < count; i += 1) {
    if (!inPool[i]) continue;
    const pixelSpread = spreadAt(pixels, i * 4);
    if (pixelSpread < highlightEdge.level) add(i);
    else if (pixelSpread === highlightEdge.level) onEdge.push(i);
  }
  onEdge
    .sort((a, b) => maxChannelAt(pixels, b * 4) - maxChannelAt(pixels, a * 4) || a - b)
    .slice(0, highlightEdge.taken)
    .forEach(add);
  const scale = 255 * highlightCount;
  const illuminant = { r: sum.r / scale, g: sum.g / scale, b: sum.b / scale };
  const contrast = Math.max(illuminant.r, illuminant.g, illuminant.b) * 255 - medianMaxChannel;
  return contrast < settings.minHighlightContrast ? { hasHighlight: false, reason: 'too-faint' } : { hasHighlight: true, illuminant };
}

// `eyeWhite`: the eye-white color (3.7) when the eyes are open enough and `scleraUsable`, else null.
export function whiteBalance(image: Image, eyeWhite: Rgb | null): WhiteBalance {
  if (eyeWhite) return { applied: true, image: applyTables(image, tintTables(eyeWhite)), source: 'sclera', illuminant: eyeWhite };
  const highlight = skinHighlight(image);
  if (!highlight.hasHighlight) return { applied: false, image, source: 'skin-highlight', reason: highlight.reason };
  const { illuminant } = highlight;
  return { applied: true, image: applyTables(image, tintTables(illuminant)), source: 'skin-highlight', illuminant };
}
