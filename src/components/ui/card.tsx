import { StyleSheet } from 'react-native';

import { radius, spacing } from '@/constants/theme';

import { ClaySurface, type ClaySurfaceProps } from './clay-surface';

export type CardProps = ClaySurfaceProps & {
  /** Draws attention: a peach clay card instead of the white one. */
  highlighted?: boolean;
};

export function Card({ highlighted = false, variant, style, ...rest }: CardProps) {
  return (
    <ClaySurface
      variant={variant ?? (highlighted ? 'peach' : 'card')}
      rounded={radius.lg}
      style={[styles.card, style]}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  card: {
    padding: spacing.lg + spacing.xs,
    gap: spacing.sm,
  },
});
