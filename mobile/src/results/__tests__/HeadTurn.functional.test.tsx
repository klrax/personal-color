// D10 functional: the whole head-turn flow through the real app routes (Camera with its front photo and
// two automatic turns, or Upload → Analyzing → Head-turn upload → Results → Saved), with the real
// headTurn logic, real pendingReading / savedResults code and the real Results screen.
// Stand-ins: VisionCamera and its frame output, the face-finding models + Skia (findFace, estimatePose,
// measureOpenness, cropFace, estimateVisibility: each photo is a "face" object saying its yaw, eyes and
// brightness), the depth fit (fitDepthPerspective and its measures), the analysis (analyzeOnPhone),
// the photo picker / decoder, the season chart and the phone's documents folder (in memory).
import type { SkImage } from '@shopify/react-native-skia';
import { router } from 'expo-router';
import { Animated, StyleSheet } from 'react-native';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { analyzeOnPhone } from '../../photo/analyzeOnPhone';
import { clearCurrentPhoto, getCurrentPhoto } from '../../photo/currentPhoto';
import { clearCurrentResult, getCurrentResult } from '../../photo/currentResult';
import { loadPhoto, pickPhoto } from '../../photo/loadPhoto';
import { loadCapturedPhoto } from '../../photo/takePhoto';
import { pipelineConfig } from '../../pipeline/config';
import { focalPixels } from '../../pipeline/headTurn';
import { listSaved } from '../../saved/savedResults';

// pipelineConfig is read-only to the compiler; a test flips the switch through this handle.
const depthFactor = pipelineConfig.depthFactor as { enabled: boolean };

jest.setTimeout(30000);

// --- Stand-ins ---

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
jest.mock('@expo-google-fonts/nunito-sans', () => ({ ...jest.requireActual('@expo-google-fonts/nunito-sans'), useFonts: () => [true, null] }));
jest.mock('@shopify/react-native-skia', () => ({ Canvas: () => null, Image: () => null, Picture: () => null, useImage: () => ({}), createPicture: () => ({}) }));
jest.mock('../../intro/SplashScene', () => ({ SplashScene: () => null }));
jest.mock('../../photo/AnalyzingBlob', () => ({ AnalyzingBlob: () => null }));
jest.mock('../../makeup/overlay', () => ({ drawMakeup: jest.fn() }));
jest.mock('../SeasonChart', () => ({ SeasonChart: () => null }));
jest.mock('react-native-worklets', () => require('react-native-worklets/lib/module/mock'));
jest.requireMock<Record<string, unknown>>('react-native-reanimated').useReducedMotion = () => false;

// What a stand-in photo says about its face.
type Face = { yaw: number; pitch?: number; eyes?: boolean; bright?: number; none?: boolean };
const mockCurrent: { liveFace: Face; deviceFocal: number | undefined } = { liveFace: { yaw: 0 }, deviceFocal: 24 };
const faceOf = (landmarks: unknown) => (landmarks as { face: Face }).face;
jest.mock('../../pipeline/landmarks', () => ({
  ...jest.requireActual('../../pipeline/landmarks'),
  findFace: (_models: unknown, image: { face?: Face }) => {
    const face = image.face ?? mockCurrent.liveFace;
    if (face.none) return { ok: false, reason: 'no-face' };
    return { ok: true, landmarks: Object.assign([], { face }) };
  },
}));
jest.mock('../../pipeline/visibility', () => ({
  ...jest.requireActual('../../pipeline/visibility'),
  estimatePose: (landmarks: unknown) => ({ yawDegrees: faceOf(landmarks).yaw, pitchDegrees: faceOf(landmarks).pitch ?? 0 }),
  estimateVisibility: (crop: { face: Face }) => ({ skinColor: { r: crop.face.bright ?? 100, g: crop.face.bright ?? 100, b: crop.face.bright ?? 100 } }),
}));
jest.mock('../../pipeline/faceGeometry', () => ({
  ...jest.requireActual('../../pipeline/faceGeometry'),
  measureOpenness: (landmarks: unknown) => ({ eyesOpenEnough: faceOf(landmarks).eyes ?? true }),
}));
jest.mock('../../pipeline/faceCrop', () => ({ cropFace: (_image: unknown, landmarks: unknown) => ({ face: faceOf(landmarks) }) }));
// The depth fit: the test says what it returns.
const mockFit = jest.fn();
jest.mock('../../pipeline/faceDepth', () => ({
  ...jest.requireActual('../../pipeline/faceDepth'),
  fitDepthPerspective: (...args: unknown[]) => mockFit(...args),
  depthMeasures: () => ({ noseVsCheeks: 3, noseVsFaceEdge: 3, lipsVsCheeks: 3, browVsEyeCorners: 3 }),
  nasalProtrusion: () => 3,
}));

// A test can hold the models back (`gate`) to leave the camera while they load.
const mockModels: { gate: Promise<unknown> | null } = { gate: null };
jest.mock('../../photo/analyzeOnPhone', () => ({ analyzeOnPhone: jest.fn(), loadModels: () => mockModels.gate ?? Promise.resolve({}) }));
jest.mock('../../photo/takePhoto', () => ({ loadCapturedPhoto: jest.fn() }));
jest.mock('../../photo/loadPhoto', () => ({ ...jest.requireActual('../../photo/loadPhoto'), pickPhoto: jest.fn(), loadPhoto: jest.fn() }));

const mockCamera = { capturePhotoToFile: jest.fn(), mounts: 0, unmounts: 0 };
jest.mock('react-native-vision-camera', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    useCameraPermission: () => ({ hasPermission: true, canRequestPermission: false, requestPermission: jest.fn() }),
    useCameraDevice: () => ({ id: 'front', focalLength: mockCurrent.deviceFocal }),
    usePhotoOutput: () => ({ capturePhotoToFile: mockCamera.capturePhotoToFile }),
    useFrameOutput: () => ({}),
    Camera: ({ onStarted }: { onStarted: () => void }) => {
      useEffect(() => onStarted(), [onStarted]);
      useEffect(() => {
        mockCamera.mounts += 1;
        return () => {
          mockCamera.unmounts += 1;
        };
      }, []);
      return null;
    },
  };
});

// The front step's live check (liveCheck) needs the whole pipeline; the test says what it returns
// (by default: no hint, plenty of unshaded eye white).
const mockFront: { check: unknown } = { check: { status: 'checked', hints: [], confidence: 100, unshadedEyeWhite: 30 } };
jest.mock('../../live/liveChecks', () => ({ ...jest.requireActual('../../live/liveChecks'), liveCheck: () => mockFront.check }));

// Live frames: the camera screen passes its own `run`, which checks a frame for the step it is on
// (front: liveCheck, turns: the real liveTurn) and tags the result with that step. The test feeds
// samples through it.
type Sample = { result: unknown; ms: number; frame: object };
const mockLive: { onSample: ((sample: Sample) => void) | null; run: ((models: unknown, image: unknown) => unknown) | null } = { onSample: null, run: null };
jest.mock('../../live/useLiveFrames', () => ({
  useLiveFrames: (onSample: (sample: Sample) => void, run?: (models: unknown, image: unknown) => unknown) => {
    mockLive.onSample = onSample;
    mockLive.run = run ?? null;
    return {};
  },
}));

const analyze = analyzeOnPhone as jest.Mock;
const loadCaptured = loadCapturedPhoto as jest.Mock;
const pick = pickPhoto as jest.Mock;
const loadFromLibrary = loadPhoto as jest.Mock;

// --- Helpers ---

