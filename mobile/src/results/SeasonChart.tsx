// The results chart (D6, D11): four season quadrants, the primary sub-season region tinted and the
// secondary striped (exact polygons), the suitable ring, the "You" dot kept inside the chart with its
// label where it's clear. Prototype: results-screen.tsx (.lc-chart*),
// chart-regions.tsx.
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { Defs, Pattern, Polygon, Rect } from 'react-native-svg';
import type { ChartPoint } from '../pipeline/chart';
import type { Season, SeasonVariant } from '../pipeline/season';
import { colors, fonts } from '../theme/tokens';
import { CHART_SIZE as SIZE, ChartPlane } from './ChartPlane';
import { dotPx, placeRegionLabels, regionPolygon, regionSamples, ringDiameterPx, youLabel } from './chartLayout';

type Props = { point: ChartPoint; season: Season; primary: SeasonVariant; secondary: SeasonVariant };

export function SeasonChart({ point, season, primary, secondary }: Props) {
  const { dot, you, regions, pills } = useMemo(() => {
    const at = dotPx(point, SIZE);
    const label = youLabel(at, SIZE);
    const shapes = { primary: regionPolygon(primary, SIZE), secondary: regionPolygon(secondary, SIZE) };
    // Sample points inside each region, as top-left corners `step` apart (the pill placer's cells).
    const step = SIZE / 36;
    const cells = (polygon: typeof shapes.primary) => regionSamples(polygon, SIZE, step).map((p) => ({ x: p.x - step / 2, y: p.y - step / 2 }));
    const spots = placeRegionLabels({
      size: SIZE,
      cellPx: step,
      dot: at,
      you: label,
      regions: [
        { text: primary, cells: cells(shapes.primary) },
        { text: secondary, cells: cells(shapes.secondary) },
      ],
    });
    return { dot: at, you: label, regions: shapes, pills: spots };
  }, [point, primary, secondary]);
  const points = (polygon: { x: number; y: number }[]) => polygon.map((p) => `${p.x},${p.y}`).join(' ');
  const ring = ringDiameterPx(SIZE);
  return (
    <View accessibilityLabel={`Season chart: ${primary}, close to ${secondary}`} style={styles.chart}>
      <ChartPlane
        activeSeason={season}
        svg={
          <>
            <Defs>
              <Pattern height={6} id="secondary-stripes" patternTransform="rotate(45)" patternUnits="userSpaceOnUse" width={6}>
                <Rect fill={colors.accent} height={6} opacity={0.32} width={2.4} />
              </Pattern>
            </Defs>
            <Polygon fill={colors.accent} opacity={0.26} points={points(regions.primary)} />
            <Polygon fill="url(#secondary-stripes)" points={points(regions.secondary)} />
          </>
        }
        under={
          <Animated.View
            entering={FadeIn.duration(600).delay(200)}
            pointerEvents="none"
            style={[styles.ring, { width: ring, height: ring, borderRadius: ring / 2, left: dot.x - ring / 2, top: dot.y - ring / 2 }]}
          />
        }
        over={
          <>
            {pills[0] ? <RegionPill at={pills[0]} text={primary} primary /> : null}
            {pills[1] ? <RegionPill at={pills[1]} text={secondary} /> : null}
          </>
        }
      />
      <Animated.View entering={ZoomIn.duration(500)} style={[styles.dot, { left: dot.x - 9, top: dot.y - 9 }]} />
      <Animated.View entering={FadeIn.duration(500).delay(300)} style={[styles.youWrap, { left: you.x - 40, top: you.y - 11 }]}>
        <Text style={styles.you}>You</Text>
      </Animated.View>
    </View>
  );
}

function RegionPill({ at, text, primary = false }: { at: { x: number; y: number }; text: string; primary?: boolean }) {
  return (
    <View pointerEvents="none" style={[styles.pillWrap, { left: at.x - 80, top: at.y - 10 }]}>
      <Text style={[styles.pill, primary ? styles.pillPrimary : styles.pillSecondary]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { width: SIZE, height: SIZE, alignSelf: 'center', marginTop: 22 },
  ring: { position: 'absolute', backgroundColor: 'rgba(197, 108, 86, 0.16)', borderWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(197, 108, 86, 0.7)' },
  pillWrap: { position: 'absolute', width: 160, alignItems: 'center' },
  pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden', fontFamily: fonts.bold, fontSize: 10, lineHeight: 14 },
  pillPrimary: { backgroundColor: colors.accent, color: colors.pillText },
  pillSecondary: { backgroundColor: 'rgba(255, 255, 255, 0.92)', borderWidth: 1.2, borderStyle: 'dashed', borderColor: colors.accent, color: colors.ink },
  dot: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.lipDeep,
    borderWidth: 2.5,
    borderColor: '#ffffff',
    boxShadow: '0 3px 8px rgba(31, 31, 31, 0.22)',
  },
  youWrap: { position: 'absolute', width: 80, alignItems: 'center' },
  you: { backgroundColor: '#ffffff', color: colors.ink, fontFamily: fonts.bold, fontSize: 11.5, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 20, overflow: 'hidden' },
});
