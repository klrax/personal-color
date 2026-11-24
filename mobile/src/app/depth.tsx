import { Redirect } from 'expo-router';

// Spike F7 (face depth from a head-turn sequence): start Metro with EXPO_PUBLIC_SPIKE=depth. Required
// lazily, like the A6 spike route, so other starts never load it.
const DepthSpike =
  process.env.EXPO_PUBLIC_SPIKE === 'depth'
    ? (require('../spike/DepthSpike') as typeof import('../spike/DepthSpike')).DepthSpike
    : null;

export default function Depth() {
  return DepthSpike ? <DepthSpike /> : <Redirect href="/" />;
}
