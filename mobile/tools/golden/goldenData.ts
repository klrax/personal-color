// The local golden data (A2 export) for the golden tests: golden.json and the decoded selfies stay on
// this Mac (spec section 8). In CI they are missing, and the tests skip with a message.
import { existsSync, readFileSync } from 'node:fs';

import type { Rect } from '../../src/pipeline/pixels';
import { GOLDEN_JSON, goldenPhotos } from '../photos';

export type Rgb = { r: number; g: number; b: number };
// The parts of golden.json (A2 export) the golden tests read.
export type GoldenPhoto = {
  file: string;
  status: string;
  reason?: string;
  detectedFaceCount: number;
  landmarks: { box: { x: number; y: number; width: number; height: number }; keypoints: [number, number, number][] };
  faceCrop: Rect;
  headRoll: { rollDegrees: number };
  visibility: Record<string, number>;
  eyeWhites: { eyesOpenEnough: boolean; tightRegion: { color: Rgb; visiblePixelRatio: number; pixelCount: number } | null };
  whiteBalance: { illuminantSource: string; illuminantColor: Rgb; applied: boolean };
  iris: { usable: boolean; color: Rgb; pixelCount: number };
  lips: { rednessDelta: number; rawPixelCount: number; cleanedPixelCount: number; coreLabL: number; coreLabC: number };
  lightingCorrection?: { lipScale: number; irisScale: number; directIrisScale: number; light: { directionalShare: number } };
  quality: { measurements: Record<string, number | boolean | null> };
  scores: {
    raw: { warmCool: number; lightDeep: number; pigment: number };
    rawLightDeepWithoutLipScale: number;
    chartPoint: { warmCool: number; lightDeep: number };
    season: string;
    variant: string;
  };
};

export const haveGolden = existsSync(GOLDEN_JSON);
if (!haveGolden) console.log(`Golden tests skipped: no ${GOLDEN_JSON} (it stays on the Mac, spec section 8).`);

export const golden: GoldenPhoto[] = haveGolden ? JSON.parse(readFileSync(GOLDEN_JSON, 'utf8')).photos : [];
// Decoded selfie per golden file name; empty without the data (describe.skip still runs describe bodies).
export const goldenPaths = new Map(haveGolden ? goldenPhotos().map((photo) => [photo.name, photo.path]) : []);
