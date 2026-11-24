// Draws the try-on (D7) onto a canvas that already holds the face photo: lip colour, blush and
// eyeshadow, each multiplied onto the skin so its own texture shows through, with feathered edges.
// Prototype: applyMakeupOverlay in lib/image/apply-makeup-overlay.ts (canvas 2D → Skia: "multiply" →
// BlendMode.Multiply, filter blur(σ) → a blur mask filter of the same σ, an offscreen layer with
// "destination-out" cut-outs → saveLayer + BlendMode.DstOut).
import { BlendMode, BlurStyle, Skia, type SkCanvas } from '@shopify/react-native-skia';
import { convexHull, scaleFromCentroid } from '../pipeline/geometry';
import type { Point } from '../pipeline/landmarks';
import type { FaceFeatures } from '../saved/thumbnail';
import { BLUSH_SHAPE } from './blushShape';
import { eyeGeometry, eyeshadowBandPolygon, makeupAnchors } from './geometry';
import { eyeshadowBlend, MAKEUP_SHAPE } from './shape';
import type { MakeupStyle } from './style';

// A polygon filled at `alpha`, its edge blurred by featherRatio × its shorter side (so the softness
// scales with the region, whatever the photo's resolution).
function fillFeathered(canvas: SkCanvas, polygon: Point[], color: string, alpha: number, featherRatio: number, blendMode: BlendMode) {
  if (polygon.length < 3) return;
  const xs = polygon.map((p) => p.x);
  const ys = polygon.map((p) => p.y);
  const sigma = Math.max(1, Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * featherRatio);
  const builder = Skia.PathBuilder.Make().moveTo(polygon[0].x, polygon[0].y);
  for (const p of polygon.slice(1)) builder.lineTo(p.x, p.y);
  const path = builder.close().detach();
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setColor(Skia.Color(color));
  paint.setAlphaf(Math.max(0, Math.min(1, alpha)));
  paint.setBlendMode(blendMode);
  paint.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, sigma, true));
  canvas.drawPath(path, paint);
}

export function drawMakeup(canvas: SkCanvas, features: FaceFeatures, style: MakeupStyle) {
  const anchors = makeupAnchors(features, style);
  if (!anchors) return;
  const { interocularDistance: iod, faceCenterX } = anchors;
  const { lip, blush, eyeshadow } = MAKEUP_SHAPE;

  const lips = scaleFromCentroid(convexHull(features.lips), style.lipScale);
  fillFeathered(canvas, lips, style.lipColor, style.lipIntensity * lip.intensityScale, lip.featherRatio, BlendMode.Multiply);

  // The traced blush outline at each cheek, mirrored for the side.
  const sides: [Point, 1 | -1][] = [
    [anchors.blushLeft, anchors.leftDirection],
    [anchors.blushRight, anchors.rightDirection],
  ];
  for (const [anchor, direction] of sides) {
    const outline = BLUSH_SHAPE.map((p) => ({ x: anchor.x + p.x * iod * direction, y: anchor.y + p.y * iod }));
    fillFeathered(canvas, outline, style.blushColor, style.blushIntensity, blush.featherRatio, BlendMode.Multiply);
  }

  // Eyeshadow: the look between tight (dark shades) and feathered (light ones), on its own layer so the
  // eye opening can be erased from it before the layer is multiplied onto the photo.
  const t = eyeshadowBlend(style.eyeshadowColor);
  const mix = (a: number, b: number) => a + (b - a) * t;
  const { defined: dark, blended: light } = eyeshadow;
  const look = {
    upperCoverage: mix(dark.upperCoverage, light.upperCoverage),
    innerTaper: mix(dark.innerTaper, light.innerTaper),
    wing: mix(dark.wing, light.wing),
    lowerDepth: mix(dark.lowerDepth, light.lowerDepth),
    lowerFrom: mix(dark.lowerFrom, light.lowerFrom),
    featherRatio: mix(dark.featherRatio, light.featherRatio),
  };
  const intensity = Math.min(1, style.eyeshadowIntensity * mix(eyeshadow.definedIntensityScale, eyeshadow.blendedIntensityScale));
  const eyes = [
    { eye: features.leftEye, brow: features.leftEyebrow },
    { eye: features.rightEye, brow: features.rightEyebrow },
  ];
  const bands = eyes.flatMap((e) => {
    const geometry = eyeGeometry(e, faceCenterX);
    return geometry ? [eyeshadowBandPolygon(geometry, look)] : [];
  });
  const openings = eyes.filter((e) => e.eye.length >= 3).map((e) => scaleFromCentroid(convexHull(e.eye), eyeshadow.eyeCutoutExpand));
  const layer = Skia.Paint();
  layer.setBlendMode(BlendMode.Multiply);
  canvas.saveLayer(layer);
  for (const band of bands) fillFeathered(canvas, band, style.eyeshadowColor, intensity, look.featherRatio, BlendMode.SrcOver);
  for (const opening of openings) fillFeathered(canvas, opening, '#000000', 1, eyeshadow.cutoutFeatherRatio, BlendMode.DstOut);
  canvas.restore();
}
