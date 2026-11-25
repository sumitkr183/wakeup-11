import { useState, type ReactNode } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/appear';
import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Screen } from '@/components/ui/screen';
import { InlineError, InlineLoading } from '@/components/ui/status-view';
import { clayShadow, colors, fonts, insetShadow, radius, spacing } from '@/constants/theme';
import { useProfile } from '@/features/auth/session-provider';
import { LeaveTeamButton } from '@/features/home/shared';
import { awakeMethodLabel, MISSIONS } from '@/features/missions/missions';
import { CallButton } from '@/features/team/call-button';
import { useTeam, useTeamMembers, type TeamMember } from '@/features/team/api';
import { useTeamWakeups, useWakeupStatus, type MemberStatus, type TeamWakeup } from '@/features/wakeups/api';
import { getMemberState } from '@/features/wakeups/member-state';
import { useNow } from '@/hooks/use-now';
import { getErrorMessage } from '@/lib/errors';
import { formatDay, formatTime, minutesBetween } from '@/lib/format';

import { streakLabel, useNudge, useTeamStreaks } from './api';
import { InviteCard } from './invite-card';

/** "Who's up": everyone's status for the latest alarm, with Nudge for anyone still asleep. */
export function FriendsScreen() {
  const profile = useProfile();
  const team = useTeam(profile.team_id);
  const wakeups = useTeamWakeups();
  const members = useTeamMembers(profile.team_id);
  const streaks = useTeamStreaks();
  const now = useNow();

  // The latest alarm that has rung (the RPC returns the last 12 hours, oldest first).
  const current = wakeups.data?.filter((wakeup) => new Date(wakeup.ring_at) <= now).at(-1);

  return (
    <Screen
      edges={['top']}
      onRefresh={() => {
        void wakeups.refetch();
        void members.refetch();
        void streaks.refetch();
      }}
      refreshing={wakeups.isRefetching || members.isRefetching}>
      <Appear index={0} style={styles.header}>
        <AppText variant="largeTitle" accessibilityRole="header">
          Who’s up
        </AppText>
        <AppText variant="caption" tone="muted">
          {[team.data?.name, formatDay(now, now)].filter(Boolean).join(' · ')}
        </AppText>
      </Appear>

      {team.data ? (
        <Appear index={1}>
          <InviteCard team={team.data} />
        </Appear>
      ) : null}

      <Appear index={2} style={styles.list}>
        {current ? (
          <LiveList wakeup={current} streaks={streaks.data} members={members.data} now={now} />
        ) : members.isPending ? (
          <InlineLoading />
        ) : members.isError ? (
          <InlineError error={members.error} onRetry={() => void members.refetch()} />
        ) : (
          <>
            <AppText variant="caption" tone="muted">
              No alarm has rung in the last 12 hours. When one does, you’ll see who’s up here.
            </AppText>
            {members.data.map((member) => (
              <PersonRow
                key={member.id}
                name={member.id === profile.id ? `${member.display_name} (you)` : member.display_name}
                detail={member.role === 'admin' ? 'Sets the alarms' : 'Teammate'}
                trailing={<StreakText streak={streaks.data?.get(member.id) ?? 0} />}
              />
            ))}
          </>
        )}
      </Appear>

      <Appear index={3}>
        <LeaveTeamButton />
      </Appear>
    </Screen>
  );
}

type LiveListProps = {
  wakeup: TeamWakeup;
  streaks: Map<string, number> | undefined;
  members: TeamMember[] | undefined;
  now: Date;
};