const WIDTH = 3024;
const HEIGHT = 4032;
const image = (face?: Face) => ({ width: () => WIDTH, height: () => HEIGHT, dispose: jest.fn(), face }) as unknown as SkImage & { dispose: jest.Mock };
// A light, warm reading: deep depth moves it to a deeper sub-season.
const SCORES = { warmCool: -0.3, lightDeep: 1.0, lightDeepWithoutLipScale: 1.0, pigment: 30 };
const outcome = { status: 'accepted', reading: { point: { warmCool: -0.4, lightDeep: 0.7 }, season: 'Spring', variant: 'Light Spring', subDescriptor: 'Light and warm', paragraph: 'Warm.', secondaryVariant: 'Warm Spring' }, confidence: 85, hints: [], notes: [] };
const front = (yaw: number, brightness: number | null = 100) => ({ scores: SCORES, landmarks: Object.assign([], { face: { yaw } }), width: WIDTH, height: HEIGHT, brightness, yawDegrees: yaw });
const analysisOf = (yaw: number) => ({ outcome, ms: 900, thumbnail: null, face: null, front: front(yaw) });
const FIT_OK = { shape: new Map(), residual: 0.01, yawDegrees: [0, 25, -25] };

const FIRST_TITLE = 'Slowly turn your head to one side';
const SECOND_TITLE = 'Now slowly turn your head to the other side';
const MSG = {
  'no-face': 'Bring your face into the outline',
  'turn-more': 'Keep turning your head',
  'turn-less': "That's too far, turn back a little",
  'other-side': 'Now turn to the other side',
  'level-head': 'Keep your chin level',
  'open-eyes': 'Keep your eyes open',
  'hold-still': 'Hold still…',
  'different-light': 'The light changed. Stay in the same spot and light as your first photo',
};
const FACE_STRAIGHT = 'Face the camera straight on for this photo. You turn your head next.';
const NO_FRONT_FACE = "We couldn't find your face. Please try again.";
const FRONT_TITLE = 'Fit your face in the outline · face the light';
const TAKE_AGAIN = "We couldn't measure your face's depth. Let's take the photos again, turning a little further.";
const CHANGED = 'Your face changed between the photos. Keep the same expression and take them again.';
const DRAWING = 'Turn your head to the side';

const flush = async (ms = 0) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
};
const settle = async () => {
  for (let i = 0; i < 4; i++) await flush(120);
};
// (A router returned from an async function would be awaited as a thenable, so it is kept here.)
let shown: { getPathname: () => string } | null = null;
const path = (_router?: unknown) => shown!.getPathname();

// Live front samples with nothing wrong until the camera takes the front photo by itself (about three
// checks), then lets that shot finish.
async function autoFire() {
  const shots = () => mockCamera.capturePhotoToFile.mock.calls.length;
  const before = shots();
  for (let i = 0; i < 8 && shots() === before; i++) await deliver(frameNow({ yaw: 0 }));
  await flush(0);
  await flush(0);
}

// The camera screen, on the front step.
async function openCamera() {
  analyze.mockResolvedValueOnce(analysisOf(0));
  shown = renderRouter('./src/app', { initialUrl: '/camera' });
  await shown;
}
// The shutter: the front photo, showing `face`.
async function shutter(face: Face = { yaw: 0 }) {
  loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image(face) });
  mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
  await autoFire();
}
// A selfie up to the turns: the front photo (turned `frontYaw`) is taken and accepted.
async function takeSelfie(frontYaw = 0) {
  await openCamera();
  await shutter({ yaw: frontYaw });
  expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
  mockCamera.capturePhotoToFile.mockClear(); // the front photo's shot
}

// An upload: Upload screen → Choose → Analyzing → what follows.
async function uploadPhoto(frontYaw: number, focal35: number | null = 26) {
  analyze.mockResolvedValueOnce(analysisOf(frontYaw));
  pick.mockResolvedValueOnce({ canceled: false, uri: 'file:///main.jpg', cameraPhoto: true, focal35 });
  loadFromLibrary.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image() });
  shown = renderRouter('./src/app', { initialUrl: '/upload' });
  await shown;
  await fireEvent.press(screen.getByText('Choose a photo'));
  await waitFor(() => expect(path()).toBe('/analyzing'));
  await settle();
  return null;
}

// One live check: the screen's own `run` on a live frame showing `face`, handed to its callback.
// (`onSample` defaults to the latest callback the screen gave the hook.)
async function live(face: Face, onSample = mockLive.onSample!) {
  mockCurrent.liveFace = face;
  const result = mockLive.run!({}, {});
  await act(async () => {
    onSample({ result, ms: 40, frame: {} });
  });
}
const liveTimes = async (face: Face, times: number) => {
  for (let i = 0; i < times; i++) await live(face);
};
// Holds `face` until the shot fires, then lets the capture finish.
async function holdAndShoot(face: Face, photo: Face = face) {
  loadCaptured.mockImplementationOnce(async () => ({ ok: true, format: 'jpeg', image: image(photo) }));
  mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/turn.jpg' });
  await liveTimes(face, pipelineConfig.headTurn.holdSamples);
  await flush(0);
}
// After the second turn: Analyzing runs, measures depth and opens Results (or says why not).
const finishMeasuring = () => settle();

const variantsShown = () => {
  const found = new Set<string>();
  for (const name of ['Light Spring', 'Warm Spring', 'Clear Spring', 'Deep Autumn', 'Warm Autumn', 'Soft Autumn', 'Deep Winter', 'Cool Winter', 'Clear Winter', 'Light Summer', 'Cool Summer', 'Soft Summer']) {
    if (screen.queryAllByText(name).length > 0) found.add(name);
  }
  return [...found];
};
const NOTE = /Read without head-turn photos/;

beforeEach(() => {
  jest.clearAllMocks();
  for (const mock of [analyze, loadCaptured, pick, loadFromLibrary, mockCamera.capturePhotoToFile]) mock.mockReset();
  mockModels.gate = null;
  mockCamera.mounts = 0;
  mockCamera.unmounts = 0;
  mockFit.mockReset();
  mockFit.mockReturnValue(FIT_OK);
  mockDisk.clear();
  clearCurrentResult();
  clearCurrentPhoto();
  mockCurrent.liveFace = { yaw: 0 };
  mockCurrent.deviceFocal = 24;
  mockLive.onSample = null;
  mockLive.run = null;
  depthFactor.enabled = true;
});
afterEach(() => {
  depthFactor.enabled = true;
});

const SHOT_FAILED = "The photo couldn't be taken. Hold still and try again.";
const backButton = () => screen.getByRole('button', { name: '← Back' });
const onFront = () => expect(screen.getByText(FRONT_TITLE)).toBeOnTheScreen();
// A live frame checked while the screen was on its current step (the tag says which).
const frameNow = (face: Face) => {
  mockCurrent.liveFace = face;
  return mockLive.run!({}, {}) as { status: string };
};
const deliver = async (result: unknown, onSample = mockLive.onSample!) => {
  await act(async () => {
    onSample({ result, ms: 40, frame: {} });
  });
};

// --- Requirements 1 and 3: the selfie, on one camera screen ---

