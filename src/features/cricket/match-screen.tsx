import { router, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { Alert } from 'react-native';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Screen } from '@/components/ui/screen';
import { ErrorView, LoadingView } from '@/components/ui/status-view';
import { useProfile, type Profile } from '@/features/auth/session-provider';
import { getErrorMessage } from '@/lib/errors';
import { usePullRefresh } from '@/lib/use-pull-refresh';

import { useCricketMatch, useDeleteMatch, useMemberNames } from './api';
import {
  candidateIds,
  myRole,
  sideName,
  withGuestNames,
  type MatchWithPlayers,
  type MyRole,
  type NameLookup,
} from './match-helpers';

export type MatchContext = {
  match: MatchWithPlayers;
  /** Teammates' and this match's guests' names. */
  names: NameLookup;
  /** Everyone who can play: every teammate plus the match's guests (the draft pool is the ones not in the match yet). */
  memberIds: string[];
  /** Guests can't sign in, so they can't umpire or captain. */
  guestIds: ReadonlySet<string>;
  role: MyRole;
  profile: Profile;
  team: (side: 'A' | 'B') => string;
  refreshing: boolean;
  refresh: () => void;
};

/** Loads the match in the route (`[id]`) and renders `children` with it. */
export function MatchLoader({ children }: { children: (ctx: MatchContext) => ReactNode }) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const profile = useProfile();
  const query = useCricketMatch(id);
  const { names, members } = useMemberNames(profile.team_id);
  const pull = usePullRefresh(() => Promise.all([query.refetch(), members.refetch()]));

  if (query.isPending || members.isPending) return <LoadingView />;
  if (query.isError) return <ErrorView error={query.error} onRetry={() => void query.refetch()} />;
  const match = query.data;
  if (!match) {
    return (
      <Screen edges={['bottom']}>
        <EmptyState
          icon="trophy"
          title="Match not found"
          message="It may have been deleted by the admin."
          action={<Button title="Back" variant="secondary" onPress={() => router.back()} />}
        />
      </Screen>
    );
  }

  const allNames = withGuestNames(names, match);
  return children({
    match,
    names: allNames,
    memberIds: candidateIds((members.data ?? []).map((member) => member.id), match),
    guestIds: new Set(match.guests.map((guest) => guest.id)),
    role: myRole(match.players, profile.id, profile.role === 'admin'),
    profile,
    team: (side) => sideName(match.players, allNames, side),
    refreshing: pull.refreshing,
    refresh: pull.onRefresh,
  });
}

/** Admin only, before the match finishes: removes it for everyone. */
export function DeleteMatchButton({ match, role }: { match: MatchWithPlayers; role: MyRole }) {
  const remove = useDeleteMatch();
  if (!role.isAdmin || match.status === 'finished') return null;

  const confirm = () =>
    Alert.alert('Delete this match?', `${match.name} is removed for everyone. This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          remove.mutate(
            { p_match_id: match.id },
            {
              onSuccess: () => router.dismissTo('/cricket'),
              onError: (error) => Alert.alert("Couldn't delete the match", getErrorMessage(error)),
            },
          ),
      },
    ]);

  return <Button title="Delete match" variant="ghost" icon="cancel" loading={remove.isPending} onPress={confirm} />;
}
