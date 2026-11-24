// B21 functional: the real Results and Saved screens under the real tab layout and router, the way a
// reading reaches them: fresh from Analyzing, or opened from Saved. Stand-ins: the phone's documents
// folder (in memory), Skia's native drawing, the season chart, and simple Start / Analyzing screens
// (the analysis is not what's checked here).
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Pressable, StyleSheet, Text } from 'react-native';
import reference from '../../makeup/__tests__/fixtures/referenceFace.json';
import ResultsLayout from '../../app/(results)/_layout';
import Results from '../../app/(results)/results';
import Saved from '../../app/(results)/saved';
import { clearCurrentResult, setCurrentResult, type AcceptedResult } from '../../photo/currentResult';
import type { ChartPoint } from '../../pipeline/chart';
import { VARIANT_PALETTES } from '../../pipeline/palettes';
import { classifySeason, secondaryVariant, type SeasonVariant } from '../../pipeline/season';
import { listSaved, saveReading, savedToResult, type SavedResult } from '../../saved/savedResults';

// A whole-screen walk takes about a second alone, far longer with every suite running in parallel.
jest.setTimeout(30000);

const mockDisk = new Map<string, string | Uint8Array>();
jest.mock('expo-file-system', () => {
  const join = (...parts: (string | { uri: string })[]) => parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(...parts);
    }
    create() {}
  }
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(...parts);
    }
    get exists() {
      return mockDisk.has(this.uri);
    }
    textSync() {
      return mockDisk.get(this.uri) as string;
    }
    write(content: string | Uint8Array) {
      mockDisk.set(this.uri, content);
    }
    moveSync(to: File) {
      mockDisk.set(to.uri, mockDisk.get(this.uri)!);
      mockDisk.delete(this.uri);
    }
    delete() {
      mockDisk.delete(this.uri);
    }
  }
  return { File, Directory, Paths: { document: new Directory('docs') } };
});
jest.mock('@shopify/react-native-skia', () => ({
  Canvas: () => null,
  Picture: () => null,
  useImage: () => ({}),
  createPicture: () => ({}),
}));
jest.mock('../../makeup/overlay', () => ({ drawMakeup: jest.fn() }));
// Its entering animations aren't in Reanimated's Jest mock, and the chart isn't what's checked here.
const mockChart = jest.fn();
jest.mock('../SeasonChart', () => ({
  SeasonChart: (props: unknown) => {
    mockChart(props);
    return null;
  },
}));

// --- Readings ---

type Accepted = Extract<AcceptedResult, { status: 'accepted' }>;
// The reading as the pipeline makes it (analyze.ts).
const readingAt = (point: ChartPoint) => ({ point, ...classifySeason(point), secondaryVariant: secondaryVariant(point) });
const outcomeAt = (point: ChartPoint) => ({ status: 'accepted', reading: readingAt(point), confidence: 80, hints: [], notes: [] }) as unknown as Accepted;
const face = { uri: 'file:///face.jpg', width: reference.width, height: reference.height, features: reference.features };

const record = (id: string, name: string, point: ChartPoint, extra: Partial<SavedResult> = {}): SavedResult =>
  ({
    schemaVersion: 2,
    pipelineVersion: 'test',
    id,
    name,
    savedAt: '2026-11-01T00:00:00.000Z',
    ...outcomeAt(point),
    thumbnail: null,
    face: null,
    ...extra,
  }) as SavedResult;
const onDisk = (results: unknown[], schemaVersion = 2) => mockDisk.set('docs/saved-results.json', JSON.stringify({ schemaVersion, results }));

// --- The app's routes, with the real Results tabs ---

const pressable = (label: string, onPress: () => void) =>
  function StubScreen() {
    return (
      <Pressable accessibilityRole="button" onPress={onPress}>
        <Text>{label}</Text>
      </Pressable>
    );
  };
// Takes `fresh` as Analyzing does when an analysis finishes.
let fresh: AcceptedResult | null = null;
const ROUTES = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  index: pressable('Intro', () => router.push('/results')),
  start: pressable('Start', () => router.push('/analyzing')),
  analyzing: pressable('Finish analysis', () => {
    setCurrentResult(fresh!);
    router.replace('/results');
  }),
  '(results)/_layout': ResultsLayout,
  '(results)/results': Results,
  '(results)/saved': Saved,
};

