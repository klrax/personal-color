// The perturbations (B10) on small synthetic images. Two kinds of expected value: worked out by hand
// from the definitions, and prototypeAnswers.json, the output of the prototype's own
// lib/image/perturb-image-data.ts on the 9 x 7 image below (it holds no photo).
import {
  boxBlur,
  cropMargins,
  downscale,
  EXPOSURE_GAINS,
  PERTURBATION_IDS,
  PIXEL_PERTURBATIONS,
  scaleLinear,
  type PixelPerturbationId,
  type Pixels,
} from './perturbations';
import answers from './prototypeAnswers.json';

const bytes = (pixels: Pixels) => [...pixels.data];

// RGBA pixels from [r, g, b] triples, alpha 255.
const opaque = (width: number, height: number, rgb: number[][]): Pixels => ({
  width,
  height,
  data: Uint8Array.from(rgb.flatMap((pixel) => [...pixel, 255])),
});

function answerImage(): Pixels {
  const [width, height] = [9, 7];
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    const [x, y] = [(i / 4) % width, Math.floor(i / 4 / width)];
    data[i] = (x * 37 + y * 11) % 256;
    data[i + 1] = (x * 13 + y * 53 + 40) % 256;
    data[i + 2] = (x * 71 + y * 29 + 90) % 256;
    data[i + 3] = x === 4 && y === 3 ? 200 : 255;
  }
  return { width, height, data };
}

describe('the prototype\'s ids and answers', () => {
  it('has the 10 perturbations, in its order', () => {
    expect(PERTURBATION_IDS).toEqual([
      'warm-mild',
      'warm-strong',
      'cool-mild',
      'cool-strong',
      'darker',
      'brighter',
      'smooth',
      'jpeg-50',
      'half-res',
      'crop',
    ]);
  });

  it.each(Object.keys(PIXEL_PERTURBATIONS) as PixelPerturbationId[])('%s matches the prototype byte for byte', (id) => {
    const result = PIXEL_PERTURBATIONS[id](answerImage());
    const answer = answers[id];
    expect([result.width, result.height]).toEqual([answer.width, answer.height]);
    expect(bytes(result)).toEqual(answer.data);
  });

  it('every id but jpeg-50 is plain pixel math', () => {
    expect(PERTURBATION_IDS.filter((id) => !(id in PIXEL_PERTURBATIONS))).toEqual(['jpeg-50']);
  });
});

describe('light color and exposure work in linear light', () => {
  // sRGB byte → linear → × gain → sRGB byte, worked out by hand with the standard sRGB formulas:
  // 128 is 0.2158 linear, 200 is 0.5776, 10 is 0.00304 (the straight part of the curve).
  const one = (rgb: number[], id: PixelPerturbationId) => bytes(PIXEL_PERTURBATIONS[id](opaque(1, 1, [rgb])));

  it('warm-mild: R × 1.06, G as is, B × 0.94', () => {
    expect(one([128, 128, 128], 'warm-mild')).toEqual([131, 128, 124, 255]);
    expect(one([200, 200, 200], 'warm-mild')).toEqual([205, 200, 195, 255]);
  });

  it('warm-strong: R × 1.12, B × 0.88', () => {
    expect(one([128, 128, 128], 'warm-strong')).toEqual([135, 128, 121, 255]);
  });

  it('cool is the mirror of warm', () => {
    expect(one([128, 128, 128], 'cool-mild')).toEqual([124, 128, 131, 255]);
    expect(one([128, 128, 128], 'cool-strong')).toEqual([121, 128, 135, 255]);
  });

  it('±0.5 EV: × √2 and ÷ √2 in linear light, not in bytes', () => {
    expect(EXPOSURE_GAINS.brighter).toBeCloseTo(Math.SQRT2, 10);
    expect(EXPOSURE_GAINS.darker).toBeCloseTo(Math.SQRT1_2, 10);
    expect(one([128, 128, 128], 'brighter')).toEqual([150, 150, 150, 255]);
    expect(one([128, 128, 128], 'darker')).toEqual([109, 109, 109, 255]);
  });

  it('keeps black, clips white, and leaves alpha alone', () => {
    expect(one([0, 255, 255], 'brighter')).toEqual([0, 255, 255, 255]);
    const translucent = { width: 1, height: 1, data: Uint8Array.from([128, 128, 128, 77]) };
    expect(bytes(scaleLinear(translucent, { r: 2, g: 2, b: 2 }))[3]).toBe(77);
  });

  it('does nothing at gain 1, for every byte', () => {
    const data = Uint8Array.from({ length: 256 * 4 }, (_, i) => Math.floor(i / 4));
    const image = { width: 256, height: 1, data };
    expect(bytes(scaleLinear(image, { r: 1, g: 1, b: 1 }))).toEqual([...data]);
  });
});

