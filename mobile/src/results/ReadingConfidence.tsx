// The confidence panel under the results chart (D6): how reliable the photo was, what lowered it,
// and a retake nudge. Prototype: results-screen.tsx `ReadingConfidence` (.lc-confidence*).
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { HINT_MESSAGES, type HintCode } from '../pipeline/confidence';
import { colors, fonts } from '../theme/tokens';

// Below this the panel suggests a retake (the prototype's 0.75; confidence here is 0–100).
export const RETAKE_SUGGESTED_BELOW = 75;

type Props = { confidence: number; hints: HintCode[]; notes: HintCode[]; onRetake: () => void };

export function ReadingConfidence({ confidence, hints, notes, onRetake }: Props) {
  const percent = Math.round(confidence);
  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={styles.title}>Reading confidence</Text>
        <Text style={styles.value}>{percent}%</Text>
      </View>
      <View
        accessibilityLabel={`Reading confidence ${percent}%`}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 100, now: percent }}
        style={styles.track}>
        <View style={[styles.fill, { width: `${Math.max(0, Math.min(100, percent))}%` }]} />
      </View>
      {hints.length > 0 ? (
        <View style={styles.issues}>
          {hints.map((code) => (
            <Text key={code} style={styles.issue}>
              {'• '}
              {HINT_MESSAGES[code]}
            </Text>
          ))}
        </View>
      ) : (
        <Text style={styles.note}>{"Good photo. Nothing reduced the reading's reliability."}</Text>
      )}
      {notes.map((code) => (
        <Text key={code} style={styles.info}>
          {HINT_MESSAGES[code]}
        </Text>
      ))}
      {percent < RETAKE_SUGGESTED_BELOW ? (
        <Pressable accessibilityRole="button" onPress={onRetake}>
          <Text style={styles.retake}>Retake to raise your confidence</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { marginTop: 40, paddingVertical: 16, paddingHorizontal: 18, borderRadius: 16, backgroundColor: colors.tipChip },
  header: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.ink },
  value: { fontFamily: fonts.bold, fontSize: 18, color: colors.accentDeep, fontVariant: ['tabular-nums'] },
  track: { marginTop: 10, height: 8, borderRadius: 4, backgroundColor: 'rgba(31, 31, 31, 0.1)', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: colors.accentDeep },
  issues: { marginTop: 12, gap: 6 },
  issue: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, color: colors.ink62 },
  note: { marginTop: 10, fontFamily: fonts.regular, fontSize: 13, color: colors.ink62 },
  info: { marginTop: 8, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, color: colors.ink40 },
  retake: { marginTop: 12, fontFamily: fonts.semiBold, fontSize: 13, color: colors.accentDeep, textDecorationLine: 'underline' },
});