const settle = async () => {
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
};
const open = async (url = '/results') => {
  await renderRouter(ROUTES, { initialUrl: url });
  await settle();
};

const LAYOUT = { nativeEvent: { layout: { x: 0, y: 0, width: 340, height: 400 } } };
const layOut = async () => {
  for (const preview of screen.queryAllByTestId('makeup-preview')) await fireEvent(preview, 'layout', LAYOUT);
  for (const grid of screen.queryAllByTestId('palette-grid')) await fireEvent(grid, 'layout', LAYOUT);
};
const worstSwitch = () => screen.getByRole('switch', { name: 'Show worst colors' });
const pressWorst = async () => {
  await fireEvent.press(worstSwitch());
  await layOut();
};
const toSaved = async () => {
  await fireEvent.press(screen.getByRole('button', { name: 'Saved' }));
  await settle();
};
const toResultsTab = async () => {
  await fireEvent.press(screen.getByRole('button', { name: 'Results' }));
  await settle();
  await layOut();
};
const openSaved = async (name: string) => {
  await fireEvent.press(screen.getByRole('button', { name: `Open ${name}` }));
  await settle();
  await layOut();
};
// Take test again → Start → the analysis finishes, as after a camera or upload photo.
const retake = async () => {
  await fireEvent.press(screen.getByText('Take test again'));
  await settle();
  await fireEvent.press(screen.getByText('Start'));
  await settle();
  await fireEvent.press(screen.getByText('Finish analysis'));
  await settle();
  await layOut();
};
const openMakeup = async () => {
  await fireEvent.press(screen.getByRole('tab', { name: 'Makeup' }));
  await layOut();
};

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };
const nodes = (root: unknown): Node[] => {
  if (!root || typeof root !== 'object') return [];
  if (Array.isArray(root)) return root.flatMap(nodes);
  return [root as Node, ...nodes((root as Node).children)];
};
const textOf = (node: Node): string => (node.children ?? []).map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
const backgroundOf = (node: Node) => (StyleSheet.flatten(node.props.style as object) as { backgroundColor?: unknown } | undefined)?.backgroundColor;
const swatchHexes = () =>
  nodes(screen.toJSON())
    .filter((node) => node.props.testID === 'palette-grid')
    .flatMap((grid) => nodes(grid).filter((node) => node.type === 'View').map(backgroundOf))
    .filter((color): color is string => typeof color === 'string' && color.startsWith('#'));
const lipDot = () => String((StyleSheet.flatten(screen.getByLabelText('Lips colors').props.style as object) as { backgroundColor: string }).backgroundColor);
const tryLabels = () =>
  nodes(screen.toJSON())
    .map((node) => node.props.accessibilityLabel)
    .filter((label): label is string => typeof label === 'string' && label.startsWith('Try '));
// Everything the screen says, for checking a word isn't anywhere on it.
const allText = () =>
  nodes(screen.toJSON())
    .filter((node) => node.type === 'Text')
    .map(textOf)
    .join(' | ');
// "Primary" or "Secondary" and the sub-season beside it.
const pill = (tag: string) => {
  const inPill = nodes(screen.toJSON()).find((node) => node.type === 'View' && (node.children ?? []).some((child) => typeof child !== 'string' && textOf(child) === tag));
  return (inPill!.children as Node[]).map(textOf).find((text) => text !== tag);
};
const fileOnDisk = () => mockDisk.get('docs/saved-results.json') as string;
const worstCaption = (variant: SeasonVariant) => `Colors that work against your coloring — they suit ${variant}.`;

beforeEach(() => {
  mockDisk.clear();
  clearCurrentResult();
  fresh = null;
});

// --- A fresh reading on the screen ---

const LIGHT_SPRING_OFF_CENTER = { warmCool: -0.3, lightDeep: 0.72 };
const DEEP_WINTER_OFF_CENTER = { warmCool: 0.45, lightDeep: -0.72 };

test('fresh reading: Results passes the reading\'s point, so the section shows shifted colors and Worst works', async () => {
  const point = LIGHT_SPRING_OFF_CENTER;
  setCurrentResult(outcomeAt(point));
  await open();
  expect(screen.getAllByText('Light Spring').length).toBeGreaterThan(0);
  await layOut();
  await openMakeup();
  expect(swatchHexes().length).toBeGreaterThan(0);
  expect(swatchHexes()).not.toEqual(VARIANT_PALETTES['Light Spring'].lips.map((shade) => shade.hex));
  await pressWorst();
  expect(screen.getByText(worstCaption('Cool Winter'))).toBeOnTheScreen();
});

