import type { MissionLevel } from '../../lib/database.types';

// Pure logic, no React Native imports, so it can be unit-tested.

export type PitchSample = { hz: number; clarity: number; rms: number };

/**
 * Minimum loudness (RMS of samples in -1..1) for a sung note. Normal speaking
 * at arm's length is about 0.02–0.05; a quiet hum under a blanket is below 0.01.
 */
export const SING_THRESHOLDS: Record<MissionLevel, { minRms: number }> = {
  easy: { minRms: 0.008 },
  normal: { minRms: 0.015 },
  hard: { minRms: 0.03 },
};

/** YIN clarity above this means a clear, periodic tone (a note, not noise). */
const MIN_CLARITY = 0.8;
const MIN_HZ = 75;
const MAX_HZ = 1100;
/** A note must stay within a semitone of where it started... */
const MAX_DRIFT_CENTS = 100;
/** ...for this long before it counts. Speech rarely holds one pitch this long. */
const MIN_RUN_MS = 500;
/** Short dropouts (a breath, a crackle) don't break the note. */
const MAX_GAP_MS = 300;
const MAX_FRAME_GAP_MS = 250;
const REFERENCE_FRAMES = 8;

export type SingStatus = 'quiet' | 'noisy' | 'wobbly' | 'singing' | 'done';

export type SingState = {
  status: SingStatus;
  progressMs: number;
  targetMs: number;
  /** Current pitch in Hz, or 0 when there's no clear note. */
  hz: number;
  /** 0..1 loudness for a live meter. */
  level: number;
  done: boolean;
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function createSingTracker({ targetSeconds, level }: { targetSeconds: number; level: MissionLevel }) {
  const { minRms } = SING_THRESHOLDS[level];
  const targetMs = targetSeconds * 1000;
  let progressMs = 0;
  let lastT: number | null = null;
  let runStart: number | null = null;
  let runPitches: number[] = [];
  let lastVoicedAt = -Infinity;
  let counting = false;

  function resetRun() {
    runStart = null;
    runPitches = [];
    counting = false;
  }

  function feed(sample: PitchSample, t: number): SingState {
    const dt = lastT === null ? 0 : Math.min(Math.max(t - lastT, 0), MAX_FRAME_GAP_MS);
    lastT = t;

    const loud = sample.rms >= minRms;
    const voiced = loud && sample.clarity >= MIN_CLARITY && sample.hz >= MIN_HZ && sample.hz <= MAX_HZ;

    let status: SingStatus = loud ? 'noisy' : 'quiet';

    if (voiced) {
      if (runStart !== null && t - lastVoicedAt > MAX_GAP_MS) resetRun();

      if (runStart !== null) {
        const reference = median(runPitches.slice(-REFERENCE_FRAMES));
        const cents = Math.abs(1200 * Math.log2(sample.hz / reference));
        if (cents > MAX_DRIFT_CENTS) resetRun();
      }

      if (runStart === null) runStart = t;
      runPitches.push(sample.hz);
      lastVoicedAt = t;

      const runMs = t - runStart;
      if (counting) {
        progressMs += dt;
      } else if (runMs >= MIN_RUN_MS) {
        // The note proved steady: count the time it took to prove it, too.
        counting = true;
        progressMs += runMs;
      }
      status = counting ? 'singing' : 'wobbly';
    } else if (runStart !== null && t - lastVoicedAt <= MAX_GAP_MS) {
      // Brief dropout inside a note.
      status = counting ? 'singing' : 'wobbly';
    } else {
      resetRun();
    }

    progressMs = Math.min(progressMs, targetMs);
    const done = progressMs >= targetMs;

    return {
      status: done ? 'done' : status,
      progressMs,
      targetMs,
      hz: voiced ? sample.hz : 0,
      level: Math.min(1, sample.rms / (minRms * 4)),
      done,
    };
  }

  return { feed };
}
