import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraGlyph, UploadGlyph } from '../theme/glyphs';
import { PillButton } from '../theme/PillButton';
import { Screen } from '../theme/Screen';
import { SelfieGuide } from '../theme/SelfieGuide';
import { colors, fonts } from '../theme/tokens';

// Take or upload a selfie (the prototype's components/capture-screen.tsx, choice view): no title,
// the guide drawing as the hero and the copy as its caption, the two buttons pinned at the bottom.
// Every visit counts as a first visit until saved results exist (D8 adds the returning-user tip
// and Back to Results).
const FIRST_TIME_POINTS = [
  'One photo, analyzed on your device',
  'Bright, natural light in front of you — face a window, not a lamp behind or above you',
  'See the colors that flatter you, for clothes and makeup',
];

export default function Start() {
  return (
    <Screen>
      <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.back}>
        <Text style={styles.backText}>← Back</Text>
      </Pressable>
      <View accessibilityLabel="Take or upload a selfie" style={styles.hero}>
        <SelfieGuide size="hero" />
        <View style={styles.caption}>
          <Text style={styles.copy}>
            One photo places you on the warm/cool, light/deep map — so you get a season and a palette that actually
            flatter you.
          </Text>
          {FIRST_TIME_POINTS.map((point) => (
            <View key={point} style={styles.point}>
              <View style={styles.dot} />
              <Text style={styles.pointText}>{point}</Text>
            </View>
          ))}
        </View>
      </View>
      <PillButton icon={(color) => <CameraGlyph color={color} />} label="Take a selfie" onPress={() => router.push('/camera')} />
      <PillButton icon={(color) => <UploadGlyph color={color} />} label="Upload from photos" onPress={() => router.push('/upload')} secondary />
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { alignSelf: 'flex-start', paddingVertical: 8 },
  backText: { fontFamily: fonts.regular, fontSize: 13, color: colors.ink40 },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 },
  caption: { maxWidth: 360, gap: 6 },
  copy: { fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 21, color: 'rgba(31, 31, 31, 0.7)', textAlign: 'center', marginBottom: 4 },
  point: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  dot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: colors.accent },
  pointText: { flexShrink: 1, fontFamily: fonts.regular, fontSize: 12.5, color: colors.ink55, textAlign: 'center' },
});
