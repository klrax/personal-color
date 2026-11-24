// D10: the head-turn step. The photo already taken is the front view; two more photos, one turned to
// each side, give the face's depth (faceDepth.ts), which pulls light/deep (depthFactor.ts). Which side
// comes first doesn't matter, only that the two are opposite, so nothing here depends on whether a
// camera mirrors its picture.
import type { SkImage } from '@shopify/react-native-skia';
import type { Models, PhotoAnalysis } from './analyze';
import { chartPoint } from './chart';
import { pipelineConfig } from './config';
import { depthScore, withDepth } from './depthFactor';
import { cropFace } from './faceCrop';
import { depthMeasures, fitDepthPerspective, LANDMARK, nasalProtrusion } from './faceDepth';
import { measureOpenness } from './faceGeometry';
import { findFace, type Point3 } from './landmarks';
import type { Rgb } from './masks';
import type { RawScores } from './scores';
import { classifySeason, secondaryVariant } from './season';
import { estimatePose, estimateVisibility } from './visibility';

const settings = pipelineConfig.headTurn;
// The face mesh without the iris rings: the rigid face.
const MESH = Array.from({ length: 468 }, (_, i) => i);

export type Pose = { yawDegrees: number; pitchDegrees: number; eyesOpenEnough: boolean };
export type TurnProblem = 'turn-more' | 'turn-less' | 'other-side' | 'level-head' | 'open-eyes' | 'hold-still' | 'no-face';

export type FrontView = { scores: RawScores; landmarks: Point3[]; width: number; height: number; brightness: number | null; yawDegrees: number };
export type TurnView = { landmarks: Point3[]; yawDegrees: number; brightness: number | null };

const brightnessOf = (color: Rgb | null | undefined) => (color ? (color.r + color.g + color.b) / 3 : null);

export function frontView(analysis: Extract<PhotoAnalysis, { status: 'analyzed' }>, width: number, height: number): FrontView | null {
  if (!analysis.scores) return null;
  const { landmarks, visibility } = analysis;
  return { scores: analysis.scores, landmarks, width, height, brightness: brightnessOf(visibility.skinColor), yawDegrees: visibility.yawDegrees };
}

// The front photo as the camera screen checks it, before the turns (the full analysis runs after them).
export type FrontShot = Pick<FrontView, 'landmarks' | 'width' | 'height' | 'brightness' | 'yawDegrees'>;

export function checkFrontShot(models: Models, image: SkImage): FrontShot | null {
  const found = findFace(models, image);
  if (!found.ok) return null;
  const { yawDegrees } = estimatePose(found.landmarks);
  const brightness = brightnessOf(estimateVisibility(cropFace(image, found.landmarks), false).skinColor);
  return { landmarks: found.landmarks, width: image.width(), height: image.height(), brightness, yawDegrees };
}

export const frontIsStraight = (front: Pick<FrontView, 'yawDegrees'>) => Math.abs(front.yawDegrees) <= settings.frontMaxDegrees;

// What's wrong with a pose for this turn, or null. `firstYaw`: the other turn's angle once taken.
export function turnProblem(pose: Pose, firstYaw: number | null, min: number = settings.turnMinDegrees, max: number = settings.turnMaxDegrees): TurnProblem | null {
  const size = Math.abs(pose.yawDegrees);
  if (!pose.eyesOpenEnough) return 'open-eyes';
  if (Math.abs(pose.pitchDegrees) > settings.pitchMaxDegrees) return 'level-head';
  if (firstYaw !== null && size >= settings.frontMaxDegrees && Math.sign(pose.yawDegrees) === Math.sign(firstYaw)) return 'other-side';
  if (size < min) return 'turn-more';
  return size > max ? 'turn-less' : null;
}

// Auto-capture: the live angle has to stay in the capture range for a few checks in a row.
export type Hold = { yaws: number[] };
export const NO_HOLD: Hold = { yaws: [] };

type LiveTurn = { status: 'no-face' } | ({ status: 'seen' } & Pose);

