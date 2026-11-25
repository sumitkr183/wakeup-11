import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/appear';
import { AppText } from '@/components/ui/app-text';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { IconCircle } from '@/components/ui/icon-circle';
import { ClaySurface, clayStyle } from '@/components/ui/clay-surface';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Screen } from '@/components/ui/screen';
import { ErrorView, LoadingView } from '@/components/ui/status-view';
import { clay, colors, fonts, peachInsetShadow, radius, spacing, type ClayColor } from '@/constants/theme';
import { useAlarmPermission } from '@/features/alarm/use-alarm-permission';
import type { Profile } from '@/features/auth/session-provider';
import { useTeamStreaks } from '@/features/friends/api';
import { MISSIONS, missionSummary, missionTarget, playableMission } from '@/features/missions/missions';
import { hasPhotoSpot } from '@/features/missions/photo-spot';
import { useTeamMembers } from '@/features/team/api';
import { useMarkAwake, usePendingWakeups, type PendingWakeup } from '@/features/wakeups/api';
import { useNow } from '@/hooks/use-now';
import { getErrorMessage } from '@/lib/errors';
import { formatCountdown, formatDay, getGreeting, splitTime } from '@/lib/format';

import { SpotCameraView } from '../../../modules/wakeup-missions';
import { AlarmPermissionBanner, HomeHeader, StreakChip, TestAlarmButton } from './shared';

/** Clay tile colours for the alarm rows, in turn. */
const ROW_TINTS: readonly ClayColor[] = ['lilac', 'sky', 'pink'];

export function MemberHome({ profile }: { profile: Profile }) {
  const wakeups = usePendingWakeups();
  const members = useTeamMembers(profile.team_id);
  const streaks = useTeamStreaks();
  const now = useNow();

  if (wakeups.isPending) return <LoadingView />;
  if (wakeups.isError) return <ErrorView error={wakeups.error} onRetry={() => void wakeups.refetch()} />;

  // The soonest alarm gets the big card; the rest are listed under it.
  const [next, ...later] = wakeups.data;
  const teammates = Math.max(0, (members.data?.length ?? 1) - 1);
  const streak = streaks.data?.get(profile.id) ?? 0;
  const firstName = profile.display_name.split(/\s+/)[0];
  const needsPhotoSpot =
    SpotCameraView !== null && !hasPhotoSpot() && wakeups.data.some((wakeup) => wakeup.mission === 'photo');

  return (
    <Screen
      edges={['top']}
      onRefresh={() => {
        void wakeups.refetch();
        void members.refetch();
        void streaks.refetch();
      }}
      refreshing={wakeups.isRefetching || members.isRefetching}>
      <Appear index={0}>
        <HomeHeader
          greeting={`${getGreeting(now)}, ${firstName}`}
          title="My alarms"
          accessory={streak > 0 ? <StreakChip streak={streak} /> : null}
        />
      </Appear>
      <AlarmPermissionBanner />

      {needsPhotoSpot ? (
        <Appear index={1}>
          <PhotoSpotReminder />
        </Appear>
      ) : null}

      <Appear index={2}>
        {next ? <NextAlarmCard wakeup={next} now={now} teammates={teammates} /> : <NoAlarmsCard />}
      </Appear>

      {later.length > 0 ? (
        <Appear index={3} style={styles.list}>
          <AppText variant="overline" tone="muted" style={styles.overline} accessibilityRole="header">
            Later · {later.length}
          </AppText>
          {later.map((wakeup, index) => (
            <AlarmRow key={wakeup.id} wakeup={wakeup} now={now} tint={ROW_TINTS[index % ROW_TINTS.length]} />
          ))}
        </Appear>
      ) : null}

      <Appear index={4} style={styles.test}>
        <TestAlarmButton variant="link" />
      </Appear>
    </Screen>
  );
}

