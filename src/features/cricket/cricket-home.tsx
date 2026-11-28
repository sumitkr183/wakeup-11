import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/appear';
import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { ClaySurface } from '@/components/ui/clay-surface';
import { EmptyState } from '@/components/ui/empty-state';
import { Icon } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Screen } from '@/components/ui/screen';
import { InlineError, InlineLoading } from '@/components/ui/status-view';
import { clay, clayShadow, colors, fonts, radius, spacing } from '@/constants/theme';
import type { Profile } from '@/features/auth/session-provider';
import { useTeam } from '@/features/team/api';
import { formatDay, formatTime } from '@/lib/format';
import { usePullRefresh } from '@/lib/use-pull-refresh';

import { useCricketMatches, useMatchEvents, useMemberNames } from './api';
import { OverBalls } from './components';
import {
  candidateIds,
  captainName,
  engineConfig,
  firstName,
  matchStep,
  playerName,
  readSummary,
  seasonTally,
  setupLine,
  sideName,
  summaryScore,
  type MatchWithPlayers,
  withGuestNames,
  type NameLookup,
} from './match-helpers';
import { openMatchStep } from './navigation';
import { replay } from './scoring-engine';

/**
 * The Cricket tab: the live match, matches being set up, and
 * results with the season tally. Everyone sees it; only the admin can create.
 */
export function CricketHome({ profile }: { profile: Profile }) {
  const isAdmin = profile.role === 'admin';
  const team = useTeam(profile.team_id);
  const matches = useCricketMatches(profile.team_id);
  const { names, members } = useMemberNames(profile.team_id);
  const pull = usePullRefresh(() => Promise.all([matches.refetch(), members.refetch()]));
  const memberIds = (members.data ?? []).map((member) => member.id);

  const all = matches.data ?? [];
  const live = all.filter((m) => m.status === 'live' || m.status === 'break');
  const settingUp = all.filter((m) => m.status === 'picking' || m.status === 'ready');
  const results = all.filter((m) => m.status === 'finished');
  const tally = seasonTally(results, names);

  const open = (match: MatchWithPlayers) => openMatchStep(match.id, matchStep(match, match.players, isAdmin));

  return (
    <Screen edges={['top']} onRefresh={pull.onRefresh} refreshing={pull.refreshing}>
      <View style={styles.column}>
        <Appear index={0} style={styles.header}>
          <AppText variant="largeTitle" accessibilityRole="header" numberOfLines={1} style={styles.flex}>
            {team.data?.name ?? 'Cricket'}
          </AppText>
          {isAdmin ? (
            <PressableScale
              accessibilityRole="button"
              onPress={() => router.push('/cricket/new')}
              style={styles.newButton}>
              <Icon name="plus" size={18} color={colors.onAccent} />
              <AppText variant="label" style={styles.onPeach}>
                New match
              </AppText>
            </PressableScale>
          ) : null}
        </Appear>

        {matches.isPending ? (
          <InlineLoading />
        ) : matches.isError ? (
          <InlineError error={matches.error} onRetry={() => void matches.refetch()} />
        ) : all.length === 0 ? (
          <Appear index={1}>
            <EmptyState
              icon="trophy"
              title="No matches yet"
              message={
                isAdmin
                  ? 'Create a match, appoint two captains, and they pick the teams.'
                  : 'When your admin sets up a match, it shows here.'
              }
              action={
                isAdmin ? <Button title="Create a match" icon="plus" onPress={() => router.push('/cricket/new')} /> : null
              }
            />
          </Appear>
        ) : (
          <>
            {live.map((match, index) => (
              <Appear key={match.id} index={1 + index}>
                <LiveMatchCard match={match} names={names} onPress={() => open(match)} />
              </Appear>
            ))}

            {settingUp.length > 0 ? (
              <Appear index={2} style={styles.list}>
                <AppText variant="overline" tone="muted" style={styles.overline} accessibilityRole="header">
                  Getting ready
                </AppText>
                {settingUp.map((match) => (
                  <SetupRow
                    key={match.id}
                    match={match}
                    line={setupLine(match, match.players, withGuestNames(names, match), candidateIds(memberIds, match))}
                    onPress={() => open(match)}
                  />
                ))}
              </Appear>
            ) : null}

            {live.length === 0 && settingUp.length === 0 ? (
              <Appear index={1}>
                <NextMatchCard isAdmin={isAdmin} />
              </Appear>
            ) : null}

            {results.length > 0 ? (
              <Appear index={2}>
                <SeasonCard results={results} tally={tally} />
              </Appear>
            ) : null}

            {results.length > 0 ? (
              <Appear index={3} style={styles.list}>
                <AppText variant="overline" tone="muted" style={styles.overline} accessibilityRole="header">
                  Results
                </AppText>
                {results.map((match) => (
                  <ResultRow key={match.id} match={match} names={withGuestNames(names, match)} onPress={() => open(match)} />
                ))}
              </Appear>
            ) : null}
          </>
        )}
      </View>
    </Screen>
  );
}

