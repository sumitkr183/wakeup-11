import type { CricketPlayerSide, CricketTeamSide, Tables } from '../../lib/database.types';
import type { MatchConfig } from './scoring-engine';

// Pure helpers shared by the cricket screens: team names, rosters, whose pick
// it is, and which screen a match opens on. No React or Supabase imports.

export type CricketMatch = Tables<'cricket_matches'>;
export type MatchPlayer = Tables<'cricket_match_players'>;
/** Someone playing this one match who isn't on the app. Their id stands in for a user id. */
export type MatchGuest = Tables<'cricket_match_guests'>;
export type MatchWithPlayers = CricketMatch & { players: MatchPlayer[]; guests: MatchGuest[] };
/** player id → display name: teammates, plus a match's guests via `withGuestNames`. */
export type NameLookup = ReadonlyMap<string, string>;

/** The team's names plus this match's guests. */
export function withGuestNames(names: NameLookup, match: MatchWithPlayers): NameLookup {
  if (match.guests.length === 0) return names;
  const merged = new Map(names);
  for (const guest of match.guests) merged.set(guest.id, guest.name);
  return merged;
}

/** Everyone who can play in this match: teammates, then guests in the order they were added. */
export function candidateIds(memberIds: readonly string[], match: MatchWithPlayers): string[] {
  const guests = [...match.guests].sort((a, b) => a.created_at.localeCompare(b.created_at));
  return [...memberIds, ...guests.map((guest) => guest.id)];
}

export const SIDES: readonly CricketTeamSide[] = ['A', 'B'];

