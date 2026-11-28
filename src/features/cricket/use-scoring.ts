import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { getErrorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-client';

import { sendCricketEvent, useFinishMatch, useMatchEvents, useUndoEvent } from './api';
import { engineConfig, umpireOf, type MatchSummary, type MatchWithPlayers } from './match-helpers';
import {
  clearOutbox,
  dropLastQueued,
  enqueueEvent,
  flushOutbox,
  isFlushing,
  isInFlight,
  mergeEvents,
  queuedEvents,
  subscribeOutbox,
  waitForFlush,
} from './score-outbox';
import { replay, resultText, tryEvent, type CricketEvent, type ScoreState } from './scoring-engine';

/** How often to retry sending while balls are waiting. */
const RETRY_MS = 8_000;

/** Engine rule codes the pad can hit, in words. */
const RULE_MESSAGES: Record<string, string> = {
  non_striker_only_run_out: 'The non-striker can only be out run out.',
  only_run_out_off_no_ball: 'Off a no ball, a batter can only be run out.',
  not_out_off_wide: 'Off a wide, a batter can only be run out, stumped or hit wicket.',
  only_run_out_on_byes: 'On byes, a batter can only be run out.',
  same_bowler_twice_in_a_row: 'The same bowler can’t bowl two overs in a row.',
  retired_cannot_return_yet: 'A batter who just retired can’t come straight back in.',
  bowler_is_batting: 'That player is batting right now.',
  bowling_this_over: 'They’re bowling this over. Pick someone else to bat.',
  same_batter_twice: 'Pick two different batters.',
  batting_alone: 'There’s only one batter in.',
  innings_over: 'This innings is already over.',
};

function ruleMessage(reason: string) {
  return RULE_MESSAGES[reason] ?? `That doesn’t fit the rules (${reason}).`;
}

export type Scoring = ReturnType<typeof useScoring>;

/**
 * The live score for everyone, plus the umpire's controls. Events still on
 * this phone are merged in, so the umpire's taps show at once, even offline.
 */
export function useScoring(match: MatchWithPlayers, myId: string, team: (side: 'A' | 'B') => string) {
  const queryClient = useQueryClient();
  const eventsKey = queryKeys.cricketEvents(match.id);
  const server = useMatchEvents(match.id);
  const undoRpc = useUndoEvent();
  const finishRpc = useFinishMatch();
  const [problem, setProblem] = useState<string | null>(null);
  /** Undo is waiting for the ball it targets to finish sending. */
  const [undoWaiting, setUndoWaiting] = useState(false);
  /** The last send attempt failed for lack of signal (so a normal tap never flashes "waiting"). */
  const [offline, setOffline] = useState(false);
  const subscribe = useCallback((listener: () => void) => subscribeOutbox(match.id, listener), [match.id]);
  const queued = useSyncExternalStore(subscribe, () => queuedEvents(match.id));
  const sending = useSyncExternalStore(subscribe, () => isFlushing(match.id));
  const config = useMemo(() => engineConfig(match, match.players), [match]);
  const events = useMemo(() => mergeEvents(server.data ?? [], queued), [server.data, queued]);
  const state: ScoreState | null = useMemo(
    () => (config && server.data ? replay(events, config) : null),
    [config, events, server.data],
  );

  const playing = match.status === 'live' || match.status === 'break';
  const inn = state?.current ?? null;
  const onDuty = inn ? umpireOf(match.players, inn.bowlingSide) : undefined;
  const iAmOnDuty = playing && !!onDuty && onDuty.user_id === myId;
  // Undo is for the umpire whose innings the last event belongs to: the 1st
  // innings' umpire can take back "end of innings" until the 2nd innings starts.
  const lastEvent = state?.lastEvent ?? null;
  const lastEventUmpire = lastEvent && state ? umpireOf(match.players, state.innings[lastEvent.innings - 1].bowlingSide) : undefined;
  const canUndo = playing && !!lastEvent && lastEventUmpire?.user_id === myId;

  const send = useCallback(
    async (event: CricketEvent) => {
      const result = await sendCricketEvent(match.id, event);
      // Put it in the server list before the outbox drops it, so the score doesn't flicker.
      if (!result.error) {
        // A refetch that started before this insert would land later without it and
        // overwrite the cache; the next tap would then reuse this seq (seq_conflict).
        // Any refetch started from here on sees the insert.
        await queryClient.cancelQueries({ queryKey: eventsKey });
        queryClient.setQueryData<CricketEvent[]>(eventsKey, (old) => mergeEvents(old ?? [], [event]));
      }
      return result;
    },
    [eventsKey, match.id, queryClient],
  );

  const flush = useCallback(async () => {
    if (queuedEvents(match.id).length === 0) return true;
    const result = await flushOutbox(match.id, send);
    setOffline(result.status === 'offline');
    if (result.status === 'rejected') {
      setProblem(
        `${result.dropped} ball${result.dropped === 1 ? '' : 's'} couldn’t be saved: ${getErrorMessage(result.error)} The score was reloaded from the server.`,
      );
      void queryClient.invalidateQueries({ queryKey: eventsKey });
      return false;
    }
    if (result.status === 'synced') setProblem(null);
    return result.status === 'synced';
  }, [eventsKey, match.id, queryClient, send]);

  // Keep trying while balls are waiting: on open, every few seconds, and when the app comes back.
  const waiting = queued.length;
  useEffect(() => {
    if (waiting === 0) return;
    const now = setTimeout(() => void flush(), 0);
    const timer = setInterval(() => void flush(), RETRY_MS);
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void flush();
    });
    return () => {
      clearTimeout(now);
      clearInterval(timer);
      sub.remove();
    };
  }, [waiting, flush]);

  /** Checks a tap against the rules, saves it on the phone and starts sending. Returns an error message or null. */
  const record = useCallback(
    (event: Omit<CricketEvent, 'innings' | 'seq'>): string | null => {
      if (!config) return 'The match hasn’t started yet.';
      // Read fresh (not from the last render): two quick taps must get different seqs.
      const latest = mergeEvents(queryClient.getQueryData<CricketEvent[]>(eventsKey) ?? [], queuedEvents(match.id));
      const checked = tryEvent(latest, event, config);
      if (!checked.ok) return ruleMessage(checked.reason);
      setProblem(null);
      enqueueEvent(match.id, checked.event);
      void flush();
      return null;
    },
    [config, eventsKey, flush, match.id, queryClient],
  );

  const undo = useCallback(async () => {
    if (!lastEvent) return;
    setProblem(null);
    const isTarget = (e: CricketEvent | undefined): e is CricketEvent =>
      !!e && e.innings === lastEvent.innings && e.seq === lastEvent.seq;
    let last = queuedEvents(match.id).at(-1);
    if (isTarget(last)) {
      // Mid-send it may already be stored on the server: let the send finish first.
      setUndoWaiting(true);
      try {
        while (isTarget(last) && isInFlight(match.id, last)) {
          await waitForFlush(match.id);
          last = queuedEvents(match.id).at(-1);
        }
      } finally {
        setUndoWaiting(false);
      }
      if (isTarget(last)) {
        dropLastQueued(match.id); // never left the phone
        return;
      }
      // Not queued any more: either stored (undo it on the server below) or refused.
      const stored = queryClient.getQueryData<CricketEvent[]>(eventsKey) ?? [];
      if (!stored.some(isTarget)) return;
    }
    try {
      await undoRpc.mutateAsync({ p_match_id: match.id, p_innings: lastEvent.innings, p_seq: lastEvent.seq });
      queryClient.setQueryData<CricketEvent[]>(eventsKey, (old) =>
        (old ?? []).filter((e) => !(e.innings === lastEvent.innings && e.seq === lastEvent.seq)),
      );
    } catch (error) {
      setProblem(getErrorMessage(error));
    }
  }, [eventsKey, lastEvent, match.id, queryClient, undoRpc]);

  /** 2nd innings over: store the end marker, send everything, then save the result for the team. */
  const saveResult = useCallback(async () => {
    if (!state?.result) return;
    if (state.current.needsEndMarker) {
      const error = record({ kind: 'end_innings', payload: { reason: state.current.endReason ?? 'overs' } });
      if (error) {
        setProblem(error);
        return;
      }
    }
    if (!(await flush())) {
      setProblem((p) => p ?? 'No signal: the result is saved once the waiting balls are sent.');
      return;
    }
    const summary: MatchSummary = {
      innings: state.innings.map((i) => ({ side: i.battingSide, runs: i.runs, wickets: i.wickets, balls: i.legalBalls })),
    };
    try {
      await finishRpc.mutateAsync({
        p_match_id: match.id,
        p_winner_side: state.result.kind === 'won' ? state.result.winner : null,
        p_result_text: resultText(state.result, team),
        p_summary: summary,
      });
      clearOutbox(match.id);
    } catch (error) {
      setProblem(getErrorMessage(error));
    }
  }, [finishRpc, flush, match.id, record, state, team]);

  return {
    server,
    config,
    state,
    inn,
    onDuty,
    iAmOnDuty,
    canUndo,
    waiting,
    sending,
    offline,
    problem,
    clearProblem: () => setProblem(null),
    record,
    undo,
    undoing: undoRpc.isPending || undoWaiting,
    flush,
    saveResult,
    saving: finishRpc.isPending,
  };
}
