import { supabase } from '@/lib/supabase';
import type { AwakeMethod } from '@/lib/database.types';

/**
 * Check-ins that haven't reached the server yet.
 *
 * Finishing the mission must stop the alarm even in airplane mode. So the
 * check-in is saved on the phone first, the alarm is silenced, and it's sent
 * whenever the network is back (app opened, any push, sync, or a retry timer).
 * While a check-in is waiting here, alarm sync won't re-arm that wake-up's
 * re-rings, and a backup push won't restart the ringing.
 *
 * Stored with the localStorage installed by expo-sqlite (see lib/supabase.ts),
 * which is synchronous and survives the app being killed.
 */

const KEY = 'wakeup11.checkInOutbox';
/** Give up on a check-in the server never accepted after this long. */
const MAX_AGE_MS = 24 * 60 * 60_000;
/** The server rejected it for good; retrying won't help. */
const FINAL_ERRORS = /mission_required|wakeup_not_active|invalid_mission/;

export type QueuedCheckIn = {
  wakeupId: string;
  method: AwakeMethod;
  /** When the mission was finished (ISO). The server keeps this as the wake time. */
  awakeAt: string;
};

export type CheckInResult = { awakeAt: Date; synced: boolean };

export class CheckInRejectedError extends Error {}

function read(): QueuedCheckIn[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - MAX_AGE_MS;
    return parsed.filter(
      (item): item is QueuedCheckIn =>
        typeof item?.wakeupId === 'string' &&
        typeof item?.method === 'string' &&
        typeof item?.awakeAt === 'string' &&
        Date.parse(item.awakeAt) > cutoff,
    );
  } catch {
    return [];
  }
}

function write(items: QueuedCheckIn[]): void {
  try {
    if (items.length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(items));
  } catch (error) {
    console.warn('[alarm] Could not save the check-in outbox', error);
  }
}

function remove(wakeupId: string): void {
  write(read().filter((item) => item.wakeupId !== wakeupId));
}

/** Wake-ups this phone has checked in to but the server doesn't know yet. */
export function queuedCheckInIds(): Set<string> {
  return new Set(read().map((item) => item.wakeupId));
}

export function hasQueuedCheckIns(): boolean {
  return read().length > 0;
}

type SendOutcome = { status: 'sent'; awakeAt: Date } | { status: 'offline' } | { status: 'rejected'; error: Error };

async function send(item: QueuedCheckIn): Promise<SendOutcome> {
  try {
    const { data, error } = await supabase.rpc('mark_awake', {
      p_wakeup_id: item.wakeupId,
      p_method: item.method,
      p_awake_at: item.awakeAt,
    });
    if (!error) {
      remove(item.wakeupId);
      return { status: 'sent', awakeAt: new Date(data) };
    }
    if (FINAL_ERRORS.test(error.message)) {
      remove(item.wakeupId);
      return { status: 'rejected', error: new CheckInRejectedError(error.message) };
    }
    return { status: 'offline' }; // network, expired session, server hiccup: keep it
  } catch {
    return { status: 'offline' };
  }
}

/**
 * Saves the check-in on the phone, then tries to send it.
 * Resolves with `synced: false` when it's waiting for the network.
 * Throws CheckInRejectedError if the server refused it for good.
 */
export async function submitCheckIn(wakeupId: string, method: AwakeMethod): Promise<CheckInResult> {
  const item: QueuedCheckIn = { wakeupId, method, awakeAt: new Date().toISOString() };
  write([...read().filter((existing) => existing.wakeupId !== wakeupId), item]);

  const outcome = await send(item);
  if (outcome.status === 'sent') return { awakeAt: outcome.awakeAt, synced: true };
  if (outcome.status === 'rejected') throw outcome.error;
  return { awakeAt: new Date(item.awakeAt), synced: false };
}

let flushing: Promise<number> | null = null;

/** Sends every waiting check-in. Resolves with how many reached the server. Never throws. */
export function flushCheckIns(): Promise<number> {
  flushing ??= (async () => {
    let sent = 0;
    for (const item of read()) {
      const outcome = await send(item);
      if (outcome.status === 'sent') sent += 1;
      if (outcome.status === 'offline') break; // still offline; don't hammer
    }
    return sent;
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

/** Sign-out: these belong to the old account. */
export function clearCheckIns(): void {
  write([]);
}
