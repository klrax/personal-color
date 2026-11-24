import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, useCameraDevice, useCameraPermission, usePhotoOutput } from 'react-native-vision-camera';
import type { SkImage } from '@shopify/react-native-skia';
import { liveCheck, type LiveCheck } from '../live/liveChecks';
import { EYES_HINT, FRONT_START, nextFront } from '../live/frontCapture';
import { nextGuidance, START, type Guidance } from '../live/liveGuidance';
import { TURN_MESSAGES } from '../live/turnMessages';
import { useLiveFrames, type LiveSample } from '../live/useLiveFrames';
import type { Models } from '../pipeline/analyze';
import { pipelineConfig } from '../pipeline/config';
import { checkFrontShot, checkTurnPhoto, frontIsStraight, liveTurn, nextHold, NO_HOLD, type FrontShot, type TurnPhoto, type TurnView } from '../pipeline/headTurn';
import { loadModels } from '../photo/analyzeOnPhone';
import { setCurrentPhoto, type CurrentPhoto } from '../photo/currentPhoto';
import { loadCapturedPhoto } from '../photo/takePhoto';
import { FaceGuide } from '../theme/FaceGuide';
import { PillButton } from '../theme/PillButton';
import { colors, fonts } from '../theme/tokens';
import { TurnDrawing } from '../theme/TurnDrawing';

// Take a selfie (D4): the front camera with a face outline and a shutter. D10: the same screen then
// takes two head-turn photos by itself, without leaving the camera, and all three go to Analyzing.
// Prototype: components/camera-live-screen.tsx; its live guidance is Epic E.
const MESSAGES = {
  'unsupported-format': "This photo couldn't be read. Please try again.",
  unreadable: "This photo couldn't be read. Please try again.",
  capture: "The photo couldn't be taken. Please try again.",
  'no-face': "We couldn't find your face. Please try again.",
  'not-straight': 'Face the camera straight on for this photo. You turn your head next.',
} as const;
const CAPTURE_FAILED = "The photo couldn't be taken. Hold still and try again.";

// The live status line: the eyes hint, then a guidance hint, then the warm-light note (B26) when
// nothing is wrong, so the note never holds the shutter back.
function statusText(guidance: Guidance, eyesHint: boolean, busy: boolean): string {
  if (eyesHint) return EYES_HINT;
  if (guidance.warn) return guidance.message;
  if (busy) return 'Hold still…';
  return guidance.note ?? 'Looks good — hold still';
}

// A reason stays this long before live guidance takes over again, so it can be read.
const REASON_MS = 3500;

// Each live frame runs the check for the step the screen is on, and says which that was: a frame
// already being checked when the step changed isn't taken for the new step.
type FrameCheck = { status: 'front'; check: LiveCheck } | { status: 'turns'; turn: ReturnType<typeof liveTurn> };
type Main = Pick<CurrentPhoto, 'image' | 'format' | 'focal35'> & { front: FrontShot };

const frontProblem = (shot: FrontShot | null) => {
  if (!shot) return 'no-face' as const;
  return frontIsStraight(shot) ? null : ('not-straight' as const);
};

// E1 / E2 (dev builds only): what the live checks see, to measure them on the phones. E3 replaces it.
function liveReadout({ ms, result, frame }: LiveSample, perSecond: number): string {
  const turn = `${frame.orientation}${frame.mirrored ? ' mirrored' : ''}`;
  const checks = result.status === 'checked' ? `${result.hints.join(', ') || 'all good'} (${result.confidence})` : result.status;
  return `${perSecond.toFixed(1)}/s · ${Math.round(ms)} ms · ${checks} · ${frame.width}×${frame.height} ${turn} ${frame.pixelFormat}`;
}

