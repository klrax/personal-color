// The makeup try-on on Results (D7): the reading's face photo with lip colour, blush and eyeshadow, a
// colour dot for each beside the face (tap it to open that part's shades), Show original, and the
// shades below; tapping a shade tries it. The first shade of each part is on by default. The photo is
// mirrored, as the camera preview was when the user framed the shot. Prototype:
// components/makeup-preview.tsx (its shop links v1.1). The palette comes in already shifted to the
// reading's point, or the worst colors' (YourColors, B21).
import { Canvas, createPicture, Picture, useImage, type SkImage } from '@shopify/react-native-skia';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { makeupAnchors, type MakeupAnchors } from '../makeup/geometry';
import { drawMakeup } from '../makeup/overlay';
import { interpolateMakeupStyle, type MakeupStyle } from '../makeup/style';
import type { ChartPoint } from '../pipeline/chart';
import { centroid } from '../pipeline/geometry';
import type { Point } from '../pipeline/landmarks';
import type { VariantPalette } from '../pipeline/palettes';
import type { SavedFace } from '../saved/savedResults';
import type { FaceFeatures } from '../saved/thumbnail';
import { colors, fonts } from '../theme/tokens';
import { MakeupShades, type MakeupPart } from './MakeupShades';

const MAX_WIDTH = 320;

// Decoded face photos by file, kept for the session: the swipe draws a try-on page per makeup part,
// and each new one would otherwise decode the photo again and show blank meanwhile.
const decoded = new Map<string, SkImage>();
function useFacePhoto(uri: string): SkImage | null {
  const cached = decoded.get(uri) ?? null;
  const loaded = useImage(cached ? null : uri);
  if (loaded && !cached) decoded.set(uri, loaded);
  return cached ?? loaded;
}
const PARTS: MakeupPart[] = ['lips', 'blush', 'eyeshadow'];
const COLOR_FIELD = { lips: 'lipColor', blush: 'blushColor', eyeshadow: 'eyeshadowColor' } as const;

// The dots sit beside the face, level with their feature, all on the blush side, joined to it by a
// leader line. How far out: half the face width is about 1.1 × the eye distance at eye and cheek height
// and 0.85 × at the mouth; kept inside the photo. Photo pixels, not mirrored.
export function dotLayout(features: FaceFeatures, anchors: MakeupAnchors, width: number): Record<MakeupPart, { target: Point; dot: Point }> {
  const faceCenterX = (centroid(features.leftEye).x + centroid(features.rightEye).x) / 2;
  const side = anchors.blushCenter.x >= faceCenterX ? 1 : -1;
  const iod = anchors.interocularDistance;
  const lipCorner = features.lips.reduce((best, p) => (side * p.x > side * best.x ? p : best), features.lips[0]);
  const targets: Record<MakeupPart, [Point, number]> = {
    lips: [lipCorner, 0.85],
    blush: [anchors.blushCenter, 1.1],
    eyeshadow: [anchors.eyeshadowCenter, 1.1],
  };
  const margin = 0.07 * width;
  const place = ([target, halfWidth]: [Point, number]) => ({
    target,
    dot: { x: Math.min(width - margin, Math.max(margin, faceCenterX + side * (halfWidth + 0.15) * iod)), y: target.y },
  });
  return { lips: place(targets.lips), blush: place(targets.blush), eyeshadow: place(targets.eyeshadow) };
}

// `part` / `onPart`: the Lips · Blush · Eyeshadow sub-tab, kept by the section so a swipe can step it.
type Props = { face: SavedFace; point: ChartPoint; palette: VariantPalette; part: MakeupPart; onPart: (part: MakeupPart) => void };

