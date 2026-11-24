// Golden test Part B (B9, spec section 8): the app's own chain with the on-device models against the
// prototype's exported values. It never fails; it warns when
// - a decision flips (reject, eyes open, eye whites usable, light source, …; B19: accept / reject,
//   season, variant, confidence by more than 10 points), or
// - a value's gap from the prototype grows past the committed baseline (baseline.json, this
//   comparison's first run, 2026-10-29) by more than the minimum for its value type (section 8).
// Today's gaps themselves (landmarks ~1.5% of the eye distance apart) are in the baseline, not warned
// about on every run.
import type { PhotoAnalysis } from '../../src/pipeline/analyze';
import { assessPhoto } from '../../src/pipeline/assess';
import type { ChartPoint } from '../../src/pipeline/chart';
import { classifySeason } from '../../src/pipeline/season';
import type { Rgb } from '../../src/pipeline/masks';

// Section 8 minimum per value type, the margin a gap may grow by before it warns.
const MIN = {
  px: 0.5, // landmark gap, photo pixels
  degrees: 0.5,
  lab: 0.5,
  channel: 0.005, // 0–1 color channel
  tint: 0.01, // ln r/g, ln b/g distance (≈ 2 × the channel minimum; tint-only white balance)
  share: 0.01, // 0–1 ratios and shares
  scale: 0.05, // lighting scales
  countShare: 0.02, // pixel counts, share of the prototype's
  warmCool: 0.002, // raw warm/cool (lip b − g), about 7% of the population spread
  chart: 0.15, // chart point, per axis (section 8)
  confidence: 1, // points (section 8; the separate > 10 points warning still applies)
} as const;

// Section 8: a confidence this far from the prototype's warns; a variant flip this close to another
// region is reported as a note, not a warning.
const CONFIDENCE_WARN = 10;
const VARIANT_NOTE_WITHIN = 0.1;

type GoldenRecord = {
  file: string;
  status?: string; // 'accepted' | 'rejected'
  reason?: string;
  detectedFaceCount: number;
  landmarks?: { keypoints: [number, number, number][] };
  headRoll: { rollDegrees: number };
  visibility: Record<string, number>;
  eyeWhites?: { eyesOpenEnough: boolean; tightRegion: { color: Rgb; pixelCount: number } | null };
  whiteBalance?: { illuminantSource: string; illuminantColor: Rgb };
  iris?: { usable: boolean; pixelCount: number };
  lips?: { coreLabL: number; coreLabC: number; rednessDelta: number; rawPixelCount: number };
  lightingCorrection?: { lipScale: number; irisScale: number; directIrisScale: number; light: { directionalShare: number } };
  quality?: { confidence?: number; measurements: Record<string, number | boolean | null> };
  scores?: {
    raw: { warmCool: number; lightDeep: number; pigment: number };
    chartPoint: { warmCool: number; lightDeep: number };
    season: string;
    variant: string;
  };
};

// `note`: reported, not warned about (a variant flip next to a region boundary).
export type Flip = { photo: string; value: string; app: unknown; prototype: unknown; note?: boolean };

// Whether a different variant lies within `distance` of the point (a ring of samples at that radius
// and half of it).
export function nearBoundary(point: ChartPoint, distance: number = VARIANT_NOTE_WITHIN): boolean {
  const own = classifySeason(point).variant;
  for (let n = 0; n < 72; n += 1) {
    const [radius, angle] = [n < 36 ? distance : distance / 2, ((n % 36) / 36) * 2 * Math.PI];
    const at = { warmCool: point.warmCool + radius * Math.cos(angle), lightDeep: point.lightDeep + radius * Math.sin(angle) };
    if (Math.abs(at.warmCool) <= 1 && Math.abs(at.lightDeep) <= 1 && classifySeason(at).variant !== own) return true;
  }
  return false;
}
// Gap from the prototype, per value, per photo (absolute, or relative for pixel counts).
export type Gaps = Record<string, Record<string, number>>;

