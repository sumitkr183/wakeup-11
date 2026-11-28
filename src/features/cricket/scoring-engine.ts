import type { CricketEventKind, CricketTeamSide } from '../../lib/database.types';

// Pure logic, no React or Supabase imports. Every phone (the umpire's and every
// viewer's) replays the same event list through `replay()`, so everyone sees
// the same score. The umpire's pad also uses `tryEvent()` to check a tap
// before queueing it. Rules ported from cricket-handoff/screens/Scoring.html.
//
// Run the tests with: npm test

export type Side = CricketTeamSide;
export type InningsNo = 1 | 2;
export type Extra = 'wd' | 'nb' | 'b';
export type HowOut = 'Bowled' | 'Caught' | 'LBW' | 'Run out' | 'Stumped' | 'Hit wicket';
export type EndReason = 'overs' | 'all_out' | 'target' | 'declared' | 'rain' | 'time';

export const HOW_OUT: readonly HowOut[] = ['Bowled', 'Caught', 'LBW', 'Run out', 'Stumped', 'Hit wicket'];
/** Dismissals credited to the bowler. */
const BOWLER_WICKETS: readonly HowOut[] = ['Bowled', 'Caught', 'LBW', 'Stumped', 'Hit wicket'];

export type SetupPayload = { striker: string; non_striker: string; bowler: string };
/**
 * `runs`: off the bat, or byes run for `extra: 'b'`, or extra runs run on a
 * wide. A wide or no ball adds 1 more on top. `extra` and `wicket` are optional.
 */
export type BallPayload = { runs: number; extra?: Extra | null; wicket?: { out_id: string; how: HowOut } | null };
export type PlayerPayload = { user_id: string };
export type EndInningsPayload = { reason?: EndReason };

/** One row of `cricket_events` (the fields the engine needs). */
export type CricketEvent = {
  innings: InningsNo;
  seq: number;
  kind: CricketEventKind;
  /** Untrusted JSON from the server: validated during the replay. */
  payload: unknown;
};

export type MatchConfig = {
  overs: number;
  lastManStands: boolean;
  /** Players per side, the common player counted in both. */
  teamSizes: Record<Side, number>;
  battingFirst: Side;
  /** Optional: user ids per side (the common player in both). When given, players are checked against it. */
  rosters?: Record<Side, readonly string[]>;
};

export type BatterLine = {
  id: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: { how: HowOut; bowler: string | null } | null;
  /** Retired hurt and not back (yet). Not a wicket; the score is kept. */
  retired: boolean;
};

export type BowlerLine = {
  id: string;
  /** Legal balls. */
  balls: number;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
  maidens: number;
};

export type BallMark = { label: string; tone: 'dot' | 'run' | 'boundary' | 'wicket' | 'extra' };

/** What the umpire has to record next. */
export type NextStep =
  | { kind: 'setup' }
  | { kind: 'ball' }
  /** `exclude`: a batter who just retired can't come straight back. */
  | { kind: 'new_batter'; end: 'striker' | 'non_striker'; exclude: string | null }
  /** `exclude`: the last over's bowler can't bowl two in a row. */
  | { kind: 'new_bowler'; exclude: string | null }
  | { kind: 'done' };

export type InningsState = {
  number: InningsNo;
  battingSide: Side;
  bowlingSide: Side;
  teamSize: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  /** e.g. "4.2" */
  oversText: string;
  /** Runs per over. */
  runRate: number;
  striker: string | null;
  nonStriker: string | null;
  bowler: string | null;
  /**
   * The bowler while their over still has balls to come (null between overs).
   * A common player bowling this over can't also come in to bat.
   */
  bowlerBusy: string | null;
  /** Last man standing: one batter, no strike changes. */
  alone: boolean;
  /** In the order they came in. */
  batters: BatterLine[];
  /** In the order they first bowled. */
  bowlers: BowlerLine[];
  /** Balls of the current over (kept until the next bowler starts). */
  thisOver: BallMark[];
  extras: { wides: number; noBalls: number; byes: number; total: number };
  next: NextStep;
  done: boolean;
  endReason: EndReason | null;
  /** The innings ended by the rules but no `end_innings` event is stored yet: send one. */
  needsEndMarker: boolean;
  lastSeq: number;
};

