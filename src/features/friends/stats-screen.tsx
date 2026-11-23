import { StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/appear';
import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { Icon } from '@/components/ui/icon';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Screen } from '@/components/ui/screen';
import { ErrorView, LoadingView } from '@/components/ui/status-view';
import { clayShadow, colors, fonts, radius, spacing } from '@/constants/theme';
import { RING_WINDOW_MINUTES } from '@/features/alarm/constants';
import { useProfile } from '@/features/auth/session-provider';
import { awakeMethodLabel, MISSIONS } from '@/features/missions/missions';
import { useNow } from '@/hooks/use-now';
import type { AwakeMethod } from '@/lib/database.types';
import { formatDay, formatTime, minutesBetween } from '@/lib/format';

import { computeWakeStats, useTeamStreaks, useWakeHistory, type WakeHistoryItem } from './api';

const RECENT_COUNT = 10;

/** Your own wake-ups: streak, how fast you get up, and how you stopped the alarm. */
export function StatsScreen() {
  const profile = useProfile();
  const history = useWakeHistory();
  const streaks = useTeamStreaks();
  const now = useNow();

  if (history.isPending) return <LoadingView />;
  if (history.isError) return <ErrorView error={history.error} onRetry={() => void history.refetch()} />;

  const stats = computeWakeStats(history.data, now);
  const streak = streaks.data?.get(profile.id) ?? 0;

  return (
    <Screen
      edges={['top']}
      onRefresh={() => {
        void history.refetch();
        void streaks.refetch();
      }}
      refreshing={history.isRefetching}>
      <Appear index={0}>
        <AppText variant="largeTitle" accessibilityRole="header">
          Stats
        </AppText>
      </Appear>

      {stats.total === 0 ? (
        <Appear index={1}>
          <EmptyState
            icon="chart"
            title="No wake-ups yet"
            message="After your first alarm rings, your streak and wake-up times show up here."
          />
        </Appear>
      ) : (
        <>
          <Appear index={1} style={styles.tiles}>
            <Tile value={String(streak)} label="in a row now" accent />
            <Tile value={String(stats.bestStreak)} label="best streak" />
            <Tile
              value={stats.averageMinutes === null ? '–' : `${Math.round(stats.averageMinutes)}m`}
              label="to get up"
            />
          </Appear>

          <Appear index={2} style={styles.card}>
            <AppText variant="overline" tone="muted">
              Woke up
            </AppText>
            <AppText variant="title">
              {stats.woke} <AppText tone="muted">of {stats.total} alarms</AppText>
            </AppText>
            <ProgressBar value={stats.woke} total={stats.total} variant="peach" height={14} />
            {stats.missed > 0 ? (
              <AppText variant="caption" tone="muted">
                Missed {stats.missed}. A missed alarm resets your streak.
              </AppText>
            ) : null}
          </Appear>

          {stats.methods.length > 0 ? (
            <Appear index={3} style={styles.card}>
              <AppText variant="overline" tone="muted">
                How you stopped it
              </AppText>
              {stats.methods.map(({ method, count }) => (
                <View key={method} style={styles.methodRow}>
                  <Icon name={methodIcon(method as AwakeMethod)} size={18} color={colors.accent} />
                  <AppText style={styles.flex}>{methodName(method as AwakeMethod)}</AppText>
                  <AppText variant="label" tone="muted">
                    {count}×
                  </AppText>
                </View>
              ))}
            </Appear>
          ) : null}

          <Appear index={4} style={styles.list}>
            <AppText variant="overline" tone="muted">
              Recent
            </AppText>
            {history.data.slice(0, RECENT_COUNT).map((item) => (
              <HistoryRow key={item.wakeup_id} item={item} now={now} />
            ))}
          </Appear>
        </>
      )}
    </Screen>
  );
}

function Tile({ value, label, accent = false }: { value: string; label: string; accent?: boolean }) {
  return (
    <View style={styles.tile}>
      <AppText style={[styles.tileValue, { color: accent ? colors.accent : colors.text }]}>{value}</AppText>
      <AppText variant="caption" tone="muted" style={styles.center}>
        {label}
      </AppText>
    </View>
  );
}

function HistoryRow({ item, now }: { item: WakeHistoryItem; now: Date }) {
  const ringAt = new Date(item.ring_at);
  const stillRinging = !item.awake_at && minutesBetween(ringAt, now) < RING_WINDOW_MINUTES;
  const detail = item.awake_at
    ? [
        `Up ${Math.max(0, minutesBetween(ringAt, new Date(item.awake_at)))} min after`,
        awakeMethodLabel(item.awake_method),
      ]
        .filter(Boolean)
        .join(' · ')
    : stillRinging
      ? 'Ringing now'
      : 'Missed';

  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <AppText variant="heading">{formatTime(ringAt)}</AppText>
        <AppText variant="caption" tone="muted">
          {formatDay(ringAt, now)}
        </AppText>
      </View>
      <AppText variant="caption" tone={item.awake_at ? 'success' : stillRinging ? 'accent' : 'danger'}>
        {detail}
      </AppText>
    </View>
  );
}

function methodIcon(method: AwakeMethod) {
  if (method === 'backup') return 'keyboard' as const;
  if (method === 'button') return 'check' as const;
  return MISSIONS[method].icon;
}

function methodName(method: AwakeMethod): string {
  if (method === 'backup') return 'Backup phrase';
  if (method === 'button') return 'Button';
  return MISSIONS[method].label;
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    textAlign: 'center',
  },
  tiles: {
    flexDirection: 'row',
    gap: spacing.md - spacing.xxs,
  },
  tile: {
    flex: 1,
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.sm,
    borderRadius: 26,
    backgroundColor: colors.surface,
    boxShadow: clayShadow('card', 'sm'),
  },
  tileValue: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 34,
    fontVariant: ['tabular-nums'],
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg + spacing.xxs,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    boxShadow: clayShadow('card'),
  },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  list: {
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: 26,
    backgroundColor: colors.surface,
    boxShadow: clayShadow('card', 'sm'),
  },
  rowText: {
    flex: 1,
    gap: spacing.xxs,
  },
});
