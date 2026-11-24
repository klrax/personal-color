// D10: the reading waiting for its head-turn photos, and finishing it (saved and shown, with or without depth).
import type { FrontView } from '../../pipeline/headTurn';
import { readingWithDepth } from '../../pipeline/headTurn';
import type { RawScores } from '../../pipeline/scores';
import { saveReading } from '../../saved/savedResults';
import { clearCurrentResult, getCurrentResult } from '../currentResult';
import { finishReading, getPendingReading, setPendingReading, type PendingReading } from '../pendingReading';

jest.mock('../../saved/savedResults', () => ({ saveReading: jest.fn() }));
// The depth reading is the real one; headTurn's Skia-bound steps are not needed here.
jest.mock('../../pipeline/faceCrop', () => ({ cropFace: jest.fn() }));
jest.mock('../../pipeline/visibility', () => ({ estimatePose: jest.fn(), estimateVisibility: jest.fn() }));
jest.mock('../../pipeline/faceGeometry', () => ({ measureOpenness: jest.fn() }));
jest.mock('../../pipeline/landmarks', () => ({ findFace: jest.fn() }));

const scores: RawScores = { warmCool: -0.3, lightDeep: 0.4, lightDeepWithoutLipScale: 0.4, pigment: 30 };
const front = { scores, landmarks: [], width: 1, height: 1, brightness: 0.5, yawDegrees: 0 } as FrontView;
const outcomeReading = { point: { warmCool: -0.3, lightDeep: 0.4 }, season: 'Spring', variant: 'Light Spring', secondaryVariant: 'Warm Spring', subDescriptor: '', paragraph: '' };
const outcome = { status: 'accepted', reading: outcomeReading, confidence: 80, hints: [], notes: [] } as unknown as PendingReading['outcome'];
const reading = (changes: Partial<PendingReading> = {}): PendingReading => ({
  outcome,
  ms: 123,
  thumbnail: new Uint8Array([1]),
  face: null,
  front,
  focal35: 30,
  ...changes,
});

const save = jest.mocked(saveReading);

beforeEach(() => {
  jest.clearAllMocks();
  clearCurrentResult();
  save.mockReturnValue({ id: 'abc', name: 'Light Spring', face: null } as unknown as ReturnType<typeof saveReading>);
});

test('a pending reading is kept until finished', () => {
  expect(getPendingReading()).toBeNull();
  const waiting = reading();
  setPendingReading(waiting);
  expect(getPendingReading()).toBe(waiting);
});

test('with a depth score: the reading is the depth-pulled one, saved and shown with the note', () => {
  setPendingReading(reading());
  finishReading(reading(), 1.5);
  const want = readingWithDepth(scores, 1.5);
  const shown = getCurrentResult()!;
  expect(shown.reading).toEqual(want);
  expect(shown.reading.point.lightDeep).toBeLessThan(outcomeReading.point.lightDeep); // more depth, deeper
  expect(shown.depth).toEqual({ used: true, score: 1.5 });
  expect([shown.ms, shown.savedId, shown.name, shown.face]).toEqual([123, 'abc', 'Light Spring', null]);
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ reading: want, depth: { used: true, score: 1.5 } }), { thumbnail: new Uint8Array([1]), face: null });
  expect(getPendingReading()).toBeNull();
});

test('a score of 0 is still a score', () => {
  finishReading(reading(), 0);
  expect(getCurrentResult()!.depth).toEqual({ used: true, score: 0 });
  expect(getCurrentResult()!.reading).toEqual(readingWithDepth(scores, 0));
});

test('without a score (skipped on an upload): the photo\'s own reading, noted as without depth', () => {
  finishReading(reading(), null);
  expect(getCurrentResult()!.reading).toBe(outcomeReading);
  expect(getCurrentResult()!.depth).toEqual({ used: false });
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ reading: outcomeReading, depth: { used: false } }), expect.anything());
});

test('a score but no front view cannot be used: noted as without depth, reading unchanged', () => {
  finishReading(reading({ front: null }), 1);
  expect(getCurrentResult()!.reading).toBe(outcomeReading);
  expect(getCurrentResult()!.depth).toEqual({ used: false });
});

test('depth not asked (the step is off): no depth note at all', () => {
  finishReading(reading(), null, false);
  expect(getCurrentResult()!.depth).toBeUndefined();
  expect(getCurrentResult()!.reading).toBe(outcomeReading);
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ depth: undefined }), expect.anything());
});

test('a failing save still shows the result, without a saved id', () => {
  save.mockImplementationOnce(() => {
    throw new Error('disk full');
  });
  setPendingReading(reading());
  expect(() => finishReading(reading(), 1)).not.toThrow();
  const shown = getCurrentResult()!;
  expect([shown.savedId, shown.name, shown.face]).toEqual([undefined, undefined, null]);
  expect(shown.reading).toEqual(readingWithDepth(scores, 1));
  expect(getPendingReading()).toBeNull();
});
