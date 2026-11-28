import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { spacing } from '@/constants/theme';
import { useMatchToss, useTossChoice } from '@/features/cricket/api';
import { Coin, useCoinFlip, type CoinFace } from '@/features/cricket/coin';
import { Note, ScreenTitle, VersusHeader } from '@/features/cricket/components';
import { captainName, otherSide, umpireOf } from '@/features/cricket/match-helpers';
import { MatchLoader, type MatchContext } from '@/features/cricket/match-screen';
import { openMatchStep, replaceMatchStep } from '@/features/cricket/navigation';
import { getErrorMessage } from '@/lib/errors';
import { formatTime } from '@/lib/format';

const CALLS = [
  { value: 'heads', label: 'Heads' },
  { value: 'tails', label: 'Tails' },
] as const;

export default function TossRoute() {
  return <MatchLoader>{(ctx) => <Toss {...ctx} />}</MatchLoader>;
}

function Toss({ match, names, role, team, refresh, refreshing }: MatchContext) {
  const toss = useMatchToss();
  const choice = useTossChoice();
  const [call, setCall] = useState<CoinFace>('tails');
  const coin = useCoinFlip(async () => {
    const [result] = await toss.mutateAsync({ p_match_id: match.id, p_call: call });
    return result;
  });

  const winner = coin.flipping ? null : match.toss_winner_side;
  const batsFirst = match.batting_first_side;
  const captainB = captainName(match.players, names, 'B');
  const umpiresSet = !!umpireOf(match.players, 'A') && !!umpireOf(match.players, 'B');
  const canCall = role.isAdmin;
  const canChoose = winner !== null && ((role.isCaptain && role.side === winner) || role.isAdmin);
  const phase = batsFirst ? 'done' : winner ? 'choose' : 'call';
  const chose = winner && batsFirst ? (winner === batsFirst ? 'bat' : 'bowl') : null;

  const headline = coin.flipping
    ? 'In the air…'
    : phase === 'call'
      ? 'Ready to flip'
      : phase === 'choose'
        ? `${coin.landed ? `${coin.landed === 'heads' ? 'Heads (emblem)' : 'Tails (₹10)'}! ` : ''}${team(winner!)} win`
        : `${team(winner!)} chose to ${chose}`;
  const subline = coin.flipping
    ? `${captainB} called ${call}`
    : phase === 'call'
      ? `${captainB} calls, the admin flips. The coin is flipped on the server, so it’s fair.`
      : phase === 'choose'
        ? `${team(winner!)} pick bat or bowl.`
        : `${team(batsFirst!)} bat first. Everyone has been told.`;

  let footer = null;
  if (phase === 'call' && canCall && umpiresSet) {
    footer = (
      <Button title={coin.flipping ? 'Flipping…' : 'Flip the coin'} disabled={coin.flipping} onPress={() => void coin.flip()} />
    );
  } else if (phase === 'choose' && canChoose) {
    footer = (
      <View style={styles.choices}>
        {(['bat', 'bowl'] as const).map((option) => (
          <View key={option} style={styles.flex}>
            <Button
              title={option === 'bat' ? 'Bat first' : 'Bowl first'}
              variant={option === 'bat' ? 'primary' : 'secondary'}
              loading={choice.isPending && choice.variables?.p_choice === option}
              disabled={choice.isPending}
              onPress={() =>
                choice.mutate(
                  { p_match_id: match.id, p_choice: option },
                  { onSuccess: () => replaceMatchStep(match.id, 'score') },
                )
              }
            />
          </View>
        ))}
      </View>
    );
  } else if (phase === 'done') {
    footer = <Button title="Open the score" icon="arrowRight" onPress={() => openMatchStep(match.id, 'score')} />;
  }

  const error = coin.error ?? choice.error;

  return (
    <Screen edges={['bottom']} onRefresh={refresh} refreshing={refreshing} footer={footer}>
      <ScreenTitle title="Toss" subtitle={`${match.name} · ${formatTime(new Date(match.starts_at))}`} />
      <VersusHeader
        left={team('A')}
        right={team('B')}
        leftDetail={`Capt. ${captainName(match.players, names, 'A')}`}
        rightDetail={`Capt. ${captainB} · calls`}
        highlight={winner}
      />

      <Coin face={coin.flipping ? null : coin.landed} flipping={coin.flipping} />

      <View style={styles.text} accessibilityLiveRegion="polite">
        <AppText variant="title" style={styles.center}>
          {headline}
        </AppText>
        <AppText tone="muted" style={styles.center}>
          {subline}
        </AppText>
      </View>

      {phase === 'call' && canCall && umpiresSet ? (
        <View style={styles.call}>
          <AppText variant="overline" tone="muted" style={styles.center}>
            {`${captainB}’s call`}
          </AppText>
          <SegmentedControl options={CALLS} value={call} onChange={setCall} />
        </View>
      ) : null}
      {phase === 'call' && !umpiresSet ? (
        <Note icon="clock">The admin needs to appoint the umpires before the toss.</Note>
      ) : null}
      {phase === 'call' && umpiresSet && !canCall ? <Note icon="clock">Waiting for the admin to flip. {captainB} calls.</Note> : null}
      {phase === 'choose' && !canChoose ? (
        <Note icon="clock">
          Waiting for {captainName(match.players, names, winner!)} to choose. {team(otherSide(winner!))} do the other.
        </Note>
      ) : null}
      {error ? (
        <AppText tone="danger" style={styles.center}>
          {getErrorMessage(error)}
        </AppText>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  text: { gap: spacing.xs },
  call: { gap: spacing.sm },
  choices: { flexDirection: 'row', gap: spacing.md },
});
