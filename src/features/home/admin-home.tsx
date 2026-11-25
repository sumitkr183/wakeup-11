import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/appear';
import { AppText } from '@/components/ui/app-text';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Icon, type IconName } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { InlineError, InlineLoading } from '@/components/ui/status-view';
import { colors, fonts, spacing, type ClayColor } from '@/constants/theme';
import { RING_WINDOW_MINUTES } from '@/features/alarm/constants';
import type { Profile } from '@/features/auth/session-provider';
import { useTeamStreaks } from '@/features/friends/api';
import { MISSIONS, missionSummary } from '@/features/missions/missions';
import { useTeam } from '@/features/team/api';
import { useTeamWakeups, type TeamWakeup } from '@/features/wakeups/api';
import { useNow } from '@/hooks/use-now';
import { formatCountdown, formatDay, getGreeting, minutesBetween, splitTime } from '@/lib/format';

import { AlarmPermissionBanner, FloatingAddButton, HomeHeader, StreakChip, TestAlarmButton } from './shared';

/**
 * Where a wake-up is in its life:
 * - `upcoming`: not rung yet
 * - `live`: ringing, someone is still asleep (phones re-ring for RING_WINDOW_MINUTES)
 * - `done`: everyone is up
 * - `ended`: the ring window closed with someone still asleep
 */
type Phase = 'upcoming' | 'live' | 'done' | 'ended';

function getPhase(wakeup: TeamWakeup, now: Date): Phase {
  const ringAt = new Date(wakeup.ring_at);
  if (ringAt > now) return 'upcoming';
  if (wakeup.awake_count >= wakeup.member_count) return 'done';
  return minutesBetween(ringAt, now) < RING_WINDOW_MINUTES ? 'live' : 'ended';
}

const byRingTime = (a: TeamWakeup, b: TeamWakeup) => new Date(a.ring_at).getTime() - new Date(b.ring_at).getTime();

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

  const openSchedule = () => router.push('/schedule');

  // Ringing first (most urgent), then what's next soonest-first, then the
  // last 12 hours most-recent-first.
  const live: TeamWakeup[] = [];
  const upcoming: TeamWakeup[] = [];
  const earlier: TeamWakeup[] = [];
  for (const wakeup of wakeups.data ?? []) {
    const phase = getPhase(wakeup, now);
    if (phase === 'live') live.push(wakeup);
    else if (phase === 'upcoming') upcoming.push(wakeup);
    else earlier.push(wakeup);
  }
  live.sort(byRingTime);
  upcoming.sort(byRingTime);
  earlier.sort((a, b) => byRingTime(b, a));

  const sections = [
    { key: 'live', title: 'Ringing now', items: live },
    { key: 'upcoming', title: 'Up next', items: upcoming },
    { key: 'earlier', title: 'Earlier', items: earlier },
  ].filter((section) => section.items.length > 0);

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

        {wakeups.isPending || wakeups.isError || sections.length === 0 ? (
          <Appear index={1}>
            <Section title="Team alarms">
              {wakeups.isPending ? (
                <InlineLoading />
              ) : wakeups.isError ? (
                <InlineError error={wakeups.error} onRetry={() => void wakeups.refetch()} />
              ) : (
                <EmptyState
                  icon="moon"
                  title="No alarms yet"
                  message="Set a wake-up and it rings on every teammate’s phone, yours included."
                  action={<Button title="Set an alarm" icon="plus" onPress={openSchedule} />}
                />
              )}
            </Section>
          </Appear>
        ) : (
          sections.map((section, index) => (
            <Appear key={section.key} index={index + 1}>
              <Section title={section.title} count={section.items.length}>
                {section.items.map((wakeup) => (
                  <WakeupRow key={wakeup.id} wakeup={wakeup} now={now} />
                ))}
              </Section>
            </Appear>
          ))
        )}

        <Appear index={sections.length + 1} style={styles.test}>
          <TestAlarmButton variant="link" />
        </Appear>
        {/* Room so the + button never covers the last row. */}
        <View style={styles.fabSpacer} />
      </Screen>
      <FloatingAddButton label="New alarm for the team" onPress={openSchedule} />
    </View>
  );
}

type RowLook = {
  badge: { label: string; tone: BadgeTone; icon: IconName };
  card: 'card' | 'pink';
  bar: ClayColor;
};

