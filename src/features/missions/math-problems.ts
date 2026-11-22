import type { MissionLevel } from '../../lib/database.types';

// Pure logic for the math mission.

export type MathProblem = { text: string; answer: number };

/** A wrong answer adds one more sum, up to this many extra. */
export const MAX_EXTRA_SUMS = 5;

function randomInt(min: number, max: number, random: () => number): number {
  return min + Math.floor(random() * (max - min + 1));
}

/**
 * easy: 34 + 7 · normal: 47 + 38 or 82 − 29 · hard: 7 × 13 + 18.
 * Answers are never negative.
 */
export function makeProblem(level: MissionLevel, random: () => number = Math.random): MathProblem {
  switch (level) {
    case 'easy': {
      const a = randomInt(11, 49, random);
      const b = randomInt(3, 9, random);
      return { text: `${a} + ${b}`, answer: a + b };
    }
    case 'normal': {
      const a = randomInt(21, 89, random);
      const b = randomInt(12, 49, random);
      if (random() < 0.5 && a > b) return { text: `${a} − ${b}`, answer: a - b };
      return { text: `${a} + ${b}`, answer: a + b };
    }
    case 'hard':
    default: {
      const a = randomInt(3, 9, random);
      const b = randomInt(11, 19, random);
      const c = randomInt(11, 49, random);
      return { text: `${a} × ${b} + ${c}`, answer: a * b + c };
    }
  }
}

/** Parses what was typed; `null` if it isn't a whole number. */
export function parseAnswer(text: string): number | null {
  const cleaned = text.trim();
  if (!/^-?\d{1,5}$/.test(cleaned)) return null;
  return Number(cleaned);
}
