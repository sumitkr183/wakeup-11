import { Alert, StyleSheet, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';

import { Appear } from '@/components/ui/appear';
import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Screen } from '@/components/ui/screen';
import { colors, fonts, spacing } from '@/constants/theme';
import { useNudge, useTeamStreaks } from '@/features/friends/api';
import { awakeMethodLabel, missionTarget, type ActiveMission } from '@/features/missions/missions';
import { useNow } from '@/hooks/use-now';
import type { AwakeMethod, MissionLevel } from '@/lib/database.types';
import { getErrorMessage } from '@/lib/errors';
import { formatTime, minutesBetween } from '@/lib/format';

import { useWakeupStatus } from './api';
import { getWakeRank } from './member-state';

const MAX_FRIENDS = 4;

type Props = {
  wakeupId: string;
  isTest: boolean;
  firstName: string;
  userId: string;
  ringAt: Date | null;
  awakeAt: Date | null;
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
export function WakeDone({ wakeupId, isTest, firstName, userId, ringAt, awakeAt, method, level, onDone }: Props) {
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
      backgroundColor={colors.ringBackground}
      footer={
        <>
          {asleep ? (
            <Button title={`Nudge ${asleep.display_name}`} loading={nudge.isPending} onPress={sendNudge} />
          ) : null}
          <Button title="Done" variant={asleep ? 'secondary' : 'primary'} onPress={onDone} />
        </>
      }>
      <View style={styles.top}>
        <Animated.View entering={ZoomIn.springify().damping(14)} style={styles.check}>
          <Icon name="check" size={56} color={colors.onAccent} />
        </Animated.View>
        <Appear index={1} style={styles.headline}>
          <AppText style={styles.title} accessibilityRole="header">
            You’re up, {firstName}
          </AppText>
          <AppText tone="muted" style={styles.center}>
            {isTest
              ? 'Your alarm works. Real wake-ups look and sound like this.'
              : `Alarm stopped at ${formatTime(stoppedAt)}${
                  late !== null ? ` · ${late < 1 ? 'right when it rang' : `${late} min after it rang`}` : ''
                }`}
          </AppText>
        </Appear>
      </View>

      {tiles.length > 0 ? (
        <Appear index={2} style={styles.tiles}>
          {tiles.map((tile) => (
            <View key={tile.label} style={styles.tile}>
              <AppText style={[styles.tileValue, tile.accent && styles.tileAccent]}>{tile.value}</AppText>
              <AppText variant="caption" tone="muted" style={styles.center}>
                {tile.label}
              </AppText>
            </View>
          ))}
        </Appear>
      ) : null}

      {friends.length > 0 ? (
        <Appear index={3} style={styles.friends}>
          <AppText variant="overline" tone="muted">
            Team this morning
          </AppText>
          {friends.slice(0, MAX_FRIENDS).map((member) => (
            <View key={member.user_id} style={styles.friend}>
              <Avatar name={member.display_name} size={36} />
              <AppText style={styles.flex} numberOfLines={1}>
                {member.display_name} ·{' '}
                {member.awake_at ? `up at ${formatTime(new Date(member.awake_at))}` : 'still ringing'}
              </AppText>
              {member.awake_at ? (
                <AppText variant="caption" tone="accent" style={styles.bold}>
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
    width: 112,
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 56,
    backgroundColor: colors.accent,
  },
  headline: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 36,
    lineHeight: 40,
    color: colors.text,
    textAlign: 'center',
  },
  tiles: {
    flexDirection: 'row',
    gap: spacing.md - 2,
  },
  tile: {
    flex: 1,
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.sm,
    borderRadius: 18,
    backgroundColor: colors.surface,
  },
  tileValue: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 34,
    color: colors.text,
  },
  tileAccent: {
    color: colors.accent,
  },
  friends: {
    gap: spacing.md - 2,
    padding: spacing.lg,
    borderRadius: 18,
    backgroundColor: colors.surface,
  },
  friend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md - 2,
  },
});
