import { useMutation } from '@tanstack/react-query';
import { Link } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { IconCircle } from '@/components/ui/icon-circle';
import { PressableScale } from '@/components/ui/pressable-scale';
import { clay, clayShadow, colors, fonts, MIN_TOUCH_TARGET, radius, spacing } from '@/constants/theme';
import { scheduleTestAlarm } from '@/features/alarm/scheduler';
import { useAlarmPermission } from '@/features/alarm/use-alarm-permission';
import { leaveTeam } from '@/features/auth/api';
import { useProfile } from '@/features/auth/session-provider';
import { getErrorMessage } from '@/lib/errors';

const TEST_ALARM_DELAY_SECONDS = 10;

type HomeHeaderProps = {
  /** Small line above the title, e.g. "Good evening, Aman". */
  greeting: string;
  title: string;
  /** Shown at the right, e.g. the streak chip. */
  accessory?: ReactNode;
};

export function HomeHeader({ greeting, title, accessory }: HomeHeaderProps) {
  return (
    <View style={styles.header}>
      <View style={styles.headerText}>
        <AppText variant="label" tone="muted" style={styles.greeting} numberOfLines={1}>
          {greeting}
        </AppText>
        <AppText variant="largeTitle" accessibilityRole="header" numberOfLines={1}>
          {title}
        </AppText>
      </View>
      {accessory}
    </View>
  );
}

/** "🔥 5 in a row" style chip, with an icon instead of an emoji. */
export function StreakChip({ streak }: { streak: number }) {
  return (
    <View style={styles.streak} accessibilityLabel={`${streak} wake-ups in a row`}>
      <Icon name="flame" size={18} color={colors.onClay} />
      <AppText variant="label" style={styles.streakText}>
        {streak} in a row
      </AppText>
    </View>
  );
}

/** Round "+" button floating above the tab bar. */
export function FloatingAddButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.fab}>
      <Icon name="plus" size={28} color={colors.onAccent} />
    </PressableScale>
  );
}

/**
 * Members only: the admin has no way to sign back in to an anonymous account,
 * so leaving would orphan the team.
 */
export function LeaveTeamButton() {
  const isMember = useProfile().role === 'member';
  const leaveMutation = useMutation({
    mutationFn: leaveTeam,
    onError: (error) => Alert.alert("Couldn't leave the team", getErrorMessage(error)),
  });

  if (!isMember) return null;

  const confirmLeave = () =>
    Alert.alert('Leave team?', "Alarms on this phone stop. You'll need the invite code to join again.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: () => leaveMutation.mutate() },
    ]);

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ disabled: leaveMutation.isPending, busy: leaveMutation.isPending }}
      onPress={confirmLeave}
      disabled={leaveMutation.isPending}
      style={styles.leave}>
      {leaveMutation.isPending ? (
        <ActivityIndicator color={colors.danger} />
      ) : (
        <>
          <Icon name="leave" size={16} color={colors.danger} />
          <AppText variant="label" tone="danger">
            Leave team
          </AppText>
        </>
      )}
    </PressableScale>
  );
}

/** Shown until this phone is allowed to ring. */
export function AlarmPermissionBanner() {
  const { data: permission } = useAlarmPermission();
  if (permission === undefined || permission === 'granted') return null;

  return (
    <Card variant="pink" style={styles.banner}>
      <View style={styles.bannerHeader}>
        <IconCircle name="bellOff" variant="card" />
        <View style={styles.bannerText}>
          <AppText variant="heading">Alarms are off on this phone</AppText>
          <AppText variant="caption">
            Allow alarms so wake-ups can ring here. Until then, your admin sees you as not ready.
          </AppText>
        </View>
      </View>
      <Link href="/permissions" asChild>
        <Button title="Turn on alarms" icon="bell" />
      </Link>
    </Card>
  );
}

/** `link`: the small "Test ring now" text button under the alarm list. */
export function TestAlarmButton({ variant = 'button' }: { variant?: 'button' | 'link' }) {
  const testAlarm = useMutation({
    mutationFn: () => scheduleTestAlarm(TEST_ALARM_DELAY_SECONDS),
    onSuccess: () =>
      Alert.alert(
        'Test alarm set',
        `Lock your phone and put it on silent. It rings in ${TEST_ALARM_DELAY_SECONDS} seconds.`,
      ),
    onError: (error) => Alert.alert("Couldn't set a test alarm", getErrorMessage(error)),
  });

  return (
    <Button
      title={variant === 'link' ? 'Test ring now' : 'Test my alarm'}
      icon={variant === 'link' ? undefined : 'play'}
      variant={variant === 'link' ? 'ghost' : 'secondary'}
      loading={testAlarm.isPending}
      onPress={() => testAlarm.mutate()}
    />
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingTop: spacing.sm,
  },
  headerText: {
    flex: 1,
    gap: spacing.xxs,
  },
  greeting: {
    fontFamily: fonts.medium,
    fontSize: 15,
  },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + spacing.xxs,
    height: 42,
    paddingHorizontal: spacing.md + spacing.xxs,
    borderRadius: 21,
    backgroundColor: clay.yellow,
    boxShadow: clayShadow('yellow', 'sm'),
  },
  streakText: {
    fontSize: 15,
    color: colors.onClay,
  },
  fab: {
    position: 'absolute',
    right: spacing.xl,
    bottom: spacing.xl,
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 32,
    backgroundColor: colors.peach,
    boxShadow: clayShadow('peach'),
  },
  leave: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
  },
  banner: {
    gap: spacing.lg,
  },
  bannerHeader: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  bannerText: {
    flex: 1,
    gap: spacing.xs,
  },
});
