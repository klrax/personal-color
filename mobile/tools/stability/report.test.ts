// The stability report's arithmetic (B10), on made-up readings worked out by hand.
import {
  controlLine,
  decodedFileLine,
  evenSample,
  fmt,
  furthestMoves,
  mean,
  median,
  PROTOTYPE_ROUND_1,
  quantile,
  reportMarkdown,
  sampleSize,
  summarize,
  type AcceptedReading,
  type Reading,
  type Row,
} from './report';
import { PERTURBATION_IDS } from './perturbations';

const reading = (over: Partial<AcceptedReading> = {}): AcceptedReading => ({
  status: 'accepted',
  season: 'Spring',
  variant: 'Warm Spring',
  warmCool: 0,
  lightDeep: 0,
  confidence: 80,
  ...over,
});
const row = (photo: string, result: Reading, base = reading(), perturbation = 'crop'): Row => ({ photo, perturbation, base, result });

describe('quantile, median, mean', () => {
  it('nearest rank rounding down, as the prototype: index floor(q × n)', () => {
    const tens = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    expect(quantile(tens, 0.9)).toBe(100); // index 9
    expect(quantile(tens, 0.5)).toBe(60); // index 5
    expect(quantile(tens.slice(0, 5), 0.9)).toBe(50); // index 4
    expect(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 0.9)).toBe(10); // index 9
  });

  it('p90 of 30 is the 28th smallest', () => {
    const values = Array.from({ length: 30 }, (_, i) => i + 1).reverse();
    expect(quantile(values, 0.9)).toBe(28);
  });

  it('sorts numbers as numbers and leaves the input alone', () => {
    const values = [10, 9, 100];
    expect(median(values)).toBe(10);
    expect(values).toEqual([10, 9, 100]);
  });

  it('never runs past the end', () => {
    expect(quantile([1, 2], 1)).toBe(2);
  });

  it('nothing to measure gives NaN, shown as a dash', () => {
    expect(median([])).toBeNaN();
    expect(mean([])).toBeNaN();
    expect(fmt(NaN)).toBe('–');
  });

  it('mean keeps the sign', () => {
    expect(mean([1, -3])).toBe(-1);
  });
});

describe('summarize', () => {
  const summer = { season: 'Summer', variant: 'Cool Summer' };

  it('counts season and variant flips over runs accepted both times only', () => {
    const rows = [
      row('a', reading()), // same
      row('b', reading({ variant: 'Light Spring' })), // variant only
      row('c', reading(summer)), // both
      row('d', { status: 'rejected', reason: 'low-confidence' }),
    ];
    const s = summarize(rows, 'crop');
    expect([s.runs, s.accepted, s.rejected]).toEqual([4, 3, 1]);
    expect([s.seasonFlips, s.variantFlips]).toEqual([1, 2]);
    expect(s.seasonFlipRate).toBeCloseTo(1 / 3);
    expect(s.variantFlipRate).toBeCloseTo(2 / 3);
  });

  it('counts rejections by reason', () => {
    const rows = [
      row('a', { status: 'rejected', reason: 'no-face' }),
      row('b', { status: 'rejected', reason: 'no-face' }),
      row('c', { status: 'rejected', reason: 'face-hidden' }),
    ];
    const s = summarize(rows, 'crop');
    expect(s.rejectedBy).toEqual({ 'no-face': 2, 'face-hidden': 1 });
    expect(s.accepted).toBe(0);
    expect(s.seasonFlipRate).toBeNaN();
    expect(s.warmCool.medianAbs).toBeNaN();
  });

  it('takes only its own perturbation', () => {
    const rows = [row('a', reading(summer), reading(), 'smooth'), row('a', reading(), reading(), 'crop')];
    expect(summarize(rows, 'crop').seasonFlips).toBe(0);
    expect(summarize(rows, 'smooth').seasonFlips).toBe(1);
  });

  it('Δ is perturbed − original: magnitudes for the spread, signed for the drift', () => {
    const base = reading({ warmCool: 0.5, lightDeep: -0.5 });
    const rows = [
      row('a', reading({ warmCool: 0.6, lightDeep: -0.5 }), base), // Δwc +0.1, Δld 0
      row('b', reading({ warmCool: 0.2, lightDeep: -0.1 }), base), // Δwc −0.3, Δld +0.4
      row('c', reading({ warmCool: 0.5, lightDeep: -0.3 }), base), // Δwc 0, Δld +0.2
    ];
    const s = summarize(rows, 'crop');
    expect(s.warmCool.medianAbs).toBeCloseTo(0.1); // of 0, 0.1, 0.3
    expect(s.warmCool.p90Abs).toBeCloseTo(0.3);
    expect(s.warmCool.meanSigned).toBeCloseTo(-0.2 / 3);
    expect(s.lightDeep.medianAbs).toBeCloseTo(0.2);
    expect(s.lightDeep.p90Abs).toBeCloseTo(0.4);
    expect(s.lightDeep.meanSigned).toBeCloseTo(0.2);
  });

  it('confidence change is signed, perturbed − original', () => {
    const rows = [
      row('a', reading({ confidence: 70 })),
      row('b', reading({ confidence: 85 })),
      row('c', reading({ confidence: 80 })),
    ];
    expect(summarize(rows, 'crop').medianConfidenceChange).toBe(0);
    expect(summarize([rows[0]], 'crop').medianConfidenceChange).toBe(-10);
  });
});

