// B21 functional: the "Your colors" section the way a user meets it. Real palette and season logic,
// real try-on component; only Skia's native drawing is stood in (as MakeupPreview.test.tsx does). The
// checks read what's on the screen: names, tile colors, the caption, the switch.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import reference from '../../makeup/__tests__/fixtures/referenceFace.json';
import type { ChartPoint } from '../../pipeline/chart';
import { VARIANT_PALETTES, type PaletteColor } from '../../pipeline/palettes';
import { classifySeason, secondaryVariant, variantRegions, type SeasonVariant } from '../../pipeline/season';
import type { FaceFeatures } from '../../saved/thumbnail';
import { offsetFromCenter, shiftColor } from '../dynamicPalette';
import { MakeupPreview } from '../MakeupPreview';
import { labDistance, labOf } from '../oklab';
import { SHIFT_RATES, VISIBILITY_GAIN } from '../shiftCalibration';
import { YourColors } from '../YourColors';

// A whole-screen walk takes about a second alone, far longer with every suite running in parallel.
jest.setTimeout(30000);

jest.mock('@shopify/react-native-skia', () => ({
  Canvas: () => null,
  Picture: () => null,
  useImage: () => ({}),
  createPicture: () => ({}),
}));
jest.mock('../../makeup/overlay', () => ({ drawMakeup: jest.fn() }));

const VARIANTS = Object.keys(VARIANT_PALETTES) as SeasonVariant[];
const HEX = /^#[0-9A-F]{6}$/;

// Answer key: the prototype's worstPalette (lib/model/worst-colors.ts), run by script at each region
// center of this app; the sub-season it names.
const WORST_AT_CENTER: Record<SeasonVariant, SeasonVariant> = {
  'Light Spring': 'Cool Winter',
  'Warm Spring': 'Deep Winter',
  'Bright Spring': 'Cool Winter',
  'Light Summer': 'Warm Autumn',
  'Cool Summer': 'Deep Autumn',
  'Soft Summer': 'Warm Autumn',
  'Warm Autumn': 'Light Summer',
  'Deep Autumn': 'Cool Summer',
  'Soft Autumn': 'Cool Summer',
  'Cool Winter': 'Light Spring',
  'Deep Winter': 'Warm Spring',
  'Bright Winter': 'Warm Spring',
};

// The prototype's apparel for the worst colors at each center (by script), slots 0, 7, 13, 19.
const PROTOTYPE_WORST_APPAREL: Record<SeasonVariant, string[]> = {
  'Warm Autumn': ['#DEDFDE', '#956460', '#567E5F', '#916374'],
  'Deep Autumn': ['#E3E5E5', '#915A5B', '#46785A', '#8A5972'],
  'Deep Winter': ['#EFEAD0', '#CA3C29', '#0C8E22', '#C53870'],
  'Cool Winter': ['#E9E6CD', '#CA4442', '#0D9143', '#C1437E'],
  'Soft Autumn': ['#F1F3F7', '#CE8D91', '#75B190', '#C78DAC'],
  'Bright Winter': ['#FCF6E4', '#F1957D', '#8AC37B', '#EF90A5'],
  'Warm Spring': ['#FCFAF4', '#A32322', '#2F693B', '#A01A5D'],
  'Bright Spring': ['#EDECEB', '#65001D', '#043E27', '#5E0242'],
  'Soft Summer': ['#E3D8BF', '#732411', '#1A5009', '#71213A'],
  'Cool Summer': ['#F1E9DA', '#9E5F59', '#4F8157', '#9A5E73'],
  'Light Spring': ['#FDFCFA', '#A81734', '#206B46', '#A00F6E'],
  'Light Summer': ['#F2E9D6', '#A36050', '#57814E', '#A15D6D'],
};
// The prototype's best apparel at 0.9 × each center (off-center, still in the region), the same slots.
const PROTOTYPE_OFF_CENTER_APPAREL: Record<SeasonVariant, string[]> = {
  'Warm Autumn': ['#F4E7CF', '#9E5035', '#4C7731', '#9D4B5B'],
  'Deep Autumn': ['#EFE5CD', '#833E2E', '#32632B', '#813A4F'],
  'Deep Winter': ['#F7F7F6', '#7D0C25', '#0E4F30', '#760951'],
  'Cool Winter': ['#FCFCFB', '#9C033A', '#0B6246', '#8F1070'],
  'Soft Autumn': ['#F3E9D8', '#9F6555', '#5D8254', '#9D626F'],
  'Bright Winter': ['#FBFBF8', '#AB052D', '#126C40', '#A0096C'],
  'Warm Spring': ['#F8F1D9', '#D45A32', '#519A29', '#D25271'],
  'Bright Spring': ['#FAF2D8', '#CE371B', '#098F0C', '#C9306D'],
  'Soft Summer': ['#EBEDEF', '#966365', '#4F7F64', '#91627B'],
  'Cool Summer': ['#ECEEF2', '#9F5D66', '#3D8265', '#955E81'],
  'Light Spring': ['#F7F0DB', '#DB765E', '#66AA5A', '#D8728D'],
  'Light Summer': ['#EAEDF0', '#B47C7D', '#679A7C', '#AD7B95'],
};
// The app's regions differ a little from the prototype's (core radius 0.582 vs 0.575): near, not equal.
const PROTOTYPE_TOLERANCE = 0.025; // OKLab

