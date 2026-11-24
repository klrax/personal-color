import type { SkImage } from '@shopify/react-native-skia';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { TURN_MESSAGES } from '../live/turnMessages';
import { checkTurnPhoto, measureDepth, type TurnView } from '../pipeline/headTurn';
import { loadModels } from '../photo/analyzeOnPhone';
import { loadPhoto, pickPhoto } from '../photo/loadPhoto';
import { finishReading, getPendingReading } from '../photo/pendingReading';
import { PillButton } from '../theme/PillButton';
import { Screen } from '../theme/Screen';
import { colors, fonts } from '../theme/tokens';

// D10, upload: head-turn photos are optional. Leaving them out is allowed, with a clear warning.
const WARNING =
  'Without these photos, facial depth is left out. Depth moves the light / deep side of your chart, so your season could come out different.';
const NO_FOCAL = "Your photo doesn't say which lens took it, so depth can't be measured from it.";
const NOT_MEASURED = {
  'no-fit': "We couldn't measure depth from these. Choose photos with the head turned further.",
  expression: 'The expression changes between these photos. Choose photos with the same expression.',
} as const;
const UNREADABLE = "This photo couldn't be opened. Please choose another one.";

export default function HeadTurnUpload() {
  const pending = getPendingReading();
  const [firstTurn, setFirstTurn] = useState<TurnView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!pending) return <Redirect href="/upload" />;

  const done = (score: number | null) => {
    // A double tap: the first one already finished and cleared the reading.
    if (!getPendingReading()) return;
    finishReading(pending, score);
    router.replace('/results');
  };

  const measure = (second: TurnView) => {
    if (!pending.front || !firstTurn || pending.focal35 === null) return;
    const result = measureDepth(pending.front, [firstTurn, second], pending.focal35);
    if (result.ok) return done(result.score);
    setFirstTurn(null);
    setError(NOT_MEASURED[result.reason]);
  };

  // Frees the photo whatever happens; null front can't happen for an accepted reading.
  const checked = async (image: SkImage) => {
    try {
      const models = await loadModels();
      return checkTurnPhoto(models, image, pending.front!, firstTurn?.yawDegrees ?? null);
    } finally {
      image.dispose();
    }
  };

  const check = async (uri: string) => {
    const loaded = await loadPhoto(uri);
    if (!loaded.ok) return setError(UNREADABLE);
    const photo = await checked(loaded.image);
    if (!photo.ok) return setError(TURN_MESSAGES[photo.problem]);
    if (firstTurn) return measure(photo.view);
    setFirstTurn(photo.view);
  };

  const choose = async () => {
    setError(null);
    const picked = await pickPhoto();
    if (picked.canceled) return;
    setBusy(true);
    await check(picked.uri).catch(() => setError(UNREADABLE));
    setBusy(false);
  };

  const canMeasure = pending.focal35 !== null && pending.front !== null;
  const label = firstTurn ? 'Choose the other side' : 'Choose a photo turned to one side';
  return (
    <Screen title="Add head-turn photos?">
      <View style={styles.middle}>
        <Text style={styles.text}>Two photos from the same moment as your first one: your head turned about 25° to each side, with the same expression and light.</Text>
        <Text style={styles.warning}>{canMeasure ? WARNING : `${NO_FOCAL} ${WARNING}`}</Text>
      </View>
      {canMeasure ? <PillButton disabled={busy} label={busy ? 'Checking…' : label} onPress={choose} /> : null}
      <PillButton disabled={busy} label="Continue without depth" onPress={() => done(null)} secondary />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: { flex: 1, justifyContent: 'center', gap: 14 },
  text: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: colors.ink },
  warning: { padding: 12, borderRadius: 12, backgroundColor: colors.tipChip, fontFamily: fonts.semiBold, fontSize: 14, lineHeight: 20, color: colors.ink },
  error: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.accentDeep, textAlign: 'center' },
});
