import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { ClaySurface } from '@/components/ui/clay-surface';
import { clay, colors, fonts, spacing } from '@/constants/theme';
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
/** Voiced bars cycle through these clay colours. */
const BAR_COLORS = [clay.sky, clay.lilac, clay.pink, clay.mint] as const;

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
        <ClaySurface rounded={40} style={styles.stage}>
          <AppText variant="overline" tone="muted">
            Hold any note
          </AppText>
          <ClaySurface variant="sky" rounded={75} style={styles.disc}>
            <AppText
              style={[styles.note, { opacity: state.hz > 0 ? 1 : 0.6 }]}
              numberOfLines={1}
              adjustsFontSizeToFit>
              {state.hz > 0 ? noteName(state.hz) : 'Aaa'}
            </AppText>
          </ClaySurface>
          <ClaySurface
            variant="inset"
            rounded={32}
            style={styles.meter}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants">
            {Array.from({ length: HISTORY }, (_, index) => {
              const sample = history[index - (HISTORY - history.length)];
              const height = 6 + Math.round((sample?.level ?? 0) * 70);
              return (
                <View
                  key={index}
                  style={[
                    styles.bar,
                    {
                      height,
                      backgroundColor: sample?.voiced ? BAR_COLORS[index % BAR_COLORS.length] : colors.surfacePressed,
                    },
                  ]}
                />
              );
            })}
          </ClaySurface>
          <AppText variant="caption" tone="muted">
            Mic stays on your phone. Nothing is recorded.
          </AppText>
        </ClaySurface>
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
    padding: spacing.lg + spacing.xs,
  },
  disc: {
    width: 150,
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  note: {
    fontSize: 52,
    fontFamily: fonts.display,
    color: colors.onClay,
  },
  meter: {
    alignSelf: 'stretch',
    height: 120,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: spacing.md,
    overflow: 'hidden',
  },
  bar: {
    width: 7,
    borderRadius: 4,
    boxShadow: 'inset -2px -2px 4px rgba(0,0,0,0.08), inset 2px 2px 4px rgba(255,255,255,0.7)',
  },
});
