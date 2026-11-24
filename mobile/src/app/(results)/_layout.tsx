import { Tabs } from 'expo-router/js-tabs';
import type { ColorValue } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { colors } from '../../theme/tokens';

// The prototype's bottom nav (components/bottom-nav.tsx): icons only, active tab on a chip. Its
// Products tab is v1.1.
function ResultsIcon({ color }: { color: ColorValue }) {
  return (
    <Svg fill="none" height={20} viewBox="0 0 24 24" width={20}>
      <Circle cx={12} cy={12} r={8.5} stroke={color} strokeWidth={1.8} />
      <Circle cx={12} cy={12} fill={color} r={3} />
    </Svg>
  );
}

function SavedIcon({ color }: { color: ColorValue }) {
  return (
    <Svg fill="none" height={20} viewBox="0 0 24 24" width={20}>
      <Path d="M7 4.5h10a1 1 0 0 1 1 1V20l-6-3.6-6 3.6V5.5a1 1 0 0 1 1-1Z" stroke={color} strokeLinejoin="round" strokeWidth={1.8} />
    </Svg>
  );
}

export default function ResultsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarShowLabel: false,
        tabBarActiveTintColor: colors.accentDeep,
        tabBarInactiveTintColor: colors.ink55,
        tabBarActiveBackgroundColor: colors.tipChip,
        tabBarItemStyle: { borderRadius: 16, marginHorizontal: 2, marginVertical: 6 },
        tabBarStyle: { backgroundColor: 'rgba(255, 255, 255, 0.94)', borderTopColor: 'rgba(185, 133, 148, 0.18)', paddingHorizontal: 12 },
        sceneStyle: { backgroundColor: colors.ground },
      }}>
      <Tabs.Screen name="results" options={{ title: 'Results', tabBarAccessibilityLabel: 'Results', tabBarIcon: ResultsIcon }} />
      <Tabs.Screen name="saved" options={{ title: 'Saved', tabBarAccessibilityLabel: 'Saved', tabBarIcon: SavedIcon }} />
    </Tabs>
  );
}
