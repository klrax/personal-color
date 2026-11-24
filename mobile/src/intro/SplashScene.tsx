import {
  Blend,
  Blur,
  Canvas,
  Circle,
  FillType,
  Group,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Shadow,
  Skia,
  SweepGradient,
  useClock,
  vec,
  type SkPath,
} from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useDerivedValue, useReducedMotion, type SharedValue } from 'react-native-reanimated';
import { colors } from '../theme/tokens';
import { BUBBLES, SPARKLES, bubbleAt, phaseAt, sparkleAt, type Bubble, type Sparkle } from './keyframes';
import { SplashFace } from './SplashFace';

// The prototype's splash scene (components/splash-face.tsx, splash-decor.tsx, app/globals.css
// .lc-intro*, .lc-splash*), drawn in one Skia canvas, back to front: the pink background, the
// character, bubbles and sparkles, the rose vignette.

// Pastels from the screen's own palette, so the film reads as a sheen on the pink.
const FILM = ['#ffcbdf', '#ffdcc6', '#fbeec4', '#d3edda', '#d0e4f3', '#e2d4f0', '#ffcbdf'];

// A soap bubble: a nearly clear body (broad highlight, small catch-light, faint underside tint) and
// the iridescent film masked to a ring at the edge. The prototype's CSS gradients use the
// farthest-corner size of the bubble's box, converted here to radii; its glassy rim gradient starts
// outside the circle (73% of the corner distance), so it never shows and isn't drawn.
function BubbleShape({ bubble, time, height, reduceMotion }: { bubble: Bubble; time: SharedValue<number>; height: number; reduceMotion: boolean }) {
  const { width } = useWindowDimensions();
  const s = bubble.size;
  const r = s / 2;
  const cx = bubble.x * width;
  // Animated: starts with its top 180 pt below the screen bottom (CSS bottom: -180px).
  const startCy = height + 180 - r;
  const restCy = bubble.restY * height + r;
  const state = useDerivedValue(() =>
    reduceMotion
      ? { dx: 0, dy: 0, scale: 1, opacity: bubble.peak * 0.7 }
      : bubbleAt(phaseAt(time.value / 1000, bubble.durSec, bubble.delaySec), bubble, height),
  );
  const transform = useDerivedValue(() => [
    { translateX: cx + state.value.dx },
    { translateY: (reduceMotion ? restCy : startCy) + state.value.dy },
    { scale: state.value.scale },
  ]);
  const opacity = useDerivedValue(() => state.value.opacity);
  // The film turns backwards once per 0.9 × the rise (lc-bubble-shimmer, reverse). CSS conic
  // gradients start at the top, Skia's sweep at 3 o'clock: −90°.
  const film = useDerivedValue(() => {
    const turn = reduceMotion ? 0 : 1 - phaseAt(time.value / 1000, bubble.durSec * 0.9, bubble.delaySec);
    return [{ rotate: ((bubble.spin - 90 + 360 * turn) * Math.PI) / 180 }];
  });
  const at = (x: number, y: number) => vec(-r + x * s, -r + y * s);
  return (
    <Group opacity={opacity} transform={transform}>
      <Circle cx={0} cy={0} r={r}>
        <RadialGradient c={at(0.7, 0.74)} colors={['rgba(150, 205, 255, 0.16)', 'rgba(150, 205, 255, 0)']} r={1.019 * s * 0.4} />
      </Circle>
      <Circle cx={0} cy={0} r={r}>
        <RadialGradient c={at(0.32, 0.3)} colors={['rgba(255, 255, 255, 0.5)', 'rgba(255, 255, 255, 0)']} r={0.976 * s * 0.22} />
      </Circle>
      <Circle cx={0} cy={0} r={r}>
        <RadialGradient c={at(0.24, 0.22)} colors={['rgba(255, 255, 255, 0.95)', 'rgba(255, 255, 255, 0)']} r={1.089 * s * 0.07} />
      </Circle>
      {/* Film: visible from 79% of the radius, reaching 64% at the edge (the CSS mask's ramp, cut
          by the circle), screen-blended at half opacity. */}
      <Group blendMode="screen" opacity={0.5}>
        <Circle cx={0} cy={0} r={r}>
          <Blend mode="dstIn">
            <SweepGradient c={vec(0, 0)} colors={FILM} transform={film} />
            <RadialGradient c={vec(0, 0)} colors={['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0.64)']} positions={[0, 0.792, 1]} r={r} />
          </Blend>
          <Blur blur={0.5} />
        </Circle>
      </Group>
    </Group>
  );
}

