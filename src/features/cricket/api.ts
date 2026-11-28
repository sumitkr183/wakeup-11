import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useTeamMembers } from '@/features/team/api';
import type { CricketPlayerSide, Database, Json } from '@/lib/database.types';
import { queryKeys } from '@/lib/query-client';
import { useRealtimeInvalidation } from '@/lib/realtime';
import { supabase } from '@/lib/supabase';

import type { MatchWithPlayers } from './match-helpers';
import type { CricketEvent } from './scoring-engine';

const MATCH_SELECT = '*, players:cricket_match_players(*), guests:cricket_match_guests(*)';

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** user id → display name for the whole team (players are always teammates). */
export function useMemberNames(teamId: string) {
  const members = useTeamMembers(teamId);
  const names = useMemo(
    () => new Map((members.data ?? []).map((member) => [member.id, member.display_name])),
    [members.data],
  );
  return { names, members };
}

/** The team's matches with their players, newest first. */
export function useCricketMatches(teamId: string) {
  useRealtimeInvalidation(queryKeys.cricketMatches(teamId), {
    table: 'cricket_matches',
    filter: `team_id=eq.${teamId}`,
  });

  return useQuery({
    queryKey: queryKeys.cricketMatches(teamId),
    queryFn: async (): Promise<MatchWithPlayers[]> => {
      const { data, error } = await supabase
        .from('cricket_matches')
        .select(MATCH_SELECT)
        .eq('team_id', teamId)
        .order('starts_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return data;
    },
    // Draft picks don't touch the match row, so the list can't hear them live.
    refetchInterval: 20_000,
  });
}

/** One match with its players, live (draft picks, umpires, toss, status). */
export function useCricketMatch(matchId: string) {
  const key = queryKeys.cricketMatch(matchId);
  useRealtimeInvalidation(key, { table: 'cricket_matches', filter: `id=eq.${matchId}` });
  useRealtimeInvalidation(key, { table: 'cricket_match_players', filter: `match_id=eq.${matchId}` });
  useRealtimeInvalidation(key, { table: 'cricket_match_guests', filter: `match_id=eq.${matchId}` });

  return useQuery({
    queryKey: key,
    queryFn: async (): Promise<MatchWithPlayers | null> => {
      const { data, error } = await supabase.from('cricket_matches').select(MATCH_SELECT).eq('id', matchId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

/**
 * Every scoring event of a match, in order. Live: inserts arrive through
 * cricket_events; undos (DELETEs, which realtime can't filter by match) bump
 * cricket_matches.last_event_at, so the match row is watched too.
 */
export function useMatchEvents(matchId: string, { enabled = true }: { enabled?: boolean } = {}) {
  const key = queryKeys.cricketEvents(matchId);
  useRealtimeInvalidation(key, { table: 'cricket_events', filter: `match_id=eq.${matchId}` }, { enabled });
  useRealtimeInvalidation(key, { table: 'cricket_matches', filter: `id=eq.${matchId}` }, { enabled });

  return useQuery({
    enabled,
    queryKey: key,
    queryFn: async (): Promise<CricketEvent[]> => {
      const { data, error } = await supabase
        .from('cricket_events')
        .select('innings, seq, kind, payload')
        .eq('match_id', matchId)
        .order('innings')
        .order('seq');
      if (error) throw error;
      return data;
    },
  });
}

// ---------------------------------------------------------------------------
// Mutations: one per server function. Every success refetches cricket data.
// ---------------------------------------------------------------------------

type Fn = Database['public']['Functions'];

function useCricketRpc<Name extends keyof Fn & string>(name: Name) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (args: Fn[Name]['Args']): Promise<Fn[Name]['Returns']> => {
      // The generic name defeats supabase-js's overload inference; the types above keep calls checked.
      const { data, error } = await (supabase.rpc as (n: string, a: unknown) => PromiseLike<{ data: unknown; error: unknown }>)(name, args);
      if (error) throw error;
      return data as Fn[Name]['Returns'];
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.cricket }),
  });
}

export type CreateMatchInput = {
  name: string;
  startsAt: Date;
  overs: number;
  lastManStands: boolean;
  captainA: CaptainChoice;
  captainB: CaptainChoice;
  /** Players for this match only, who aren't on the app. */
  guestNames: string[];
};

/** A teammate by id, or a guest by position in `guestNames` (guests get their ids on the server). */
export type CaptainChoice ={ memberId: string } | { guestIndex: number };

export function useCreateMatch() {
  const rpc = useCricketRpc('create_cricket_match');
  return {
    ...rpc,
    create: (input: CreateMatchInput) =>
      rpc.mutateAsync({
        p_name: input.name,
        p_starts_at: input.startsAt.toISOString(),
        p_overs: input.overs,
        p_last_man_stands: input.lastManStands,
        p_captain_a: 'memberId' in input.captainA ? input.captainA.memberId : null,
        p_captain_b: 'memberId' in input.captainB ? input.captainB.memberId : null,
        p_guest_names: input.guestNames,
        p_guest_captain_a: 'guestIndex' in input.captainA ? input.captainA.guestIndex + 1 : null,
        p_guest_captain_b: 'guestIndex' in input.captainB ? input.captainB.guestIndex + 1 : null,
      }),
  };
}

export const useAddGuest = () => useCricketRpc('cricket_add_guest');
export const useRemoveGuest = () => useCricketRpc('cricket_remove_guest');

export const useDeleteMatch = () => useCricketRpc('cricket_delete_match');
export const useFirstPickToss = () => useCricketRpc('cricket_first_pick_toss');
export const useDraftPick = () => useCricketRpc('cricket_draft_pick');
export const useUndoPick = () => useCricketRpc('cricket_undo_pick');
export const useAppointUmpires = () => useCricketRpc('cricket_appoint_umpires');
export const useMatchToss = () => useCricketRpc('cricket_match_toss');
export const useTossChoice = () => useCricketRpc('cricket_toss_choice');

export const useUndoEvent = () => useCricketRpc('cricket_undo_event');
export const useFinishMatch = () => useCricketRpc('cricket_finish_match');

/** Sends one scoring event (the outbox calls this; it retries on its own). */
export async function sendCricketEvent(matchId: string, event: CricketEvent): Promise<{ error: unknown | null }> {
  const { error } = await supabase.rpc('cricket_add_event', {
    p_match_id: matchId,
    p_innings: event.innings,
    p_seq: event.seq,
    p_kind: event.kind,
    p_payload: event.payload as Json,
  });
  return { error };
}

export function useAssignLeftover() {
  const rpc = useCricketRpc('cricket_assign_leftover');
  return {
    ...rpc,
    assign: (matchId: string, userId: string, side: CricketPlayerSide) =>
      rpc.mutateAsync({ p_match_id: matchId, p_user_id: userId, p_side: side }),
  };
}