export function MakeupPreview({ face, point, palette, part, onPart: setPart }: Props) {
  const photo = useFacePhoto(face.uri);
  const [boxWidth, setBoxWidth] = useState(0);
  const [tried, setTried] = useState<Partial<Record<MakeupPart, string>>>({});
  const [original, setOriginal] = useState(false);

  const base = useMemo(() => interpolateMakeupStyle(point), [point]);
  const style: MakeupStyle = {
    ...base,
    lipColor: tried.lips ?? palette.lips[0]?.hex ?? base.lipColor,
    blushColor: tried.blush ?? palette.blush[0]?.hex ?? base.blushColor,
    eyeshadowColor: tried.eyeshadow ?? palette.eyeshadow[0]?.hex ?? base.eyeshadowColor,
  };
  const anchors = makeupAnchors(face.features, style);
  const layout = anchors && dotLayout(face.features, anchors, face.width);

  const width = Math.min(MAX_WIDTH, boxWidth);
  const scale = width / face.width;
  const height = face.height * scale;
  // Mirrored for display.
  const toScreen = (p: Point) => ({ x: (face.width - p.x) * scale, y: p.y * scale });

  const picture = useMemo(
    () =>
      photo && width > 0
        ? createPicture((canvas) => {
            canvas.translate(width, 0);
            canvas.scale(-scale, scale);
            canvas.drawImage(photo, 0, 0);
            if (!original) drawMakeup(canvas, face.features, style);
          })
        : null,
    // `style` follows from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [photo, width, scale, original, face, style.lipColor, style.blushColor, style.eyeshadowColor, base],
  );

  const tryShade = (which: MakeupPart, hex: string) => {
    setOriginal(false);
    setTried((current) => ({ ...current, [which]: hex }));
  };
  const reset = (which: MakeupPart) =>
    setTried((current) => {
      const next = { ...current };
      delete next[which];
      return next;
    });

  return (
    <View onLayout={(event) => setBoxWidth(event.nativeEvent.layout.width)} style={styles.wrap} testID="makeup-preview">
      {width > 0 ? (
        <View style={[styles.photo, { width, height }]}>
          <Canvas style={{ width, height }}>{picture ? <Picture picture={picture} /> : null}</Canvas>
          {!original && layout ? (
            <>
              <Svg height={height} pointerEvents="none" style={StyleSheet.absoluteFill} width={width}>
                {PARTS.map((which) => {
                  const [from, to] = [toScreen(layout[which].dot), toScreen(layout[which].target)];
                  return (
                    <Line
                      key={which}
                      stroke="#ffffff"
                      strokeOpacity={which === part ? 1 : 0.85}
                      strokeWidth={which === part ? 2 : 1.25}
                      x1={from.x}
                      x2={to.x}
                      y1={from.y}
                      y2={to.y}
                    />
                  );
                })}
                {PARTS.map((which) => {
                  const at = toScreen(layout[which].target);
                  return <Circle cx={at.x} cy={at.y} fill="rgba(255, 255, 255, 0.9)" key={which} r={Math.max(2, width * 0.008)} />;
                })}
              </Svg>
              {PARTS.map((which) => {
                const at = toScreen(layout[which].dot);
                const size = which === part ? 26 : 22;
                return (
                  <Pressable
                    accessibilityLabel={`${which === 'lips' ? 'Lips' : which === 'blush' ? 'Blush' : 'Eyeshadow'} colors`}
                    accessibilityRole="button"
                    key={which}
                    onPress={() => setPart(which)}
                    style={[
                      styles.dot,
                      which === part && styles.dotActive,
                      { width: size, height: size, borderRadius: size / 2, left: at.x - size / 2, top: at.y - size / 2, backgroundColor: style[COLOR_FIELD[which]] },
                    ]}
                  />
                );
              })}
            </>
          ) : null}
        </View>
      ) : null}
      <Pressable accessibilityRole="button" onPress={() => setOriginal((current) => !current)}>
        <Text style={styles.toggle}>{original ? 'Show with color' : 'Show original'}</Text>
      </Pressable>
      <MakeupShades active={part} applied={{ lips: style.lipColor, blush: style.blushColor, eyeshadow: style.eyeshadowColor }} onPart={setPart} onTry={tryShade} palette={palette} />
      {tried[part] ? (
        <Pressable accessibilityRole="button" onPress={() => reset(part)}>
          <Text style={styles.toggle}>Reset to the first shade</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 14, alignItems: 'center' },
  photo: { borderRadius: 22, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(31, 31, 31, 0.15)' },
  dot: { position: 'absolute', borderWidth: 2, borderColor: '#ffffff', boxShadow: '0 3px 8px -2px rgba(31, 31, 31, 0.22)' },
  dotActive: { boxShadow: `0 0 0 2.5px ${colors.accent}` },
  toggle: { marginTop: 10, fontFamily: fonts.semiBold, fontSize: 13, color: colors.accentDeep, textDecorationLine: 'underline' },
});
