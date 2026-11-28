import type { CricketEvent } from './scoring-engine';

/**
 * Scoring events the umpire tapped that haven't reached the server yet.
 *
 * Grounds often have weak signal, so every tap is saved on the phone first and
 * shown in the score straight away, then sent in order with
 * `cricket_add_event(seq)`. The server accepts an exact resend of a stored
 * event, so retrying after a timeout is safe.
 *
 * Stored per match with the localStorage installed by expo-sqlite (see
 * lib/supabase.ts), which is synchronous and survives the app being killed.
 * No React or Supabase imports: the screen passes in how to send.
 */

const PREFIX = 'wakeup11.cricketOutbox.';

/** The server refused the event for good; resending won't help. */
const FINAL_ERRORS =
  /seq_conflict|seq_gap|on_duty_umpire_only|match_not_live|innings_over|first_innings_not_over|invalid_|not_found/;

type Listener = () => void;

const cache = new Map<string, CricketEvent[]>();
const listeners = new Map<string, Set<Listener>>();
const EMPTY: CricketEvent[] = [];

function storage(): Storage | null {
  return typeof localStorage === 'undefined' ? null : localStorage;
}

function isEvent(item: unknown): item is CricketEvent {
  const e = item as CricketEvent | null;
  return (
    !!e &&
    (e.innings === 1 || e.innings === 2) &&
    typeof e.seq === 'number' &&
    typeof e.kind === 'string' &&
    typeof e.payload === 'object'
  );
}

function load(matchId: string): CricketEvent[] {
  try {
    const raw = storage()?.getItem(PREFIX + matchId);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isEvent) : [];
  } catch {
    return [];
  }
}

function notify(matchId: string) {
  listeners.get(matchId)?.forEach((listener) => listener());
}

function write(matchId: string, events: CricketEvent[]) {
  cache.set(matchId, events.length ? events : EMPTY);
  try {
    if (events.length === 0) storage()?.removeItem(PREFIX + matchId);
    else storage()?.setItem(PREFIX + matchId, JSON.stringify(events));
  } catch (error) {
    console.warn('[cricket] Could not save the scoring outbox', error);
  }
  notify(matchId);
}

/** Waiting events, oldest first. The same array until it changes (for useSyncExternalStore). */
export function queuedEvents(matchId: string): CricketEvent[] {
  let events = cache.get(matchId);
  if (!events) {
    const loaded = load(matchId);
    events = loaded.length ? loaded : EMPTY;
    cache.set(matchId, events);
  }
  return events;
}

export function subscribeOutbox(matchId: string, listener: Listener): () => void {
  let set = listeners.get(matchId);
  if (!set) listeners.set(matchId, (set = new Set()));
  set.add(listener);
  return () => set.delete(listener);
}

export function enqueueEvent(matchId: string, event: CricketEvent) {
  write(matchId, [...queuedEvents(matchId), event]);
}

/** Undo of a ball that never left the phone. */
export function dropLastQueued(matchId: string) {
  write(matchId, queuedEvents(matchId).slice(0, -1));
}

export function clearOutbox(matchId: string) {
  write(matchId, []);
}

const sameKey = (a: CricketEvent, b: CricketEvent) => a.innings === b.innings && a.seq === b.seq;

/** Same slot AND same content: a ball tapped after an undo can reuse the seq but is a different ball. */
const sameEvent = (a: CricketEvent, b: CricketEvent) =>
  sameKey(a, b) && a.kind === b.kind && JSON.stringify(a.payload) === JSON.stringify(b.payload);

/** Server events plus the ones still on this phone, in order. The server's copy wins. */
export function mergeEvents(server: readonly CricketEvent[], queued: readonly CricketEvent[]): CricketEvent[] {
  if (queued.length === 0) return [...server];
  const extra = queued.filter((q) => !server.some((s) => sameKey(s, q)));
  return [...server, ...extra].sort((a, b) => a.innings - b.innings || a.seq - b.seq);
}

export type FlushResult =
  | { status: 'synced' }
  | { status: 'offline'; pending: number }
  /** The server refused an event: the queue was dropped and the score reloads from the server. */
  | { status: 'rejected'; dropped: number; error: unknown };

/** Sends one event. Resolves with an error (not throws) when the server refused it. */
export type SendEvent = (event: CricketEvent) => Promise<{ error: unknown | null }>;

const flushing = new Map<string, Promise<FlushResult>>();
/** The event whose send is under way: it may reach the server at any moment. */
const inFlight = new Map<string, CricketEvent>();

/** True while events are being sent (subscribe with `subscribeOutbox`). */
export function isFlushing(matchId: string): boolean {
  return flushing.has(matchId);
}

/** True while this exact event is being sent, so it can't be dropped as "never left the phone". */
export function isInFlight(matchId: string, event: CricketEvent): boolean {
  const sending = inFlight.get(matchId);
  return !!sending && sameEvent(sending, event);
}

/** Resolves once the current send run (if any) has finished. */
export async function waitForFlush(matchId: string): Promise<void> {
  await flushing.get(matchId);
}

function errorText(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) return String((error as { message: unknown }).message);
  return String(error);
}

/** Sends waiting events in order, stopping at the first one that can't go. Never throws. */
export function flushOutbox(matchId: string, send: SendEvent): Promise<FlushResult> {
  const running = flushing.get(matchId);
  if (running) return running;

  const run = (async (): Promise<FlushResult> => {
    for (;;) {
      const [next] = queuedEvents(matchId);
      if (!next) return { status: 'synced' };
      let error: unknown;
      inFlight.set(matchId, next);
      try {
        ({ error } = await send(next));
      } catch (thrown) {
        error = thrown;
      } finally {
        inFlight.delete(matchId);
      }
      if (!error) {
        // Only drop it if it's still first and still the same ball.
        const queue = queuedEvents(matchId);
        if (queue[0] && sameEvent(queue[0], next)) write(matchId, queue.slice(1));
        continue;
      }
      if (FINAL_ERRORS.test(errorText(error))) {
        const dropped = queuedEvents(matchId).length;
        clearOutbox(matchId);
        return { status: 'rejected', dropped, error };
      }
      return { status: 'offline', pending: queuedEvents(matchId).length };
    }
  })().finally(() => {
    flushing.delete(matchId);
    notify(matchId);
  });

  flushing.set(matchId, run);
  notify(matchId);
  return run;
}
