// The pipeline on the phone: the two landmark models (loaded once, kept for later readings), then
// analyzePhoto → assessPhoto on the decoded photo; an accepted reading also gets its face thumbnail
// and face photo for saving (D7, D8).
import type { SkImage } from '@shopify/react-native-skia';
import { loadTensorflowModel } from 'react-native-fast-tflite';
import { analyzePhoto, type Models } from '../pipeline/analyze';
import { assessPhoto, type PhotoKind, type PhotoOutcome } from '../pipeline/assess';
import { frontView, type FrontView } from '../pipeline/headTurn';
import { facePhoto, faceThumbnail, type FacePhotoData } from '../saved/thumbnail';

let models: Promise<Models> | null = null;

export function loadModels(): Promise<Models> {
  if (!models) {
    models = Promise.all([
      loadTensorflowModel(require('../../assets/models/face_detector.tflite'), []),
      loadTensorflowModel(require('../../assets/models/face_landmarks_detector.tflite'), []),
    ]).then(([detector, landmarker]) => ({ detector, landmarker }));
    // A failed load is tried again next time.
    models.catch(() => {
      models = null;
    });
  }
  return models;
}

export type TimedOutcome = {
  outcome: PhotoOutcome;
  ms: number;
  thumbnail: Uint8Array | null;
  face: FacePhotoData | null;
  front: FrontView | null; // D10: what the head-turn step needs from this photo
};

export async function analyzeOnPhone(image: SkImage, kind: PhotoKind): Promise<TimedOutcome> {
  const loaded = await loadModels();
  const start = performance.now();
  const analysis = analyzePhoto(loaded, image);
  const outcome = assessPhoto(analysis, kind);
  const ms = performance.now() - start;
  const keep = outcome.status === 'accepted' && analysis.status === 'analyzed';
  return {
    outcome,
    ms,
    thumbnail: keep ? faceThumbnail(analysis.crop) : null,
    face: keep ? facePhoto(analysis.crop) : null,
    front: keep ? frontView(analysis, image.width(), image.height()) : null,
  };
}
