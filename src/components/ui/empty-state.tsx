import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { spacing } from '@/constants/theme';

import { AppText } from './app-text';
import { Card } from './card';
import { IconCircle } from './icon-circle';
import type { IconName } from './icon';

type EmptyStateProps = {
  icon: IconName;
  title: string;
  message: string;
  /** Optional call to action under the message, e.g. a "Set an alarm" button. */
  action?: ReactNode;
};

export function EmptyState({ icon, title, message, action }: EmptyStateProps) {
  return (
    <Card style={styles.card}>
      <IconCircle name={icon} size={52} variant="lilac" />
      <View style={styles.text}>
        <AppText variant="heading" style={styles.center}>
          {title}
        </AppText>
        <AppText tone="muted" style={styles.center}>
          {message}
        </AppText>
      </View>
      {action ? <View style={styles.action}>{action}</View> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xl,
  },
  text: {
    gap: spacing.xs,
  },
  center: {
    textAlign: 'center',
  },
  action: {
    alignSelf: 'stretch',
    paddingTop: spacing.xs,
  },
});
