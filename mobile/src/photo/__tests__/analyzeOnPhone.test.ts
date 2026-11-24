import type { SkImage } from '@shopify/react-native-skia';
import { loadTensorflowModel } from 'react-native-fast-tflite';
import { analyzePhoto } from '../../pipeline/analyze';
import { assessPhoto } from '../../pipeline/assess';
import { frontView } from '../../pipeline/headTurn';
import { facePhoto, faceThumbnail } from '../../saved/thumbnail';

jest.mock('react-native-fast-tflite', () => ({ loadTensorflowModel: jest.fn() }));
// The model files are bundled assets (Metro resolves them to ids; Jest can't read them).
jest.mock('../../../assets/models/face_detector.tflite', () => 1);
jest.mock('../../../assets/models/face_landmarks_detector.tflite', () => 2);
jest.mock('../../pipeline/analyze', () => ({ analyzePhoto: jest.fn(() => ({ status: 'no-face' })) }));
jest.mock('../../pipeline/assess', () => ({ assessPhoto: jest.fn(() => ({ status: 'rejected', reason: 'no-face' })) }));
jest.mock('../../pipeline/headTurn', () => ({ frontView: jest.fn(() => 'front') }));
jest.mock('../../saved/thumbnail', () => ({ faceThumbnail: jest.fn(() => new Uint8Array([1, 2, 3])), facePhoto: jest.fn(() => 'face') }));

const load = loadTensorflowModel as jest.Mock;
const image = { width: () => 640, height: () => 480 } as unknown as SkImage;
const camera = { cameraPhoto: true };

// A fresh module each test, so its model cache starts empty.
const fresh = () => {
  let module: typeof import('../analyzeOnPhone') | undefined;
  jest.isolateModules(() => {
    module = require('../analyzeOnPhone');
  });
  return module!;
};

beforeEach(() => jest.clearAllMocks());

test('the models load once and serve every later reading', async () => {
  load.mockResolvedValueOnce('detector').mockResolvedValueOnce('landmarker');
  const { analyzeOnPhone } = fresh();
  await analyzeOnPhone(image, camera);
  await analyzeOnPhone(image, camera);
  expect(load.mock.calls).toEqual([[1, []], [2, []]]);
  expect(analyzePhoto).toHaveBeenLastCalledWith({ detector: 'detector', landmarker: 'landmarker' }, image);
});

test('the outcome is the assessment of the analysis, with its time', async () => {
  load.mockResolvedValue('model');
  const result = await fresh().analyzeOnPhone(image, camera);
  expect(assessPhoto).toHaveBeenCalledWith({ status: 'no-face' }, camera);
  expect(result.outcome).toEqual({ status: 'rejected', reason: 'no-face' });
  expect(result.ms).toBeGreaterThanOrEqual(0);
  expect(result.thumbnail).toBeNull();
  expect(result.face).toBeNull();
  expect(faceThumbnail).not.toHaveBeenCalled();
  expect(result.front).toBeNull(); // D10: nothing for the head-turn step from a photo that isn't accepted
  expect(frontView).not.toHaveBeenCalled();
});

test('an accepted reading also gets its face thumbnail and face photo, from the analysis crop', async () => {
  load.mockResolvedValue('model');
  const crop = { pixels: new Uint8Array(4), width: 1, height: 1 };
  jest.mocked(analyzePhoto).mockReturnValueOnce({ status: 'analyzed', crop } as unknown as ReturnType<typeof analyzePhoto>);
  jest.mocked(assessPhoto).mockReturnValueOnce({ status: 'accepted' } as unknown as ReturnType<typeof assessPhoto>);
  const result = await fresh().analyzeOnPhone(image, camera);
  expect(faceThumbnail).toHaveBeenCalledWith(crop);
  expect(result.thumbnail).toEqual(new Uint8Array([1, 2, 3]));
  expect(facePhoto).toHaveBeenCalledWith(crop);
  expect(result.face).toBe('face');
  // D10: the head-turn step's front view, from the analysis and the photo's size.
  expect(frontView).toHaveBeenCalledWith({ status: 'analyzed', crop }, 640, 480);
  expect(result.front).toBe('front');
});

test('an accepted outcome whose analysis is not "analyzed" keeps nothing, front view included', async () => {
  load.mockResolvedValue('model');
  jest.mocked(assessPhoto).mockReturnValueOnce({ status: 'accepted' } as unknown as ReturnType<typeof assessPhoto>);
  const result = await fresh().analyzeOnPhone(image, camera);
  expect([result.thumbnail, result.face, result.front]).toEqual([null, null, null]);
});

test('a failed load is tried again next time', async () => {
  load.mockRejectedValueOnce(new Error('no file')).mockResolvedValue('model');
  const { analyzeOnPhone } = fresh();
  await expect(analyzeOnPhone(image, camera)).rejects.toThrow('no file');
  await analyzeOnPhone(image, camera);
  expect(load.mock.calls.length).toBeGreaterThanOrEqual(3);
});
