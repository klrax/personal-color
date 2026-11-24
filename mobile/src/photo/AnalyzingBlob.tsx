import { Canvas, LinearGradient, RoundedRect, useClock, vec } from '@shopify/react-native-skia';
import { useDerivedValue } from 'react-native-reanimated';

// The prototype's analyzing blob (.lc-analyzing-blob, lc-blob-shift): a rounded square whose
// butter → lavender → pink gradient (2.2× its size, 135°) drifts across and back every 6 s. Drawn
// by Skia on the UI thread, so it keeps moving while the pipeline holds the JavaScript thread.
const W = 175;
const H = 184;
const CYCLE_MS = 6000;

export function AnalyzingBlob() {
  const time = useClock();
  // Background position 0% 30% → 100% 70% → back, ease-in-out.
  const position = useDerivedValue(() => {
    const f = (time.value % CYCLE_MS) / CYCLE_MS;
    const half = f < 0.5 ? f * 2 : (1 - f) * 2;
    return half * half * (3 - 2 * half);
  });
  const start = useDerivedValue(() => vec(-1.2 * W * position.value, -1.2 * H * (0.3 + 0.4 * position.value)));
  const end = useDerivedValue(() => vec(start.value.x + 2.2 * W, start.value.y + 2.2 * H));
  return (
    <Canvas style={{ width: W, height: H }}>
      <RoundedRect height={H} r={50} width={W} x={0} y={0}>
        <LinearGradient colors={['#ffe99e', '#c6c2ff', '#ffc8e9']} end={end} start={start} />
      </RoundedRect>
    </Canvas>
  );
}