describe('smooth', () => {
  it('box blur: a 3-pixel window, shorter at the edges', () => {
    const row = opaque(5, 1, [[0, 0, 0], [30, 0, 0], [60, 0, 0], [90, 0, 0], [120, 0, 0]]);
    const reds = bytes(boxBlur(row, 1)).filter((_, i) => i % 4 === 0);
    expect(reds).toEqual([15, 30, 60, 90, 105]); // (0+30)/2, (0+30+60)/3, …, (90+120)/2
  });

  it('box blur runs along columns as well', () => {
    const column = opaque(1, 3, [[0, 0, 0], [90, 0, 0], [0, 0, 0]]);
    expect(bytes(boxBlur(column, 1)).filter((_, i) => i % 4 === 0)).toEqual([45, 30, 45]);
  });

  it('box blur does nothing at radius 0 or on a flat image', () => {
    const image = answerImage();
    expect(bytes(boxBlur(image, 0))).toEqual(bytes(image));
    const flat = opaque(4, 2, Array.from({ length: 8 }, () => [50, 100, 150]));
    expect(bytes(boxBlur(flat, 3))).toEqual(bytes(flat));
  });

  it('then lifts 5% in linear light: a flat 128 becomes 131', () => {
    const flat = opaque(8, 8, Array.from({ length: 64 }, () => [128, 128, 128]));
    expect(bytes(PIXEL_PERTURBATIONS.smooth(flat)).slice(0, 4)).toEqual([131, 131, 131, 255]);
  });
});

describe('half-res', () => {
  it('averages each 2 x 2 block', () => {
    const image = opaque(4, 2, [[0, 0, 0], [10, 20, 30], [100, 100, 100], [200, 200, 200], [20, 40, 60], [30, 60, 90], [100, 100, 100], [200, 200, 200]]);
    const half = downscale(image);
    expect([half.width, half.height]).toEqual([2, 1]);
    expect(bytes(half)).toEqual([15, 30, 45, 255, 150, 150, 150, 255]);
  });

  it('an odd width rounds up: the last column stands alone', () => {
    const image = opaque(3, 1, [[10, 0, 0], [30, 0, 0], [80, 0, 0]]);
    const half = downscale(image);
    expect([half.width, half.height]).toEqual([2, 1]);
    expect(bytes(half)).toEqual([20, 0, 0, 255, 80, 0, 0, 255]);
  });

  it('does nothing at scale 1', () => {
    expect(bytes(downscale(answerImage(), 1))).toEqual(bytes(answerImage()));
  });
});

describe('crop', () => {
  it('takes 10% off each side', () => {
    const rgb = Array.from({ length: 100 }, (_, i) => [i, 0, 0]); // 10 x 10: red = 10y + x
    const crop = cropMargins(opaque(10, 10, rgb));
    expect([crop.width, crop.height]).toEqual([8, 8]);
    expect(crop.data[0]).toBe(11); // was at (1, 1)
    expect(crop.data[4 * 7]).toBe(18); // was at (8, 1)
    expect(crop.data[4 * 8]).toBe(21); // was at (1, 2)
    expect(crop.data[crop.data.length - 4]).toBe(88); // was at (8, 8)
  });

  it('does nothing at fraction 0', () => {
    expect(bytes(cropMargins(answerImage(), 0))).toEqual(bytes(answerImage()));
  });
});

it('no perturbation writes over its input', () => {
  const before = bytes(answerImage());
  const image = answerImage();
  for (const id of Object.keys(PIXEL_PERTURBATIONS) as PixelPerturbationId[]) PIXEL_PERTURBATIONS[id](image);
  expect(bytes(image)).toEqual(before);
});
