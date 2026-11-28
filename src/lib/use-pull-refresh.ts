import { useCallback, useState } from 'react';

/**
 * Pull-to-refresh state that only turns on when the person pulls.
 *
 * Don't pass a query's `isRefetching` to `refreshing`: realtime updates and
 * polling refetch in the background, and the spinner would pop up on every
 * live change (each ball, each draft pick).
 */
export function usePullRefresh(refetch: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void refetch().finally(() => setRefreshing(false));
  }, [refetch]);
  return { refreshing, onRefresh };
}
