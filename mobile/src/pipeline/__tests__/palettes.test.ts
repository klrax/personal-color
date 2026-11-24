// The 12 static sub-season palettes (B8): complete and well-formed.
import { VARIANT_PALETTES } from '../palettes';

const CATEGORIES = ['apparel', 'jewelry', 'lips', 'blush', 'eyeshadow'] as const;

test('12 sub-seasons, each with every category in the prototype counts', () => {
  expect(Object.keys(VARIANT_PALETTES)).toHaveLength(12);
  for (const palette of Object.values(VARIANT_PALETTES)) {
    expect(palette.apparel).toHaveLength(20);
    expect(palette.lips).toHaveLength(8);
    expect(palette.blush).toHaveLength(4);
    expect(palette.eyeshadow).toHaveLength(20);
    expect(palette.jewelry.length).toBeGreaterThanOrEqual(2);
  }
});

test('every color has a name and a #RRGGBB hex', () => {
  const colors = Object.values(VARIANT_PALETTES).flatMap((palette) => CATEGORIES.flatMap((category) => palette[category]));
  expect(colors).toHaveLength(659); // 12 × (20 + 8 + 4 + 20) + 35 jewelry, as the prototype
  for (const color of colors) {
    expect(color.name.trim().length).toBeGreaterThan(0);
    expect(color.hex).toMatch(/^#[0-9A-F]{6}$/i);
  }
});
