// Spike A6 (throwaway): pick a photo, decode it with Skia, run the landmark models with
// fast-tflite and time each step. The photo stays on the phone. Remove after the spike.
import { Canvas, Image, Points, Skia, vec, type SkImage } from '@shopify/react-native-skia';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { loadTensorflowModel, type TfliteModel } from 'react-native-fast-tflite';

import { detectFaces, detectLandmarks, readRegion, type FaceLandmarks } from './faceLandmarks';
import { pipelineConfig } from '../pipeline/config';
import { pick } from '../pipeline/contours';
import { cropFace } from '../pipeline/faceCrop';
import { centroid } from '../pipeline/geometry';
import { measureIris, measureSclera } from '../pipeline/eyes';
import { findFace } from '../pipeline/landmarks';
import { fitLight, lightingCorrection } from '../pipeline/lightingCorrection';
import { lipsBlocked, measureLips } from '../pipeline/lips';
import { shadingGrid } from '../pipeline/shading';
import { whiteBalance } from '../pipeline/whiteBalance';

type Models = { detector: TfliteModel; landmarker: TfliteModel; loadMs: number };
type Result = { image: SkImage; landmarks: FaceLandmarks | null; lines: string[] };

// The per-pixel stages work on the face scaled to this width (cheek edge to cheek edge).
const FACE_WIDTH = 600;

const now = () => performance.now();
const ms = (start: number) => `${Math.round(now() - start)} ms`;

// sRGB → CIELAB (D65), the per-pixel cost the pipeline pays most often.
function labLightnessAndChroma(r: number, g: number, b: number): [number, number] {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [rl, gl, bl] = [lin(r / 255), lin(g / 255), lin(b / 255)];
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : t / 0.128418 + 4 / 29);
  const fx = f((0.4124564 * rl + 0.3575761 * gl + 0.1804375 * bl) / 0.95047);
  const fy = f(0.2126729 * rl + 0.7151522 * gl + 0.072175 * bl);
  const fz = f((0.0193339 * rl + 0.119192 * gl + 0.9503041 * bl) / 1.08883);
  return [116 * fy - 16, Math.hypot(500 * (fx - fy), 200 * (fy - fz))];
}

// sRGB byte → linear light, computed once for all 256 values (replaces 3 powers per pixel).
const SRGB_TO_LINEAR = Float64Array.from({ length: 256 }, (_, value) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

// Same math as labLightnessAndChroma, as one loop over RGBA bytes: lookup table, no array per pixel.
function meanLightnessAndChroma(rgba: Uint8Array): [number, number] {
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : t / 0.128418 + 4 / 29);
  let lightnessSum = 0;
  let chromaSum = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const rl = SRGB_TO_LINEAR[rgba[i]];
    const gl = SRGB_TO_LINEAR[rgba[i + 1]];
    const bl = SRGB_TO_LINEAR[rgba[i + 2]];
    const fx = f((0.4124564 * rl + 0.3575761 * gl + 0.1804375 * bl) / 0.95047);
    const fy = f(0.2126729 * rl + 0.7151522 * gl + 0.072175 * bl);
    const fz = f((0.0193339 * rl + 0.119192 * gl + 0.9503041 * bl) / 1.08883);
    const a = 500 * (fx - fy);
    const b = 200 * (fy - fz);
    lightnessSum += 116 * fy - 16;
    chromaSum += Math.sqrt(a * a + b * b);
  }
  const count = rgba.length / 4;
  return [lightnessSum / count, chromaSum / count];
}

