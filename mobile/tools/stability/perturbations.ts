// Capture-condition perturbations for the stability test (B10): each returns new pixels simulating
// the same face under different light, exposure, processing or framing. Pure pixel math, so the unit
// tests need no Skia. Definitions and strengths are the prototype's (lib/image/perturb-image-data.ts);
// jpeg-50 needs an encoder and lives in skiaImages.ts.

export type Pixels = { width: number; height: number; data: Uint8Array | Uint8ClampedArray }; // RGBA, row by row
type Gains = { r: number; g: number; b: number };

// Warm/cool light: per-channel gains in linear light (~4000K / ~3000K, and the mirror image).
export const WHITE_BALANCE_GAINS = {
  'warm-mild': { r: 1.06, g: 1, b: 0.94 },
  'warm-strong': { r: 1.12, g: 1, b: 0.88 },
  'cool-mild': { r: 0.94, g: 1, b: 1.06 },
  'cool-strong': { r: 0.88, g: 1, b: 1.12 },
} as const;

// ±0.5 EV, in linear light.
export const EXPOSURE_GAINS = { darker: 2 ** -0.5, brighter: 2 ** 0.5 } as const;

// Beauty-filter stand-in: box blur radius (px), then a small overall lift in linear light.
export const SMOOTH_BLUR_RADIUS_PX = 3;
export const SMOOTH_LIFT = 1.05;

export const HALF_RES_SCALE = 0.5;
export const CROP_FRACTION_PER_SIDE = 0.1;
export const JPEG_QUALITY = 50;

const srgbToLinear = (byte: number) => {
  const v = byte / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

const linearToSrgb = (linear: number) => {
  const v = Math.min(1, Math.max(0, linear));
  return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
};

// What a gain in linear light does to each sRGB byte, so the per-pixel loop is a table read. A
// clamped array rounds to the nearest byte on assignment.
function gainTable(gain: number): Uint8ClampedArray {
  const table = new Uint8ClampedArray(256);
  for (let byte = 0; byte < 256; byte += 1) table[byte] = linearToSrgb(srgbToLinear(byte) * gain);
  return table;
}

export function scaleLinear({ width, height, data }: Pixels, gains: Gains): Pixels {
  const [r, g, b] = [gainTable(gains.r), gainTable(gains.g), gainTable(gains.b)];
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    out[i] = r[data[i]];
    out[i + 1] = g[data[i + 1]];
    out[i + 2] = b[data[i + 2]];
    out[i + 3] = data[i + 3];
  }
  return { width, height, data: out };
}

// One channel of one row or column: `start` is its first byte, `step` the bytes to the next pixel.
// The window sums at most 2 × radius + 1 pixels; at the ends it just holds fewer.
function blurLine(source: Pixels['data'], out: Uint8ClampedArray, start: number, step: number, length: number, radius: number) {
  let sum = 0;
  let count = 0;
  for (let pos = 0; pos <= radius && pos < length; pos += 1) {
    sum += source[start + pos * step];
    count += 1;
  }
  for (let pos = 0; pos < length; pos += 1) {
    out[start + pos * step] = sum / count;
    const leaving = pos - radius;
    const entering = pos + radius + 1;
    if (leaving >= 0) {
      sum -= source[start + leaving * step];
      count -= 1;
    }
    if (entering < length) {
      sum += source[start + entering * step];
      count += 1;
    }
  }
}

function blurPass(source: Pixels['data'], lines: number, lineStep: number, length: number, step: number, radius: number) {
  const out = new Uint8ClampedArray(source.length);
  for (let i = 0; i < lines * 4; i += 1) {
    blurLine(source, out, Math.floor(i / 4) * lineStep + i % 4, step, length, radius);
  }
  return out;
}

// Separable box blur (each pass rounds to bytes, as the prototype's) over all four channels.
export function boxBlur({ width, height, data }: Pixels, radius: number): Pixels {
  const horizontal = blurPass(data, height, width * 4, width, 4, radius);
  return { width, height, data: blurPass(horizontal, width, 4, height, width * 4, radius) };
}

