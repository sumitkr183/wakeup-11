import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/appear';
import { AppText } from '@/components/ui/app-text';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Icon } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { InlineError, InlineLoading } from '@/components/ui/status-view';
import { colors, fonts, spacing } from '@/constants/theme';
import type { Profile } from '@/features/auth/session-provider';
import { useTeamStreaks } from '@/features/friends/api';
import { MISSIONS, missionSummary } from '@/features/missions/missions';
import { useTeam } from '@/features/team/api';
import { useTeamWakeups, type TeamWakeup } from '@/features/wakeups/api';
import { useNow } from '@/hooks/use-now';
import { formatDay, formatTime, getGreeting } from '@/lib/format';

import { AlarmPermissionBanner, FloatingAddButton, HomeHeader, StreakChip, TestAlarmButton } from './shared';

/**
 * The admin sets alarms for the whole team. The + button stays reachable even
 * if a request fails; the invite code and team list live on the Friends tab.
 */
export function AdminHome({ profile }: { profile: Profile }) {
  const team = useTeam(profile.team_id);
  const wakeups = useTeamWakeups();
  const streaks = useTeamStreaks();
  const now = useNow();
  const streak = streaks.data?.get(profile.id) ?? 0;

  const refresh = () => {
    void team.refetch();
    void wakeups.refetch();
    void streaks.refetch();
  };

  return (
    <View style={styles.root}>
      <Screen edges={['top']} onRefresh={refresh} refreshing={wakeups.isRefetching}>
        <Appear index={0}>
          <HomeHeader
            greeting={`${getGreeting(now)}, ${profile.display_name.split(/\s+/)[0]}`}
            title={team.data?.name ?? 'Your team'}
            accessory={streak > 0 ? <StreakChip streak={streak} /> : null}
          />
        </Appear>
        <AlarmPermissionBanner />

        <Appear index={1}>
          <Section title="Team alarms" count={wakeups.data?.length}>
            {wakeups.isPending ? (
              <InlineLoading />
            ) : wakeups.isError ? (
              <InlineError error={wakeups.error} onRetry={() => void wakeups.refetch()} />
            ) : wakeups.data.length === 0 ? (
              <EmptyState
                icon="moon"
                title="No alarms yet"
                message="Tap + to set an alarm. It rings on every teammate’s phone, you included."
              />
            ) : (
              // The RPC returns oldest first; show the latest wake-ups at the top.
              [...wakeups.data]
                .sort((a, b) => new Date(b.ring_at).getTime() - new Date(a.ring_at).getTime())
                .map((wakeup) => <WakeupRow key={wakeup.id} wakeup={wakeup} now={now} />)
            )}
          </Section>
        </Appear>

        <Appear index={2} style={styles.test}>
          <TestAlarmButton variant="link" />
        </Appear>
        {/* Room so the + button never covers the last row. */}
        <View style={styles.fabSpacer} />
      </Screen>
      <FloatingAddButton label="New alarm for the team" onPress={() => router.push('/schedule')} />
    </View>
  );
}

function WakeupRow({ wakeup, now }: { wakeup: TeamWakeup; now: Date }) {
  const ringAt = new Date(wakeup.ring_at);
  const hasStarted = ringAt <= now;
  const doneCount = hasStarted ? wakeup.awake_count : wakeup.alarm_set_count;
  const isComplete = doneCount === wakeup.member_count;
  // Pink while people are still being woken; muted text would be too faint on it.
  const isLive = hasStarted && !isComplete;
  const subtle = isLive ? 'default' : 'muted';
  const progress = `${doneCount} of ${wakeup.member_count} ${hasStarted ? 'awake' : 'alarms set'}`;

  return (
    // Not `<Link asChild>`: its Slot replaces the child's style, which drops the press animation.
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${formatDay(ringAt, now)}, ${formatTime(ringAt)}. ${progress}`}
      accessibilityHint="Opens live status"
      onPress={() => router.push({ pathname: '/wakeups/[id]', params: { id: wakeup.id } })}>
      <Card variant={isLive ? 'pink' : 'card'} elevation="sm" style={styles.wakeupCard}>
        <View style={styles.wakeupTop}>
          <View style={styles.wakeupTime}>
            <AppText variant="title" style={styles.time}>
              {formatTime(ringAt)}
            </AppText>
            <AppText variant="caption" tone={subtle}>
              {formatDay(ringAt, now)}
            </AppText>
          </View>
          {hasStarted ? (
            <Badge
              label={isComplete ? 'All up' : 'Live'}
              tone={isComplete ? 'success' : 'accent'}
              icon={isComplete ? 'check' : 'bolt'}
            />
          ) : (
            <Badge label="Upcoming" icon="clock" />
          )}
          <Icon name="chevronRight" size={16} color={colors.textMuted} />
        </View>

        {wakeup.mission !== 'none' ? (
          <View style={styles.mission}>
            <Icon name={MISSIONS[wakeup.mission].icon} size={16} color={isLive ? colors.onClay : colors.accent} />
            <AppText variant="caption" tone={subtle}>
              {missionSummary(wakeup.mission, wakeup.mission_level)}
            </AppText>
          </View>
        ) : null}

        {wakeup.message ? (
          <AppText tone={subtle} numberOfLines={1}>
            {wakeup.message}
          </AppText>
        ) : null}

        <View style={styles.wakeupProgress}>
          <ProgressBar
            value={doneCount}
            total={wakeup.member_count}
            variant={isComplete ? 'mint' : isLive ? 'peach' : 'mint'}
            height={12}
          />
          <AppText variant="caption" tone={isComplete ? 'success' : subtle} style={styles.progressText}>
            {progress}
          </AppText>
        </View>
      </Card>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  test: {
    alignItems: 'center',
  },
  fabSpacer: {
    height: 72,
  },
  mission: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  wakeupCard: {
    gap: spacing.md - 2,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg + spacing.xxs,
  },
  time: {
    fontSize: 24,
    lineHeight: 28,
  },
  progressText: {
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  wakeupTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  wakeupTime: {
    flex: 1,
    gap: spacing.xxs,
  },
  wakeupProgress: {
    gap: spacing.sm,
  },
});
