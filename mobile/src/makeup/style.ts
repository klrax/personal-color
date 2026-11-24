// The makeup try-on's look per chart position (D7): colour strength, lip size, blush and eyeshadow
// placement, hand-tuned on a reference photo at 8 chart points and blended between them. Styling
// choices, not calibrated on photos. The colours a user tries come from the sub-season's shades;
// these set how they're applied. Prototype: lib/model/makeup-style.ts, makeup-control-points.ts,
// interpolate-makeup-style.ts (verbatim values).

// Offsets and radii are ratios of the eye distance (or eye-to-mouth span), so a look tuned on one
// face fits another face's proportions.
export type MakeupStyle = {
  lipColor: string;
  lipIntensity: number; // alpha of the multiplied lip colour
  lipScale: number; // lip outline grown (> 1) or shrunk from its centre
  blushColor: string;
  blushIntensity: number;
  blushRadiusScale: number;
  blushOffsetX: number; // away from the face centre, × eye distance
  blushOffsetY: number; // eye (0) → mouth corner (1)
  eyeshadowColor: string;
  eyeshadowIntensity: number;
  eyeshadowRadiusScale: number;
  eyeshadowOffsetY: number; // above the eye, × eye distance
};

export type MakeupControlPoint = { id: string; warmCool: number; lightDeep: number; style: MakeupStyle };

export const MAKEUP_CONTROL_POINTS: MakeupControlPoint[] = [
  {
    id: 'spring',
    warmCool: -0.5,
    lightDeep: 0.5,
    style: {
      lipColor: '#ff6b6b',
      lipIntensity: 0.72,
      lipScale: 1,
      blushColor: '#ff99b3',
      blushIntensity: 0.24,
      blushRadiusScale: 0.5,
      blushOffsetX: 0.35,
      blushOffsetY: 0.55,
      eyeshadowColor: '#ff9ec0',
      eyeshadowIntensity: 0.3,
      eyeshadowRadiusScale: 0.45,
      eyeshadowOffsetY: 0.35,
    },
  },
  {
    id: 'summer',
    warmCool: 0.5,
    lightDeep: 0.5,
    style: {
      lipColor: '#ffbdf6',
      lipIntensity: 0.72,
      lipScale: 1,
      blushColor: '#f6ccff',
      blushIntensity: 0.32,
      blushRadiusScale: 0.5,
      blushOffsetX: 0.35,
      blushOffsetY: 0.55,
      eyeshadowColor: '#e8dbff',
      eyeshadowIntensity: 0.18,
      eyeshadowRadiusScale: 0.57,
      eyeshadowOffsetY: 0.10552815443028363,
    },
  },
  {
    id: 'autumn',
    warmCool: -0.5,
    lightDeep: -0.5,
    style: {
      lipColor: '#e28383',
      lipIntensity: 0.72,
      lipScale: 1,
      blushColor: '#ffc2b3',
      blushIntensity: 0.38,
      blushRadiusScale: 0.5,
      blushOffsetX: 0.35,
      blushOffsetY: 0.55,
      eyeshadowColor: '#d86222',
      eyeshadowIntensity: 0.28,
      eyeshadowRadiusScale: 0.45,
      eyeshadowOffsetY: 0.1561840400042963,
    },
  },
  {
    id: 'winter',
    warmCool: 0.5,
    lightDeep: -0.5,
    style: {
      lipColor: '#f980cd',
      lipIntensity: 0.62,
      lipScale: 1.04,
      blushColor: '#ffa8ec',
      blushIntensity: 0.26,
      blushRadiusScale: 0.49,
      blushOffsetX: 0.21082431427329498,
      blushOffsetY: 0.49835580662940027,
      eyeshadowColor: '#c98cca',
      eyeshadowIntensity: 0.52,
      eyeshadowRadiusScale: 0.29,
      eyeshadowOffsetY: 0.18186663396627048,
    },
  },
  {
    id: 'point-1786364158055-mn2o65',
    warmCool: -0.2303412942325368,
    lightDeep: 0.2963389228372013,
    style: {
      lipColor: '#ffc2d4',
      lipIntensity: 0.72,
      lipScale: 1.02,
      blushColor: '#ffc8b8',
      blushIntensity: 0.48,
      blushRadiusScale: 0.5,
      blushOffsetX: 0.37353513172806496,
      blushOffsetY: 0.5426551324375061,
      eyeshadowColor: '#ff80a6',
      eyeshadowIntensity: 0.18,
      eyeshadowRadiusScale: 0.57,
      eyeshadowOffsetY: 0.16138996062881178,
    },
  },
  {
    id: 'point-1786364280421-t3n59v',
    warmCool: -0.8700471765854779,
    lightDeep: 0.8845742169548483,
    style: {
      lipColor: '#ff6038',
      lipIntensity: 0.72,
      lipScale: 1,
      blushColor: '#ffa27a',
      blushIntensity: 0.32,
      blushRadiusScale: 0.5,
      blushOffsetX: 0.35,
      blushOffsetY: 0.55,
      eyeshadowColor: '#ff976b',
      eyeshadowIntensity: 0.18,
      eyeshadowRadiusScale: 0.45,
      eyeshadowOffsetY: 0.35,
    },
  },
  {
    id: 'point-1791184432642-gsr1tw',
    warmCool: 0.3578939998851103,
    lightDeep: 0.5502070258645451,
    style: {
      lipColor: '#ff6b6b',
      lipIntensity: 0.72,
      lipScale: 1,
      blushColor: '#ff99b3',
      blushIntensity: 0.24,
      blushRadiusScale: 0.5,
      blushOffsetX: 0.35,
      blushOffsetY: 0.55,
      eyeshadowColor: '#ff9ec0',
      eyeshadowIntensity: 0.14,
      eyeshadowRadiusScale: 0.45,
      eyeshadowOffsetY: 0.35,
    },
  },
  {
    id: 'point-1791184433831-da5ay9',
    warmCool: 0.38730576459099275,
    lightDeep: -0.3468517976648666,
    style: {
      lipColor: '#ff6b6b',
      lipIntensity: 0.72,
      lipScale: 1,
      blushColor: '#ff99b3',
      blushIntensity: 0.24,
      blushRadiusScale: 0.5,
      blushOffsetX: 0.35,
      blushOffsetY: 0.55,
      eyeshadowColor: '#ff9ec0',
      eyeshadowIntensity: 0.14,
      eyeshadowRadiusScale: 0.45,
      eyeshadowOffsetY: 0.35,
    },
  },
];

