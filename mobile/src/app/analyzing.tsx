import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AnalyzingBlob } from '../photo/AnalyzingBlob';
import { analyzeOnPhone } from '../photo/analyzeOnPhone';
import { getCurrentPhoto, type CurrentPhoto } from '../photo/currentPhoto';
import { finishReading, setPendingReading, type PendingReading } from '../photo/pendingReading';
import { FAILED_MESSAGE, rejectionMessage } from '../photo/rejectionMessage';
import { pipelineConfig } from '../pipeline/config';
import { measureDepth } from '../pipeline/headTurn';
import { PillButton } from '../theme/PillButton';
import { Screen } from '../theme/Screen';
import { colors, fonts } from '../theme/tokens';

// The prototype's analyzing screen (components/analyzing-screen.tsx). Its % counter and changing
// status lines are left out: the pipeline holds the JavaScript thread, so they couldn't update.
const NOT_MEASURED = {
  'no-fit': "We couldn't measure your face's depth. Let's take the photos again, turning a little further.",
  expression: 'Your face changed between the photos. Keep the same expression and take them again.',
} as const;

// What follows an accepted photo (D10): a selfie already has its head-turn photos, so depth is measured
// here; an upload is asked for them. Returns a message when the selfie has to be retaken.
function continueReading(reading: PendingReading, photo: CurrentPhoto): string | null {
  if (!pipelineConfig.depthFactor.enabled) {
    finishReading(reading, null, false);
    router.replace('/results');
    return null;
  }
  if (!photo.headTurn) {
    setPendingReading(reading);
    router.replace('/head-turn-upload');
    return null;
  }
  const result = measureDepth(photo.headTurn.front, photo.headTurn.turns, photo.focal35 ?? pipelineConfig.headTurn.fallbackFocal35);
  if (!result.ok) return NOT_MEASURED[result.reason];
  finishReading(reading, result.score);
  router.replace('/results');
  return null;
}

export default function Analyzing() {
  const photo = getCurrentPhoto();
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!photo) return;
    let active = true;
    // Let the screen draw first: the analysis blocks JavaScript until it's done.
    const timer = setTimeout(() => {
      analyzeOnPhone(photo.image, { cameraPhoto: photo.cameraPhoto })
        .then(({ outcome, ms, thumbnail, face, front }) => {
          if (!active) return;
          if (outcome.status === 'rejected') {
            setMessage(rejectionMessage(outcome));
            return;
          }
          const retake = continueReading({ outcome, ms, thumbnail, face, front, focal35: photo.focal35 ?? null }, photo);
          if (retake) setMessage(retake);
        })
        .catch(() => active && setMessage(FAILED_MESSAGE));
    }, 100);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [photo]);

  if (!photo) return <Redirect href="/upload" />;
  if (message) {
    return (
      <Screen title="Let's try another photo">
        <View style={styles.middle}>
          <Text style={styles.message}>{message}</Text>
        </View>
        <PillButton label="Try another photo" onPress={() => router.replace(photo.source === 'camera' ? '/camera' : '/upload')} />
      </Screen>
    );
  }
  return (
    <Screen>
      <View style={styles.center}>
        <Text style={styles.caption}>Analyzing your undertone</Text>
        <Text style={styles.status}>Reading undertones</Text>
        <View style={styles.blobWrap}>
          <AnalyzingBlob />
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  caption: { fontFamily: fonts.semiBold, fontSize: 26, color: colors.ink, textAlign: 'center' },
  status: { fontFamily: fonts.regular, fontSize: 13, color: colors.ink55, textAlign: 'center' },
  blobWrap: { width: 282, height: 263, borderRadius: 91, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.groundBottom },
  middle: { flex: 1, justifyContent: 'center' },
  message: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: colors.ink },
});
