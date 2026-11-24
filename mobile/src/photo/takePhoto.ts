// A selfie from the camera screen (D4): the camera saves it as a temporary JPEG, which is decoded
// like a library photo (spec 3.1: orientation and colour profile) and then deleted.
import { File } from 'expo-file-system';
import type { DecodeResult } from '../pipeline/decode';
import { loadPhoto } from './loadPhoto';

export async function loadCapturedPhoto(filePath: string): Promise<DecodeResult> {
  const uri = filePath.startsWith('file://') ? filePath : `file://${filePath}`;
  try {
    return await loadPhoto(uri);
  } finally {
    try {
      new File(uri).delete();
    } catch {
      // Already gone: the system clears temporary files anyway.
    }
  }
}
