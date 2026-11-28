import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Screen } from '@/components/ui/screen';
import { spacing } from '@/constants/theme';
import { useAppointUmpires } from '@/features/cricket/api';
import { ChipGrid, GridCell, Note, PersonChip, ScreenTitle, SIDE_CLAY } from '@/features/cricket/components';
import { firstName, playerName, rosterOf, SIDES, umpireOf } from '@/features/cricket/match-helpers';
import { MatchLoader, type MatchContext } from '@/features/cricket/match-screen';
import { replaceMatchStep } from '@/features/cricket/navigation';
import type { CricketTeamSide } from '@/lib/database.types';
import { getErrorMessage } from '@/lib/errors';

export default function UmpiresRoute() {
  return <MatchLoader>{(ctx) => <Umpires {...ctx} />}</MatchLoader>;
}

function Umpires({ match, names, guestIds, role, team }: MatchContext) {
  const appoint = useAppointUmpires();
  const [chosen, setChosen] = useState<Record<CricketTeamSide, string | null>>({
    A: umpireOf(match.players, 'A')?.user_id ?? null,
    B: umpireOf(match.players, 'B')?.user_id ?? null,
  });

  if (!role.isAdmin) {
    return (
      <Screen edges={['bottom']}>
        <ScreenTitle title="Appoint umpires" subtitle={match.name} />
        <Note icon="lock">Only the team admin appoints umpires.</Note>
      </Screen>
    );
  }

  const ready = chosen.A !== null && chosen.B !== null;
  const save = () => {
    if (!chosen.A || !chosen.B) return;
    appoint.mutate(
      { p_match_id: match.id, p_umpire_a: chosen.A, p_umpire_b: chosen.B },
      {
        onSuccess: () => {
          if (match.status === 'ready') replaceMatchStep(match.id, 'teams');
          else router.back();
        },
      },
    );
  };

  return (
    <Screen
      edges={['bottom']}
      footer={
        <>
          {appoint.error ? (
            <AppText variant="caption" tone="danger" style={styles.center}>
              {getErrorMessage(appoint.error)}
            </AppText>
          ) : null}
          <Button
            title={ready ? 'Save umpires' : 'Pick one umpire for each team'}
            disabled={!ready}
            loading={appoint.isPending}
            onPress={save}
          />
          {ready ? (
            <AppText variant="caption" tone="muted" style={styles.center}>
              {firstName(playerName(names, chosen.A))} and {firstName(playerName(names, chosen.B))} get a Score button on
              match day
            </AppText>
          ) : null}
        </>
      }>
      <ScreenTitle title="Appoint umpires" subtitle={`${match.name} · they enter the live score`} badge="ADMIN" />
      {SIDES.map((side) => {
        // A common player plays for both sides, so they can't umpire for one; guests have no app to score with.
        const people = rosterOf(match.players, side).filter((p) => p.side === side && !guestIds.has(p.user_id));
        return (
          <Card key={side} style={styles.card}>
            <View>
              <AppText variant="heading">{team(side)}</AppText>
              <AppText variant="caption" tone="muted">
                Umpire: {chosen[side] ? playerName(names, chosen[side]) : 'not set'}
              </AppText>
            </View>
            <ChipGrid>
              {people.map((player) => {
                const name = playerName(names, player.user_id);
                const selected = chosen[side] === player.user_id;
                return (
                  <GridCell key={player.user_id}>
                    <PersonChip
                      name={name}
                      detail={player.is_captain ? 'Captain' : undefined}
                      selected={selected}
                      selectedClay={SIDE_CLAY[side]}
                      onPress={() => setChosen({ ...chosen, [side]: selected ? null : player.user_id })}
                    />
                  </GridCell>
                );
              })}
            </ChipGrid>
          </Card>
        );
      })}
      <Note>
        The fielding team’s umpire is on duty and taps in every ball. The umpires swap at the innings break. Only the
        umpire on duty can change the score; everyone else sees it live.
      </Note>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  card: { gap: spacing.md },
});
