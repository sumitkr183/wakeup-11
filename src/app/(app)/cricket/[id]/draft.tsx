import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ClaySurface, clayStyle } from '@/components/ui/clay-surface';
import { Icon } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { ProgressBar } from '@/components/ui/progress-bar';
import { PulseDot } from '@/components/ui/pulse-dot';
import { Screen } from '@/components/ui/screen';
import { clay, colors, fonts, MIN_TOUCH_TARGET, radius, spacing, type ClayColor } from '@/constants/theme';
import { useAddGuest, useAssignLeftover, useDraftPick, useRemoveGuest, useUndoPick } from '@/features/cricket/api';
import { ChipGrid, GridCell, GuestEditor, Note, PersonChip, ScreenTitle, SIDE_CLAY } from '@/features/cricket/components';
import {
  canUndoPick,
  captainName,
  draftState,
  firstName,
  playerName,
  rosterOf,
  SIDES,
  captainOf,
} from '@/features/cricket/match-helpers';
import { DeleteMatchButton, MatchLoader, type MatchContext } from '@/features/cricket/match-screen';
import { replaceMatchStep } from '@/features/cricket/navigation';
import type { CricketTeamSide } from '@/lib/database.types';
import { getErrorMessage } from '@/lib/errors';

export default function DraftRoute() {
  return <MatchLoader>{(ctx) => <Draft {...ctx} />}</MatchLoader>;
}

