import {
  NEEDS_CALL_AFTER_MINUTES,
  RE_RING_INTERVAL_MINUTES,
  RING_WINDOW_MINUTES,
} from '@/features/alarm/constants';
import { awakeMethodLabel } from '@/features/missions/missions';
import { formatTime, minutesBetween } from '@/lib/format';

import type { MemberStatus } from './api';

const MINUTE = 60_000;

export type MemberState = {
  /** Before ring time: alarm set on their phone. After: checked in. */
  isDone: boolean;
  /** Status line, e.g. "Missed 2× · next ring 5:55". */
  detail: string;
  tone: 'muted' | 'success' | 'accent';
  /** The admin should phone this person. */
  needsCall: boolean;
};

export function getMemberState(member: MemberStatus, ringAt: Date, now: Date): MemberState {
  if (ringAt > now) {
    return member.alarm_set_at
      ? { isDone: true, detail: 'Alarm set on their phone', tone: 'success', needsCall: false }
      : { isDone: false, detail: 'Alarm not set yet · ask them to open the app', tone: 'accent', needsCall: true };
  }

  if (member.awake_at) {
    return {
      isDone: true,
      detail: [`Awake · ${formatTime(new Date(member.awake_at))}`, awakeMethodLabel(member.awake_method)]
        .filter(Boolean)
        .join(' · '),
      tone: 'success',
      needsCall: false,
    };
  }

  if (!member.alarm_set_at) {
    return { isDone: false, detail: 'No alarm on phone · call', tone: 'accent', needsCall: true };
  }

  // The phone rings on its own every RE_RING_INTERVAL_MINUTES (it doesn't
  // report each ring, so this is counted from the clock).
  const elapsed = Math.max(0, minutesBetween(ringAt, now));
  if (elapsed >= RING_WINDOW_MINUTES) {
    return { isDone: false, detail: 'Missed every ring · call', tone: 'accent', needsCall: true };
  }

  const rings = Math.floor(elapsed / RE_RING_INTERVAL_MINUTES) + 1;
  const missed = rings - 1;
  const nextRing = formatTime(new Date(ringAt.getTime() + rings * RE_RING_INTERVAL_MINUTES * MINUTE));
  const status = missed === 0 ? 'Ringing now' : `Missed ${missed}×`;

  if (elapsed >= NEEDS_CALL_AFTER_MINUTES) {
    return { isDone: false, detail: `${status} · next ring ${nextRing} · call`, tone: 'accent', needsCall: true };
  }
  return { isDone: false, detail: `${status} · next ring ${nextRing}`, tone: 'muted', needsCall: false };
}

/** One-line summary under the progress ring on the live status screen. */
export function getProgressCaption({
  ringAt,
  now,
  pendingCount,
  needsCallCount,
}: {
  ringAt: Date;
  now: Date;
  pendingCount: number;
  needsCallCount: number;
}): string {
  if (ringAt > now) return `Rings at ${formatTime(ringAt)}`;
  if (pendingCount === 0) return 'Everyone is up';
  if (minutesBetween(ringAt, now) < NEEDS_CALL_AFTER_MINUTES) return `Re-ringing every ${RE_RING_INTERVAL_MINUTES} min`;
  return `${needsCallCount} ${needsCallCount === 1 ? 'needs' : 'need'} a call`;
}

/** 1-based check-in position of `userId`, or null if they haven't checked in. */
export function getWakeRank(statuses: MemberStatus[], userId: string): number | null {
  const mine = statuses.find((member) => member.user_id === userId)?.awake_at;
  if (!mine) return null;
  const myTime = new Date(mine).getTime();
  return statuses.filter((member) => member.awake_at !== null && new Date(member.awake_at).getTime() <= myTime)
    .length;
}
