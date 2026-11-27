import { useId, useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { colors, fonts, radius, spacing } from '@/constants/theme';

import { AppText } from './app-text';
import { ClaySurface } from './clay-surface';
import { Icon, type IconName } from './icon';

export type TextFieldProps = TextInputProps & {
  label: string;
  hint?: string;
  error?: string | null;
  /** Shown inside the field, before the text. */
  icon?: IconName;
  /** `default` for dark labels, e.g. inside a form card. */
  labelTone?: 'default' | 'muted';
};

export function TextField({
  label,
  hint,
  error,
  icon,
  labelTone = 'muted',
  style,
  onFocus,
  onBlur,
  ...rest
}: TextFieldProps) {
  const labelId = useId();
  const [isFocused, setIsFocused] = useState(false);
  const helper = error ?? hint;

  return (
    <View style={styles.container}>
      <AppText variant="label" tone={labelTone} nativeID={labelId} style={styles.label}>
        {label}
      </AppText>
      <ClaySurface
        variant="inset"
        rounded={radius.input}
        style={[styles.field, isFocused && styles.fieldFocused, error ? styles.fieldError : null]}>
        {icon ? <Icon name={icon} size={18} color={isFocused ? colors.accent : colors.textMuted} /> : null}
        <TextInput
          accessibilityLabelledBy={labelId}
          accessibilityLabel={label}
          placeholderTextColor="#8A86A6"
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          style={[styles.input, style]}
          onFocus={(event) => {
            setIsFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setIsFocused(false);
            onBlur?.(event);
          }}
          {...rest}
        />
      </ClaySurface>
      {helper ? (
        <AppText variant="caption" tone={error ? 'danger' : 'muted'} style={styles.label}>
          {helper}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  label: {
    paddingHorizontal: spacing.xs + spacing.xxs,
  },
  field: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg + spacing.xxs,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  fieldFocused: {
    borderColor: colors.peach,
  },
  fieldError: {
    borderColor: colors.danger,
  },
  input: {
    flex: 1,
    alignSelf: 'stretch',
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 16,
  },
});
