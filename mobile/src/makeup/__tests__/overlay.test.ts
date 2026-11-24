/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// The try-on drawn with real Skia (CanvasKit) on a flat grey stand-in for the reference face: colour
// lands on the lips, cheeks and lids, multiplied (never lighter), and not on the eye openings or far
// from the face.
import { AlphaType, ColorType, Skia } from '@shopify/react-native-skia';
import { centroid } from '../../pipeline/geometry';
import type { FaceFeatures } from '../../saved/thumbnail';
import { makeupAnchors } from '../geometry';
import { drawMakeup } from '../overlay';
import { interpolateMakeupStyle } from '../style';
import reference from './fixtures/referenceFace.json';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

const face = reference.features as FaceFeatures;
const { width, height } = reference;
const GREY = 200;

function render(draw: boolean) {
  const surface = Skia.Surface.Make(width, height)!;
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color(`rgb(${GREY}, ${GREY}, ${GREY})`));
  if (draw) drawMakeup(canvas, face, { ...interpolateMakeupStyle({ warmCool: -0.5, lightDeep: 0.5 }), eyeshadowColor: '#8E4A5F' });
  surface.flush();
  return surface.makeImageSnapshot().readPixels(0, 0, { width, height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul }) as Uint8Array;
}

const at = (pixels: Uint8Array, p: { x: number; y: number }) => {
  const i = (Math.round(p.y) * width + Math.round(p.x)) * 4;
  return [pixels[i], pixels[i + 1], pixels[i + 2]];
};

test('colour on the lips, cheeks and lids; nothing lighter; eye openings and corners untouched', () => {
  const before = render(false);
  const after = render(true);
  const anchors = makeupAnchors(face, interpolateMakeupStyle({ warmCool: -0.5, lightDeep: 0.5 }))!;
  const changed = (p: { x: number; y: number }) => at(after, p).some((v, i) => Math.abs(v - at(before, p)[i]) > 6);
  expect(changed(anchors.lip)).toBe(true);
  expect(changed(anchors.blushLeft)).toBe(true);
  expect(changed(anchors.blushRight)).toBe(true);
  expect(changed(anchors.eyeshadowCenter)).toBe(true);
  // The eye opening is erased from the eyeshadow layer.
  expect(changed(centroid(face.leftEye))).toBe(false);
  expect(changed(centroid(face.rightEye))).toBe(false);
  expect(changed({ x: 2, y: 2 })).toBe(false);
  expect(changed({ x: width - 3, y: height - 3 })).toBe(false);
  // Multiplied: no pixel gets lighter than the grey.
  let lighter = 0;
  for (let i = 0; i < after.length; i += 4) if (after[i] > GREY + 1 || after[i + 1] > GREY + 1 || after[i + 2] > GREY + 1) lighter += 1;
  expect(lighter).toBe(0);
});
