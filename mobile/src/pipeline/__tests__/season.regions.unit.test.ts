// B21 unit: sub-season regions and the secondary's influence. The regions' expected boxes and
// centroids are worked out from the chart's geometry (3.14), not from the grid measurement.
import { coreRadius } from '../chart';
import { classifySeason, measureVariantRegions, secondaryInfluence, secondaryVariant, SUITABLE_RING_RADIUS, variantRegions, type Season, type SeasonVariant } from '../season';

const SIGN: Record<Season, [number, number]> = { Spring: [-1, 1], Summer: [1, 1], Autumn: [-1, -1], Winter: [1, -1] };
type Kind = 'chroma' | 'undertone' | 'depth';
const VARIANT_KIND: [SeasonVariant, Season, Kind][] = [
  ['Warm Spring', 'Spring', 'undertone'],
  ['Light Spring', 'Spring', 'depth'],
  ['Bright Spring', 'Spring', 'chroma'],
  ['Cool Summer', 'Summer', 'undertone'],
  ['Light Summer', 'Summer', 'depth'],
  ['Soft Summer', 'Summer', 'chroma'],
  ['Warm Autumn', 'Autumn', 'undertone'],
  ['Deep Autumn', 'Autumn', 'depth'],
  ['Soft Autumn', 'Autumn', 'chroma'],
  ['Cool Winter', 'Winter', 'undertone'],
  ['Deep Winter', 'Winter', 'depth'],
  ['Bright Winter', 'Winter', 'chroma'],
];
const VARIANTS = VARIANT_KIND.map(([variant]) => variant);

// In |x|, |y| terms: the core is a square; each outer type is a trapezoid either side of the diagonal.
function expectedShape(kind: Kind, core: number) {
  const ratio = (1 - core ** 3) / (1 - core ** 2);
  if (kind === 'chroma') return { u: [0, core], v: [0, core], cu: core / 2, cv: core / 2 };
  if (kind === 'undertone') return { u: [core, 1], v: [0, 1], cu: (2 / 3) * ratio, cv: (1 / 3) * ratio };
  return { u: [0, 1], v: [core, 1], cu: (1 / 3) * ratio, cv: (2 / 3) * ratio };
}

const sorted = ([a, b]: number[], sign: number) => (sign > 0 ? [a, b] : [-b, -a]);

describe('measureVariantRegions', () => {
  describe.each([coreRadius(), 0.575, 0.3])('core %f', (core) => {
    const regions = measureVariantRegions(core);

    test('all 12 sub-seasons have a region', () => {
      expect(Object.keys(regions).sort()).toEqual([...VARIANTS].sort());
    });

    test.each(VARIANT_KIND)("%s: box and centroid match the chart's geometry", (variant, season, kind) => {
      const shape = expectedShape(kind, core);
      const [sx, sy] = SIGN[season];
      const { warmCool, lightDeep, center } = regions[variant];
      const within = 1 / 120 + 1e-9; // one grid cell
      sorted(shape.u, sx).forEach((edge, i) => expect(Math.abs(warmCool[i] - edge)).toBeLessThanOrEqual(within));
      sorted(shape.v, sy).forEach((edge, i) => expect(Math.abs(lightDeep[i] - edge)).toBeLessThanOrEqual(within));
      expect(Math.abs(center.warmCool - sx * shape.cu)).toBeLessThan(0.006);
      expect(Math.abs(center.lightDeep - sy * shape.cv)).toBeLessThan(0.006);
    });

    test.each(VARIANTS)("%s: the center classifies as the sub-season and sits inside the box", (variant) => {
      const { warmCool, lightDeep, center } = regions[variant];
      expect(classifySeason(center, core).variant).toBe(variant);
      expect(center.warmCool).toBeGreaterThan(warmCool[0]);
      expect(center.warmCool).toBeLessThan(warmCool[1]);
      expect(center.lightDeep).toBeGreaterThan(lightDeep[0]);
      expect(center.lightDeep).toBeLessThan(lightDeep[1]);
    });

    test('any chart point is inside its own sub-season’s box (off the measuring grid too)', () => {
      const values = Array.from({ length: 67 }, (_, i) => -0.9973 + (i * 1.9946) / 66);
      const points = values.flatMap((warmCool) => values.map((lightDeep) => ({ warmCool, lightDeep })));
      const outside = points.filter((point) => {
        const box = regions[classifySeason(point, core).variant];
        return point.warmCool < box.warmCool[0] || point.warmCool > box.warmCool[1] || point.lightDeep < box.lightDeep[0] || point.lightDeep > box.lightDeep[1];
      });
      expect(outside).toEqual([]);
    });

    test('boxes never leave the chart', () => {
      for (const { warmCool, lightDeep } of Object.values(regions)) {
        expect(Math.min(warmCool[0], lightDeep[0])).toBeGreaterThanOrEqual(-1);
        expect(Math.max(warmCool[1], lightDeep[1])).toBeLessThanOrEqual(1);
      }
    });
  });

  test('a finer grid gives about the same regions', () => {
    const [coarse, fine] = [measureVariantRegions(0.582), measureVariantRegions(0.582, 480)];
    for (const variant of VARIANTS) {
      expect(fine[variant].center.warmCool).toBeCloseTo(coarse[variant].center.warmCool, 2);
      expect(fine[variant].center.lightDeep).toBeCloseTo(coarse[variant].center.lightDeep, 2);
    }
  });

  test('the same input gives the same regions', () => {
    expect(measureVariantRegions(0.5, 60)).toEqual(measureVariantRegions(0.5, 60));
  });
});

