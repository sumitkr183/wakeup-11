import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { colors, layout, spacing } from '@/constants/theme';

type ScreenProps = {
  children: ReactNode;
  /** Pinned below the scrolling content, e.g. the primary action. */
  footer?: ReactNode;
  /** Use `['bottom']` when the screen has a native header. */
  edges?: Edge[];
  backgroundColor?: string;
  /** Enables pull to refresh. */
  onRefresh?: () => void;
  refreshing?: boolean;
  /** Height of anything above the screen, e.g. a native header (`useHeaderHeight()`), so inputs clear the keyboard. */
  keyboardOffset?: number;
};

export function Screen({
  children,
  footer,
  edges = ['top', 'bottom'],
  backgroundColor,
  onRefresh,
  refreshing = false,
  keyboardOffset = 0,
}: ScreenProps) {
  const background = { backgroundColor: backgroundColor ?? colors.background };
  // Small phones (e.g. 320 pt wide) get tighter side padding.
  const { width } = useWindowDimensions();
  const gutter = width < layout.compactWidth ? styles.compactGutter : null;

  return (
    <SafeAreaView style={[styles.root, background]} edges={edges}>
      {/* Android is edge-to-edge, so the window no longer resizes for the keyboard: pad on both platforms. */}
      <KeyboardAvoidingView style={styles.root} behavior="padding" keyboardVerticalOffset={keyboardOffset}>
        <ScrollView
          contentContainerStyle={[styles.content, gutter]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={
            onRefresh ? (
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />
            ) : undefined
          }>
          {children}
        </ScrollView>
        {footer ? <View style={[styles.footer, gutter]}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    padding: spacing.xl,
    gap: spacing.xl,
  },
  footer: {
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
    gap: spacing.sm,
  },
  compactGutter: {
    paddingHorizontal: spacing.lg,
  },
});