/** The match being played: score, this over, run rate, who's in. */
function LiveMatchCard({ match, names: teamNames, onPress }: { match: MatchWithPlayers; names: NameLookup; onPress: () => void }) {
  const names = withGuestNames(teamNames, match);
  const events = useMatchEvents(match.id);
  const config = engineConfig(match, match.players);
  const state = config && events.data ? replay(events.data, config) : null;
  const team = (side: 'A' | 'B') => sideName(match.players, names, side);

  let body;
  if (!state) {
    body = <InlineLoading />;
  } else {
    const inn = state.current;
    const first = state.innings[0];
    const isBreak = match.status === 'break' || (inn.number === 2 && inn.next.kind === 'setup');
    const striker = inn.striker ? inn.batters.find((b) => b.id === inn.striker) : null;
    const facts = [
      match.toss_winner_side && match.batting_first_side
        ? `${captainName(match.players, names, match.toss_winner_side)} won the toss and chose to ${
            match.toss_winner_side === match.batting_first_side ? 'bat' : 'bowl'
          }`
        : null,
      striker ? `${firstName(playerName(names, striker.id))} ${striker.runs}*` : null,
      inn.bowler ? `${firstName(playerName(names, inn.bowler))} bowling` : null,
    ].filter(Boolean);

    body = (
      <>
        <View style={styles.liveTeams}>
          <View style={styles.liveTeamRow}>
            <AppText variant="heading" style={styles.flex} numberOfLines={1}>
              {team(inn.battingSide)} <AppText variant="caption" style={styles.bold}>batting</AppText>
            </AppText>
            <AppText style={styles.liveScore}>
              {inn.runs}/{inn.wickets}
            </AppText>
            <AppText variant="label">({inn.oversText})</AppText>
          </View>
          <View style={styles.liveTeamRow}>
            <AppText variant="label" style={styles.flex} numberOfLines={1}>
              {team(inn.bowlingSide)}
            </AppText>
            <AppText variant="label">
              {inn.number === 2 ? `${first.runs}/${first.wickets} (${first.oversText})` : 'Yet to bat'}
            </AppText>
          </View>
        </View>

        {isBreak && state.target ? (
          <View style={styles.chaseWell}>
            <AppText variant="label">
              Innings break · {team(inn.number === 2 ? inn.battingSide : inn.bowlingSide)} need {state.target} from{' '}
              {match.overs * 6} balls
            </AppText>
          </View>
        ) : state.chase ? (
          <View style={styles.chaseWell}>
            <AppText variant="label">
              Need {state.chase.need} off {state.chase.ballsLeft} ball{state.chase.ballsLeft === 1 ? '' : 's'}
              {state.chase.requiredRate !== null ? ` · RRR ${state.chase.requiredRate.toFixed(1)}` : ''}
            </AppText>
          </View>
        ) : null}

        <View style={styles.overRow}>
          <AppText variant="caption" style={styles.bold}>
            This over
          </AppText>
          <View style={styles.flex}>
            <OverBalls balls={inn.thisOver} />
          </View>
          <AppText variant="caption" style={styles.bold}>
            RR {inn.runRate.toFixed(1)}
          </AppText>
        </View>
        {facts.length > 0 ? (
          <AppText variant="caption" style={styles.bold}>
            {facts.join(' · ')}
          </AppText>
        ) : null}
      </>
    );
  }

  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={`Live: ${match.name}. Open the score`} onPress={onPress}>
      <ClaySurface variant="sky" rounded={radius.xl} style={styles.liveCard}>
        <View style={styles.liveTop}>
          <PulseDot color="#C2304F" />
          <AppText variant="overline" style={[styles.flex, styles.onClay]} numberOfLines={1}>
            {match.status === 'break' ? 'Innings break' : 'Live'} · {match.name}
          </AppText>
          <AppText variant="caption" style={styles.bold}>
            {match.overs} ov
          </AppText>
        </View>
        {events.isError ? <InlineError error={events.error} onRetry={() => void events.refetch()} /> : body}
      </ClaySurface>
    </PressableScale>
  );
}

