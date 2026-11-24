// Eye whites (3.7) and iris color (3.10) on a face crop, both eyes. The caller runs them only when
// the eyes are open enough (3.6). Eye whites are read from the raw crop (they set the white
// balance); the iris from the white-balanced one (B5). Prototype: extract-sclera-region.ts,
// filter-sclera-pixels.ts, extract-iris-interior-region.ts, filter-iris-color-pixels.ts and
// perEyeWhiteBalanceDisagreement in process-bareface-photo.ts.
import { srgbToLinear } from './color';
import { pipelineConfig } from './config';
import { pick } from './contours';
import { convexHull, irisCircle, isInCircle, isPointInPolygon, scaleFromCentroid } from './geometry';
import type { Point } from './landmarks';
import {
  addSums,
  brightnessAt,
  circleBox,
  colorSum,
  dropPixels,
  maskedPixels,
  maskWhere,
  meanColor,
  polygonBox,
  saturationAt,
  type ColorSum,
  type Image,
  type Mask,
  type Rgb,
} from './masks';

export type ScleraReading = {
  color: Rgb | null; // both eyes; the light's color for white balance, null unless `usable`
  // The light's brightness for light/deep (3.12): brightest linear channel of the per-channel median
  // of the brighter half of the eye-white pixels (B22: the mean took in lid and lash pixels, so a 2%
  // landmark shift moved it 15–40%). null unless `usable`.
  brightness: number | null;
  pixelCount: number;
  visibleShare: number; // of the crop
  usable: boolean; // `scleraUsable`
  // How far apart the two eyes' light colors are, in (ln r/g, ln b/g); null unless each eye alone
  // is usable. Large = mixed light, or one eye white is contaminated.
  disagreement: number | null;
};

export type IrisReading = { color: Rgb | null; pixelCount: number; usable: boolean };

const shareOf = (sum: ColorSum, image: Image) => sum.count / (image.width * image.height);
const isUsable = (sum: ColorSum, image: Image) => shareOf(sum, image) >= pipelineConfig.regions.sclera.minVisibleShare;

// One eye's candidate eye white: inside the eye hull shrunk to 0.8, outside the iris circle grown
// to 1.1.
function scleraMask(image: Image, eye: readonly Point[], iris: readonly Point[]): Mask {
  const { eyeScale, irisScale } = pipelineConfig.regions.sclera;
  const opening = scaleFromCentroid(convexHull(eye), eyeScale);
  const irisCut = irisCircle(iris, irisScale);
  return maskWhere(image, polygonBox(opening), (p) => isPointInPolygon(p, opening) && !isInCircle(p, irisCut));
}

const median = (values: number[]) => [...values].sort((x, y) => x - y)[Math.floor(values.length / 2)];

// The light's color on the eye whites: per-channel median of the brighter half of both eyes'
// candidates (eye whites are the brightest part of the opening; lids, lashes and corners are
// darker). null for no candidates.
function lightCast(image: Image, masks: readonly Mask[]): Rgb | null {
  const colors = masks.flatMap((mask) => {
    const rgb = maskedPixels(image, mask);
    return Array.from({ length: rgb.length / 3 }, (_, i) => [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]]);
  });
  if (colors.length === 0) return null;
  const lightness = (color: number[]) => Math.max(...color) + Math.min(...color);
  const cut = median(colors.map(lightness));
  const bright = colors.filter((color) => lightness(color) >= cut);
  const [r, g, b] = [0, 1, 2].map((channel) => median(bright.map((color) => color[channel])) / 255);
  return { r, g, b };
}

// Saturation (0–1) after dividing out the light's color, brightness kept: eye whites under warm or
// cool light read neutral; the tear duct, lids and iris rim stay colorful.
function saturationUnder(light: Rgb): (pixels: Uint8Array, offset: number) => number {
  const mean = (light.r + light.g + light.b) / 3;
  const gains = [light.r, light.g, light.b].map((channel) => mean / Math.max(channel, 1 / 255));
  return (pixels, offset) => {
    const balanced = gains.map((gain, channel) => pixels[offset + channel] * gain);
    return (Math.max(...balanced) - Math.min(...balanced)) / 255;
  };
}

// The light's color without its brightness.
const chromaticity = (color: Rgb) => ({ redGreen: Math.log(color.r / color.g), blueGreen: Math.log(color.b / color.g) });