const center = (variant: SeasonVariant) => variantRegions()[variant].center;

// A point in the same sub-season, moved from the center toward `target` until just before it leaves
// the region: off-center, still the same reading.
function towards(variant: SeasonVariant, target: ChartPoint): ChartPoint {
  const from = center(variant);
  const at = (t: number) => ({ warmCool: from.warmCool + (target.warmCool - from.warmCool) * t, lightDeep: from.lightDeep + (target.lightDeep - from.lightDeep) * t });
  const steps = Array.from({ length: 100 }, (_, n) => (n + 1) / 100);
  const stop = steps.find((t) => classifySeason(at(t)).variant !== variant) ?? 1.01;
  return at(stop - 0.01);
}
const CHART_MIDDLE = { warmCool: 0, lightDeep: 0 };
// Two readings in one sub-season at clearly different places: toward the chart's middle and away from it.
const pointsApart = (variant: SeasonVariant): [ChartPoint, ChartPoint] => {
  const { warmCool, lightDeep } = center(variant);
  return [towards(variant, CHART_MIDDLE), towards(variant, { warmCool: Math.sign(warmCool), lightDeep: Math.sign(lightDeep) })];
};

const LAYOUT = { nativeEvent: { layout: { x: 0, y: 0, width: 340, height: 400 } } };
const layOutGrids = async () => {
  for (const grid of screen.queryAllByTestId('palette-grid')) await fireEvent(grid, 'layout', LAYOUT);
};

// --- Reading the screen ---

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };
const nodes = (root: unknown): Node[] => {
  if (!root || typeof root !== 'object') return [];
  if (Array.isArray(root)) return root.flatMap(nodes);
  const node = root as Node;
  return [node, ...nodes(node.children)];
};
const tree = () => nodes(screen.toJSON());
const textOf = (node: Node): string => (node.children ?? []).map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
const bgOf = (node: Node) => (StyleSheet.flatten(node.props.style as object) as { backgroundColor?: unknown } | undefined)?.backgroundColor;

// The swatch grid on the page: the names under the tiles, and each tile's color (flat tile or garment).
function shownSwatches() {
  const grids = tree().filter((node) => node.props.testID === 'palette-grid');
  expect(grids).toHaveLength(1);
  const inside = nodes(grids[0]);
  const names = inside.filter((node) => node.type === 'Text').map(textOf);
  const hexes = inside
    .filter((node) => node.type === 'View')
    .map(bgOf)
    .filter((color): color is string => typeof color === 'string' && color.startsWith('#'))
    .map((color) => color.toUpperCase());
  return { names, hexes };
}
// The garments' colors on the Apparel page (an SVG fill reaches the renderer as an ARGB number).
const toHex = (argb: number) => `#${(argb & 0xffffff).toString(16).padStart(6, '0').toUpperCase()}`;
// Each garment's first path is its filled body; the rest are detail lines.
const shownGarments = () =>
  tree()
    .filter((node) => node.type === 'RNSVGSvgView')
    .map((svg) => nodes(svg).find((node) => node.type === 'RNSVGPath')?.props.fill as { payload: number })
    .map((fill) => toHex(fill.payload));
