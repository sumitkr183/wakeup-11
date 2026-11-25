import { Accelerometer } from 'expo-sensors';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { IconCircle } from '@/components/ui/icon-circle';
import { clayShadow, colors, fonts, spacing } from '@/constants/theme';
import type { MissionLevel } from '@/lib/database.types';

import { MissionShell, type MissionShellProps } from './mission-shell';
import { createShakeTracker, type ShakeState } from './shake-detector';

type Props = MissionShellProps & {
  target: number;
  level: MissionLevel;
  onProgress: (fraction: number) => void;
};

export function ShakeMission({ target, level, onProgress, ...shell }: Props) {
  const [tracker] = useState(() => createShakeTracker({ target, level }));
  const [state, setState] = useState<ShakeState>({ count: 0, target, done: false });
  const [available, setAvailable] = useState(true);
  const { onComplete } = shell;

  useEffect(() => {
    if (state.done) return;
    let cancelled = false;
    void Accelerometer.isAvailableAsync().then((isAvailable) => {
      if (!cancelled) setAvailable(isAvailable);
    });
    Accelerometer.setUpdateInterval(20);
    const subscription = Accelerometer.addListener((reading) => {
      const next = tracker.feed(reading, Date.now());
      setState((previous) => (previous.count === next.count ? previous : next));
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [state.done, tracker]);

  useEffect(() => {
    onProgress(state.count / state.target);
  }, [onProgress, state.count, state.target]);

  useEffect(() => {
    if (state.done) onComplete('shake');
  }, [onComplete, state.done]);

  const remaining = state.target - state.count;
  const status = !available
    ? { text: 'This phone has no motion sensor. Use “Can’t do it?” below.', tone: 'danger' as const }
    : state.done
      ? { text: 'Done! You are awake', tone: 'success' as const }
      : state.count === 0
        ? { text: 'Shake it hard!', tone: 'accent' as const }
        : { text: `${remaining} more`, tone: 'success' as const };

  return (
    <MissionShell
      {...shell}
      progressValue={state.count}
      progressTotal={state.target}
      progressLabel={`${state.count} / ${state.target}`}
      status={status.text}
      statusTone={status.tone}>
      <View style={styles.stage}>
        <IconCircle name="shake" size={120} variant="pink" />
        <AppText style={styles.count} accessibilityLabel={`${state.count} shakes`}>
          {state.count}
        </AppText>
        <AppText tone="muted">Big, fast shakes. Hold the phone tight.</AppText>
      </View>
    </MissionShell>
  );
}

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.xl,
    borderRadius: 40,
    backgroundColor: colors.surface,
    boxShadow: clayShadow('card'),
  },
  count: {
    fontSize: 88,
    fontFamily: fonts.display,
    // No negative letterSpacing: Android cuts off the right edge of the last digit.
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
});
