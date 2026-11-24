// The season chart's plane, shared by Results (D6) and Saved (D8): four season quadrants, the axes,
// the season corner labels (the reading's season highlighted) and the LIGHT / DEEP / WARM / COOL ends.
// `svg` is drawn between the quadrants and the axes; `under` sits below the labels, `over` above them.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';
import type { Season } from '../pipeline/season';
import { colors, fonts } from '../theme/tokens';

export const CHART_SIZE = 300;
const HALF = CHART_SIZE / 2;

const CORNERS: { season: Season; style: object }[] = [
  { season: 'Spring', style: { top: 16, left: 16 } },
  { season: 'Summer', style: { top: 16, right: 16 } },
  { season: 'Autumn', style: { bottom: 16, left: 16 } },
  { season: 'Winter', style: { bottom: 16, right: 16 } },
];

type Props = { activeSeason?: Season; svg?: ReactNode; under?: ReactNode; over?: ReactNode };

export function ChartPlane({ activeSeason, svg, under, over }: Props) {
  return (
    <View style={styles.plane}>
      <Svg height={CHART_SIZE} width={CHART_SIZE}>
        <Rect fill={colors.season.spring} height={HALF} width={HALF} x={0} y={0} />
        <Rect fill={colors.season.summer} height={HALF} width={HALF} x={HALF} y={0} />
        <Rect fill={colors.season.autumn} height={HALF} width={HALF} x={0} y={HALF} />
        <Rect fill={colors.season.winter} height={HALF} width={HALF} x={HALF} y={HALF} />
        {svg}
        <Line stroke="rgba(31, 31, 31, 0.35)" strokeWidth={1.5} x1={0} x2={CHART_SIZE} y1={HALF} y2={HALF} />
        <Line stroke="rgba(31, 31, 31, 0.35)" strokeWidth={1.5} x1={HALF} x2={HALF} y1={0} y2={CHART_SIZE} />
      </Svg>
      {under}
      {CORNERS.map(({ season, style }) => (
        <Text key={season} style={[styles.season, season === activeSeason && styles.seasonActive, style]}>
          {season}
        </Text>
      ))}
      <Text style={[styles.axis, styles.axisTop]}>LIGHT</Text>
      <Text style={[styles.axis, styles.axisBottom]}>DEEP</Text>
      <Text style={[styles.axis, styles.axisLeft]}>WARM</Text>
      <Text style={[styles.axis, styles.axisRight]}>COOL</Text>
      {over}
    </View>
  );
}

const styles = StyleSheet.create({
  plane: { width: CHART_SIZE, height: CHART_SIZE, borderRadius: 20, overflow: 'hidden', boxShadow: '0 10px 30px -14px rgba(31, 31, 31, 0.18)' },
  season: { position: 'absolute', fontFamily: fonts.regular, fontSize: 20, lineHeight: 22, color: 'rgba(31, 31, 31, 0.6)' },
  // The reading's season: the deep accent with a white halo, readable on every quadrant colour (the
  // prototype's light accentHighlight was faint, user 2026-11-02).
  seasonActive: {
    fontFamily: fonts.semiBold,
    fontSize: 22,
    lineHeight: 24,
    color: colors.accentDeep,
    textShadowColor: 'rgba(255, 255, 255, 0.9)',
    textShadowRadius: 4,
  },
  axis: { position: 'absolute', fontFamily: 'Menlo', fontSize: 10, letterSpacing: 1, color: 'rgba(31, 31, 31, 0.65)' },
  axisTop: { top: 6, left: 0, right: 0, textAlign: 'center' },
  axisBottom: { bottom: 6, left: 0, right: 0, textAlign: 'center' },
  axisLeft: { left: 7, top: HALF - 7 },
  axisRight: { right: 7, top: HALF - 7 },
});
