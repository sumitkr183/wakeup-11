import type { TextStyle, ViewStyle } from 'react-native';

// The app uses a single dark "night" palette: the alarm screen is used in a
// dark room, and one theme keeps every screen consistent with it.

export const colors = {
  background: '#070B16',
  ringBackground: '#05080F',
  surface: '#141B2E',
  surfaceRaised: '#1C2438',
  surfacePressed: '#222B44',
  /** Large panels: camera, waveform, hero areas. */
  panel: '#10172A',
  /** Small icon tiles inside cards. */
  tile: '#0E1424',
  border: '#222B44',
  borderStrong: '#2E3854',
  text: '#F4F1EA',
  textMuted: '#A3ABBD',
  textSubtle: '#7E879C',
  accent: '#F5A524',
  accentStrong: '#FFC75F',
  accentSoft: '#1F1A0E',
  accentBorder: '#4A3A14',
  onAccent: '#1A1206',
  success: '#B7E1A1',
  successSoft: '#22301F',
  danger: '#FF9B8A',
  dangerStrong: '#FF6B57',
  dangerSoft: '#2A1210',
} as const;

/** Flat amber: the design avoids gradient washes. Kept as tokens so existing styles still apply. */
export const gradients = {
  sunrise: `linear-gradient(135deg, ${colors.accent} 0%, ${colors.accent} 100%)`,
  heroGlow: 'radial-gradient(circle at 100% 0%, rgba(245, 165, 36, 0) 0%, rgba(245, 165, 36, 0) 70%)',
  ringGlow: 'radial-gradient(circle at 50% 35%, rgba(245, 165, 36, 0.12) 0%, rgba(5, 8, 15, 0) 65%)',
} as const;

/**
 * Bricolage Grotesque for times and headings, DM Sans for everything else.
 * Loaded in the root layout. Each weight is its own font file, so styles set
 * the family instead of `fontWeight`.
 */
export const fonts = {
  display: 'BricolageGrotesque_700Bold',
  displaySemiBold: 'BricolageGrotesque_600SemiBold',
  body: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  bold: 'DMSans_700Bold',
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

export const radius = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 28,
  pill: 999,
} as const;

export const typography = {
  display: { fontFamily: fonts.display, fontSize: 76, lineHeight: 82, fontVariant: ['tabular-nums'] },
  largeTitle: { fontFamily: fonts.display, fontSize: 32, lineHeight: 37 },
  title: { fontFamily: fonts.display, fontSize: 26, lineHeight: 31 },
  heading: { fontFamily: fonts.bold, fontSize: 17 },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 23 },
  label: { fontFamily: fonts.bold, fontSize: 14 },
  caption: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  overline: { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase' },
} satisfies Record<string, TextStyle>;

export const shadows = {
  card: { boxShadow: '0px 8px 24px rgba(0, 0, 0, 0.28)' },
  glow: { boxShadow: '0px 8px 24px rgba(245, 165, 36, 0.3)' },
} satisfies Record<string, ViewStyle>;

export const MIN_TOUCH_TARGET = 48;