// --- Requirement 6: opened from a saved reading ---

test('the same reading fresh and opened from Saved shows the same colors and worst colors', async () => {
  const point = LIGHT_SPRING_OFF_CENTER;
  const seen = async () => {
    await layOut();
    await openMakeup();
    const best = swatchHexes();
    await pressWorst();
    const worst = swatchHexes();
    expect(screen.getByText(worstCaption('Cool Winter'))).toBeOnTheScreen();
    return { best, worst };
  };

  setCurrentResult(outcomeAt(point));
  await open();
  const asFresh = await seen();
  await screen.unmount();

  onDisk([record('a', 'Anna', point)]);
  await open('/saved');
  await openSaved('Anna');
  expect(await seen()).toEqual(asFresh);
});

test('what saveReading writes keeps the point, through the file and back to Results', () => {
  const point = LIGHT_SPRING_OFF_CENTER;
  saveReading(outcomeAt(point) as never, { thumbnail: null, face: null });
  const [saved] = listSaved();
  expect(saved.reading.point).toEqual(point);
  expect(savedToResult(saved).reading.point).toEqual(point);
});

test('a version 1 saved record (no face field): shifted colors and Worst work, on plain shades', async () => {
  const { face: _face, ...oldRecord } = record('a', 'Old', LIGHT_SPRING_OFF_CENTER);
  void _face;
  onDisk([{ ...oldRecord, schemaVersion: 1 }], 1);
  await open('/saved');
  await openSaved('Old');
  await openMakeup();
  expect(screen.queryByTestId('makeup-preview')).toBeNull();
  const best = swatchHexes();
  expect(best).not.toEqual(VARIANT_PALETTES['Light Spring'].lips.map((shade) => shade.hex));
  await pressWorst();
  expect(screen.getByText(worstCaption('Cool Winter'))).toBeOnTheScreen();
  expect(swatchHexes()).not.toEqual(best);
});

// --- Requirement (user, Nov 7): an older reading doesn't change; it shows the season it was read as ---

