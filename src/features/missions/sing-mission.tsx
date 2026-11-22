import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { colors, fonts, radius, spacing } from '@/constants/theme';
import type { MissionLevel } from '@/lib/database.types';

import WakeupMissions, { type PitchFrame } from '../../../modules/wakeup-missions';
import { MissionShell, type MissionShellProps, type StatusTone } from './mission-shell';
import { SensorGate } from './sensor-gate';
import { createSingTracker, type SingState, type SingStatus } from './sing-detector';

type Props = MissionShellProps & {
  target: number;
  level: MissionLevel;
  onProgress: (fraction: number) => void;
};

const STATUS: Record<SingStatus, { text: string; tone: StatusTone }> = {
  quiet: { text: 'Louder! Sing “Aaaa”', tone: 'danger' },
  noisy: { text: 'That’s noise, not a note. Sing it', tone: 'accent' },
  wobbly: { text: 'Hold one note steady…', tone: 'accent' },
  singing: { text: 'Beautiful. Keep holding', tone: 'success' },
  done: { text: 'Done! You are awake', tone: 'success' },
};

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const HISTORY = 28;

function noteName(hz: number): string {
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

export function SingMission({ target, level, onProgress, ...shell }: Props) {
  const [tracker] = useState(() => createSingTracker({ targetSeconds: target, level }));
  const [state, setState] = useState<SingState>({
    status: 'quiet',
    progressMs: 0,
    targetMs: target * 1000,
    hz: 0,
    level: 0,
    done: false,
  });
  const [history, setHistory] = useState<{ level: number; voiced: boolean }[]>([]);
  const [micError, setMicError] = useState(false);
  const { onComplete } = shell;

  const handleFrame = (frame: PitchFrame) => {
    if (frame.error !== undefined) {
      setMicError(true);
      return;
    }
    const next = tracker.feed(frame, Date.now());
    setState(next);
    setHistory((previous) => [...previous.slice(-(HISTORY - 1)), { level: next.level, voiced: next.hz > 0 }]);
  };

  useEffect(() => {
    onProgress(state.progressMs / state.targetMs);
  }, [onProgress, state.progressMs, state.targetMs]);

  useEffect(() => {
    if (state.done) onComplete('sing');
  }, [onComplete, state.done]);

  const status = micError
    ? { text: "Microphone isn't working. Swap to another mission.", tone: 'danger' as const }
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
      <SensorGate kind="microphone">
        <PitchFeed active={!state.done} onFrame={handleFrame} />
        <View style={styles.stage}>
          <AppText variant="overline" tone="muted">
            Hold any note
          </AppText>
          <AppText style={[styles.note, { color: state.hz > 0 ? colors.accent : colors.textSubtle }]}>
            {state.hz > 0 ? noteName(state.hz) : 'Aaa'}
          </AppText>
          <View style={styles.meter} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {Array.from({ length: HISTORY }, (_, index) => {
              const sample = history[index - (HISTORY - history.length)];
              const height = 6 + Math.round((sample?.level ?? 0) * 70);
              return (
                <View
                  key={index}
                  style={[
                    styles.bar,
                    { height, backgroundColor: sample?.voiced ? colors.accent : colors.surfacePressed },
                  ]}
                />
              );
            })}
          </View>
          <AppText variant="caption" tone="subtle">
            Mic stays on your phone. Nothing is recorded.
          </AppText>
        </View>
      </SensorGate>
    </MissionShell>
  );
}

/** Listens to the microphone while mounted and `active`. Renders nothing. */
function PitchFeed({ active, onFrame }: { active: boolean; onFrame: (frame: PitchFrame) => void }) {
  const onFrameRef = useRef(onFrame);
  useEffect(() => {
    onFrameRef.current = onFrame;
  });

  useEffect(() => {
    if (!active || !WakeupMissions) return;
    const native = WakeupMissions;
    const subscription = native.addListener('onPitch', (frame) => onFrameRef.current(frame));
    native.startPitch();
    return () => {
      native.stopPitch();
      subscription.remove();
    };
  }, [active]);

  return null;
}

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.xl,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  note: {
    fontSize: 72,
    fontFamily: fonts.display,
    letterSpacing: -2,
  },
  meter: {
    height: 80,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  bar: {
    width: 6,
    borderRadius: 3,
  },
});
