import { router } from 'expo-router';

import type { MatchStep } from './match-helpers';

const PATHS = {
  'pick-toss': '/cricket/[id]/pick-toss',
  draft: '/cricket/[id]/draft',
  teams: '/cricket/[id]/teams',
  umpires: '/cricket/[id]/umpires',
  toss: '/cricket/[id]/toss',
  score: '/cricket/[id]/score',
} as const satisfies Record<MatchStep, string>;

export function openMatchStep(matchId: string, step: MatchStep) {
  router.push({ pathname: PATHS[step], params: { id: matchId } });
}

/**
 * Opens what a tapped cricket push points at (data from private.send_cricket_push).
 * Returns false when it isn't a cricket push.
 */
export function openCricketNotification(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const { type, matchId, screen } = data as Record<string, unknown>;
  if (type !== 'cricket') return false;
  if (typeof matchId === 'string' && typeof screen === 'string' && Object.hasOwn(PATHS, screen)) {
    openMatchStep(matchId, screen as MatchStep);
  } else {
    router.push('/cricket');
  }
  return true;
}

/** Moves on to the next step without leaving a back-stack of finished steps. */
export function replaceMatchStep(matchId: string, step: MatchStep) {
  router.replace({ pathname: PATHS[step], params: { id: matchId } });
}
