import type { ColorValue } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

// The prototype's button glyphs (components/capture-screen.tsx), drawn in the label's color.
export function CameraGlyph({ color }: { color: ColorValue }) {
  return (
    <Svg fill="none" height={22} viewBox="0 0 24 24" width={22}>
      <Path
        d="M4 9a2 2 0 0 1 2-2h1.5l.9-1.5A1.5 1.5 0 0 1 9.7 4.7h4.6a1.5 1.5 0 0 1 1.3.8L16.5 7H18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9Z"
        stroke={color}
        strokeLinejoin="round"
        strokeWidth={1.8}
      />
      <Circle cx={12} cy={13} r={3.3} stroke={color} strokeWidth={1.8} />
    </Svg>
  );
}

export function UploadGlyph({ color }: { color: ColorValue }) {
  return (
    <Svg fill="none" height={20} viewBox="0 0 24 24" width={20}>
      <Path d="M12 15V4.5M7.5 9 12 4.5 16.5 9" stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} />
      <Path d="M5 14.5V18a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 18v-3.5" stroke={color} strokeLinecap="round" strokeWidth={1.8} />
    </Svg>
  );
}
