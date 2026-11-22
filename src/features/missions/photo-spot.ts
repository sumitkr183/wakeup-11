import type { MissionLevel } from '../../lib/database.types';

// The photo mission's "spot" is a 16 x 16 brightness grid of what the camera
// saw when the member saved it (see SpotCameraView). It is matched against
// live camera frames at ring time. Only the grid is kept, on this phone.
// The matching below is pure logic, so it can be tuned with recorded grids.

export const GRID_SIZE = 16;
const STORAGE_KEY = 'wakeup11.photoSpot.v1';

export type PhotoSpot = {
  /** GRID_SIZE² brightness values, 0..1, row by row. */
  grid: number[];
  /** e.g. "Bathroom sink". */
  label: string;
  savedAt: string;
};

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function getPhotoSpot(): PhotoSpot | null {
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const spot = JSON.parse(raw) as PhotoSpot;
    return Array.isArray(spot.grid) && spot.grid.length === GRID_SIZE * GRID_SIZE ? spot : null;
  } catch {
    return null;
  }
}

export function hasPhotoSpot(): boolean {
  return getPhotoSpot() !== null;
}

export function savePhotoSpot(grid: number[], label: string): PhotoSpot {
  const spot: PhotoSpot = { grid, label: label.trim() || 'My spot', savedAt: new Date().toISOString() };
  storage()?.setItem(STORAGE_KEY, JSON.stringify(spot));
  return spot;
}

export function clearPhotoSpot(): void {
  storage()?.removeItem(STORAGE_KEY);
}

/** Minimum similarity (-1..1) to count as the same spot, per level. */
export const MATCH_THRESHOLDS: Record<MissionLevel, number> = {
  easy: 0.55,
  normal: 0.65,
  hard: 0.75,
};

/** How long the match has to hold, so a lucky frame doesn't count. */
export const MATCH_HOLD_MS = 1_500;

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function std(values: readonly number[], average = mean(values)): number {
  return Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length);
}

/** Pearson correlation: ignores overall brightness, so a lamp vs daylight still matches. */
function correlation(a: readonly number[], b: readonly number[]): number {
  const meanA = mean(a);
  const meanB = mean(b);
  const stdA = std(a, meanA);
  const stdB = std(b, meanB);
  if (stdA < 1e-6 || stdB < 1e-6) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - meanA) * (b[i] - meanB);
  return sum / (a.length * stdA * stdB);
}

/** Horizontal and vertical brightness changes: the edges and shapes in the scene. */
function gradients(grid: readonly number[]): number[] {
  const out: number[] = [];
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      const value = grid[y * GRID_SIZE + x];
      if (x < GRID_SIZE - 1) out.push(grid[y * GRID_SIZE + x + 1] - value);
      if (y < GRID_SIZE - 1) out.push(grid[(y + 1) * GRID_SIZE + x] - value);
    }
  }
  return out;
}

/** 3 × 3 box blur, so a phone held a little differently still lines up. */
function blur(grid: readonly number[]): number[] {
  const out: number[] = [];
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= GRID_SIZE || ny >= GRID_SIZE) continue;
          sum += grid[ny * GRID_SIZE + nx];
          count++;
        }
      }
      out.push(sum / count);
    }
  }
  return out;
}

/** -1..1; about 0.8+ for the same spot framed the same way, near 0 for an unrelated scene. */
export function spotSimilarity(saved: readonly number[], live: readonly number[]): number {
  if (saved.length !== live.length || saved.length !== GRID_SIZE * GRID_SIZE) return 0;
  const a = blur(saved);
  const b = blur(live);
  return 0.5 * correlation(a, b) + 0.5 * correlation(gradients(a), gradients(b));
}

export type SpotQuality = 'ok' | 'tooDark' | 'tooPlain';

/**
 * A spot has to be lit and have some detail. A dark room or a blank wall
 * would match almost anything.
 */
export function spotQuality(grid: readonly number[]): SpotQuality {
  const average = mean(grid);
  if (average < 0.08) return 'tooDark';
  if (std(grid, average) < 0.05) return 'tooPlain';
  return 'ok';
}

export type SpotMatchState = {
  similarity: number;
  heldMs: number;
  done: boolean;
};

/** Feeds live frames; done once the match holds for MATCH_HOLD_MS. */
export function createSpotMatcher({ saved, level }: { saved: readonly number[]; level: MissionLevel }) {
  const threshold = MATCH_THRESHOLDS[level];
  let heldMs = 0;
  let lastT: number | null = null;
  let done = false;

  function feed(live: readonly number[], t: number): SpotMatchState {
    const dt = lastT === null ? 0 : Math.min(Math.max(t - lastT, 0), 500);
    lastT = t;
    const similarity = spotSimilarity(saved, live);
    const matching = similarity >= threshold && spotQuality(live) !== 'tooDark';
    heldMs = matching ? heldMs + dt : 0;
    if (heldMs >= MATCH_HOLD_MS) done = true;
    return { similarity, heldMs: Math.min(heldMs, MATCH_HOLD_MS), done };
  }

  return { feed, threshold };
}
