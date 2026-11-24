// The Makeup page's shades: Lips · Blush · Eyeshadow sub-tabs, the part's copy and its shades. With
// `onTry` (a photo to try them on) a tap tries the shade and `applied` rings it. A sideways swipe on the
// shades steps the sub-tabs. Prototype: components/makeup-shades.tsx.
import { StyleSheet, Text, View } from 'react-native';
import type { VariantPalette } from '../pipeline/palettes';
import { colors, fonts } from '../theme/tokens';
import { PaletteGrid } from './PaletteGrid';
import { SwipePager } from './SwipePager';
import { Tabs } from './Tabs';

export type MakeupPart = 'lips' | 'blush' | 'eyeshadow';
export const MAKEUP_PARTS: { id: MakeupPart; label: string; description: string }[] = [
  { id: 'lips', label: 'Lips', description: 'The closest lip shades to your reading — bolder or softer, both work.' },
  { id: 'blush', label: 'Blush', description: 'Soft flush tones near your natural undertone.' },
  { id: 'eyeshadow', label: 'Eyeshadow', description: 'Soft neutrals to color. Dark shades show as a smaller, defined line; light shades blend out.' },
];

type Props = {
  palette: VariantPalette;
  active: MakeupPart;
  onPart: (part: MakeupPart) => void;
  applied?: Partial<Record<MakeupPart, string>>;
  onTry?: (part: MakeupPart, hex: string) => void;
};

export function MakeupShades({ palette, active, onPart, applied = {}, onTry }: Props) {
  const index = MAKEUP_PARTS.findIndex((p) => p.id === active);
  // One part's copy and shades, a page of the sub-tab pager.
  const shades = (at: number) => {
    const { id, description } = MAKEUP_PARTS[at];
    return (
      <>
        <Text style={styles.copy}>{description}</Text>
        <PaletteGrid
          activeHex={onTry ? applied[id] : null}
          colors={palette[id]}
          onSelect={onTry ? (hex) => onTry(id, hex) : undefined}
          selectLabel={(color) => `Try ${color.name} on your photo`}
        />
      </>
    );
  };
  return (
    <View style={styles.wrap}>
      <Tabs active={active} onSelect={onPart} small tabs={MAKEUP_PARTS} />
      {/* Swipes here step Lips · Blush · Eyeshadow only, never to another category. */}
      <SwipePager
        count={MAKEUP_PARTS.length}
        index={index}
        minHeight={240}
        onIndex={(at) => onPart(MAKEUP_PARTS[at].id)}
        page={shades}
        testID="makeup-shades-page"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Full width also inside the try-on, which centres its children.
  wrap: { marginTop: 14, alignSelf: 'stretch' },
  copy: { marginTop: 10, marginHorizontal: 6, fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 18.75, color: colors.ink55, textAlign: 'center' },
});
