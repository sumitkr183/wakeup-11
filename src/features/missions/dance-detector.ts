import type { MissionLevel } from '../../lib/database.types';

// Pure logic, no React Native imports, so it can be unit-tested and tuned
// with recorded landmark data.

/** A pose landmark, normalised to 0..1 of the upright camera image. */
export type Landmark = { type: number; x: number; y: number; p: number };

/** ML Kit pose landmark types used here. */
const J = {
  nose: 0,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
} as const;

const ARM_JOINTS = [J.leftElbow, J.rightElbow, J.leftWrist, J.rightWrist] as const;
const LEG_JOINTS = [J.leftKnee, J.rightKnee, J.leftAnkle, J.rightAnkle] as const;
const HIP_CENTER = -1;

/**
 * How much movement counts as dancing, per second, in torso lengths.
 * "arms": how far elbows and wrists travel relative to the shoulders.
 * "legs": how far knees, ankles and hips travel (bouncing, stepping).
 * Tune these with friends; standing still measures about 0.05–0.1.
 */
export const DANCE_THRESHOLDS: Record<MissionLevel, { arms: number; legs: number }> = {
  easy: { arms: 0.35, legs: 0.12 },
  normal: { arms: 0.5, legs: 0.2 },
  hard: { arms: 0.7, legs: 0.3 },
};

const MIN_LIKELIHOOD = 0.5;
const WINDOW_MS = 1000;
const MAX_FRAME_GAP_MS = 250;
const MIN_VISIBLE_RATIO = 0.6;
const HANDS_UP_HOLD_MS = 800;

export type DanceStatus =
  | 'noBody' // nobody in frame
  | 'partialBody' // upper body only: step back
  | 'phoneMoving' // the phone itself is moving
  | 'handsUp' // halfway check: raise both hands
  | 'still'
  | 'armsOnly' // arms moving, legs still
  | 'dancing'
  | 'done';

export type DanceState = {
  status: DanceStatus;
  progressMs: number;
  targetMs: number;
  /** Movement over the last second, in torso lengths, for a live meter. */
  armsScore: number;
  legsScore: number;
  done: boolean;
};

type Sample = { t: number; visible: boolean; joints: Map<number, { x: number; y: number }> };

type Point = { x: number; y: number };