function getRowLook(phase: Phase, allSet: boolean): RowLook {
  switch (phase) {
    case 'upcoming':
      return allSet
        ? { badge: { label: 'All set', tone: 'success', icon: 'check' }, card: 'card', bar: 'mint' }
        : { badge: { label: 'Upcoming', tone: 'neutral', icon: 'clock' }, card: 'card', bar: 'lilac' };
    case 'live':
      return { badge: { label: 'Live', tone: 'accent', icon: 'bolt' }, card: 'pink', bar: 'peach' };
    case 'done':
      return { badge: { label: 'All up', tone: 'success', icon: 'check' }, card: 'card', bar: 'mint' };
    case 'ended':
      return { badge: { label: 'Missed', tone: 'danger', icon: 'warning' }, card: 'card', bar: 'pink' };
  }
}

function liveFor(minutes: number): string {
  return minutes < 1 ? 'Just started ringing' : `Ringing for ${minutes} min`;
}

function WakeupRow({ wakeup, now }: { wakeup: TeamWakeup; now: Date }) {
  const ringAt = new Date(wakeup.ring_at);
  const phase = getPhase(wakeup, now);
  const hasStarted = phase !== 'upcoming';
  const doneCount = hasStarted ? wakeup.awake_count : wakeup.alarm_set_count;
  const look = getRowLook(phase, doneCount >= wakeup.member_count);
  const isLive = phase === 'live';
  const isPast = phase === 'done' || phase === 'ended';
  // Pink while people are still being woken; muted text would be too faint on it.
  const subtle = isLive ? 'default' : 'muted';
  const { time, period } = splitTime(ringAt);

  const progress = `${doneCount} of ${wakeup.member_count} ${hasStarted ? 'awake' : 'alarms set'}`;
  const when =
    phase === 'upcoming'
      ? `${formatDay(ringAt, now)} · ${formatCountdown(ringAt, now)}`
      : isLive
        ? liveFor(minutesBetween(ringAt, now))
        : formatDay(ringAt, now);
  const mission = wakeup.mission === 'none' ? null : wakeup.mission;

  return (
    // Not `<Link asChild>`: its Slot replaces the child's style, which drops the press animation.
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${time} ${period}, ${when}. ${look.badge.label}. ${progress}`}
      accessibilityHint="Opens live status"
      onPress={() => router.push({ pathname: '/wakeups/[id]', params: { id: wakeup.id } })}>
      <Card variant={look.card} elevation="sm" style={[styles.wakeupCard, isPast && styles.pastCard]}>
        <View style={styles.wakeupTop}>
          <View style={styles.wakeupTime}>
            <View style={styles.clock}>
              <AppText style={[styles.time, isPast && styles.pastTime]}>{time}</AppText>
              {period ? (
                <AppText tone={subtle} style={styles.period}>
                  {period}
                </AppText>
              ) : null}
            </View>
            <AppText variant="caption" tone={subtle} numberOfLines={1}>
              {when}
            </AppText>
          </View>
          <Badge {...look.badge} />
          <Icon name="chevronRight" size={16} color={colors.textMuted} />
        </View>

        {!isPast && (mission || wakeup.message) ? (
          <View style={styles.details}>
            {mission ? (
              <View style={styles.detailLine}>
                <Icon name={MISSIONS[mission].icon} size={16} color={isLive ? colors.onClay : colors.accent} />
                <AppText variant="caption" tone={subtle} style={styles.flex} numberOfLines={1}>
                  {missionSummary(wakeup.mission, wakeup.mission_level)}
                </AppText>
              </View>
            ) : null}
            {wakeup.message ? (
              <View style={styles.detailLine}>
                <Icon name="message" size={16} color={isLive ? colors.onClay : colors.textMuted} />
                <AppText variant="caption" tone={subtle} style={styles.flex} numberOfLines={1}>
                  {wakeup.message}
                </AppText>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.wakeupProgress}>
          <View style={styles.flex}>
            <ProgressBar value={doneCount} total={wakeup.member_count} variant={look.bar} height={10} />
          </View>
          <AppText
            variant="caption"
            tone={look.badge.tone === 'success' ? 'success' : subtle}
            style={styles.progressText}>
            {doneCount}/{wakeup.member_count} {hasStarted ? 'awake' : 'set'}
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
  flex: {
    flex: 1,
  },
  test: {
    alignItems: 'center',
  },
  fabSpacer: {
    height: 72,
  },
  wakeupCard: {
    gap: spacing.md,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg + spacing.xxs,
  },
  pastCard: {
    gap: spacing.sm + spacing.xxs,
    paddingVertical: spacing.md + spacing.xxs,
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
  clock: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.xs + 1,
  },
  time: {
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 30,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  pastTime: {
    fontSize: 20,
    lineHeight: 24,
  },
  period: {
    fontFamily: fonts.displaySemiBold,
    fontSize: 14,
  },
  details: {
    gap: spacing.xs + spacing.xxs,
  },
  detailLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  wakeupProgress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  progressText: {
    fontFamily: fonts.bold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
});
