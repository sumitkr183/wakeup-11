import type { TextStyle, ViewStyle } from 'react-native';

// Claymorphism: one light lavender palette with soft, puffy "clay" surfaces.
// Text on every clay colour is the dark ink, except on peach (warm brown).

/** Fill colours for raised clay surfaces. */
export const clay = {
  card: '#FBFAFF',
  peach: '#FFB26B',
  lilac: '#C9BCFF',
  mint: '#A8E6CB',
  sky: '#A9D8FF',
  pink: '#FFC2D2',
  yellow: '#FFE39A',
} as const;

export type ClayColor = keyof typeof clay;

export const colors = {
  background: '#EEE9FB',
  /** Ringing alarm screen. */
  ringBackground: '#FFE9EF',
  /** "You're awake" screen. */
  doneBackground: '#E6F7EF',
  surface: clay.card,
  /** Pressed-in well: tracks, segmented control, neutral chips. */
  surfaceRaised: '#E6E0F7',
  surfacePressed: '#D8D0F2',
  /** Large panels: camera, waveform, hero areas. */
  panel: '#E6E0F7',
  /** Small icon tiles inside cards. */
  tile: '#E6E0F7',
  border: '#E2DCF4',
  borderStrong: '#D2C9EE',
  text: '#2D2A4A',
  /** Do not go lighter than this: it is the minimum for readable contrast. */
  textMuted: '#615D80',
  textSubtle: '#615D80',
  /** Accent for text and icons on light surfaces (peach is too light for text). */
  accent: '#8A4A10',
  accentStrong: '#6E3A0A',
  /** Main-action fill. */
  peach: clay.peach,
  /** Soft peach for chips sitting on a peach surface. */
  accentSoft: '#FFE2C4',
  accentBorder: '#F29A4E',
  /** Text on peach. */
  onAccent: '#3A2410',
  /** Text on every other clay colour. */
  onClay: '#2D2A4A',
  success: '#2E7A58',
  successSoft: clay.mint,
  danger: '#B23A5E',
  dangerStrong: '#B23A5E',
  dangerSoft: clay.pink,
} as const;

/**
 * Fredoka for times, headings and big numbers; Nunito for everything else.
 * Loaded in the root layout. Each weight is its own font file, so styles set
 * the family instead of `fontWeight`.
 */
export const fonts = {
  display: 'Fredoka_700Bold',
  displaySemiBold: 'Fredoka_600SemiBold',
  body: 'Nunito_500Medium',
  medium: 'Nunito_700Bold',
  bold: 'Nunito_800ExtraBold',
} as const;

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const layout = {
  /** Content is centred at this width on tablets, foldables and landscape. */
  maxContentWidth: 600,
  /** Below this window width, side padding shrinks so content isn't cramped. */
  compactWidth: 360,
} as const;

export const radius = {
  sm: 14,
  md: 18,
  lg: 28,
  xl: 36,
  chip: 20,
  input: 20,
  pill: 999,
} as const;

export const typography = {
  display: { fontFamily: fonts.display, fontSize: 76, lineHeight: 82, fontVariant: ['tabular-nums'] },
  largeTitle: { fontFamily: fonts.display, fontSize: 32, lineHeight: 38 },
  title: { fontFamily: fonts.display, fontSize: 26, lineHeight: 31 },
  heading: { fontFamily: fonts.bold, fontSize: 17 },
  body: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 23 },
  label: { fontFamily: fonts.bold, fontSize: 14 },
  caption: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  overline: { fontFamily: fonts.bold, fontSize: 13, letterSpacing: 1.3, textTransform: 'uppercase' },
} satisfies Record<string, TextStyle>;

/** The darker tint of each clay colour, used for its shadow and inner shade. */
const CLAY_DARK: Record<ClayColor, string> = {
  card: '110,92,180',
  peach: '214,110,40',
  lilac: '120,98,214',
  mint: '52,150,110',
  sky: '60,130,200',
  pink: '214,90,130',
  yellow: '200,150,30',
};

export type ClayElevation = 'sm' | 'md';

/**
 * Soft outer shadow + light inner highlight top-left + darker inner shade
 * bottom-right. `sm` is for chips and list rows, `md` for cards and buttons.
 */
export function clayShadow(color: ClayColor, elevation: ClayElevation = 'md'): string {
  const dark = CLAY_DARK[color];
  // The white card needs a lighter touch than the coloured clays.
  const strength = color === 'card' ? 0.2 : elevation === 'sm' ? 0.26 : 0.3;
  const outer = elevation === 'sm' ? '5px 6px 13px' : '8px 10px 22px';
  return `${outer} rgba(${dark},${strength}), ${clayInnerShadow(color)}`;
}

/** Just the inner highlight and shade, for clay inside a clipped track. */
export function clayInnerShadow(color: ClayColor): string {
  const dark = CLAY_DARK[color];
  const shade = color === 'card' ? 0.2 : 0.28;
  const highlight = color === 'card' ? 0.95 : 0.85;
  return `inset -6px -6px 12px rgba(${dark},${shade}), inset 6px 6px 12px rgba(255,255,255,${highlight})`;
}

/** Pressed-in wells: inputs, progress tracks, segmented control background. */
export const insetShadow = 'inset 5px 5px 10px rgba(110,92,180,0.22), inset -5px -5px 10px rgba(255,255,255,0.9)';

/** A small pressed-in chip sitting on a peach surface. */
export const peachInsetShadow = 'inset 3px 3px 6px rgba(214,110,40,0.2), inset -3px -3px 6px rgba(255,255,255,0.7)';

export const shadows = {
  card: { boxShadow: clayShadow('card') },
  glow: { boxShadow: clayShadow('peach') },
  inset: { boxShadow: insetShadow },
} satisfies Record<string, ViewStyle>;

export const MIN_TOUCH_TARGET = 48;
