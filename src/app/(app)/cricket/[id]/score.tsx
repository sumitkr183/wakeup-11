import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ClaySurface } from '@/components/ui/clay-surface';
import { Icon } from '@/components/ui/icon';
import { Screen } from '@/components/ui/screen';
import { InlineError, InlineLoading } from '@/components/ui/status-view';
import { colors, fonts, radius, spacing } from '@/constants/theme';
import { Note, OverBalls, ScreenTitle } from '@/features/cricket/components';
import { firstName, playerName } from '@/features/cricket/match-helpers';
import { MatchLoader, type MatchContext } from '@/features/cricket/match-screen';
import { ScoringPad } from '@/features/cricket/scoring-pad';
import { bowlerOvers, resultText, topBatters, type InningsState } from '@/features/cricket/scoring-engine';
import { useScoring } from '@/features/cricket/use-scoring';
import { usePullRefresh } from '@/lib/use-pull-refresh';

export default function ScoreRoute() {
  return <MatchLoader>{(ctx) => <Score {...ctx} />}</MatchLoader>;
}

/** Live score for everyone; the umpire on duty also gets the scoring pad. */
function Score({ match, names, role, profile, team, refresh }: MatchContext) {
  const scoring = useScoring(match, profile.id, team);
  // Only a pull shows the spinner: every ball refetches in the background, and that should be invisible.
  const pull = usePullRefresh(() => {
    refresh();
    return scoring.server.refetch();
  });
  const { server: events, config, state, inn, onDuty, iAmOnDuty } = scoring;
  const name = (id: string | null) => firstName(playerName(names, id));

  if (!config) {
    return (
      <Screen edges={['bottom']}>
        <ScreenTitle title={match.name} subtitle="Not started" />
        <Note icon="clock">The score appears once the toss is done and the team batting first is chosen.</Note>
      </Screen>
    );
  }

  const lastKey = state?.lastEvent ? `${state.lastEvent.innings}:${state.lastEvent.seq}` : 'none';
  const showUndo = scoring.canUndo && match.status !== 'finished';

  return (
    <Screen
      edges={['bottom']}
      footer={
        showUndo ? (
          <Button
            title={iAmOnDuty ? 'Undo last step' : 'Undo end of innings'}
            variant="secondary"
            icon="undo"
            loading={scoring.undoing}
            onPress={() => void scoring.undo()}
          />
        ) : undefined
      }
      onRefresh={pull.onRefresh}
      refreshing={pull.refreshing}>
      <ScreenTitle
        title={match.name}
        subtitle={
          match.status === 'finished'
            ? 'Result'
            : onDuty
              ? `Umpire ${name(onDuty.user_id)} · on duty · innings ${inn?.number ?? 1}`
              : 'Live'
        }
      />

      {events.isPending ? (
        <InlineLoading />
      ) : events.isError ? (
        <InlineError error={events.error} onRetry={() => void events.refetch()} />
      ) : state && inn ? (
        <>
          {state.result || match.status === 'finished' ? (
            <Card variant="mint" style={styles.center}>
              <AppText variant="title" style={styles.centerText}>
                {match.result_text ?? (state.result ? resultText(state.result, team) : 'Match over')}
              </AppText>
              <AppText variant="label" style={styles.centerText}>
                {state.innings.map((i) => `${team(i.battingSide)} ${i.runs}/${i.wickets} (${i.oversText})`).join(' · ')}
              </AppText>
            </Card>
          ) : null}

          <ClaySurface variant="sky" rounded={radius.xl} style={styles.board}>
            <View style={styles.scoreRow}>
              <AppText variant="heading" style={styles.flex} numberOfLines={1}>
                {team(inn.battingSide)} batting
              </AppText>
              <AppText style={styles.bigScore}>
                {inn.runs}/{inn.wickets}
              </AppText>
              <AppText variant="label">({inn.oversText} ov)</AppText>
            </View>
            {inn.alone && inn.striker ? (
              <CreaseRow label={name(inn.striker)} tag="batting alone" innings={inn} id={inn.striker} on />
            ) : (
              <>
                <CreaseRow label={inn.striker ? name(inn.striker) : 'Striker: not in yet'} tag="on strike" innings={inn} id={inn.striker} on />
                <CreaseRow label={inn.nonStriker ? name(inn.nonStriker) : 'Non-striker: not in yet'} tag="non-striker" innings={inn} id={inn.nonStriker} />
              </>
            )}
            {state.chase && inn.number === 2 && inn.next.kind !== 'setup' ? (
              <View style={styles.chase}>
                <AppText variant="label">
                  Need {state.chase.need} off {state.chase.ballsLeft} ball{state.chase.ballsLeft === 1 ? '' : 's'}
                  {state.chase.requiredRate !== null ? ` · RRR ${state.chase.requiredRate.toFixed(1)}` : ''}
                </AppText>
              </View>
            ) : null}
            <View style={styles.overRow}>
              <AppText variant="caption" style={styles.bold}>
                Bowler {inn.bowler ? name(inn.bowler) : '—'}
              </AppText>
              <View style={styles.flex} />
              <OverBalls balls={inn.thisOver} />
            </View>
          </ClaySurface>

          {(scoring.waiting > 0 && scoring.offline) || scoring.problem ? (
            <SyncLine waiting={scoring.waiting} problem={scoring.problem} onRetry={() => void scoring.flush()} />
          ) : null}

          {iAmOnDuty ? <ScoringPad key={lastKey} scoring={scoring} match={match} names={names} team={team} /> : null}

          {!iAmOnDuty && state.target && !state.result && (inn.number === 1 ? inn.done : inn.next.kind === 'setup') ? (
            <Card variant="yellow">
              <AppText variant="heading">Innings break</AppText>
              <AppText variant="label">
                {team(state.innings[0].battingSide)} {state.innings[0].runs}/{state.innings[0].wickets} (
                {state.innings[0].oversText} ov)
              </AppText>
              <AppText variant="label" tone="accent">
                {team(state.innings[0].bowlingSide)} need {state.target} to win from {match.overs * 6} balls
              </AppText>
              <AppText variant="caption" tone="muted">
                Top: {topBatters(state.innings[0], 2).map((b) => `${name(b.id)} ${b.runs}${b.out ? '' : '*'} (${b.balls})`).join(' · ') || 'no runs'}
              </AppText>
            </Card>
          ) : null}

          {state.innings.map((innings) =>
            innings.batters.length > 0 ? (
              <Scorecard
                key={innings.number}
                innings={innings}
                title={team(innings.battingSide)}
                name={name}
                roster={config.rosters?.[innings.battingSide] ?? []}
              />
            ) : null,
          )}

          {role.isUmpire && !iAmOnDuty && match.status !== 'finished' ? (
            <Note>
              {inn.number === 1
                ? 'You’re the other umpire. You take over scoring at the innings break.'
                : 'Your innings is done. The other umpire scores the chase.'}
            </Note>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

/** "3 balls waiting to send" while offline, or why balls were dropped. */
function SyncLine({ waiting, problem, onRetry }: { waiting: number; problem: string | null; onRetry: () => void }) {
  return (
    <View style={styles.sync}>
      <Icon name={problem ? 'warning' : 'cloudOff'} size={16} color={problem ? colors.danger : colors.textMuted} />
      <AppText variant="caption" tone={problem ? 'danger' : 'muted'} style={styles.flex}>
        {problem ?? `${waiting} ball${waiting === 1 ? '' : 's'} waiting to send`}
      </AppText>
      {/* No spinner while it retries every few seconds: a flickering loader reads as broken. */}
      {waiting > 0 ? <Button title="Retry" variant="ghost" onPress={onRetry} /> : null}
    </View>
  );
}

function CreaseRow({ label, tag, innings, id, on = false }: { label: string; tag: string; innings: InningsState; id: string | null; on?: boolean }) {
  const line = id ? innings.batters.find((b) => b.id === id) : null;
  return (
    <View style={[styles.crease, { backgroundColor: on && id ? '#FFE2C4' : '#D8EDFF' }]}>
      <View style={[styles.dot, { backgroundColor: on && id ? '#E8913F' : '#8FB6DA' }]} />
      <AppText variant="label" style={styles.flex} numberOfLines={1}>
        {label}
      </AppText>
      {id ? (
        <AppText variant="caption" style={styles.bold}>
          {tag}
        </AppText>
      ) : null}
      <AppText variant="label" style={styles.fig}>
        {line ? `${line.runs} (${line.balls})` : ''}
      </AppText>
    </View>
  );
}

function Scorecard({
  innings,
  title,
  name,
  roster,
}: {
  innings: InningsState;
  title: string;
  name: (id: string) => string;
  /** The batting side's players (the common player included). */
  roster: readonly string[];
}) {
  const batted = new Set(innings.batters.map((b) => b.id));
  const notBatted = roster.filter((id) => !batted.has(id));
  return (
    <Card style={styles.card}>
      <View style={styles.scoreRow}>
        <AppText variant="heading" style={styles.flex}>
          {title}
        </AppText>
        <AppText variant="label">
          {innings.runs}/{innings.wickets} ({innings.oversText})
        </AppText>
      </View>
      {innings.batters.map((b) => (
        <View key={b.id} style={styles.line}>
          <AppText variant="label" style={styles.flex} numberOfLines={1}>
            {name(b.id)}
          </AppText>
          <AppText
            variant="caption"
            tone={b.out ? 'danger' : 'muted'}
            style={[styles.how, b.out && styles.howOut]}
            numberOfLines={1}>
            {b.out ? b.out.how : b.retired ? 'retired hurt' : 'not out'}
          </AppText>
          <AppText variant="label" style={styles.fig}>
            {b.runs}
            {b.out ? '' : '*'} ({b.balls})
          </AppText>
        </View>
      ))}
      {notBatted.length > 0 ? (
        <AppText variant="caption" tone="muted">
          <AppText variant="caption" tone="muted" style={styles.bold}>
            Yet to bat:{' '}
          </AppText>
          {notBatted.map(name).join(', ')}
        </AppText>
      ) : null}
      <AppText variant="caption" tone="muted">
        Extras {innings.extras.total} (wd {innings.extras.wides}, nb {innings.extras.noBalls}, b {innings.extras.byes})
      </AppText>
      {innings.bowlers.length > 0 ? (
        <View style={[styles.line, styles.bowlingHead]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <AppText variant="caption" tone="muted" style={[styles.flex, styles.bold]}>
            Bowling
          </AppText>
          {['O', 'M', 'R', 'W'].map((h) => (
            <AppText key={h} variant="caption" tone="muted" style={[styles.stat, styles.bold]}>
              {h}
            </AppText>
          ))}
        </View>
      ) : null}
      {innings.bowlers.map((b) => (
        <View
          key={b.id}
          style={styles.line}
          accessible
          accessibilityLabel={`${name(b.id)}: ${bowlerOvers(b.balls)} overs, ${b.maidens} maidens, ${b.runs} runs, ${b.wickets} wickets`}>
          <AppText variant="label" style={styles.flex} numberOfLines={1}>
            {name(b.id)}
          </AppText>
          {[bowlerOvers(b.balls), b.maidens, b.runs, b.wickets].map((value, i) => (
            <AppText key={i} variant="label" style={styles.stat}>
              {value}
            </AppText>
          ))}
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontFamily: fonts.bold },
  center: { alignItems: 'center' },
  centerText: { textAlign: 'center' },
  board: { padding: spacing.lg, gap: spacing.sm },
  scoreRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  bigScore: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36, color: colors.text },
  crease: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  fig: { minWidth: 64, textAlign: 'right' },
  chase: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.sm, backgroundColor: '#FFF3CF' },
  overRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  card: { gap: spacing.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  how: { maxWidth: 110 },
  howOut: { fontSize: 12, fontFamily: fonts.bold, textTransform: 'lowercase' },
  bowlingHead: { marginTop: spacing.xs },
  stat: { width: 34, textAlign: 'right', fontVariant: ['tabular-nums'] },
  sync: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
  },
});