export function otherSide(side: CricketTeamSide): CricketTeamSide {
  return side === 'A' ? 'B' : 'A';
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

export function playerName(names: NameLookup, userId: string | null | undefined): string {
  if (!userId) return '—';
  return names.get(userId) ?? 'Former player';
}

export function captainOf(players: readonly MatchPlayer[], side: CricketTeamSide): MatchPlayer | undefined {
  return players.find((p) => p.is_captain && p.side === side);
}

export function umpireOf(players: readonly MatchPlayer[], side: CricketTeamSide): MatchPlayer | undefined {
  return players.find((p) => p.is_umpire && p.side === side);
}

/** "Team Rohan": named after the captain's first name (same as the server's pushes). */
export function sideName(players: readonly MatchPlayer[], names: NameLookup, side: CricketTeamSide): string {
  const captain = captainOf(players, side);
  const name = captain ? names.get(captain.user_id) : undefined;
  return name ? `Team ${firstName(name)}` : `Team ${side}`;
}

/** The captain's first name, e.g. "Arjun". */
export function captainName(players: readonly MatchPlayer[], names: NameLookup, side: CricketTeamSide): string {
  const captain = captainOf(players, side);
  return captain ? firstName(playerName(names, captain.user_id)) : `Captain ${side}`;
}

/** Captain first, then in draft order. The common player is in both, last. */
export function rosterOf(players: readonly MatchPlayer[], side: CricketTeamSide): MatchPlayer[] {
  const own = players
    .filter((p) => p.side === side)
    .sort((a, b) => Number(b.is_captain) - Number(a.is_captain) || (a.pick_no ?? 0) - (b.pick_no ?? 0));
  return [...own, ...players.filter((p) => p.side === 'C')];
}

export function commonPlayer(players: readonly MatchPlayer[]): MatchPlayer | undefined {
  return players.find((p) => p.side === 'C');
}

/** Input for the scoring engine. Null until bat/bowl is chosen. */
export function engineConfig(match: CricketMatch, players: readonly MatchPlayer[]): MatchConfig | null {
  if (!match.batting_first_side) return null;
  const rosters = {
    A: rosterOf(players, 'A').map((p) => p.user_id),
    B: rosterOf(players, 'B').map((p) => p.user_id),
  };
  return {
    overs: match.overs,
    lastManStands: match.last_man_stands,
    teamSizes: { A: rosters.A.length, B: rosters.B.length },
    battingFirst: match.batting_first_side,
    rosters,
  };
}

export type MyRole = {
  side: CricketPlayerSide | null;
  isCaptain: boolean;
  isUmpire: boolean;
  isAdmin: boolean;
};

export function myRole(players: readonly MatchPlayer[], userId: string, isAdmin: boolean): MyRole {
  const me = players.find((p) => p.user_id === userId);
  return { side: me?.side ?? null, isCaptain: !!me?.is_captain, isUmpire: !!me?.is_umpire, isAdmin };
}

export type DraftState = {
  /** Drafted players (not the captains), in pick order. */
  picks: MatchPlayer[];
  /** Whose pick it is, or null when the draft is over or stuck on the leftover. */
  turn: CricketTeamSide | null;
  /** Teammates and guests not picked yet. */
  pool: string[];
  /** Odd pool and one player left: common player, or give them to a team. */
  leftover: string | null;
  /** The team the leftover can join: the smaller one, or the side that picked second. */
  smallerSide: CricketTeamSide;
  lastPick: MatchPlayer | null;
  finished: boolean;
  /** Everyone in the draft: captains + pool at the start. */
  total: number;
};

export function draftState(
  match: CricketMatch,
  players: readonly MatchPlayer[],
  teamMemberIds: readonly string[],
): DraftState {
  const inMatch = new Set(players.map((p) => p.user_id));
  const pool = teamMemberIds.filter((id) => !inMatch.has(id));
  const picks = players.filter((p) => p.pick_no !== null).sort((a, b) => (a.pick_no ?? 0) - (b.pick_no ?? 0));
  const first = match.first_pick_side;
  const leftover = first && pool.length === 1 && picks.length % 2 === 0 ? pool[0] : null;
  const finished = match.status !== 'picking' || (first !== null && pool.length === 0);
  const turn =
    !first || finished || leftover ? null : picks.length % 2 === 0 ? first : otherSide(first);
  const a = players.filter((p) => p.side === 'A').length;
  const b = players.filter((p) => p.side === 'B').length;
  const smallerSide: CricketTeamSide = a < b ? 'A' : b < a ? 'B' : first ? otherSide(first) : 'B';
  return {
    picks,
    turn,
    pool,
    leftover,
    smallerSide,
    lastPick: picks.at(-1) ?? null,
    finished,
    total: players.filter((p) => p.is_captain).length + picks.length + pool.length,
  };
}

/** Undo rules, mirroring cricket_undo_pick on the server. */
export function canUndoPick(match: CricketMatch, players: readonly MatchPlayer[], draft: DraftState, role: MyRole) {
  const last = draft.lastPick;
  if (!last) return false;
  if (match.toss_winner_side || players.some((p) => p.is_umpire)) return false;
  if (match.status !== 'picking' && match.status !== 'ready') return false;
  if (role.isAdmin) return true;
  if (!role.isCaptain) return false;
  return last.side === 'C' || last.side === role.side;
}

export type MatchStep = 'pick-toss' | 'draft' | 'teams' | 'umpires' | 'toss' | 'score';

/** The screen a match opens on, from its status. */
export function matchStep(match: CricketMatch, players: readonly MatchPlayer[], isAdmin: boolean): MatchStep {
  switch (match.status) {
    case 'picking':
      return match.first_pick_side ? 'draft' : 'pick-toss';
    case 'ready': {
      const umpires = players.filter((p) => p.is_umpire).length;
      if (umpires < 2) return isAdmin ? 'umpires' : 'teams';
      return 'toss';
    }
    default:
      return 'score';
  }
}

/** One line for a match that isn't live yet, e.g. "Draft · Team Rohan to pick". */
export function setupLine(match: CricketMatch, players: readonly MatchPlayer[], names: NameLookup, memberIds: readonly string[]): string {
  const name = (side: CricketTeamSide) => sideName(players, names, side);
  if (match.status === 'picking') {
    if (!match.first_pick_side) return `Toss for first pick · ${captainName(players, names, 'B')} calls`;
    const draft = draftState(match, players, memberIds);
    if (draft.leftover) return 'Draft · one player left';
    return draft.turn ? `Draft · ${name(draft.turn)} to pick` : 'Draft';
  }
  if (match.status === 'ready') {
    if (players.filter((p) => p.is_umpire).length < 2) return 'Teams set · waiting for umpires';
    if (!match.toss_winner_side) return 'Ready for the toss';
    return `${name(match.toss_winner_side)} won the toss · choosing`;
  }
  return '';
}

/** Saved with the result by the scoring umpire. */
export type MatchSummary = { innings: { side: CricketTeamSide; runs: number; wickets: number; balls: number }[] };

export function readSummary(match: CricketMatch): MatchSummary | null {
  const raw = match.summary as unknown;
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as MatchSummary).innings)) return null;
  return raw as MatchSummary;
}

/** "142/6" for one side, from the saved summary. */
export function summaryScore(summary: MatchSummary | null, side: CricketTeamSide): string | null {
  const innings = summary?.innings.find((i) => i.side === side);
  return innings ? `${innings.runs}/${innings.wickets}` : null;
}

/** Wins per winning captain's first name, most wins first: "Rohan 3 · Arjun 2". */
export function seasonTally(matches: readonly MatchWithPlayers[], names: NameLookup): { name: string; wins: number }[] {
  const wins = new Map<string, number>();
  for (const match of matches) {
    if (match.status !== 'finished' || !match.winner_side) continue;
    const captain = captainOf(match.players, match.winner_side);
    const name = captain ? firstName(playerName(withGuestNames(names, match), captain.user_id)) : null;
    if (name) wins.set(name, (wins.get(name) ?? 0) + 1);
  }
  return [...wins.entries()].map(([name, count]) => ({ name, wins: count })).sort((a, b) => b.wins - a.wins);
}