function Draft({ match, names, memberIds, guestIds, role, team, refresh, refreshing }: MatchContext) {
  const pick = useDraftPick();
  const undo = useUndoPick();
  const leftoverMutation = useAssignLeftover();
  const addGuest = useAddGuest();
  const removeGuest = useRemoveGuest();
  const [error, setError] = useState<unknown>(null);

  const draft = draftState(match, match.players, memberIds);
  const turnCaptain = draft.turn ? captainOf(match.players, draft.turn) : undefined;
  // A guest captain can't sign in, so the admin picks on their turn (as the server allows).
  const pickingForGuest =
    role.isAdmin && turnCaptain !== undefined && guestIds.has(turnCaptain.user_id) && !(role.isCaptain && role.side === draft.turn);
  const mine = draft.turn !== null && ((role.isCaptain && role.side === draft.turn) || pickingForGuest);
  const busy = pick.isPending || undo.isPending || leftoverMutation.isPending || addGuest.isPending || removeGuest.isPending;
  const canUndo = canUndoPick(match, match.players, draft, role);
  const canDecideLeftover = role.isCaptain || role.isAdmin;
  const firstPicker = match.first_pick_side ? captainName(match.players, names, match.first_pick_side) : null;
  const pickedSoFar = draft.total - draft.pool.length;
  const pickedIds = new Set(match.players.map((p) => p.user_id));
  // Mirrors private.cricket_guests_editable: open draft, or teams set but no umpires or toss yet.
  const canEditGuests =
    role.isAdmin &&
    (match.status === 'picking' ||
      (match.status === 'ready' && !match.toss_winner_side && !match.players.some((p) => p.is_umpire)));

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(caught);
    }
  };

  const banner = bannerFor();
  function bannerFor(): { clay: ClayColor; eyebrow: string; title: string; sub: string } {
    if (draft.finished) return { clay: 'mint', eyebrow: 'Draft done', title: 'All picked', sub: 'Teams are locked in' };
    if (draft.leftover) {
      return { clay: 'yellow', eyebrow: 'Almost there', title: 'One player left', sub: 'Common player, or give them to a team' };
    }
    if (!draft.turn) {
      return { clay: 'card', eyebrow: 'Not started', title: 'Waiting for the toss', sub: 'The toss decides who picks first' };
    }
    const captain = captainName(match.players, names, draft.turn);
    if (pickingForGuest) {
      return { clay: 'card', eyebrow: 'Your turn', title: `Pick for ${captain}`, sub: `${captain} is a guest, so you choose` };
    }
    if (mine) return { clay: 'card', eyebrow: 'Your turn', title: `Your pick, ${captain}`, sub: 'Tap a player below' };
    const sub = canUndo && role.isCaptain ? 'You can still undo your pick' : `${team(draft.turn)} is choosing`;
    return { clay: 'card', eyebrow: 'Now picking', title: `${captain} is picking…`, sub };
  }
  // Mid-draft the banner stays white and points at the team with its colour, so it doesn't read as a third team.
  const turnSide = !draft.finished && !draft.leftover ? draft.turn : null;
  const onBanner = banner.clay === 'peach' ? styles.onPeach : styles.onClay;

  const lastPickFull = draft.lastPick ? playerName(names, draft.lastPick.user_id) : '';
  const lastPickName = firstName(lastPickFull);
  const lastPickByOther = role.isAdmin && !(role.isCaptain && role.side === draft.lastPick?.side);

  return (
    <Screen
      edges={['bottom']}
      onRefresh={refresh}
      refreshing={refreshing}
      footer={
        draft.finished ? (
          <Button title="See the teams" icon="arrowRight" onPress={() => replaceMatchStep(match.id, 'teams')} />
        ) : null
      }>
      <ScreenTitle
        title="Player draft"
        subtitle={firstPicker ? `${match.name} · ${firstPicker} won the first-pick toss` : match.name}
      />

      <ClaySurface variant={banner.clay} rounded={radius.lg} style={styles.banner} accessibilityLiveRegion="polite">
        <View style={styles.bannerRow}>
          {turnSide ? (
            <View style={[styles.turnRing, { backgroundColor: clay[SIDE_CLAY[turnSide]] }]}>
              <Avatar name={captainName(match.players, names, turnSide)} size={44} />
            </View>
          ) : null}
          <View style={styles.flex}>
            <View style={styles.eyebrow}>
              {mine ? <PulseDot color={colors.accent} /> : null}
              <AppText variant="overline" style={[styles.eyebrowText, mine ? styles.accent : onBanner]}>
                {banner.eyebrow}
              </AppText>
            </View>
            <AppText variant="heading" numberOfLines={1} style={onBanner}>
              {banner.title}
            </AppText>
            <AppText variant="caption" numberOfLines={2} style={banner.clay === 'card' ? styles.muted : onBanner}>
              {banner.sub}
            </AppText>
          </View>
          <View style={styles.counter}>
            <AppText style={[styles.counterValue, onBanner]}>{pickedSoFar}</AppText>
            <AppText variant="caption" style={banner.clay === 'card' ? styles.muted : onBanner}>
              of {draft.total}
            </AppText>
          </View>
        </View>
        <ProgressBar
          value={pickedSoFar}
          total={draft.total}
          variant={turnSide ? SIDE_CLAY[turnSide] : 'mint'}
          height={10}
        />
      </ClaySurface>

      <View style={styles.teams}>
        {SIDES.map((side) => (
          <TeamColumn key={side} side={side} name={team(side)} match={match} names={names} active={turnSide === side} />
        ))}
      </View>

      {canUndo && draft.lastPick ? (
        <ClaySurface variant="card" elevation="sm" rounded={radius.lg} style={styles.undoRow}>
          <Avatar name={lastPickFull} size={40} />
          <View style={styles.flex}>
            <AppText variant="caption" tone="muted" numberOfLines={1}>
              {lastPickByOther ? 'Last pick' : 'You picked'} · {team(draft.lastPick.side as CricketTeamSide)}
            </AppText>
            <AppText variant="label" numberOfLines={1}>
              {lastPickName}
            </AppText>
          </View>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Undo pick of ${lastPickName}`}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={() => void run(() => undo.mutateAsync({ p_match_id: match.id }))}
            style={[styles.undoButton, clayStyle('lilac', 'sm'), busy && styles.disabled]}>
            {undo.isPending ? (
              <ActivityIndicator size="small" color={colors.onClay} />
            ) : (
              <>
                <Icon name="undo" size={18} color={colors.onClay} />
                <AppText variant="label" style={styles.onClay}>
                  Undo
                </AppText>
              </>
            )}
          </PressableScale>
        </ClaySurface>
      ) : null}

      {draft.leftover ? (
        <Card variant="yellow" style={styles.leftover}>
          <AppText variant="heading">One player left: odd number of players</AppText>
          <View style={styles.leftoverPerson}>
            <Avatar name={playerName(names, draft.leftover)} size={44} />
            <AppText variant="heading">{playerName(names, draft.leftover)}</AppText>
          </View>
          {canDecideLeftover ? (
            <>
              <PressableScale
                accessibilityRole="button"
                disabled={busy}
                onPress={() => void run(() => leftoverMutation.assign(match.id, draft.leftover!, 'C'))}
                style={styles.choice}>
                <AppText variant="label">Common player</AppText>
                <AppText variant="caption" tone="muted">
                  Bats and fields for both teams
                </AppText>
              </PressableScale>
              <Button
                title={`Give ${firstName(playerName(names, draft.leftover))} to ${team(draft.smallerSide)} instead`}
                variant="secondary"
                disabled={busy}
                onPress={() => void run(() => leftoverMutation.assign(match.id, draft.leftover!, draft.smallerSide))}
              />
              <AppText variant="caption" tone="muted">
                Both captains agree, or the admin decides.
              </AppText>
            </>
          ) : (
            <AppText variant="caption" tone="muted">
              The captains are deciding.
            </AppText>
          )}
        </Card>
      ) : null}

      {!draft.finished && !draft.leftover && draft.pool.length > 0 ? (
        <View style={styles.pool}>
          <View style={styles.poolHead}>
            <AppText variant="overline" tone="muted" style={styles.flex}>
              Available · {draft.pool.length} left
            </AppText>
            {mine && turnSide ? (
              <AppText variant="caption" tone="muted">
                Tap to add to {team(turnSide)}
              </AppText>
            ) : null}
          </View>
          <ChipGrid>
            {draft.pool.map((id) => {
              const name = playerName(names, id);
              return (
                <GridCell key={id}>
                  <PersonChip
                    name={name}
                    detail={guestIds.has(id) ? 'Guest' : undefined}
                    trailing={
                      mine && turnSide ? (
                        <View style={[styles.addDot, { backgroundColor: clay[SIDE_CLAY[turnSide]] }]}>
                          <Icon name="plus" size={16} color={colors.onClay} />
                        </View>
                      ) : null
                    }
                    disabled={!mine || busy}
                    onPress={() => void run(() => pick.mutateAsync({ p_match_id: match.id, p_user_id: id }))}
                    accessibilityLabel={mine ? `Pick ${name}` : `${name}, waiting for the other captain`}
                  />
                </GridCell>
              );
            })}
          </ChipGrid>
        </View>
      ) : null}

      {draft.finished ? (
        <Card variant="mint">
          <AppText variant="heading">Draft complete!</AppText>
          <AppText>
            {team('A')} {rosterOf(match.players, 'A').length} · {team('B')} {rosterOf(match.players, 'B').length}.
            Everyone gets a notification with their team.
          </AppText>
        </Card>
      ) : (
        <Note>Turns alternate. You can undo your pick until the other captain picks.</Note>
      )}

      {canEditGuests ? (
        <Card style={styles.guests}>
          <View>
            <AppText variant="heading">Guest players</AppText>
            <AppText variant="caption" tone="muted">
              {draft.finished
                ? 'Someone turned up late? Adding them reopens the draft.'
                : 'Add friends who aren’t on the app. They join the pool.'}
            </AppText>
          </View>
          <GuestEditor
            guests={match.guests}
            busy={busy}
            canRemove={(id) => !pickedIds.has(id)}
            onAdd={async (guestName) => {
              const key = guestName.toLowerCase();
              if (memberIds.some((id) => playerName(names, id).trim().toLowerCase() === key)) {
                setError(new Error(`${guestName} is already playing. Add a surname or initial to tell them apart.`));
                return false;
              }
              setError(null);
              try {
                await addGuest.mutateAsync({ p_match_id: match.id, p_name: guestName });
                return true;
              } catch (caught) {
                setError(caught);
                return false;
              }
            }}
            onRemove={(id) => void run(() => removeGuest.mutateAsync({ p_match_id: match.id, p_guest_id: id }))}
          />
        </Card>
      ) : null}

      {error ? <AppText tone="danger">{getErrorMessage(error)}</AppText> : null}
      <DeleteMatchButton match={match} role={role} />
    </Screen>
  );
}

function TeamColumn({
  side,
  name,
  match,
  names,
  active,
}: {
  side: CricketTeamSide;
  name: string;
  match: MatchContext['match'];
  names: MatchContext['names'];
  /** This team is picking now. */
  active: boolean;
}) {
  const roster = rosterOf(match.players, side);
  const own = roster.filter((p) => p.side !== 'C').length;
  const hasCommon = roster.length > own;
  const ink = side === 'A' ? styles.onPeach : styles.onClay;
  return (
    <ClaySurface variant={SIDE_CLAY[side]} rounded={radius.lg} style={[styles.teamColumn, active && styles.teamActive]}>
      <View style={styles.teamHead}>
        <AppText variant="label" numberOfLines={1} style={[styles.flex, ink]}>
          {name}
        </AppText>
        <View style={styles.countPill}>
          <AppText variant="caption" style={[styles.bold, ink]}>
            {own}
            {hasCommon ? '+1' : ''}
          </AppText>
        </View>
      </View>
      {active ? (
        <View style={styles.pickingTag}>
          <PulseDot color={colors.onClay} size={6} />
          <AppText variant="caption" style={[styles.bold, styles.onClay]}>
            Picking now
          </AppText>
        </View>
      ) : null}
      {roster.map((player) => {
        const display = playerName(names, player.user_id);
        return (
          <View key={player.user_id} style={styles.member}>
            <Avatar name={display} size={26} />
            <AppText variant="caption" numberOfLines={1} style={[styles.flex, styles.bold, styles.onClay]}>
              {firstName(display)}
              {player.is_captain ? ' (C)' : player.side === 'C' ? ' (common)' : ''}
            </AppText>
          </View>
        );
      })}
    </ClaySurface>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontFamily: fonts.bold },
  onPeach: { color: colors.onAccent },
  onClay: { color: colors.onClay },
  muted: { color: colors.textMuted },
  accent: { color: colors.accent },
  disabled: { opacity: 0.5 },
  banner: { gap: spacing.md, padding: spacing.lg },
  bannerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  turnRing: { padding: 3, borderRadius: 999 },
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  eyebrowText: { fontSize: 11, letterSpacing: 1.1 },
  counter: { alignItems: 'flex-end' },
  counterValue: { fontFamily: fonts.display, fontSize: 28, lineHeight: 32, fontVariant: ['tabular-nums'] },
  teams: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  teamColumn: { flex: 1, padding: spacing.md, gap: spacing.sm, borderWidth: 3, borderColor: 'transparent' },
  teamActive: { borderColor: 'rgba(255,255,255,0.9)' },
  teamHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  countPill: {
    minWidth: 28,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.pill,
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  pickingTag: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.7)',
  },
  member: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  undoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.sm },
  undoButton: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: 96,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
  },
  poolHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  addDot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  leftover: { gap: spacing.md },
  leftoverPerson: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  choice: {
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    boxShadow: '5px 6px 13px rgba(110,92,180,0.2)',
    gap: spacing.xxs,
  },
  pool: { gap: spacing.md },
  guests: { gap: spacing.md },
});
