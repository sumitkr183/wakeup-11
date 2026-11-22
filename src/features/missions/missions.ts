import type { IconName } from '@/components/ui/icon';
import type { AwakeMethod, MissionLevel, WakeMission } from '@/lib/database.types';

import WakeupMissions, { SpotCameraView } from '../../../modules/wakeup-missions';
import { hasPhotoSpot } from './photo-spot';

export type ActiveMission = Exclude<WakeMission, 'none'>;

type MissionInfo = {
  label: string;
  icon: IconName;
  /** Seconds (dance, sing), shakes, squats, sums, or 1 for the photo, per level. */
  targets: Record<MissionLevel, number>;
  /** Needs the native camera / mic module (Android development build). */
  needsNative: boolean;
  short: (target: number) => string;
  instruction: (target: number) => string;
  /** One line for the mission picker. */
  description: string;
  /** What each level means, e.g. "20 sec" or "3 medium". */
  amount: (level: MissionLevel) => string;
  tips: readonly string[];
  /** Setup time before a stalled mission rings again. */
  graceMs?: number;
  /** How long without progress before the alarm rings again. */
  idleMs?: number;
};

const DEFAULT_GRACE_MS = 15_000;
const DEFAULT_IDLE_MS = 10_000;

export const MISSIONS: Record<ActiveMission, MissionInfo> = {
  dance: {
    label: 'Dance',
    icon: 'dance',
    targets: { easy: 10, normal: 20, hard: 45 },
    needsNative: true,
    short: (target) => `Dance ${target} sec`,
    instruction: (target) => `Dance for ${target} seconds`,
    description: 'Camera watches your full body. Keep moving until the bar fills. Waving one hand does not count.',
    amount: (level) => `${MISSIONS.dance.targets[level]} sec`,
    tips: ['Prop phone up', 'Step back 2 m', 'Move it all'],
  },
  sing: {
    label: 'Sing',
    icon: 'mic',
    targets: { easy: 5, normal: 10, hard: 20 },
    needsNative: true,
    short: (target) => `Sing ${target} sec`,
    instruction: (target) => `Sing a note for ${target} seconds`,
    description: 'Mic listens for a real sung note. Hold it until the bar fills. Talking or noise does not count.',
    amount: (level) => `${MISSIONS.sing.targets[level]} sec`,
    tips: ['Any comfortable note', 'Hold it steady', 'Talking doesn’t count'],
  },
  shake: {
    label: 'Shake',
    icon: 'shake',
    targets: { easy: 20, normal: 40, hard: 80 },
    needsNative: false,
    short: (target) => `Shake ${target}×`,
    instruction: (target) => `Shake your phone ${target} times`,
    description: 'Shake your phone hard. Gentle wiggles do not count.',
    amount: (level) => `${MISSIONS.shake.targets[level]} shakes`,
    tips: ['Hold it tight', 'Big, fast shakes', 'Gentle wiggles don’t count'],
  },
  squats: {
    label: 'Squats',
    icon: 'squats',
    targets: { easy: 5, normal: 10, hard: 20 },
    needsNative: true,
    short: (target) => `${target} squats`,
    instruction: (target) => `Do ${target} squats`,
    description: 'Prop the phone up. The camera counts full squats: down until your knees bend, then all the way up.',
    amount: (level) => `${MISSIONS.squats.targets[level]} squats`,
    tips: ['Prop phone up', 'Step back so your feet show', 'Go low, stand tall'],
  },
  math: {
    label: 'Math',
    icon: 'math',
    targets: { easy: 3, normal: 3, hard: 5 },
    needsNative: false,
    short: (target) => `Solve ${target} sums`,
    instruction: (target) => `Solve ${target} sums`,
    description: 'Solve sums to stop the alarm. A wrong answer adds one more.',
    amount: (level) => `${MISSIONS.math.targets[level]} ${level === 'easy' ? 'easy' : level === 'normal' ? 'medium' : 'hard'}`,
    tips: ['Wrong answer adds one more', 'Take your time'],
    // Working out a sum takes longer than a dance move.
    idleMs: 30_000,
  },
  photo: {
    label: 'Photo',
    icon: 'photo',
    targets: { easy: 1, normal: 1, hard: 1 },
    needsNative: true,
    short: () => 'Photo of your spot',
    instruction: () => 'Point the camera at your spot',
    description:
      'Point the camera at the spot you saved, like your bathroom sink. Get out of bed to find it. Nothing is recorded.',
    amount: (level) => (level === 'easy' ? 'Close match' : level === 'normal' ? 'Good match' : 'Exact match'),
    tips: ['Get out of bed', 'Turn the light on', 'Frame it like you saved it'],
    // Time to walk to the spot.
    graceMs: 60_000,
    idleMs: 45_000,
  },
};

/** Picker order, matching the design's 3 × 2 grid. */
export const ACTIVE_MISSIONS = ['dance', 'sing', 'shake', 'squats', 'math', 'photo'] as const satisfies readonly ActiveMission[];

export const MISSION_LEVELS = [
  { value: 'easy', label: 'Easy' },
  { value: 'normal', label: 'Normal' },
  { value: 'hard', label: 'Hard' },
] as const satisfies readonly { value: MissionLevel; label: string }[];

/** Typed to stop the alarm when someone can't do the mission (ill, injured). Friends see it was used. */
export const BACKUP_PHRASE = 'I am awake and getting up';

export function missionGraceMs(mission: ActiveMission): number {
  return MISSIONS[mission].graceMs ?? DEFAULT_GRACE_MS;
}

export function missionIdleMs(mission: ActiveMission): number {
  return MISSIONS[mission].idleMs ?? DEFAULT_IDLE_MS;
}

export function missionTarget(mission: ActiveMission, level: MissionLevel): number {
  return MISSIONS[mission].targets[level];
}

/** e.g. "Dance 20 sec"; `null` when the wake-up has no mission. */
export function missionSummary(mission: WakeMission, level: MissionLevel): string | null {
  if (mission === 'none') return null;
  return MISSIONS[mission].short(missionTarget(mission, level));
}

/**
 * Dance, sing, squats and photo need the Android camera / mic module; photo
 * also needs a saved spot. Elsewhere they fall back to shake.
 */
export function isMissionAvailable(mission: ActiveMission): boolean {
  if (MISSIONS[mission].needsNative && WakeupMissions === null) return false;
  if (mission === 'photo' && (SpotCameraView === null || !hasPhotoSpot())) return false;
  return true;
}

export function playableMission(mission: ActiveMission): ActiveMission {
  return isMissionAvailable(mission) ? mission : 'shake';
}

/** Why a mission isn't playable here, for the ring screen. */
export function unavailableReason(mission: ActiveMission): string | null {
  if (isMissionAvailable(mission)) return null;
  if (MISSIONS[mission].needsNative && WakeupMissions === null) {
    return `${MISSIONS[mission].label} needs the Android app, so it’s a shake mission here.`;
  }
  if (mission === 'photo' && SpotCameraView === null) {
    return 'Photo missions need the latest app update, so it’s a shake mission today.';
  }
  return 'You haven’t saved a photo spot yet, so it’s a shake mission today.';
}

/** For live status, e.g. "Awake · 5:47 · danced". */
export function awakeMethodLabel(method: AwakeMethod | null): string | null {
  switch (method) {
    case 'dance':
      return 'danced';
    case 'sing':
      return 'sang';
    case 'shake':
      return 'shook it';
    case 'squats':
      return 'did squats';
    case 'math':
      return 'solved math';
    case 'photo':
      return 'found their spot';
    case 'backup':
      return 'used backup phrase';
    default:
      return null;
  }
}
