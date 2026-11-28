// Keep the values shared with the server in sync with private.ring_message()
// in supabase/migrations.

/** Android channel for alarms. Channel settings can't change after creation; rename the ID to change them. */
export const ALARM_CHANNEL_ID = 'wakeup-alarm';
export const UPDATES_CHANNEL_ID = 'wakeup-updates';
/** Cricket news; must match channelId in private.send_cricket_push(). */
export const CRICKET_CHANNEL_ID = 'cricket-updates';

/** Bundled by the expo-notifications config plugin (app.json). */
export const ALARM_SOUND = 'alarm.wav';

export const ALARM_TITLE = 'Time to wake up';
export const DEFAULT_ALARM_BODY = 'Team wake-up';

/**
 * A missed alarm rings again every RE_RING_INTERVAL_MINUTES until the member
 * finishes the mission, for up to RING_WINDOW_MINUTES after ring time. Every
 * ring is armed on the phone in advance, so they all fire offline and with the
 * app closed. Keep in sync with the server (supabase/migrations/*_ring_every_5_min.sql).
 */
export const RE_RING_INTERVAL_MINUTES = 5;
export const RING_WINDOW_MINUTES = 120;

/** Minutes after ring time at which the phone rings: 0, 5, 10, ... 115. */
export const RE_RING_OFFSETS_MINUTES: readonly number[] = Array.from(
  { length: RING_WINDOW_MINUTES / RE_RING_INTERVAL_MINUTES },
  (_, index) => index * RE_RING_INTERVAL_MINUTES,
);

/**
 * iOS keeps at most 64 pending local notifications and silently drops the
 * rest. The notification backend arms only the soonest ones; every sync (app
 * opened, push received) tops the list back up.
 */
export const MAX_NOTIFICATION_ALARMS = 60;

/** A member counts as "needs a call" once this many minutes pass without a check-in. */
export const NEEDS_CALL_AFTER_MINUTES = 10;

export const ALARM_ID_PREFIX = 'wakeup-alarm:';
export const TEST_ALARM_ID = 'test-alarm';
export const TEST_WAKEUP_ID = 'test';

export type AlarmNotificationData = { type: 'ring'; wakeupId: string } | { type: 'sync' };

export function parseNotificationData(data: unknown): AlarmNotificationData | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  if (record.type === 'ring' && typeof record.wakeupId === 'string') {
    return { type: 'ring', wakeupId: record.wakeupId };
  }
  if (record.type === 'sync') return { type: 'sync' };
  return null;
}