function NextAlarmCard({ wakeup, now, teammates }: { wakeup: PendingWakeup; now: Date; teammates: number }) {
  const { data: permission } = useAlarmPermission();
  const markAwake = useMarkAwake();
  const ringAt = new Date(wakeup.ring_at);
  const isRinging = ringAt <= now;
  const isArmed = permission === 'granted' && wakeup.alarm_set_at !== null;
  const mission = wakeup.mission === 'none' ? null : playableMission(wakeup.mission);
  const { time, period } = splitTime(ringAt);

  const missionLine = mission
    ? `${MISSIONS[mission].short(missionTarget(mission, wakeup.mission_level))} to stop it`
    : 'Tap “I’m awake” to stop it';
  const teamLine = teammates > 0 ? ` · with ${teammates} ${teammates === 1 ? 'teammate' : 'teammates'}` : '';

  return (
    <ClaySurface variant="peach" rounded={radius.xl} style={styles.next}>
      <View style={styles.nextTop}>
        <AppText variant="overline" tone="onAccent">
          {isRinging ? 'Ringing now' : 'Next alarm'}
        </AppText>
        {isRinging ? null : (
          <View style={styles.countdown}>
            <AppText variant="label" tone="onAccent">
              Rings {formatCountdown(ringAt, now)}
            </AppText>
          </View>
        )}
      </View>

      <View style={styles.nextTime}>
        <AppText tone="onAccent" style={styles.bigTime}>
          {time}
        </AppText>
        {period ? (
          <AppText tone="onAccent" style={styles.bigPeriod}>
            {period}
          </AppText>
        ) : null}
        <View style={styles.flex} />
        <AppText variant="label" tone="onAccent">
          {formatDay(ringAt, now)}
        </AppText>
      </View>

      <View style={styles.nextLine}>
        <Icon name={mission ? MISSIONS[mission].icon : 'check'} size={18} color={colors.onAccent} />
        <AppText variant="caption" tone="onAccent" style={[styles.flex, styles.medium]}>
          {missionLine}
          {teamLine}
        </AppText>
      </View>

      {wakeup.message ? (
        <View style={styles.nextLine}>
          <Icon name="message" size={18} color={colors.onAccent} />
          <AppText variant="caption" tone="onAccent" style={[styles.flex, styles.medium]}>
            {wakeup.message}
          </AppText>
        </View>
      ) : null}

      {isRinging ? (
        <View style={styles.ringActions}>
          <PressableScale
            accessibilityRole="button"
            accessibilityState={{ busy: markAwake.isPending }}
            disabled={markAwake.isPending}
            onPress={() =>
              mission
                ? router.push({ pathname: '/ring/[id]', params: { id: wakeup.id } })
                : markAwake.mutate({ wakeupId: wakeup.id, method: 'button' })
            }
            style={[styles.darkButton, clayStyle('card')]}>
            <AppText style={styles.darkButtonText}>
              {mission ? 'Do the mission' : 'I’m awake'}
            </AppText>
          </PressableScale>
          {markAwake.error ? (
            <AppText variant="caption" tone="onAccent">
              {getErrorMessage(markAwake.error)}
            </AppText>
          ) : null}
        </View>
      ) : (
        <View style={styles.nextLine}>
          <Icon name={isArmed ? 'check' : 'hourglass'} size={18} color={colors.onAccent} />
          <AppText variant="caption" tone="onAccent" style={styles.medium}>
            {isArmed
              ? 'Alarm set on this phone'
              : permission === 'granted'
                ? 'Setting the alarm on this phone…'
                : 'Alarm not set: allow alarms above'}
          </AppText>
        </View>
      )}
    </ClaySurface>
  );
}

