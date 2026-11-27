import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/appear';
import { AppText } from '@/components/ui/app-text';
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
import { formatCountdown, formatDay, formatLongDate, formatTime, getGreeting, splitTime } from '@/lib/format';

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
  const streak = streaks.data?.get(profile.id) ?? 0;
  const firstName = profile.display_name.split(/\s+/)[0];
  const admin = members.data?.find((member) => member.role === 'admin');
  const adminName = admin ? admin.display_name.split(/\s+/)[0] : null;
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
      <View style={styles.column}>
        <Appear index={0}>
          <HomeHeader
            greeting={`${getGreeting(now)}, ${firstName}`}
            title="My wake-ups"
            accessory={
              streak > 0 ? <StreakChip streak={streak} label={`${streak} ${streak === 1 ? 'day' : 'days'}`} /> : null
            }
          />
        </Appear>
        <AlarmPermissionBanner />

        {needsPhotoSpot ? (
          <Appear index={1}>
            <PhotoSpotReminder />
          </Appear>
        ) : null}

        {next ? (
          <Appear index={2} style={styles.column}>
            <NextAlarmCard wakeup={next} now={now} adminName={adminName} />
            <AlarmStatusStrip wakeup={next} now={now} />
          </Appear>
        ) : (
          <Appear index={2}>
            <NoAlarmsCard />
          </Appear>
        )}

        {later.length > 0 ? (
          <Appear index={3} style={styles.list}>
            <AppText variant="overline" tone="muted" style={styles.overline} accessibilityRole="header">
              Coming up
            </AppText>
            {later.map((wakeup, index) => (
              <AlarmRow key={wakeup.id} wakeup={wakeup} tint={ROW_TINTS[index % ROW_TINTS.length]} />
            ))}
          </Appear>
        ) : null}

        <Appear index={4} style={styles.lockNote}>
          <Icon name="lock" size={16} color={colors.textMuted} />
          <AppText variant="caption" tone="muted" style={[styles.flex, styles.medium]}>
            Only your admin can add or change wake-ups.
          </AppText>
        </Appear>

        <Appear index={5} style={styles.test}>
          <TestAlarmButton variant="link" />
        </Appear>
      </View>
    </Screen>
  );
}

