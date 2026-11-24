import { Image, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { colors, fonts } from './tokens';

// How a good selfie looks (the prototype's components/selfie-guide.tsx and its drawing,
// public/images/sample_face-480.png). `small` is the upload dialog's size; `hero` fills the
// take-or-upload screen, capped at 42% of the screen height or 380 pt (.lc-selfie-guide-hero).
const CHECKS = ['Eyes open', 'Hair off your face', 'Mouth closed'];
const ASPECT = 480 / 563;

export function SelfieGuide({ size = 'small' }: { size?: 'small' | 'hero' }) {
  const { height: screenHeight } = useWindowDimensions();
  const width = size === 'small' ? 168 : Math.min(0.42 * screenHeight, 380) * ASPECT;
  return (
    <View style={styles.guide}>
      <Image
        accessibilityLabel="Example selfie: face straight-on, eyes open, hair off the face, mouth closed"
        source={require('../../assets/images/selfie-guide.png')}
        style={{ width, height: width / ASPECT }}
      />
      <View style={styles.checks}>
        {CHECKS.map((check) => (
          <Text key={check} style={styles.check}>
            <Text style={styles.tick}>✓ </Text>
            {check}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  guide: { alignItems: 'center', gap: 12 },
  checks: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12 },
  check: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.ink62 },
  tick: { color: colors.accentDeep },
});