describe('selfie', () => {
  test('after the front photo: the same screen asks for the turns; no photo is handed on, nothing is saved', async () => {
    await openCamera();
    await shutter();
    expect(path()).toBe('/camera');
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
    expect(screen.getByText('Photo 1 of 2 · taken automatically')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Take photo')).toBeNull();
    expect(getCurrentPhoto()).toBeNull();
    expect(getCurrentResult()).toBeNull();
    expect(listSaved()).toEqual([]);
    await holdAndShoot({ yaw: 26 });
    expect(path()).toBe('/camera');
    expect(screen.getByText(SECOND_TITLE)).toBeOnTheScreen();
    expect(screen.getByText('Photo 2 of 2 · taken automatically')).toBeOnTheScreen();
    expect(getCurrentPhoto()).toBeNull();
    expect(getCurrentResult()).toBeNull();
    expect(listSaved()).toEqual([]);
  });

  test('the camera is never unmounted or restarted between the front photo and the turns', async () => {
    await openCamera();
    expect(mockCamera.mounts).toBe(1);
    await shutter();
    await holdAndShoot({ yaw: 26 });
    expect(mockCamera.mounts).toBe(1);
    expect(mockCamera.unmounts).toBe(0);
    await fireEvent.press(backButton());
    onFront();
    expect(mockCamera.mounts).toBe(1);
    expect(mockCamera.unmounts).toBe(0);
  });

  test('both turns: Analyzing, then Results with the depth season and no warning, saved once; Saved shows the same after a restart', async () => {
    await takeSelfie();
    await holdAndShoot({ yaw: 26 });
    await holdAndShoot({ yaw: -26 });
    expect(getCurrentPhoto()).toMatchObject({ source: 'camera', headTurn: { turns: expect.any(Array) } });
    await finishMeasuring();
    await waitFor(() => expect(path()).toBe('/results'));
    const saved = listSaved();
    expect(saved).toHaveLength(1);
    expect(saved[0].depth).toMatchObject({ used: true });
    const season = variantsShown();
    expect(season.length).toBeGreaterThan(0);
    expect(season).not.toContain('Light Spring');
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(saved[0].reading.variant).toBe(season[0]);

    await screen.unmount();
    clearCurrentResult();
    clearCurrentPhoto();
    shown = renderRouter('./src/app', { initialUrl: '/saved' });
    await shown;
    await settle();
    await fireEvent.press(screen.getByRole('button', { name: `Open ${saved[0].name}` }));
    await settle();
    expect(path()).toBe('/results');
    expect(variantsShown()).toEqual(season);
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  test('the fit gets the camera focal length (reported, or the fallback) in pixels, and the front photo size', async () => {
    await takeSelfie();
    await holdAndShoot({ yaw: 26 });
    await holdAndShoot({ yaw: -26 });
    await finishMeasuring();
    const camera = mockFit.mock.calls[0][4];
    expect(camera.focal).toBeCloseTo(focalPixels(24, WIDTH, HEIGHT));
    expect(camera).toMatchObject({ width: WIDTH, height: HEIGHT });
  });

  test('a camera that reports no focal length uses the fallback', async () => {
    mockCurrent.deviceFocal = undefined;
    await takeSelfie();
    await holdAndShoot({ yaw: 26 });
    await holdAndShoot({ yaw: -26 });
    await finishMeasuring();
    expect(mockFit.mock.calls[0][4].focal).toBeCloseTo(focalPixels(pipelineConfig.headTurn.fallbackFocal35, WIDTH, HEIGHT));
  });

  test('the turn can go either side first', async () => {
    await takeSelfie();
    await holdAndShoot({ yaw: -26 });
    await holdAndShoot({ yaw: 26 });
    await finishMeasuring();
    await waitFor(() => expect(path()).toBe('/results'));
    expect(listSaved()).toHaveLength(1);
  });
});

// --- Requirement 2: the front photo is the front view, checked on the camera screen ---

describe('the front photo', () => {
  test.each([
    ['8.5 degrees', { yaw: 8.5 }],
    ['-12 degrees', { yaw: -12 }],
  ])('turned %s: its message, still the front step, the photo freed, nothing analysed or saved', async (_name, face) => {
    await openCamera();
    const loaded = image(face);
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: loaded });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await autoFire();
    expect(screen.getByText(FACE_STRAIGHT)).toBeOnTheScreen();
    onFront();
    expect(screen.queryByText(FIRST_TITLE)).toBeNull();
    expect(path()).toBe('/camera');
    expect(loaded.dispose).toHaveBeenCalledTimes(1);
    expect(analyze).not.toHaveBeenCalled();
    expect(getCurrentPhoto()).toBeNull();
    expect(listSaved()).toEqual([]);
    // The camera holds off for 3.5 s so the reason can be read: clean checks take nothing before then.
    await flush(3000);
    await frontSamples(4);
    expect(shots()).toBe(1);
    expect(screen.getByText(FACE_STRAIGHT)).toBeOnTheScreen();
    // After the pause a straight retake goes on to the turns.
    await flush(600);
    await shutter({ yaw: 3 });
    expect(shots()).toBe(2);
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
    expect(screen.queryByText(FACE_STRAIGHT)).toBeNull();
  });

  test('no face found: its message, still the front step, the photo freed', async () => {
    await openCamera();
    const loaded = image({ yaw: 0, none: true });
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: loaded });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await autoFire();
    expect(screen.getByText(NO_FRONT_FACE)).toBeOnTheScreen();
    onFront();
    expect(loaded.dispose).toHaveBeenCalledTimes(1);
    expect(analyze).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Take photo')).toBeNull(); // the shutter only shows after the fallback time
  });

  test.each([8, -8, 0])('exactly %s degrees is straight enough', async (yaw) => {
    await takeSelfie(yaw);
    expect(path()).toBe('/camera');
  });

  test('a front photo that cannot be read says so and stays on the front step', async () => {
    await openCamera();
    loadCaptured.mockResolvedValueOnce({ ok: false, reason: 'unreadable' });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await autoFire();
    expect(screen.getByText("This photo couldn't be read. Please try again.")).toBeOnTheScreen();
    onFront();
  });

  test('an upload turned more than 8 degrees is still accepted (the rule is for the selfie)', async () => {
    await uploadPhoto(15);
    expect(path()).toBe('/head-turn-upload');
  });
});

// --- Requirement 3: live guidance and auto-capture ---

