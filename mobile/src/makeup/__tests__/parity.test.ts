// The try-on's port against the prototype (D7): the prototype's own functions were run on the same
// face (a public reference photo's outlines, fixtures/referenceFace.json) and their outputs recorded in
// fixtures/prototypeMakeup.json; the app's must match.
import type { FaceFeatures } from '../../saved/thumbnail';
import { eyeGeometry, eyeshadowBandPolygon, makeupAnchors } from '../geometry';
import { eyeshadowBlend } from '../shape';
import { interpolateMakeupStyle } from '../style';
import prototype from './fixtures/prototypeMakeup.json';
import reference from './fixtures/referenceFace.json';

const face = reference.features as FaceFeatures;
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 9);

test('style at seven chart points: every number and colour', () => {
  for (const { point, style } of prototype.styles) expect(interpolateMakeupStyle(point)).toEqual(style);
});

test('anchors (cheeks, eyeshadow dot, eye distance, sides) at the same points', () => {
  for (const { point, anchors } of prototype.anchors) {
    const app = makeupAnchors(face, interpolateMakeupStyle(point))!;
    for (const key of ['lip', 'blushLeft', 'blushRight', 'blushCenter', 'eyeshadowCenter'] as const) {
      close(app[key].x, anchors![key].x);
      close(app[key].y, anchors![key].y);
    }
    close(app.interocularDistance, anchors!.interocularDistance);
    expect([app.leftDirection, app.rightDirection]).toEqual([anchors!.leftDirection, anchors!.rightDirection]);
  }
});

test('eyeshadow bands for both eyes at the dark, middle and light looks', () => {
  const center = (side: 'left' | 'right') => face[`${side}Eye`].reduce((s, p) => s + p.x, 0) / face[`${side}Eye`].length;
  const faceCenterX = (center('left') + center('right')) / 2;
  for (const { side, look, geometry, band } of prototype.bands) {
    const eye = side as 'left' | 'right';
    const app = eyeGeometry({ eye: face[`${eye}Eye`], brow: face[`${eye}Eyebrow`] }, faceCenterX)!;
    expect(app.lidHeight.map((h) => Number(h.toFixed(9)))).toEqual(geometry!.lidHeight.map((h) => Number(h.toFixed(9))));
    const appBand = eyeshadowBandPolygon(app, look as Parameters<typeof eyeshadowBandPolygon>[1]);
    expect(appBand).toHaveLength(band!.length);
    appBand.forEach((p, i) => {
      close(p.x, band![i].x);
      close(p.y, band![i].y);
    });
  }
});

test('which eyeshadow look a shade gets, by its lightness', () => {
  for (const { color, t } of prototype.blends) close(eyeshadowBlend(color), t);
});
