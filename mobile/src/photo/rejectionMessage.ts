// What a rejected photo tells the user (the prototype's hooks/use-tone-session.ts copy).
import type { PhotoOutcome } from '../pipeline/assess';
import { HINT_MESSAGES } from '../pipeline/confidence';

type Rejected = Extract<PhotoOutcome, { status: 'rejected' }>;

const MESSAGES = {
  'no-face':
    "We couldn't find a face in that photo — make sure your whole face is visible and well lit, then try again.",
  'face-hidden':
    'Too much of your face is hidden or turned away. Face the camera with your whole face in the frame, then try again.',
};

export const FAILED_MESSAGE = 'Something went wrong analyzing this photo. Please try another one.';

// A low-confidence rejection lists what lowered the score, so the user knows what to change.
export function rejectionMessage(outcome: Rejected): string {
  if (outcome.reason !== 'low-confidence') return MESSAGES[outcome.reason];
  const reasons = outcome.confidence.hints.map((code) => HINT_MESSAGES[code]).join(' ');
  return `We couldn't get a reliable reading from this photo. ${reasons} Please retake it or upload another photo.`;
}
