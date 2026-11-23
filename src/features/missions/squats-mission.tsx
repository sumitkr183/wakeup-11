import { Accelerometer } from 'expo-sensors';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { clayShadow, colors, fonts, radius, spacing } from '@/constants/theme';
import type { MissionLevel } from '@/lib/database.types';

import { PoseCameraView, type PoseEvent } from '../../../modules/wakeup-missions';
import { MissionShell, type MissionShellProps, type StatusTone } from './mission-shell';
import { SensorGate } from './sensor-gate';
import { createPhoneMotionGuard } from './shake-detector';
import { createSquatTracker, type SquatState, type SquatStatus } from './squat-detector';

type Props = MissionShellProps & {
  target: number;
  level: MissionLevel;
  onProgress: (fraction: number) => void;
};

const STATUS: Record<SquatStatus, { text: string; tone: StatusTone }> = {
  noBody: { text: 'Step into the frame', tone: 'muted' },
  partialBody: { text: 'Step back so your feet show', tone: 'accent' },
  phoneMoving: { text: 'Put the phone down and prop it up', tone: 'danger' },
  stand: { text: 'Squat down', tone: 'accent' },
  lower: { text: 'Lower…', tone: 'accent' },
  up: { text: 'Now stand all the way up', tone: 'success' },
  done: { text: 'Done! Legs are awake, so are you', tone: 'success' },
};

export function SquatsMission({ target, level, onProgress, ...shell }: Props) {
  const [tracker] = useState(() => createSquatTracker({ target, level }));
  const [guard] = useState(() => createPhoneMotionGuard());
  const [state, setState] = useState<SquatState>({ status: 'noBody', count: 0, target, kneeAngle: null, done: false });
  const [cameraError, setCameraError] = useState<string | null>(null);
  const { onComplete } = shell;

  useEffect(() => {
    Accelerometer.setUpdateInterval(50);
    const subscription = Accelerometer.addListener((reading) => guard.feed(reading, Date.now()));
    return () => subscription.remove();
  }, [guard]);

  useEffect(() => {
    onProgress(state.count / state.target);
  }, [onProgress, state.count, state.target]);

  useEffect(() => {
    if (state.done) onComplete('squats');
  }, [onComplete, state.done]);

  const handlePose = ({ nativeEvent }: { nativeEvent: PoseEvent }) => {
    if (state.done) return;
    const now = Date.now();
    const aspect = nativeEvent.height > 0 ? nativeEvent.width / nativeEvent.height : 1;
    setState(tracker.feed(nativeEvent.landmarks, now, { phoneMoving: guard.isMoving(now), aspect }));
  };

  const status = cameraError
    ? { text: "Camera isn't working. Swap to another mission.", tone: 'danger' as const }
    : STATUS[state.status];

  return (
    <MissionShell
      {...shell}
      progressValue={state.count}
      progressTotal={state.target}
      progressLabel={`${state.count} / ${target}`}
      status={status.text}
      statusTone={status.tone}>
      <SensorGate kind="camera">
        <View style={styles.camera}>
          {PoseCameraView ? (
            <PoseCameraView
              style={StyleSheet.absoluteFill}
              active={!state.done}
              onPose={handlePose}
              onCameraError={({ nativeEvent }) => setCameraError(nativeEvent.message)}
            />
          ) : null}
          <View style={styles.badge}>
            <AppText variant="caption" tone="muted">
              FRONT CAMERA · stays on your phone
            </AppText>
          </View>
          <View style={styles.counter} accessibilityLabel={`${state.count} of ${target} squats`}>
            <AppText style={styles.count}>{state.count}</AppText>
          </View>
        </View>
      </SensorGate>
    </MissionShell>
  );
}

const styles = StyleSheet.create({
  camera: {
    flex: 1,
    minHeight: 320,
    borderRadius: 40,
    overflow: 'hidden',
    borderWidth: 8,
    borderColor: colors.surface,
    backgroundColor: colors.panel,
    boxShadow: clayShadow('card'),
  },
  badge: {
    position: 'absolute',
    top: spacing.md,
    left: spacing.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    boxShadow: clayShadow('card', 'sm'),
  },
  counter: {
    position: 'absolute',
    right: spacing.md,
    bottom: spacing.md,
    minWidth: 72,
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    boxShadow: clayShadow('card', 'sm'),
  },
  count: {
    fontFamily: fonts.display,
    fontSize: 48,
    lineHeight: 60,
    color: colors.accent,
    fontVariant: ['tabular-nums'],
  },
});