async function analyze(models: Models, asset: ImagePicker.ImagePickerAsset): Promise<Result> {
  const lines = [`file: ${asset.fileName ?? '?'} (${asset.mimeType ?? '?'}), picker ${asset.width}×${asset.height}`];
  const total = now();

  let start = now();
  const image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(asset.uri));
  if (!image) throw new Error('Skia could not decode this photo');
  lines.push(`decode: ${ms(start)}, ${image.width()}×${image.height()}`);

  // Exact-match decode check: mean and first pixel of a 64×64 patch at the image center, drawn 1:1.
  const cx = Math.floor(image.width() / 2) - 32;
  const cy = Math.floor(image.height() / 2) - 32;
  const patch = readRegion(image, cx, cy, 64, 64);
  const mean = [0, 1, 2].map((c) => {
    let sum = 0;
    for (let i = c; i < patch.length; i += 4) sum += patch[i];
    return (sum / (patch.length / 4)).toFixed(3);
  });
  lines.push(`center patch (${cx}, ${cy}) 64×64: mean RGB ${mean.join(' / ')}, first pixel ${patch[0]} ${patch[1]} ${patch[2]}`);

  start = now();
  const faces = detectFaces(models.detector, image);
  lines.push(`detector: ${ms(start)}, ${faces.length} face(s)${faces.length ? `, score ${faces[0].score.toFixed(2)}` : ''}`);
  if (faces.length === 0) return { image, landmarks: null, lines };

  const main = faces.reduce((a, b) =>
    (b.box.x1 - b.box.x0) * (b.box.y1 - b.box.y0) > (a.box.x1 - a.box.x0) * (a.box.y1 - a.box.y0) ? b : a,
  );
  start = now();
  const landmarks = detectLandmarks(models.landmarker, image, main);
  lines.push(`landmarks: ${ms(start)}, ${landmarks.points.length} points, presence ${landmarks.presence.toFixed(3)}`);

  // Per-pixel speed: the face crop (box + 15% margin) scaled so the face is FACE_WIDTH wide
  // (landmarks 234 and 454, never enlarged), then CIELAB per pixel with both loops.
  const marginX = (main.box.x1 - main.box.x0) * 0.15;
  const marginY = (main.box.y1 - main.box.y0) * 0.15;
  const x0 = Math.max(0, Math.floor(main.box.x0 - marginX));
  const y0 = Math.max(0, Math.floor(main.box.y0 - marginY));
  const width = Math.min(image.width(), Math.ceil(main.box.x1 + marginX)) - x0;
  const height = Math.min(image.height(), Math.ceil(main.box.y1 + marginY)) - y0;
  const [leftCheek, rightCheek] = [landmarks.points[234], landmarks.points[454]];
  const faceWidth = Math.hypot(rightCheek.x - leftCheek.x, rightCheek.y - leftCheek.y);
  const scale = Math.min(1, FACE_WIDTH / faceWidth);
  start = now();
  const crop = readRegion(image, x0, y0, width, height, scale);
  const cropSize = `${Math.round(width * scale)}×${Math.round(height * scale)}`;
  lines.push(
    `face crop read: ${ms(start)}, face ${Math.round(faceWidth)} px → ×${scale.toFixed(3)}, ${cropSize} = ${(crop.length / 4 / 1e6).toFixed(2)} MP`,
  );
  start = now();
  let lightnessSum = 0;
  let chromaSum = 0;
  for (let i = 0; i < crop.length; i += 4) {
    const [lightness, chroma] = labLightnessAndChroma(crop[i], crop[i + 1], crop[i + 2]);
    lightnessSum += lightness;
    chromaSum += chroma;
  }
  const count = crop.length / 4;
  lines.push(`CIELAB, old loop: ${ms(start)} (mean L* ${(lightnessSum / count).toFixed(6)}, C* ${(chromaSum / count).toFixed(6)})`);
  start = now();
  const [meanLightness, meanChroma] = meanLightnessAndChroma(crop);
  lines.push(`CIELAB, lookup table: ${ms(start)} (mean L* ${meanLightness.toFixed(6)}, C* ${meanChroma.toFixed(6)})`);

  // B2 check: the production pipeline (src/pipeline) on the same photo, against the spike's landmarks.
  start = now();
  const found = findFace(models, image);
  lines.push(
    `pipeline findFace: ${ms(start)}, ${found.ok ? `${found.faceCount} face(s), presence ${found.presence.toFixed(3)}` : found.reason}`,
  );
  if (found.ok) {
    const gaps = found.landmarks.map((p, i) => Math.hypot(p.x - landmarks.points[i].x, p.y - landmarks.points[i].y));
    lines.push(`pipeline vs spike landmarks: max ${Math.max(...gaps).toFixed(2)} px`);
    start = now();
    const faceCrop = cropFace(image, found.landmarks);
    const { region } = faceCrop;
    lines.push(
      `pipeline cropFace: ${ms(start)}, oval box ${region.width}×${region.height} at (${region.x}, ${region.y}) → ×${faceCrop.scale.toFixed(3)} = ${faceCrop.width}×${faceCrop.height}`,
    );

    // B4 check: regions on the crop. Raw crop (white balance is B5), so the iris and lip colors are
    // only a sanity check; times and pixel counts are real.
    const rgb = (c: { r: number; g: number; b: number } | null) =>
      c ? `${Math.round(c.r * 255)} ${Math.round(c.g * 255)} ${Math.round(c.b * 255)}` : '—';
    start = now();
    const sclera = measureSclera(faceCrop, faceCrop.landmarks);
    lines.push(
      `B4 sclera: ${ms(start)}, ${sclera.pixelCount} px (share ${sclera.visibleShare.toFixed(5)}), usable ${sclera.usable}, RGB ${rgb(sclera.color)}, disagreement ${sclera.disagreement?.toFixed(3) ?? '—'}`,
    );
    start = now();
    const iris = measureIris(faceCrop, faceCrop.landmarks);
    lines.push(`B4 iris: ${ms(start)}, ${iris.pixelCount} px, RGB ${rgb(iris.color)}`);
    start = now();
    const blocked = lipsBlocked(faceCrop, faceCrop.landmarks);
    lines.push(`B4 lipsBlocked: ${ms(start)}, ${blocked}`);
    start = now();
    const lips = measureLips(faceCrop, faceCrop.landmarks);
    lines.push(
      `B4 lips: ${ms(start)}, ${lips.pixelCount} → ${lips.cleanedPixelCount} px, core RGB ${rgb(lips.color)}, L* ${lips.lab?.L.toFixed(1) ?? '—'} C* ${lips.lab?.C.toFixed(1) ?? '—'}, redness ${lips.redness.toFixed(3)}`,
    );

    // B5 / B6 checks: white balance (eye whites, else skin highlights) and lighting correction,
    // both on the raw crop. Compare with the golden values in the S2 log.
    start = now();
    const balanced = whiteBalance(faceCrop, sclera.usable ? sclera.color : null);
    lines.push(
      `B5 white balance: ${ms(start)}, ${balanced.source}, ${balanced.applied ? `light RGB ${rgb(balanced.illuminant)}` : `not applied (${balanced.reason})`}`,
    );
    start = now();
    const correction = lightingCorrection(faceCrop, faceCrop.landmarks);
    const { light } = correction;
    lines.push(
      `B6 lighting: ${ms(start)}, ${correction.reason}, lipScale ${correction.lipScale.toFixed(3)}, irisScale ${correction.irisScale.toFixed(3)} (direct ${correction.directIrisScale.toFixed(3)}), shading lip ${light?.lipShading.toFixed(3) ?? '—'} eye ${light?.eyeShading.toFixed(3) ?? '—'}, share ${light?.directionalShare.toFixed(3) ?? '—'}${correction.clamped ? ', clamped' : ''}`,
    );
    // Where B6's time goes, and the landmarks' depth against the prototype's (z scale, B9).
    start = now();
    const grid = shadingGrid(faceCrop, faceCrop.landmarks, pipelineConfig.lightingCorrection.grid);
    const gridMs = ms(start);
    start = now();
    if (grid) fitLight(grid, faceCrop.landmarks);
    lines.push(`B6 split: grid ${gridMs}, fit (normals + least squares) ${ms(start)}`);
    const depths = faceCrop.landmarks.slice(0, 468).map((p) => p.z);
    const [leftEye, rightEye] = [centroid(pick(faceCrop.landmarks, 'leftEye')), centroid(pick(faceCrop.landmarks, 'rightEye'))];
    const eyeDistance = Math.hypot(leftEye.x - rightEye.x, leftEye.y - rightEye.y);
    lines.push(
      `B6 depth: z spread ${((Math.max(...depths) - Math.min(...depths)) / eyeDistance).toFixed(3)} eye distances (golden indoor-natural-light-indirect-light 1.552)`,
    );
  }

  lines.push(`total (without model load): ${ms(total)}`);
  return { image, landmarks, lines };
}

