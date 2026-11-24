import { Redirect } from 'expo-router';

// Spike A6's landmark screen, kept for the B17 / B18 device checks: start Metro with
// EXPO_PUBLIC_SPIKE=1 and open /spike. Required lazily so other starts and the tests never load its
// native modules.
const SpikeScreen =
  process.env.EXPO_PUBLIC_SPIKE === '1'
    ? (require('../spike/SpikeScreen') as typeof import('../spike/SpikeScreen')).SpikeScreen
    : null;

export default function Spike() {
  return SpikeScreen ? <SpikeScreen /> : <Redirect href="/" />;
}
