import { Alert, StyleSheet, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';

import { Appear } from '@/components/ui/appear';
import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ClaySurface, clayStyle } from '@/components/ui/clay-surface';
import { Icon } from '@/components/ui/icon';
import { Screen } from '@/components/ui/screen';
import { colors, fonts, radius, spacing, type ClayColor } from '@/constants/theme';
import { useNudge, useTeamStreaks } from '@/features/friends/api';
import { awakeMethodLabel, missionTarget, type ActiveMission } from '@/features/missions/missions';
import { useNow } from '@/hooks/use-now';
import type { AwakeMethod, MissionLevel } from '@/lib/database.types';
import { getErrorMessage } from '@/lib/errors';
import { formatTime, minutesBetween } from '@/lib/format';

import { useWakeupStatus } from './api';
import { getWakeRank } from './member-state';

const MAX_FRIENDS = 4;

/** Clay colours of the stat tiles, in order. */
const TILE_COLORS: readonly ClayColor[] = ['yellow', 'lilac', 'sky'];

type Props = {
  wakeupId: string;
  isTest: boolean;
  firstName: string;
  userId: string;
  ringAt: Date | null;
  awakeAt: Date | null;
  /** Checked in offline: saved on the phone, not on the server yet. */
  pendingSync?: boolean;
  method: AwakeMethod | null;
  level: MissionLevel;
  onDone: () => void;
};

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

/** "20s danced", "10 squats", "3 sums": what the mission tile shows. */
function missionTile(method: AwakeMethod | null, level: MissionLevel): { value: string; label: string } | null {
  if (!method || method === 'button') return null;
  if (method === 'backup') return { value: '✓', label: 'backup phrase' };
  const target = missionTarget(method as ActiveMission, level);
  switch (method) {
    case 'dance':
      return { value: `${target}s`, label: 'danced' };
    case 'sing':
      return { value: `${target}s`, label: 'sung' };
    case 'shake':
      return { value: String(target), label: 'shakes' };
    case 'squats':
      return { value: String(target), label: 'squats' };
    case 'math':
      return { value: String(target), label: 'sums solved' };
    case 'photo':
      return { value: '✓', label: 'spot found' };
    default:
      return null;
  }
}

