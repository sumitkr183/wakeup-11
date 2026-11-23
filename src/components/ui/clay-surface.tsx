import { View, type ViewProps, type ViewStyle } from 'react-native';

import { clay, clayShadow, colors, insetShadow, radius, type ClayColor, type ClayElevation } from '@/constants/theme';

export type ClayVariant = ClayColor | 'inset';

/** Background and shadow for a clay surface, for components that can't wrap a View (e.g. Pressables). */
export function clayStyle(variant: ClayVariant, elevation: ClayElevation = 'md'): ViewStyle {
  if (variant === 'inset') {
    return { backgroundColor: colors.surfaceRaised, boxShadow: insetShadow };
  }
  return { backgroundColor: clay[variant], boxShadow: clayShadow(variant, elevation) };
}

export type ClaySurfaceProps = ViewProps & {
  variant?: ClayVariant;
  /** `sm` for chips and list rows, `md` for cards and buttons. */
  elevation?: ClayElevation;
  /** Corner radius; defaults to the card radius. */
  rounded?: number;
};

/** A puffy clay surface: raised (a clay colour) or pressed in (`inset`). */
export function ClaySurface({
  variant = 'card',
  elevation = 'md',
  rounded = radius.lg,
  style,
  ...rest
}: ClaySurfaceProps) {
  return <View style={[{ borderRadius: rounded }, clayStyle(variant, elevation), style]} {...rest} />;
}
