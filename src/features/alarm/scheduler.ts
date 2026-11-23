import * as Notifications from 'expo-notifications';

import { supabase } from '@/lib/supabase';

import WakeupAlarm from '../../../modules/wakeup-alarm';
import { clearCheckIns, flushCheckIns, queuedCheckInIds } from './check-in-outbox';
import {
  ALARM_CHANNEL_ID,
  ALARM_ID_PREFIX,
  ALARM_TITLE,
  MAX_NOTIFICATION_ALARMS,
  RE_RING_OFFSETS_MINUTES,
  TEST_ALARM_ID,
  TEST_WAKEUP_ID,
} from './constants';
import { alarmBody, buildAlarmContent, ensureNotificationChannels } from './notifications';

const MINUTE = 60_000;
/** Don't schedule alarms this close to now; they would fire before scheduling finishes. */
const MIN_LEAD_MS = 2_000;

type PlannedAlarm = {
  wakeupId: string;
  fireAt: number;
  message: string;
};

const alarmId = (wakeupId: string, index: number) => `${ALARM_ID_PREFIX}${wakeupId}:${index}`;
const wakeupPrefix = (wakeupId: string) => `${ALARM_ID_PREFIX}${wakeupId}:`;

type AlarmBackend = {
  /** Every alarm id this backend has pending, including the test alarm. */
  scheduledIds(): Promise<string[]>;
  schedule(id: string, alarm: PlannedAlarm): Promise<void>;
  cancel(id: string): Promise<void>;
};

/**
 * iOS (and Android without the native module, e.g. Expo Go): a scheduled
 * notification. When the app is closed it only plays the sound once.
 */
const notificationBackend: AlarmBackend = {
  async scheduledIds() {
    const requests = await Notifications.getAllScheduledNotificationsAsync();
    return requests.map((request) => request.identifier);
  },
  async schedule(id, alarm) {
    await Notifications.scheduleNotificationAsync({
      identifier: id,
      content: buildAlarmContent(alarm.wakeupId, alarm.message),
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: alarm.fireAt,
        channelId: ALARM_CHANNEL_ID,
      },
    });
  },
  cancel: (id) => Notifications.cancelScheduledNotificationAsync(id),
};

/**
 * Android: a real alarm (modules/wakeup-alarm). It loops the sound on the
 * alarm stream until the member checks in, even with the app closed.
 */
function createNativeBackend(native: NonNullable<typeof WakeupAlarm>): AlarmBackend {
  return {
    scheduledIds: () => native.getScheduledIds(),
    schedule: (id, alarm) => native.schedule(id, alarm.wakeupId, alarm.fireAt, ALARM_TITLE, alarmBody(alarm.message)),
    cancel: (id) => native.cancel(id),
  };
}

const backend: AlarmBackend = WakeupAlarm ? createNativeBackend(WakeupAlarm) : notificationBackend;
/** True when this phone rings with the native Android alarm engine. */
export const usesNativeAlarms = WakeupAlarm !== null;

async function scheduledAlarmIds(): Promise<string[]> {
  return (await backend.scheduledIds()).filter((id) => id.startsWith(ALARM_ID_PREFIX));
}

/** Older app versions scheduled notification alarms on Android; drop them so they don't double up. */
async function cancelLegacyNotificationAlarms(): Promise<void> {
  if (backend === notificationBackend) return;
  const ids = (await notificationBackend.scheduledIds()).filter(
    (id) => id.startsWith(ALARM_ID_PREFIX) || id === TEST_ALARM_ID,
  );
  await Promise.all(ids.map((id) => notificationBackend.cancel(id)));
}

/**
 * Makes the phone's local alarms match the server: schedules missing alarms,
 * cancels ones for wake-ups that were cancelled or already checked in, then
 * reports which wake-ups now have an alarm on this phone.
 */
