import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { AwakeMethod, MissionLevel } from '@/lib/database.types';

import { DanceMission } from './dance-mission';
import { MathMission } from './math-mission';
import type { MissionShellProps } from './mission-shell';
import {
  missionGraceMs,
  missionIdleMs,
  MISSIONS,
  missionTarget,
  playableMission,
  type ActiveMission,
} from './missions';
import { PhotoMission } from './photo-mission';
import { ShakeMission } from './shake-mission';
import { SingMission } from './sing-mission';
import { SquatsMission } from './squats-mission';

type Props = {
  mission: ActiveMission;
  level: MissionLevel;
  /** True while the check-in is being sent. */
  completing: boolean;
  completionError: string | null;
  onRetryCompletion: () => void;
  onStopWithoutCheckIn: () => void;
  /**
   * The alarm should ring while this is true: the mission stalled (no progress
   * for a few seconds) or the member left the app. It goes quiet again as soon
   * as they make progress.
   */
  onIdleChange: (idle: boolean) => void;
  onComplete: (method: AwakeMethod) => void;
  /** Open the first mission on the backup phrase ("Can't move right now?"). */
  startWithBackup?: boolean;
};

/** Runs one wake-up mission and decides when the alarm should ring again. */
export function MissionRunner({
  mission,
  level,
  completing,
  completionError,
  onRetryCompletion,
  onStopWithoutCheckIn,
  onIdleChange,
  onComplete,
  startWithBackup = false,
}: Props) {
  const [current, setCurrent] = useState(() => playableMission(mission));
  // Only the first mission opens on the backup phrase, not one swapped to later.
  const [backupFirst, setBackupFirst] = useState(startWithBackup);
  const [idle, setIdle] = useState(false);
  const progress = useRef({ fraction: 0, idleAt: Number.POSITIVE_INFINITY });
  const completed = useRef(false);

  // Give people time to get set up whenever a mission starts.
  useEffect(() => {
    progress.current = { fraction: 0, idleAt: Date.now() + missionGraceMs(current) };
  }, [current]);

  const handleProgress = useCallback(
    (fraction: number) => {
      if (fraction > progress.current.fraction) {
        progress.current = { fraction, idleAt: Date.now() + missionIdleMs(current) };
        setIdle(false);
      }
    },
    [current],
  );

  useEffect(() => {
    const check = () => {
      if (completed.current) {
        setIdle(false);
        return;
      }
      const away = AppState.currentState !== 'active';
      setIdle(away || Date.now() > progress.current.idleAt);
    };
    const timer = setInterval(check, 1_000);
    const subscription = AppState.addEventListener('change', check);
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    onIdleChange(idle);
  }, [idle, onIdleChange]);

  const handleComplete = useCallback(
    (method: AwakeMethod) => {
      if (completed.current) return;
      completed.current = true;
      setIdle(false);
      onComplete(method);
    },
    [onComplete],
  );

  const target = missionTarget(current, level);
  const shell: MissionShellProps = {
    mission: current,
    title: MISSIONS[current].instruction(target),
    ringing: idle,
    completing,
    completionError,
    onRetryCompletion,
    onStopWithoutCheckIn,
    onSwap: (next) => {
      setBackupFirst(false);
      setCurrent(next);
    },
    onComplete: handleComplete,
    startWithBackup: backupFirst,
  };

  // `key` restarts the detector from zero after a swap.
  switch (current) {
    case 'dance':
      return <DanceMission key="dance" {...shell} target={target} level={level} onProgress={handleProgress} />;
    case 'sing':
      return <SingMission key="sing" {...shell} target={target} level={level} onProgress={handleProgress} />;
    case 'squats':
      return <SquatsMission key="squats" {...shell} target={target} level={level} onProgress={handleProgress} />;
    case 'math':
      return <MathMission key="math" {...shell} target={target} level={level} onProgress={handleProgress} />;
    case 'photo':
      return <PhotoMission key="photo" {...shell} target={target} level={level} onProgress={handleProgress} />;
    case 'shake':
    default:
      return <ShakeMission key="shake" {...shell} target={target} level={level} onProgress={handleProgress} />;
  }
}