export function liveTurn(models: Models, image: SkImage): LiveTurn {
  const found = findFace(models, image);
  if (!found.ok) return { status: 'no-face' };
  return { status: 'seen', ...estimatePose(found.landmarks), eyesOpenEnough: measureOpenness(found.landmarks).eyesOpenEnough };
}

export function nextHold(hold: Hold, check: LiveTurn, firstYaw: number | null): { hold: Hold; problem: TurnProblem | null; capture: boolean } {
  if (check.status === 'no-face') return { hold: NO_HOLD, problem: 'no-face', capture: false };
  const problem = turnProblem(check, firstYaw, settings.captureMinDegrees, settings.captureMaxDegrees);
  if (problem) return { hold: NO_HOLD, problem, capture: false };
  const yaws = [...hold.yaws, check.yawDegrees].slice(-settings.holdSamples);
  const steady = Math.max(...yaws) - Math.min(...yaws) <= settings.holdSpreadDegrees;
  // A wander starts the count again from this check.
  if (!steady) return { hold: { yaws: [check.yawDegrees] }, problem: 'hold-still', capture: false };
  return { hold: { yaws }, problem: 'hold-still', capture: yaws.length === settings.holdSamples };
}

export type TurnPhoto = { ok: true; view: TurnView } | { ok: false; problem: TurnProblem | 'different-light' };

// The photo itself, at full size: the live frame only said when to take it.
export function checkTurnPhoto(models: Models, image: SkImage, front: Pick<FrontView, 'brightness'>, firstYaw: number | null): TurnPhoto {
  const found = findFace(models, image);
  if (!found.ok) return { ok: false, problem: 'no-face' };
  const pose = { ...estimatePose(found.landmarks), eyesOpenEnough: measureOpenness(found.landmarks).eyesOpenEnough };
  const problem = turnProblem(pose, firstYaw);
  if (problem) return { ok: false, problem };
  const brightness = brightnessOf(estimateVisibility(cropFace(image, found.landmarks), false).skinColor);
  if (differentLight(front.brightness, brightness)) return { ok: false, problem: 'different-light' };
  return { ok: true, view: { landmarks: found.landmarks, yawDegrees: pose.yawDegrees, brightness } };
}

function differentLight(a: number | null, b: number | null): boolean {
  if (a === null || b === null || a === 0 || b === 0) return false;
  return Math.max(a, b) / Math.min(a, b) > settings.lightRatioMax;
}

// The 35 mm-equivalent focal length in pixels: 35 mm film's diagonal is 43.27 mm.
export const focalPixels = (focal35: number, width: number, height: number) => (focal35 / 43.27) * Math.hypot(width, height);

export type DepthResult = { ok: true; score: number; misfit: number } | { ok: false; reason: 'no-fit' | 'expression' };

export function measureDepth(front: FrontShot, turns: [TurnView, TurnView], focal35: number): DepthResult {
  const camera = { focal: focalPixels(focal35, front.width, front.height), width: front.width, height: front.height };
  const views = [front.landmarks, turns[0].landmarks, turns[1].landmarks];
  const fit = fitDepthPerspective(views, MESH, [LANDMARK.rightEyeOuter, LANDMARK.leftEyeOuter], LANDMARK.noseTip, camera);
  if (!fit) return { ok: false, reason: 'no-fit' };
  if (fit.residual > settings.misfitMax) return { ok: false, reason: 'expression' };
  const measures = depthMeasures((i) => fit.shape.get(i)![2]);
  const score = depthScore({ ...measures, nasalProtrusion: nasalProtrusion((i) => fit.shape.get(i)!) });
  return { ok: true, score, misfit: fit.residual };
}

// The reading with depth's pull on light/deep: same steps as analyzePhoto's end (3.13–3.14).
export function readingWithDepth(scores: RawScores, score: number) {
  const point = chartPoint(withDepth(scores, score));
  return { point, ...classifySeason(point), secondaryVariant: secondaryVariant(point) };
}
