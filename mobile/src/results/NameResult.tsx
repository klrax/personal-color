// "Name this result" on Results (D8): readings save themselves under their sub-season's name; this
// renames one, e.g. after a friend's or family member's reading. Prototype: rename-result-action.tsx.
import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, fonts } from '../theme/tokens';

// `onFocus`: lets the screen scroll the field above the keyboard.
export function NameResult({ name, onRename, onFocus }: { name: string; onRename: (name: string) => void; onFocus?: () => void }) {
  const [value, setValue] = useState(name);
  const [feedback, setFeedback] = useState<string | null>(null);

  const save = () => {
    const trimmed = value.trim();
    if (!trimmed) {
      setFeedback('Give this result a name first.');
      return;
    }
    onRename(trimmed);
    Keyboard.dismiss();
    setFeedback(`Renamed to "${trimmed}".`);
  };

  return (
    <View style={styles.section}>
      <Text style={styles.title}>Name this result</Text>
      <Text style={styles.text}>
        Saved automatically. Give it a name so it&apos;s easy to find later, especially if you&apos;re testing with friends or
        family.
      </Text>
      <View style={styles.row}>
        <TextInput
          accessibilityLabel="Result name"
          onChangeText={(text) => {
            setValue(text);
            setFeedback(null);
          }}
          onFocus={onFocus}
          onSubmitEditing={save}
          placeholder="Name (e.g. Mom)"
          placeholderTextColor={colors.ink40}
          returnKeyType="done"
          style={styles.input}
          value={value}
        />
        <Pressable accessibilityRole="button" onPress={save} style={styles.button}>
          <Text style={styles.buttonText}>Save name</Text>
        </Pressable>
      </View>
      {feedback ? <Text style={styles.feedback}>{feedback}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 40 },
  title: { fontFamily: fonts.semiBold, fontSize: 20, color: colors.ink, textAlign: 'center' },
  text: { marginTop: 10, marginHorizontal: 6, fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 21.6, color: 'rgba(31, 31, 31, 0.65)', textAlign: 'center' },
  row: { flexDirection: 'row', gap: 8, marginTop: 14 },
  input: {
    flex: 1,
    height: 46,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.accentLine,
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.ink,
  },
  button: { height: 46, paddingHorizontal: 16, borderRadius: 14, backgroundColor: colors.accent, justifyContent: 'center' },
  buttonText: { fontFamily: fonts.bold, fontSize: 14, color: colors.pillText },
  feedback: { marginTop: 8, fontFamily: fonts.regular, fontSize: 13, color: colors.ink62, textAlign: 'center' },
});
