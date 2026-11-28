import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { spacing } from '@/constants/theme';
import { useFirstPickToss } from '@/features/cricket/api';
import { Coin, useCoinFlip, type CoinFace } from '@/features/cricket/coin';
import { Note, ScreenTitle, VersusHeader } from '@/features/cricket/components';
import { captainName } from '@/features/cricket/match-helpers';
import { DeleteMatchButton, MatchLoader, type MatchContext } from '@/features/cricket/match-screen';
import { replaceMatchStep } from '@/features/cricket/navigation';
import { getErrorMessage } from '@/lib/errors';

const CALLS = [
  { value: 'heads', label: 'Heads (emblem)' },
  { value: 'tails', label: 'Tails (₹10)' },
] as const;

export default function PickTossRoute() {
  return <MatchLoader>{(ctx) => <PickToss {...ctx} />}</MatchLoader>;
}

function PickToss({ match, names, role, refresh, refreshing }: MatchContext) {
  const toss = useFirstPickToss();
  const [call, setCall] = useState<CoinFace>('heads');
  const coin = useCoinFlip(async () => {
    const [result] = await toss.mutateAsync({ p_match_id: match.id, p_call: call });
    return result;
  });

  const captainA = captainName(match.players, names, 'A');
  const captainB = captainName(match.players, names, 'B');
  const winner = match.first_pick_side;
  const done = winner !== null && !coin.flipping;
  const canCall = role.isAdmin;
  const winnerName = winner === 'A' ? captainA : captainB;
  const loserName = winner === 'A' ? captainB : captainA;

  const headline = coin.flipping
    ? 'In the air…'
    : done
      ? `${coin.landed ? `${coin.landed === 'heads' ? 'Heads' : 'Tails'}! ` : ''}${winnerName} picks first`
      : 'Flip for the first pick';
  const subline = coin.flipping
    ? `${captainB} called ${call}`
    : done
      ? `${loserName} picks second. Then turns go back and forth.`
      : 'The winner picks the first player. Then turns go back and forth.';

  return (
    <Screen
      edges={['bottom']}
      onRefresh={refresh}
      refreshing={refreshing}
      footer={
        done ? (
          <Button title="Start the draft" icon="arrowRight" onPress={() => replaceMatchStep(match.id, 'draft')} />
        ) : canCall ? (
          <Button
            title={coin.flipping ? 'Flipping…' : 'Flip the ₹10 coin'}
            disabled={coin.flipping}
            onPress={() => void coin.flip()}
          />
        ) : null
      }>
      <ScreenTitle title="Who picks first?" subtitle={`${match.name} · ${match.overs} overs`} />
      <VersusHeader
        left={`Capt. ${captainA}`}
        right={`Capt. ${captainB}`}
        leftDetail={done ? (winner === 'A' ? 'Picks 1st!' : 'Picks 2nd') : 'Team A'}
        rightDetail={done ? (winner === 'B' ? 'Picks 1st!' : 'Picks 2nd') : 'Team B · calls'}
        highlight={done ? winner : null}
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

      {!done && canCall ? (
        <View style={styles.call}>
          <AppText variant="overline" tone="muted" style={styles.center}>
            {`${captainB}’s call`}
          </AppText>
          <SegmentedControl options={CALLS} value={call} onChange={setCall} />
        </View>
      ) : null}
      {!done && !canCall ? <Note icon="clock">Waiting for the admin to flip. {captainB} calls.</Note> : null}
      {coin.error ? (
        <AppText tone="danger" style={styles.center}>
          {getErrorMessage(coin.error)}
        </AppText>
      ) : null}
      {done ? (
        <Note icon="lock">The coin is flipped on the server, so the result is final and the same on every phone.</Note>
      ) : null}
      <DeleteMatchButton match={match} role={role} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  text: { gap: spacing.xs },
  call: { gap: spacing.sm },
});
