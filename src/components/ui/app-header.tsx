import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, layout, spacing } from '@/constants/theme';

import { AppText } from './app-text';
import { BackButton } from './back-button';

type AppHeaderProps = {
  options: { title?: string };
  /** Set by the stack when there is a screen to go back to. */
  back?: unknown;
};

/**
 * Header for stack screens (the stack's `header` option). Drawn in JS rather
 * than by the native header, which clips the back button's clay shadow on
 * Android, so the button looks the same here as on screens with their own header.
 */
export function AppHeader({ options, back }: AppHeaderProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.row}>
        {back ? <BackButton /> : null}
        {options.title ? (
          <AppText variant="heading" accessibilityRole="header" numberOfLines={1} style={styles.title}>
            {options.title}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: colors.background,
    // Room below the button for its shadow, inside the header itself.
    paddingBottom: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  row: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 48,
  },
  title: { flex: 1 },
});
