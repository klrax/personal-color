/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// E1: live frames turned upright on real Skia (CanvasKit). An 8 × 4 frame with four coloured quadrants
// (red | green over blue | white); the corners of the result show the turn and mirror.
import { AlphaType, ColorType, type SkImage } from '@shopify/react-native-skia';
import { uprightImage, type FrameOrientation, type LiveFrame } from '../liveFrame';

jest.mock('@shopify/react-native-skia', () =>
  jest
    .requireActual<{ Mock: (canvasKit: unknown) => unknown }>('@shopify/react-native-skia/lib/module/mock')
    .Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit),
);

const COLORS = { red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255], white: [255, 255, 255] } as const;
type Name = keyof typeof COLORS;
const QUADRANTS: Name[][] = [
  ['red', 'green'],
  ['blue', 'white'],
];

function writePixel(bytes: Uint8Array, x: number, y: number, bytesPerRow: number, bgra: boolean) {
  const [r, g, b] = COLORS[QUADRANTS[y < 2 ? 0 : 1][x < 4 ? 0 : 1]];
  bytes.set(bgra ? [b, g, r, 255] : [r, g, b, 255], y * bytesPerRow + x * 4);
}

// The 8 × 4 test frame; `pad` spare bytes (filled with 77) end each row.
function frame(changes: Partial<LiveFrame> = {}, pad = 0): LiveFrame {
  const pixelFormat = changes.pixelFormat ?? 'rgb-rgba-8-bit';
  const [width, height, bytesPerRow] = [8, 4, 8 * 4 + pad];
  const bytes = new Uint8Array(bytesPerRow * height).fill(77);
  for (let i = 0; i < width * height; i++) {
    writePixel(bytes, i % width, Math.floor(i / width), bytesPerRow, pixelFormat === 'rgb-bgra-8-bit');
  }
  return { pixels: bytes.buffer, width, height, bytesPerRow, pixelFormat, orientation: 'up', mirrored: false, ...changes };
}

const nameAt = (pixels: Uint8Array, offset: number) =>
  (Object.keys(COLORS) as Name[]).find((name) => COLORS[name].every((v, c) => Math.abs(pixels[offset + c] - v) <= 2)) ??
  `rgb(${pixels.slice(offset, offset + 3).join(', ')})`;

// Size and corner colours: top-left, top-right, bottom-left, bottom-right.
function corners(image: SkImage | null) {
  const [w, h] = [image!.width(), image!.height()];
  const pixels = image!.readPixels(0, 0, { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul }) as Uint8Array;
  const at = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(([x, y]) => nameAt(pixels, (y * w + x) * 4));
  return { size: [w, h], corners: at };
}

describe('uprightImage', () => {
  test.each<[FrameOrientation, boolean, number[], string[]]>([
    ['up', false, [8, 4], ['red', 'green', 'blue', 'white']],
    ['down', false, [8, 4], ['white', 'blue', 'green', 'red']],
    // 'right' = turn the pixels 90° clockwise to make them upright (iPhone, Nov 2).
    ['right', false, [4, 8], ['blue', 'red', 'white', 'green']],
    ['left', false, [4, 8], ['green', 'white', 'red', 'blue']],
    ['up', true, [8, 4], ['green', 'red', 'white', 'blue']],
    // Mirroring is in the upright picture (as the preview shows it), after the turn.
    ['right', true, [4, 8], ['red', 'blue', 'green', 'white']],
  ])('orientation %s, mirrored %s', (orientation, mirrored, size, expected) => {
    expect(corners(uprightImage(frame({ orientation, mirrored })))).toEqual({ size, corners: expected });
  });

  test('BGRA bytes (iOS) read the same as RGBA (Android)', () => {
    expect(corners(uprightImage(frame({ pixelFormat: 'rgb-bgra-8-bit' }))).corners).toEqual(['red', 'green', 'blue', 'white']);
  });

  test('spare bytes at the end of each row are skipped', () => {
    expect(corners(uprightImage(frame({}, 8))).corners).toEqual(['red', 'green', 'blue', 'white']);
  });

  test('scaled to frameWidth upright (never enlarged)', () => {
    // 960 × 1280 turned sideways is 1280 wide → 480 × 360.
    const big: LiveFrame = { ...frame(), pixels: new ArrayBuffer(960 * 1280 * 4), width: 960, height: 1280, bytesPerRow: 960 * 4, orientation: 'right' };
    expect(corners(uprightImage(big, 480)).size).toEqual([480, 360]);
    expect(corners(uprightImage(frame(), 480)).size).toEqual([8, 4]);
  });

  test('a format it cannot read (YUV) gives no image', () => {
    expect(uprightImage(frame({ pixelFormat: 'yuv-420-8-bit-video' }))).toBeNull();
  });
});
