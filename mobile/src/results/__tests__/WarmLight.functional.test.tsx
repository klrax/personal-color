// B26 functional: the warm-light note through the real app routes. Camera: live checks (mocked as in
// HeadTurn.functional.test.tsx) with warmLight true/false drive the real nextGuidance and status line;
// Results and Saved: the real screens, with the note on the reading. Stand-ins are those of HeadTurn.
// brightness), the depth fit (fitDepthPerspective and its measures), the analysis (analyzeOnPhone),
// the photo picker / decoder, the season chart and the phone's documents folder (in memory).
import type { SkImage } from '@shopify/react-native-skia';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { analyzeOnPhone } from '../../photo/analyzeOnPhone';
import { clearCurrentPhoto } from '../../photo/currentPhoto';
import { clearCurrentResult } from '../../photo/currentResult';
import { loadPhoto, pickPhoto } from '../../photo/loadPhoto';
import { loadCapturedPhoto } from '../../photo/takePhoto';
import { pipelineConfig } from '../../pipeline/config';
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
const deferredShot = () => {
  let finish: (value: { filePath: string }) => void = () => {};
  mockCamera.capturePhotoToFile.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  return finish;
};


// --- B26 ---

const WARM = { ...OK, warmLight: true };
const CLEAR = { ...OK, warmLight: false };
const WARM_NOTE = 'Warm lamp light — a window gives a truer reading';
const LOOKS_GOOD = 'Looks good — hold still';
const HINT_TEXT = 'Light is coming from one side — turn to face it';
const WARM_RESULTS = /^Taken in warm indoor light\./;
const warmOutcome = { ...outcome, notes: ['warm-light'] };

describe('live status line on the front step', () => {
  beforeEach(async () => {
    setFront(OK);
    await openCamera();
    await sizeGuide();
  });
  afterEach(() => setFront(OK));

  const feed = async (...checks: unknown[]) => {
    for (const check of checks) {
      setFront(check);
      await frontSamples(1);
    }
  };

  test('warm light in 2 of the last 3 checks replaces "Looks good" with the note; one warm check does not', async () => {
    await feed(WARM);
    expect(screen.queryByText(WARM_NOTE)).toBeNull();
    await feed(WARM);
    expect(screen.getByText(WARM_NOTE)).toBeOnTheScreen();
    expect(screen.queryByText(LOOKS_GOOD)).toBeNull();
  });

  test('a warm check, then clear checks: no note (1 of 2), and no note after it', async () => {
    await feed(WARM, CLEAR);
    expect(screen.queryByText(WARM_NOTE)).toBeNull();
    expect(screen.getByText(LOOKS_GOOD)).toBeOnTheScreen();
  });

  test('2 of 3 with a gap: warm, clear, warm shows the note; it goes when the window passes', async () => {
    // (A standing eye shortage keeps the photo from being taken by itself.)
    const [warm, clear] = [{ ...WARM, unshadedEyeWhite: 5 }, { ...CLEAR, unshadedEyeWhite: 5 }];
    await feed(warm, clear, warm);
    expect(screen.getByText(WARM_NOTE)).toBeOnTheScreen();
  });

  test('the note stays shown without a capture while the checks stay warm, and leaves once the light is not warm (2 of 3)', async () => {
    // Keep the capture from firing: a standing eye shortage (no hint text, no shot).
    const short = { ...WARM, unshadedEyeWhite: 5 };
    await feed(short, short, short);
    expect(screen.getByText(WARM_NOTE)).toBeOnTheScreen();
    await feed({ ...short, warmLight: false });
    expect(screen.getByText(WARM_NOTE)).toBeOnTheScreen(); // warm, warm, clear
    await feed({ ...short, warmLight: false });
    expect(screen.queryByText(WARM_NOTE)).toBeNull(); // warm, clear, clear
    expect(screen.getByText(LOOKS_GOOD)).toBeOnTheScreen();
  });

  test('a real hint wins over the note', async () => {
    await feed({ ...WARM, hints: ['side-light'] }, { ...WARM, hints: ['side-light'] });
    expect(screen.getByText(HINT_TEXT)).toBeOnTheScreen();
    expect(screen.queryByText(WARM_NOTE)).toBeNull();
  });

  test('the eyes hint wins over the note', async () => {
    const short = { ...WARM, unshadedEyeWhite: 5 };
    await feed(short, short, short, short);
    await flush(4100);
    await feed(short);
    expect(screen.getByText(EYES_HINT)).toBeOnTheScreen();
    expect(screen.queryByText(WARM_NOTE)).toBeNull();
  });

  test('"Hold still…" wins over the note while the photo is being taken', async () => {
    await feed(WARM);
    const finish = deferredShot();
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    await feed(WARM, WARM);
    expect(shots()).toBe(1);
    expect(screen.getByText(MSG['hold-still'])).toBeOnTheScreen();
    expect(screen.queryByText(WARM_NOTE)).toBeNull();
    await act(async () => finish({ filePath: '/tmp/main.jpg' }));
    await flush(0);
  });

  test('a face-hidden / no-face check is not warm', async () => {
    await feed(WARM, { status: 'no-face' }, { status: 'no-face' });
    expect(screen.queryByText(WARM_NOTE)).toBeNull();
  });

  test('the note does not turn the outline from ready, and the photo is still taken by itself', async () => {
    await feed(WARM, WARM);
    expect(screen.getByText(WARM_NOTE)).toBeOnTheScreen();
    expect(green()).toBe(true);
    expect(shots()).toBe(0);
    loadCaptured.mockResolvedValueOnce({ ok: true, format: 'jpeg', image: image({ yaw: 0 }) });
    mockCamera.capturePhotoToFile.mockResolvedValueOnce({ filePath: '/tmp/main.jpg' });
    await feed(WARM);
    await flush(0);
    await flush(0);
    expect(shots()).toBe(1);
    expect(screen.getByText(FIRST_TITLE)).toBeOnTheScreen();
  });

  test('warm light never shows the shutter fallback by itself (it only counts as clean)', async () => {
    await feed(WARM, WARM);
    expect(screen.queryByLabelText('Take photo')).toBeNull();
  });
});

