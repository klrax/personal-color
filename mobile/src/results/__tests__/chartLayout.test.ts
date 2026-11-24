import { coreRadius } from '../../pipeline/chart';
import { isPointInPolygon } from '../../pipeline/geometry';
import { classifySeason, secondaryVariant, SUITABLE_RING_RADIUS, type SeasonVariant } from '../../pipeline/season';
import {
  axisLabelBoxes,
  dotPx,
  overlap,
  pillSize,
  placeRegionLabels,
  regionPolygon,
  regionSamples,
  ringDiameterPx,
  seasonLabelBoxes,
  toPx,
  youBox,
  youLabel,
  type Box,
} from '../chartLayout';

const SIZE = 300;
const VARIANTS: SeasonVariant[] = [
  'Warm Spring', 'Light Spring', 'Bright Spring', 'Cool Summer', 'Light Summer', 'Soft Summer',
  'Warm Autumn', 'Deep Autumn', 'Soft Autumn', 'Cool Winter', 'Deep Winter', 'Bright Winter',
];

test('chart units map to px: light up, warm left, clamped to the chart', () => {
  expect(toPx({ warmCool: -1, lightDeep: 1 }, SIZE)).toEqual({ x: 0, y: 0 });
  expect(toPx({ warmCool: 0, lightDeep: 0 }, SIZE)).toEqual({ x: 150, y: 150 });
  expect(toPx({ warmCool: 1, lightDeep: -1 }, SIZE)).toEqual({ x: 300, y: 300 });
  expect(toPx({ warmCool: 2, lightDeep: -3 }, SIZE)).toEqual({ x: 300, y: 300 });
});

test('the dot stays 12 px inside the chart at clamped readings, and is unmoved elsewhere', () => {
  expect(dotPx({ warmCool: 0.3, lightDeep: -1 }, SIZE)).toEqual({ x: 195, y: 288 });
  expect(dotPx({ warmCool: -1, lightDeep: 1 }, SIZE)).toEqual({ x: 12, y: 12 });
  expect(dotPx({ warmCool: 0.2, lightDeep: 0.4 }, SIZE)).toEqual(toPx({ warmCool: 0.2, lightDeep: 0.4 }, SIZE));
});

test('the ring is the suitable radius in chart units (the −1..1 span is the width)', () => {
  expect(ringDiameterPx(SIZE)).toBeCloseTo(SUITABLE_RING_RADIUS * SIZE);
});

test('each region polygon holds exactly the points the app classifies as that sub-season', () => {
  const core = coreRadius();
  const polygons = Object.fromEntries(VARIANTS.map((v) => [v, regionPolygon(v, SIZE, core)]));
  let checked = 0;
  for (let n = 0; n < 151 * 151; n += 1) {
    const x = -1 + ((n % 151) + 0.37) * (2 / 151);
    const y = 1 - (Math.floor(n / 151) + 0.37) * (2 / 151);
    // Points on a boundary (axes, the core's edge, the diagonals) belong to either side.
    const [u, v] = [Math.abs(x), Math.abs(y)];
    if (Math.min(u, v, Math.abs(u - v), Math.abs(Math.max(u, v) - core)) < 0.005) continue;
    const at = toPx({ warmCool: x, lightDeep: y }, SIZE);
    const inside = VARIANTS.filter((variant) => isPointInPolygon(at, polygons[variant]));
    expect(inside).toEqual([classifySeason({ warmCool: x, lightDeep: y }, core).variant]);
    checked += 1;
  }
  expect(checked).toBeGreaterThan(20000);
});

// Readings across the whole chart, edges and corners included.
const readings = [
  ...Array.from({ length: 13 * 13 }, (_, n) => ({ warmCool: -0.9 + (n % 13) * 0.15, lightDeep: -0.9 + Math.floor(n / 13) * 0.15 })),
  ...[-1, -0.5, 0, 0.5, 1].flatMap((t) => [
    { warmCool: t, lightDeep: 1 },
    { warmCool: t, lightDeep: -1 },
    { warmCool: 1, lightDeep: t },
    { warmCool: -1, lightDeep: t },
  ]),
];

test('the "You" label sits on the chart, clear of the season and axis labels, next to the dot', () => {
  const obstacles = [...seasonLabelBoxes(SIZE), ...axisLabelBoxes(SIZE)];
  let clear = 0;
  for (const point of readings) {
    const dot = dotPx(point, SIZE);
    const box = youBox(youLabel(dot, SIZE));
    expect(box.l >= 0 && box.t >= 0 && box.r <= SIZE && box.b <= SIZE).toBe(true);
    if (!obstacles.some((o) => overlap(box, o))) clear += 1;
    // Next to the dot.
    expect(Math.hypot((box.l + box.r) / 2 - dot.x, (box.t + box.b) / 2 - dot.y)).toBeLessThanOrEqual(55);
  }
  expect(clear).toBe(readings.length);
});

test('region pills sit on the chart, clear of the dot, its label, the season and axis labels and each other', () => {
  const seen = new Set<string>();
  for (const point of readings) {
    const primary = classifySeason(point).variant;
    const secondary = secondaryVariant(point);
    seen.add(primary);
    const dot = dotPx(point, SIZE);
    const you = youLabel(dot, SIZE);
    const step = SIZE / 36;
    const cells = (v: SeasonVariant) => regionSamples(regionPolygon(v, SIZE), SIZE, step).map((p) => ({ x: p.x - step / 2, y: p.y - step / 2 }));
    const spots = placeRegionLabels({ size: SIZE, cellPx: step, dot, you, regions: [{ text: primary, cells: cells(primary) }, { text: secondary, cells: cells(secondary) }] });
    const boxes = spots
      .map((at, k) => {
        const { w, h } = pillSize(k === 0 ? primary : secondary);
        return at && { l: at.x - w / 2, r: at.x + w / 2, t: at.y - h / 2, b: at.y + h / 2 };
      })
      .filter((box): box is Box => box !== null);
    expect(boxes).toHaveLength(2);
    const obstacles = [...seasonLabelBoxes(SIZE), ...axisLabelBoxes(SIZE), youBox(you), { l: dot.x - 10, r: dot.x + 10, t: dot.y - 10, b: dot.y + 10 }];
    const clash = boxes.some((box) => box.l < 0 || box.t < 0 || box.r > SIZE || box.b > SIZE || obstacles.some((o) => overlap(box, o)));
    expect({ point, clash: clash || overlap(boxes[0], boxes[1]) }).toEqual({ point, clash: false });
  }
  expect(seen.size).toBe(12);
});
