import type { MissionLevel } from '../../lib/database.types';
import type { Landmark } from './dance-detector';

// Pure logic, no React Native imports, so it can be tuned with recorded
// landmark data. Counts squats from ML Kit pose landmarks: the knee angle
// (hip–knee–ankle) has to drop below the level's depth, then come back up.

const J = {
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftShoulder: 11,
  rightShoulder: 12,
} as const;

/** Knee angle (degrees) that counts as "down", per level. Standing is about 170°. */
export const SQUAT_DEPTH: Record<MissionLevel, number> = {
  easy: 125,
  normal: 110,
  hard: 100,
};

/** Back above this angle counts as standing up again. */
const STANDING_ANGLE = 155;
const MIN_LIKELIHOOD = 0.5;
/** Faster than this is landmark jitter, not a squat. */
const MIN_REP_MS = 700;
const SMOOTHING = 0.35;

export type SquatStatus =
  | 'noBody' // nobody in frame
  | 'partialBody' // legs or feet out of frame: step back
  | 'phoneMoving' // the phone itself is moving
  | 'stand' // waiting at the top: go down
  | 'lower' // on the way down
  | 'up' // reached the bottom: stand up
  | 'done';

export type SquatState = {
  status: SquatStatus;
  count: number;
  target: number;
  /** Smoothed knee angle, degrees; null when the legs aren't visible. */
  kneeAngle: number | null;
  done: boolean;
};

type Point = { x: number; y: number };

/** Angle at b, in degrees, between b→a and b→c. Landmarks are 0..1 of the image, so pass its size. */
function angle(a: Point, b: Point, c: Point): number {
  const abx = a.x - b.x;
  const aby = a.y - b.y;
  const cbx = c.x - b.x;
  const cby = c.y - b.y;
  const dot = abx * cbx + aby * cby;
  const norm = Math.hypot(abx, aby) * Math.hypot(cbx, cby);
  if (norm === 0) return 180;
  return (Math.acos(Math.max(-1, Math.min(1, dot / norm))) * 180) / Math.PI;
}

export function createSquatTracker({ target, level }: { target: number; level: MissionLevel }) {
  const depth = SQUAT_DEPTH[level];
  let count = 0;
  let phase: 'up' | 'down' = 'up';
  let lastRepAt = -Infinity;
  let smoothed: number | null = null;

  function feed(
    landmarks: Landmark[],
    t: number,
    options: { phoneMoving?: boolean; aspect?: number } = {},
  ): SquatState {
    // Landmarks are normalised separately on x and y; scale x back so angles are true.
    const aspect = options.aspect ?? 1;
    const seen = new Map<number, Point>();
    for (const landmark of landmarks) {
      if (landmark.p >= MIN_LIKELIHOOD) seen.set(landmark.type, { x: landmark.x * aspect, y: landmark.y });
    }

    const hasShoulders = seen.has(J.leftShoulder) || seen.has(J.rightShoulder);
    const sides = [
      [seen.get(J.leftHip), seen.get(J.leftKnee), seen.get(J.leftAnkle)],
      [seen.get(J.rightHip), seen.get(J.rightKnee), seen.get(J.rightAnkle)],
    ].filter((side): side is [Point, Point, Point] => side.every(Boolean));

    let status: SquatStatus;
    if (count >= target) {
      status = 'done';
    } else if (options.phoneMoving) {
      status = 'phoneMoving';
    } else if (sides.length === 0) {
      smoothed = null;
      status = hasShoulders ? 'partialBody' : 'noBody';
    } else {
      const raw = sides.reduce((sum, [hip, knee, ankle]) => sum + angle(hip, knee, ankle), 0) / sides.length;
      smoothed = smoothed === null ? raw : smoothed + (raw - smoothed) * SMOOTHING;

      if (phase === 'up' && smoothed <= depth) {
        phase = 'down';
      } else if (phase === 'down' && smoothed >= STANDING_ANGLE && t - lastRepAt >= MIN_REP_MS) {
        phase = 'up';
        lastRepAt = t;
        count += 1;
      }

      if (count >= target) status = 'done';
      else if (phase === 'down') status = 'up';
      else if (smoothed < STANDING_ANGLE) status = 'lower';
      else status = 'stand';
    }

    return { status, count, target, kneeAngle: smoothed, done: count >= target };
  }

  return { feed };
}
