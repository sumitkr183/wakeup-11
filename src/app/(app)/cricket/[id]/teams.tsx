import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ClaySurface } from '@/components/ui/clay-surface';
import { Screen } from '@/components/ui/screen';
import { colors, fonts, radius, spacing } from '@/constants/theme';
import { Note, ScreenTitle, SIDE_CLAY, VersusHeader } from '@/features/cricket/components';
import {
  captainName,
  commonPlayer,
  firstName,
  playerName,
  rosterOf,
  SIDES,
  umpireOf,
} from '@/features/cricket/match-helpers';
import { DeleteMatchButton, MatchLoader, type MatchContext } from '@/features/cricket/match-screen';
import { openMatchStep } from '@/features/cricket/navigation';
import { formatDay, formatTime } from '@/lib/format';

export default function TeamsRoute() {
  return <MatchLoader>{(ctx) => <Teams {...ctx} />}</MatchLoader>;
}

function Teams({ match, names, guestIds, role, team, refresh, refreshing }: MatchContext) {
  const startsAt = new Date(match.starts_at);
  const common = commonPlayer(match.players);
  const sizeA = match.players.filter((p) => p.side === 'A').length;
  const sizeB = match.players.filter((p) => p.side === 'B').length;
  const sizes = sizeA === sizeB ? `${sizeA} each` : `${sizeA} v ${sizeB}`;
  const umpiresSet = SIDES.every((side) => umpireOf(match.players, side));
  // Both tosses are admin-only (20261127150000_cricket_admin_toss).
  const canToss = role.isAdmin;
  const stillPicking = match.status === 'picking';

  let footer = null;
  if (stillPicking) {
    footer = <Button title="Back to the draft" onPress={() => openMatchStep(match.id, 'draft')} />;
  } else if (match.status !== 'ready') {
    footer = <Button title="Open the score" icon="arrowRight" onPress={() => openMatchStep(match.id, 'score')} />;
  } else if (!umpiresSet && role.isAdmin) {
    footer = (
      <>
        <Button title="Appoint umpires" icon="arrowRight" onPress={() => openMatchStep(match.id, 'umpires')} />
        <Button title="Add a late player" variant="ghost" icon="plus" onPress={() => openMatchStep(match.id, 'draft')} />
      </>
    );
  } else if (umpiresSet) {
    footer = (
      <>
        <Button
          title={canToss ? 'Go to the toss' : 'See the toss'}
          icon="arrowRight"
          onPress={() => openMatchStep(match.id, 'toss')}
        />
        {role.isAdmin && !match.toss_winner_side ? (
          <Button title="Change umpires" variant="ghost" onPress={() => openMatchStep(match.id, 'umpires')} />
        ) : null}
      </>
    );
  }

  return (
    <Screen edges={['bottom']} onRefresh={refresh} refreshing={refreshing} footer={footer}>
      <ScreenTitle
        title={stillPicking ? 'Teams so far' : 'Teams are set!'}
        subtitle={`${match.name} · ${formatDay(startsAt)} · ${formatTime(startsAt)}`}
      />
      <VersusHeader
        left={team('A')}
        right={team('B')}
        leftDetail={`Capt. ${captainName(match.players, names, 'A')}`}
        rightDetail={`Capt. ${captainName(match.players, names, 'B')}`}
      />
      <AppText variant="label" tone="muted" style={styles.center}>
        {sizes}
        {common ? ' + 1 common' : ''} · {match.overs} overs · last man stands {match.last_man_stands ? 'on' : 'off'}
      </AppText>

      <View style={styles.teams}>
        {SIDES.map((side) => (
          <ClaySurface key={side} variant={SIDE_CLAY[side]} rounded={radius.lg} style={styles.team}>
            <AppText variant="heading" style={side === 'A' ? styles.onPeach : styles.onClay} numberOfLines={1}>
              {team(side)}
            </AppText>
            {rosterOf(match.players, side)
              .filter((p) => p.side !== 'C')
              .map((player) => {
                const name = playerName(names, player.user_id);
                const tags = [
                  player.is_captain ? 'Captain' : null,
                  player.is_umpire ? 'Umpire' : null,
                  guestIds.has(player.user_id) ? 'Guest' : null,
                ].filter(Boolean);
                return (
                  <View key={player.user_id} style={styles.player}>
                    <Avatar name={name} size={30} />
                    <View style={styles.flex}>
                      <AppText variant="label" numberOfLines={1} style={styles.onClay}>
                        {firstName(name)}
                      </AppText>
                      {tags.length ? (
                        <AppText variant="caption" style={[styles.bold, styles.onClay]}>
                          {tags.join(' · ')}
                        </AppText>
                      ) : null}
                    </View>
                  </View>
                );
              })}
          </ClaySurface>
        ))}
      </View>

      {common ? (
        <Card style={styles.common}>
          <Avatar name={playerName(names, common.user_id)} size={40} />
          <View style={styles.flex}>
            <AppText variant="heading">{playerName(names, common.user_id)} · common player</AppText>
            <AppText variant="caption" tone="muted">
              Bats and fields for both teams
            </AppText>
          </View>
        </Card>
      ) : null}

      {match.status === 'ready' && !umpiresSet && !role.isAdmin ? (
        <Note icon="clock">Waiting for the admin to appoint one umpire for each team.</Note>
      ) : null}
      {umpiresSet && match.status === 'ready' && !canToss ? (
        <Note icon="clock">{captainName(match.players, names, 'B')} calls the toss on match day.</Note>
      ) : null}
      <DeleteMatchButton match={match} role={role} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  bold: { fontFamily: fonts.bold },
  onPeach: { color: colors.onAccent },
  onClay: { color: colors.onClay },
  teams: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  team: { flex: 1, padding: spacing.md, gap: spacing.sm },
  player: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  common: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
});