function eyeDisagreement(left: ColorSum, right: ColorSum, image: Image): number | null {
  const a = isUsable(left, image) ? meanColor(left) : null;
  const b = isUsable(right, image) ? meanColor(right) : null;
  // A channel at 0 has no logarithm (an all-black "eye white"); treated as no reading.
  if (!a || !b || Math.min(a.r, a.g, a.b, b.r, b.g, b.b) === 0) return null;
  const [ca, cb] = [chromaticity(a), chromaticity(b)];
  return Math.hypot(ca.redGreen - cb.redGreen, ca.blueGreen - cb.blueGreen);
}

// 3.7: how lit the eye whites are next to the face's skin: linear luminance of their color over the
// skin's. Eye whites in shadow (lids, light from above) are lit by light bounced off the skin and read
// its warmth (B9: IMG_8119 0.13, IMG_6285 0.20; golden photos ≤ 0.51 read the light too warm).
export function eyeWhiteToSkin(eyeWhite: Rgb, skin: Rgb): number {
  const luminance = (c: Rgb) => 0.2126 * srgbToLinear(c.r) + 0.7152 * srgbToLinear(c.g) + 0.0722 * srgbToLinear(c.b);
  return luminance(eyeWhite) / luminance(skin);
}

// Both eyes' candidate eye-white pixels, the too-colorful ones (tear duct, lashes, lids) dropped.
function scleraCandidates(image: Image, landmarks: readonly Point[]): Mask[] {
  const { maxSaturation, saturationRelativeToLight } = pipelineConfig.regions.sclera;
  const masks = [
    scleraMask(image, pick(landmarks, 'leftEye'), pick(landmarks, 'leftIris')),
    scleraMask(image, pick(landmarks, 'rightEye'), pick(landmarks, 'rightIris')),
  ];
  const light = saturationRelativeToLight ? lightCast(image, masks) : { r: 1, g: 1, b: 1 };
  const saturation = light ? saturationUnder(light) : saturationAt;
  masks.forEach((mask) => dropPixels(mask, image, (pixels, offset) => saturation(pixels, offset) > maxSaturation));
  return masks;
}

// B25: how much eye white is unshaded: candidates at least `fraction` as bright (brightest linear
// channel) as the eye whites' `percentile` brightness, per eye distance² × 10⁴, so a face's size in
// the image drops out. Lids shade more of a less open eye, which lowered the light reference by up to
// 17% between back-to-back selfies (user's iPhone, Nov 9); the camera waits for enough of it.
export function unshadedEyeWhite(image: Image, landmarks: readonly Point[]): number {
  const { fraction, percentile } = pipelineConfig.regions.sclera.unshaded;
  const values = scleraCandidates(image, landmarks).flatMap((mask) => {
    const rgb = maskedPixels(image, mask);
    return Array.from({ length: rgb.length / 3 }, (_, i) => Math.max(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]));
  });
  if (values.length === 0) return 0;
  const linear = values.map((byte) => srgbToLinear(byte / 255)).sort((a, b) => a - b);
  const top = linear[Math.min(linear.length - 1, Math.floor(linear.length * percentile))];
  const unshaded = linear.filter((value) => value >= fraction * top).length;
  const [a, b] = [landmarks[33], landmarks[263]];
  return (unshaded / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2)) * 1e4;
}

export function measureSclera(image: Image, landmarks: readonly Point[]): ScleraReading {
  const masks = scleraCandidates(image, landmarks);
  const [left, right] = masks.map((mask) => colorSum(image, mask));
  const both = addSums(left, right);
  const usable = isUsable(both, image);
  const bright = usable ? lightCast(image, masks) : null;
  return {
    color: usable ? meanColor(both) : null,
    brightness: bright && Math.max(srgbToLinear(bright.r), srgbToLinear(bright.g), srgbToLinear(bright.b)),
    pixelCount: both.count,
    visibleShare: shareOf(both, image),
    usable,
    disagreement: eyeDisagreement(left, right, image),
  };
}

// One iris: the ring between circle 0.4 (pupil) and 0.9 (dark iris edge), catchlight dropped.
function irisSum(image: Image, iris: readonly Point[]): ColorSum {
  const { innerScale, outerScale, maxBrightness } = pipelineConfig.regions.iris;
  const outer = irisCircle(iris, outerScale);
  const inner = irisCircle(iris, innerScale);
  const mask = maskWhere(image, circleBox(outer), (p) => isInCircle(p, outer) && !isInCircle(p, inner));
  dropPixels(mask, image, (pixels, offset) => brightnessAt(pixels, offset) > maxBrightness);
  return colorSum(image, mask);
}

export function measureIris(image: Image, landmarks: readonly Point[]): IrisReading {
  const both = addSums(irisSum(image, pick(landmarks, 'leftIris')), irisSum(image, pick(landmarks, 'rightIris')));
  return { color: meanColor(both), pixelCount: both.count, usable: both.count > 0 };
}
