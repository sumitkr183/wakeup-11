import { NativeModule, requireOptionalNativeModule } from 'expo';

type WakeupAlarmEvents = {
  onRing(event: { wakeupId: string }): void;
};

declare class WakeupAlarmModule extends NativeModule<WakeupAlarmEvents> {
  /** False when the user turned off "Alarms & reminders" for the app (Android 12+). */
  canScheduleExactAlarms(): boolean;
  /** False when the full-screen alarm permission is off (Android 14+). */
  canUseFullScreenIntent(): boolean;
  openExactAlarmSettings(): void;
  openFullScreenIntentSettings(): void;
  /** True when Android won't delay this app's alarms to save battery. */
  isIgnoringBatteryOptimizations(): boolean;
  openBatteryOptimizationSettings(): void;
  /** Schedules or replaces a native alarm that rings even when the app is closed. */
  schedule(id: string, wakeupId: string, fireAt: number, title: string, body: string): Promise<void>;
  cancel(id: string): Promise<void>;
  getScheduledIds(): Promise<string[]>;
  /** Starts the looping alarm sound now (no-op restart if already ringing). */
  startRinging(wakeupId: string, title: string, body: string): void;
  stopRinging(): void;
  /**
   * Keeps the app over the lock screen while the ring screen is open, even
   * while a mission pauses the sound. Optional: app binaries built before it
   * existed don't have it, and an OTA update can still reach them.
   */
  setRingScreenOpen?(open: boolean): void;
  getRingingWakeupId(): string | null;
}

/**
 * Native Android alarm engine (modules/wakeup-alarm). `null` on iOS, web and
 * Expo Go, where alarms fall back to scheduled notifications.
 */
export default requireOptionalNativeModule<WakeupAlarmModule>('WakeupAlarm');