function sparklePath(size: number): SkPath {
  // The prototype's clip-path polygon, centred on 0.
  const points = [[50, 0], [60, 40], [100, 50], [60, 60], [50, 100], [40, 60], [0, 50], [40, 40]];
  const path = Skia.PathBuilder.Make();
  points.forEach(([x, y], i) => {
    const px = ((x - 50) * size) / 100;
    const py = ((y - 50) * size) / 100;
    if (i === 0) path.moveTo(px, py);
    else path.lineTo(px, py);
  });
  return path.close().detach();
}

function SparkleShape({ sparkle, time, reduceMotion }: { sparkle: Sparkle; time: SharedValue<number>; reduceMotion: boolean }) {
  const { width, height } = useWindowDimensions();
  const path = useMemo(() => sparklePath(sparkle.size), [sparkle.size]);
  const state = useDerivedValue(() =>
    reduceMotion ? { opacity: 0.7, scale: 1, rotateDeg: 45 } : sparkleAt(phaseAt(time.value / 1000, sparkle.durSec, sparkle.delaySec)),
  );
  const transform = useDerivedValue(() => [
    { translateX: sparkle.x * width + sparkle.size / 2 },
    { translateY: sparkle.y * height + sparkle.size / 2 },
    { scale: state.value.scale },
    { rotate: (state.value.rotateDeg * Math.PI) / 180 },
  ]);
  const opacity = useDerivedValue(() => state.value.opacity);
  return (
    <Group opacity={opacity} transform={transform}>
      <Path color="#ffffff" path={path}>
        <Shadow blur={2.5} color="rgba(255, 222, 240, 0.95)" dx={0} dy={0} />
      </Path>
    </Group>
  );
}

// The rose vignette (CSS inset box-shadow 0 0 120px 34px): a band of the shadow color outside a
// rect inset by the 34 pt spread, blurred (CSS blur radius 120 = sigma 60).
function vignettePath(width: number, height: number): SkPath {
  return Skia.PathBuilder.Make()
    .addRect(Skia.XYWHRect(-240, -240, width + 480, height + 480))
    .addRect(Skia.XYWHRect(34, 34, width - 68, height - 68))
    .setFillType(FillType.EvenOdd) // the band between the two rects
    .detach();
}

// `touches` counts touches on the splash (the character's blink restarts its wait on each).
export function SplashScene({ touches }: { touches: number }) {
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const time = useClock();
  const vignette = useMemo(() => vignettePath(width, height), [width, height]);
  return (
    <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Rect height={height} width={width} x={0} y={0}>
        <LinearGradient colors={[colors.otome.pinkTop, colors.otome.pinkBottom]} end={vec(0, height)} start={vec(0, 0)} />
      </Rect>
      <SplashFace touches={touches} />
      {BUBBLES.map((bubble, i) => (
        <BubbleShape bubble={bubble} height={height} key={i} reduceMotion={reduceMotion} time={time} />
      ))}
      {SPARKLES.map((sparkle, i) => (
        <SparkleShape key={i} reduceMotion={reduceMotion} sparkle={sparkle} time={time} />
      ))}
      <Path color="rgba(214, 120, 165, 0.3)" path={vignette}>
        <Blur blur={60} />
      </Path>
    </Canvas>
  );
}