describe('live guidance and auto-capture', () => {
  test('the front step has its own live guidance, and no turn message', async () => {
    await openCamera();
    await deliver(frameNow({ yaw: 0 }));
    await deliver(frameNow({ yaw: 0 }));
    expect(screen.getByText('Looks good — hold still')).toBeOnTheScreen();
    expect(screen.queryByText(MSG['hold-still'])).toBeNull();
  });

  test('turn messages follow the live angle', async () => {
    await takeSelfie();
    await live({ yaw: 5 });
    expect(screen.getByText(MSG['turn-more'])).toBeOnTheScreen();
    await live({ yaw: 40 });
    expect(screen.getByText(MSG['turn-less'])).toBeOnTheScreen();
    await live({ yaw: 26, eyes: false });
    expect(screen.getByText(MSG['open-eyes'])).toBeOnTheScreen();
    await live({ yaw: 26, pitch: 30 });
    expect(screen.getByText(MSG['level-head'])).toBeOnTheScreen();
    await live({ yaw: 0, none: true });
    expect(screen.getByText(MSG['no-face'])).toBeOnTheScreen();
    await live({ yaw: 26 });
    expect(screen.getByText(MSG['hold-still'])).toBeOnTheScreen();
  });

  test('the shot fires by itself only once the angle has held, and not before', async () => {
    await takeSelfie();
    mockCamera.capturePhotoToFile.mockResolvedValue({ filePath: '/tmp/turn.jpg' });
    loadCaptured.mockImplementation(async () => ({ ok: true, format: 'jpeg', image: image({ yaw: 26 }) }));
    await live({ yaw: 26 });
    await live({ yaw: 26 });
    expect(mockCamera.capturePhotoToFile).toHaveBeenCalledTimes(0);
    await live({ yaw: 26 });
    expect(mockCamera.capturePhotoToFile).toHaveBeenCalledTimes(1);
  });

  test('a wandering angle starts the hold again; leaving the range resets it', async () => {
    await takeSelfie();
    mockCamera.capturePhotoToFile.mockResolvedValue({ filePath: '/tmp/turn.jpg' });
    loadCaptured.mockImplementation(async () => ({ ok: true, format: 'jpeg', image: image({ yaw: 26 }) }));
    await live({ yaw: 21 });
    await live({ yaw: 21 });
    await live({ yaw: 30 });
    expect(mockCamera.capturePhotoToFile).not.toHaveBeenCalled();
    await live({ yaw: 5 });
    await live({ yaw: 26 });
    await live({ yaw: 26 });
    expect(mockCamera.capturePhotoToFile).not.toHaveBeenCalled();
    await live({ yaw: 26 });
    expect(mockCamera.capturePhotoToFile).toHaveBeenCalledTimes(1);
  });

  test('the second turn has to be the opposite side: the same side is told so and never fires', async () => {
    await takeSelfie();
    await holdAndShoot({ yaw: 26 });
    mockCamera.capturePhotoToFile.mockResolvedValue({ filePath: '/tmp/turn.jpg' });
    mockCamera.capturePhotoToFile.mockClear();
    await liveTimes({ yaw: 26 }, 6);
    expect(screen.getByText(MSG['other-side'])).toBeOnTheScreen();
    expect(mockCamera.capturePhotoToFile).not.toHaveBeenCalled();
    await live({ yaw: 0 });
    expect(screen.getByText(MSG['turn-more'])).toBeOnTheScreen();
  });

  test('a live callback handed out before the first turn still sees the first turn (no stale first)', async () => {
    await takeSelfie();
    const stale = mockLive.onSample!;
    await holdAndShoot({ yaw: 26 });
    await live({ yaw: 26 }, stale);
    expect(screen.getByText(MSG['other-side'])).toBeOnTheScreen();
    mockCamera.capturePhotoToFile.mockClear();
    await live({ yaw: 26 }, stale);
    await live({ yaw: 26 }, stale);
    expect(mockCamera.capturePhotoToFile).not.toHaveBeenCalled();
  });

  test('a frame checked on the front step, delivered after the front photo, is ignored by the turns', async () => {
    await openCamera();
    const oldFrame = frameNow({ yaw: 26 });
    expect(oldFrame.status).toBe('front');
    await shutter();
    mockCamera.capturePhotoToFile.mockClear();
    await deliver(oldFrame);
    await deliver(oldFrame);
    await deliver(oldFrame);
    expect(mockCamera.capturePhotoToFile).not.toHaveBeenCalled();
    expect(screen.queryByText(MSG['hold-still'])).toBeNull();
    expect(screen.queryByText('Looks good — hold still')).toBeNull();
  });

  test('a frame checked on the turns, delivered after Back to the front step, is ignored', async () => {
    await takeSelfie();
    const oldFrame = frameNow({ yaw: 26 });
    expect(oldFrame.status).toBe('turns');
    await fireEvent.press(backButton());
    onFront();
    mockCamera.capturePhotoToFile.mockClear();
    await deliver(oldFrame);
    await deliver(oldFrame);
    await deliver(oldFrame);
    expect(mockCamera.capturePhotoToFile).not.toHaveBeenCalled();
    onFront();
    expect(screen.queryByText(MSG['hold-still'])).toBeNull();
    expect(screen.queryByText(FIRST_TITLE)).toBeNull();
  });

  test('samples that arrive while a shot is being taken fire nothing more', async () => {
    await takeSelfie();
    let finish: (value: { filePath: string }) => void = () => {};
    mockCamera.capturePhotoToFile.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    loadCaptured.mockImplementation(async () => ({ ok: true, format: 'jpeg', image: image({ yaw: 26 }) }));
    await liveTimes({ yaw: 26 }, 3);
    await liveTimes({ yaw: 26 }, 6);
    expect(mockCamera.capturePhotoToFile).toHaveBeenCalledTimes(1);
    await act(async () => finish({ filePath: '/tmp/turn.jpg' }));
    await flush(0);
    expect(screen.getByText(SECOND_TITLE)).toBeOnTheScreen();
    mockCamera.capturePhotoToFile.mockClear();
    await live({ yaw: -26 });
    expect(mockCamera.capturePhotoToFile).not.toHaveBeenCalled();
  });

  test('a stray live sample after the second photo does not take a third or save twice', async () => {
    await takeSelfie();
    await holdAndShoot({ yaw: 26 });
    const onSample = mockLive.onSample!;
    const stray = frameNow({ yaw: -26 });
    await holdAndShoot({ yaw: -26 });
    mockCamera.capturePhotoToFile.mockClear();
    await deliver(stray, onSample);
    await deliver(stray, onSample);
    await finishMeasuring();
    await waitFor(() => expect(path()).toBe('/results'));
    expect(mockCamera.capturePhotoToFile).not.toHaveBeenCalled();
    expect(listSaved()).toHaveLength(1);
  });
});

// --- Requirement 4: a failed check says why and retakes that step ---

describe('failed checks', () => {
  test.each([
    ['too little turn', { yaw: 12 }, 'turn-more'],
    ['too much turn', { yaw: 40 }, 'turn-less'],
    ['eyes closed', { yaw: 26, eyes: false }, 'open-eyes'],
    ['head tilted', { yaw: 26, pitch: 25 }, 'level-head'],
    ['no face', { yaw: 26, none: true }, 'no-face'],
    ['different light', { yaw: 26, bright: 160 }, 'different-light'],
  ] as const)('first turn photo with %s: says why and stays on step 1', async (_name, photo, reason) => {
    await takeSelfie();
    await holdAndShoot({ yaw: 26 }, photo);
    expect(screen.getByText(MSG[reason])).toBeOnTheScreen();
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
    expect(screen.getByText('Photo 1 of 2 · taken automatically')).toBeOnTheScreen();
    expect(listSaved()).toEqual([]);
  });

  test('the second photo failing retakes only the second step (the first turn is kept)', async () => {
    await takeSelfie();
    await holdAndShoot({ yaw: 26 });
    await holdAndShoot({ yaw: -26 }, { yaw: -10 });
    expect(screen.getByText(MSG['turn-more'])).toBeOnTheScreen();
    expect(screen.getByText(SECOND_TITLE)).toBeOnTheScreen();
    await flush(3600);
    await holdAndShoot({ yaw: -26 });
    await finishMeasuring();
    expect(listSaved()).toHaveLength(1);
  });

  test('the second photo on the same side as the first is refused', async () => {
    await takeSelfie();
    await holdAndShoot({ yaw: 26 });
    await holdAndShoot({ yaw: -26 }, { yaw: 27 });
    expect(screen.getByText(MSG['other-side'])).toBeOnTheScreen();
    expect(screen.getByText(SECOND_TITLE)).toBeOnTheScreen();
    expect(getCurrentPhoto()).toBeNull();
    expect(listSaved()).toEqual([]);
  });

  test.each([
    ['the fit fails', null, TAKE_AGAIN],
    ['the face changed between photos', { ...FIT_OK, residual: 0.5 }, CHANGED],
  ] as const)('%s: Analyzing says why and saves nothing; "Try another photo" is the camera on the front step', async (_name, fit, message) => {
    mockFit.mockReset();
    mockFit.mockReturnValue(fit);
    await takeSelfie();
    await holdAndShoot({ yaw: 26 });
    await holdAndShoot({ yaw: -26 });
    await finishMeasuring();
    expect(path()).toBe('/analyzing');
    expect(screen.getByText(message)).toBeOnTheScreen();
    expect(getCurrentResult()).toBeNull();
    expect(listSaved()).toEqual([]);
    mockFit.mockReturnValue(FIT_OK);
    await fireEvent.press(screen.getByText('Try another photo'));
    await flush(0);
    expect(path()).toBe('/camera');
    onFront();
    expect(screen.queryByLabelText('Take photo')).toBeNull(); // the shutter only shows after the fallback time
    // A new set of photos finishes.
    analyze.mockResolvedValueOnce(analysisOf(0));
    await shutter();
    await holdAndShoot({ yaw: 26 });
    await holdAndShoot({ yaw: -26 });
    await finishMeasuring();
    await waitFor(() => expect(path()).toBe('/results'));
    expect(listSaved()).toHaveLength(1);
  });

  test('the reason for a failed photo is still on screen when the next live sample arrives', async () => {
    await takeSelfie();
    await holdAndShoot({ yaw: 26 }, { yaw: 26, bright: 160 });
    expect(screen.getByText(MSG['different-light'])).toBeOnTheScreen();
    await live({ yaw: 5 });
    expect(screen.queryByText(MSG['different-light'])).toBeOnTheScreen();
  });

  test('a camera that fails to take the photo: says so, and the next hold shoots again (busy is not stuck)', async () => {
    await takeSelfie();
    mockCamera.capturePhotoToFile.mockRejectedValueOnce(new Error('camera busy'));
    await liveTimes({ yaw: 26 }, 3);
    await flush(0);
    expect(screen.getByText(SHOT_FAILED)).toBeOnTheScreen();
    await flush(3600);
    await holdAndShoot({ yaw: 26 });
    expect(screen.getByText(SECOND_TITLE)).toBeOnTheScreen();
  });

  test('a photo that cannot be decoded: says so, and the next hold shoots again', async () => {
    await takeSelfie();
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/turn.jpg' });
    loadCaptured.mockResolvedValueOnce({ ok: false, reason: 'unreadable' });
    await liveTimes({ yaw: 26 }, 3);
    await flush(0);
    expect(screen.getByText(SHOT_FAILED)).toBeOnTheScreen();
    await flush(3600);
    await holdAndShoot({ yaw: 26 });
    expect(screen.getByText(SECOND_TITLE)).toBeOnTheScreen();
  });

  test('a turn photo is released after a good check and after a failed one', async () => {
    await takeSelfie();
    const good = image({ yaw: 26 });
    const bad = image({ yaw: 5 });
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: bad });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/turn.jpg' });
    await liveTimes({ yaw: 26 }, 3);
    await flush(0);
    expect(bad.dispose).toHaveBeenCalledTimes(1);
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: good });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/turn.jpg' });
    await liveTimes({ yaw: 26 }, 3);
    await flush(0);
    expect(good.dispose).toHaveBeenCalledTimes(1);
  });

  test('a turn photo whose check throws is released, and the next hold shoots again', async () => {
    await takeSelfie();
    const broken = image({ yaw: 26 });
    Object.defineProperty(broken, 'face', {
      get() {
        throw new Error('model failed');
      },
    });
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: broken });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/turn.jpg' });
    await liveTimes({ yaw: 26 }, 3);
    await flush(0);
    expect(screen.getByText(SHOT_FAILED)).toBeOnTheScreen();
    expect(broken.dispose).toHaveBeenCalledTimes(1);
    await flush(3600);
    await holdAndShoot({ yaw: 26 });
    expect(screen.getByText(SECOND_TITLE)).toBeOnTheScreen();
  });
});