describe('furthestMoves', () => {
  const rows: Row[] = [
    row('near', reading({ warmCool: 0.1 }), reading(), 'crop'),
    row('far', reading({ warmCool: 0.3, lightDeep: 0.4, season: 'Summer', variant: 'Cool Summer' }), reading(), 'crop'),
    row('far', reading({ warmCool: 0.1 }), reading(), 'smooth'),
    row('mid', reading({ lightDeep: -0.2 }), reading(), 'darker'),
    row('gone', { status: 'rejected', reason: 'no-face' }, reading(), 'crop'),
  ];

  it('gives each photo once, by its furthest move, largest first', () => {
    const moves = furthestMoves(rows, 10);
    expect(moves.map((m) => m.photo)).toEqual(['far', 'mid', 'near']);
    expect(moves[0]).toMatchObject({ perturbation: 'crop', from: 'Warm Spring', to: 'Cool Summer', seasonFlips: 1 });
    expect(moves[0].distance).toBeCloseTo(0.5); // 3-4-5
    expect(moves[1].dLightDeep).toBeCloseTo(-0.2);
  });

  it('stops at the limit', () => {
    expect(furthestMoves(rows, 1).map((m) => m.photo)).toEqual(['far']);
  });
});

describe('evenSample', () => {
  const items = Array.from({ length: 10 }, (_, i) => i);

  it('spaces the picks evenly from the first item', () => {
    expect(evenSample(items, 5)).toEqual([0, 2, 4, 6, 8]);
    expect(evenSample(items, 3)).toEqual([0, 3, 6]);
  });

  it('takes everything when asked for as many or more', () => {
    expect(evenSample(items, 10)).toEqual(items);
    expect(evenSample(items, Infinity)).toEqual(items);
  });
});

describe('sampleSize', () => {
  it('defaults to 30, takes a number or all', () => {
    expect(sampleSize(undefined)).toBe(30);
    expect(sampleSize('')).toBe(30);
    expect(sampleSize('5')).toBe(5);
    expect(sampleSize('all')).toBe(Infinity);
  });

  it.each(['0', '-1', '2.5', 'many'])('refuses %s', (value) => {
    expect(() => sampleSize(value)).toThrow('Sample size');
  });
});

describe('the report', () => {
  const clean = [row('a', reading(), reading(), 'unperturbed')];
  const moved = [row('a', reading({ warmCool: 0.01 }), reading(), 'unperturbed')];

  it('says when the control reproduces and when it does not', () => {
    expect(controlLine(summarize(clean, 'unperturbed'))).toContain('Δ = 0');
    expect(controlLine(summarize(moved, 'unperturbed'))).toContain('FAILED');
    const rejected = [row('a', { status: 'rejected', reason: 'no-face' }, reading(), 'unperturbed')];
    expect(controlLine(summarize(rejected, 'unperturbed'))).toContain('FAILED');
  });

  it('reports the decoded file vs bytes gap, with its flips and rejections', () => {
    const rows = [
      row('a', reading({ warmCool: 0.02, variant: 'Light Spring' }), reading(), 'decoded-file'),
      row('b', { status: 'rejected', reason: 'low-confidence' }, reading(), 'decoded-file'),
    ];
    const line = decodedFileLine(summarize(rows, 'decoded-file'));
    expect(line).toContain('|ΔwarmCool| p90 0.020');
    expect(line).toContain('1 variant flips, 1 rejected as bytes (left out of the tables), over 2 photos');
  });

  it('has the prototype\'s Round 1 for every perturbation, as in its notes', () => {
    expect(Object.keys(PROTOTYPE_ROUND_1).sort()).toEqual([...PERTURBATION_IDS].sort());
    expect(PROTOTYPE_ROUND_1['warm-strong']).toEqual({ season: 0.1, variant: 0.3, warmCool: [0.089, 1.397], lightDeep: [0.052, 0.513], meanLightDeep: 0.093 });
    expect(PROTOTYPE_ROUND_1.crop.lightDeep).toEqual([0.128, 0.525]);
  });

  it('writes the tables, labels the prototype as a different pipeline, and survives no runs', () => {
    const summaries = PERTURBATION_IDS.map((id) => summarize([row('a', reading({ lightDeep: 0.25 }), reading(), id)], id));
    const text = reportMarkdown({
      date: '2026-11-07',
      sampleAsked: 1,
      candidates: 3,
      acceptedPhotos: 2,
      photos: ['a'],
      summaries,
      control: summarize(clean, 'unperturbed'),
      decodedFile: summarize([], 'decoded-file'),
      moves: furthestMoves([row('a', reading({ lightDeep: 0.25 }), reading(), 'crop')], 10),
    });
    expect(text).toContain('1 photos, evenly spaced over the 2 of 3');
    expect(text).toContain('different pipeline and sample');
    expect(text).toContain('| crop | 1/1 | 0 | 0 (0%) | 0 (0%) | 0.000 / 0.000 | +0.000 | 0.250 / 0.250 | +0.250 | +0.000 |');
    expect(text).toContain('| a | crop | Warm Spring → Warm Spring | +0.000 | +0.250 | 0.250 | 0 |');
    expect(text).toContain('| crop | 0% | 13% |');
    expect(reportMarkdown({ date: 'd', sampleAsked: 0, candidates: 0, acceptedPhotos: 0, photos: [], summaries: [summarize([], 'crop')], control: summarize([], 'unperturbed'), decodedFile: summarize([], 'decoded-file'), moves: [] })).toContain('| crop | 0/0 | 0 | 0 (–) |');
  });
});
