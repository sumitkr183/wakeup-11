import { router } from 'expo-router';
import { Share, StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/appear';
import { AppText } from '@/components/ui/app-text';
import { ClaySurface } from '@/components/ui/clay-surface';
import { EmptyState } from '@/components/ui/empty-state';
import { Icon } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Screen } from '@/components/ui/screen';
import { InlineError, InlineLoading } from '@/components/ui/status-view';
import { clay, clayShadow, colors, fonts, radius, spacing, type ClayColor } from '@/constants/theme';
import { RING_WINDOW_MINUTES } from '@/features/alarm/constants';
import type { Profile } from '@/features/auth/session-provider';
import { missionSummary } from '@/features/missions/missions';
import { useTeam, useTeamMembers } from '@/features/team/api';
import { useTeamWakeups, type TeamWakeup } from '@/features/wakeups/api';
import { useNow } from '@/hooks/use-now';
import { formatDay, minutesBetween, splitTime } from '@/lib/format';

import { AlarmPermissionBanner } from './shared';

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

/** Puffy chip shading, for tags that sit on a card. */
const TAG_SHADOW = 'inset -2px -2px 4px rgba(0,0,0,0.08), inset 2px 2px 4px rgba(255,255,255,0.8)';

const MAX_NAMES = 3;

/** "Whole team (6)", "Aman, Priya, Kabir" or "Aman, Dev, Kabir +2". */
function describeWho(wakeup: TeamWakeup): string {
  if (wakeup.everyone) return `Whole team (${wakeup.member_count})`;
  const names = wakeup.member_names.map((name) => name.split(/\s+/)[0]);
  if (names.length === 0) return 'Nobody';
  const shown = names.slice(0, MAX_NAMES).join(', ');
  return names.length > MAX_NAMES ? `${shown} +${names.length - MAX_NAMES}` : shown;
}

/**
 * Admin home: team name, member count and invite code, the big "Schedule a
 * wake-up" button, then every wake-up: ringing first, then soonest-first,
 * then the last 12 hours.
 */
export function AdminHome({ profile }: { profile: Profile }) {
  const team = useTeam(profile.team_id);
  const members = useTeamMembers(profile.team_id);
  const wakeups = useTeamWakeups();
  const now = useNow();

  const refresh = () => {
    void team.refetch();
    void members.refetch();
    void wakeups.refetch();
  };

  const openSchedule = () => router.push('/schedule');

  const shareInvite = () => {
    if (!team.data) return;
    void Share.share({
      message: `Join ${team.data.name} on Wakeup 11. Install the app and enter invite code ${team.data.invite_code}.`,
    });
  };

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
  const list = [...live, ...upcoming, ...earlier];
  const nextId = upcoming[0]?.id;

  return (
    <Screen edges={['top']} onRefresh={refresh} refreshing={wakeups.isRefetching || members.isRefetching}>
      <View style={styles.content}>
        <Appear index={0} style={styles.header}>
          <ClaySurface variant="lilac" elevation="sm" rounded={radius.pill} style={styles.adminPill}>
            <AppText style={styles.adminText}>ADMIN</AppText>
          </ClaySurface>
          <AppText variant="largeTitle" accessibilityRole="header" numberOfLines={2}>
            {team.data?.name ?? 'Your team'}
          </AppText>
        </Appear>

        <AlarmPermissionBanner />

        <Appear index={1} style={styles.stats}>
          <ClaySurface variant="sky" elevation="sm" style={styles.stat}>
            <AppText style={styles.statNumber}>{members.data?.length ?? '–'}</AppText>
            <AppText style={styles.statLabel}>{members.data?.length === 1 ? 'Member' : 'Members'}</AppText>
          </ClaySurface>
          <ClaySurface variant="yellow" elevation="sm" style={styles.stat}>
            <AppText
              selectable
              style={styles.code}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}>
              {team.data?.invite_code ?? '······'}
            </AppText>
            <View style={styles.codeRow}>
              <AppText style={[styles.statLabel, styles.flex]}>Invite code</AppText>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={team.data ? `Share invite code ${team.data.invite_code}` : 'Share invite code'}
                disabled={!team.data}
                onPress={shareInvite}
                hitSlop={6}
                style={styles.shareButton}>
                <Icon name="share" size={16} color={colors.onClay} />
              </PressableScale>
            </View>
          </ClaySurface>
        </Appear>

        <Appear index={2}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Schedule a wake-up"
            onPress={openSchedule}
            style={styles.scheduleButton}>
            <Icon name="plus" size={24} color={colors.onAccent} />
            <AppText style={styles.scheduleText}>Schedule a wake-up</AppText>
          </PressableScale>
        </Appear>

        <Appear index={3} style={styles.listSection}>
          <AppText variant="overline" tone="muted" style={styles.overline} accessibilityRole="header">
            Scheduled for your team
          </AppText>
          {wakeups.isPending ? (
            <InlineLoading />
          ) : wakeups.isError ? (
            <InlineError error={wakeups.error} onRetry={() => void wakeups.refetch()} />
          ) : list.length === 0 ? (
            <EmptyState
              icon="moon"
              title="No wake-ups yet"
              message="Schedule one and it rings on the phones of the people you pick."
            />
          ) : (
            list.map((wakeup) => (
              <WakeupRow key={wakeup.id} wakeup={wakeup} now={now} isNext={wakeup.id === nextId} />
            ))
          )}
        </Appear>

        <View style={styles.spacer} />
        <AppText tone="muted" style={styles.footnote}>
          Members can’t add alarms. Every wake-up starts here.
        </AppText>
      </View>
    </Screen>
  );
}

