// Worst colors (B21; prototype lib/model/worst-colors.ts, the user's definition of 2026-10-08): the best
// colors of the reading's opposite. Each axis flips and its strength inverts, x → −sign(x)·(1 − |x|),
// so a strong trait maps to a weak opposite and a mild one to a strong opposite: near-center readings
// get an opposite near the chart's edge (Soft Autumn → Cool Summer, Light Spring → Cool Winter). From
// the exact point, so the worst colors move with position like the best ones.
import type { ChartPoint } from '../pipeline/chart';
import type { VariantPalette } from '../pipeline/palettes';
import { classifySeason, variantRegions, type SeasonVariant } from '../pipeline/season';
import { shiftPalette } from './dynamicPalette';

// On the +1 edge the flip is −0, which `classifySeason` reads as the positive side: step just past the
// axis so the opposite really is opposite (user, Nov 7; the prototype stays on the same side).
const PAST_AXIS = 1e-4;
const flip = (value: number, fallbackSign: number) =>
  value === 1 ? -PAST_AXIS : -(Math.sign(value) || fallbackSign) * (1 - Math.abs(value));

export function worstPoint(point: ChartPoint, variant?: SeasonVariant): ChartPoint {
  // Exactly on an axis there's no side to flip from: the region center's side.
  const center = variant ? variantRegions()[variant].center : { warmCool: 1, lightDeep: 1 };
  const warmCool = flip(point.warmCool, Math.sign(center.warmCool) || 1);
  const lightDeep = flip(point.lightDeep, Math.sign(center.lightDeep) || 1);
  // Exactly on a diagonal (Soft Autumn's center → (0.71, 0.71)), lean to the warm/cool side: Soft
  // Autumn's opposite is Cool Summer, not Light Summer.
  const onDiagonal = Math.abs(Math.abs(warmCool) - Math.abs(lightDeep)) < 1e-6;
  return { warmCool: onDiagonal ? warmCool * (1 + 1e-4) : warmCool, lightDeep };
}

export function worstPalette(point: ChartPoint, variant?: SeasonVariant): { variant: SeasonVariant; point: ChartPoint; palette: VariantPalette } {
  const opposite = worstPoint(point, variant);
  const oppositeVariant = classifySeason(opposite).variant;
  return { variant: oppositeVariant, point: opposite, palette: shiftPalette(oppositeVariant, opposite) };
}