async function expectGarments(expected: string[]) {
  await layOutGrids();
  const shown = shownGarments();
  expect(shown).toHaveLength(20);
  [0, 7, 13, 19].forEach((slot, i) => expect(labDistance(labOf(shown[slot]), labOf(expected[i]))).toBeLessThan(PROTOTYPE_TOLERANCE));
}
const namesOf = (shades: PaletteColor[]) => shades.map((shade) => shade.name);
const hexesOf = (shades: PaletteColor[]) => shades.map((shade) => shade.hex.toUpperCase());
const worstSwitch = () => screen.getByRole('switch', { name: 'Show worst colors' });
const pressWorst = async () => {
  await fireEvent.press(worstSwitch());
  await layOutGrids();
};
const openTab = async (name: string) => {
  await fireEvent.press(screen.getByRole('tab', { name }));
  await layOutGrids();
};
const wholeScreen = () => JSON.stringify(screen.toJSON());
const worstCaption = (variant: SeasonVariant) => `Colors that work against your coloring — they suit ${variant}.`;

// How close a set of shades sits to a sub-season's own: mean OKLab distance to its nearest shade.
const closeness = (hexes: string[], shades: PaletteColor[]) => {
  const own = shades.map((shade) => labOf(shade.hex));
  return hexes.reduce((sum, hex) => sum + Math.min(...own.map((lab) => labDistance(labOf(hex), lab))), 0) / hexes.length;
};

// --- Requirement 1: the colors follow the point ---

describe('a reading at the region center shows the static palette', () => {
  test.each(VARIANTS)('%s, on all three tabs', async (variant) => {
    const stored = VARIANT_PALETTES[variant];
    await render(<YourColors point={center(variant)} variant={variant} />);
    await layOutGrids();
    expect(shownSwatches().names).toEqual(namesOf(stored.apparel));
    await openTab('Makeup');
    expect(shownSwatches().names).toEqual(namesOf(stored.lips));
    expect(shownSwatches().hexes).toEqual(hexesOf(stored.lips));
    await openTab('Jewelry');
    expect(shownSwatches().names).toEqual(namesOf(stored.jewelry));
    expect(shownSwatches().hexes).toEqual(hexesOf(stored.jewelry));
  });
});

describe('two readings in one sub-season at different points show different colors', () => {
  test.each(VARIANTS)('%s', async (variant) => {
    const [near, far] = pointsApart(variant);
    expect(classifySeason(near).variant).toBe(variant);
    expect(classifySeason(far).variant).toBe(variant);
    const seen = [];
    for (const point of [near, far]) {
      await render(<YourColors point={point} variant={variant} />);
      await layOutGrids();
      const apparel = shownSwatches().names;
      await openTab('Makeup');
      seen.push({ apparel, lips: shownSwatches().hexes });
      await screen.unmount();
    }
    expect(seen[0].lips).not.toEqual(seen[1].lips);
    expect(seen[0].apparel).not.toEqual(seen[1].apparel);
    expect(seen[0].lips).not.toEqual(hexesOf(VARIANT_PALETTES[variant].lips));
  });
});

describe('off-center garments match the prototype', () => {
  test.each(VARIANTS)('%s', async (variant) => {
    const { warmCool, lightDeep } = center(variant);
    await render(<YourColors point={{ warmCool: warmCool * 0.9, lightDeep: lightDeep * 0.9 }} variant={variant} />);
    await expectGarments(PROTOTYPE_OFF_CENTER_APPAREL[variant]);
  });
});

test('a deeper reading of the same sub-season shows deeper lips; a lighter one lighter', async () => {
  const lightness = (hexes: string[]) => hexes.reduce((sum, hex) => sum + labOf(hex)[0], 0) / hexes.length;
  const { warmCool, lightDeep } = center('Warm Spring');
  const seen: number[] = [];
  for (const y of [lightDeep - 0.15, lightDeep + 0.15]) {
    const point = { warmCool, lightDeep: y };
    expect(classifySeason(point).variant).toBe('Warm Spring');
    await render(<YourColors point={point} variant="Warm Spring" />);
    await openTab('Makeup');
    seen.push(lightness(shownSwatches().hexes));
    await screen.unmount();
  }
  expect(seen[1]).toBeGreaterThan(seen[0]);
});

