// E1: live camera frames → the landmark step, a few times a second. VisionCamera calls `onFrame` for
// every frame on its own thread (a worklet); it keeps one per `intervalMs` and only when the last one
// is done, copies its pixels (the Frame is freed at once, or the camera stalls) and hands them to the
// JavaScript thread, where the photo pipeline's code runs (liveFrame.ts). Decision 2026-11-02:
// preview snapshots are Android-only.
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrameOutput, type CameraFrameOutput, type Frame } from 'react-native-vision-camera';
import { createSynchronizable, scheduleOnRN } from 'react-native-worklets';
import type { SkImage } from '@shopify/react-native-skia';
import type { Models } from '../pipeline/analyze';
import { pipelineConfig as config } from '../pipeline/config';
import { loadModels } from '../photo/analyzeOnPhone';
import { liveCheck, type LiveCheck } from './liveChecks';
import { uprightImage, type LiveFrame } from './liveFrame';

export type LiveSample<R = LiveCheck> = {
  result: R;
  ms: number; // upright image + live checks, on the JavaScript thread
  frame: Omit<LiveFrame, 'pixels'>; // what the camera sent (logged on the first device runs)
};

const BUSY = Number.MAX_SAFE_INTEGER;
// One object for the life of the app: useFrameOutput rebuilds its output (and the camera re-sets
// itself up) whenever an option changes identity, which an inline `{ … }` does on every render.
const TARGET_RESOLUTION = { width: 640, height: 480 };

type NoFace = { status: 'no-face' };

// `run`: what to check on each frame (D10's head-turn step has its own; the camera screen, the live checks).
function checkImage<R>(image: SkImage | null, models: Models, run: (models: Models, image: SkImage) => R): R {
  if (!image) return { status: 'no-face' } satisfies NoFace as unknown as R;
  try {
    return run(models, image);
  } finally {
    image.dispose();
  }
}

export function useLiveFrames<R extends { status: string } = LiveCheck>(
  onSample: (sample: LiveSample<R>) => void,
  run: (models: Models, image: SkImage) => R = liveCheck as unknown as (models: Models, image: SkImage) => R,
): CameraFrameOutput {
  // When the next frame may be taken (Date.now() ms); BUSY while one is being checked. Shared by both
  // threads: the worklet reads it, the JavaScript side sets it when a frame is done.
  const readyAt = useMemo(() => createSynchronizable(0), []);
  const onSampleRef = useRef(onSample);
  const runRef = useRef(run);
  // The latest callbacks, without restarting the frame output when the screen re-renders.
  useEffect(() => {
    onSampleRef.current = onSample;
    runRef.current = run;
  });

  const check = useCallback(
    async (frame: LiveFrame) => {
      const startedAt = Date.now();
      const start = performance.now();
      try {
        const models = await loadModels();
        const image = uprightImage(frame);
        const result = checkImage(image, models, runRef.current);
        const { pixels: _pixels, ...info } = frame;
        onSampleRef.current({ result, ms: performance.now() - start, frame: info });
      } catch (error) {
        console.warn('[live] frame check failed', String(error));
      } finally {
        readyAt.setBlocking(startedAt + config.live.intervalMs);
      }
    },
    [readyAt],
  );

  const onFrame = useCallback(
    (frame: Frame) => {
      'worklet';
      if (Date.now() < readyAt.getDirty() || !frame.hasPixelBuffer || frame.isPlanar) {
        frame.dispose();
        return;
      }
      readyAt.setBlocking(BUSY);
      const live: LiveFrame = {
        pixels: frame.getPixelBuffer().slice(0), // a copy: the buffer goes with the Frame
        width: frame.width,
        height: frame.height,
        bytesPerRow: frame.bytesPerRow,
        pixelFormat: frame.pixelFormat,
        orientation: frame.orientation,
        mirrored: frame.isMirrored,
      };
      frame.dispose();
      scheduleOnRN(check, live);
    },
    [readyAt, check],
  );

  // RGB frames about preview size (4:3 like the photo); the worklet copies them as they come.
  return useFrameOutput({
    pixelFormat: 'rgb',
    targetResolution: TARGET_RESOLUTION,
    enablePreviewSizedOutputBuffers: true,
    onFrame,
  });
}