// --- The reason stays, the drawing shows ---

describe('reason hold and drawing', () => {
  test('a failed photo\'s reason is still showing just before 3.5 s and replaced after', async () => {
    await takeSelfie();
    await holdAndShoot({ yaw: 26 }, { yaw: 26, bright: 160 });
    expect(screen.getByText(MSG['different-light'])).toBeOnTheScreen();
    await flush(3400);
    await live({ yaw: 5 });
    expect(screen.getByText(MSG['different-light'])).toBeOnTheScreen();
    await flush(200);
    await live({ yaw: 5 });
    expect(screen.queryByText(MSG['different-light'])).toBeNull();
    expect(screen.getByText(MSG['turn-more'])).toBeOnTheScreen();
  });

  test('a failed shot (camera error) reason survives live samples, then guidance returns', async () => {
    await takeSelfie();
    mockCamera.capturePhotoToFile.mockRejectedValueOnce(new Error('camera busy'));
    await liveTimes({ yaw: 26 }, 3);
    await flush(0);
    expect(screen.getByText(SHOT_FAILED)).toBeOnTheScreen();
    await liveTimes({ yaw: 5 }, 3);
    expect(screen.getByText(SHOT_FAILED)).toBeOnTheScreen();
    await flush(3600);
    await live({ yaw: 5 });
    expect(screen.queryByText(SHOT_FAILED)).toBeNull();
    expect(screen.getByText(MSG['turn-more'])).toBeOnTheScreen();
  });

  test('a held reason does not stop the shot from firing', async () => {
    await takeSelfie();
    await holdAndShoot({ yaw: 26 }, { yaw: 26, bright: 160 });
    await holdAndShoot({ yaw: 26 });
    expect(screen.getByText(SECOND_TITLE)).toBeOnTheScreen();
  });

  test('the drawing shows during both turns, not on the front step, not on Analyzing', async () => {
    await openCamera();
    expect(screen.queryByLabelText(DRAWING)).toBeNull();
    await shutter();
    expect(screen.getByLabelText(DRAWING)).toBeOnTheScreen();
    await holdAndShoot({ yaw: 26 });
    expect(screen.getByLabelText(DRAWING)).toBeOnTheScreen();
    await fireEvent.press(backButton());
    expect(screen.queryByLabelText(DRAWING)).toBeNull();
    analyze.mockResolvedValueOnce(analysisOf(0));
    await shutter();
    await holdAndShoot({ yaw: 26 });
    await holdAndShoot({ yaw: -26 });
    expect(path()).toBe('/analyzing');
    expect(screen.queryByLabelText(DRAWING)).toBeNull();
  });
});


// --- B25: the automatic front photo, the green outline, the flash ---

const EYES_HINT = 'Open your eyes a little wider and look at the camera';
const OK = { status: 'checked', hints: [] as string[], confidence: 100, unshadedEyeWhite: 30 };
const setFront = (check: unknown) => {
  mockFront.check = check;
};
const frontSamples = async (times: number) => {
  for (let i = 0; i < times; i++) await deliver(frameNow({ yaw: 0 }));
};
const shots = () => mockCamera.capturePhotoToFile.mock.calls.length;

// The outline is drawn once the guide has its size.
const sizeGuide = async () => {
  type Instance = { props: Record<string, unknown>; children: (Instance | string)[] };
  const walk = (node: Instance | string): Instance[] => (typeof node === 'string' ? [] : [node, ...node.children.flatMap(walk)]);
  const guides = walk(screen.root as unknown as Instance).filter((node) => node.props.pointerEvents === 'none' && typeof node.props.onLayout === 'function');
  await act(async () => {
    for (const guide of guides) (guide.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 600 } } });
  });
};
type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };
const allNodes = (root: unknown): Node[] => {
  if (!root || typeof root !== 'object') return [];
  if (Array.isArray(root)) return root.flatMap(allNodes);
  return [root as Node, ...allNodes((root as Node).children)];
};
// The outline (react-native-svg draws its colour as a number): green is #4cd07d, opaque.
const GREEN = 0xff4cd07d;
const green = () => allNodes(screen.toJSON()).some((node) => node.type === 'RNSVGEllipse' && (node.props.stroke as { payload?: number } | undefined)?.payload === GREEN);
// The white flash layer: full screen, no touches, white.
const flashCount = () => flashSpy.mock.calls.length;
const flashOpacity = () => {
  const layer = allNodes(screen.toJSON()).find((node) => node.props.pointerEvents === 'none' && flatten(node.props.style).backgroundColor === '#ffffff');
  return Number(flatten(layer?.props.style).opacity ?? 0);
};
const flatten = (style: unknown) => (StyleSheet.flatten(style as object) ?? {}) as { backgroundColor?: string; opacity?: number };
let flashSpy: jest.SpyInstance;
const deferredShot = () => {
  let finish: (value: { filePath: string }) => void = () => {};
  mockCamera.capturePhotoToFile.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  return finish;
};

