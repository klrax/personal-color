// D10: schema 3 adds `depth`; older files (versions 1 and 2) still read, with no depth note.
import type { PhotoOutcome } from '../../pipeline/assess';
import { listSaved, saveReading, SCHEMA_VERSION, savedToResult } from '../savedResults';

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
    moveSync(to: File, options?: { overwrite?: boolean }) {
      if (mockDisk.has(to.uri) && !options?.overwrite) throw new Error('exists');
      mockDisk.set(to.uri, mockDisk.get(this.uri)!);
      mockDisk.delete(this.uri);
    }
    delete() {
      mockDisk.delete(this.uri);
    }
  }
  return { File, Directory, Paths: { document: new Directory('docs') } };
});

type Accepted = Extract<PhotoOutcome, { status: 'accepted' }>;
const outcome = { status: 'accepted', reading: { point: { warmCool: 0, lightDeep: 0 }, variant: 'Light Spring' }, confidence: 80, hints: [], notes: [] } as unknown as Accepted;
const JSON_FILE = 'docs/saved-results.json';
const none = { thumbnail: null, face: null };
const record = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, savedAt: '2026-11-01T10:00:00.000Z', pipelineVersion: 'x', confidence: 80, reading: outcome.reading, hints: [], notes: [], thumbnail: null, ...extra });

beforeEach(() => mockDisk.clear());

test('the schema is 3', () => expect(SCHEMA_VERSION).toBe(3));

test.each([
  ['with depth', { used: true, score: 0.8 }],
  ['without depth', { used: false }],
])('a reading saved %s keeps its note', (_, depth) => {
  const saved = saveReading({ ...outcome, depth } as Accepted & { depth: never }, none);
  expect(saved.depth).toEqual(depth);
  expect(listSaved()[0].depth).toEqual(depth);
  expect(savedToResult(listSaved()[0]).depth).toEqual(depth);
});

test('a reading saved without a note (the step was off) has depth null, and reopens with none', () => {
  const saved = saveReading(outcome, none);
  expect(saved.depth).toBeNull();
  expect(listSaved()[0].depth).toBeNull();
  expect(savedToResult(listSaved()[0]).depth).toBeUndefined();
});

test.each([1, 2])('a version %s file still reads: no depth, no face photo (when it had none)', (version) => {
  mockDisk.set(JSON_FILE, JSON.stringify({ schemaVersion: version, results: [record('old', { schemaVersion: version })] }));
  const [entry] = listSaved();
  expect(entry).toMatchObject({ id: 'old', depth: null, face: null });
  expect(mockDisk.has(`${JSON_FILE}.bak`)).toBe(false);
});

test('a version 3 file reads its depth note; a new save keeps the older entries beside it', () => {
  mockDisk.set(JSON_FILE, JSON.stringify({ schemaVersion: 3, results: [record('kept', { depth: { used: true, score: 1 } })] }));
  saveReading(outcome, none);
  const ids = listSaved();
  expect(ids).toHaveLength(2);
  expect(ids[1]).toMatchObject({ id: 'kept', depth: { used: true, score: 1 } });
  expect(JSON.parse(mockDisk.get(JSON_FILE) as string).schemaVersion).toBe(3);
});

test('version 4 is not readable yet (kept aside)', () => {
  mockDisk.set(JSON_FILE, JSON.stringify({ schemaVersion: 4, results: [] }));
  expect(listSaved()).toEqual([]);
  expect(mockDisk.has(`${JSON_FILE}.bak`)).toBe(true);
});