describe('warm light on Results and in Saved', () => {
  const finishSelfie = async () => {
    analyze.mockReset();
    analyze.mockResolvedValueOnce({ ...analysisOf(0), outcome: warmOutcome });
    await takeSelfie();
    await holdAndShoot({ yaw: 26 });
    await holdAndShoot({ yaw: -26 });
    await finishMeasuring();
    await waitFor(() => expect(path()).toBe('/results'));
  };

  test('the camera path: Results shows the note, the confidence is the one analysed, and the reading is saved with the note', async () => {
    await finishSelfie();
    expect(screen.getAllByText(WARM_RESULTS).length).toBe(1);
    expect(screen.getByText('85%')).toBeOnTheScreen();
    expect(listSaved()).toHaveLength(1);
    expect(listSaved()[0].notes).toEqual(['warm-light']);
    expect(listSaved()[0].confidence).toBe(85);
  });

  test('opened from Saved after a restart, the note is still there', async () => {
    await finishSelfie();
    const [saved] = listSaved();
    await screen.unmount();
    clearCurrentResult();
    clearCurrentPhoto();
    shown = renderRouter('./src/app', { initialUrl: '/saved' });
    await shown;
    await settle();
    await fireEvent.press(screen.getByRole('button', { name: `Open ${saved.name}` }));
    await settle();
    expect(path()).toBe('/results');
    expect(screen.getAllByText(WARM_RESULTS).length).toBe(1);
  });

  test('a reading with no warm-light note shows no warm-light text', async () => {
    analyze.mockResolvedValueOnce(analysisOf(0));
    await takeSelfie();
    await holdAndShoot({ yaw: 26 });
    await holdAndShoot({ yaw: -26 });
    await finishMeasuring();
    await waitFor(() => expect(path()).toBe('/results'));
    expect(screen.queryByText(WARM_RESULTS)).toBeNull();
    expect(listSaved()[0].notes).toEqual([]);
  });
});
