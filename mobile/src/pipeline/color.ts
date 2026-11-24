// sRGB → CIELAB (D65 white), as the prototype's lib/image/rgb-to-lab.ts. Channels are 0…1 sRGB values
// (for a byte, value / 255). Per-pixel loops over bytes use the lookup table below (spec section 2);
// the visibility stage converts only cell averages, so it uses rgbToLab directly.

export type Lab = { L: number; a: number; b: number; C: number; h: number }; // C = chroma, h = hue (0…360°)

// sRGB curve → linear light (CL-1).
export const srgbToLinear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

// The inverse: linear light 0…1 → sRGB channel 0…1.
export const linearToSrgb = (value: number) =>
  value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;

// Linear light for each byte value 0–255, computed once, so a per-pixel loop does a lookup instead
// of a power (TS-4).
export const SRGB_BYTE_TO_LINEAR = Float64Array.from({ length: 256 }, (_, value) => srgbToLinear(value / 255));

// Linear luminance (spec section 2) of the RGBA pixel at byte `offset`, 0–1.
export const linearLuminanceAt = (pixels: Uint8Array, offset: number) =>
  0.2126 * SRGB_BYTE_TO_LINEAR[pixels[offset]] +
  0.7152 * SRGB_BYTE_TO_LINEAR[pixels[offset + 1]] +
  0.0722 * SRGB_BYTE_TO_LINEAR[pixels[offset + 2]];

// CIE's cube root with a straight-line toe near black.
const labF = (t: number) => (t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29);

export function rgbToLab(r: number, g: number, b: number): Lab {
  const [rl, gl, bl] = [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
  // Linear RGB → XYZ, divided by the D65 white point.
  const fx = labF((0.4124564 * rl + 0.3575761 * gl + 0.1804375 * bl) / 0.95047);
  const fy = labF(0.2126729 * rl + 0.7151522 * gl + 0.072175 * bl);
  const fz = labF((0.0193339 * rl + 0.119192 * gl + 0.9503041 * bl) / 1.08883);
  const a = 500 * (fx - fy);
  const bStar = 200 * (fy - fz);
  const hue = (Math.atan2(bStar, a) * 180) / Math.PI;
  return { L: 116 * fy - 16, a, b: bStar, C: Math.hypot(a, bStar), h: hue < 0 ? hue + 360 : hue };
}
