import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Ellipse, Path } from 'react-native-svg';

const READY = '#4cd07d';

// The prototype's .lc-camera-guide: an oval 58% of the width, 3:4, white outline, the rest dimmed.
// Drawn in SVG: rounded corners can't make an ellipse, and a spread shadow doesn't show on Android.
// `ready` (B25, user): the outline turns green while the camera is about to take the photo by itself.
export function FaceGuide({ ready = false }: { ready?: boolean }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const shape = size && (() => {
    const rx = (size.width * 0.58) / 2;
    const ry = (rx * 4) / 3;
    const [cx, cy] = [size.width / 2, size.height / 2];
    // The screen minus the oval (even-odd fill).
    const dim = `M0 0H${size.width}V${size.height}H0Z M${cx - rx} ${cy} a${rx} ${ry} 0 1 0 ${2 * rx} 0 a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
    return { rx, ry, cx, cy, dim };
  })();
  return (
    <View onLayout={(event) => setSize(event.nativeEvent.layout)} pointerEvents="none" style={StyleSheet.absoluteFill}>
      {size && shape ? (
        <Svg height={size.height} width={size.width}>
          <Path d={shape.dim} fill="rgba(31, 31, 31, 0.22)" fillRule="evenodd" />
          <Ellipse cx={shape.cx} cy={shape.cy} fill="none" rx={shape.rx} ry={shape.ry} stroke={ready ? READY : "rgba(255, 255, 255, 0.85)"} strokeWidth={ready ? 4.5 : 3} />
        </Svg>
      ) : null}
    </View>
  );
}