type Tag = { label: string; background: string };

function getTag(phase: Phase, isNext: boolean): Tag {
  switch (phase) {
    case 'upcoming':
      return isNext ? { label: 'Next', background: clay.peach } : { label: 'Upcoming', background: colors.surfaceRaised };
    case 'live':
      return { label: 'Ringing', background: clay.pink };
    case 'done':
      return { label: 'All up', background: clay.mint };
    case 'ended':
      return { label: 'Missed', background: clay.pink };
  }
}

function WakeupRow({ wakeup, now, isNext }: { wakeup: TeamWakeup; now: Date; isNext: boolean }) {
  const ringAt = new Date(wakeup.ring_at);
  const phase = getPhase(wakeup, now);
  const hasStarted = phase !== 'upcoming';
  const doneCount = hasStarted ? wakeup.awake_count : wakeup.alarm_set_count;
  const tag = getTag(phase, isNext);
  const bar: ClayColor = phase === 'ended' ? 'pink' : 'mint';
  const { time, period } = splitTime(ringAt);
  const day = formatDay(ringAt, now);
  const who = describeWho(wakeup);
  const mission = missionSummary(wakeup.mission, wakeup.mission_level) ?? 'Tap to stop';
  const progress = `${doneCount}/${wakeup.member_count} ${hasStarted ? 'up' : 'set'}`;

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${time} ${period}, ${day}. ${who}. ${mission}. ${tag.label}. ${progress}`}
      accessibilityHint="Opens live status"
      onPress={() => router.push({ pathname: '/wakeups/[id]', params: { id: wakeup.id } })}>
      <ClaySurface elevation="sm" style={[styles.row, (phase === 'done' || phase === 'ended') && styles.pastRow]}>
        <View style={styles.rowTop}>
          <View style={styles.rowText}>
            <View style={styles.clock}>
              <AppText style={styles.time}>
                {time}
                {period ? ` ${period}` : ''}
              </AppText>
              <AppText style={styles.meta} numberOfLines={1}>
                {day}
              </AppText>
            </View>
            <AppText style={styles.meta} numberOfLines={1}>
              {who} · {mission}
            </AppText>
          </View>
          <View style={[styles.tag, { backgroundColor: tag.background }]}>
            <AppText style={styles.tagText}>{tag.label}</AppText>
          </View>
        </View>
        <View style={styles.progressRow}>
          <View style={styles.flex}>
            <ProgressBar value={doneCount} total={wakeup.member_count} variant={bar} height={14} />
          </View>
          <AppText style={styles.progressText}>{progress}</AppText>
        </View>
      </ClaySurface>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  content: {
    flex: 1,
    gap: spacing.md + spacing.xxs,
    marginHorizontal: -spacing.xs,
  },
  flex: {
    flex: 1,
  },
  header: {
    gap: spacing.xs,
    paddingTop: spacing.xs,
  },
  adminPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  adminText: {
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1.3,
    color: colors.onClay,
  },
  stats: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  stat: {
    flex: 1,
    gap: spacing.xs,
    padding: spacing.lg,
  },
  statNumber: {
    fontFamily: fonts.display,
    fontSize: 32,
    lineHeight: 38,
    color: colors.onClay,
  },
  statLabel: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.onClay,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    // The share button is taller than the label; keep the card as tall as Members.
    marginVertical: -spacing.sm,
  },
  code: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 38,
    letterSpacing: 1,
    color: colors.onClay,
  },
  shareButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: '#FFF3CF',
    boxShadow: '3px 4px 8px rgba(200,150,30,0.25), inset 2px 2px 4px rgba(255,255,255,0.9)',
  },
  scheduleButton: {
    height: 68,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm + spacing.xxs,
    borderRadius: 34,
    backgroundColor: clay.peach,
    boxShadow: clayShadow('peach'),
  },
  scheduleText: {
    fontFamily: fonts.display,
    fontSize: 20,
    color: colors.onAccent,
  },
  listSection: {
    gap: spacing.md,
  },
  overline: {
    paddingHorizontal: spacing.xs + spacing.xxs,
    paddingTop: spacing.xs,
  },
  row: {
    gap: spacing.sm + spacing.xxs,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg + spacing.xxs,
  },
  pastRow: {
    opacity: 0.85,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowText: {
    flex: 1,
    gap: 3,
  },
  clock: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  time: {
    fontFamily: fonts.display,
    fontSize: 24,
    lineHeight: 28,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  meta: {
    flexShrink: 1,
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.textMuted,
  },
  tag: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    boxShadow: TAG_SHADOW,
  },
  tagText: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.onClay,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + spacing.xxs,
  },
  progressText: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  spacer: {
    flexGrow: 1,
    minHeight: spacing.md,
  },
  footnote: {
    textAlign: 'center',
    fontFamily: fonts.medium,
    fontSize: 14,
  },
});