const NUMERIC = [
  'lipIntensity',
  'lipScale',
  'blushIntensity',
  'blushRadiusScale',
  'blushOffsetX',
  'blushOffsetY',
  'eyeshadowIntensity',
  'eyeshadowRadiusScale',
  'eyeshadowOffsetY',
] as const satisfies readonly (keyof MakeupStyle)[];

const parseHex = (hex: string) => {
  const value = parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};
const toHex = (rgb: number[]) =>
  `#${rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const blendColors = (colors: string[], weights: number[]) =>
  toHex([0, 1, 2].map((channel) => colors.reduce((sum, color, i) => sum + parseHex(color)[channel] * weights[i], 0)));

// Inverse-distance weighting over every control point: weight 1 / (distance² + ε), so a reading on a
// control point gets (about) that point's look.
export function interpolateMakeupStyle(point: { warmCool: number; lightDeep: number }, controlPoints = MAKEUP_CONTROL_POINTS): MakeupStyle {
  const raw = controlPoints.map((c) => 1 / ((c.warmCool - point.warmCool) ** 2 + (c.lightDeep - point.lightDeep) ** 2 + 0.0001));
  const total = raw.reduce((sum, w) => sum + w, 0);
  const weights = raw.map((w) => w / total);
  const numeric = Object.fromEntries(NUMERIC.map((field) => [field, controlPoints.reduce((sum, c, i) => sum + c.style[field] * weights[i], 0)])) as Pick<
    MakeupStyle,
    (typeof NUMERIC)[number]
  >;
  const color = (field: 'lipColor' | 'blushColor' | 'eyeshadowColor') => blendColors(controlPoints.map((c) => c.style[field]), weights);
  return { ...numeric, lipColor: color('lipColor'), blushColor: color('blushColor'), eyeshadowColor: color('eyeshadowColor') };
}
