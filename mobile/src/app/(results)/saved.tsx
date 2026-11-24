import { router } from 'expo-router';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { setCurrentResult } from '../../photo/currentResult';
import { CHART_SIZE, ChartPlane } from '../../results/ChartPlane';
import { toPx } from '../../results/chartLayout';
import { savedToResult, type SavedResult } from '../../saved/savedResults';
import { useSavedResults } from '../../saved/useSavedResults';
import { Screen } from '../../theme/Screen';
import { colors, fonts } from '../../theme/tokens';

// Saved readings (D8): every saved reading as a dot on one chart, to compare people on the same
// phone, and as a list to reopen or delete. Prototype: components/saved-results-screen.tsx.
const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export default function Saved() {
  const { saved, remove } = useSavedResults();
  const open = (entry: SavedResult) => {
    setCurrentResult(savedToResult(entry));
    router.navigate('/results');
  };
  const confirmDelete = (entry: SavedResult) =>
    Alert.alert(`Delete "${entry.name}"?`, 'This reading and its photo are removed from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove(entry.id) },
    ]);

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false} style={styles.scroll}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>Compare results</Text>
          <Text style={styles.title}>Saved results</Text>
          <Text style={styles.sub}>
            {saved.length === 0 ? 'Nothing saved yet' : `${saved.length} saved ${saved.length === 1 ? 'result' : 'results'}`}
          </Text>
        </View>
        {saved.length === 0 ? (
          <Text style={styles.empty}>
            Once you get a reading, it&apos;s saved here: great for comparing readings with friends and family who try this on
            the same phone.
          </Text>
        ) : (
          <>
            {/* Dots sit outside the plane's rounded clip, so a reading at the chart's edge isn't cut off. */}
            <View style={styles.chart}>
              <ChartPlane />
              {saved.map((entry) => {
                const at = toPx(entry.reading.point, CHART_SIZE);
                return (
                  <Pressable
                    accessibilityLabel={`View ${entry.name}'s result`}
                    accessibilityRole="button"
                    key={entry.id}
                    onPress={() => open(entry)}
                    style={[styles.dotWrap, { left: at.x - 50, top: at.y - 8 }]}>
                    <View style={styles.dot} />
                    <Text numberOfLines={1} style={styles.dotLabel}>
                      {entry.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.list}>
              {saved.map((entry) => (
                <View key={entry.id} style={styles.card}>
                  <Pressable accessibilityLabel={`Open ${entry.name}`} accessibilityRole="button" onPress={() => open(entry)} style={styles.cardMain}>
                    {entry.thumbnail ? <Image source={{ uri: entry.thumbnail }} style={styles.thumb} /> : <View style={styles.thumb} />}
                    <View style={styles.cardInfo}>
                      <Text numberOfLines={1} style={styles.cardName}>
                        {entry.name}
                      </Text>
                      <Text style={styles.cardMeta}>
                        <Text style={styles.cardSeason}>{entry.reading.variant}</Text> · {formatDate(entry.savedAt)}
                      </Text>
                    </View>
                  </Pressable>
                  <Pressable accessibilityLabel={`Delete ${entry.name}`} accessibilityRole="button" hitSlop={8} onPress={() => confirmDelete(entry)} style={styles.delete}>
                    <Text style={styles.deleteText}>×</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  body: { paddingTop: 42, paddingBottom: 24 },
  header: { alignItems: 'center' },
  eyebrow: { fontFamily: fonts.bold, fontSize: 11.5, letterSpacing: 2.5, color: colors.accent, textTransform: 'uppercase' },
  title: { marginTop: 2, fontFamily: fonts.semiBold, fontSize: 40, lineHeight: 46, color: colors.ink },
  sub: { marginTop: 6, fontFamily: fonts.regular, fontSize: 12.5, letterSpacing: 1, color: colors.ink55, textTransform: 'uppercase' },
  empty: { marginTop: 24, marginHorizontal: 6, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 21.6, color: 'rgba(31, 31, 31, 0.65)', textAlign: 'center' },
  chart: { alignSelf: 'center', marginTop: 22, marginBottom: 12 },
  dotWrap: { position: 'absolute', width: 100, alignItems: 'center' },
  dot: { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.lipDeep, borderWidth: 2.5, borderColor: '#ffffff', boxShadow: '0 2px 6px rgba(31, 31, 31, 0.22)' },
  dotLabel: { marginTop: 2, maxWidth: 100, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 10, overflow: 'hidden', backgroundColor: 'rgba(255, 255, 255, 0.9)', fontFamily: fonts.bold, fontSize: 10, color: colors.ink },
  list: { marginTop: 28, gap: 10 },
  card: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, backgroundColor: colors.tipChip, paddingRight: 6 },
  cardMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10 },
  thumb: { width: 48, height: 60, borderRadius: 10, backgroundColor: colors.stripeB },
  cardInfo: { flex: 1, gap: 2 },
  cardName: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.ink },
  cardMeta: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.ink55 },
  cardSeason: { fontFamily: fonts.semiBold, color: colors.accentDeep },
  delete: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  deleteText: { fontSize: 22, lineHeight: 24, color: colors.ink40 },
});