function mid(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Average distance each joint covered in the window (x range + y range). */
function movementScore(samples: Sample[], joints: readonly number[]): number {
  const ranges: number[] = [];
  for (const joint of joints) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let count = 0;
    for (const sample of samples) {
      const point = sample.joints.get(joint);
      if (!point) continue;
      count++;
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
    if (count >= 3) ranges.push(maxX - minX + (maxY - minY));
  }
  if (ranges.length < 2) return 0;
  return ranges.reduce((sum, value) => sum + value, 0) / ranges.length;
}

export function createDanceTracker({ targetSeconds, level }: { targetSeconds: number; level: MissionLevel }) {
  const thresholds = DANCE_THRESHOLDS[level];
  const targetMs = targetSeconds * 1000;
  const window: Sample[] = [];
  let progressMs = 0;
  let lastT: number | null = null;
  let challenge: 'none' | 'pending' | 'done' = 'none';
  let handsUpMs = 0;
  // Smoothed torso length. Dividing by the raw per-frame value would turn
  // landmark jitter into fake movement.
  let torsoEstimate: number | null = null;

  function feed(landmarks: Landmark[], t: number, options: { phoneMoving?: boolean } = {}): DanceState {
    const dt = lastT === null ? 0 : Math.min(Math.max(t - lastT, 0), MAX_FRAME_GAP_MS);
    lastT = t;

    const seen = new Map<number, Point>();
    for (const landmark of landmarks) {
      if (landmark.p >= MIN_LIKELIHOOD) seen.set(landmark.type, { x: landmark.x, y: landmark.y });
    }

    const leftShoulder = seen.get(J.leftShoulder);
    const rightShoulder = seen.get(J.rightShoulder);
    const leftHip = seen.get(J.leftHip);
    const rightHip = seen.get(J.rightHip);
    const hasShoulders = Boolean(leftShoulder && rightShoulder);
    const hasHips = Boolean(leftHip && rightHip);
    const hasKnee = seen.has(J.leftKnee) || seen.has(J.rightKnee);

    const joints = new Map<number, Point>();
    let visible = false;
    let shoulderCenter: Point | null = null;
    let torso = 0;

    if (leftShoulder && rightShoulder && leftHip && rightHip) {
      shoulderCenter = mid(leftShoulder, rightShoulder);
      const hipCenter = mid(leftHip, rightHip);
      const rawTorso = distance(shoulderCenter, hipCenter);
      torsoEstimate = torsoEstimate === null ? rawTorso : torsoEstimate + (rawTorso - torsoEstimate) * 0.1;
      torso = torsoEstimate;
      // Too small means the person is tiny in the frame (or a false detection).
      if (rawTorso >= 0.05) {
        visible = hasKnee;
        // Arms relative to the shoulders, so walking around doesn't count as arm movement.
        for (const joint of ARM_JOINTS) {
          const point = seen.get(joint);
          if (point) {
            joints.set(joint, { x: (point.x - shoulderCenter.x) / torso, y: (point.y - shoulderCenter.y) / torso });
          }
        }
        for (const joint of LEG_JOINTS) {
          const point = seen.get(joint);
          if (point) joints.set(joint, { x: point.x / torso, y: point.y / torso });
        }
        joints.set(HIP_CENTER, { x: hipCenter.x / torso, y: hipCenter.y / torso });
      }
    }

    window.push({ t, visible, joints });
    while (window.length > 0 && window[0].t < t - WINDOW_MS) window.shift();

    const visibleSamples = window.filter((sample) => sample.visible);
    const visibleRatio = visibleSamples.length / window.length;
    const armsScore = movementScore(visibleSamples, ARM_JOINTS);
    const legsScore = movementScore(visibleSamples, [...LEG_JOINTS, HIP_CENTER]);

    const bodyOk = visible && visibleRatio >= MIN_VISIBLE_RATIO;
    const armsMoving = armsScore >= thresholds.arms;
    const legsMoving = legsScore >= thresholds.legs;
    const phoneMoving = Boolean(options.phoneMoving);

    // Halfway check: both hands above the head. A recording can't follow a
    // prompt it doesn't know is coming.
    if (challenge === 'none' && progressMs >= targetMs / 2) challenge = 'pending';
    if (challenge === 'pending' && !phoneMoving) {
      const nose = seen.get(J.nose);
      const leftWrist = seen.get(J.leftWrist);
      const rightWrist = seen.get(J.rightWrist);
      const headLine = nose?.y ?? (shoulderCenter && torso > 0 ? shoulderCenter.y - torso * 0.3 : null);
      const handsUp = Boolean(
        leftWrist && rightWrist && headLine !== null && leftWrist.y < headLine && rightWrist.y < headLine,
      );
      handsUpMs = handsUp ? handsUpMs + dt : 0;
      if (handsUpMs >= HANDS_UP_HOLD_MS) challenge = 'done';
    }

    const dancing = bodyOk && armsMoving && legsMoving && !phoneMoving && challenge !== 'pending';
    if (dancing) progressMs = Math.min(targetMs, progressMs + dt);
    const done = progressMs >= targetMs;

    let status: DanceStatus;
    if (done) status = 'done';
    else if (phoneMoving) status = 'phoneMoving';
    else if (!hasShoulders) status = 'noBody';
    else if (!hasHips || !hasKnee || !bodyOk) status = 'partialBody';
    else if (challenge === 'pending') status = 'handsUp';
    else if (dancing) status = 'dancing';
    else if (armsMoving) status = 'armsOnly';
    else status = 'still';

    return { status, progressMs, targetMs, armsScore, legsScore, done };
  }

  return { feed };
}