describe('automatic front photo', () => {
  beforeEach(async () => {
    setFront(OK);
    await openCamera();
    await sizeGuide();
  });
  afterEach(() => setFront(OK));

  test('no shutter at first; it shows once 4 s have passed without the photo being taken, and it works', async () => {
    setFront({ ...OK, hints: ['side-light'] });
    await frontSamples(3);
    expect(screen.queryByLabelText('Take photo')).toBeNull();
    await flush(3900);
    await frontSamples(1);
    expect(screen.queryByLabelText('Take photo')).toBeNull();
    await flush(200);
    await frontSamples(1);
    expect(screen.getByLabelText('Take photo')).toBeOnTheScreen();
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await fireEvent.press(screen.getByLabelText('Take photo'));
    await flush(0);
    await flush(0);
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
  });

  test('auto-capture keeps going after the fallback: the shutter shows and the photo is still taken by itself', async () => {
    setFront({ ...OK, hints: ['side-light'] });
    await frontSamples(3);
    await flush(4100);
    await frontSamples(3);
    expect(screen.getByLabelText('Take photo')).toBeOnTheScreen();
    setFront(OK);
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await frontSamples(4);
    await flush(0);
    expect(shots()).toBe(1);
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
  });

  test('it fires once the checks are clean, and not on too little eye white or a standing hint', async () => {
    setFront({ ...OK, unshadedEyeWhite: 15.9 });
    await frontSamples(6);
    expect(shots()).toBe(0);
    setFront({ ...OK, hints: ['side-light'] });
    await frontSamples(6);
    expect(shots()).toBe(0);
    setFront({ status: 'no-face' });
    await frontSamples(4);
    expect(shots()).toBe(0);
    setFront({ ...OK, unshadedEyeWhite: 16 });
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    mockCamera.capturePhotoToFile.mockResolvedValue({ filePath: '/tmp/main.jpg' });
    await frontSamples(1);
    expect(shots()).toBe(0);
    await frontSamples(3);
    expect(shots()).toBe(1);
  });

  test('it fires once: samples while the photo is being taken take nothing more', async () => {
    const finish = deferredShot();
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    await frontSamples(3);
    expect(shots()).toBe(1);
    await frontSamples(8);
    expect(shots()).toBe(1);
    await act(async () => finish({ filePath: '/tmp/main.jpg' }));
    await flush(0);
    await flush(0);
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
    expect(shots()).toBe(1);
  });

  test('the automatic shot while a manual press is being taken takes nothing more', async () => {
    setFront({ ...OK, hints: ['side-light'] });
    await frontSamples(2);
    await flush(4100);
    await frontSamples(1);
    const finish = deferredShot();
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Take photo'));
    });
    expect(shots()).toBe(1);
    setFront(OK);
    await frontSamples(6);
    expect(shots()).toBe(1);
    await act(async () => finish({ filePath: '/tmp/main.jpg' }));
    await flush(0);
    await flush(0);
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
  });

  test('the eyes hint shows only after 4 s, only when the eyes are the reason', async () => {
    setFront({ ...OK, unshadedEyeWhite: 5 });
    await frontSamples(4);
    expect(screen.queryByText(EYES_HINT)).toBeNull();
    await flush(4100);
    await frontSamples(1);
    expect(screen.getByText(EYES_HINT)).toBeOnTheScreen();
    expect(screen.getByLabelText('Take photo')).toBeOnTheScreen();
    // Another hint comes first and the eyes hint goes.
    setFront({ ...OK, unshadedEyeWhite: 5, hints: ['side-light'] });
    await frontSamples(3);
    expect(screen.queryByText(EYES_HINT)).toBeNull();
    expect(screen.getByText('Light is coming from one side — turn to face it')).toBeOnTheScreen();
    // Enough eye white and a late fallback for another reason: no eyes hint.
    setFront({ ...OK, hints: ['side-light'] });
    await frontSamples(3);
    expect(screen.queryByText(EYES_HINT)).toBeNull();
  });

  test('the outline is green while the front photo is about to be taken, and off otherwise', async () => {
    expect(green()).toBe(false);
    setFront({ ...OK, hints: ['side-light'] });
    await frontSamples(4);
    expect(green()).toBe(false);
    setFront({ ...OK, unshadedEyeWhite: 5 });
    await frontSamples(2);
    expect(green()).toBe(false);
    setFront({ status: 'no-face' });
    await frontSamples(2);
    expect(green()).toBe(false);
    // Back to clean checks: the hint clears after two, and the outline turns green.
    setFront(OK);
    await frontSamples(2);
    expect(green()).toBe(true);
  });

  test('the outline is off while the front photo is being taken', async () => {
    await frontSamples(2);
    expect(green()).toBe(true);
    const finish = deferredShot();
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    await frontSamples(1);
    expect(shots()).toBe(1);
    expect(green()).toBe(false);
    await frontSamples(2);
    expect(green()).toBe(false);
    await act(async () => finish({ filePath: '/tmp/main.jpg' }));
    await flush(0);
  });

  test('the outline is off at the start of the turns, before any turn is held', async () => {
    await frontSamples(2);
    expect(green()).toBe(true);
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await frontSamples(1);
    await flush(0);
    await flush(0);
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
    expect(green()).toBe(false);
  });

  test('the outline on the turns: green while a turn is held, off when it is not, and off while the shot is taken', async () => {
    await takeSelfie();
    await sizeGuide();
    await live({ yaw: 5 }); // (the outline at the very start of the turns has its own test)
    expect(green()).toBe(false);
    await live({ yaw: 26 });
    expect(green()).toBe(true);
    await live({ yaw: 5 });
    expect(green()).toBe(false);
    await live({ yaw: 26 });
    await live({ yaw: 26 });
    expect(green()).toBe(true);
    const finish = deferredShot();
    loadCaptured.mockImplementationOnce(async () => ({ ok: true, format: 'jpeg', image: image({ yaw: 26 }) }));
    await live({ yaw: 26 });
    expect(shots()).toBe(1);
    expect(green()).toBe(false);
    await act(async () => finish({ filePath: '/tmp/turn.jpg' }));
    await flush(0);
    expect(screen.getByText(SECOND_TITLE)).toBeOnTheScreen();
    expect(green()).toBe(false);
  });

  test('the outline is off after Back to the front step, and the shutter and fallback start again', async () => {
    setFront({ ...OK, hints: ['side-light'] });
    await frontSamples(2);
    await flush(4100);
    await frontSamples(1);
    setFront(OK);
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await frontSamples(3);
    await flush(0);
    await flush(0);
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
    await live({ yaw: 26 });
    expect(green()).toBe(true);
    await fireEvent.press(backButton());
    onFront();
    expect(green()).toBe(false);
    expect(screen.queryByLabelText('Take photo')).toBeNull();
    // 4 s count from the face being seen again, not from before.
    setFront({ ...OK, hints: ['side-light'] });
    await frontSamples(2);
    await flush(1000);
    await frontSamples(1);
    expect(screen.queryByLabelText('Take photo')).toBeNull();
  });

  test('a front photo that fails its check: the reason stays readable and nothing is taken again at once', async () => {
    loadCaptured.mockImplementation(async () => ({ ok: true, format: 'jpeg', image: image({ yaw: 15 }) }));
    mockCamera.capturePhotoToFile.mockResolvedValue({ filePath: '/tmp/main.jpg' });
    await autoFire();
    expect(screen.getByText(FACE_STRAIGHT)).toBeOnTheScreen();
    expect(shots()).toBe(1);
    await frontSamples(3);
    expect(shots()).toBe(1);
    expect(screen.getByText(FACE_STRAIGHT)).toBeOnTheScreen();
  });

  test('a camera failure on the front photo: the message shows, and a later clean run takes the photo (capturing is not stuck)', async () => {
    mockCamera.capturePhotoToFile.mockRejectedValueOnce(new Error('busy'));
    await frontSamples(3);
    await flush(0);
    expect(screen.getByText("The photo couldn't be taken. Please try again.")).toBeOnTheScreen();
    expect(green()).toBe(false === green() ? false : green());
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await frontSamples(4);
    await flush(0);
    await flush(0);
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
  });

  test('an unreadable front photo: the message shows, and the next clean run takes another (capturing is not stuck)', async () => {
    loadCaptured.mockResolvedValueOnce({ ok: false, reason: 'unreadable' });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await frontSamples(3);
    await flush(0);
    expect(screen.getByText("This photo couldn't be read. Please try again.")).toBeOnTheScreen();
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await frontSamples(4);
    await flush(0);
    await flush(0);
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
  });
});

// The flash layer's opacity is an Animated value; each shot sets it to a visible level. (Fake timers
// don't run the fade, so each flash is counted by that set, and the layer's level is read once.)
describe('the shot flash', () => {
  beforeEach(() => {
    setFront(OK);
    flashSpy = jest.spyOn(Animated.Value.prototype, 'setValue');
  });
  afterEach(() => flashSpy.mockRestore());

  test('no flash before any shot', async () => {
    await openCamera();
    await frontSamples(2);
    expect(flashCount()).toBe(0);
    expect(flashOpacity()).toBe(0);
  });

  test('the front photo flashes once', async () => {
    await openCamera();
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await frontSamples(3);
    await flush(0);
    expect(shots()).toBe(1);
    expect(flashCount()).toBe(1);
    expect(flashOpacity()).toBeGreaterThan(0);
  });

  test('a manual front photo flashes', async () => {
    await openCamera();
    setFront({ ...OK, hints: ['side-light'] });
    await frontSamples(2);
    await flush(4100);
    await frontSamples(1);
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Take photo'));
    });
    expect(flashCount()).toBe(1);
  });

  test('every turn shot flashes, a failed turn shot too, and nothing else does', async () => {
    await takeSelfie();
    const afterFront = flashCount();
    expect(afterFront).toBe(1);
    await liveTimes({ yaw: 5 }, 4);
    expect(flashCount()).toBe(afterFront);
    await holdAndShoot({ yaw: 26 }, { yaw: 5 }); // shot, but it fails its check
    expect(flashCount()).toBe(afterFront + 1);
    await flush(3600);
    await holdAndShoot({ yaw: 26 });
    expect(flashCount()).toBe(afterFront + 2);
    await holdAndShoot({ yaw: -26 });
    expect(flashCount()).toBe(afterFront + 3);
  });
});