export type MatchResult =
  | { kind: 'won'; winner: Side; by: 'runs' | 'wickets'; margin: number }
  | { kind: 'tie' };

export type ScoreState = {
  /** The 1st innings, plus the 2nd once the 1st is over. */
  innings: InningsState[];
  current: InningsState;
  /** Set once the 1st innings is over. */
  target: number | null;
  /** While the 2nd innings is in play (or about to start). */
  chase: { need: number; ballsLeft: number; requiredRate: number | null } | null;
  result: MatchResult | null;
  /** Where the next event goes. */
  nextEvent: { innings: InningsNo; seq: number };
  /** The last stored event (for Undo), or null. */
  lastEvent: { innings: InningsNo; seq: number } | null;
  /** Events that broke a rule and were skipped. Empty unless something went wrong. */
  rejected: { innings: InningsNo; seq: number; reason: string }[];
};

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

type Work = InningsState & {
  /** Everyone who has come in to bat this innings. */
  batted: Set<string>;
  /** Wicket on the over's last ball: swap ends once the new batter is in. */
  pendingOverSwap: boolean;
  /** Runs the bowler conceded this over (for maidens). */
  overRunsByBowler: number;
};

class RuleError extends Error {}

function fail(reason: string): never {
  throw new RuleError(reason);
}