function NextAlarmCard({ wakeup, now, adminName }: { wakeup: PendingWakeup; now: Date; adminName: string | null }) {
  const markAwake = useMarkAwake();
  const ringAt = new Date(wakeup.ring_at);
  const isRinging = ringAt <= now;
  const mission = wakeup.mission === 'none' ? null : playableMission(wakeup.mission);
  const { time, period } = splitTime(ringAt);
  const missionLabel = mission ? MISSIONS[mission].short(missionTarget(mission, wakeup.mission_level)) : 'Tap to stop';

  return (
    <ClaySurface variant="peach" rounded={radius.xl} style={styles.next}>
      <View style={styles.nextTop}>
        <AppText variant="overline" tone="onAccent">
          {isRinging ? 'Ringing now' : 'Next wake-up'}
        </AppText>
        {isRinging ? null : (
          <View style={styles.countdown}>
            <AppText variant="caption" tone="onAccent" style={styles.bold}>
              {formatCountdown(ringAt, now)}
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
        <AppText tone="onAccent" style={styles.dayText}>
          {formatDay(ringAt, now)}
        </AppText>
      </View>

      {wakeup.message ? (
        <AppText tone="onAccent" style={styles.message}>
          “{wakeup.message}”
        </AppText>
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
            <AppText style={styles.darkButtonText}>{mission ? 'Do the mission' : 'I’m awake'}</AppText>
          </PressableScale>
          {markAwake.error ? (
            <AppText variant="caption" tone="onAccent">
              {getErrorMessage(markAwake.error)}
            </AppText>
          ) : null}
        </View>
      ) : (
        <View style={styles.nextBottom}>
          <View style={styles.missionWell}>
            <Icon name={mission ? MISSIONS[mission].icon : 'check'} size={16} color={colors.onAccent} />
            <AppText variant="caption" tone="onAccent" style={styles.bold}>
              {missionLabel}
            </AppText>
          </View>
          {adminName ? (
            <AppText variant="caption" tone="onAccent" style={[styles.bold, styles.setBy]} numberOfLines={1}>
              Set by {adminName} (admin)
            </AppText>
          ) : null}
        </View>
      )}
    </ClaySurface>
  );
}

/**
 * Strip under the next-alarm card: mint once the alarm is set on this phone,
 * sky with a spinner while it's being set, pink when alarms aren't allowed.
 */
function AlarmStatusStrip({ wakeup, now }: { wakeup: PendingWakeup; now: Date }) {
  const { data: permission } = useAlarmPermission();
  if (new Date(wakeup.ring_at) <= now || permission === undefined) return null;

  const state = permission !== 'granted' ? 'off' : wakeup.alarm_set_at !== null ? 'set' : 'setting';
  const { variant, title, detail } = STRIP_CONTENT[state];

  return (
    <ClaySurface
      variant={variant}
      elevation="sm"
      rounded={22}
      style={styles.strip}
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={detail ? `${title}. ${detail}` : title}>
      {state === 'setting' ? (
        <ActivityIndicator size="small" color={colors.onClay} />
      ) : (
        <Icon name={state === 'set' ? 'check' : 'bellOff'} size={20} color={colors.onClay} />
      )}
      <View style={styles.stripText}>
        <AppText variant="label">{title}</AppText>
        {detail ? (
          <AppText variant="caption" style={styles.medium}>
            {detail}
          </AppText>
        ) : null}
      </View>
    </ClaySurface>
  );
}

const STRIP_CONTENT = {
  set: { variant: 'mint', title: 'Alarm set on this phone · rings on silent', detail: null },
  setting: {
    variant: 'sky',
    title: 'Setting up your alarm…',
    detail: 'Please wait a moment. It will ring even if your phone is on silent.',
  },
  off: {
    variant: 'pink',
    title: 'This alarm can’t ring yet',
    detail: 'Turn on alarms above so it rings on this phone.',
  },
} as const satisfies Record<string, { variant: ClayColor; title: string; detail: string | null }>;

function AlarmRow({ wakeup, tint }: { wakeup: PendingWakeup; tint: ClayColor }) {
  const ringAt = new Date(wakeup.ring_at);
  const dow = ringAt.toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase();
  const isSet = wakeup.alarm_set_at !== null;
  const detail = [missionSummary(wakeup.mission, wakeup.mission_level) ?? 'Tap to stop', wakeup.message]
    .filter(Boolean)
    .join(' · ');

  return (
    <ClaySurface
      elevation="sm"
      rounded={26}
      style={styles.row}
      accessible
      accessibilityLabel={`${formatLongDate(ringAt)}, ${formatTime(ringAt)}. ${detail}. ${isSet ? 'Alarm set' : 'Alarm not set yet'}`}>
      <View style={[styles.tile, { backgroundColor: clay[tint] }]}>
        <AppText style={styles.tileDow}>{dow}</AppText>
        <AppText style={styles.tileDate}>{ringAt.getDate()}</AppText>
      </View>
      <View style={styles.rowText}>
        <AppText style={styles.rowClock}>{formatTime(ringAt)}</AppText>
        <AppText variant="caption" tone="muted" style={styles.medium} numberOfLines={1}>
          {detail}
        </AppText>
      </View>
    </ClaySurface>
  );
}

function NoAlarmsCard() {
  return (
    <Card style={styles.emptyCard}>
      <IconCircle name="moon" size={64} variant="lilac" />
      <View style={styles.emptyText}>
        <AppText variant="title" style={styles.center}>
          No wake-ups yet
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
  bold: {
    fontFamily: fonts.bold,
  },
  // The design packs the home screen tighter than the default screen gap.
  column: {
    gap: spacing.md,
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
    paddingVertical: spacing.xs + spacing.xxs,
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
    fontSize: 24,
  },
  dayText: {
    fontFamily: fonts.bold,
    fontSize: 15,
  },
  message: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 20,
  },
  nextBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  missionWell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 16,
    backgroundColor: colors.accentSoft,
    boxShadow: peachInsetShadow,
  },
  setBy: {
    flexShrink: 1,
    textAlign: 'right',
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
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md - 2,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  stripText: {
    flex: 1,
    gap: spacing.xxs,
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
  tileDow: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.onClay,
  },
  tileDate: {
    fontFamily: fonts.display,
    fontSize: 19,
    lineHeight: 21,
    color: colors.onClay,
  },
  rowText: {
    flex: 1,
    gap: spacing.xxs + 1,
  },
  rowClock: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 26,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  lockNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xs + spacing.xxs,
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
