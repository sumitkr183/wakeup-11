import { useQuery } from '@tanstack/react-query';

import WakeupAlarm from '../../../modules/wakeup-alarm';
import { getAlarmPermission } from './notifications';

export const alarmPermissionQueryKey = ['alarm-permission'] as const;

/** Notification permission, re-checked whenever the app returns to the foreground. */
export function useAlarmPermission() {
  return useQuery({
    queryKey: alarmPermissionQueryKey,
    queryFn: getAlarmPermission,
    staleTime: 0,
    retry: false,
  });
}

export const nativeAlarmAccessQueryKey = ['native-alarm-access'] as const;

export type NativeAlarmAccess = {
  /** "Alarms & reminders" (Android 12+). Without it alarms can ring a few minutes late. */
  exactAlarms: boolean;
  /** Full-screen alarm over the lock screen (Android 14+). Without it only a banner shows. */
  fullScreen: boolean;
  /** Battery optimisation off for the app. Optional: only some manufacturers' battery savers delay alarms. */
  noBatteryLimits: boolean;
};

/** Android native alarm settings; `null` where the native alarm engine isn't used (iOS). */
export function useNativeAlarmAccess() {
  return useQuery({
    queryKey: nativeAlarmAccessQueryKey,
    queryFn: (): NativeAlarmAccess | null =>
      WakeupAlarm
        ? {
            exactAlarms: WakeupAlarm.canScheduleExactAlarms(),
            fullScreen: WakeupAlarm.canUseFullScreenIntent(),
            // Builds made before this check existed don't have it; don't nag them.
            noBatteryLimits:
              typeof WakeupAlarm.isIgnoringBatteryOptimizations === 'function'
                ? WakeupAlarm.isIgnoringBatteryOptimizations()
                : true,
          }
        : null,
    staleTime: 0,
    retry: false,
  });
}
