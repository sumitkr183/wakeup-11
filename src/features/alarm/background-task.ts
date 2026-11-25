import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import WakeupAlarm from '../../../modules/wakeup-alarm';
import { queuedCheckInIds } from './check-in-outbox';
import { ALARM_TITLE, parseNotificationData } from './constants';
import { alarmBody } from './notifications';
import { syncAlarms } from './scheduler';

/**
 * Runs when a push arrives, even if the app was swiped away or killed
 * (Android loads the JS bundle headless for it). Without this a teammate's
 * phone only learns about a new wake-up when they open the app.
 *
 * The server sends each push twice: a visible one (shown by the OS) and a
 * silent data-only twin marked `headless: true`, the only kind that wakes a
 * killed app. Only the twin is handled here, so nothing runs twice.
 *
 * Imported from the entry file (index.ts), not the root layout: a headless
 * launch never renders a screen, so the layout would never load.
 */
export const BACKGROUND_NOTIFICATION_TASK = 'wakeup-background-notification';

type HeadlessData = { headless?: unknown; alarmBody?: unknown };

function readPushData(payload: Notifications.NotificationTaskPayload): Record<string, unknown> | null {
  if ('actionIdentifier' in payload) return null; // a tap; useAlarmEngine handles those
  const { dataString, ...rest } = payload.data ?? {};
  if (typeof dataString === 'string') {
    try {
      return JSON.parse(dataString) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  return rest; // iOS delivers the data keys directly
}

TaskManager.defineTask<Notifications.NotificationTaskPayload>(BACKGROUND_NOTIFICATION_TASK, async ({ data }) => {
  const raw = data ? readPushData(data) : null;
  if (!raw || (raw as HeadlessData).headless !== true) return Notifications.BackgroundNotificationTaskResult.NoData;

  const parsed = parseNotificationData(raw);
  try {
    if (parsed?.type === 'sync') {
      await syncAlarms();
      return Notifications.BackgroundNotificationTaskResult.NewData;
    }
    if (parsed?.type === 'ring' && WakeupAlarm) {
      // Finished the mission offline and the check-in hasn't reached the
      // server yet: send it now instead of ringing again.
      if (queuedCheckInIds().has(parsed.wakeupId)) {
        await syncAlarms().catch(() => undefined);
        return Notifications.BackgroundNotificationTaskResult.NewData;
      }
      // The server only sends this to members who haven't checked in: ring
      // with the looping native alarm, not just a one-off notification sound.
      if (WakeupAlarm.getRingingWakeupId() !== parsed.wakeupId) {
        const body = typeof (raw as HeadlessData).alarmBody === 'string' ? ((raw as HeadlessData).alarmBody as string) : '';
        WakeupAlarm.startRinging(parsed.wakeupId, ALARM_TITLE, alarmBody(body));
      }
      // Also arm any remaining re-rings this phone missed.
      await syncAlarms().catch(() => undefined);
      return Notifications.BackgroundNotificationTaskResult.NewData;
    }
  } catch (error) {
    console.warn('[alarm] Background push handling failed', error);
    return Notifications.BackgroundNotificationTaskResult.Failed;
  }
  return Notifications.BackgroundNotificationTaskResult.NoData;
});

if (Platform.OS === 'android' || Platform.OS === 'ios') {
  Notifications.registerTaskAsync(BACKGROUND_NOTIFICATION_TASK).catch((error: unknown) =>
    console.warn('[alarm] Could not register the background push task', error),
  );
}
