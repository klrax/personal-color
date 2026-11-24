import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { setCurrentPhoto } from '../photo/currentPhoto';
import { loadPhoto, pickPhoto } from '../photo/loadPhoto';
import { PillButton } from '../theme/PillButton';
import { Screen } from '../theme/Screen';
import { SelfieGuide } from '../theme/SelfieGuide';
import { colors, fonts } from '../theme/tokens';

// The prototype's upload dialog (components/upload-dialog.tsx) as a screen.
const TIPS = [
  'Face the camera straight-on with your whole face in frame',
  'Bright, natural light from in front of you (face a window) — not behind you or overhead, no filters',
];

const MESSAGES = {
  'unsupported-format': 'Please choose a photo taken with your camera.',
  unreadable: "This photo couldn't be opened. Please choose another one.",
} as const;

export default function Upload() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = async () => {
    setError(null);
    const picked = await pickPhoto();
    if (picked.canceled) return;
    setBusy(true);
    const result = await loadPhoto(picked.uri).catch(() => ({ ok: false, reason: 'unreadable' }) as const);
    setBusy(false);
    if (!result.ok) {
      setError(MESSAGES[result.reason]);
      return;
    }
    setCurrentPhoto({ image: result.image, format: result.format, source: 'upload', cameraPhoto: picked.cameraPhoto, focal35: picked.focal35 });
    router.push('/analyzing');
  };

  return (
    <Screen title="Choose a good photo">
      <View style={styles.middle}>
        <SelfieGuide />
        {TIPS.map((tip, i) => (
          <View key={tip} style={styles.tip}>
            <Text style={styles.chip}>{i + 1}</Text>
            <Text style={styles.tipText}>{tip}</Text>
          </View>
        ))}
      </View>
      <PillButton disabled={busy} label={busy ? 'Opening…' : 'Choose a photo'} onPress={choose} />
      <PillButton label="Cancel" onPress={() => router.back()} secondary />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: { flex: 1, justifyContent: 'center', gap: 14 },
  tip: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  chip: {
    width: 22,
    height: 22,
    borderRadius: 11,
    overflow: 'hidden',
    textAlign: 'center',
    lineHeight: 22,
    backgroundColor: colors.tipChip,
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.accentDeep,
  },
  tipText: { flex: 1, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.ink },
  error: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.accentDeep, textAlign: 'center' },
});
