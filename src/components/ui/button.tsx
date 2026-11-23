import { ActivityIndicator, StyleSheet } from 'react-native';

import { colors, fonts, MIN_TOUCH_TARGET, radius, spacing } from '@/constants/theme';

import { AppText } from './app-text';
import { clayStyle } from './clay-surface';
import { Icon, type IconName } from './icon';
import { PressableScale, type PressableScaleProps } from './pressable-scale';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'regular' | 'large';

export type ButtonProps = Omit<PressableScaleProps, 'children' | 'style'> & {
  title: string;
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  loading?: boolean;
};

const FOREGROUND: Record<Variant, string> = {
  primary: colors.onAccent,
  secondary: colors.text,
  ghost: colors.accent,
  danger: colors.onClay,
};

const SURFACE = {
  primary: clayStyle('peach'),
  secondary: clayStyle('card'),
  danger: clayStyle('pink'),
  ghost: null,
};

export function Button({
  title,
  variant = 'primary',
  size = 'regular',
  icon,
  loading = false,
  disabled,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;
  const foreground = FOREGROUND[variant];

  return (
    // `rest` goes first so the button always owns its style. `<Link asChild>`
    // injects `style={{}}` into its child, which would otherwise wipe the
    // background and leave the text unreadable.
    <PressableScale
      {...rest}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      style={[
        styles.base,
        size === 'large' && styles.large,
        SURFACE[variant],
        variant === 'ghost' && styles.ghost,
        isDisabled && styles.disabled,
      ]}>
      {loading ? (
        <ActivityIndicator color={foreground} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={size === 'large' ? 24 : 18} color={foreground} /> : null}
          <AppText style={[styles.text, { color: foreground }, size === 'large' && styles.largeText]}>
            {title}
          </AppText>
        </>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 60,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  large: {
    minHeight: 76,
  },
  text: {
    fontFamily: fonts.display,
    fontSize: 19,
  },
  largeText: {
    fontSize: 22,
  },
  ghost: {
    minHeight: MIN_TOUCH_TARGET,
    backgroundColor: 'transparent',
  },
  disabled: {
    opacity: 0.5,
    boxShadow: 'none',
  },
});