// --- Requirement 2: the secondary sub-season blends in near a neighbour ---

describe('a reading near a neighbouring region blends in its secondary sub-season', () => {
  const unblended = (variant: SeasonVariant, point: ChartPoint) => {
    const gain = VISIBILITY_GAIN[variant]?.lips ?? 1;
    return VARIANT_PALETTES[variant].lips.map((shade) => shiftColor(shade.hex, offsetFromCenter(variant, point), SHIFT_RATES.lips, gain).toUpperCase());
  };
  const neighbours = (variant: SeasonVariant) => VARIANTS.filter((other) => other !== variant);

  test.each(VARIANTS)('%s, at the line toward its nearest other region', async (variant) => {
    // Walk toward each other region; the closest walk ends at this region's nearest line.
    const candidates = neighbours(variant).map((other) => towards(variant, center(other)));
    const distance = (point: ChartPoint) => Math.hypot(point.warmCool - center(variant).warmCool, point.lightDeep - center(variant).lightDeep);
    const point = candidates.reduce((best, next) => (distance(next) < distance(best) ? next : best));
    const secondary = secondaryVariant(point);
    await render(<YourColors point={point} variant={variant} />);
    await openTab('Makeup');
    const shown = shownSwatches().hexes;
    const alone = unblended(variant, point);
    expect(shown).not.toEqual(alone);
    expect(closeness(shown, VARIANT_PALETTES[secondary].lips)).toBeLessThan(closeness(alone, VARIANT_PALETTES[secondary].lips));
  });

  test('Light Spring by the Warm Spring line: the secondary the Results pill names is what it blends toward', async () => {
    const point = { warmCool: -0.68, lightDeep: 0.7 };
    expect(classifySeason(point).variant).toBe('Light Spring');
    expect(secondaryVariant(point)).toBe('Warm Spring');
    await render(<YourColors point={point} variant="Light Spring" />);
    await openTab('Makeup');
    const shown = shownSwatches().hexes;
    const warmSpring = VARIANT_PALETTES['Warm Spring'].lips;
    expect(closeness(shown, warmSpring)).toBeLessThan(closeness(unblended('Light Spring', point), warmSpring));
  });
});

// --- Requirement 3 and 4: the Worst switch ---

describe('the Worst switch, on / off / on', () => {
  test.each(VARIANTS)('%s at its center', async (variant) => {
    await render(<YourColors point={center(variant)} variant={variant} />);
    await layOutGrids();
    const best = wholeScreen();
    expect(worstSwitch()).not.toBeChecked();
    expect(screen.getByText('Wardrobe shades that suit your coloring.')).toBeOnTheScreen();

    await pressWorst();
    const worst = wholeScreen();
    expect(worstSwitch()).toBeChecked();
    expect(screen.getByText(worstCaption(WORST_AT_CENTER[variant]))).toBeOnTheScreen();
    expect(screen.queryByText('Wardrobe shades that suit your coloring.')).toBeNull();
    expect(worst).not.toEqual(best);

    await pressWorst();
    expect(worstSwitch()).not.toBeChecked();
    expect(screen.queryByText(worstCaption(WORST_AT_CENTER[variant]))).toBeNull();
    expect(wholeScreen()).toEqual(best);

    await pressWorst();
    expect(wholeScreen()).toEqual(worst);
  });

  test('sits with the "Your colors" title, labeled Worst', async () => {
    await render(<YourColors point={center('Light Spring')} variant="Light Spring" />);
    expect(screen.getByText('Your colors')).toBeOnTheScreen();
    expect(screen.getByText('Worst')).toBeOnTheScreen();
  });

  test('the whole section follows: the caption stays on every tab, and off returns to the tab the user is on', async () => {
    await render(<YourColors point={center('Light Spring')} variant="Light Spring" />);
    await layOutGrids();
    const bestJewelry = VARIANT_PALETTES['Light Spring'].jewelry;
    await pressWorst();
    for (const tab of ['Makeup', 'Jewelry', 'Apparel', 'Jewelry']) {
      await openTab(tab);
      expect(screen.getByRole('tab', { name: tab })).toBeSelected();
      expect(screen.getByText(worstCaption('Cool Winter'))).toBeOnTheScreen();
    }
    expect(shownSwatches().hexes.slice().sort()).toEqual(hexesOf(VARIANT_PALETTES['Cool Winter'].jewelry).sort());
    await pressWorst();
    expect(screen.getByRole('tab', { name: 'Jewelry' })).toBeSelected();
    expect(screen.getByText('Metal and gem tones that complement your undertone.')).toBeOnTheScreen();
    expect(shownSwatches().hexes).toEqual(hexesOf(bestJewelry));
  });

  test('the Worst switch and the swatches also work with the pager laid out, as on a phone', async () => {
    await render(<YourColors point={center('Light Spring')} variant="Light Spring" />);
    await fireEvent(screen.getByTestId('your-colors-page'), 'layout', LAYOUT);
    await pressWorst();
    expect(screen.getByText(worstCaption('Cool Winter'))).toBeOnTheScreen();
    await pressWorst();
    expect(screen.getByText('Wardrobe shades that suit your coloring.')).toBeOnTheScreen();
  });
});

