import type { MissionLevel } from '../../lib/database.types';

// Pure logic, no React Native imports, so it can be unit-tested.

/** Accelerometer reading in g (1 g = gravity), as expo-sensors reports it. */
export type Acceleration = { x: number; y: number; z: number };

/** Peak acceleration that counts as one shake. Resting is 1 g. */
export const SHAKE_THRESHOLDS: Record<MissionLevel, number> = {
  easy: 1.6,
  normal: 1.9,
  hard: 2.3,
};

/** Must drop back near resting before the next shake counts. */
const REARM_BELOW_G = 1.3;
const MIN_SHAKE_INTERVAL_MS = 150;

export type ShakeState = { count: number; target: number; done: boolean };

export function createShakeTracker({ target, level }: { target: number; level: MissionLevel }) {
  const threshold = SHAKE_THRESHOLDS[level];
  let count = 0;
  let armed = true;
  let lastShakeAt = -Infinity;

  function feed({ x, y, z }: Acceleration, t: number): ShakeState {
    const magnitude = Math.hypot(x, y, z);
    if (armed && magnitude >= threshold && t - lastShakeAt >= MIN_SHAKE_INTERVAL_MS) {
      count = Math.min(target, count + 1);
      lastShakeAt = t;
      armed = false;
    } else if (magnitude < REARM_BELOW_G) {
      armed = true;
    }
    return { count, target, done: count >= target };
  }

  return { feed };
}

/**
 * Detects the phone itself moving (someone waving it at the camera instead of
 * dancing). True if any reading in the last `windowMs` was far from 1 g.
 */
export function createPhoneMotionGuard({ toleranceG = 0.35, windowMs = 600 } = {}) {
  let lastJoltAt = -Infinity;
  return {
    feed({ x, y, z }: Acceleration, t: number): boolean {
      if (Math.abs(Math.hypot(x, y, z) - 1) > toleranceG) lastJoltAt = t;
      return t - lastJoltAt < windowMs;
    },
    isMoving(t: number): boolean {
      return t - lastJoltAt < windowMs;
    },
  };
}
