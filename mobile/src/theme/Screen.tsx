import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, fonts } from './tokens';

export function Screen({ title, children }: { title?: string; children?: ReactNode }) {
  return (
    <SafeAreaView style={styles.screen}>
      {title ? <Text style={styles.title}>{title}</Text> : null}
      <View style={styles.body}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ground, paddingHorizontal: 24 },
  title: { fontFamily: fonts.black, fontSize: 28, color: colors.ink, marginTop: 24 },
  body: { flex: 1, justifyContent: 'flex-end', gap: 12, paddingBottom: 24 },
});