function LiveList({ wakeup, streaks, members, now }: LiveListProps) {
  const profile = useProfile();
  const status = useWakeupStatus(wakeup.id);
  const ringAt = new Date(wakeup.ring_at);

  if (status.isPending) return <InlineLoading />;
  if (status.isError) return <InlineError error={status.error} onRetry={() => void status.refetch()} />;

  const awake = status.data.filter((member) => member.awake_at !== null).length;
  // Awake first, by check-in time, then everyone still asleep.
  const sorted = [...status.data].sort((a, b) => {
    if (a.awake_at && b.awake_at) return a.awake_at.localeCompare(b.awake_at);
    if (a.awake_at) return -1;
    if (b.awake_at) return 1;
    return a.display_name.localeCompare(b.display_name);
  });
  // Teammates who joined after this alarm was scheduled aren't part of it, but still belong on the list.
  const inAlarm = new Set(status.data.map((member) => member.user_id));
  const joinedSince = (members ?? []).filter((member) => !inAlarm.has(member.id));

  return (
    <>
      <AppText variant="overline" tone="muted">
        {formatTime(ringAt)} alarm · {awake} of {status.data.length} up
      </AppText>
      {sorted.map((member) => {
        const isMe = member.user_id === profile.id;
        const phone = members?.find((person) => person.id === member.user_id)?.phone ?? null;
        return (
          <PersonRow
            key={member.user_id}
            name={isMe ? `${member.display_name} (you)` : member.display_name}
            detail={liveDetail(member, wakeup, now)}
            asleep={!member.awake_at}
            trailing={
              member.awake_at ? (
                <StreakText streak={streaks?.get(member.user_id) ?? 0} />
              ) : isMe ? null : (
                <View style={styles.actions}>
                  {profile.role === 'admin' && phone && getMemberState(member, ringAt, now).needsCall ? (
                    <CallButton name={member.display_name} phone={phone} />
                  ) : null}
                  <NudgeButton wakeupId={wakeup.id} userId={member.user_id} name={member.display_name} />
                </View>
              )
            }
          />
        );
      })}
      {joinedSince.map((member) => (
        <PersonRow
          key={member.id}
          name={member.id === profile.id ? `${member.display_name} (you)` : member.display_name}
          detail="Joined after this alarm · on the next one"
          trailing={<StreakText streak={streaks?.get(member.id) ?? 0} />}
        />
      ))}
    </>
  );
}

/** "Up 5:46 · sang" or "Ringing for 4 min · dance mission". */
function liveDetail(member: MemberStatus, wakeup: TeamWakeup, now: Date): string {
  if (member.awake_at) {
    return [`Up ${formatTime(new Date(member.awake_at))}`, awakeMethodLabel(member.awake_method)]
      .filter(Boolean)
      .join(' · ');
  }
  const minutes = Math.max(0, minutesBetween(new Date(wakeup.ring_at), now));
  const mission = wakeup.mission === 'none' ? null : `${MISSIONS[wakeup.mission].label.toLowerCase()} mission`;
  const ringing = minutes < 1 ? 'Ringing now' : `Ringing for ${minutes} min`;
  return [member.alarm_set_at ? ringing : 'No alarm on their phone', mission].filter(Boolean).join(' · ');
}

type PersonRowProps = {
  name: string;
  detail: string;
  asleep?: boolean;
  trailing?: ReactNode;
};

function PersonRow({ name, detail, asleep = false, trailing }: PersonRowProps) {
  return (
    <View style={styles.row}>
      <Avatar name={name} size={44} />
      <View style={styles.rowText}>
        <AppText variant="heading" numberOfLines={1}>
          {name}
        </AppText>
        <AppText variant="caption" tone={asleep ? 'danger' : 'muted'} numberOfLines={2}>
          {detail}
        </AppText>
      </View>
      {trailing}
    </View>
  );
}

function StreakText({ streak }: { streak: number }) {
  if (streak === 0) return null;
  return (
    <AppText variant="caption" tone="accent" style={styles.streak}>
      {streakLabel(streak)}
    </AppText>
  );
}

export function NudgeButton({ wakeupId, userId, name }: { wakeupId: string; userId: string; name: string }) {
  const nudge = useNudge();
  const [nudged, setNudged] = useState(false);

  const send = () =>
    nudge.mutate(
      { wakeupId, userId },
      {
        onSuccess: () => {
          setNudged(true);
          // The server allows one nudge a minute; let them try again after that.
          setTimeout(() => setNudged(false), 60_000);
        },
        onError: (error) => Alert.alert(`Couldn’t nudge ${name}`, getErrorMessage(error)),
      },
    );

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={nudged ? `${name} nudged` : `Nudge ${name}`}
      accessibilityHint="Rings their alarm again"
      accessibilityState={{ disabled: nudged || nudge.isPending, busy: nudge.isPending }}
      disabled={nudged || nudge.isPending}
      onPress={send}
      style={[styles.nudge, nudged && styles.nudged]}>
      <AppText variant="label" tone={nudged ? 'muted' : 'onAccent'}>
        {nudged ? 'Nudged' : nudge.isPending ? 'Nudging…' : 'Nudge'}
      </AppText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xxs,
  },
  list: {
    gap: spacing.md - spacing.xxs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md + spacing.xxs,
    borderRadius: 26,
    backgroundColor: colors.surface,
    boxShadow: clayShadow('card', 'sm'),
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: spacing.xxs,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  streak: {
    fontFamily: fonts.bold,
  },
  nudge: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.md + spacing.xxs,
    borderRadius: radius.pill,
    backgroundColor: colors.peach,
    boxShadow: clayShadow('peach', 'sm'),
  },
  nudged: {
    backgroundColor: colors.surfaceRaised,
    boxShadow: insetShadow,
  },
});
