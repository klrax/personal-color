// Saved readings on an in-memory stand-in for the phone's documents folder.
import type { PhotoOutcome } from '../../pipeline/assess';
import { PIPELINE_VERSION } from '../../pipeline/config';
import { deleteSaved, listSaved, renameSaved, saveReading, SCHEMA_VERSION, savedToResult } from '../savedResults';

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
const outcome = (variant: string, confidence = 80) =>
  ({
    status: 'accepted',
    reading: { point: { warmCool: -0.4, lightDeep: 0.6 }, season: 'Spring', variant, secondaryVariant: 'Warm Spring', subDescriptor: '', paragraph: '' },
    confidence,
    hints: ['side-light'],
    notes: [],
  }) as unknown as Accepted;
const JSON_FILE = 'docs/saved-results.json';

beforeEach(() => mockDisk.clear());

test('a reading is saved under its sub-season with both versions and its thumbnail; newest first', () => {
  const first = saveReading(outcome('Light Spring'), { thumbnail: new Uint8Array([7]), face: null }, new Date('2026-11-01T10:00:00Z'));
  const second = saveReading(outcome('Deep Autumn', 70), { thumbnail: null, face: null }, new Date('2026-11-02T10:00:00Z'));
  expect(listSaved().map((entry) => entry.name)).toEqual(['Deep Autumn', 'Light Spring']);
  expect(first).toMatchObject({ schemaVersion: SCHEMA_VERSION, pipelineVersion: PIPELINE_VERSION, savedAt: '2026-11-01T10:00:00.000Z', confidence: 80, hints: ['side-light'] });
  expect(first.thumbnail).toBe(`docs/saved/${first.id}.jpg`);
  expect(mockDisk.get(first.thumbnail!)).toEqual(new Uint8Array([7]));
  expect(second.thumbnail).toBeNull();
  expect(first.id).not.toBe(second.id);
  // Written through a temporary file, which is gone afterwards.
  expect(mockDisk.has(`${JSON_FILE}.tmp`)).toBe(false);
  expect(JSON.parse(mockDisk.get(JSON_FILE) as string).schemaVersion).toBe(SCHEMA_VERSION);
});

test('rename changes only that reading', () => {
  const a = saveReading(outcome('Light Spring'), { thumbnail: null, face: null });
  saveReading(outcome('Deep Autumn'), { thumbnail: null, face: null });
  renameSaved(a.id, 'Mom');
  expect(listSaved().map((entry) => entry.name)).toEqual(['Deep Autumn', 'Mom']);
});

test('delete removes the reading and its thumbnail', () => {
  const a = saveReading(outcome('Light Spring'), { thumbnail: new Uint8Array([7]), face: null });
  const b = saveReading(outcome('Deep Autumn'), { thumbnail: new Uint8Array([8]), face: null });
  deleteSaved(a.id);
  expect(listSaved().map((entry) => entry.id)).toEqual([b.id]);
  expect(mockDisk.has(a.thumbnail!)).toBe(false);
  expect(mockDisk.has(b.thumbnail!)).toBe(true);
});

test.each([
  ['a broken file', '{"schemaVersion": 1, "results": [ {'],
  ['a newer schema', JSON.stringify({ schemaVersion: SCHEMA_VERSION + 1, results: [] })],
])('%s reads as empty and is kept aside as .bak, not overwritten', (_, content) => {
  mockDisk.set(JSON_FILE, content);
  expect(listSaved()).toEqual([]);
  expect(mockDisk.get(`${JSON_FILE}.bak`)).toBe(content);
  saveReading(outcome('Light Spring'), { thumbnail: null, face: null });
  expect(mockDisk.get(`${JSON_FILE}.bak`)).toBe(content);
  expect(listSaved()).toHaveLength(1);
});

test('a saved reading reopens on Results as it was read', () => {
  const saved = saveReading(outcome('Light Spring'), { thumbnail: null, face: null });
  expect(savedToResult(listSaved()[0])).toEqual({ ...outcome('Light Spring'), savedId: saved.id, name: 'Light Spring', face: null });
});

const features = { lips: [{ x: 1, y: 2 }], leftEye: [], rightEye: [], leftEyebrow: [], rightEyebrow: [] };

test('the face photo is stored next to the reading with its feature outlines, and deleted with it', () => {
  const saved = saveReading(outcome('Light Spring'), { thumbnail: null, face: { jpeg: new Uint8Array([9]), width: 600, height: 720, features } });
  expect(saved.face).toEqual({ uri: `docs/saved/${saved.id}-face.jpg`, width: 600, height: 720, features });
  expect(mockDisk.get(saved.face!.uri)).toEqual(new Uint8Array([9]));
  expect(listSaved()[0].face).toEqual(saved.face);
  expect(savedToResult(listSaved()[0]).face).toEqual(saved.face);
  deleteSaved(saved.id);
  expect(mockDisk.has(saved.face!.uri)).toBe(false);
});

test('version 1 files (before the face photo) still read, without a face', () => {
  const v1 = { schemaVersion: 1, results: [{ ...saveReading(outcome('Light Spring'), { thumbnail: null, face: null }), schemaVersion: 1, face: undefined }] };
  mockDisk.set(JSON_FILE, JSON.stringify(v1));
  expect(listSaved()).toHaveLength(1);
  expect(listSaved()[0].face).toBeNull();
  expect(mockDisk.has(`${JSON_FILE}.bak`)).toBe(false);
});