async function reconcileAlarms(): Promise<void> {
  // Without notification permission a scheduled notification never shows, but
  // the native Android alarm still rings (sound, vibration, ring screen), so
  // only the notification backend needs it.
  if (!usesNativeAlarms) {
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return;
  }
  await ensureNotificationChannels().catch(() => undefined);

  // Send check-ins made offline first, so their wake-ups drop off the list below.
  await flushCheckIns();

  const { data: wakeups, error } = await supabase.rpc('my_pending_wakeups');
  if (error) throw error;

  // Checked in on this phone but not on the server yet: don't ring again.
  const checkedInHere = queuedCheckInIds();
  const now = Date.now();
  let planned = new Map<string, PlannedAlarm>();
  for (const wakeup of wakeups) {
    if (checkedInHere.has(wakeup.id)) continue;
    const ringAt = Date.parse(wakeup.ring_at);
    RE_RING_OFFSETS_MINUTES.forEach((offset, index) => {
      const fireAt = ringAt + offset * MINUTE;
      if (fireAt > now + MIN_LEAD_MS) {
        planned.set(alarmId(wakeup.id, index), { wakeupId: wakeup.id, fireAt, message: wakeup.message });
      }
    });
  }

  if (!usesNativeAlarms && planned.size > MAX_NOTIFICATION_ALARMS) {
    // iOS drops anything past 64 pending notifications; keep the soonest.
    planned = new Map([...planned].sort(([, a], [, b]) => a.fireAt - b.fireAt).slice(0, MAX_NOTIFICATION_ALARMS));
  }

  const existing = new Set(await scheduledAlarmIds());
  await cancelLegacyNotificationAlarms();

  await Promise.all([...existing].filter((id) => !planned.has(id)).map((id) => backend.cancel(id)));

  await Promise.all(
    [...planned]
      // Native alarms are re-armed every time (it's cheap, and repairs alarms the
      // system dropped, e.g. after a force stop). Notifications are only added once.
      .filter(([id]) => usesNativeAlarms || !existing.has(id))
      .map(([id, alarm]) => backend.schedule(id, alarm)),
  );

  const armedWakeupIds = new Set([...planned.values()].map((alarm) => alarm.wakeupId));
  const newlyConfirmed = wakeups
    .filter((wakeup) => wakeup.alarm_set_at === null && armedWakeupIds.has(wakeup.id))
    .map((wakeup) => wakeup.id);

  if (newlyConfirmed.length > 0) {
    const { error: confirmError } = await supabase.rpc('mark_alarm_set', {
      p_wakeup_ids: newlyConfirmed,
    });
    if (confirmError) throw confirmError;
  }
}

let queue: Promise<void> = Promise.resolve();

/**
 * Safe to call often (app foreground, realtime events, pushes). Runs one at a
 * time so two syncs never schedule the same alarm twice.
 */
export function syncAlarms(): Promise<void> {
  const run = queue.then(reconcileAlarms);
  queue = run.catch(() => undefined);
  return run;
}

/** Stops the remaining re-rings for one wake-up right away, even offline. */
export async function cancelAlarmsForWakeup(wakeupId: string): Promise<void> {
  const prefix = wakeupPrefix(wakeupId);
  const ids = (await scheduledAlarmIds()).filter((id) => id.startsWith(prefix));
  await Promise.all(ids.map((id) => backend.cancel(id)));
}

/** Stops the native alarm sound if it's ringing for this wake-up. */
export function stopRinging(wakeupId: string): void {
  if (WakeupAlarm?.getRingingWakeupId() === wakeupId) WakeupAlarm.stopRinging();
}

/** Removes alarm banners for a wake-up from the notification tray. */
async function dismissAlarmNotifications(wakeupId: string): Promise<void> {
  const presented = await Notifications.getPresentedNotificationsAsync();
  await Promise.all(
    presented
      .filter((notification) => {
        const data = notification.request.content.data as Record<string, unknown> | null;
        return data?.wakeupId === wakeupId;
      })
      .map((notification) => Notifications.dismissNotificationAsync(notification.request.identifier)),
  );
}

/** Stops a wake-up ringing on this phone: the sound, pending re-rings and tray banners. Never throws. */
export async function silenceWakeup(wakeupId: string): Promise<void> {
  try {
    stopRinging(wakeupId);
    await Promise.all([cancelAlarmsForWakeup(wakeupId), dismissAlarmNotifications(wakeupId)]);
  } catch (error) {
    console.warn('[alarm] Could not silence wake-up', error);
  }
}

/** Used on sign-out: this phone must stop ringing for the old account. */
export async function cancelAllAlarms(): Promise<void> {
  WakeupAlarm?.stopRinging();
  clearCheckIns();
  const ids = await scheduledAlarmIds();
  await Promise.all([...ids.map((id) => backend.cancel(id)), backend.cancel(TEST_ALARM_ID), cancelLegacyNotificationAlarms()]);
}

export async function scheduleTestAlarm(secondsFromNow: number): Promise<void> {
  await ensureNotificationChannels();
  await backend.schedule(TEST_ALARM_ID, {
    wakeupId: TEST_WAKEUP_ID,
    fireAt: Date.now() + secondsFromNow * 1000,
    message: 'This is a test. Tap to open it.',
  });
}
