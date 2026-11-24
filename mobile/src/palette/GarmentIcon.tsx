// Garment silhouettes for the Apparel grid (24 × 24): a filled body plus optional detail lines. The
// grid cycles through them so a 20-colour wardrobe reads as different pieces, not 20 T-shirts.
// Prototype: components/category-icons.tsx (GARMENT_SHAPES, GarmentIcon).
import Svg, { Path } from 'react-native-svg';

export const GARMENT_SHAPES = ['tshirt', 'trousers', 'blouse', 'skirt', 'sweater', 'coat', 'dress', 'cardigan', 'shirt', 'scarf'] as const;
export type GarmentShape = (typeof GARMENT_SHAPES)[number];

const SWEATER = 'M9 4h6l1.2 1.2L20 7.3l1.3 10.2-2.5.4L17.5 11v8a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-8l-1.3 6.9-2.5-.4L4 7.3l3.8-2.1L9 4Z';

const GARMENT_PATHS: Record<GarmentShape, { body: string; details?: string[] }> = {
  tshirt: { body: 'M8.5 4 12 6.2 15.5 4l4 3-2 3-1.5-1.1V19a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V8.9L6.5 10l-2-3 4-3Z' },
  trousers: { body: 'M7 3.5h10l1.2 16.5h-4.2L12 10.5 10 20H5.8L7 3.5Z', details: ['M7.2 6h9.6'] },
  blouse: { body: 'M8.5 4 12 8.5 15.5 4l4.5 3.5-2 3.8-2-1.1V19a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-8.8l-2 1.1-2-3.8L8.5 4Z' },
  skirt: { body: 'M8 5h8l3.5 14.5h-15L8 5Z', details: ['M8.4 7h7.2'] },
  sweater: { body: SWEATER, details: ['M9.5 4.4c.8 1 1.6 1.4 2.5 1.4s1.7-.4 2.5-1.4'] },
  coat: {
    body: 'M8.5 3 12 6l3.5-3 4.2 3.2-1.6 4.1-1.4-.8V21H7.3V9.5l-1.4.8-1.6-4.1L8.5 3Z',
    details: ['M12 6v15', 'M10.5 13.5h.01M10.5 16.5h.01'],
  },
  dress: { body: 'M9.2 3h5.6l-.4 4.2 1.1 1.4-1 1.2L19 20.5H5l4.5-10.7-1-1.2 1.1-1.4L9.2 3Z', details: ['M9 8.6h6'] },
  cardigan: { body: SWEATER, details: ['M9.6 4.4 12 10v10', 'M14.4 4.4 12 10', 'M13.2 13h.01M13.2 16h.01'] },
  shirt: {
    body: 'M9 3.5 12 5l3-1.5 4.5 3-1.8 3.5-1.7-1V19a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9l-1.7 1-1.8-3.5L9 3.5Z',
    details: ['M9 3.5 12 7l3-3.5', 'M12 7v12.5'],
  },
  scarf: { body: 'M7 4h10v4.5c0 1.6-1.5 2.7-3.2 2.8L15 20h-4.2l-.6-8.7C8.4 10.9 7 9.8 7 8.5V4Z', details: ['M11 20h3.8', 'M7 6.5h10'] },
};

const STROKE = 'rgba(31, 31, 31, 0.25)';

export function GarmentIcon({ shape, fill, size }: { shape: GarmentShape; fill: string; size: number }) {
  const { body, details = [] } = GARMENT_PATHS[shape];
  return (
    <Svg fill="none" height={size} viewBox="0 0 24 24" width={size}>
      <Path d={body} fill={fill} stroke={STROKE} strokeLinejoin="round" strokeWidth={1} />
      {details.map((d) => (
        <Path d={d} key={d} stroke={STROKE} strokeLinecap="round" strokeLinejoin="round" strokeWidth={0.9} />
      ))}
    </Svg>
  );
}