function AlarmRow({ wakeup, now, tint }: { wakeup: PendingWakeup; now: Date; tint: ClayColor }) {
  const ringAt = new Date(wakeup.ring_at);
  const { time, period } = splitTime(ringAt);
  const mission = wakeup.mission === 'none' ? null : wakeup.mission;
  const isSet = wakeup.alarm_set_at !== null;
  const detail = [formatDay(ringAt, now), missionSummary(wakeup.mission, wakeup.mission_level) ?? 'Tap to stop'].join(
    ' · ',
  );

  return (
    <ClaySurface
      elevation="sm"
      rounded={26}
      style={styles.row}
      accessible
      accessibilityLabel={`${time} ${period}, ${detail}. ${isSet ? 'Alarm set' : 'Alarm not set yet'}`}>
      <View style={[styles.tile, { backgroundColor: clay[tint] }]}>
        <Icon name={mission ? MISSIONS[mission].icon : 'alarm'} size={22} color={colors.onClay} />
      </View>
      <View style={styles.rowText}>
        <View style={styles.rowTime}>
          <AppText style={styles.rowClock}>{time}</AppText>
          {period ? (
            <AppText tone="muted" style={styles.rowPeriod}>
              {period}
            </AppText>
          ) : null}
        </View>
        <AppText variant="caption" tone="muted" numberOfLines={1}>
          {detail}
        </AppText>
      </View>
      <Badge
        label={isSet ? 'Set' : 'Pending'}
        tone={isSet ? 'success' : 'neutral'}
        icon={isSet ? 'check' : 'hourglass'}
      />
    </ClaySurface>
  );
}

function NoAlarmsCard() {
  return (
    <Card style={styles.emptyCard}>
      <IconCircle name="moon" size={64} variant="lilac" />
      <View style={styles.emptyText}>
        <AppText variant="title" style={styles.center}>
          No alarms yet
        </AppText>
        <AppText tone="muted" style={styles.center}>
          When your admin sets a wake-up, it shows up here and the alarm is set on this phone automatically.
        </AppText>
      </View>
    </Card>
  );
}

function PhotoSpotReminder() {
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityHint="Opens the camera to save your photo spot"
      onPress={() => router.push('/photo-spot')}>
      <Card variant="yellow" style={styles.reminder}>
        <IconCircle name="photo" />
        <View style={styles.flex}>
          <AppText variant="heading">Save your photo spot</AppText>
          <AppText variant="caption" tone="muted">
            A wake-up needs a photo mission. Pick a spot away from your bed, like the bathroom sink.
          </AppText>
        </View>
        <Icon name="chevronRight" size={16} color={colors.textSubtle} />
      </Card>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    textAlign: 'center',
  },
  medium: {
    fontFamily: fonts.medium,
  },
  next: {
    gap: spacing.md - 2,
    padding: spacing.lg + spacing.xs,
  },
  nextTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  countdown: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.accentSoft,
    boxShadow: peachInsetShadow,
  },
  nextTime: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  bigTime: {
    fontFamily: fonts.display,
    fontSize: 56,
    lineHeight: 62,
    fontVariant: ['tabular-nums'],
  },
  bigPeriod: {
    fontFamily: fonts.displaySemiBold,
    fontSize: 22,
  },
  nextLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  ringActions: {
    gap: spacing.sm,
  },
  darkButton: {
    minHeight: 60,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
  },
  darkButtonText: {
    fontFamily: fonts.display,
    fontSize: 19,
    color: colors.onAccent,
  },
  overline: {
    paddingHorizontal: spacing.xs + spacing.xxs,
  },
  list: {
    gap: spacing.md - spacing.xxs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md + spacing.xxs,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md + spacing.xxs,
  },
  tile: {
    width: 50,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    boxShadow:
      '4px 5px 10px rgba(110,92,180,0.18), inset -3px -3px 6px rgba(0,0,0,0.08), inset 3px 3px 6px rgba(255,255,255,0.8)',
  },
  rowText: {
    flex: 1,
    gap: spacing.xxs + 1,
  },
  rowTime: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.xs + 1,
  },
  rowClock: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 26,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  rowPeriod: {
    fontFamily: fonts.displaySemiBold,
    fontSize: 14,
  },
  test: {
    alignItems: 'center',
  },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.lg,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.xl,
  },
  emptyText: {
    gap: spacing.sm,
  },
  reminder: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
});
