import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { makeupAnchors } from '../../makeup/geometry';
import { interpolateMakeupStyle } from '../../makeup/style';
import { centroid } from '../../pipeline/geometry';
import { VARIANT_PALETTES } from '../../pipeline/palettes';
import type { FaceFeatures } from '../../saved/thumbnail';
import reference from '../../makeup/__tests__/fixtures/referenceFace.json';
import { dotLayout, MakeupPreview } from '../MakeupPreview';
import type { MakeupPart } from '../MakeupShades';

// Skia draws natively; here the photo "loads" and the picture is a stand-in. What's checked is
// what the user can tap and read.
jest.mock('@shopify/react-native-skia', () => ({
  Canvas: () => null,
  Picture: () => null,
  useImage: () => ({}),
  createPicture: () => ({}),
}));
jest.mock('../../makeup/overlay', () => ({ drawMakeup: jest.fn() }));

const features = reference.features as FaceFeatures;
const face = { uri: 'file:///face.jpg', width: reference.width, height: reference.height, features };
const palette = VARIANT_PALETTES['Deep Winter'];
const point = { warmCool: 0.3, lightDeep: -0.9 };

test('dots sit beside the face on the blush side, level with their feature, inside the photo', () => {
  const anchors = makeupAnchors(features, interpolateMakeupStyle(point))!;
  const layout = dotLayout(features, anchors, reference.width);
  const faceCenterX = (centroid(features.leftEye).x + centroid(features.rightEye).x) / 2;
  const side = Math.sign(anchors.blushCenter.x - faceCenterX);
  for (const { target, dot } of Object.values(layout)) {
    expect(dot.y).toBe(target.y);
    expect(Math.sign(dot.x - faceCenterX)).toBe(side);
    expect(side * (dot.x - target.x)).toBeGreaterThan(0);
    expect(dot.x).toBeGreaterThanOrEqual(0.07 * reference.width - 1e-9);
    expect(dot.x).toBeLessThanOrEqual(0.93 * reference.width + 1e-9);
  }
});

// The section keeps the sub-tab; this stands in for it.
function Harness() {
  const [part, setPart] = useState<MakeupPart>('lips');
  return <MakeupPreview face={face} onPart={setPart} palette={palette} part={part} point={point} />;
}

const LAYOUT = { nativeEvent: { layout: { x: 0, y: 0, width: 340, height: 400 } } };

test('trying a shade, resetting it, the dots opening their part, and Show original', async () => {
  await render(<Harness />);
  // Lay out the photo box and the shade grid.
  await fireEvent(screen.getByTestId('makeup-preview'), 'layout', LAYOUT);
  for (const grid of screen.getAllByTestId('palette-grid')) await fireEvent(grid, 'layout', LAYOUT);
  const lipDot = () => screen.getByLabelText('Lips colors');
  expect(lipDot()).toHaveStyle({ backgroundColor: palette.lips[0].hex });
  await fireEvent.press(screen.getByLabelText(`Try ${palette.lips[6].name} on your photo`));
  expect(lipDot()).toHaveStyle({ backgroundColor: palette.lips[6].hex });
  expect(screen.getByLabelText(`Try ${palette.lips[6].name} on your photo`)).toBeSelected();
  await fireEvent.press(screen.getByText('Reset to the first shade'));
  expect(lipDot()).toHaveStyle({ backgroundColor: palette.lips[0].hex });
  await fireEvent.press(screen.getByLabelText('Eyeshadow colors'));
  expect(screen.getByRole('tab', { name: 'Eyeshadow' })).toBeSelected();
  await fireEvent.press(screen.getByText('Show original'));
  expect(screen.getByText('Show with color')).toBeOnTheScreen();
  expect(screen.queryByLabelText('Lips colors')).toBeNull();
});