describe('the worst colors are the opposite sub-season, not the reading\'s', () => {
  // Answer key: the prototype's apparel, slots 0, 7, 13, 19 (not snapped to products, so comparable).
  test.each(VARIANTS)('%s: the garments match the prototype\'s worst colors', async (variant) => {
    await render(<YourColors point={center(variant)} variant={variant} />);
    await pressWorst();
    await expectGarments(PROTOTYPE_WORST_APPAREL[variant]);
  });

  test('Light Spring\'s worst colors come from Cool Winter, wherever in the region near its center', async () => {
    const { warmCool, lightDeep } = center('Light Spring');
    for (const point of [center('Light Spring'), { warmCool: warmCool + 0.05, lightDeep }, { warmCool, lightDeep: lightDeep + 0.05 }]) {
      await render(<YourColors point={point} variant="Light Spring" />);
      await pressWorst();
      expect(screen.getByText(worstCaption('Cool Winter'))).toBeOnTheScreen();
      await screen.unmount();
    }
  });

  test.each(VARIANTS)('%s: the worst colors move with the point too', async (variant) => {
    const [near, far] = pointsApart(variant);
    const seen = [];
    for (const point of [near, far]) {
      await render(<YourColors point={point} variant={variant} />);
      await pressWorst();
      await openTab('Makeup');
      seen.push(shownSwatches().hexes);
      await screen.unmount();
    }
    expect(seen[0]).not.toEqual(seen[1]);
  });
});

// --- The point changing on a mounted section ---

describe('the point changing while the section is on screen', () => {
  const [point1, point2] = pointsApart('Light Spring');

  test('best colors follow without any tap', async () => {
    await render(<YourColors point={point1} variant="Light Spring" />);
    await openTab('Makeup');
    const before = shownSwatches().hexes;
    await screen.rerender(<YourColors point={point2} variant="Light Spring" />);
    await layOutGrids();
    expect(shownSwatches().hexes).not.toEqual(before);
    await screen.rerender(<YourColors point={point1} variant="Light Spring" />);
    await layOutGrids();
    expect(shownSwatches().hexes).toEqual(before);
  });

  test('worst colors and the caption follow while Worst is on', async () => {
    await render(<YourColors point={center('Light Spring')} variant="Light Spring" />);
    await pressWorst();
    await openTab('Makeup');
    const before = shownSwatches().hexes;
    await screen.rerender(<YourColors point={center('Warm Spring')} variant="Warm Spring" />);
    await layOutGrids();
    expect(worstSwitch()).toBeChecked();
    expect(screen.getByText(worstCaption('Deep Winter'))).toBeOnTheScreen();
    expect(screen.queryByText(worstCaption('Cool Winter'))).toBeNull();
    expect(shownSwatches().hexes).not.toEqual(before);
  });
});

// --- Requirement 5: the try-on follows the mode ---