export function SpikeScreen() {
  const [models, setModels] = useState<Models | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [status, setStatus] = useState('Loading models…');
  const { width: screenWidth } = useWindowDimensions();

  useEffect(() => {
    const start = now();
    Promise.all([
      loadTensorflowModel(require('../../assets/models/face_detector.tflite'), []),
      loadTensorflowModel(require('../../assets/models/face_landmarks_detector.tflite'), []),
    ])
      .then(([detector, landmarker]) => {
        setModels({ detector, landmarker, loadMs: now() - start });
        setStatus(`Models loaded in ${Math.round(now() - start)} ms`);
      })
      .catch((error: unknown) => setStatus(`Model load failed: ${String(error)}`));
  }, []);

  const pickAndAnalyze = async () => {
    if (!models) return;
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      quality: 1,
      // iOS converts HEIC to a JPEG it can share (keeps orientation and the Display P3 profile);
      // Skia can't decode HEIC (A8). quality 1 = least JPEG compression.
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (picked.canceled) return;
    setStatus('Analyzing…');
    try {
      setResult(await analyze(models, picked.assets[0]));
      setStatus(`Models loaded in ${Math.round(models.loadMs)} ms`);
    } catch (error) {
      setStatus(`Failed: ${String(error)}`);
    }
  };

  const scale = result ? screenWidth / result.image.width() : 1;
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>A6 landmark spike</Text>
      <Text>{status}</Text>
      <Button title="Pick a photo" onPress={pickAndAnalyze} disabled={!models} />
      {result && (
        <View>
          {result.lines.map((line) => (
            <Text key={line} selectable style={styles.line}>
              {line}
            </Text>
          ))}
          <Canvas style={{ width: screenWidth, height: result.image.height() * scale }}>
            <Image image={result.image} x={0} y={0} width={screenWidth} height={result.image.height() * scale} fit="fill" />
            {result.landmarks && (
              <Points
                points={result.landmarks.points.map((p) => vec(p.x * scale, p.y * scale))}
                mode="points"
                color="lime"
                strokeWidth={3}
              />
            )}
          </Canvas>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { paddingTop: 60, paddingBottom: 40, gap: 8 },
  title: { fontSize: 20, fontWeight: '600', paddingHorizontal: 12 },
  line: { fontFamily: 'monospace', fontSize: 12, paddingHorizontal: 12 },
});
