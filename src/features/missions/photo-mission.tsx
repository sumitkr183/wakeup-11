import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { clayShadow, colors, radius, spacing } from '@/constants/theme';
import type { MissionLevel } from '@/lib/database.types';

import { SpotCameraView, type SpotFrameEvent } from '../../../modules/wakeup-missions';
import { MissionShell, type MissionShellProps } from './mission-shell';
import { createSpotMatcher, getPhotoSpot, MATCH_HOLD_MS, type SpotMatchState } from './photo-spot';
import { SensorGate } from './sensor-gate';
import { SpotPreview } from './spot-preview';

type Props = MissionShellProps & {
  target: number;
  level: MissionLevel;
  onProgress: (fraction: number) => void;
};

export function PhotoMission({ level, onProgress, ...shell }: Props) {
  // The ring screen only offers this mission when a spot is saved.
  const [spot] = useState(getPhotoSpot);
  const [matcher] = useState(() => (spot ? createSpotMatcher({ saved: spot.grid, level }) : null));
  const [state, setState] = useState<SpotMatchState>({ similarity: 0, heldMs: 0, done: false });
  const [cameraError, setCameraError] = useState<string | null>(null);
  const { onComplete } = shell;

  useEffect(() => {
    onProgress(state.heldMs / MATCH_HOLD_MS);
  }, [onProgress, state.heldMs]);

  useEffect(() => {
    if (state.done) onComplete('photo');
  }, [onComplete, state.done]);

  const handleFrame = ({ nativeEvent }: { nativeEvent: SpotFrameEvent }) => {
    if (!matcher || state.done) return;
    setState(matcher.feed(nativeEvent.grid, Date.now()));
  };

  const threshold = matcher?.threshold ?? 1;
  const closeness = Math.max(0, Math.min(1, state.similarity / threshold));
  const status = cameraError
    ? { text: "Camera isn't working. Swap to another mission.", tone: 'danger' as const }
    : !spot
      ? { text: 'No saved spot on this phone. Swap to another mission.', tone: 'danger' as const }
      : state.done
        ? { text: 'Found it! You are up and about.', tone: 'success' as const }
        : state.heldMs > 0
          ? { text: 'That’s it. Hold still…', tone: 'success' as const }
          : closeness > 0.7
            ? { text: 'Almost. Line it up like you saved it', tone: 'accent' as const }
            : { text: `Go to your spot: ${spot.label}`, tone: 'accent' as const };

  return (
    <MissionShell
      {...shell}
      progressValue={state.heldMs}
      progressTotal={MATCH_HOLD_MS}
      progressLabel={`${Math.round(closeness * 100)}% match`}
      status={status.text}
      statusTone={status.tone}>
      <SensorGate kind="camera">
        <View style={styles.camera}>
          {SpotCameraView ? (
            <SpotCameraView
              style={StyleSheet.absoluteFill}
              active={!state.done}
              onFrame={handleFrame}
              onCameraError={({ nativeEvent }) => setCameraError(nativeEvent.message)}
            />
          ) : null}
          <View style={styles.badge}>
            <AppText variant="caption" tone="muted">
              BACK CAMERA · nothing is saved
            </AppText>
          </View>
          {spot ? (
            <View style={styles.hint}>
              <SpotPreview grid={spot.grid} size={80} />
              <AppText variant="caption" tone="muted" style={styles.hintText}>
                {spot.label}
              </AppText>
            </View>
          ) : null}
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
  hint: {
    position: 'absolute',
    right: spacing.md,
    bottom: spacing.md,
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    boxShadow: clayShadow('card', 'sm'),
  },
  hintText: {
    maxWidth: 96,
    textAlign: 'center',
  },
});
