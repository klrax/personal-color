import { NunitoSans_400Regular, NunitoSans_600SemiBold, NunitoSans_700Bold, NunitoSans_900Black, useFonts } from '@expo-google-fonts/nunito-sans';
import { Parisienne_400Regular } from '@expo-google-fonts/parisienne';
import { SplashScreen, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { colors } from '../theme/tokens';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({ NunitoSans_400Regular, NunitoSans_600SemiBold, NunitoSans_700Bold, NunitoSans_900Black, Parisienne_400Regular });
  const ready = loaded || error !== null;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.ground } }}>
        {/* No swipe-back on Results / Saved: a sideways swipe there switches the colour tabs, never the
            screen (user, 2026-11-02). Leaving is by the buttons and tabs. */}
        <Stack.Screen name="(results)" options={{ gestureEnabled: false }} />
      </Stack>
    </>
  );
}