/** Shown when nothing is live or being set up, so the tab always says what's next. */
function NextMatchCard({ isAdmin }: { isAdmin: boolean }) {
  const content = (
    <ClaySurface variant="yellow" rounded={radius.xl} style={styles.nextCard}>
      <View style={styles.nextIcon}>
        <Icon name="cricket" size={26} color={colors.onClay} />
      </View>
      <View style={styles.flex}>
        <AppText variant="heading" style={styles.onClay}>
          No match lined up
        </AppText>
        <AppText variant="caption" style={[styles.onClay, styles.bold]}>
          {isAdmin ? 'Set up the next one and pick two captains.' : 'When your admin sets one up, it shows here.'}
        </AppText>
      </View>
      {isAdmin ? <Icon name="chevronRight" size={20} color={colors.onClay} /> : null}
    </ClaySurface>
  );
  if (!isAdmin) return content;
  return (
    <PressableScale accessibilityRole="button" onPress={() => router.push('/cricket/new')}>
      {content}
    </PressableScale>
  );
}

/** Last 30 days at a glance (older results are purged): matches, runs, best total, and wins per captain. */
function SeasonCard({ results, tally }: { results: readonly MatchWithPlayers[]; tally: { name: string; wins: number }[] }) {
  const innings = results.flatMap((match) => readSummary(match)?.innings ?? []);
  const totalRuns = innings.reduce((sum, i) => sum + i.runs, 0);
  const best = innings.reduce<{ runs: number; wickets: number } | null>(
    (top, i) => (!top || i.runs > top.runs ? i : top),
    null,
  );
  const stats = [
    { label: results.length === 1 ? 'Match' : 'Matches', value: String(results.length), variant: 'sky' as const },
    { label: 'Runs', value: String(totalRuns), variant: 'mint' as const },
    { label: 'Best total', value: best ? `${best.runs}/${best.wickets}` : '–', variant: 'pink' as const },
  ];
  const topWins = tally[0]?.wins ?? 0;

  return (
    <View style={styles.list}>
      <AppText variant="overline" tone="muted" style={styles.overline} accessibilityRole="header">
        Last 30 days
      </AppText>
      <View style={styles.stats}>
        {stats.map((stat) => (
          <ClaySurface key={stat.label} variant={stat.variant} elevation="sm" style={styles.stat}>
            <AppText style={styles.statNumber} numberOfLines={1} adjustsFontSizeToFit>
              {stat.value}
            </AppText>
            <AppText style={styles.statLabel} numberOfLines={1}>
              {stat.label}
            </AppText>
          </ClaySurface>
        ))}
      </View>
      {tally.length > 0 ? (
        <ClaySurface elevation="sm" rounded={radius.lg} style={styles.board}>
          <View style={styles.boardTitle}>
            <Icon name="trophy" size={18} color={colors.accent} />
            <AppText variant="label" style={styles.bold}>
              Wins by captain
            </AppText>
          </View>
          {tally.slice(0, 5).map((entry, index) => (
            <View key={entry.name} style={styles.boardRow}>
              <AppText variant="label" tone="muted" style={styles.rank}>
                {index + 1}
              </AppText>
              <AppText variant="label" style={styles.boardName} numberOfLines={1}>
                {entry.name}
              </AppText>
              <View style={styles.boardTrack}>
                <View
                  style={[
                    styles.boardFill,
                    { width: `${(entry.wins / topWins) * 100}%`, backgroundColor: index === 0 ? clay.peach : clay.lilac },
                  ]}
                />
              </View>
              <AppText variant="label" style={[styles.bold, styles.boardWins]}>
                {entry.wins}
              </AppText>
            </View>
          ))}
        </ClaySurface>
      ) : null}
    </View>
  );
}

