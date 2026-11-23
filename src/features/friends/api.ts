import { useMutation, useQuery } from '@tanstack/react-query';

import { RING_WINDOW_MINUTES } from '@/features/alarm/constants';
import type { RpcReturns } from '@/lib/database.types';
import { queryKeys } from '@/lib/query-client';
import { supabase } from '@/lib/supabase';

export type WakeHistoryItem = RpcReturns<'my_wake_history'>[number];

/** Wake-ups in a row per teammate, keyed by user id. */
export function useTeamStreaks() {
  return useQuery({
    queryKey: queryKeys.teamStreaks,
    queryFn: async (): Promise<Map<string, number>> => {
      const { data, error } = await supabase.rpc('team_streaks');
      if (error) throw error;
      return new Map(data.map((row) => [row.user_id, row.streak]));
    },
  });
}

/** This member's last 60 wake-ups that have started, newest first. */
export function useWakeHistory() {
  return useQuery({
    queryKey: queryKeys.wakeHistory,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_wake_history');
      if (error) throw error;
      return data;
    },
  });
}

/** Re-rings a teammate who hasn't checked in. The server allows one nudge a minute per person. */
export function useNudge() {
  return useMutation({
    mutationFn: async ({ wakeupId, userId }: { wakeupId: string; userId: string }) => {
      const { error } = await supabase.rpc('nudge', { p_wakeup_id: wakeupId, p_user_id: userId });
      if (error) throw error;
    },
  });
}

/** "6 days" style label; the server counts wake-ups in a row. */
export function streakLabel(streak: number): string {
  return `${streak} in a row`;
}

export type WakeStats = {
  /** Wake-ups that have finished ringing (checked in, or 30+ minutes unanswered). */
  total: number;
  woke: number;
  missed: number;
  /** Average minutes from ring to check-in; null with no check-ins. */
  averageMinutes: number | null;
  bestStreak: number;
  /** Check-ins per method, most used first. */
  methods: { method: string; count: number }[];
};

const STILL_RINGING_MS = RING_WINDOW_MINUTES * 60_000;

export function computeWakeStats(history: readonly WakeHistoryItem[], now: Date): WakeStats {
  // Same rule as team_streaks: a wake-up still ringing doesn't count yet.
  const settled = history.filter(
    (item) => item.awake_at !== null || now.getTime() - new Date(item.ring_at).getTime() >= STILL_RINGING_MS,
  );
  const woke = settled.filter((item) => item.awake_at !== null);
  const minutes = woke.map(
    (item) => (new Date(item.awake_at as string).getTime() - new Date(item.ring_at).getTime()) / 60_000,
  );

  let best = 0;
  let run = 0;
  // Oldest first, so runs read naturally.
  for (const item of [...settled].reverse()) {
    run = item.awake_at !== null ? run + 1 : 0;
    best = Math.max(best, run);
  }

  const counts = new Map<string, number>();
  for (const item of woke) {
    const method = item.awake_method ?? 'button';
    counts.set(method, (counts.get(method) ?? 0) + 1);
  }

  return {
    total: settled.length,
    woke: woke.length,
    missed: settled.length - woke.length,
    averageMinutes:
      minutes.length > 0 ? Math.max(0, minutes.reduce((sum, value) => sum + value, 0) / minutes.length) : null,
    bestStreak: best,
    methods: [...counts.entries()]
      .map(([method, count]) => ({ method, count }))
      .sort((a, b) => b.count - a.count),
  };
}
