// The camera's temporary file: decoded through loadPhoto as a file:// URI, then deleted, also when
// decoding fails.
import { loadPhoto } from '../loadPhoto';
import { loadCapturedPhoto } from '../takePhoto';

jest.mock('../loadPhoto', () => ({ loadPhoto: jest.fn() }));
const mockDeleted: string[] = [];
jest.mock('expo-file-system', () => ({
  File: class {
    mockUri: string;
    constructor(mockUri: string) {
      this.mockUri = mockUri;
    }
    delete() {
      mockDeleted.push(this.mockUri);
    }
  },
}));

const load = loadPhoto as jest.Mock;
beforeEach(() => {
  load.mockReset();
  mockDeleted.length = 0;
});

test('a plain path is read as a file:// URI and the file is deleted afterwards', async () => {
  load.mockResolvedValueOnce({ ok: false, reason: 'unsupported-format' });
  await expect(loadCapturedPhoto('/data/cache/selfie.jpg')).resolves.toEqual({ ok: false, reason: 'unsupported-format' });
  expect(load).toHaveBeenCalledWith('file:///data/cache/selfie.jpg');
  expect(mockDeleted).toEqual(['file:///data/cache/selfie.jpg']);
});

test('a file:// path is kept as is; the file is deleted even when reading throws', async () => {
  load.mockRejectedValueOnce(new Error('unreadable'));
  await expect(loadCapturedPhoto('file:///tmp/selfie.jpg')).rejects.toThrow('unreadable');
  expect(mockDeleted).toEqual(['file:///tmp/selfie.jpg']);
});