describe('the makeup try-on', () => {
  const features = reference.features as FaceFeatures;
  const face = { uri: 'file:///face.jpg', width: reference.width, height: reference.height, features };

  // Wired as Results wires it.
  const Section = ({ variant, point }: { variant: SeasonVariant; point: ChartPoint }) => (
    <YourColors
      makeup={(palette, part, onPart) => <MakeupPreview face={face} onPart={onPart} palette={palette} part={part} point={point} />}
      point={point}
      variant={variant}
    />
  );
  // The face box is laid out again after a remount, as a phone does on its own.
  const layOutTryOn = async () => {
    await fireEvent(screen.getByTestId('makeup-preview'), 'layout', LAYOUT);
    await layOutGrids();
  };
  const dotColor = (label: string) => StyleSheet.flatten(screen.getByLabelText(label).props.style as object) as { backgroundColor: string };
  const lipDot = () => dotColor('Lips colors').backgroundColor.toUpperCase();
  const swatchNames = () => tree().filter((node) => typeof node.props.accessibilityLabel === 'string' && (node.props.accessibilityLabel as string).startsWith('Try ')).map((node) => node.props.accessibilityLabel as string);
  const toOpen = async (variant: SeasonVariant, point: ChartPoint) => {
    await render(<Section point={point} variant={variant} />);
    await openTab('Makeup');
    await layOutTryOn();
  };
  const switchMode = async () => {
    await fireEvent.press(worstSwitch());
    await layOutTryOn();
  };

  test('off-center: the first shade on the face is the shifted one, not the stored one', async () => {
    const [point] = pointsApart('Light Spring');
    await toOpen('Light Spring', point);
    expect(lipDot()).not.toEqual(VARIANT_PALETTES['Light Spring'].lips[0].hex.toUpperCase());
    expect(lipDot()).toEqual(shownSwatchHexes()[0]);
  });

  // The Lips page of the shades: its tiles, in order.
  function shownSwatchHexes() {
    const grids = tree().filter((node) => node.props.testID === 'palette-grid');
    return nodes(grids[0])
      .filter((node) => node.type === 'View')
      .map(bgOf)
      .filter((color): color is string => typeof color === 'string' && color.startsWith('#'))
      .map((color) => color.toUpperCase());
  }

  test('Worst puts the worst first shade on the face, and off brings the best one back', async () => {
    const point = center('Light Spring');
    await toOpen('Light Spring', point);
    const best = lipDot();
    expect(best).toEqual(VARIANT_PALETTES['Light Spring'].lips[0].hex.toUpperCase());
    await switchMode();
    expect(lipDot()).not.toEqual(best);
    expect(lipDot()).toEqual(shownSwatchHexes()[0]);
    expect(closeness([lipDot()], VARIANT_PALETTES['Cool Winter'].lips)).toBeLessThan(closeness([lipDot()], VARIANT_PALETTES['Light Spring'].lips));
    await switchMode();
    expect(lipDot()).toEqual(best);
  });

  test('switching mode drops a tried shade, in both directions, and it does not come back', async () => {
    await toOpen('Light Spring', center('Light Spring'));
    const bestFirst = lipDot();
    const bestShades = swatchNames();
    await fireEvent.press(screen.getByLabelText(bestShades[5]));
    expect(lipDot()).not.toEqual(bestFirst);
    expect(screen.getByText('Reset to the first shade')).toBeOnTheScreen();

    await switchMode();
    const worstFirst = lipDot();
    expect(screen.queryByText('Reset to the first shade')).toBeNull();
    expect(worstFirst).toEqual(shownSwatchHexes()[0]);
    const worstShades = swatchNames();
    expect(worstShades).not.toEqual(bestShades);
    await fireEvent.press(screen.getByLabelText(worstShades[3]));
    expect(lipDot()).not.toEqual(worstFirst);

    await switchMode();
    expect(lipDot()).toEqual(bestFirst);
    expect(screen.queryByText('Reset to the first shade')).toBeNull();

    await switchMode();
    expect(lipDot()).toEqual(worstFirst);
    expect(screen.queryByText('Reset to the first shade')).toBeNull();
  });

  test('switching mode resets every part tried, not just the one showing', async () => {
    await toOpen('Light Spring', center('Light Spring'));
    const first = { blush: dotColor('Blush colors').backgroundColor };
    await fireEvent.press(screen.getByLabelText('Blush colors'));
    await layOutGrids();
    await fireEvent.press(screen.getByLabelText(swatchNames()[2]));
    expect(dotColor('Blush colors').backgroundColor).not.toEqual(first.blush);
    await switchMode();
    await switchMode();
    expect(dotColor('Blush colors').backgroundColor).toEqual(first.blush);
  });

  test('the sub-tab the user is on stays through a mode switch, as in the prototype', async () => {
    await toOpen('Light Spring', center('Light Spring'));
    await fireEvent.press(screen.getByRole('tab', { name: 'Blush' }));
    await switchMode();
    expect(screen.getByRole('tab', { name: 'Blush' })).toBeSelected();
    await switchMode();
    expect(screen.getByRole('tab', { name: 'Blush' })).toBeSelected();
  });

  test('"Show original" does not survive a mode switch, so the new colors are on the face', async () => {
    await toOpen('Light Spring', center('Light Spring'));
    await fireEvent.press(screen.getByText('Show original'));
    expect(screen.queryByLabelText('Lips colors')).toBeNull();
    await switchMode();
    expect(screen.getByText('Show original')).toBeOnTheScreen();
    expect(screen.getByLabelText('Lips colors')).toBeOnTheScreen();
  });

  test('also with the pager laid out, as on a phone, where every page is drawn', async () => {
    await render(<Section point={center('Light Spring')} variant="Light Spring" />);
    await fireEvent(screen.getByTestId('your-colors-page'), 'layout', LAYOUT);
    await openTab('Makeup');
    await layOutTryOn();
    const first = lipDot();
    await fireEvent.press(screen.getByLabelText(swatchNames()[5]));
    expect(lipDot()).not.toEqual(first);
    await switchMode();
    expect(lipDot()).not.toEqual(first);
    await switchMode();
    expect(lipDot()).toEqual(first);
  });

  test('no photo: the plain shades follow the mode', async () => {
    await render(<YourColors point={center('Light Spring')} variant="Light Spring" />);
    await openTab('Makeup');
    const best = shownSwatches().hexes;
    await pressWorst();
    expect(shownSwatches().hexes).not.toEqual(best);
    await pressWorst();
    expect(shownSwatches().hexes).toEqual(best);
  });
});