export function oversText(balls: number): string {
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

function other(side: Side): Side {
  return side === 'A' ? 'B' : 'A';
}

function newInnings(number: InningsNo, battingSide: Side, match: MatchConfig): Work {
  return {
    number,
    battingSide,
    bowlingSide: other(battingSide),
    teamSize: Math.max(1, match.teamSizes[battingSide]),
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    oversText: '0.0',
    runRate: 0,
    striker: null,
    nonStriker: null,
    bowler: null,
    bowlerBusy: null, // worked out in publicInnings()
    alone: false,
    batters: [],
    bowlers: [],
    thisOver: [],
    extras: { wides: 0, noBalls: 0, byes: 0, total: 0 },
    next: { kind: 'setup' },
    done: false,
    endReason: null,
    needsEndMarker: false,
    lastSeq: 0,
    batted: new Set(),
    pendingOverSwap: false,
    overRunsByBowler: 0,
  };
}

function cloneWork(w: Work): Work {
  return {
    ...w,
    batters: w.batters.map((b) => ({ ...b, out: b.out && { ...b.out } })),
    bowlers: w.bowlers.map((b) => ({ ...b })),
    thisOver: [...w.thisOver],
    extras: { ...w.extras },
    next: { ...w.next },
    batted: new Set(w.batted),
  };
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function asObject(payload: unknown): Record<string, unknown> {
  return payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
}

function batter(w: Work, id: string): BatterLine {
  let line = w.batters.find((b) => b.id === id);
  if (!line) {
    line = { id, runs: 0, balls: 0, fours: 0, sixes: 0, out: null, retired: false };
    w.batters.push(line);
    w.batted.add(id);
  }
  return line;
}

function bowlerLine(w: Work, id: string): BowlerLine {
  let line = w.bowlers.find((b) => b.id === id);
  if (!line) {
    line = { id, balls: 0, runs: 0, wickets: 0, wides: 0, noBalls: 0, maidens: 0 };
    w.bowlers.push(line);
  }
  return line;
}

function checkRoster(match: MatchConfig, side: Side, id: string, role: string) {
  if (match.rosters && !match.rosters[side].includes(id)) fail(`${role}_not_in_team`);
}

/** Players who could still come in, besides `exclude`. */
function candidateCount(w: Work, exclude: string | null): number {
  const unbatted = Math.max(0, w.teamSize - w.batted.size);
  const waiting = w.batters.filter(
    (b) => b.retired && !b.out && b.id !== exclude && b.id !== w.striker && b.id !== w.nonStriker,
  ).length;
  return unbatted + waiting;
}

function finish(w: Work, reason: EndReason) {
  w.done = true;
  w.endReason = reason;
  w.next = { kind: 'done' };
  w.pendingOverSwap = false;
}

function swapEnds(w: Work) {
  if (w.striker && w.nonStriker) [w.striker, w.nonStriker] = [w.nonStriker, w.striker];
}

function overComplete(w: Work): boolean {
  return w.legalBalls > 0 && w.legalBalls % 6 === 0;
}

/** After the over's last ball, once both ends are filled: swap ends and ask for the next bowler. */
function endOver(w: Work) {
  swapEnds(w);
  w.next = { kind: 'new_bowler', exclude: w.bowler };
}

/**
 * A batter left the crease (out or retired). Ask for the next one, or let the
 * survivor bat alone (last man stands), or end the innings.
 */
function afterLeave(w: Work, end: 'striker' | 'non_striker', retiredId: string | null, match: MatchConfig) {
  if (end === 'striker') w.striker = null;
  else w.nonStriker = null;

  if (candidateCount(w, retiredId) > 0) {
    w.alone = false;
    w.next = { kind: 'new_batter', end, exclude: retiredId };
    return;
  }
  const survivor = w.striker ?? w.nonStriker;
  if (match.lastManStands && survivor) {
    w.striker = survivor;
    w.nonStriker = null;
    w.alone = true;
    w.next = { kind: 'ball' };
    return;
  }
  finish(w, 'all_out');
}

function addBallMark(w: Work, ball: BallPayload) {
  const runs = ball.runs;
  if (ball.wicket) w.thisOver.push({ label: 'W', tone: 'wicket' });
  else if (ball.extra === 'wd') w.thisOver.push({ label: runs ? `Wd+${runs}` : 'Wd', tone: 'extra' });
  else if (ball.extra === 'nb') w.thisOver.push({ label: runs ? `Nb+${runs}` : 'Nb', tone: 'extra' });
  else if (ball.extra === 'b') w.thisOver.push({ label: `${runs}b`, tone: 'extra' });
  else w.thisOver.push({ label: String(runs), tone: runs === 4 || runs === 6 ? 'boundary' : runs ? 'run' : 'dot' });
}

function parseBall(payload: unknown): BallPayload {
  const p = asObject(payload);
  const runs = p.runs;
  if (typeof runs !== 'number' || !Number.isInteger(runs) || runs < 0 || runs > 7) fail('invalid_runs');
  const extra = p.extra ?? null;
  if (extra !== null && extra !== 'wd' && extra !== 'nb' && extra !== 'b') fail('invalid_extra');
  let wicket: BallPayload['wicket'] = null;
  if (p.wicket != null) {
    const wk = asObject(p.wicket);
    if (!isId(wk.out_id) || !HOW_OUT.includes(wk.how as HowOut)) fail('invalid_wicket');
    wicket = { out_id: wk.out_id, how: wk.how as HowOut };
  }
  return { runs, extra, wicket };
}

function applyBall(w: Work, payload: unknown, target: number | null, match: MatchConfig) {
  if (w.next.kind !== 'ball') fail(`expected_${w.next.kind}`);
  const ball = parseBall(payload);
  const striker = w.striker;
  const bowler = w.bowler;
  if (!striker || !bowler) fail('no_striker');

  const { runs, extra, wicket } = ball;
  const legal = extra !== 'wd' && extra !== 'nb';
  const penalty = legal ? 0 : 1;

  if (wicket) {
    const atStriker = wicket.out_id === striker;
    const atNon = !!w.nonStriker && wicket.out_id === w.nonStriker;
    if (!atStriker && !atNon) fail('out_batter_not_at_crease');
    if (atNon && wicket.how !== 'Run out') fail('non_striker_only_run_out');
    if (extra === 'nb' && wicket.how !== 'Run out') fail('only_run_out_off_no_ball');
    if (extra === 'wd' && !['Run out', 'Stumped', 'Hit wicket'].includes(wicket.how)) fail('not_out_off_wide');
    if (extra === 'b' && wicket.how !== 'Run out') fail('only_run_out_on_byes');
  }

  // Team total and extras
  const total = runs + penalty;
  w.runs += total;
  if (extra === 'wd') {
    w.extras.wides += total;
    w.extras.total += total;
  } else if (extra === 'nb') {
    w.extras.noBalls += 1;
    w.extras.total += 1;
  } else if (extra === 'b') {
    w.extras.byes += runs;
    w.extras.total += runs;
  }

  // Batter: every ball but a wide counts as faced; runs only off the bat.
  const s = batter(w, striker);
  if (extra !== 'wd') s.balls += 1;
  if (extra === null || extra === 'nb') {
    s.runs += runs;
    if (runs === 4) s.fours += 1;
    if (runs === 6) s.sixes += 1;
  }

  // Bowler: byes aren't the bowler's runs.
  const b = bowlerLine(w, bowler);
  const conceded = extra === 'b' ? 0 : total;
  b.runs += conceded;
  w.overRunsByBowler += conceded;
  if (extra === 'wd') b.wides += 1;
  if (extra === 'nb') b.noBalls += 1;
  if (legal) {
    b.balls += 1;
    w.legalBalls += 1;
  }
  addBallMark(w, ball);

  // Strike: odd runs swap ends (not after a wicket: the new batter takes the
  // dismissed batter's end; the umpire can correct with swap_strike).
  if (!wicket && runs % 2 === 1) swapEnds(w);

  const lastBallOfOver = legal && overComplete(w);
  if (lastBallOfOver && w.overRunsByBowler === 0) b.maidens += 1;

  if (target !== null && w.runs >= target) {
    // The match ends on the ball the target is reached, even a wide.
    if (wicket) {
      recordWicket(w, wicket, bowler);
      if (wicket.out_id === w.striker) w.striker = null;
      else w.nonStriker = null;
    }
    finish(w, 'target');
    return;
  }

  if (wicket) {
    recordWicket(w, wicket, bowler);
    afterLeave(w, wicket.out_id === striker ? 'striker' : 'non_striker', null, match);
  }

  if (!w.done && w.legalBalls >= match.overs * 6) {
    finish(w, 'overs');
    return;
  }
  if (w.done || !lastBallOfOver) return;

  // afterLeave() may have changed w.next since the check at the top.
  const next: NextStep = w.next as NextStep;
  if (next.kind === 'new_batter') w.pendingOverSwap = true;
  else endOver(w);
}

function recordWicket(w: Work, wicket: NonNullable<BallPayload['wicket']>, bowler: string) {
  w.wickets += 1;
  const line = batter(w, wicket.out_id);
  line.out = { how: wicket.how, bowler: BOWLER_WICKETS.includes(wicket.how) ? bowler : null };
  line.retired = false;
  if (BOWLER_WICKETS.includes(wicket.how)) bowlerLine(w, bowler).wickets += 1;
}

function applyEvent(w: Work, event: CricketEvent, target: number | null, match: MatchConfig) {
  const p = asObject(event.payload);

  if (event.kind === 'end_innings') {
    if (!w.done) {
      const reason = p.reason;
      finish(w, reason === 'rain' || reason === 'time' || reason === 'declared' ? reason : 'declared');
    }
    w.needsEndMarker = false;
    return;
  }
  if (w.done) fail('innings_over');

  switch (event.kind) {
    case 'setup': {
      if (w.next.kind !== 'setup') fail('already_set_up');
      const { striker, non_striker: non, bowler } = p;
      if (!isId(striker) || !isId(non) || !isId(bowler)) fail('invalid_setup');
      if (striker === non) fail('same_batter_twice');
      if (w.teamSize < 2) fail('team_too_small');
      checkRoster(match, w.battingSide, striker, 'batter');
      checkRoster(match, w.battingSide, non, 'batter');
      checkRoster(match, w.bowlingSide, bowler, 'bowler');
      if (bowler === striker || bowler === non) fail('bowler_is_batting');
      batter(w, striker);
      batter(w, non);
      bowlerLine(w, bowler);
      w.striker = striker;
      w.nonStriker = non;
      w.bowler = bowler;
      w.next = { kind: 'ball' };
      return;
    }
    case 'ball':
      applyBall(w, event.payload, target, match);
      return;
    case 'new_batter': {
      const next = w.next;
      if (next.kind !== 'new_batter') fail(`expected_${next.kind}`);
      const id = p.user_id;
      if (!isId(id)) fail('invalid_player');
      checkRoster(match, w.battingSide, id, 'batter');
      if (id === next.exclude) fail('retired_cannot_return_yet');
      if (id === w.striker || id === w.nonStriker) fail('already_batting');
      // A common player can't bat while still bowling this over, unless nobody else is left.
      if (id === w.bowler && !w.pendingOverSwap && candidateCount(w, next.exclude) > 1) fail('bowling_this_over');
      const existing = w.batters.find((b) => b.id === id);
      if (existing?.out) fail('already_out');
      if (existing && !existing.retired) fail('already_batting');
      if (!existing && w.batted.size >= w.teamSize) fail('nobody_left_to_bat');

      batter(w, id).retired = false;
      if (next.end === 'striker') w.striker = id;
      else w.nonStriker = id;

      // The other end is empty too (the lone batter was out): fill it or bat alone.
      if (!w.striker || !w.nonStriker) {
        if (candidateCount(w, null) > 0) {
          w.next = { kind: 'new_batter', end: w.striker ? 'non_striker' : 'striker', exclude: null };
          return;
        }
        w.striker = w.striker ?? w.nonStriker;
        w.nonStriker = null;
        w.alone = true;
      } else {
        w.alone = false;
      }
      if (w.pendingOverSwap) {
        w.pendingOverSwap = false;
        endOver(w);
      } else {
        w.next = { kind: 'ball' };
      }
      return;
    }
    case 'retire': {
      if (w.next.kind !== 'ball') fail(`expected_${w.next.kind}`);
      const id = p.user_id;
      if (!isId(id) || (id !== w.striker && id !== w.nonStriker)) fail('retiring_batter_not_at_crease');
      batter(w, id).retired = true;
      w.alone = false;
      afterLeave(w, id === w.striker ? 'striker' : 'non_striker', id, match);
      return;
    }
    case 'new_bowler': {
      const next = w.next;
      if (next.kind !== 'new_bowler') fail(`expected_${next.kind}`);
      const id = p.user_id;
      if (!isId(id)) fail('invalid_player');
      checkRoster(match, w.bowlingSide, id, 'bowler');
      if (id === next.exclude) fail('same_bowler_twice_in_a_row');
      if (id === w.striker || id === w.nonStriker) fail('bowler_is_batting');
      bowlerLine(w, id);
      w.bowler = id;
      w.thisOver = [];
      w.overRunsByBowler = 0;
      w.next = { kind: 'ball' };
      return;
    }
    case 'swap_strike': {
      if (w.next.kind !== 'ball' && w.next.kind !== 'new_bowler') fail(`expected_${w.next.kind}`);
      if (!w.striker || !w.nonStriker) fail('batting_alone');
      swapEnds(w);
      return;
    }
    default:
      fail('unknown_kind');
  }
}

function publicInnings(w: Work): InningsState {
  return {
    number: w.number,
    battingSide: w.battingSide,
    bowlingSide: w.bowlingSide,
    teamSize: w.teamSize,
    runs: w.runs,
    wickets: w.wickets,
    legalBalls: w.legalBalls,
    oversText: oversText(w.legalBalls),
    runRate: w.legalBalls ? (w.runs * 6) / w.legalBalls : 0,
    striker: w.striker,
    nonStriker: w.nonStriker,
    bowler: w.bowler,
    bowlerBusy: w.bowler && !w.pendingOverSwap && w.next.kind !== 'new_bowler' && !w.done ? w.bowler : null,
    alone: w.alone,
    batters: w.batters,
    bowlers: w.bowlers,
    thisOver: w.thisOver,
    extras: w.extras,
    next: w.next,
    done: w.done,
    endReason: w.endReason,
    needsEndMarker: w.needsEndMarker,
    lastSeq: w.lastSeq,
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Replays every event (both innings, any order) into the current score. */
export function replay(events: readonly CricketEvent[], match: MatchConfig): ScoreState {
  const sorted = [...events].sort((a, b) => a.innings - b.innings || a.seq - b.seq);
  const first = newInnings(1, match.battingFirst, match);
  let second: Work | null = null;
  const rejected: ScoreState['rejected'] = [];
  const seen = new Set<string>();
  let lastEvent: ScoreState['lastEvent'] = null;
  let firstMarked = false;

  for (const event of sorted) {
    const key = `${event.innings}:${event.seq}`;
    if (seen.has(key)) {
      rejected.push({ innings: event.innings, seq: event.seq, reason: 'duplicate_seq' });
      continue;
    }
    seen.add(key);
    lastEvent = { innings: event.innings, seq: event.seq };

    let work: Work;
    let target: number | null = null;
    if (event.innings === 1) {
      work = first;
      work.lastSeq = event.seq;
      if (firstMarked) {
        rejected.push({ innings: 1, seq: event.seq, reason: 'innings_over' });
        continue;
      }
    } else {
      if (!first.done) {
        rejected.push({ innings: 2, seq: event.seq, reason: 'first_innings_not_over' });
        continue;
      }
      second ??= newInnings(2, other(match.battingFirst), match);
      second.lastSeq = event.seq;
      work = second;
      target = first.runs + 1;
    }

    // Work on a copy, so a broken event leaves no half-applied changes.
    const draft = cloneWork(work);
    try {
      applyEvent(draft, event, target, match);
    } catch (error) {
      if (!(error instanceof RuleError)) throw error;
      rejected.push({ innings: event.innings, seq: event.seq, reason: error.message });
      continue;
    }
    if (event.innings === 1) {
      Object.assign(first, draft);
      if (event.kind === 'end_innings') firstMarked = true;
    } else {
      Object.assign(work, draft);
    }
  }

  first.needsEndMarker = first.done && !firstMarked;
  if (first.done) second ??= newInnings(2, other(match.battingFirst), match);
  if (second) second.needsEndMarker = second.done && !sorted.some((e) => e.innings === 2 && e.kind === 'end_innings');

  const innings = [publicInnings(first), ...(second ? [publicInnings(second)] : [])];
  const current = second && firstMarked ? innings[1] : innings[0];
  const target = first.done ? first.runs + 1 : null;

  let chase: ScoreState['chase'] = null;
  let result: MatchResult | null = null;
  if (second && target !== null) {
    if (second.done) {
      result = matchResult(first, second, target, match);
    } else {
      const ballsLeft = match.overs * 6 - second.legalBalls;
      const need = target - second.runs;
      chase = { need, ballsLeft, requiredRate: ballsLeft > 0 ? (need * 6) / ballsLeft : null };
    }
  }

  const nextInnings: InningsNo = firstMarked ? 2 : 1;
  return {
    innings,
    current,
    target,
    chase,
    result,
    nextEvent: { innings: nextInnings, seq: (nextInnings === 1 ? first.lastSeq : (second?.lastSeq ?? 0)) + 1 },
    lastEvent,
    rejected,
  };
}

function matchResult(first: Work, second: Work, target: number, match: MatchConfig): MatchResult {
  if (second.runs >= target) {
    const wicketsInHand = second.teamSize - second.wickets - (match.lastManStands ? 0 : 1);
    return { kind: 'won', winner: second.battingSide, by: 'wickets', margin: Math.max(0, wicketsInHand) };
  }
  if (second.runs === target - 1) return { kind: 'tie' };
  return { kind: 'won', winner: first.battingSide, by: 'runs', margin: target - 1 - second.runs };
}

/**
 * Checks one more event against the rules. The umpire's pad calls this before
 * queueing a tap; `state` is the score with the event applied.
 */
export function tryEvent(
  events: readonly CricketEvent[],
  event: Omit<CricketEvent, 'innings' | 'seq'>,
  match: MatchConfig,
): { ok: true; event: CricketEvent; state: ScoreState } | { ok: false; reason: string } {
  const before = replay(events, match);
  const full: CricketEvent = { ...event, ...before.nextEvent };
  const state = replay([...events, full], match);
  const broken = state.rejected.find((r) => r.innings === full.innings && r.seq === full.seq);
  return broken ? { ok: false, reason: broken.reason } : { ok: true, event: full, state };
}

/** "Team Arjun won by 3 wickets", "Team Rohan won by 1 run", "It's a tie!" */
export function resultText(result: MatchResult, sideName: (side: Side) => string): string {
  if (result.kind === 'tie') return "It's a tie!";
  const unit = result.by === 'runs' ? 'run' : 'wicket';
  return `${sideName(result.winner)} won by ${result.margin} ${unit}${result.margin === 1 ? '' : 's'}`;
}

/** Highest scorers first (ties: fewer balls first). */
export function topBatters(innings: InningsState, count: number): BatterLine[] {
  return [...innings.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls).slice(0, count);
}

/**
 * Who can come in now, from the batting side's roster: never batted, or
 * retired hurt and allowed back (`returning`, shown as "back 12*").
 */
export function battersAvailable(
  innings: InningsState,
  roster: readonly string[],
): { id: string; returning: boolean; runs: number }[] {
  if (innings.next.kind !== 'new_batter') return [];
  const exclude = innings.next.exclude;
  const lines = new Map(innings.batters.map((b) => [b.id, b]));
  const full = innings.batters.length >= innings.teamSize;
  const options = roster.flatMap((id): { id: string; returning: boolean; runs: number }[] => {
    if (id === exclude || id === innings.striker || id === innings.nonStriker) return [];
    const line = lines.get(id);
    if (!line) return full ? [] : [{ id, returning: false, runs: 0 }];
    return line.retired && !line.out ? [{ id, returning: true, runs: line.runs }] : [];
  });
  // The common player bowling this over only comes in when nobody else can.
  const others = options.filter((o) => o.id !== innings.bowlerBusy);
  return others.length ? others : options;
}

/** Who can bowl the next over, from the fielding side's roster. */
export function bowlersAvailable(innings: InningsState, roster: readonly string[]): string[] {
  const exclude = innings.next.kind === 'new_bowler' ? innings.next.exclude : null;
  return roster.filter((id) => id !== exclude && id !== innings.striker && id !== innings.nonStriker);
}

/** A bowler's overs as scorecards print them: "2" for whole overs, "2.3" mid-over. */
export function bowlerOvers(balls: number): string {
  return balls % 6 === 0 ? String(balls / 6) : oversText(balls);
}

/** Bowling figures, e.g. "2-0-14-1" or "2.3-0-18-1" (overs-maidens-runs-wickets). */
export function bowlingFigures(line: BowlerLine): string {
  return `${bowlerOvers(line.balls)}-${line.maidens}-${line.runs}-${line.wickets}`;
}