export function smoothSkin(pixels: Pixels): Pixels {
  return scaleLinear(boxBlur(pixels, SMOOTH_BLUR_RADIUS_PX), { r: SMOOTH_LIFT, g: SMOOTH_LIFT, b: SMOOTH_LIFT });
}

// Averages the source block [x0, x1) × [y0, y1) into `out` at `at`.
function averageBlock(
  { width, data }: Pixels,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  out: Uint8ClampedArray,
  at: number,
) {
  let [r, g, b, a] = [0, 0, 0, 0];
  for (let y = y0; y < y1; y += 1) {
    for (let i = 4 * (y * width + x0); i < 4 * (y * width + x1); i += 4) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      a += data[i + 3];
    }
  }
  const count = (y1 - y0) * (x1 - x0);
  out[at] = r / count;
  out[at + 1] = g / count;
  out[at + 2] = b / count;
  out[at + 3] = a / count;
}

// Box-filter downscale: each output pixel averages the source block it covers.
export function downscale(pixels: Pixels, scale = HALF_RES_SCALE): Pixels {
  const { width, height } = pixels;
  const outWidth = Math.max(1, Math.round(width * scale));
  const outHeight = Math.max(1, Math.round(height * scale));
  const out = new Uint8ClampedArray(outWidth * outHeight * 4);
  for (let at = 0; at < out.length; at += 4) {
    const x = (at / 4) % outWidth;
    const y = Math.floor(at / 4 / outWidth);
    const [x0, y0] = [Math.floor(x / scale), Math.floor(y / scale)];
    const x1 = Math.min(width, Math.max(x0 + 1, Math.floor((x + 1) / scale)));
    const y1 = Math.min(height, Math.max(y0 + 1, Math.floor((y + 1) / scale)));
    averageBlock(pixels, x0, x1, y0, y1, out, at);
  }
  return { width: outWidth, height: outHeight, data: out };
}

export function cropMargins({ width, height, data }: Pixels, fraction = CROP_FRACTION_PER_SIDE): Pixels {
  const left = Math.round(width * fraction);
  const top = Math.round(height * fraction);
  const outWidth = width - 2 * left;
  const outHeight = height - 2 * top;
  const out = new Uint8ClampedArray(outWidth * outHeight * 4);
  for (let y = 0; y < outHeight; y += 1) {
    const start = 4 * ((y + top) * width + left);
    out.set(data.subarray(start, start + 4 * outWidth), 4 * y * outWidth);
  }
  return { width: outWidth, height: outHeight, data: out };
}

const uniformGain = (gain: number): Gains => ({ r: gain, g: gain, b: gain });

// Every perturbation that is plain pixel math, by the prototype's id.
export const PIXEL_PERTURBATIONS = {
  'warm-mild': (p: Pixels) => scaleLinear(p, WHITE_BALANCE_GAINS['warm-mild']),
  'warm-strong': (p: Pixels) => scaleLinear(p, WHITE_BALANCE_GAINS['warm-strong']),
  'cool-mild': (p: Pixels) => scaleLinear(p, WHITE_BALANCE_GAINS['cool-mild']),
  'cool-strong': (p: Pixels) => scaleLinear(p, WHITE_BALANCE_GAINS['cool-strong']),
  darker: (p: Pixels) => scaleLinear(p, uniformGain(EXPOSURE_GAINS.darker)),
  brighter: (p: Pixels) => scaleLinear(p, uniformGain(EXPOSURE_GAINS.brighter)),
  smooth: smoothSkin,
  'half-res': (p: Pixels) => downscale(p),
  crop: (p: Pixels) => cropMargins(p),
} as const;

export type PixelPerturbationId = keyof typeof PIXEL_PERTURBATIONS;
export type PerturbationId = PixelPerturbationId | 'jpeg-50';

// The prototype's order, which the report keeps.
export const PERTURBATION_IDS: PerturbationId[] = [
  'warm-mild',
  'warm-strong',
  'cool-mild',
  'cool-strong',
  'darker',
  'brighter',
  'smooth',
  'jpeg-50',
  'half-res',
  'crop',
];