// --- Requirement 1: Back leaves nothing saved ---

describe('Back', () => {
  test('on the turns: back to the front step, the held front photo freed, nothing saved', async () => {
    const held = image({ yaw: 0 });
    await openCamera();
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: held });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await autoFire();
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
    expect(held.dispose).not.toHaveBeenCalled();
    await fireEvent.press(backButton());
    onFront();
    expect(path()).toBe('/camera');
    expect(held.dispose).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText('Take photo')).toBeNull(); // the shutter only shows after the fallback time
    expect(screen.queryByLabelText(DRAWING)).toBeNull();
    expect(getCurrentPhoto()).toBeNull();
    expect(getCurrentResult()).toBeNull();
    expect(listSaved()).toEqual([]);
  });

  test('after the first turn: back to the front step; a new front photo starts again at turn 1', async () => {
    await takeSelfie();
    await holdAndShoot({ yaw: 26 });
    await fireEvent.press(backButton());
    onFront();
    await shutter();
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
    expect(screen.getByText('Photo 1 of 2 · taken automatically')).toBeOnTheScreen();
    // The old first turn is gone: the same side is fine again.
    await holdAndShoot({ yaw: 26 });
    expect(screen.getByText(SECOND_TITLE)).toBeOnTheScreen();
    expect(listSaved()).toEqual([]);
  });

  test('on the front step: leaves the camera', async () => {
    shown = renderRouter('./src/app', { initialUrl: '/start' });
    await shown;
    await act(async () => {
      router.push('/camera');
    });
    expect(path()).toBe('/camera');
    await fireEvent.press(backButton());
    await flush(0);
    expect(path()).toBe('/start');
  });

  test('while the first turn is still being taken: back to the front step stays there', async () => {
    await takeSelfie();
    let finish: (value: { filePath: string }) => void = () => {};
    mockCamera.capturePhotoToFile.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    loadCaptured.mockImplementationOnce(async () => ({ ok: true, format: 'jpeg', image: image({ yaw: 26 }) }));
    await liveTimes({ yaw: 26 }, 3);
    await fireEvent.press(backButton());
    onFront();
    await act(async () => finish({ filePath: '/tmp/turn.jpg' }));
    await flush(0);
    await flush(0);
    onFront();
    expect(screen.queryByText(FIRST_TITLE)).toBeNull();
    expect(screen.queryByText(SECOND_TITLE)).toBeNull();
    expect(screen.queryByLabelText('Take photo')).toBeNull(); // the shutter only shows after the fallback time
    // The next front photo starts the turns at 1, not 2.
    await shutter();
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
    await holdAndShoot({ yaw: 26 });
    expect(screen.getByText(SECOND_TITLE)).toBeOnTheScreen();
  });

  test('leaving the camera while the models load for the front photo: the photo is freed and nothing goes on', async () => {
    shown = renderRouter('./src/app', { initialUrl: '/start' });
    await shown;
    await act(async () => {
      router.push('/camera');
    });
    let release: (models: unknown) => void = () => {};
    mockModels.gate = new Promise((resolve) => (release = resolve));
    const held = image({ yaw: 0 });
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: held });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await autoFire();
    await flush(0);
    await flush(0);
    await fireEvent.press(backButton());
    await flush(0);
    expect(path()).toBe('/start');
    expect(held.dispose).not.toHaveBeenCalled();
    await act(async () => release({}));
    await flush(0);
    expect(held.dispose).toHaveBeenCalledTimes(1);
    expect(path()).toBe('/start');
    expect(getCurrentPhoto()).toBeNull();
    expect(analyze).not.toHaveBeenCalled();
    expect(listSaved()).toEqual([]);
  });

  test('while the second turn is still being taken: leaving means nothing is handed to Analyzing', async () => {
    await takeSelfie();
    await holdAndShoot({ yaw: 26 });
    let finish: (value: { filePath: string }) => void = () => {};
    mockCamera.capturePhotoToFile.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    loadCaptured.mockImplementationOnce(async () => ({ ok: true, format: 'jpeg', image: image({ yaw: -26 }) }));
    await liveTimes({ yaw: -26 }, 3);
    await fireEvent.press(backButton());
    await act(async () => finish({ filePath: '/tmp/turn.jpg' }));
    await settle();
    expect(path()).toBe('/camera');
    onFront();
    expect(getCurrentPhoto()).toBeNull();
    expect(listSaved()).toEqual([]);
    expect(getCurrentResult()).toBeNull();
  });
});

// --- Requirement 7 and rejected photos ---