const tint = ({ r, g, b }: Rgb) => [Math.log(r / g), Math.log(b / g)];
const tintGap = (a: Rgb, b: Rgb) => Math.hypot(tint(a)[0] - tint(b)[0], tint(a)[1] - tint(b)[1]);
const countGap = (app: number, prototype: number) => Math.abs(app - prototype) / Math.max(prototype, 1);
const VISIBILITY = ['overall', 'frontFacing', 'unobstructed', 'leftEye', 'rightEye', 'mouth'] as const;
const DETAIL = ['eyesClipped', 'lipsClipped', 'lipsCrushed', 'sharpness', 'noise'] as const;
const LIGHTING = ['sideLight', 'contrast', 'backlight'] as const;

// Each value's gap and its section 8 type. Pixel counts on the 600 px face crop are divided by the
// crop's area scale to compare with the prototype's full-resolution counts.
export function compare(app: PhotoAnalysis, golden: GoldenRecord): { flips: Omit<Flip, 'photo'>[]; gaps: Record<string, [number, keyof typeof MIN]> } {
  const flips: Omit<Flip, 'photo'>[] = [];
  const gaps: Record<string, [number, keyof typeof MIN]> = {};
  const flip = (value: string, a: unknown, p: unknown) => a !== p && flips.push({ value, app: a, prototype: p });
  const prototypeStatus = golden.reason === 'face-hidden' ? 'face-hidden' : 'analyzed';
  flip('status', app.status, prototypeStatus);
  if (app.status === 'no-face') return { flips, gaps };

  const keypoints = golden.landmarks?.keypoints;
  if (keypoints) {
    const sorted = app.landmarks.slice(0, 468).map((p, i) => Math.hypot(p.x - keypoints[i][0], p.y - keypoints[i][1])).sort((a, b) => a - b);
    gaps['landmarks.median'] = [sorted[Math.floor(sorted.length / 2)], 'px'];
    gaps['landmarks.p95'] = [sorted[Math.floor(sorted.length * 0.95)], 'px'];
  }
  flip('faceCount', app.faceCount, golden.detectedFaceCount);
  gaps.rollDegrees = [Math.abs(app.openness.rollDegrees - golden.headRoll.rollDegrees), 'degrees'];
  gaps['visibility.yawDegrees'] = [Math.abs(app.visibility.yawDegrees - golden.visibility.yawDegrees), 'degrees'];
  gaps['visibility.pitchDegrees'] = [Math.abs(app.visibility.pitchDegrees - golden.visibility.pitchDegrees), 'degrees'];
  gaps['visibility.highlightLightness'] = [Math.abs(app.visibility.highlightLightness - golden.visibility.highlightLightness), 'lab'];
  for (const key of VISIBILITY) gaps[`visibility.${key}`] = [Math.abs(app.visibility[key] - golden.visibility[key]), 'share'];
  if (app.status !== 'analyzed' || prototypeStatus !== 'analyzed') return { flips, gaps };

  const { eyeWhites, whiteBalance, iris, lips, lightingCorrection, quality } = golden as Required<GoldenRecord>;
  const m = quality.measurements;
  const area = app.crop.scale ** 2;
  flip('eyesOpenEnough', app.openness.eyesOpenEnough, eyeWhites.eyesOpenEnough);
  flip('lipsBlocked', app.lipsBlocked, m.lipsBlocked);
  flip('scleraUsable', app.sclera?.usable ?? false, m.scleraUsable);
  flip('illuminantSource', app.whiteBalance.source, whiteBalance.illuminantSource);
  flip('irisUsable', app.iris?.usable ?? false, iris.usable);
  // Lip makeup is left out: its line and lips changed on purpose (B11).
  flip('colorCast', app.flags.colorCast, typeof m.colorCastZ === 'number' && m.colorCastZ >= 3);
  gaps.scleraPixels = [countGap((app.sclera?.pixelCount ?? 0) / area, eyeWhites.tightRegion?.pixelCount ?? 0), 'countShare'];
  if (app.whiteBalance.applied && whiteBalance.illuminantSource === app.whiteBalance.source) {
    const prototypeLight = whiteBalance.illuminantColor;
    gaps.illuminantTint = [tintGap(app.whiteBalance.illuminant, prototypeLight), 'tint'];
  }
  gaps.lipL = [Math.abs((app.lips.lab?.L ?? 0) - lips.coreLabL), 'lab'];
  gaps.lipC = [Math.abs((app.lips.lab?.C ?? 0) - lips.coreLabC), 'lab'];
  gaps.lipRedness = [Math.abs(app.lips.redness - lips.rednessDelta), 'share'];
  gaps.lipPixels = [countGap(app.lips.pixelCount / area, lips.rawPixelCount), 'countShare'];
  gaps.irisPixels = [countGap((app.iris?.pixelCount ?? 0) / area, iris.pixelCount), 'countShare'];
  if (app.scores && golden.scores) {
    gaps.warmCool = [Math.abs(app.scores.warmCool - golden.scores.raw.warmCool), 'warmCool'];
    gaps.lightDeep = [Math.abs(app.scores.lightDeep - golden.scores.raw.lightDeep), 'scale'];
    gaps.pigment = [Math.abs(app.scores.pigment - golden.scores.raw.pigment), 'lab'];
  }
  if (app.reading && golden.scores) {
    flip('season', app.reading.season, golden.scores.season);
    if (app.reading.variant !== golden.scores.variant) {
      flips.push({ value: 'variant', app: app.reading.variant, prototype: golden.scores.variant, note: nearBoundary(app.reading.point) || undefined });
    }
    gaps['chartPoint.warmCool'] = [Math.abs(app.reading.point.warmCool - golden.scores.chartPoint.warmCool), 'chart'];
    gaps['chartPoint.lightDeep'] = [Math.abs(app.reading.point.lightDeep - golden.scores.chartPoint.lightDeep), 'chart'];
  }
  gaps.lipScale = [Math.abs(app.lightingCorrection.lipScale - lightingCorrection.lipScale), 'scale'];
  gaps.irisScale = [Math.abs(app.lightingCorrection.irisScale - lightingCorrection.irisScale), 'scale'];
  gaps.directIrisScale = [Math.abs(app.lightingCorrection.directIrisScale - lightingCorrection.directIrisScale), 'scale'];
  gaps.directionalShare = [Math.abs((app.lightingCorrection.light?.directionalShare ?? 0) - lightingCorrection.light.directionalShare), 'share'];
  for (const key of LIGHTING) gaps[key] = [Math.abs((app.lighting[key] ?? 0) - ((m[key] as number | null) ?? 0)), 'scale'];
  for (const key of DETAIL) gaps[key] = [Math.abs(app.detail[key] - (m[key] as number)), 'share'];
  gaps.landmarkShift = [Math.abs((app.landmarkShift ?? 0) - ((m.landmarkShift as number | null) ?? 0)), 'share'];
  // B20: the prototype's variants used its legacy white balance and absolute lip L*, so the gaps
  // start large; the baseline catches changes from here.
  if (app.stability) {
    gaps.stabilityWarmCool = [Math.abs(app.stability.warmCool - (m.stabilityWarmCool as number)), 'scale'];
    gaps.stabilityLightDeep = [Math.abs(app.stability.lightDeep - (m.stabilityLightDeep as number)), 'scale'];
  }
  // B19: the verdict and confidence the user would see.
  const outcome = assessPhoto(app);
  const verdict = outcome.status === 'accepted' ? 'accepted' : outcome.reason;
  flip('accept', verdict, golden.status === 'accepted' ? 'accepted' : golden.reason);
  const confidence = outcome.status === 'accepted' ? outcome.confidence : outcome.status === 'rejected' && outcome.reason === 'low-confidence' ? outcome.confidence.confidence : null;
  const prototypeConfidence = golden.quality?.confidence;
  if (confidence !== null && typeof prototypeConfidence === 'number') {
    gaps.confidence = [Math.abs(confidence - prototypeConfidence), 'confidence'];
    if (Math.abs(confidence - prototypeConfidence) > CONFIDENCE_WARN) flips.push({ value: 'confidence', app: confidence, prototype: prototypeConfidence });
  }
  return { flips, gaps };
}

// Gaps past the baseline by more than the minimum for their type. A value or photo without a
// baseline counts as new and warns, so the baseline gets updated deliberately.
export function growth(photo: string, gaps: Record<string, [number, keyof typeof MIN]>, baseline: Gaps) {
  return Object.entries(gaps).flatMap(([value, [gap, type]]) => {
    const before = baseline[value]?.[photo];
    return before === undefined || gap > before + MIN[type] ? [{ photo, value, gap, baseline: before ?? null, margin: MIN[type] }] : [];
  });
}
