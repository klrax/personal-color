// "Your colors" on Results (D7): the reading's sub-season palette in three pages, Apparel · Makeup ·
// Jewelry, switched by the tabs or by a sideways swipe on the page (the row slides, SwipePager).
// On the Makeup page the shades below the photo swipe between Lips · Blush · Eyeshadow only (their own
// pager in MakeupShades); the photo above swipes the categories (user, 2026-11-02).
// The colors follow the reading's exact point (B21, dynamicPalette.ts); the Worst switch beside the
// title shows the opposite reading's colors instead, for the whole section (the user's placement,
// 2026-10-08). Prototype: components/color-categories.tsx (its shop links are v1.1).
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ChartPoint } from '../pipeline/chart';
import type { VariantPalette } from '../pipeline/palettes';
import type { SeasonVariant } from '../pipeline/season';
import { colors, fonts } from '../theme/tokens';
import { shiftPalette } from './dynamicPalette';
import { MakeupShades, type MakeupPart } from './MakeupShades';
import { PaletteGrid } from './PaletteGrid';
import { SwipePager } from './SwipePager';
import { Tabs } from './Tabs';
import { worstPalette } from './worstColors';

type Category = 'apparel' | 'makeup' | 'jewelry';
const CATEGORIES: { id: Category; label: string; caption: string }[] = [
  { id: 'apparel', label: 'Apparel', caption: 'Wardrobe shades that suit your coloring.' },
  { id: 'makeup', label: 'Makeup', caption: 'Lip, blush and eyeshadow shades that suit you.' },
  { id: 'jewelry', label: 'Jewelry', caption: 'Metal and gem tones that complement your undertone.' },
];

// `makeup`: the Makeup page's content when there's something richer than the swatches (the try-on); it
// gets the sub-tab showing and a way to change it.
type MakeupPage = (palette: VariantPalette, part: MakeupPart, onPart: (part: MakeupPart) => void) => ReactNode;

type Mode = 'best' | 'worst';

export function YourColors({ variant, point, makeup }: { variant: SeasonVariant; point: ChartPoint; makeup?: MakeupPage }) {
  const best = useMemo(() => shiftPalette(variant, point), [variant, point]);
  const worst = useMemo(() => worstPalette(point, variant), [variant, point]);
  const [mode, setMode] = useState<Mode>('best');
  const palette = mode === 'worst' ? worst.palette : best;
  const [active, setActive] = useState(0);
  // The Makeup sub-tab, kept while another category shows.
  const [part, setPart] = useState<MakeupPart>('lips');
  const { id } = CATEGORIES[active];

  const render = (index: number) => {
    const which = CATEGORIES[index].id;
    if (which === 'apparel') return <PaletteGrid clothing colors={palette.apparel} />;
    if (which === 'jewelry') return <PaletteGrid colors={palette.jewelry} />;
    // Keyed by mode: switching starts the try-on afresh (a clean before / after, as the prototype).
    return <Fragment key={mode}>{makeup?.(palette, part, setPart) ?? <MakeupShades active={part} onPart={setPart} palette={palette} />}</Fragment>;
  };
  const caption = mode === 'worst' ? `Colors that work against your coloring — they suit ${worst.variant}.` : CATEGORIES[active].caption;

  return (
    <View style={styles.section} testID="your-colors">
      <View style={styles.header}>
        <Text style={styles.title}>Your colors</Text>
        <WorstSwitch on={mode === 'worst'} onToggle={() => setMode(mode === 'worst' ? 'best' : 'worst')} />
      </View>
      <View style={styles.tabs}>
        <Tabs active={id} onSelect={(next) => setActive(CATEGORIES.findIndex((c) => c.id === next))} tabs={CATEGORIES} />
      </View>
      <Text style={styles.caption}>{caption}</Text>
      <SwipePager count={CATEGORIES.length} index={active} minHeight={320} onIndex={setActive} page={render} testID="your-colors-page" />
      <View style={styles.progressTrack}>
        <View style={[styles.progressThumb, { left: `${(active * 100) / CATEGORIES.length}%`, width: `${100 / CATEGORIES.length}%` }]} />
      </View>
    </View>
  );
}

function WorstSwitch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <Pressable
      accessibilityLabel="Show worst colors"
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      hitSlop={8}
      onPress={onToggle}
      style={styles.switchRow}>
      <Text style={styles.switchLabel}>Worst</Text>
      <View style={[styles.switchTrack, on && styles.switchTrackOn]}>
        <View style={[styles.switchThumb, on && styles.switchThumbOn]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 40 },
  header: { justifyContent: 'center' },
  switchRow: { position: 'absolute', right: 4, flexDirection: 'row', alignItems: 'center', gap: 6 },
  switchLabel: { fontFamily: fonts.semiBold, fontSize: 12, color: colors.ink55 },
  switchTrack: { width: 38, height: 22, borderRadius: 999, backgroundColor: 'rgba(185, 133, 148, 0.25)' },
  switchTrackOn: { backgroundColor: colors.accent },
  switchThumb: {
    position: 'absolute',
    top: 3,
    left: 3,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOpacity: 0.2,
    shadowRadius: 1,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  switchThumbOn: { transform: [{ translateX: 16 }] },
  title: { fontFamily: fonts.semiBold, fontSize: 20, color: colors.ink, textAlign: 'center' },
  tabs: { marginTop: 16 },
  caption: { marginTop: 10, marginHorizontal: 6, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, color: colors.ink55, textAlign: 'center' },
  progressTrack: { marginTop: 16, height: 4, borderRadius: 4, backgroundColor: 'rgba(185, 133, 148, 0.16)', overflow: 'hidden' },
  progressThumb: { position: 'absolute', top: 0, bottom: 0, borderRadius: 4, backgroundColor: colors.accent },
});
