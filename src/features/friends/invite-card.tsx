import { Share, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { PressableScale } from '@/components/ui/pressable-scale';
import { colors, fonts, MIN_TOUCH_TARGET, radius, spacing } from '@/constants/theme';
import type { Tables } from '@/lib/database.types';

type Team = Tables<'teams'>;

/** "Invite code K7M2QX  [Share]", from the Friends design. */
export function InviteCard({ team }: { team: Team }) {
  const shareInvite = () =>
    void Share.share({
      message: `Join ${team.name} on Wakeup 11. Install the app and enter invite code ${team.invite_code}.`,
    });

  return (
    <View style={styles.card}>
      <AppText style={styles.flex}>
        Invite code{' '}
        <AppText selectable style={styles.code}>
          {team.invite_code}
        </AppText>
      </AppText>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={`Share invite code ${team.invite_code}`}
        onPress={shareInvite}
        style={styles.share}>
        <AppText variant="label">Share</AppText>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md + spacing.xxs,
    paddingHorizontal: spacing.lg,
    borderRadius: 18,
    backgroundColor: colors.surface,
  },
  flex: {
    flex: 1,
  },
  code: {
    fontFamily: fonts.bold,
    color: colors.accent,
    letterSpacing: 1,
  },
  share: {
    minHeight: MIN_TOUCH_TARGET - 4,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
});