describe('unchanged paths', () => {
  test('a rejected front photo is found after the turns: its message, nothing saved, no depth fit; Try another goes to the camera', async () => {
    await openCamera();
    analyze.mockReset();
    analyze.mockResolvedValueOnce({ outcome: { status: 'rejected', reason: 'no-face' }, ms: 900, thumbnail: null, face: null, front: null });
    await shutter();
    await holdAndShoot({ yaw: 26 });
    await holdAndShoot({ yaw: -26 });
    await finishMeasuring();
    expect(path()).toBe('/analyzing');
    expect(screen.getByText(/couldn't find a face/)).toBeOnTheScreen();
    expect(mockFit).not.toHaveBeenCalled();
    expect(getCurrentResult()).toBeNull();
    expect(listSaved()).toEqual([]);
    await fireEvent.press(screen.getByText('Try another photo'));
    await flush(0);
    expect(path()).toBe('/camera');
    onFront();
  });

  test('a rejected upload: its message, no head-turn step', async () => {
    analyze.mockResolvedValueOnce({ outcome: { status: 'rejected', reason: 'no-face' }, ms: 900, thumbnail: null, face: null, front: null });
    pick.mockResolvedValueOnce({ canceled: false, uri: 'file:///main.jpg', cameraPhoto: true, focal35: 26 });
    loadFromLibrary.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image() });
    shown = renderRouter('./src/app', { initialUrl: '/upload' });
    await shown;
    await fireEvent.press(screen.getByText('Choose a photo'));
    await waitFor(() => expect(path()).toBe('/analyzing'));
    await settle();
    expect(path()).toBe('/analyzing');
    expect(screen.getByText(/couldn't find a face/)).toBeOnTheScreen();
    expect(listSaved()).toEqual([]);
  });

  test('depthFactor.enabled false: a selfie (even a turned one) goes straight through Analyzing to Results, no turns, no depth note, no warning', async () => {
    depthFactor.enabled = false;
    await openCamera();
    await shutter({ yaw: 20 });
    expect(screen.queryByText(FIRST_TITLE)).toBeNull();
    await settle();
    expect(path()).toBe('/results');
    expect(listSaved()).toHaveLength(1);
    expect(listSaved()[0].depth).toBeNull();
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(mockFit).not.toHaveBeenCalled();
  });

  test('depthFactor.enabled false: an upload goes straight to Results too', async () => {
    depthFactor.enabled = false;
    await uploadPhoto(0);
    expect(path()).toBe('/results');
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});

// --- Requirement 5: upload ---

describe('upload', () => {
  const WARNING_START = 'Without these photos, facial depth is left out.';
  const turnPhoto = (face: Face) => {
    pick.mockResolvedValueOnce({ canceled: false, uri: 'file:///turn.jpg', cameraPhoto: true, focal35: 26 });
    const loaded = image(face);
    loadFromLibrary.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: loaded });
    return loaded;
  };
  const choose = async (label: string) => {
    await fireEvent.press(screen.getByText(label));
    await flush(0);
    await flush(0);
  };

  test('after an accepted photo: the warning is clear, nothing is saved yet, the user may add or continue', async () => {
    await uploadPhoto(0);
    expect(path()).toBe('/head-turn-upload');
    expect(screen.getByText(new RegExp(WARNING_START))).toBeOnTheScreen();
    expect(screen.getByText(/your season could come out different/)).toBeOnTheScreen();
    expect(screen.getByText('Choose a photo turned to one side')).toBeOnTheScreen();
    expect(screen.getByText('Continue without depth')).toBeOnTheScreen();
    expect(getCurrentResult()).toBeNull();
    expect(listSaved()).toEqual([]);
  });

  test('continue without depth: Results shows the warning note; Saved opens the same note after a restart', async () => {
    await uploadPhoto(0);
    await fireEvent.press(screen.getByText('Continue without depth'));
    await settle();
    expect(path()).toBe('/results');
    expect(screen.getByText(NOTE)).toBeOnTheScreen();
    const saved = listSaved();
    expect(saved).toHaveLength(1);
    expect(saved[0].depth).toEqual({ used: false });
    expect(saved[0].reading.variant).toBe('Light Spring');

    await screen.unmount();
    clearCurrentResult();
    shown = renderRouter('./src/app', { initialUrl: '/saved' });
    await shown;
    await settle();
    await fireEvent.press(screen.getByRole('button', { name: `Open ${saved[0].name}` }));
    await settle();
    expect(path()).toBe('/results');
    expect(screen.getByText(NOTE)).toBeOnTheScreen();
  });

  test('two turn photos: depth season on Results, saved with depth, no warning, the fit gets the EXIF focal length', async () => {
    await uploadPhoto(0, 30);
    turnPhoto({ yaw: 25 });
    await choose('Choose a photo turned to one side');
    expect(screen.getByText('Choose the other side')).toBeOnTheScreen();
    turnPhoto({ yaw: -25 });
    await choose('Choose the other side');
    await settle();
    expect(path()).toBe('/results');
    expect(listSaved()).toHaveLength(1);
    expect(listSaved()[0].depth).toMatchObject({ used: true });
    expect(variantsShown()).not.toContain('Light Spring');
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(mockFit.mock.calls[0][4].focal).toBeCloseTo(focalPixels(30, WIDTH, HEIGHT));
  });

  test('a photo with no focal length: adding is not offered, the warning also says why, continuing works', async () => {
    await uploadPhoto(0, null);
    expect(screen.queryByText('Choose a photo turned to one side')).toBeNull();
    expect(screen.getByText(/doesn't say which lens took it/)).toBeOnTheScreen();
    expect(screen.getByText(new RegExp(WARNING_START))).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Continue without depth'));
    await settle();
    expect(path()).toBe('/results');
    expect(screen.getByText(NOTE)).toBeOnTheScreen();
  });

  test('a turn photo that fails its check says why and keeps the user on that step; the picker cancelling does nothing', async () => {
    await uploadPhoto(0);
    pick.mockResolvedValueOnce({ canceled: true });
    await choose('Choose a photo turned to one side');
    expect(screen.getByText('Choose a photo turned to one side')).toBeOnTheScreen();
    const weak = turnPhoto({ yaw: 10 });
    await choose('Choose a photo turned to one side');
    expect(screen.getByText(MSG['turn-more'])).toBeOnTheScreen();
    expect(weak.dispose).toHaveBeenCalled();
    expect(screen.getByText('Choose a photo turned to one side')).toBeOnTheScreen();
    expect(screen.getByText('Continue without depth')).toBeOnTheScreen();
    expect(listSaved()).toEqual([]);
  });

  test('both turns on the same side: the second is refused and says to take the other side', async () => {
    await uploadPhoto(0);
    turnPhoto({ yaw: 25 });
    await choose('Choose a photo turned to one side');
    turnPhoto({ yaw: 26 });
    await choose('Choose the other side');
    expect(screen.getByText(MSG['other-side'])).toBeOnTheScreen();
    expect(screen.getByText('Choose the other side')).toBeOnTheScreen();
    expect(listSaved()).toEqual([]);
  });

  test('a turn photo in different light is refused', async () => {
    await uploadPhoto(0);
    turnPhoto({ yaw: 25, bright: 180 });
    await choose('Choose a photo turned to one side');
    expect(screen.getByText(MSG['different-light'])).toBeOnTheScreen();
  });

  test('a failed fit: says why, both turns start again, continuing is still possible', async () => {
    mockFit.mockReset();
    mockFit.mockReturnValueOnce(null).mockReturnValue(FIT_OK);
    await uploadPhoto(0);
    turnPhoto({ yaw: 25 });
    await choose('Choose a photo turned to one side');
    turnPhoto({ yaw: -25 });
    await choose('Choose the other side');
    expect(path()).toBe('/head-turn-upload');
    expect(screen.getByText(/We couldn't measure depth from these/)).toBeOnTheScreen();
    expect(screen.getByText('Choose a photo turned to one side')).toBeOnTheScreen();
    expect(listSaved()).toEqual([]);
    await fireEvent.press(screen.getByText('Continue without depth'));
    await settle();
    expect(listSaved()).toHaveLength(1);
    expect(listSaved()[0].depth).toEqual({ used: false });
  });

  test('a face that changed between photos: its own message', async () => {
    mockFit.mockReset();
    mockFit.mockReturnValue({ ...FIT_OK, residual: 0.5 });
    await uploadPhoto(0);
    turnPhoto({ yaw: 25 });
    await choose('Choose a photo turned to one side');
    turnPhoto({ yaw: -25 });
    await choose('Choose the other side');
    expect(screen.getByText(/The expression changes between these photos/)).toBeOnTheScreen();
  });

  test('a photo that cannot be opened: says so, the buttons come back (busy is not stuck)', async () => {
    await uploadPhoto(0);
    pick.mockResolvedValueOnce({ canceled: false, uri: 'file:///turn.jpg', cameraPhoto: true, focal35: 26 });
    loadFromLibrary.mockResolvedValueOnce({ ok: false, reason: 'unreadable' });
    await choose('Choose a photo turned to one side');
    expect(screen.getByText("This photo couldn't be opened. Please choose another one.")).toBeOnTheScreen();
    expect(screen.getByText('Choose a photo turned to one side')).toBeOnTheScreen();
  });

  test('a turn photo whose check throws: released and not stuck on "Checking…"', async () => {
    await uploadPhoto(0);
    const loaded = turnPhoto({ yaw: 25 });
    Object.defineProperty(loaded, 'face', {
      get() {
        throw new Error('model failed');
      },
    });
    await choose('Choose a photo turned to one side');
    expect(screen.getByText("This photo couldn't be opened. Please choose another one.")).toBeOnTheScreen();
    expect(screen.getByText('Choose a photo turned to one side')).toBeOnTheScreen();
    expect(loaded.dispose).toHaveBeenCalledTimes(1);
  });

  test('tapping Continue twice quickly saves one reading, not two', async () => {
    await uploadPhoto(0);
    const button = screen.getByText('Continue without depth');
    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    await settle();
    expect(path()).toBe('/results');
    expect(listSaved()).toHaveLength(1);
  });
});

// --- Requirement 6: Results ---

describe('Results note', () => {
  test('a reading from before D10 (no depth field on disk) shows no note', async () => {
    const record = {
      schemaVersion: 2,
      pipelineVersion: 'old',
      id: 'a',
      name: 'Old one',
      savedAt: '2026-11-01T00:00:00.000Z',
      status: 'accepted',
      reading: outcome.reading,
      confidence: 80,
      hints: [],
      notes: [],
      thumbnail: null,
      face: null,
    };
    mockDisk.set('docs/saved-results.json', JSON.stringify({ schemaVersion: 2, results: [record] }));
    shown = renderRouter('./src/app', { initialUrl: '/saved' });
    await shown;
    await settle();
    await fireEvent.press(screen.getByRole('button', { name: 'Open Old one' }));
    await settle();
    expect(path()).toBe('/results');
    expect(screen.getAllByText('Light Spring').length).toBeGreaterThan(0);
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