/** "You're up, Aman": streak, how you did, and who still needs a nudge. */
export function WakeDone({
  wakeupId,
  isTest,
  firstName,
  userId,
  ringAt,
  awakeAt,
  pendingSync = false,
  method,
  level,
  onDone,
}: Props) {
  const now = useNow();
  const status = useWakeupStatus(wakeupId, { enabled: !isTest });
  const streaks = useTeamStreaks();
  const nudge = useNudge();

  const stoppedAt = awakeAt ?? now;
  const late = ringAt ? Math.max(0, minutesBetween(ringAt, stoppedAt)) : null;
  const rank = !isTest && status.data ? getWakeRank(status.data, userId) : null;
  const streak = streaks.data?.get(userId) ?? null;
  const missionStat = missionTile(method, level);
  const friends = (status.data ?? []).filter((member) => member.user_id !== userId);
  const asleep = friends.find((member) => !member.awake_at);

  const tiles = [
    !isTest && streak !== null ? { value: String(streak), label: 'in a row', accent: true } : null,
    missionStat ? { ...missionStat, accent: false } : null,
    rank ? { value: ordinal(rank), label: 'up today', accent: false } : null,
  ].filter((tile): tile is { value: string; label: string; accent: boolean } => tile !== null);

  const sendNudge = () => {
    if (!asleep) return;
    nudge.mutate(
      { wakeupId, userId: asleep.user_id },
      {
        onSuccess: () => Alert.alert('Nudged', `${asleep.display_name}’s alarm is ringing again.`),
        onError: (error) => Alert.alert(`Couldn’t nudge ${asleep.display_name}`, getErrorMessage(error)),
      },
    );
  };

  return (
    <Screen
      backgroundColor={colors.doneBackground}
      footer={
        <>
          {asleep ? (
            <Button title={`Nudge ${asleep.display_name}`} loading={nudge.isPending} onPress={sendNudge} />
          ) : null}
          <Button title="Done" variant={asleep ? 'secondary' : 'primary'} onPress={onDone} />
        </>
      }>
      <View style={styles.top}>
        <Animated.View entering={ZoomIn.springify().damping(14)} style={[styles.check, clayStyle('mint')]}>
          <Icon name="check" size={64} color={colors.onClay} />
        </Animated.View>
        <Appear index={1} style={styles.headline}>
          <AppText style={styles.title} accessibilityRole="header">
            You’re up, {firstName}
          </AppText>
          <AppText tone="muted" style={[styles.center, styles.subtitle]}>
            {isTest
              ? 'Your alarm works. Real wake-ups look and sound like this.'
              : `Alarm stopped at ${formatTime(stoppedAt)}${
                  late !== null ? ` · ${late < 1 ? 'right when it rang' : `${late} min after it rang`}` : ''
                }`}
          </AppText>
        </Appear>
        {pendingSync ? (
          <Appear index={2} style={[styles.offline, clayStyle('card', 'sm')]}>
            <Icon name="cloudOff" size={18} color={colors.textMuted} />
            <AppText variant="caption" tone="muted" style={styles.flex}>
              You’re offline. Your check-in is saved on this phone and the alarm won’t ring again. Your team
              will see you’re up once you’re back online.
            </AppText>
          </Appear>
        ) : null}
      </View>

      {tiles.length > 0 ? (
        <Appear index={2} style={styles.tiles}>
          {tiles.map((tile, index) => (
            <ClaySurface
              key={tile.label}
              variant={TILE_COLORS[index % TILE_COLORS.length]}
              elevation="sm"
              rounded={26}
              style={styles.tile}>
              <AppText style={styles.tileValue}>{tile.value}</AppText>
              <AppText variant="caption" style={[styles.center, styles.bold]}>
                {tile.label}
              </AppText>
            </ClaySurface>
          ))}
        </Appear>
      ) : null}

      {friends.length > 0 ? (
        <Appear index={3} style={[styles.friends, clayStyle('card')]}>
          <AppText variant="overline" tone="muted">
            Team this morning
          </AppText>
          {friends.slice(0, MAX_FRIENDS).map((member) => (
            <View key={member.user_id} style={styles.friend}>
              <Avatar name={member.display_name} size={40} />
              <AppText style={[styles.flex, styles.friendText]} numberOfLines={1}>
                {member.display_name} ·{' '}
                {member.awake_at ? `up at ${formatTime(new Date(member.awake_at))}` : 'still ringing'}
              </AppText>
              {member.awake_at ? (
                <AppText variant="caption" tone="success" style={styles.bold}>
                  {awakeMethodLabel(member.awake_method) ?? ''}
                </AppText>
              ) : ringAt ? (
                <AppText variant="caption" tone="danger" style={styles.bold}>
                  {Math.max(0, minutesBetween(ringAt, now))} min
                </AppText>
              ) : null}
            </View>
          ))}
        </Appear>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    textAlign: 'center',
  },
  bold: {
    fontFamily: fonts.bold,
  },
  top: {
    alignItems: 'center',
    gap: spacing.lg + 2,
    paddingTop: spacing.xxxl,
  },
  check: {
    width: 140,
    height: 140,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 70,
  },
  headline: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  subtitle: {
    fontFamily: fonts.medium,
  },
  offline: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md + spacing.xxs,
    borderRadius: radius.md + 2,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 38,
    lineHeight: 42,
    color: colors.text,
    textAlign: 'center',
  },
  tiles: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  tile: {
    flex: 1,
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xs + spacing.xxs,
  },
  tileValue: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 36,
    color: colors.onClay,
  },
  friends: {
    gap: spacing.md,
    padding: spacing.lg + 2,
    borderRadius: 32,
  },
  friend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  friendText: {
    fontSize: 15,
  },
});