// --- Smoke: all 12 sub-seasons in both modes ---

describe('all 12 sub-seasons render in both modes, on every tab, at the center and off it', () => {
  const errors = jest.spyOn(console, 'error');
  afterEach(() => errors.mockClear());
  afterAll(() => errors.mockRestore());

  const walkTabs = async () => {
    expect(shownSwatches().names).toHaveLength(20);
    await openTab('Makeup');
    expect(shownSwatches().names.length).toBeGreaterThan(0);
    for (const hex of shownSwatches().hexes) expect(hex).toMatch(HEX);
    await openTab('Jewelry');
    expect(shownSwatches().names.length).toBeGreaterThan(0);
    await openTab('Apparel');
  };

  test.each(VARIANTS)('%s', async (variant) => {
    for (const point of [center(variant), ...pointsApart(variant)]) {
      await render(<YourColors point={point} variant={variant} />);
      await layOutGrids();
      await walkTabs();
      await pressWorst();
      await walkTabs();
      await screen.unmount();
    }
    expect(errors).not.toHaveBeenCalled();
  });

  // The chart's edges and axes are valid readings (chartPoint clamps to [−1, 1]).
  const EDGES: ChartPoint[] = [
    { warmCool: 1, lightDeep: 1 },
    { warmCool: -1, lightDeep: 1 },
    { warmCool: 1, lightDeep: -1 },
    { warmCool: -1, lightDeep: -1 },
    { warmCool: 0, lightDeep: 0.5 },
    { warmCool: 0.5, lightDeep: 0 },
    { warmCool: 0, lightDeep: 0 },
  ];
  test.each(EDGES)('at the chart edge or axis %j', async (point) => {
    const { variant } = classifySeason(point);
    await render(<YourColors point={point} variant={variant} />);
    await layOutGrids();
    expect(shownSwatches().names).toHaveLength(20);
    await pressWorst();
    expect(shownSwatches().names).toHaveLength(20);
    await openTab('Makeup');
    for (const hex of shownSwatches().hexes) expect(hex).toMatch(HEX);
    expect(errors).not.toHaveBeenCalled();
  });
});
