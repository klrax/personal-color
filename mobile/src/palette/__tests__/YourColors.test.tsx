import { fireEvent, render, screen } from '@testing-library/react-native';
import { VARIANT_PALETTES } from '../../pipeline/palettes';
import { variantRegions } from '../../pipeline/season';
import { dragOffset, isSideways, pageTurn } from '../SwipePager';
import { worstPalette } from '../worstColors';
import { YourColors } from '../YourColors';

// The grids size themselves from layout, which Jest doesn't run: lay them out by hand.
const layOutGrids = async () => {
  for (const grid of screen.getAllByTestId('palette-grid')) {
    await fireEvent(grid, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 340, height: 400 } } });
  }
};
const palette = VARIANT_PALETTES['Light Spring'];
// At the region's center the shifted palette is the stored one (dynamicPalette.test.ts).
const center = variantRegions()['Light Spring'].center;

test('Apparel opens first with the sub-season wardrobe', async () => {
  await render(<YourColors point={center} variant="Light Spring" />);
  await layOutGrids();
  expect(screen.getByRole('tab', { name: 'Apparel' })).toBeSelected();
  expect(screen.getByText('Wardrobe shades that suit your coloring.')).toBeOnTheScreen();
  expect(screen.getByText(palette.apparel[0].name)).toBeOnTheScreen();
  expect(screen.getByText(palette.apparel[19].name)).toBeOnTheScreen();
});

test('the tabs switch pages and the makeup sub-tabs switch shades', async () => {
  await render(<YourColors point={center} variant="Light Spring" />);
  await fireEvent.press(screen.getByRole('tab', { name: 'Jewelry' }));
  await layOutGrids();
  expect(screen.getByText('Metal and gem tones that complement your undertone.')).toBeOnTheScreen();
  expect(screen.getByText(palette.jewelry[0].name)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('tab', { name: 'Makeup' }));
  await layOutGrids();
  expect(screen.getAllByText(palette.lips[0].name).length).toBeGreaterThan(0);
  await fireEvent.press(screen.getByRole('tab', { name: 'Blush' }));
  await layOutGrids();
  expect(screen.getByRole('tab', { name: 'Blush' })).toBeSelected();
  expect(screen.getByText('Soft flush tones near your natural undertone.')).toBeOnTheScreen();
  expect(screen.getAllByText(palette.blush[0].name).length).toBeGreaterThan(0);
});

test('the Worst switch shows the opposite reading\'s colors, for the whole section (B21)', async () => {
  await render(<YourColors point={center} variant="Light Spring" />);
  const toggle = screen.getByRole('switch', { name: 'Show worst colors' });
  expect(toggle).not.toBeChecked();
  await fireEvent.press(toggle);
  await layOutGrids();
  const worst = worstPalette(center, 'Light Spring');
  expect(worst.variant).toBe('Cool Winter');
  expect(screen.getByRole('switch', { name: 'Show worst colors' })).toBeChecked();
  expect(screen.getByText('Colors that work against your coloring — they suit Cool Winter.')).toBeOnTheScreen();
  expect(screen.getByText(worst.palette.apparel[0].name)).toBeOnTheScreen();
  await fireEvent.press(toggle);
  expect(screen.getByText('Wardrobe shades that suit your coloring.')).toBeOnTheScreen();
});

test('swipes: clearly sideways drags turn the page, short or vertical ones scroll the screen', () => {
  expect(isSideways(60, 10)).toBe(true);
  expect(isSideways(60, 40)).toBe(false);
  expect(isSideways(8, 0)).toBe(false);
  expect(pageTurn(-60)).toBe(1);
  expect(pageTurn(60)).toBe(-1);
  expect(pageTurn(30)).toBe(0);
  // A quick flick turns the page even when short.
  expect(pageTurn(-20, -0.8)).toBe(1);
  expect(pageTurn(20, 0.1)).toBe(0);
  // The drag follows the finger, damped where there's no page to go to.
  expect(dragOffset(-100, true, true)).toBe(-100);
  expect(dragOffset(100, false, true)).toBeCloseTo(35);
  expect(dragOffset(-100, true, false)).toBeCloseTo(-35);
});
