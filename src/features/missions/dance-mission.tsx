import { Accelerometer } from 'expo-sensors';
import { useEffect, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { ClaySurface, clayStyle } from '@/components/ui/clay-surface';
import { colors, insetShadow, radius, spacing } from '@/constants/theme';
import type { MissionLevel } from '@/lib/database.types';

import { PoseCameraView, type PoseEvent, type PoseLandmark } from '../../../modules/wakeup-missions';
import { createDanceTracker, type DanceState, type DanceStatus } from './dance-detector';
import { MissionShell, type MissionShellProps, type StatusTone } from './mission-shell';
import { SensorGate } from './sensor-gate';
import { createPhoneMotionGuard } from './shake-detector';

type Props = MissionShellProps & {
  target: number;
  level: MissionLevel;
  onProgress: (fraction: number) => void;
};

const STATUS: Record<DanceStatus, { text: string; tone: StatusTone }> = {
  noBody: { text: 'Step into the frame', tone: 'muted' },
  partialBody: { text: 'Step back so your knees show', tone: 'accent' },
  phoneMoving: { text: 'Put the phone down. Dance, not the phone!', tone: 'danger' },
  handsUp: { text: 'Halfway! Both hands up above your head', tone: 'accent' },
  still: { text: 'Start moving!', tone: 'danger' },
  armsOnly: { text: 'Legs too! Bounce or step', tone: 'accent' },
  dancing: { text: 'Great moves. Keep going', tone: 'success' },
  done: { text: 'Done! You are officially awake', tone: 'success' },
};

/** Joints drawn on top of the camera so people see they're being tracked. */
const DRAWN_JOINTS = new Set([0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]);

export function DanceMission({ target, level, onProgress, ...shell }: Props) {
  const [tracker] = useState(() => createDanceTracker({ targetSeconds: target, level }));
  const [guard] = useState(() => createPhoneMotionGuard());
  const [state, setState] = useState<DanceState>({
    status: 'noBody',
    progressMs: 0,
    targetMs: target * 1000,
    armsScore: 0,
    legsScore: 0,
    done: false,
  });
  const [pose, setPose] = useState<PoseEvent | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [cameraError, setCameraError] = useState<string | null>(null);
  const { onComplete } = shell;

  useEffect(() => {
    Accelerometer.setUpdateInterval(50);
    const subscription = Accelerometer.addListener((reading) => guard.feed(reading, Date.now()));
    return () => subscription.remove();
  }, [guard]);

  useEffect(() => {
    onProgress(state.progressMs / state.targetMs);
  }, [onProgress, state.progressMs, state.targetMs]);

  useEffect(() => {
    if (state.done) onComplete('dance');
  }, [onComplete, state.done]);

  const handlePose = ({ nativeEvent }: { nativeEvent: PoseEvent }) => {
    if (state.done) return;
    const now = Date.now();
    setPose(nativeEvent);
    setState(tracker.feed(nativeEvent.landmarks, now, { phoneMoving: guard.isMoving(now) }));
  };

  const status = cameraError
    ? { text: "Camera isn't working. Swap to another mission.", tone: 'danger' as const }
    : STATUS[state.status];
  const seconds = Math.floor(state.progressMs / 1000);

  return (
    <MissionShell
      {...shell}
      progressValue={state.progressMs}
      progressTotal={state.targetMs}
      progressLabel={`${seconds} / ${target} sec`}
      status={status.text}
      statusTone={status.tone}>
      <SensorGate kind="camera">
        <ClaySurface rounded={40} style={styles.frame}>
          <View style={styles.camera} onLayout={(event: LayoutChangeEvent) => setBox(event.nativeEvent.layout)}>
            {PoseCameraView ? (
              <PoseCameraView
                style={StyleSheet.absoluteFill}
                active={!state.done}
                onPose={handlePose}
                onCameraError={({ nativeEvent }) => setCameraError(nativeEvent.message)}
              />
            ) : null}
            {pose ? <Skeleton pose={pose} box={box} /> : null}
            <View style={[styles.badge, clayStyle('card', 'sm')]}>
              <AppText variant="caption" tone="muted" style={styles.badgeText}>
                Camera stays on your phone
              </AppText>
            </View>
          </View>
        </ClaySurface>
      </SensorGate>
    </MissionShell>
  );
}

/** Maps landmarks onto the preview (center-cropped, mirrored for the front camera). */
function Skeleton({ pose, box }: { pose: PoseEvent; box: { width: number; height: number } }) {
  if (box.width === 0 || pose.width === 0) return null;
  const scale = Math.max(box.width / pose.width, box.height / pose.height);
  const offsetX = (box.width - pose.width * scale) / 2;
  const offsetY = (box.height - pose.height * scale) / 2;

  const toScreen = (landmark: PoseLandmark) => ({
    left: offsetX + (1 - landmark.x) * pose.width * scale - DOT / 2,
    top: offsetY + landmark.y * pose.height * scale - DOT / 2,
  });

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {pose.landmarks
        .filter((landmark) => DRAWN_JOINTS.has(landmark.type) && landmark.p >= 0.5)
        .map((landmark) => (
          <View key={landmark.type} style={[styles.dot, toScreen(landmark)]} />
        ))}
    </View>
  );
}

const DOT = 12;

const styles = StyleSheet.create({
  frame: {
    flex: 1,
    minHeight: 340,
    padding: spacing.md + spacing.xxs,
  },
  camera: {
    flex: 1,
    borderRadius: 30,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
    boxShadow: insetShadow,
  },
  badge: {
    position: 'absolute',
    top: spacing.md,
    left: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + spacing.xxs,
    borderRadius: radius.sm,
  },
  badgeText: {
    fontSize: 12,
  },
  dot: {
    position: 'absolute',
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    backgroundColor: colors.peach,
    borderWidth: 2,
    borderColor: colors.onAccent,
  },
});
