import { Pressable, StyleSheet } from 'react-native';

import { colors, MIN_TOUCH_TARGET, radius, spacing } from '@/constants/theme';

import { AppText } from './app-text';
import { ClaySurface, clayStyle, type ClayVariant } from './clay-surface';

type Option<T extends string> = {
  value: T;
  label: string;
  /** Text color of the selected segment. Defaults to the main text color. */
  activeColor?: string;
  /** Clay colour of the selected segment. Defaults to peach. */
  activeVariant?: ClayVariant;
};

type SegmentedControlProps<T extends string> = {
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
};

export function SegmentedControl<T extends string>({ options, value, onChange }: SegmentedControlProps<T>) {
  return (
    <ClaySurface variant="inset" rounded={radius.lg} style={styles.container} accessibilityRole="tablist">
      {options.map((option) => {
        const selected = option.value === value;
        const variant = option.activeVariant ?? 'peach';
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={[styles.segment, selected && clayStyle(variant, 'sm')]}>
            <AppText
              variant="label"
              tone={selected ? 'default' : 'muted'}
              style={
                selected
                  ? { color: option.activeColor ?? (variant === 'peach' ? colors.onAccent : colors.onClay) }
                  : null
              }>
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </ClaySurface>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    padding: spacing.xs + spacing.xxs,
    gap: spacing.xs,
  },
  segment: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET - spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.chip,
  },
});
