// Colors and fonts from the prototype (ct-prototype app/globals.css, app/layout.tsx).
export const colors = {
  ground: '#ffffff',
  groundBottom: '#f7f7f7',
  ink: '#1f1f1f',
  ink62: 'rgba(31, 31, 31, 0.62)',
  ink55: 'rgba(31, 31, 31, 0.55)',
  ink40: 'rgba(31, 31, 31, 0.4)',
  accent: '#c89ca8',
  accentDeep: '#93606d',
  accentHighlight: '#c89aa5',
  accentLine: 'rgba(185, 133, 148, 0.4)',
  pillText: '#3d1420',
  tipChip: '#f2f2f2',
  stripeA: '#fafafa',
  stripeB: '#f2f2f2',
  lineIcon: 'rgba(31, 31, 31, 0.5)',
  lipLight: '#e8a98e',
  lipDeep: '#c56c56',
  season: { spring: '#f8dac5', summer: '#f3d9de', autumn: '#dbc2a4', winter: '#ded0de' },
  otome: { pinkTop: '#ffe7f1', pinkBottom: '#ffccdf', glow: 'rgba(255, 251, 246, 0.95)', rose: '#ff9cc3', roseDeep: '#d66096' },
} as const;

// One family per weight (SDK 57 can't load several files under one family); the names are the keys
// `useFonts` registers in the root layout.
export const fonts = {
  regular: 'NunitoSans_400Regular',
  semiBold: 'NunitoSans_600SemiBold',
  bold: 'NunitoSans_700Bold',
  black: 'NunitoSans_900Black',
  script: 'Parisienne_400Regular',
} as const;
