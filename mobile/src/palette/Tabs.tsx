// A segmented tab row (the prototype's .lc-tab-track / .lc-tab): equal-width tabs on a tinted track,
// the active one filled with the accent.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../theme/tokens';

export function Tabs<T extends string>({ tabs, active, onSelect, small = false }: {
  tabs: { id: T; label: string }[];
  active: T;
  onSelect: (id: T) => void;
  small?: boolean;
}) {
  return (
    <View accessibilityRole="tablist" style={styles.track}>
      {tabs.map(({ id, label }) => (
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: id === active }}
          key={id}
          onPress={() => onSelect(id)}
          style={[styles.tab, small && styles.tabSmall, id === active && styles.tabActive]}>
          <Text style={[styles.label, small && styles.labelSmall, id === active && styles.labelActive]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 20, backgroundColor: 'rgba(185, 133, 148, 0.12)' },
  tab: { flex: 1, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 16, alignItems: 'center' },
  tabSmall: { paddingVertical: 6 },
  tabActive: { backgroundColor: colors.accent },
  label: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.ink55 },
  labelSmall: { fontSize: 12.5 },
  labelActive: { color: colors.pillText },
});
