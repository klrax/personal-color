import { Group, Image, useImage } from '@shopify/react-native-skia';
import { useEffect, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useDerivedValue, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { startBlinking, type Blinker, type EyeState } from './blink';

// The prototype's splash character (components/splash-face.tsx, public/splash-face/, 2048 × 2732),
// drawn in the splash's Skia canvas: the body layer with the current eye layer on top, so a blink is
// hard cuts that only change the eyes. All four eye layers load up front.
const TORSO = require('../../assets/splash-face/torso.png');
const EYES: Record<EyeState, number> = {
  opened: require('../../assets/splash-face/eyes-opened.png'),
  'half-closed': require('../../assets/splash-face/eyes-half-closed.png'),
  'almost-closed': require('../../assets/splash-face/eyes-almost-closed.png'),
  closed: require('../../assets/splash-face/eyes-closed.png'),
};
const ASPECT = 2048 / 2732;
// The prototype's object-position calc(50% - 70px) top: the art sits 70 pt left of centred.
const SHIFT_LEFT = 70;

// The eye layer to show. `touches` counts touches on the splash: each one restarts the 10 s wait
// for the next blink. No blinking with Reduce Motion.
export function useBlink(touches: number): EyeState {
  const reduceMotion = useReducedMotion();
  const [eyes, setEyes] = useState<EyeState>('opened');
  const blinker = useRef<Blinker | null>(null);
  useEffect(() => {
    if (reduceMotion) return;
    blinker.current = startBlinking(setEyes);
    return () => blinker.current?.stop();
  }, [reduceMotion]);
  useEffect(() => {
    if (touches > 0) blinker.current?.touched();
  }, [touches]);
  return eyes;
}

export function SplashFace({ touches }: { touches: number }) {
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const eyes = useBlink(touches);
  const torso = useImage(TORSO);
  const eyeImages = {
    opened: useImage(EYES.opened),
    'half-closed': useImage(EYES['half-closed']),
    'almost-closed': useImage(EYES['almost-closed']),
    closed: useImage(EYES.closed),
  };

  // Fades in growing from 103% (lc-splash-face-in, 0.5 s), once the body layer has loaded.
  const shown = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (torso) shown.value = withTiming(1, { duration: 500 });
  }, [shown, torso]);
  const opacity = useDerivedValue(() => shown.value);
  const transform = useDerivedValue(() => [{ scale: 1.03 - 0.03 * shown.value }]);

  // Cover the screen, anchored to the top.
  const w = Math.max(width, height * ASPECT);
  const rect = { x: (width - w) / 2 - SHIFT_LEFT, y: 0, width: w, height: w / ASPECT };
  return (
    <Group opacity={opacity} origin={{ x: width / 2, y: height / 2 }} transform={transform}>
      <Image fit="fill" image={torso} {...rect} />
      <Image fit="fill" image={eyeImages[eyes]} {...rect} />
    </Group>
  );
}