describe('a saved reading whose point now falls in another region', () => {
  // Stored as another season altogether, so anything from today's lines would show.
  const point = { warmCool: -0.2, lightDeep: 0.7 };
  const stored = { point, season: 'Autumn', variant: 'Deep Autumn', secondaryVariant: 'Warm Autumn', subDescriptor: 'Old descriptor', paragraph: 'Old paragraph.' };
  const stale = () => record('a', 'Anna', point, { reading: stored } as never);

  test('today\'s lines would put this point in Light Spring', () => {
    expect(classifySeason(point)).toMatchObject({ season: 'Spring', variant: 'Light Spring' });
  });

  test('the Saved card says the stored season', async () => {
    onDisk([stale()]);
    await open('/saved');
    const card = nodes(screen.toJSON()).find((node) => node.props.accessibilityLabel === 'Open Anna');
    expect(textOf(card!)).toContain('Deep Autumn');
    expect(allText()).not.toContain('Light Spring');
  });

  test('Results says the stored season everywhere: header, pills, chart, description', async () => {
    onDisk([stale()]);
    await open('/saved');
    await openSaved('Anna');
    expect(pill('Primary')).toBe('Deep Autumn');
    expect(pill('Secondary')).toBe('Warm Autumn');
    expect(mockChart).toHaveBeenLastCalledWith(expect.objectContaining({ point, primary: 'Deep Autumn', secondary: 'Warm Autumn', season: 'Autumn' }));
    expect(screen.getByText('Old descriptor')).toBeOnTheScreen();
    expect(allText()).toContain('Old paragraph.');
    expect(allText()).toContain('Deep Autumn is just the name');
    expect(allText()).not.toContain('Light Spring');
  });

  test('its makeup shades render and the Worst switch works, on / off / on', async () => {
    onDisk([stale()]);
    await open('/saved');
    await openSaved('Anna');
    await openMakeup();
    const best = swatchHexes();
    expect(best.length).toBeGreaterThan(0);
    for (const hex of best) expect(hex.toUpperCase()).toMatch(/^#[0-9A-F]{6}$/);
    await pressWorst();
    const worst = swatchHexes();
    expect(worst).not.toEqual(best);
    expect(screen.getByText(/they suit /)).toBeOnTheScreen();
    await pressWorst();
    expect(swatchHexes()).toEqual(best);
    await pressWorst();
    expect(swatchHexes()).toEqual(worst);
  });

  test('opening it leaves the file as it was', async () => {
    onDisk([stale()]);
    const before = fileOnDisk();
    await open('/saved');
    await openSaved('Anna');
    expect(fileOnDisk()).toBe(before);
    expect(listSaved()[0].reading).toEqual(stored);
  });

  test('renaming it changes only the name in the file, and the stored season stays', async () => {
    onDisk([stale()]);
    await open('/saved');
    await openSaved('Anna');
    await fireEvent.changeText(screen.getByLabelText('Result name'), 'Mom');
    await fireEvent.press(screen.getByText('Save name'));
    // D10: reading it back adds `depth: null` (a record from before the head-turn step has no note).
    expect(listSaved()[0]).toEqual({ ...stale(), name: 'Mom', depth: null });
    expect(pill('Primary')).toBe('Deep Autumn');
    await toSaved();
    await openSaved('Mom');
    expect(pill('Primary')).toBe('Deep Autumn');
    expect(listSaved()[0].reading).toEqual(stored);
  });
});

// --- Moving between readings: Results stays mounted under the tabs ---

describe('coming to Results with another reading starts like a fresh one (prototype: the screen is rebuilt)', () => {
  const two = () => onDisk([record('a', 'Anna', LIGHT_SPRING_OFF_CENTER), record('b', 'Bea', DEEP_WINTER_OFF_CENTER)]);

  test('Results shows the reading just opened from Saved', async () => {
    two();
    await open('/saved');
    await openSaved('Anna');
    expect(screen.getAllByText('Light Spring').length).toBeGreaterThan(0);
    await toSaved();
    await openSaved('Bea');
    expect(screen.getAllByText('Deep Winter').length).toBeGreaterThan(0);
  });

  test('Worst left on for one reading does not carry to the next one opened from Saved', async () => {
    two();
    await open('/saved');
    await openSaved('Anna');
    await pressWorst();
    expect(worstSwitch()).toBeChecked();
    await toSaved();
    await openSaved('Bea');
    expect(worstSwitch()).not.toBeChecked();
    expect(screen.getByText('Wardrobe shades that suit your coloring.')).toBeOnTheScreen();
  });

  test('a shade tried on one reading\'s face is not on the next reading\'s face', async () => {
    onDisk([record('a', 'Anna', LIGHT_SPRING_OFF_CENTER, { face } as never), record('b', 'Bea', DEEP_WINTER_OFF_CENTER, { face } as never)]);
    await open('/saved');
    await openSaved('Bea');
    await openMakeup();
    const beaFirst = lipDot();
    await toSaved();
    await openSaved('Anna');
    await openMakeup();
    const tried = tryLabels()[5];
    await fireEvent.press(screen.getByLabelText(tried));
    const annaTried = lipDot();
    await toSaved();
    await openSaved('Bea');
    await openMakeup();
    expect(lipDot()).not.toEqual(annaTried);
    expect(lipDot()).toEqual(beaFirst);
    expect(screen.queryByText('Reset to the first shade')).toBeNull();
  });

  test('the next reading opens on the first tab, as a fresh one does', async () => {
    two();
    await open('/saved');
    await openSaved('Anna');
    await openMakeup();
    await toSaved();
    await openSaved('Bea');
    expect(screen.getByRole('tab', { name: 'Apparel' })).toBeSelected();
    expect(tryLabels()).toEqual([]);
  });

  test('Saved and back to the same reading, by the tab: Worst is off, Best shows, nothing tried', async () => {
    onDisk([record('a', 'Anna', LIGHT_SPRING_OFF_CENTER, { face } as never)]);
    await open('/saved');
    await openSaved('Anna');
    await openMakeup();
    const bestFirst = lipDot();
    const bestShades = swatchHexes();
    await pressWorst();
    await fireEvent.press(screen.getByLabelText(tryLabels()[5]));
    expect(screen.getByText('Reset to the first shade')).toBeOnTheScreen();
    await toSaved();
    await toResultsTab();
    expect(worstSwitch()).not.toBeChecked();
    expect(screen.getByText('Wardrobe shades that suit your coloring.')).toBeOnTheScreen();
    await openMakeup();
    expect(lipDot()).toEqual(bestFirst);
    expect(swatchHexes()).toEqual(bestShades);
    expect(screen.queryByText('Reset to the first shade')).toBeNull();
  });

  test('Saved and back to the same reading, by its card: the same', async () => {
    onDisk([record('a', 'Anna', LIGHT_SPRING_OFF_CENTER, { face } as never)]);
    await open('/saved');
    await openSaved('Anna');
    await openMakeup();
    await pressWorst();
    await fireEvent.press(screen.getByLabelText(tryLabels()[5]));
    await toSaved();
    await openSaved('Anna');
    expect(worstSwitch()).not.toBeChecked();
    await openMakeup();
    expect(screen.queryByText('Reset to the first shade')).toBeNull();
  });

  test('a shade tried and Worst left on do not carry to a new reading after a retake', async () => {
    onDisk([record('a', 'Anna', LIGHT_SPRING_OFF_CENTER, { face } as never)]);
    await open('/saved');
    await openSaved('Anna');
    await openMakeup();
    await pressWorst();
    await fireEvent.press(screen.getByLabelText(tryLabels()[5]));
    const tried = lipDot();
    fresh = { ...outcomeAt(DEEP_WINTER_OFF_CENTER), savedId: 'b', name: 'Deep Winter', face } as never;
    await retake();
    expect(worstSwitch()).not.toBeChecked();
    await openMakeup();
    expect(lipDot()).not.toEqual(tried);
    expect(lipDot()).toEqual(swatchHexes()[0]);
    expect(screen.queryByText('Reset to the first shade')).toBeNull();
  });

  test('Worst left on does not carry to a new reading from the camera or upload', async () => {
    setCurrentResult(outcomeAt(LIGHT_SPRING_OFF_CENTER));
    await open();
    await layOut();
    await pressWorst();
    expect(worstSwitch()).toBeChecked();
    fresh = outcomeAt(DEEP_WINTER_OFF_CENTER);
    await retake();
    expect(screen.getAllByText('Deep Winter').length).toBeGreaterThan(0);
    expect(worstSwitch()).not.toBeChecked();
  });
});

// --- What keeps or resets the section while Results stays mounted ---

// Results re-reads the current reading whenever it renders; moving the section is one thing that makes
// it render with no navigation, so a rename reaches it while it stays in focus.
let sectionY = 1000;
const rerenderResults = async () => {
  sectionY += 1;
  await fireEvent(screen.getByTestId('your-colors'), 'layout', { nativeEvent: { layout: { x: 0, y: sectionY, width: 340, height: 400 } } });
  await layOut();
};

test('a reading with no saved id (the save failed): the next one, after a retake, starts on Best', async () => {
  const noId = (point: ChartPoint): AcceptedResult => ({ ...outcomeAt(point), savedId: undefined, name: undefined, face: null });
  setCurrentResult(noId(LIGHT_SPRING_OFF_CENTER));
  await open();
  await layOut();
  await pressWorst();
  await rerenderResults();
  expect(worstSwitch()).toBeChecked();
  fresh = noId(DEEP_WINTER_OFF_CENTER);
  await retake();
  expect(screen.getAllByText('Deep Winter').length).toBeGreaterThan(0);
  expect(worstSwitch()).not.toBeChecked();
});

test('renaming a saved reading keeps Worst and the tried shade', async () => {
  onDisk([record('a', 'Anna', LIGHT_SPRING_OFF_CENTER, { face } as never)]);
  await open('/saved');
  await openSaved('Anna');
  await openMakeup();
  await pressWorst();
  await fireEvent(screen.getByTestId('makeup-preview'), 'layout', LAYOUT);
  await layOut();
  const worstFirst = lipDot();
  await fireEvent.press(screen.getByLabelText(tryLabels()[5]));
  const tried = lipDot();
  expect(tried).not.toEqual(worstFirst);

  await fireEvent.changeText(screen.getByLabelText('Result name'), 'Mom');
  await fireEvent.press(screen.getByText('Save name'));
  await rerenderResults();

  expect(listSaved()[0]).toMatchObject({ id: 'a', name: 'Mom' });
  expect(screen.getByText('Renamed to "Mom".')).toBeOnTheScreen();
  expect(worstSwitch()).toBeChecked();
  expect(lipDot()).toEqual(tried);
  expect(screen.getByText('Reset to the first shade')).toBeOnTheScreen();
});
