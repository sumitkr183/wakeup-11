import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { queuedCheckInIds, submitCheckIn, type CheckInResult } from '@/features/alarm/check-in-outbox';
import { silenceWakeup, syncAlarms } from '@/features/alarm/scheduler';
import type { AwakeMethod, MissionLevel, RpcReturns, Tables, WakeMission } from '@/lib/database.types';
import { queryKeys } from '@/lib/query-client';
import { useRealtimeInvalidation } from '@/lib/realtime';
import { supabase } from '@/lib/supabase';

export type Wakeup = Tables<'wakeups'>;
export type PendingWakeup = RpcReturns<'my_pending_wakeups'>[number];
export type TeamWakeup = RpcReturns<'team_wakeups'>[number];
export type MemberStatus = RpcReturns<'wakeup_status'>[number];

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** This member's wake-ups that still need a check-in, soonest first. */
export function usePendingWakeups() {
  return useQuery({
    queryKey: queryKeys.pendingWakeups,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_pending_wakeups');
      if (error) throw error;
      return data;
    },
    // Checked in offline on this phone: it's done, even if the server hasn't heard yet.
    select: (data) => {
      const checkedInHere = queuedCheckInIds();
      return checkedInHere.size === 0 ? data : data.filter((wakeup) => !checkedInHere.has(wakeup.id));
    },
  });
}

/** Upcoming and recent team wake-ups with progress counts. */
export function useTeamWakeups() {
  return useQuery({
    queryKey: queryKeys.teamWakeups,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('team_wakeups');
      if (error) throw error;
      return data;
    },
  });
}

export function useWakeup(wakeupId: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.wakeup(wakeupId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('wakeups')
        .select('*')
        .eq('id', wakeupId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: options.enabled ?? true,
  });
}

/** Per-member status for one wake-up, kept live through realtime. */
export function useWakeupStatus(wakeupId: string, { enabled = true }: { enabled?: boolean } = {}) {
  useRealtimeInvalidation(
    queryKeys.wakeupStatus(wakeupId),
    { table: 'wakeup_responses', filter: `wakeup_id=eq.${wakeupId}` },
    { enabled },
  );

  return useQuery({
    enabled,
    queryKey: queryKeys.wakeupStatus(wakeupId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('wakeup_status', { p_wakeup_id: wakeupId });
      if (error) throw error;
      return data;
    },
    // Safety net in case a realtime event is missed.
    refetchInterval: 20_000,
  });
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export function useScheduleWakeup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      ringAt: Date;
      message: string;
      mission: WakeMission;
      missionLevel: MissionLevel;
      /** `null` rings the whole team, including anyone who joins later. */
      userIds: string[] | null;
    }) => {
      const { data, error } = await supabase.rpc('schedule_wakeup', {
        p_ring_at: input.ringAt.toISOString(),
        p_message: input.message,
        p_mission: input.mission,
        p_mission_level: input.missionLevel,
        ...(input.userIds ? { p_user_ids: input.userIds } : {}),
      });
      if (error) throw error;
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.wakeups });
      // The admin gets the alarm too.
      void syncAlarms().catch(logSyncError);
    },
  });
}

export function useCancelWakeup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (wakeupId: string) => {
      const { error } = await supabase.rpc('cancel_wakeup', { p_wakeup_id: wakeupId });
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.wakeups });
      void syncAlarms().catch(logSyncError);
    },
  });
}

export function useRingAgain() {
  return useMutation({
    mutationFn: async (wakeupId: string) => {
      const { data, error } = await supabase.rpc('ring_again', { p_wakeup_id: wakeupId });
      if (error) throw error;
      return data;
    },
  });
}

/**
 * Checks in. Works offline: the check-in is saved on the phone and the alarm
 * stops right away; it reaches the server when the network is back
 * (`synced: false` until then). Fails only if the server refuses it for good.
 */
export function useMarkAwake() {
  const queryClient = useQueryClient();
  return useMutation({
    /** `method`: how the alarm was stopped. Wake-ups with a mission need the mission (or 'backup'). */
    mutationFn: ({ wakeupId, method }: { wakeupId: string; method: AwakeMethod }): Promise<CheckInResult> =>
      submitCheckIn(wakeupId, method),
    onSuccess: async (_result, { wakeupId }) => {
      await silenceWakeup(wakeupId);
      await queryClient.invalidateQueries({ queryKey: queryKeys.wakeups });
      void syncAlarms().catch(logSyncError);
    },
  });
}

export function logSyncError(error: unknown): void {
  console.warn('[alarm] Sync failed', error);
}
