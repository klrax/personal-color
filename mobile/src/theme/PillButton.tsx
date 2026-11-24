import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, type ColorValue } from 'react-native';
import { colors, fonts } from './tokens';

// The prototype's .lc-btn-primary / .lc-btn-secondary.
// `icon` draws a glyph before the label in the label's color.
export function PillButton({ label, onPress, secondary = false, disabled = false, icon }: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  icon?: (color: ColorValue) => ReactNode;
}) {
  const labelStyle = secondary ? styles.secondaryLabel : styles.primaryLabel;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.base, secondary ? styles.secondary : styles.primary, disabled && styles.disabled]}>
      {icon?.(labelStyle.color)}
      <Text style={labelStyle}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { width: '100%', borderRadius: 30, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center' },
  primary: {
    height: 56,
    backgroundColor: colors.accent,
    boxShadow: '0 12px 26px -10px rgba(147, 96, 109, 0.35)',
  },
  secondary: { height: 52, borderWidth: 1.5, borderColor: colors.accentLine },
  disabled: { opacity: 0.55 },
  primaryLabel: { fontFamily: fonts.bold, fontSize: 16, letterSpacing: 0.3, color: colors.pillText },
  secondaryLabel: { fontFamily: fonts.bold, fontSize: 15, color: colors.accentDeep },
});
