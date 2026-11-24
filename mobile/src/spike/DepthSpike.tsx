// Spike F7 screen: pick the three photos of a head-turn sequence (taken back to back with the
// Camera app: straight, ~25° left, ~25° right), find the landmarks in each, and show the face depth
// from all three next to the one-photo estimate. Results are also logged to Metro.
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { analyzePhoto } from '../pipeline/analyze';
import { chartPoint } from '../pipeline/chart';
import { pipelineConfig } from '../pipeline/config';
import { depthScore, withDepth } from '../pipeline/depthFactor';
import type { RawScores } from '../pipeline/scores';
import { findFace, type Point3 } from '../pipeline/landmarks';
import { classifySeason } from '../pipeline/season';
import { loadModels } from '../photo/analyzeOnPhone';
import { loadPhoto } from '../photo/loadPhoto';
import { PillButton } from '../theme/PillButton';
import { Screen } from '../theme/Screen';
import { colors, fonts } from '../theme/tokens';
import { depthMeasures, fitDepthPerspective, LANDMARK, nasalProtrusion } from '../pipeline/faceDepth';

const STEPS = ['Straight at the camera', 'Head turned ~25° to your left', 'Head turned ~25° to your right'];
// The face mesh without the iris rings: the rigid face (the factorization assumes one rigid shape).
const MESH = Array.from({ length: 468 }, (_, i) => i);

type Season = { variant: string; lightDeep: number };
type Result = {
  measures: ReturnType<typeof depthMeasures>;
  single: Record<string, number>;
  yaw: number[];
  residual: number;
  focal: number;
  protrusion: number; // nasal protrusion ÷ outer eye distance
  score: number;
  season: { without: Season; with: Season } | null; // the front photo's reading (F8)
};
// `scores`: the front photo's raw scores (null for the turned photos, or without a lip reading).
type Shot = { landmarks: Point3[]; camera: { focal: number; width: number; height: number }; scores: RawScores | null };

// The 35 mm-equivalent focal length (EXIF) in pixels: 35 mm film's diagonal is 43.27 mm.
const focalPixels = (focal35: number, width: number, height: number) => (focal35 / 43.27) * Math.hypot(width, height);

const fixed = (value: number) => value.toFixed(3);

export function DepthSpike() {
  const [views, setViews] = useState<Shot[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const add = async () => {
    setStatus(null);
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      quality: 1,
      exif: true,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (picked.canceled) return;
    const focal35 = Number(picked.assets[0].exif?.FocalLenIn35mmFilm);
    if (!focal35) return setStatus('This photo has no focal length (EXIF): take it with the Camera app.');
    setStatus('Finding the face…');
    try {
      const photo = await loadPhoto(picked.assets[0].uri);
      if (!photo.ok) return setStatus(`Couldn't open the photo (${photo.reason}).`);
      const [width, height] = [photo.image.width(), photo.image.height()];
      const models = await loadModels();
      const found = findFace(models, photo.image);
      // The front photo (the first) also gets the season reading, without and with depth (F8).
      const analysis = views.length === 0 && found.ok ? analyzePhoto(models, photo.image) : null;
      photo.image.dispose();
      if (!found.ok) return setStatus('No face found in that photo.');
      const scores = analysis?.status === 'analyzed' ? analysis.scores : null;
      const next = [...views, { landmarks: found.landmarks, camera: { focal: focalPixels(focal35, width, height), width, height }, scores }];
      setViews(next);
      setStatus(null);
      if (next.length === 3) setResult(compute(next));
    } catch (error) {
      setStatus(`Failed: ${String(error)}`);
    }
  };

  const compute = (sequence: Shot[]): Result | null => {
    // One camera for the sequence (same phone, same lens): the front photo's.
    const fit = fitDepthPerspective(sequence.map((view) => view.landmarks), MESH, [LANDMARK.rightEyeOuter, LANDMARK.leftEyeOuter], LANDMARK.noseTip, sequence[0].camera);
    if (!fit) {
      setStatus('These three photos give no depth: turn the head further between them.');
      return null;
    }
    // One photo: the landmark model's own depth (smaller z = closer), in eye distances.
    const front = sequence[0].landmarks;
    const eye = Math.hypot(front[LANDMARK.rightEyeOuter].x - front[LANDMARK.leftEyeOuter].x, front[LANDMARK.rightEyeOuter].y - front[LANDMARK.leftEyeOuter].y);
    const measures = depthMeasures((i) => fit.shape.get(i)![2]);
    const protrusion = nasalProtrusion((i) => fit.shape.get(i)!);
    const score = depthScore({ ...measures, nasalProtrusion: protrusion });
    const scores = sequence[0].scores;
    const read = (s: RawScores): Season => ({ variant: classifySeason(chartPoint(s)).variant, lightDeep: s.lightDeep });
    const result = {
      measures,
      protrusion,
      score,
      season: scores ? { without: read(scores), with: read(withDepth(scores, score)) } : null,
      single: depthMeasures((i) => -front[i].z / eye),
      yaw: fit.yawDegrees,
      residual: fit.residual,
      focal: sequence[0].camera.focal,
    };
    console.log(`[F7 depth] ${JSON.stringify(result)}`);
    return result;
  };

  const reset = () => {
    setViews([]);
    setResult(null);
    setStatus(null);
  };

  return (
    <Screen title="Face depth (spike)">
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.text}>
          Take three selfies in a row with the Camera app, same place and light, neutral face, same distance. Then pick them
          here in this order.
        </Text>
        {STEPS.map((step, i) => (
          <Text key={step} style={[styles.step, i < views.length && styles.done]}>
            {i < views.length ? '✓' : `${i + 1}.`} {step}
            {result && ` · turn ${result.yaw[i].toFixed(0)}°`}
          </Text>
        ))}
        {status ? <Text style={styles.status}>{status}</Text> : null}
        {result ? (
          <View style={styles.table}>
            <Text style={styles.head}>Stands out (eye distances) · 3 photos · one photo</Text>
            {(Object.keys(result.measures) as (keyof Result['measures'])[]).map((key) => (
              <Text key={key} style={styles.row}>
                {key}: {fixed(result.measures[key])} · {fixed(result.single[key])}
              </Text>
            ))}
            <Text style={styles.row}>Fit error: {fixed(result.residual)} (high = expression changed) · focal {result.focal.toFixed(0)} px</Text>
            <Text style={styles.head}>
              Nasal protrusion {fixed(result.protrusion)} → depth score {result.score.toFixed(2)} vs the references (+ = deeper)
            </Text>
            {result.season ? (
              <Text style={styles.row}>
                Front photo: {result.season.without.variant} (light/deep {result.season.without.lightDeep.toFixed(2)}) → with depth ×
                {pipelineConfig.depthFactor.weight}: {result.season.with.variant} ({result.season.with.lightDeep.toFixed(2)})
              </Text>
            ) : (
              <Text style={styles.row}>Front photo: no season reading (no lips found)</Text>
            )}
          </View>
        ) : null}
      </ScrollView>
      {views.length < 3 ? <PillButton label={`Pick photo ${views.length + 1}`} onPress={add} /> : null}
      <PillButton label="Start over" onPress={reset} secondary />
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { gap: 10, paddingVertical: 12 },
  text: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.ink },
  step: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.ink55 },
  done: { color: colors.accentDeep },
  status: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.accentDeep },
  table: { gap: 4, marginTop: 8 },
  head: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink },
  row: { fontFamily: fonts.regular, fontSize: 13, color: colors.ink },
});