describe('variantRegions cache', () => {
  type SeasonModule = typeof import('../season');

  function loadWithCountedCore(): { season: SeasonModule; coreCalls: jest.Mock } {
    const coreCalls = jest.fn();
    let season!: SeasonModule;
    jest.isolateModules(() => {
      jest.doMock('../chart', () => {
        const actual = jest.requireActual<typeof import('../chart')>('../chart');
        return {
          ...actual,
          coreRadius: () => {
            coreCalls();
            return actual.coreRadius();
          },
        };
      });
      season = jest.requireActual<SeasonModule>('../season');
    });
    jest.dontMock('../chart');
    return { season, coreCalls };
  }

  test('nothing is measured when the module loads, once on first use, never again', () => {
    const { season, coreCalls } = loadWithCountedCore();
    expect(coreCalls).toHaveBeenCalledTimes(0);
    const first = season.variantRegions();
    expect(coreCalls).toHaveBeenCalledTimes(1);
    expect(season.variantRegions()).toBe(first);
    expect(coreCalls).toHaveBeenCalledTimes(1);
  });

  test("the cache holds the shipped chart's regions", () => {
    expect(variantRegions()).toEqual(measureVariantRegions());
  });

  test('measuring another core does not touch the cache', () => {
    const before = JSON.stringify(variantRegions());
    const other = measureVariantRegions(0.2, 60);
    expect(other['Soft Autumn']).not.toEqual(variantRegions()['Soft Autumn']);
    expect(JSON.stringify(variantRegions())).toBe(before);
  });
});

describe('secondaryInfluence', () => {
  const values = [-0.93, -0.71, -0.45, -0.2, 0.06, 0.28, 0.52, 0.77, 0.94];
  const grid = values.flatMap((warmCool) => values.map((lightDeep) => ({ warmCool, lightDeep })));

  test('the weight is a share (0–1), and it names the same variant as secondaryVariant', () => {
    for (const point of grid) {
      const { variant, weight } = secondaryInfluence(point);
      expect(weight).toBeGreaterThanOrEqual(0);
      expect(weight).toBeLessThanOrEqual(1);
      expect(variant).toBe(secondaryVariant(point));
    }
  });

  test('the secondary is never the reading’s own sub-season on the chart', () => {
    expect(grid.filter((point) => secondaryInfluence(point).variant === classifySeason(point).variant)).toEqual([]);
  });

  test('zero when the ring lies wholly inside the region; the nearest other sub-season is still named', () => {
    const point = { warmCool: -0.5, lightDeep: 0.5 };
    const influence = secondaryInfluence(point, 1); // core 1: four big regions, the ring fits in one
    expect(influence.weight).toBe(0);
    expect(influence.variant).not.toBe('Bright Spring');
    expect(['Soft Summer', 'Soft Autumn']).toContain(influence.variant);
  });

  test('about half on the line between two sub-seasons away from others', () => {
    const { variant, weight } = secondaryInfluence({ warmCool: 0.8001, lightDeep: 0.8 });
    expect(variant).toBe('Light Summer');
    expect(weight).toBeGreaterThan(0.42);
    expect(weight).toBeLessThan(0.58);
  });

  test('the part of the ring off the chart counts toward nothing', () => {
    // At a chart corner only a quarter of the ring is on the chart, and the diagonal halves it.
    const { weight } = secondaryInfluence({ warmCool: -1, lightDeep: -1 });
    expect(weight).toBeGreaterThan(0.45);
    expect(weight).toBeLessThan(0.55);
  });

  test('wider apart from the line, less influence', () => {
    const near = secondaryInfluence({ warmCool: -0.75, lightDeep: 0.7 });
    const far = secondaryInfluence({ warmCool: -0.95, lightDeep: 0.4 });
    expect(near.variant).toBe('Light Spring');
    expect(near.weight).toBeGreaterThan(far.weight);
  });

  test('a point off the chart has no ring on it: weight 0, and it does not throw', () => {
    expect(secondaryInfluence({ warmCool: 5, lightDeep: 5 }).weight).toBe(0);
    expect(secondaryInfluence({ warmCool: 1 + SUITABLE_RING_RADIUS * 2, lightDeep: 0 }).weight).toBe(0);
  });

  test('the same point gives the same answer', () => {
    const point = { warmCool: -0.25, lightDeep: 0.31 };
    expect(secondaryInfluence(point)).toEqual(secondaryInfluence(point));
  });

  test('mirroring the chart mirrors the weight', () => {
    const point = { warmCool: -0.75, lightDeep: 0.33 };
    const weight = secondaryInfluence(point).weight;
    const mirrors = [{ warmCool: 0.75, lightDeep: 0.33 }, { warmCool: -0.75, lightDeep: -0.33 }, { warmCool: 0.75, lightDeep: -0.33 }];
    for (const mirror of mirrors) expect(secondaryInfluence(mirror).weight).toBeCloseTo(weight, 1);
  });
});

// The prototype (spec and answer key) breaks a tie in ring overlap by the first variant its ring scan
// meets, scanning x then y. Expected values from its own code, run with this app's core radius (Nov 7).
describe('secondary sub-season on a tie, as in the prototype', () => {
  test.each<[number, number, SeasonVariant]>([
    [-0.1410448094829917, -0.1393687310628593, 'Bright Spring'],
    [-0.20918285846710205, 0.3746459926478565, 'Light Spring'],
    [0.10488495975732803, 0.10977601213380694, 'Bright Spring'],
    [-0.25, -0.25, 'Bright Spring'],
    [-0.1, -0.1, 'Bright Spring'],
    [0.1, 0.1, 'Bright Spring'],
  ])('(%f, %f) → %s', (warmCool, lightDeep, secondary) => {
    expect(secondaryVariant({ warmCool, lightDeep })).toBe(secondary);
  });
});
