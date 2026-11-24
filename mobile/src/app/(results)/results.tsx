import { Redirect, router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { getCurrentResult, setCurrentResult } from '../../photo/currentResult';
import { MakeupPreview } from '../../palette/MakeupPreview';
import { YourColors } from '../../palette/YourColors';
import { NameResult } from '../../results/NameResult';
import { ReadingConfidence } from '../../results/ReadingConfidence';
import { SeasonChart } from '../../results/SeasonChart';
import { renameSaved } from '../../saved/savedResults';
import { PillButton } from '../../theme/PillButton';
import { Screen } from '../../theme/Screen';
import { colors, fonts } from '../../theme/tokens';

const WITHOUT_DEPTH =
  'Read without head-turn photos, so facial depth isn\'t included. Depth moves the light / deep side of your chart, so this season could differ from a reading that has it.';

// The reading (D6): season header with the primary / secondary pills, the season chart, the
// confidence panel, what the reading means, the reading's colours (D7) and its name (D8). Prototype: components/results-screen.tsx;
// its palette preview is D7 (colors following the reading's point, B21).
export default function Results() {
  const result = getCurrentResult();
  const scroll = useRef<ScrollView>(null);
  const [colorsY, setColorsY] = useState(0);
  const [visit, setVisit] = useState(0);
  // Results stays mounted under the tabs: leaving it counts as a new visit (cleanup runs on blur).
  useFocusEffect(useCallback(() => () => setVisit((count) => count + 1), []));
  if (!result) return <Redirect href="/start" />;
  const { reading } = result;
  const retake = () => router.push('/start');
  return (
    <Screen>
      {/* The keyboard shrinks the scroll area instead of covering the name field; "handled": with the
          keyboard open, a tap on Save name still saves (by default the first tap only closes it). */}
      <KeyboardAvoidingView behavior="padding" style={styles.scroll}>
        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          ref={scroll}
          showsVerticalScrollIndicator={false}
          style={styles.scroll}>
          <View style={styles.header}>
            <Text style={styles.eyebrow}>Your season is</Text>
            <Text adjustsFontSizeToFit numberOfLines={1} style={styles.variant}>
              {reading.variant}
            </Text>
            <Text style={styles.sub}>{reading.subDescriptor}</Text>
            <View style={styles.pills}>
              <SeasonPill tag="Primary" text={reading.variant} primary />
              <SeasonPill tag="Secondary" text={reading.secondaryVariant} />
            </View>
          </View>
          <SeasonChart point={reading.point} primary={reading.variant} season={reading.season} secondary={reading.secondaryVariant} />
          <ReadingConfidence confidence={result.confidence} hints={result.hints} notes={result.notes} onRetake={retake} />
          {result.depth?.used === false ? <Text style={styles.depthNote}>{WITHOUT_DEPTH}</Text> : null}
          <Text style={styles.sectionTitle}>What this means</Text>
          <Text style={styles.descriptor}>
            {reading.paragraph} Two independent traits placed you here: how warm or cool your undertone leans, and how light or
            deep your natural coloring is. {reading.variant} is just the name for this corner of the chart.
          </Text>
          <View onLayout={(event) => setColorsY(event.nativeEvent.layout.y)}>
            {/* Keyed by visit: every return to Results starts on Best with nothing tried (user, Nov 7). */}
            <YourColors
              key={visit}
              makeup={
                result.face
                  ? (palette, part, onPart) => <MakeupPreview face={result.face!} onPart={onPart} palette={palette} part={part} point={reading.point} />
                  : undefined
              }
              point={reading.point}
              variant={reading.variant}
            />
          </View>
          {result.savedId ? (
            <NameResult
              key={result.savedId}
              name={result.name ?? reading.variant}
              onFocus={() => setTimeout(() => scroll.current?.scrollToEnd(), 250)}
              onRename={(name) => {
                renameSaved(result.savedId!, name);
                setCurrentResult({ ...result, name });
              }}
            />
          ) : null}
          <View style={styles.actions}>
            <PillButton label="See your colors" onPress={() => scroll.current?.scrollTo({ y: colorsY - 16, animated: true })} />
            <PillButton label="Take test again" onPress={retake} secondary />
          </View>
          {__DEV__ && result.ms !== undefined ? <Text style={styles.meta}>Analysis {(result.ms / 1000).toFixed(1)} s</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function SeasonPill({ tag, text, primary = false }: { tag: string; text: string; primary?: boolean }) {
  return (
    <View style={[styles.pill, primary ? styles.pillPrimary : styles.pillSecondary]}>
      <Text style={[styles.pillTag, primary ? styles.pillTagPrimary : styles.pillTagSecondary]}>{tag}</Text>
      <Text style={[styles.pillText, primary && styles.pillTextPrimary]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  depthNote: { marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: colors.tipChip, fontFamily: fonts.semiBold, fontSize: 13.5, lineHeight: 19, color: colors.ink },
  scroll: { flex: 1 },
  body: { paddingTop: 42, paddingBottom: 24 },
  header: { alignItems: 'center' },
  eyebrow: { fontFamily: fonts.bold, fontSize: 11.5, letterSpacing: 2.5, color: colors.accent, textTransform: 'uppercase' },
  variant: { marginTop: 2, fontFamily: fonts.semiBold, fontSize: 52, lineHeight: 58, color: colors.ink },
  sub: { marginTop: 6, fontFamily: fonts.regular, fontSize: 12.5, letterSpacing: 1, color: colors.ink55, textTransform: 'uppercase' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 12 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 5, paddingLeft: 6, paddingRight: 12, borderRadius: 999 },
  pillPrimary: { backgroundColor: colors.accent },
  pillSecondary: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.accent, backgroundColor: 'rgba(185, 133, 148, 0.06)' },
  pillTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
    fontFamily: fonts.bold,
    fontSize: 9.5,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  pillTagPrimary: { backgroundColor: 'rgba(255, 255, 255, 0.28)', color: colors.pillText },
  pillTagSecondary: { backgroundColor: 'rgba(185, 133, 148, 0.2)', color: colors.ink55 },
  pillText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.ink },
  pillTextPrimary: { color: colors.pillText },
  sectionTitle: { marginTop: 40, fontFamily: fonts.semiBold, fontSize: 20, color: colors.ink, textAlign: 'center' },
  descriptor: {
    marginTop: 10,
    marginHorizontal: 6,
    fontFamily: fonts.regular,
    fontSize: 13.5,
    lineHeight: 21.6,
    color: 'rgba(31, 31, 31, 0.65)',
    textAlign: 'center',
  },
  actions: { marginTop: 36, gap: 12 },
  meta: { marginTop: 16, fontFamily: fonts.semiBold, fontSize: 12, color: colors.ink40, textAlign: 'center' },
});
