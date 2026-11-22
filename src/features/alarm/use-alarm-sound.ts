import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { useEffect } from 'react';
import { Vibration } from 'react-native';

import WakeupAlarm from '../../../modules/wakeup-alarm';
import { ALARM_TITLE, DEFAULT_ALARM_BODY } from './constants';

const alarmSource = require('@/assets/sounds/alarm.wav');
const VIBRATION_PATTERN = [0, 800, 600];

/**
 * Loops the alarm sound and vibrates while `active`.
 *
 * Android: uses the native alarm service, the same one that rings when the app
 * is closed, so an alarm that's already ringing just carries on and keeps
 * ringing if the member leaves the app.
 * iOS: plays in-app, even with the ringer switch on silent.
 */
export function useAlarmSound(active: boolean, wakeupId: string): void {
  const player = useAudioPlayer(WakeupAlarm ? null : alarmSource);

  useEffect(() => {
    if (!active) return;

    if (WakeupAlarm) {
      const native = WakeupAlarm;
      if (native.getRingingWakeupId() !== wakeupId) {
        native.startRinging(wakeupId, ALARM_TITLE, DEFAULT_ALARM_BODY);
      }
      return () => native.stopRinging();
    }

    let cancelled = false;
    void setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'doNotMix',
      shouldPlayInBackground: false,
    }).then(() => {
      if (cancelled) return;
      player.loop = true;
      player.volume = 1;
      player.play();
    });
    Vibration.vibrate(VIBRATION_PATTERN, true);

    return () => {
      cancelled = true;
      player.pause();
      Vibration.cancel();
    };
  }, [active, player, wakeupId]);
}
