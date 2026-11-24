// D10: what the head-turn step says, live and about a chosen photo.
import type { TurnProblem } from '../pipeline/headTurn';

export const TURN_MESSAGES: Record<TurnProblem | 'different-light', string> = {
  'no-face': 'Bring your face into the outline',
  'turn-more': 'Keep turning your head',
  'turn-less': "That's too far, turn back a little",
  'other-side': 'Now turn to the other side',
  'level-head': 'Keep your chin level',
  'open-eyes': 'Keep your eyes open',
  'hold-still': 'Hold still…',
  'different-light': 'The light changed. Stay in the same spot and light as your first photo',
};
