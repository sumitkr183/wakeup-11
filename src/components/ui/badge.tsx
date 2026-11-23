import { StyleSheet } from 'react-native';

import { colors, fonts, radius, spacing } from '@/constants/theme';

import { AppText } from './app-text';
import { ClaySurface, type ClayVariant } from './clay-surface';
import { Icon, type IconName } from './icon';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'danger';

const TONES: Record<BadgeTone, { variant: ClayVariant; foreground: string }> = {
  neutral: { variant: 'inset', foreground: colors.textMuted },
  accent: { variant: 'yellow', foreground: colors.onClay },
  success: { variant: 'mint', foreground: colors.onClay },
  danger: { variant: 'pink', foreground: colors.onClay },
};

type BadgeProps = {
  label: string;
  tone?: BadgeTone;
  icon?: IconName;
};

/** A small status chip, e.g. "Alarm set" or "Admin". */
export function Badge({ label, tone = 'neutral', icon }: BadgeProps) {
  const { variant, foreground } = TONES[tone];

  return (
    <ClaySurface variant={variant} elevation="sm" rounded={radius.chip} style={styles.badge}>
      {icon ? <Icon name={icon} size={12} color={foreground} /> : null}
      <AppText variant="caption" style={[styles.label, { color: foreground }]} numberOfLines={1}>
        {label}
      </AppText>
    </ClaySurface>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm + spacing.xs,
    paddingVertical: spacing.xs + spacing.xxs,
  },
  label: {
    fontFamily: fonts.bold,
  },
});