export default function CameraScreen() {
  const insets = useSafeAreaInsets();
  const { hasPermission, canRequestPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice('front');
  const photoOutput = usePhotoOutput({ containerFormat: 'jpeg', quality: 0.95, qualityPrioritization: 'quality' });
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readout, setReadout] = useState<string | null>(null);
  const sampleTimes = useRef<number[]>([]);
  const guidanceState = useRef(START);
  const [guidance, setGuidance] = useState<Guidance | null>(null);
  // D10: the front photo, then the two turns. `turning` is what the frame callback reads.
  const main = useRef<Main | null>(null);
  const turning = useRef(false);
  const firstTurn = useRef<TurnView | null>(null);
  const hold = useRef(NO_HOLD);
  const taking = useRef(false);
  const left = useRef(false);
  const reasonUntil = useRef(0);
  // Which front photo the turns belong to: Back or leaving starts a new one, so a shot still being
  // taken for the old one is ignored when it finishes.
  const attempt = useRef(0);
  const [turns, setTurns] = useState<0 | 1 | 2 | null>(null); // turns taken; null on the front photo
  const [turnMessage, setTurnMessage] = useState<string | null>(null);
  // B25: the front photo is taken by itself; the shutter only shows after the fallback time.
  const frontState = useRef(FRONT_START);
  // After a front photo fails its check, its reason stays and the camera waits before shooting again.
  const frontPauseUntil = useRef(0);
  const capturing = useRef(false);
  const [fallback, setFallback] = useState(false);
  const [eyesHint, setEyesHint] = useState(false);
  // The outline turns green while the camera is about to shoot (user); a white flash shows each shot,
  // for when the sound is off.
  const [aligned, setAligned] = useState(false);
  const [flash] = useState(() => new Animated.Value(0));
  const flashNow = () => {
    flash.setValue(0.85);
    Animated.timing(flash, { toValue: 0, duration: 280, useNativeDriver: true }).start();
  };
  // The shutter's handler, set below; the frame callback is defined first.
  const captureRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      attempt.current += 1;
      main.current?.image.dispose();
      main.current = null;
    };
  }, []);

  const sayWhy = (text: string) => {
    reasonUntil.current = Date.now() + REASON_MS;
    setTurnMessage(text);
  };

  const backToFront = () => {
    attempt.current += 1;
    setAligned(false);
    frontState.current = FRONT_START;
    setFallback(false);
    main.current?.image.dispose();
    main.current = null;
    turning.current = false;
    firstTurn.current = null;
    hold.current = NO_HOLD;
    reasonUntil.current = 0;
    setTurnMessage(null);
    setTurns(null);
  };

  const finishCapture = (second: TurnView) => {
    const shot = main.current;
    if (!shot || !firstTurn.current) return;
    main.current = null; // Analyzing owns the image now.
    turning.current = false;
    setCurrentPhoto({ image: shot.image, format: shot.format, source: 'camera', cameraPhoto: true, focal35: shot.focal35, headTurn: { front: shot.front, turns: [firstTurn.current, second] } });
    router.replace('/analyzing');
  };

  const acceptTurn = (photo: TurnPhoto, forAttempt: number) => {
    if (left.current || forAttempt !== attempt.current || !turning.current) return;
    if (!photo.ok) return sayWhy(TURN_MESSAGES[photo.problem]);
    setTurnMessage(null);
    if (firstTurn.current) {
      setTurns(2);
      return finishCapture(photo.view);
    }
    firstTurn.current = photo.view;
    setTurns(1);
  };

  // Frees the photo whatever happens.
  const checkTurnShot = async (image: SkImage, front: FrontShot): Promise<TurnPhoto> => {
    try {
      const models = await loadModels();
      return checkTurnPhoto(models, image, front, firstTurn.current?.yawDegrees ?? null);
    } finally {
      image.dispose();
    }
  };

  const takeTurn = async () => {
    const front = main.current?.front;
    if (!front) return;
    const forAttempt = attempt.current;
    taking.current = true;
    flashNow();
    setAligned(false);
    try {
      const { filePath } = await photoOutput.capturePhotoToFile({}, {});
      const loaded = await loadCapturedPhoto(filePath);
      if (!loaded.ok) return forAttempt === attempt.current ? sayWhy(CAPTURE_FAILED) : undefined;
      acceptTurn(await checkTurnShot(loaded.image, front), forAttempt);
    } catch {
      if (forAttempt === attempt.current) sayWhy(CAPTURE_FAILED);
    } finally {
      hold.current = NO_HOLD;
      taking.current = false;
    }
  };

  const onTurnSample = (turn: ReturnType<typeof liveTurn>) => {
    if (taking.current || left.current) return;
    const next = nextHold(hold.current, turn, firstTurn.current?.yawDegrees ?? null);
    hold.current = next.hold;
    if (Date.now() >= reasonUntil.current) setTurnMessage(TURN_MESSAGES[next.problem ?? 'hold-still']);
    setAligned(next.problem === 'hold-still');
    if (next.capture) takeTurn();
  };

  const onFrontSample = (sample: LiveSample) => {
    const next = nextGuidance(guidanceState.current, sample.result);
    guidanceState.current = next.state;
    setGuidance(next.guidance);
    const front = nextFront(frontState.current, sample.result, next.guidance?.warn ?? true, Date.now());
    frontState.current = front.state;
    setFallback(front.fallback);
    setEyesHint(front.fallback && front.eyesShort && !next.guidance?.warn);
    setAligned(sample.result.status === 'checked' && !next.guidance?.warn && !front.eyesShort);
    if (front.capture && !capturing.current && Date.now() >= frontPauseUntil.current) {
      captureRef.current();
    }
    const now = Date.now();
    sampleTimes.current = [...sampleTimes.current.filter((t) => now - t < 2000), now];
    // The camera's frame details, once per start (Metro log).
    if (sampleTimes.current.length === 1) console.log('[live] frame', JSON.stringify(sample.frame));
    setReadout(liveReadout(sample, sampleTimes.current.length / 2));
  };

  const onSample = ({ result, ...rest }: LiveSample<FrameCheck>) => {
    if (result.status === 'turns' && turning.current) return onTurnSample(result.turn);
    if (result.status === 'front' && !turning.current) onFrontSample({ result: result.check, ...rest });
  };
  const runCheck = (models: Models, image: SkImage): FrameCheck =>
    turning.current ? { status: 'turns', turn: liveTurn(models, image) } : { status: 'front', check: liveCheck(models, image) };
  const frameOutput = useLiveFrames<FrameCheck>(onSample, runCheck);

  // Arriving here already is the "take a selfie" choice, so the permission is asked at once.
  useEffect(() => {
    if (canRequestPermission) requestPermission();
  }, [canRequestPermission, requestPermission]);

  // The front photo: checked here so the camera can go straight on to the turns.
  const continueFromFront = async (image: SkImage, format: Main['format']) => {
    if (!pipelineConfig.depthFactor.enabled) {
      setCurrentPhoto({ image, format, source: 'camera', cameraPhoto: true, focal35: device?.focalLength ?? null });
      router.push('/analyzing');
      return;
    }
    const models = await loadModels();
    // Left while the models loaded: nothing will use this photo.
    if (left.current) return image.dispose();
    const front = checkFrontShot(models, image);
    const problem = frontProblem(front);
    if (problem || !front) {
      image.dispose();
      frontPauseUntil.current = Date.now() + REASON_MS;
      setError(MESSAGES[problem ?? 'no-face']);
      return;
    }
    main.current = { image, format, focal35: device?.focalLength ?? null, front };
    turning.current = true;
    setTurns(0);
  };

  const capture = async () => {
    if (capturing.current) return;
    capturing.current = true;
    frontState.current = FRONT_START;
    flashNow();
    setAligned(false);
    setBusy(true);
    setError(null);
    const result = await photoOutput
      .capturePhotoToFile({}, {})
      .then(({ filePath }) => loadCapturedPhoto(filePath))
      .catch(() => ({ ok: false, reason: 'capture' }) as const);
    if (!result.ok) {
      setBusy(false);
      capturing.current = false;
      setError(MESSAGES[result.reason]);
      return;
    }
    await continueFromFront(result.image, result.format).catch(() => setError(MESSAGES.capture));
    setBusy(false);
    capturing.current = false;
  };

  // The latest shutter handler for the frame callback, set after render.
  useEffect(() => {
    captureRef.current = capture;
  });
  const onTurns = turns !== null;
  const turnTitle = turns === 0 ? 'Slowly turn your head to one side' : 'Now slowly turn your head to the other side';

  const back = (
    <Pressable accessibilityRole="button" onPress={onTurns ? backToFront : () => router.back()} style={[styles.back, { top: insets.top + 12 }]}>
      <Text style={styles.backText}>← Back</Text>
    </Pressable>
  );

  // Refused (or restricted): the system won't ask again.
  if (!hasPermission && !canRequestPermission) {
    return (
      <View style={[styles.screen, styles.denied, { paddingTop: insets.top, paddingBottom: insets.bottom + 24 }]}>
        <Text style={styles.deniedTitle}>Camera access is off</Text>
        <Text style={styles.deniedText}>To take a selfie here, allow camera access in Settings. Or upload a photo you already have.</Text>
        <PillButton label="Open settings" onPress={() => Linking.openSettings()} />
        <PillButton label="Upload a photo instead" onPress={() => router.replace('/upload')} secondary />
        {back}
      </View>
    );
  }

  return (
    <View style={[styles.screen, styles.dark]}>
      {hasPermission && device ? (
        <Camera
          device={device}
          isActive
          mirrorMode="on"
          onError={() => setError(MESSAGES.capture)}
          onStarted={() => setReady(true)}
          outputs={[photoOutput, frameOutput]}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {ready ? (
        <>
          <FaceGuide ready={aligned && !busy} />
          <Text style={[styles.guideLabel, onTurns && styles.turnTitle, { top: insets.top + 64 }]}>
            {onTurns ? turnTitle : 'Fit your face in the outline · face the light'}
          </Text>
          {onTurns ? (
            <>
              <Text style={[styles.guideLabel, { top: insets.top + 118 }]}>Photo {(turns ?? 0) + 1} of 2 · taken automatically</Text>
              <TurnDrawing top={insets.top + 150} />
              {turnMessage ? (
                <Text accessibilityLiveRegion="polite" style={[styles.status, { bottom: insets.bottom + 72 }]}>
                  {turnMessage}
                </Text>
              ) : null}
            </>
          ) : (
            <>
              {__DEV__ && readout ? <Text style={[styles.readout, { top: insets.top + 96 }]}>{readout}</Text> : null}
              {/* E3: live guidance (the prototype's .lc-lighting-status); a capture error takes its place. */}
              {guidance && !error ? (
                <Text accessibilityLiveRegion="polite" style={[styles.status, (guidance.warn || eyesHint) && styles.statusWarn, { bottom: insets.bottom + 128 }]}>
                  {statusText(guidance, eyesHint, busy)}
                </Text>
              ) : null}
              {fallback ? (
              <Pressable
                accessibilityLabel="Take photo"
                accessibilityRole="button"
                disabled={busy}
                onPress={capture}
                style={[styles.shutter, { bottom: insets.bottom + 36 }, busy && styles.shutterBusy]}>
                <View style={styles.shutterRing} />
              </Pressable>
              ) : null}
            </>
          )}
        </>
      ) : (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{hasPermission && !device ? 'No front camera found' : 'Starting camera…'}</Text>
        </View>
      )}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.flash, { opacity: flash }]} />
      {error ? <Text style={[styles.error, { bottom: insets.bottom + 132 }]}>{error}</Text> : null}
      {back}
    </View>
  );
}

