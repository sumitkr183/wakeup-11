import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { clayStyle, type ClayVariant } from '@/components/ui/clay-surface';
import { PressableScale } from '@/components/ui/pressable-scale';
import { colors, fonts, radius, spacing } from '@/constants/theme';

import { ChipGrid, GridCell, PersonChip } from './components';
import { firstName, playerName, umpireOf, type MatchWithPlayers, type NameLookup } from './match-helpers';
import {
  battersAvailable,
  bowlersAvailable,
  HOW_OUT,
  type EndReason,
  type Extra,
  type HowOut,
  type InningsState,
} from './scoring-engine';
import type { Scoring } from './use-scoring';

type Props = {
  scoring: Scoring;
  match: MatchWithPlayers;
  names: NameLookup;
  team: (side: 'A' | 'B') => string;
};

/**
 * The on-duty umpire's controls. The parent re-mounts it (via `key`) after
 * every stored event, so half-finished choices (wicket form, extras) reset.
 */
export function ScoringPad({ scoring, match, names, team }: Props) {
  const { state, inn, config } = scoring;
  const [error, setError] = useState<string | null>(null);
  if (!state || !inn || !config?.rosters) return null;

  const name = (id: string | null) => firstName(playerName(names, id));
  const record: Scoring['record'] = (event) => {
    const message = scoring.record(event);
    setError(message);
    return message;
  };
  const shared = { inn, name, record, error };

  if (inn.done) {
    if (inn.number === 1) {
      const next = umpireOf(match.players, inn.battingSide);
      return <BreakPanel {...shared} nextUmpire={next ? name(next.user_id) : 'the other umpire'} team={team} target={inn.runs + 1} overs={match.overs} />;
    }
    return (
      <Panel title="Match over" error={error ?? scoring.problem}>
        <AppText variant="caption" tone="muted">
          Check the scorecard, then save. Everyone gets the result.
        </AppText>
        <Button title="Save result & tell the team" icon="trophy" loading={scoring.saving || scoring.sending} onPress={() => void scoring.saveResult()} />
      </Panel>
    );
  }

  const battingRoster = config.rosters[inn.battingSide];
  const bowlingRoster = config.rosters[inn.bowlingSide];

  switch (inn.next.kind) {
    case 'setup':
      return <SetupPanel {...shared} batting={battingRoster} bowling={bowlingRoster} bowlingTeam={team(inn.bowlingSide)} />;
    case 'new_batter': {
      const options = battersAvailable(inn, battingRoster);
      return (
        <Panel title="Who comes in to bat?" error={error}>
          <AppText variant="caption" tone="muted">
            Takes the {inn.next.end === 'striker' ? 'striker' : 'non-striker'} end. Retired batters can come back.
          </AppText>
          <ChipGrid>
            {options.map((o) => (
              <GridCell key={o.id}>
                <PersonChip
                  name={name(o.id)}
                  detail={o.returning ? `back ${o.runs}*` : undefined}
                  onPress={() => record({ kind: 'new_batter', payload: { user_id: o.id } })}
                />
              </GridCell>
            ))}
          </ChipGrid>
        </Panel>
      );
    }
    case 'new_bowler': {
      const excluded = inn.next.exclude;
      return (
        <Panel title="Over done. Who bowls next?" error={error}>
          <AppText variant="caption" tone="muted">
            {excluded ? `${name(excluded)} can’t bowl two overs in a row.` : ''}
            {inn.alone ? '' : ' Batters have swapped ends.'}
          </AppText>
          <ChipGrid>
            {bowlersAvailable(inn, bowlingRoster).map((id) => (
              <GridCell key={id}>
                <PersonChip name={name(id)} onPress={() => record({ kind: 'new_bowler', payload: { user_id: id } })} />
              </GridCell>
            ))}
          </ChipGrid>
          {!inn.alone ? (
            <Button title="Swap strike" variant="ghost" icon="swap" onPress={() => record({ kind: 'swap_strike', payload: {} })} />
          ) : null}
        </Panel>
      );
    }
    case 'ball':
      return <BallPanel {...shared} />;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Panels
// ---------------------------------------------------------------------------

type Shared = {
  inn: InningsState;
  name: (id: string | null) => string;
  record: Scoring['record'];
  error: string | null;
};

function Panel({ title, error, children }: { title: string; error?: string | null; children: ReactNode }) {
  return (
    <Card style={styles.panel}>
      <AppText variant="heading" accessibilityLiveRegion="polite">
        {title}
      </AppText>
      {children}
      {error ? (
        <AppText variant="caption" tone="danger">
          {error}
        </AppText>
      ) : null}
    </Card>
  );
}

function SetupPanel({
  name,
  record,
  error,
  batting,
  bowling,
  bowlingTeam,
}: Shared & { batting: readonly string[]; bowling: readonly string[]; bowlingTeam: string }) {
  const [striker, setStriker] = useState<string | null>(null);
  const [nonStriker, setNonStriker] = useState<string | null>(null);
  const step = !striker ? 1 : !nonStriker ? 2 : 3;

  let hint: string;
  let options: readonly string[];
  let pick: (id: string) => void;
  if (step === 1) {
    hint = 'Who takes the first ball? (striker)';
    options = batting;
    pick = setStriker;
  } else if (step === 2) {
    hint = 'Who is at the other end? (non-striker)';
    options = batting.filter((id) => id !== striker);
    pick = setNonStriker;
  } else {
    hint = `Who bowls the first over? (${bowlingTeam})`;
    // A common player batting now can't also bowl.
    options = bowling.filter((id) => id !== striker && id !== nonStriker);
    pick = (bowler) => record({ kind: 'setup', payload: { striker, non_striker: nonStriker, bowler } });
  }

  return (
    <Panel title={`Start the innings · step ${step} of 3`} error={error}>
      <AppText variant="caption" tone="muted">
        {hint}
      </AppText>
      <ChipGrid>
        {options.map((id) => (
          <GridCell key={id}>
            <PersonChip name={name(id)} onPress={() => pick(id)} />
          </GridCell>
        ))}
      </ChipGrid>
      {step > 1 ? (
        <Button
          title="Back"
          variant="ghost"
          onPress={() => (step === 3 ? setNonStriker(null) : setStriker(null))}
        />
      ) : null}
    </Panel>
  );
}

const RUNS = [0, 1, 2, 3, 4, 6] as const;
const EXTRAS: { value: Extra; label: string }[] = [
  { value: 'wd', label: 'Wide +1' },
  { value: 'nb', label: 'No ball +1' },
  { value: 'b', label: 'Byes' },
];
const END_REASONS: { value: EndReason; label: string }[] = [
  { value: 'declared', label: 'Declared' },
  { value: 'rain', label: 'Rain' },
  { value: 'time', label: 'Out of time' },
];

/** Which dismissals the rules allow for this extra and batter. */
function allowedHows(extra: Extra | null, nonStriker: boolean): readonly HowOut[] {
  if (nonStriker || extra === 'nb' || extra === 'b') return ['Run out'];
  if (extra === 'wd') return ['Run out', 'Stumped', 'Hit wicket'];
  return HOW_OUT;
}

function runLabel(runs: number, extra: Extra | null) {
  if (extra === 'wd') return runs ? `Wd+${runs}` : 'Wd';
  if (extra === 'nb') return runs ? `Nb+${runs}` : 'Nb';
  if (extra === 'b') return `${runs}b`;
  return String(runs);
}

function BallPanel({ inn, name, record, error }: Shared) {
  const [mode, setMode] = useState<'pad' | 'wicket' | 'retire' | 'end'>('pad');
  const [extra, setExtra] = useState<Extra | null>(null);
  const [outId, setOutId] = useState<string>(inn.striker ?? '');
  const [how, setHow] = useState<HowOut>('Bowled');
  const [runOutRuns, setRunOutRuns] = useState(0);
  const striker = inn.striker;

  if (mode === 'wicket') {
    const atCrease = [inn.striker, inn.nonStriker].filter((id): id is string => !!id);
    const hows = allowedHows(extra, outId === inn.nonStriker);
    const chosenHow = hows.includes(how) ? how : hows[0];
    return (
      <Panel title="Wicket! Who is out, and how?" error={error}>
        {extra ? (
          <AppText variant="caption" tone="muted">
            Off a {extra === 'wd' ? 'wide' : extra === 'nb' ? 'no ball' : 'bye'}.
          </AppText>
        ) : null}
        <View style={styles.row}>
          {atCrease.map((id) => (
            <Key
              key={id}
              label={`${name(id)}${id === inn.striker ? ' (striker)' : ''}`}
              tone={outId === id ? 'pink' : 'inset'}
              small
              onPress={() => setOutId(id)}
            />
          ))}
        </View>
        <View style={styles.wrap}>
          {HOW_OUT.map((h) => (
            <Key
              key={h}
              label={h}
              small
              tone={chosenHow === h ? 'peach' : 'inset'}
              disabled={!hows.includes(h)}
              onPress={() => setHow(h)}
            />
          ))}
        </View>
        {chosenHow === 'Run out' ? (
          <>
            <AppText variant="caption" tone="muted">
              Runs completed before the run out
            </AppText>
            <View style={styles.row}>
              {[0, 1, 2, 3].map((r) => (
                <Key key={r} label={String(r)} small tone={runOutRuns === r ? 'peach' : 'inset'} onPress={() => setRunOutRuns(r)} />
              ))}
            </View>
          </>
        ) : null}
        <View style={styles.row}>
          <View style={styles.flex}>
            <Button title="Cancel" variant="secondary" onPress={() => setMode('pad')} />
          </View>
          <View style={styles.flex}>
            <Button
              title="Confirm out"
              variant="danger"
              onPress={() =>
                record({
                  kind: 'ball',
                  payload: {
                    runs: chosenHow === 'Run out' ? runOutRuns : 0,
                    extra,
                    wicket: { out_id: outId, how: chosenHow },
                  },
                })
              }
            />
          </View>
        </View>
      </Panel>
    );
  }

  if (mode === 'retire') {
    return (
      <Panel title="Who is retiring hurt?" error={error}>
        <AppText variant="caption" tone="muted">
          Not a wicket. They can come back later with their score kept.
        </AppText>
        <View style={styles.row}>
          {[inn.striker, inn.nonStriker]
            .filter((id): id is string => !!id)
            .map((id) => (
              <Key key={id} label={name(id)} small tone="card" onPress={() => record({ kind: 'retire', payload: { user_id: id } })} />
            ))}
        </View>
        <Button title="Cancel" variant="secondary" onPress={() => setMode('pad')} />
      </Panel>
    );
  }

  if (mode === 'end') {
    return (
      <Panel title="End this innings now?" error={error}>
        <AppText variant="caption" tone="muted">
          Use this if the batting side declares, it rains, or time runs out.
        </AppText>
        <View style={styles.row}>
          {END_REASONS.map((r) => (
            <Key key={r.value} label={r.label} small tone="pink" onPress={() => record({ kind: 'end_innings', payload: { reason: r.value } })} />
          ))}
        </View>
        <Button title="Keep playing" variant="secondary" onPress={() => setMode('pad')} />
      </Panel>
    );
  }

  return (
    <Panel
      title={inn.alone ? `Last man standing: ${name(striker)} bats alone` : `Tap what happened to ${name(striker)}`}
      error={error}>
      <View style={styles.row}>
        {EXTRAS.map((e) => (
          <Key
            key={e.value}
            label={e.label}
            small
            tone={extra === e.value ? 'lilac' : 'inset'}
            accessibilityState={{ selected: extra === e.value }}
            onPress={() => setExtra(extra === e.value ? null : e.value)}
          />
        ))}
      </View>
      <View style={styles.grid}>
        {RUNS.map((runs) => (
          <View key={runs} style={styles.cell}>
            <Key
              label={runLabel(runs, extra)}
              tone={extra ? 'lilac' : runs === 4 || runs === 6 ? 'peach' : 'card'}
              disabled={extra === 'b' && runs === 0}
              accessibilityLabel={extra ? `${runLabel(runs, extra)}` : `${runs} run${runs === 1 ? '' : 's'}`}
              onPress={() => record({ kind: 'ball', payload: { runs, extra } })}
            />
          </View>
        ))}
        <View style={[styles.cell, styles.wideCell]}>
          <Key
            label="Out"
            tone="danger"
            accessibilityLabel="Wicket"
            onPress={() => {
              setOutId(striker ?? '');
              setHow(extra ? 'Run out' : 'Bowled');
              setRunOutRuns(0);
              setMode('wicket');
            }}
          />
        </View>
      </View>
      <View style={styles.row}>
        <Key label="Swap strike" small tone="inset" disabled={inn.alone} onPress={() => record({ kind: 'swap_strike', payload: {} })} />
        <Key label="Retired hurt" small tone="inset" onPress={() => setMode('retire')} />
        <Key label="End innings…" small tone="inset" onPress={() => setMode('end')} />
      </View>
    </Panel>
  );
}

function BreakPanel({
  inn,
  record,
  error,
  nextUmpire,
  team,
  target,
  overs,
}: Shared & { nextUmpire: string; team: (side: 'A' | 'B') => string; target: number; overs: number }) {
  const reason =
    inn.endReason === 'all_out' ? 'All out' : inn.endReason === 'overs' ? 'Overs done' : 'Innings over';
  return (
    <Panel title="Innings break" error={error}>
      <Card variant="yellow" elevation="sm" style={styles.breakCard}>
        <AppText variant="heading">
          {team(inn.battingSide)} {inn.runs}/{inn.wickets} ({inn.oversText} ov) · {reason}
        </AppText>
        <AppText variant="label" tone="accent">
          {team(inn.bowlingSide)} need {target} to win from {overs * 6} balls
        </AppText>
      </Card>
      <AppText variant="caption" tone="muted">
        Umpires swap: {nextUmpire} ({team(inn.battingSide)}) scores the 2nd innings. Everyone gets a “Target {target}”
        notification.
      </AppText>
      <Button
        title="End innings & hand over"
        icon="arrowRight"
        onPress={() => record({ kind: 'end_innings', payload: { reason: inn.endReason ?? 'overs' } })}
      />
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

type KeyTone = ClayVariant | 'danger';

function Key({
  label,
  tone,
  onPress,
  disabled,
  small = false,
  accessibilityLabel,
  accessibilityState,
}: {
  label: string;
  tone: KeyTone;
  onPress: () => void;
  disabled?: boolean;
  small?: boolean;
  accessibilityLabel?: string;
  accessibilityState?: { selected?: boolean };
}) {
  const surface = tone === 'danger' ? [clayStyle('pink', 'sm'), styles.danger] : clayStyle(tone, 'sm');
  const color = tone === 'danger' ? '#FFFFFF' : tone === 'peach' ? colors.onAccent : colors.text;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled, ...accessibilityState }}
      disabled={disabled}
      onPress={onPress}
      style={[small ? styles.keySmall : styles.key, surface, disabled && styles.disabled]}>
      <AppText style={[small ? styles.keySmallText : styles.keyText, { color }]} numberOfLines={1} adjustsFontSizeToFit>
        {label}
      </AppText>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  panel: { gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -spacing.xs },
  cell: { width: '25%', padding: spacing.xs },
  wideCell: { width: '50%' },
  key: { height: 64, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  keyText: { fontFamily: fonts.display, fontSize: 24 },
  keySmall: {
    flexGrow: 1,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keySmallText: { fontFamily: fonts.bold, fontSize: 14 },
  danger: { backgroundColor: '#E8506E' },
  disabled: { opacity: 0.4 },
  breakCard: { gap: spacing.xs, padding: spacing.md },
});
