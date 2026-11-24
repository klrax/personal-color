/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Stage 3.4: crop box, scale and landmark move with made-up landmarks; cropFace on a real Skia image.
import { Skia } from '@shopify/react-native-skia';

import { cropFace, faceCropGeometry, toCropLandmarks } from '../faceCrop';
import type { Point3 } from '../landmarks';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

// 478 landmarks on the face center, except the face-oval extremes: forehead (10), chin (152) and
// cheek edges (234, 454), `radius` px from the center.
function landmarks(center: number, radius: number): Point3[] {
  const points = Array.from({ length: 478 }, () => ({ x: center, y: center, z: 0 }));
  points[10] = { x: center, y: center - radius, z: 0 };
  points[152] = { x: center, y: center + radius, z: 0 };
  points[234] = { x: center - radius, y: center, z: 4 };
  points[454] = { x: center + radius, y: center, z: 0 };
  return points;
}

describe('faceCropGeometry', () => {
  test('face oval box + 15% each side; a small face is not enlarged', () => {
    // Oval 100…500 (400 px): margin 60 → 40…560. Face width 400 < 600 → scale 1.
    expect(faceCropGeometry(landmarks(300, 200), 1000, 1000)).toEqual({
      region: { x: 40, y: 40, width: 520, height: 520 },
      scale: 1,
    });
  });

  test('a large face is clamped to the photo and shrunk to 600 px wide', () => {
    // Oval 300…1500 (1200 px): margin 180 → 120…1680, clamped to the 1600 × 1200 photo.
    expect(faceCropGeometry(landmarks(900, 600), 1600, 1200)).toEqual({
      region: { x: 120, y: 120, width: 1480, height: 1080 },
      scale: 0.5,
    });
  });

  test('landmarks move into crop pixels, z scaled too', () => {
    const [moved] = toCropLandmarks([{ x: 300, y: 900, z: 4 }], { x: 120, y: 120, width: 1480, height: 1080 }, 0.5);
    expect(moved).toEqual({ x: 90, y: 390, z: 2 });
  });
});

describe('cropFace (real Skia drawing)', () => {
  test('crops, shrinks and keeps landmarks on the same spots', () => {
    // 1600 × 1200 black photo, red 40 × 40 square on the face center (900, 900).
    const surface = Skia.Surface.Make(1600, 1200);
    if (!surface) throw new Error('No surface');
    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color('black'));
    const paint = Skia.Paint();
    paint.setColor(Skia.Color('red'));
    canvas.drawRect(Skia.XYWHRect(880, 880, 40, 40), paint);

    const crop = cropFace(surface.makeImageSnapshot(), landmarks(900, 600));
    expect([crop.width, crop.height]).toEqual([740, 540]);
    expect(crop.pixels).toHaveLength(740 * 540 * 4);
    // The face center (900, 900) → crop (390, 390): red there, black in the corner.
    const pixel = (x: number, y: number) => Array.from(crop.pixels.subarray((y * 740 + x) * 4, (y * 740 + x) * 4 + 3));
    expect(pixel(390, 390)).toEqual([255, 0, 0]);
    expect(pixel(10, 10)).toEqual([0, 0, 0]);
    expect(crop.landmarks[454]).toEqual({ x: 690, y: 390, z: 0 });
    expect(crop.landmarks[234]).toEqual({ x: 90, y: 390, z: 2 });
  });
});
