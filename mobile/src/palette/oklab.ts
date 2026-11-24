// sRGB ⇄ OKLab / OKLCH (Björn Ottosson's reference matrices) for the palette colors (B21). Not the
// pipeline's CIELAB (pipeline/color.ts): OKLab is what the prototype's palette shifts, blends and
// distances use (lib/color/oklch.ts). Hex strings are 8-bit sRGB, '#RRGGBB'.

export type Rgb = [number, number, number];
export type Lch = { l: number; c: number; h: number }; // OKLCH: l 0–1, c ~0–0.37, h 0–360°
export type OkLab = [number, number, number]; // L, a, b

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function hexToRgb(hex: string): Rgb {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return [0, 0, 0];
  const value = parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function rgbToHex([r, g, b]: Rgb): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

const toLinear = (c: number) => {
  const n = c / 255;
  return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255;

export function rgbToOklch(rgb: Rgb): Lch {
  const [r, g, b] = rgb.map(toLinear);
  const lms = [
    Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b),
  ];
  const L = 0.2104542553 * lms[0] + 0.793617785 * lms[1] - 0.0040720468 * lms[2];
  const a = 1.9779984951 * lms[0] - 2.428592205 * lms[1] + 0.4505937099 * lms[2];
  const bb = 0.0259040371 * lms[0] + 0.7827717662 * lms[1] - 0.808675766 * lms[2];
  return fromOklab(L, a, bb);
}

// null when the color falls outside the sRGB gamut.
export function oklchToRgb(l: number, c: number, h: number): Rgb | null {
  const hr = (h * Math.PI) / 180;
  const a = c * Math.cos(hr);
  const b = c * Math.sin(hr);
  const lp = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mp = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const sp = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * lp - 3.3077115913 * mp + 0.2309699292 * sp,
    -1.2684380046 * lp + 2.6097574011 * mp - 0.3413193965 * sp,
    -0.0041960863 * lp - 0.7034186147 * mp + 1.707614701 * sp,
  ];
  const epsilon = 0.0005;
  if (linear.some((channel) => channel < -epsilon || channel > 1 + epsilon)) return null;
  return linear.map((channel) => fromLinear(clamp(channel, 0, 1))) as Rgb;
}

export const hexToLch = (hex: string): Lch => rgbToOklch(hexToRgb(hex));

export const toOklab = ({ l, c, h }: Lch): OkLab => {
  const rad = (h * Math.PI) / 180;
  return [l, c * Math.cos(rad), c * Math.sin(rad)];
};

export function fromOklab(l: number, a: number, b: number): Lch {
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  return { l, c: Math.hypot(a, b), h: h < 0 ? h + 360 : h };
}

export const labOf = (hex: string): OkLab => toOklab(hexToLch(hex));
export const labDistance = (x: OkLab, y: OkLab) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);

// Out-of-gamut colors keep their lightness and hue; chroma is pulled in until the color exists in sRGB.
export function toGamutHex({ l, c, h }: Lch): string {
  const lightness = clamp(l, 0, 1);
  for (let chroma = c; chroma >= 0; chroma -= 0.005) {
    const rgb = oklchToRgb(lightness, chroma, h);
    if (rgb) return rgbToHex(rgb);
  }
  return rgbToHex(oklchToRgb(lightness, 0, h) ?? [128, 128, 128]);
}

// Signed shortest way (degrees) from hue h to `pole`, in (−180, 180].
export const hueGap = (h: number, pole: number) => ((pole - h + 540) % 360) - 180;
