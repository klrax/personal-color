import { StyleSheet, View } from 'react-native';
import Svg, { Ellipse, Path } from 'react-native-svg';

// A head with an arrow to each side: either side can come first.
export function TurnDrawing({ top }: { top: number }) {
  return (
    <View pointerEvents="none" style={[styles.drawing, { top }]}>
      <Svg accessibilityLabel="Turn your head to the side" height={56} viewBox="0 0 120 56" width={120}>
        <Ellipse cx={60} cy={28} fill="none" rx={17} ry={23} stroke="#ffffff" strokeWidth={2.5} />
        <Path d="M60 22 L56 33 L61 33" fill="none" stroke="#ffffff" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} />
        <Path d="M34 28 H10 M17 21 L10 28 L17 35" fill="none" stroke="#ffffff" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} />
        <Path d="M86 28 H110 M103 21 L110 28 L103 35" fill="none" stroke="#ffffff" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({ drawing: { position: 'absolute', alignSelf: 'center' } });
