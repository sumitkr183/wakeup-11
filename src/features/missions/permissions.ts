import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

import WakeupMissions from '../../../modules/wakeup-missions';

export type SensorKind = 'camera' | 'microphone';
export type SensorPermission = 'granted' | 'denied' | 'blocked' | 'unsupported';

const ANDROID_PERMISSION = {
  camera: PermissionsAndroid.PERMISSIONS.CAMERA,
  microphone: PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
} as const;

const RATIONALE = {
  camera: {
    title: 'Camera for missions',
    message:
      'Dance, squats and photo missions use the camera to check you are up. Video stays on your phone and is never saved.',
  },
  microphone: {
    title: 'Microphone for the sing mission',
    message: 'Wakeup 11 listens for a sung note. Audio stays on your phone and is never recorded.',
  },
} as const;

const supported = Platform.OS === 'android' && WakeupMissions !== null;

export async function getSensorPermission(kind: SensorKind): Promise<SensorPermission> {
  if (!supported) return 'unsupported';
  return (await PermissionsAndroid.check(ANDROID_PERMISSION[kind])) ? 'granted' : 'denied';
}

export async function requestSensorPermission(kind: SensorKind): Promise<SensorPermission> {
  if (!supported) return 'unsupported';
  const result = await PermissionsAndroid.request(ANDROID_PERMISSION[kind], {
    ...RATIONALE[kind],
    buttonPositive: 'Allow',
    buttonNegative: 'Not now',
  });
  if (result === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
  if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) return 'blocked';
  return 'denied';
}

export const sensorPermissionQueryKey = (kind: SensorKind) => ['sensor-permission', kind] as const;

/** Camera or microphone permission for a mission, with a `request` helper. */
export function useSensorPermission(kind: SensorKind) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: sensorPermissionQueryKey(kind),
    queryFn: () => getSensorPermission(kind),
    staleTime: 0,
    retry: false,
  });

  const request = useCallback(async () => {
    const result = await requestSensorPermission(kind);
    queryClient.setQueryData(sensorPermissionQueryKey(kind), result);
    return result;
  }, [kind, queryClient]);

  return { status: query.data, request };
}
