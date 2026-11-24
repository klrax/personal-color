import { Redirect, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { SplashScene } from '../intro/SplashScene';
import { setCurrentResult } from '../photo/currentResult';
import { listSaved, savedToResult } from '../saved/savedResults';
import { fonts } from '../theme/tokens';

// The splash: the prototype's retro otome title screen (components/intro-screen.tsx). A tap
// anywhere opens the latest saved reading (D8), or the take-or-upload screen when there is none.
// A storage problem shouldn't block the way in: then it's the take-or-upload screen.
function readLatest() {
  try {
    return listSaved()[0] ?? null;
  } catch {
    return null;
  }
}

export default function Intro() {
  const reduceMotion = useReducedMotion();
  const [touches, setTouches] = useState(0);

  // Wordmark slides in from 10 pt above (lc-logo-in, 0.7 s after 0.12 s); the call to play pulses
  // between half and full opacity (lc-play-pulse, 1.7 s).
  const logo = useSharedValue(reduceMotion ? 1 : 0);
  const pulse = useSharedValue(reduceMotion ? 0.9 : 0.5);
  useEffect(() => {
    if (reduceMotion) return;
    logo.value = withDelay(120, withTiming(1, { duration: 700 }));
    pulse.value = withRepeat(withTiming(1, { duration: 850 }), -1, true);
  }, [logo, pulse, reduceMotion]);
  const logoStyle = useAnimatedStyle(() => ({ opacity: logo.value, transform: [{ translateY: -10 * (1 - logo.value) }] }));
  const playStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  const play = () => {
    const latest = readLatest();
    if (!latest) {
      router.push('/start');
      return;
    }
    setCurrentResult(savedToResult(latest));
    router.push('/results');
  };

  // Spike builds (EXPO_PUBLIC_SPIKE=1) open on the A6 landmark screen, as before D1.
  if (process.env.EXPO_PUBLIC_SPIKE === '1') return <Redirect href="/spike" />;
  if (process.env.EXPO_PUBLIC_SPIKE === 'depth') return <Redirect href="/depth" />;
  return (
    <Pressable
      accessibilityLabel="Tap to play"
      accessibilityRole="button"
      onPress={play}
      onTouchStart={() => setTouches((n) => n + 1)}
      style={styles.screen}>
      <StatusBar hidden />
      <SplashScene touches={touches} />
      <OrnamentFrame />
      <Animated.View pointerEvents="none" style={[styles.logo, logoStyle]}>
        <Text style={styles.kicker}>PERSONAL</Text>
        <Text style={styles.name}>Color</Text>
        <Flourish />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.play, playStyle]}>
        <Text style={styles.star}>✦</Text>
        <Text style={styles.playText}>TAP TO PLAY</Text>
        <Text style={styles.star}>✦</Text>
      </Animated.View>
    </Pressable>
  );
}

const FLORET = 'M11 1C12 7 15 10 21 11 15 12 12 15 11 21 10 15 7 12 1 11 7 10 10 7 11 1Z';

// The prototype's double hairline frame with a four-point floret in each corner (.lc-intro-frame).
function OrnamentFrame() {
  const corners = [styles.topLeft, styles.topRight, styles.bottomLeft, styles.bottomRight];
  return (
    <View pointerEvents="none" style={styles.frame}>
      {corners.map((corner, i) => (
        <Svg height={22} key={i} style={[styles.floret, corner]} viewBox="0 0 22 22" width={22}>
          <Path d={FLORET} fill="#ffffff" />
        </Svg>
      ))}
    </View>
  );
}

// A hairline fading out at both ends with a small diamond in the middle (.lc-intro-logo-flourish).
function Flourish() {
  return (
    <Svg height={8} style={styles.flourish} viewBox="0 0 172 8" width={172}>
      <Defs>
        <LinearGradient id="line" x1="0" x2="1" y1="0" y2="0">
          <Stop offset="0" stopColor="#ffffff" stopOpacity={0} />
          <Stop offset="0.18" stopColor="#ffffff" stopOpacity={0.9} />
          <Stop offset="0.82" stopColor="#ffffff" stopOpacity={0.9} />
          <Stop offset="1" stopColor="#ffffff" stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect fill="url(#line)" height={1.4} width={172} x={0} y={3.3} />
      <Rect fill="#ffffff" height={7} transform="rotate(45 86 4)" width={7} x={82.5} y={0.5} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, overflow: 'hidden' },
  frame: {
    position: 'absolute',
    top: 16,
    right: 16,
    bottom: 16,
    left: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    borderRadius: 12,
    boxShadow:
      '0 0 0 1px rgba(255, 156, 195, 0.4), inset 0 0 0 4px rgba(255, 255, 255, 0.3), inset 0 0 22px rgba(255, 156, 195, 0.25)',
  },
  floret: { position: 'absolute' },
  topLeft: { top: 6, left: 6 },
  topRight: { top: 6, right: 6 },
  bottomLeft: { bottom: 6, left: 6 },
  bottomRight: { bottom: 6, right: 6 },
  logo: { position: 'absolute', top: '7%', left: 0, right: 0, alignItems: 'center', gap: 4 },
  kicker: {
    fontFamily: fonts.black,
    fontSize: 12,
    letterSpacing: 5.5,
    paddingLeft: 5.5,
    color: '#ffffff',
    textShadowColor: 'rgba(214, 96, 150, 0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  name: {
    fontFamily: fonts.script,
    fontSize: 76,
    lineHeight: 84,
    color: '#ffffff',
    textShadowColor: 'rgba(230, 110, 160, 0.6)',
    textShadowOffset: { width: 0, height: 6 },
    textShadowRadius: 24,
  },
  flourish: { marginTop: 2 },
  play: {
    position: 'absolute',
    bottom: '8.5%',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  playText: {
    fontFamily: fonts.bold,
    fontSize: 13,
    letterSpacing: 4.4,
    paddingLeft: 4.4,
    color: '#ffffff',
    textShadowColor: 'rgba(214, 96, 150, 0.7)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 10,
  },
  star: { fontSize: 10, color: '#ffffff', opacity: 0.85 },
});