function DateTile({ date }: { date: Date }) {
  return (
    <View style={styles.dateTile}>
      <AppText style={styles.dow}>{date.toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase()}</AppText>
      <AppText style={styles.dateNumber}>{date.getDate()}</AppText>
    </View>
  );
}

function SetupRow({ match, line, onPress }: { match: MatchWithPlayers; line: string; onPress: () => void }) {
  const startsAt = new Date(match.starts_at);
  return (
    <PressableScale accessibilityRole="button" onPress={onPress} style={styles.row}>
      <DateTile date={startsAt} />
      <View style={styles.flex}>
        <AppText variant="heading" numberOfLines={1}>
          {match.name}
        </AppText>
        <AppText variant="caption" tone="muted" numberOfLines={1}>
          {formatDay(startsAt)} · {formatTime(startsAt)} · {match.overs} ov
        </AppText>
        <AppText variant="caption" tone="accent" style={styles.bold} numberOfLines={1}>
          {line}
        </AppText>
      </View>
      <Icon name="chevronRight" size={18} color={colors.textMuted} />
    </PressableScale>
  );
}

function ResultRow({ match, names, onPress }: { match: MatchWithPlayers; names: NameLookup; onPress: () => void }) {
  const summary = readSummary(match);
  const order = summary?.innings.map((i) => i.side) ?? ['A', 'B'];
  const scores = order.map((side) => summaryScore(summary, side)).filter(Boolean);
  const startsAt = new Date(match.starts_at);
  const tint = match.winner_side === 'B' ? clay.sky : match.winner_side === 'A' ? clay.peach : clay.lilac;
  return (
    <PressableScale accessibilityRole="button" onPress={onPress} style={styles.row}>
      <View style={[styles.resultTint, { backgroundColor: tint }]}>
        <DateTile date={startsAt} />
      </View>
      <View style={styles.flex}>
        <AppText variant="heading" numberOfLines={2}>
          {match.result_text ?? 'Result saved'}
        </AppText>
        <AppText variant="caption" tone="muted" numberOfLines={1}>
          {match.name} · {sideName(match.players, names, 'A')} v {sideName(match.players, names, 'B')}
        </AppText>
      </View>
      {scores.length > 0 ? (
        <AppText variant="caption" style={[styles.bold, styles.scores]}>
          {scores.join('\n')}
        </AppText>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  column: { gap: spacing.lg },
  flex: { flex: 1 },
  bold: { fontFamily: fonts.bold },
  onPeach: { color: colors.onAccent },
  onClay: { color: colors.onClay },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  newButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 44,
    paddingHorizontal: spacing.md + spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: clay.peach,
    boxShadow: clayShadow('peach', 'sm'),
  },
  list: { gap: spacing.md },
  overline: { paddingHorizontal: spacing.xs + spacing.xxs },
  nextCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  nextIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  stats: { flexDirection: 'row', gap: spacing.md },
  stat: { flex: 1, gap: spacing.xxs, paddingVertical: spacing.md, paddingHorizontal: spacing.md },
  statNumber: { fontFamily: fonts.display, fontSize: 26, lineHeight: 32, color: colors.onClay },
  statLabel: { fontFamily: fonts.bold, fontSize: 13, color: colors.onClay },
  board: { padding: spacing.lg, gap: spacing.sm },
  boardTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xs },
  boardRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rank: { width: 16, textAlign: 'center' },
  boardName: { width: 84 },
  boardTrack: { flex: 1, height: 10, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  boardFill: { height: '100%', borderRadius: radius.pill },
  boardWins: { minWidth: 20, textAlign: 'right' },
  liveCard: { padding: spacing.lg + spacing.xs, gap: spacing.md },
  liveTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  liveTeams: { gap: spacing.xs },
  liveTeamRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  liveScore: { fontFamily: fonts.display, fontSize: 32, lineHeight: 38, color: colors.text },
  chaseWell: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: '#FFF3CF',
  },
  overRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: clay.card,
    boxShadow: clayShadow('card', 'sm'),
  },
  dateTile: {
    width: 48,
    height: 52,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  resultTint: { borderRadius: radius.sm + 4, padding: 3 },
  dow: { fontFamily: fonts.bold, fontSize: 11, color: colors.textMuted, letterSpacing: 1 },
  dateNumber: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24, color: colors.text },
  scores: { textAlign: 'right' },
});