const styles = StyleSheet.create({
  flash: { backgroundColor: '#ffffff' },
  turnTitle: { fontFamily: fonts.bold, fontSize: 20 },
  screen: { flex: 1 },
  dark: { backgroundColor: '#111111' },
  denied: { backgroundColor: colors.ground, paddingHorizontal: 24, justifyContent: 'center', gap: 14 },
  deniedTitle: { fontFamily: fonts.black, fontSize: 26, color: colors.ink },
  deniedText: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: colors.ink62, marginBottom: 12 },
  back: { position: 'absolute', left: 20, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16, backgroundColor: 'rgba(255, 255, 255, 0.85)' },
  backText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.ink },
    guideLabel: {
    position: 'absolute',
    left: 24,
    right: 24,
    textAlign: 'center',
    fontFamily: fonts.semiBold,
    fontSize: 14,
    color: '#ffffff',
    textShadowColor: 'rgba(0, 0, 0, 0.4)',
    textShadowRadius: 6,
  },
  shutter: {
    position: 'absolute',
    alignSelf: 'center',
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  status: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: '88%',
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 22,
    overflow: 'hidden',
    textAlign: 'center',
    backgroundColor: 'rgba(31, 31, 31, 0.55)',
    fontFamily: fonts.semiBold,
    fontSize: 15, // user, Nov 3: the prototype's 12.5 was too small on the phone
    color: '#ffffff',
  },
  statusWarn: { backgroundColor: 'rgba(143, 66, 84, 0.82)' },
  readout: { position: 'absolute', alignSelf: 'center', fontFamily: fonts.regular, fontSize: 11, color: '#fff', backgroundColor: '#0008', paddingHorizontal: 6 },
  shutterBusy: { opacity: 0.5 },
  shutterRing: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#ffffff' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyText: { fontFamily: fonts.semiBold, fontSize: 15, color: 'rgba(255, 255, 255, 0.8)' },
  error: { position: 'absolute', left: 24, right: 24, textAlign: 'center', fontFamily: fonts.semiBold, fontSize: 14, color: '#ffffff' },
});
