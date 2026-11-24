// The swatch grid (tile + shade name), four across: Apparel as garment silhouettes, everything else as
// flat tiles. With `onSelect` the tiles are buttons (try a shade on the photo) and `activeHex` gets the
// accent ring. Prototype: components/palette-grid.tsx.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { PaletteColor } from '../pipeline/palettes';
import { colors, fonts } from '../theme/tokens';
import { GARMENT_SHAPES, GarmentIcon } from './GarmentIcon';

const COLUMNS = 4;
const GAP = 14;

type Props = {
  colors: PaletteColor[];
  clothing?: boolean;
  onSelect?: (hex: string) => void;
  activeHex?: string | null;
  selectLabel?: (color: PaletteColor) => string;
};

export function PaletteGrid({ colors: shades, clothing = false, onSelect, activeHex, selectLabel }: Props) {
  const [width, setWidth] = useState(0);
  // Half a pixel spare: with a fractional width, rounding can push four tiles a hair over and wrap the last.
  const tile = width > 0 ? (width - GAP * (COLUMNS - 1)) / COLUMNS - 0.5 : 0;
  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.grid} testID="palette-grid">
      {tile > 0
        ? shades.map((color, index) => {
            const active = !!activeHex && activeHex.toUpperCase() === color.hex.toUpperCase();
            const swatch = clothing ? (
              <View style={[styles.swatch, styles.clothing, { width: tile, height: tile }]}>
                <GarmentIcon fill={color.hex} shape={GARMENT_SHAPES[index % GARMENT_SHAPES.length]} size={tile * 0.62} />
              </View>
            ) : (
              <View style={[styles.swatch, { width: tile, height: tile, backgroundColor: color.hex }, active && styles.active]} />
            );
            const body = (
              <>
                {swatch}
                <Text style={styles.name}>{color.name}</Text>
              </>
            );
            // Keyed by position: makeup lists can repeat a name.
            const key = `${index}-${color.name}`;
            return onSelect ? (
              <Pressable
                accessibilityLabel={selectLabel ? selectLabel(color) : color.name}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                key={key}
                onPress={() => onSelect(color.hex)}
                style={[styles.item, { width: tile }]}>
                {body}
              </Pressable>
            ) : (
              <View key={key} style={[styles.item, { width: tile }]}>
                {body}
              </View>
            );
          })
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, marginTop: 14 },
  item: { alignItems: 'center', gap: 6 },
  swatch: { borderRadius: 16, borderWidth: 1, borderColor: 'rgba(31, 31, 31, 0.15)', boxShadow: '0 6px 14px -8px rgba(31, 31, 31, 0.16)' },
  clothing: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(31, 31, 31, 0.04)' },
  active: { borderWidth: 3, borderColor: colors.accentDeep },
  name: { fontFamily: fonts.regular, fontSize: 11.5, lineHeight: 14.4, textAlign: 'center', color: colors.ink55 },
});
