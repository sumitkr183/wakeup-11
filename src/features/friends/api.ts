import { useMutation, useQuery } from '@tanstack/react-query';

import { queryKeys } from '@/lib/query-client';
import { supabase } from '@/lib/supabase';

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
