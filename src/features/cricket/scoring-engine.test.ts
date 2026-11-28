// Run with: npm test (plain Node 22.18+ strips the types; no test framework needed).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  battersAvailable,
  bowlersAvailable,
  bowlingFigures,
  replay,
  resultText,
  topBatters,
  tryEvent,
  type BatterLine,
  type CricketEvent,
  type MatchConfig,
  type ScoreState,
} from './scoring-engine.ts';

// Team A bats first: a1..a6. Team B: b1..b6.
const A = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'];
const B = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'];

function config(over: Partial<MatchConfig> = {}): MatchConfig {
  return {
    overs: 2,
    lastManStands: true,
    teamSizes: { A: A.length, B: B.length },
    battingFirst: 'A',
    rosters: { A, B },
    ...over,
  };
}

/** A scorer that records events the way the umpire's pad does. */
function scorer(match: MatchConfig = config()) {
  const events: CricketEvent[] = [];
  const api = {
    events,
    get state(): ScoreState {
      return replay(events, match);
    },
    get inn() {
      return replay(events, match).current;
    },
    add(kind: CricketEvent['kind'], payload: unknown = {}) {
      const result = tryEvent(events, { kind, payload }, match);
      if (!result.ok) assert.fail(`${kind} ${JSON.stringify(payload)} rejected: ${result.reason}`);
      events.push(result.event);
      return api;
    },
    reject(kind: CricketEvent['kind'], payload: unknown, reason: string) {
      const result = tryEvent(events, { kind, payload }, match);
      assert.equal(result.ok, false, `${kind} should be rejected`);
      if (!result.ok) assert.equal(result.reason, reason);
      return api;
    },
    setup(striker: string, non: string, bowler: string) {
      return api.add('setup', { striker, non_striker: non, bowler });
    },
    runs(...list: number[]) {
      for (const runs of list) api.add('ball', { runs });
      return api;
    },
    extra(extra: 'wd' | 'nb' | 'b', runs = 0) {
      return api.add('ball', { runs, extra });
    },
    out(outId: string, how = 'Bowled', runs = 0) {
      return api.add('ball', { runs, wicket: { out_id: outId, how } });
    },
    batter(id: string) {
      return api.add('new_batter', { user_id: id });
    },
    bowler(id: string) {
      return api.add('new_bowler', { user_id: id });
    },
  };
  return api;
}

function line(state: ScoreState, id: string): BatterLine {
  const found = state.current.batters.find((b) => b.id === id);
  if (!found) assert.fail(`no batter ${id}`);
  return found;
}

describe('1. innings start', () => {
  it('needs a setup event first', () => {
    const s = scorer();
    assert.deepEqual(s.inn.next, { kind: 'setup' });
    s.reject('ball', { runs: 1 }, 'expected_setup');
    s.setup('a1', 'a2', 'b1');
    assert.equal(s.inn.striker, 'a1');
    assert.equal(s.inn.nonStriker, 'a2');
    assert.equal(s.inn.bowler, 'b1');
    assert.deepEqual(s.inn.next, { kind: 'ball' });
  });

  it('checks the setup', () => {
    const s = scorer();
    s.reject('setup', { striker: 'a1', non_striker: 'a1', bowler: 'b1' }, 'same_batter_twice');
    s.reject('setup', { striker: 'a1', non_striker: 'a2', bowler: 'a3' }, 'bowler_not_in_team');
    s.reject('setup', { striker: 'b1', non_striker: 'a2', bowler: 'b2' }, 'batter_not_in_team');
    s.reject('setup', { striker: 'a1' }, 'invalid_setup');
    s.setup('a1', 'a2', 'b1').reject('setup', { striker: 'a1', non_striker: 'a2', bowler: 'b1' }, 'already_set_up');
  });
});

describe('2. runs and extras', () => {
  it('odd runs swap strike, even runs do not', () => {
    const s = scorer().setup('a1', 'a2', 'b1');
    s.runs(1);
    assert.equal(s.inn.striker, 'a2');
    s.runs(2);
    assert.equal(s.inn.striker, 'a2');
    s.runs(3);
    assert.equal(s.inn.striker, 'a1');
    assert.equal(s.inn.runs, 6);
    assert.equal(s.inn.legalBalls, 3);
    assert.deepEqual([line(s.state, 'a1').runs, line(s.state, 'a2').runs], [1, 5]);
  });

  it('a bye counts for the team, not the batter, and swaps strike', () => {
    const s = scorer().setup('a1', 'a2', 'b1').extra('b', 1);
    assert.equal(s.inn.runs, 1);
    assert.equal(s.inn.extras.byes, 1);
    assert.equal(line(s.state, 'a1').runs, 0);
    assert.equal(line(s.state, 'a1').balls, 1);
    assert.equal(s.inn.striker, 'a2');
    assert.equal(s.inn.bowlers[0].runs, 0, 'byes are not the bowler’s runs');
  });

  it('wide and no ball: +1, not a legal ball, no strike change', () => {
    const s = scorer().setup('a1', 'a2', 'b1').extra('wd').extra('nb');
    assert.equal(s.inn.runs, 2);
    assert.equal(s.inn.legalBalls, 0);
    assert.equal(s.inn.striker, 'a1');
    assert.equal(line(s.state, 'a1').balls, 1, 'a no ball is faced, a wide is not');
    assert.deepEqual(s.inn.extras, { wides: 1, noBalls: 1, byes: 0, total: 2 });
    assert.equal(s.inn.bowlers[0].runs, 2);
    assert.deepEqual(
      s.inn.thisOver.map((b) => b.label),
      ['Wd', 'Nb'],
    );
  });

  it('counts fours and sixes, and rejects bad runs', () => {
    const s = scorer().setup('a1', 'a2', 'b1').runs(4, 6);
    assert.deepEqual([line(s.state, 'a1').fours, line(s.state, 'a1').sixes], [1, 1]);
    assert.deepEqual(
      s.inn.thisOver.map((b) => b.tone),
      ['boundary', 'boundary'],
    );
    s.reject('ball', { runs: 9 }, 'invalid_runs');
    s.reject('ball', { runs: 1, extra: 'lb' }, 'invalid_extra');
  });
});

describe('3. end of over', () => {
  it('swaps ends after 6 legal balls and asks for a different bowler', () => {
    const s = scorer().setup('a1', 'a2', 'b1').runs(0, 0, 0).extra('wd').runs(0, 0, 0);
    assert.equal(s.inn.legalBalls, 6);
    assert.equal(s.inn.oversText, '1.0');
    assert.equal(s.inn.striker, 'a2', 'ends swapped');
    assert.deepEqual(s.inn.next, { kind: 'new_bowler', exclude: 'b1' });
    s.reject('ball', { runs: 1 }, 'expected_new_bowler');
    s.reject('new_bowler', { user_id: 'b1' }, 'same_bowler_twice_in_a_row');
    s.reject('new_bowler', { user_id: 'a3' }, 'bowler_not_in_team');
    assert.deepEqual(bowlersAvailable(s.inn, B), ['b2', 'b3', 'b4', 'b5', 'b6']);
    assert.equal(s.inn.thisOver.length, 7, 'the finished over stays visible until the next bowler');
    s.bowler('b2');
    assert.equal(s.inn.bowler, 'b2');
    assert.deepEqual(s.inn.thisOver, []);
  });

  it('a single off the last ball keeps the striker on strike', () => {
    const s = scorer().setup('a1', 'a2', 'b1').runs(0, 0, 0, 0, 0, 1);
    assert.equal(s.inn.striker, 'a1');
  });

  it('counts a maiden and bowling figures', () => {
    const s = scorer().setup('a1', 'a2', 'b1').runs(0, 0, 0, 0, 0, 0);
    assert.equal(s.inn.bowlers[0].maidens, 1);
    assert.equal(bowlingFigures(s.inn.bowlers[0]), '1-1-0-0');
    assert.equal(bowlingFigures({ ...s.inn.bowlers[0], balls: 15 }), '2.3-1-0-0');
    s.bowler('b2').extra('wd').runs(0, 0, 0, 0, 0, 0);
    assert.equal(s.inn.bowlers[1].maidens, 0, 'a wide spoils the maiden');
  });
});

describe('4. wickets', () => {
  it('striker out: the new batter takes the striker end', () => {
    const s = scorer().setup('a1', 'a2', 'b1').runs(2).out('a1', 'Caught');
    assert.equal(s.inn.wickets, 1);
    assert.equal(s.inn.legalBalls, 2);
    assert.deepEqual(s.inn.next, { kind: 'new_batter', end: 'striker', exclude: null });
    s.reject('ball', { runs: 1 }, 'expected_new_batter');
    s.reject('new_batter', { user_id: 'a1' }, 'already_out');
    s.reject('new_batter', { user_id: 'a2' }, 'already_batting');
    s.batter('a3');
    assert.equal(s.inn.striker, 'a3');
    assert.equal(s.inn.nonStriker, 'a2');
    assert.deepEqual(line(s.state, 'a1').out, { how: 'Caught', bowler: 'b1' });
    assert.equal(s.inn.bowlers[0].wickets, 1);
  });

  it('the non-striker can only be out run out, and the bowler is not credited', () => {
    const s = scorer().setup('a1', 'a2', 'b1');
    s.reject('ball', { runs: 0, wicket: { out_id: 'a2', how: 'Bowled' } }, 'non_striker_only_run_out');
    s.reject('ball', { runs: 0, wicket: { out_id: 'a5', how: 'Run out' } }, 'out_batter_not_at_crease');
    s.reject('ball', { runs: 0, wicket: { out_id: 'a1', how: 'Retired' } }, 'invalid_wicket');
    s.out('a2', 'Run out');
    assert.deepEqual(s.inn.next, { kind: 'new_batter', end: 'non_striker', exclude: null });
    s.batter('a3');
    assert.equal(s.inn.nonStriker, 'a3');
    assert.equal(s.inn.striker, 'a1');
    assert.equal(s.inn.bowlers[0].wickets, 0);
    assert.equal(line(s.state, 'a1').balls, 1, 'the striker still faced the ball');
  });

  it('wicket off the last ball: ends swap after the new batter comes in', () => {
    const s = scorer().setup('a1', 'a2', 'b1').runs(0, 0, 0, 0, 0).out('a1');
    assert.equal(s.inn.next.kind, 'new_batter');
    s.batter('a3');
    assert.equal(s.inn.striker, 'a2', 'new batter came in at the striker end, then ends swapped');
    assert.equal(s.inn.nonStriker, 'a3');
    assert.deepEqual(s.inn.next, { kind: 'new_bowler', exclude: 'b1' });
  });

  it('only run outs off a no ball; stumped is fine off a wide', () => {
    const s = scorer().setup('a1', 'a2', 'b1');
    s.reject('ball', { runs: 0, extra: 'nb', wicket: { out_id: 'a1', how: 'Bowled' } }, 'only_run_out_off_no_ball');
    s.add('ball', { runs: 0, extra: 'wd', wicket: { out_id: 'a1', how: 'Stumped' } });
    assert.equal(s.inn.wickets, 1);
    assert.equal(s.inn.runs, 1);
    assert.equal(s.inn.legalBalls, 0);
  });
});

describe('5. retired hurt', () => {
  it('is not a wicket, keeps the score, and the batter can come back later', () => {
    const s = scorer().setup('a1', 'a2', 'b1').runs(4, 4, 4);
    s.add('retire', { user_id: 'a1' });
    assert.equal(s.inn.wickets, 0);
    assert.deepEqual(s.inn.next, { kind: 'new_batter', end: 'striker', exclude: 'a1' });
    s.reject('new_batter', { user_id: 'a1' }, 'retired_cannot_return_yet');
    assert.ok(!battersAvailable(s.inn, A).some((b) => b.id === 'a1'));
    s.batter('a3').out('a3');
    const options = battersAvailable(s.inn, A);
    assert.deepEqual(
      options.find((b) => b.id === 'a1'),
      { id: 'a1', returning: true, runs: 12 },
      'listed as "back 12*"',
    );
    s.batter('a1').runs(2);
    assert.equal(line(s.state, 'a1').runs, 14);
    assert.equal(line(s.state, 'a1').retired, false);
  });

  it('only a batter at the crease can retire', () => {
    scorer().setup('a1', 'a2', 'b1').reject('retire', { user_id: 'a4' }, 'retiring_batter_not_at_crease');
  });
});

describe('6. last man standing', () => {
  const three = (lastManStands: boolean) =>
    config({ lastManStands, teamSizes: { A: 3, B: 3 }, rosters: { A: ['a1', 'a2', 'a3'], B: ['b1', 'b2', 'b3'] } });

  it('on: the last batter bats alone, with no strike changes, until out', () => {
    const s = scorer(three(true)).setup('a1', 'a2', 'b1').out('a1').batter('a3').out('a3');
    assert.equal(s.inn.alone, true);
    assert.equal(s.inn.striker, 'a2');
    assert.equal(s.inn.nonStriker, null);
    s.runs(1);
    assert.equal(s.inn.striker, 'a2', 'no strike change on a single');
    s.reject('swap_strike', {}, 'batting_alone');
    s.runs(0, 0, 0);
    assert.equal(s.inn.legalBalls, 6);
    assert.equal(s.inn.striker, 'a2', 'still on strike after the over');
    s.bowler('b2').out('a2');
    assert.equal(s.inn.done, true);
    assert.equal(s.inn.endReason, 'all_out');
    assert.equal(s.inn.wickets, 3);
  });

  it('off: the innings ends one wicket earlier', () => {
    const s = scorer(three(false)).setup('a1', 'a2', 'b1').out('a1').batter('a3').out('a3');
    assert.equal(s.inn.done, true);
    assert.equal(s.inn.endReason, 'all_out');
    assert.equal(s.inn.wickets, 2);
  });

  it('a lone batter who is out lets a retired batter back in', () => {
    const s = scorer(three(true)).setup('a1', 'a2', 'b1').out('a1').batter('a3');
    s.add('retire', { user_id: 'a3' });
    assert.equal(s.inn.alone, true, 'nobody else can come in yet: a2 bats alone');
    s.out('a2');
    assert.deepEqual(s.inn.next, { kind: 'new_batter', end: 'striker', exclude: null });
    s.batter('a3');
    assert.equal(s.inn.alone, true);
    assert.equal(s.inn.striker, 'a3');
  });
});

describe('7. end of innings', () => {
  it('ends when the overs run out', () => {
    const s = scorer(config({ overs: 1 })).setup('a1', 'a2', 'b1').runs(1, 1, 1, 1, 1, 1);
    assert.equal(s.inn.done, true);
    assert.equal(s.inn.endReason, 'overs');
    assert.equal(s.inn.needsEndMarker, true, 'the pad should store an end_innings event');
    s.reject('ball', { runs: 1 }, 'innings_over');
    s.add('end_innings', { reason: 'overs' });
    assert.equal(s.state.innings[0].needsEndMarker, false);
  });

  it('a wicket off the very last ball ends the innings, no new batter', () => {
    const s = scorer(config({ overs: 1 })).setup('a1', 'a2', 'b1').runs(0, 0, 0, 0, 0).out('a1');
    assert.equal(s.state.innings[0].done, true);
    assert.equal(s.state.innings[0].endReason, 'overs');
  });

  it('the umpire can end it early (declared / rain / time)', () => {
    const s = scorer().setup('a1', 'a2', 'b1').runs(4).add('end_innings', { reason: 'rain' });
    assert.equal(s.state.innings[0].done, true);
    assert.equal(s.state.innings[0].endReason, 'rain');
    assert.equal(s.state.nextEvent.innings, 2);
  });

  it('2nd-innings events before the 1st innings is over are skipped', () => {
    const events: CricketEvent[] = [
      { innings: 1, seq: 1, kind: 'setup', payload: { striker: 'a1', non_striker: 'a2', bowler: 'b1' } },
      { innings: 2, seq: 1, kind: 'setup', payload: { striker: 'b1', non_striker: 'b2', bowler: 'a1' } },
    ];
    const state = replay(events, config());
    assert.deepEqual(state.rejected, [{ innings: 2, seq: 1, reason: 'first_innings_not_over' }]);
    assert.equal(state.innings.length, 1);
  });
});

describe('8. innings break', () => {
  it('sets the target and the chase', () => {
    const s = scorer().setup('a1', 'a2', 'b1').runs(4, 6, 1).add('end_innings', { reason: 'declared' });
    const st = s.state;
    assert.equal(st.target, 12);
    assert.deepEqual(st.chase, { need: 12, ballsLeft: 12, requiredRate: 6 });
    assert.equal(st.current.number, 2);
    assert.equal(st.current.battingSide, 'B');
    assert.deepEqual(st.current.next, { kind: 'setup' });
    assert.deepEqual(st.nextEvent, { innings: 2, seq: 1 });
    assert.deepEqual(
      topBatters(st.innings[0], 2).map((b) => [b.id, b.runs]),
      [
        ['a1', 11],
        ['a2', 0],
      ],
    );
  });

  it('before the end marker is stored, the current innings is still the 1st', () => {
    const s = scorer(config({ overs: 1 })).setup('a1', 'a2', 'b1').runs(0, 0, 0, 0, 0, 0);
    assert.equal(s.state.current.number, 1);
    assert.deepEqual(s.state.nextEvent, { innings: 1, seq: 8 });
  });
});

describe('9. chase and 10. result', () => {
  /** A scores 5 off 1 over (overs = 1), then B sets up. */
  function chase(match = config({ overs: 1 })) {
    return scorer(match)
      .setup('a1', 'a2', 'b1')
      .runs(4, 1, 0, 0, 0, 0)
      .add('end_innings', { reason: 'overs' })
      .setup('b1', 'b2', 'a1');
  }

  it('shows need X off Y balls and the required rate', () => {
    const s = chase().runs(2);
    assert.deepEqual(s.state.chase, { need: 4, ballsLeft: 5, requiredRate: 4.8 });
  });

  it('ends on the ball the target is reached, even a wide', () => {
    const s = chase().runs(4).runs(0).extra('wd');
    assert.equal(s.inn.done, false, 'one short');
    s.extra('wd');
    assert.equal(s.inn.done, true);
    assert.equal(s.inn.endReason, 'target');
    assert.deepEqual(s.state.result, { kind: 'won', winner: 'B', by: 'wickets', margin: 6 });
    s.reject('ball', { runs: 1 }, 'innings_over');
  });

  it('wickets in hand: one fewer when last man stands is off', () => {
    const on = chase().out('b1').batter('b3').runs(6);
    assert.deepEqual(on.state.result, { kind: 'won', winner: 'B', by: 'wickets', margin: 5 });
    const off = chase(config({ overs: 1, lastManStands: false })).out('b1').batter('b3').runs(6);
    assert.deepEqual(off.state.result, { kind: 'won', winner: 'B', by: 'wickets', margin: 4 });
    assert.equal(
      resultText(off.state.result!, (side) => `Team ${side}`),
      'Team B won by 4 wickets',
    );
  });

  it('won by runs, and a tie', () => {
    const runs = chase().runs(1, 0, 0, 0, 0, 0);
    assert.deepEqual(runs.state.result, { kind: 'won', winner: 'A', by: 'runs', margin: 4 });
    assert.equal(
      resultText(runs.state.result!, (side) => (side === 'A' ? 'Team Rohan' : 'Team Arjun')),
      'Team Rohan won by 4 runs',
    );
    const tie = chase().runs(4, 1, 0, 0, 0, 0);
    assert.deepEqual(tie.state.result, { kind: 'tie' });
    assert.equal(
      resultText(tie.state.result!, () => ''),
      "It's a tie!",
    );
    const one = chase().runs(4, 0, 0, 0, 0, 0);
    assert.equal(
      resultText(one.state.result!, () => 'Team Rohan'),
      'Team Rohan won by 1 run',
    );
  });

  it('a chase ended early by the umpire is decided on runs', () => {
    const s = chase().runs(2).add('end_innings', { reason: 'rain' });
    assert.deepEqual(s.state.result, { kind: 'won', winner: 'A', by: 'runs', margin: 3 });
  });

  it('teams of different sizes use the chasing side’s size', () => {
    const s = chase(config({ overs: 1, teamSizes: { A: 6, B: 4 }, rosters: { A, B: B.slice(0, 4) } })).runs(6);
    assert.deepEqual(s.state.result, { kind: 'won', winner: 'B', by: 'wickets', margin: 4 });
  });
});

describe('11. undo and 12. swap strike', () => {
  it('undo = replay without the last event', () => {
    const s = scorer().setup('a1', 'a2', 'b1').runs(1, 4);
    const before = s.state;
    s.out('a2');
    assert.equal(s.state.lastEvent?.seq, 4);
    const undone = replay(s.events.slice(0, -1), config());
    assert.deepEqual(undone, before);
  });

  it('swap strike is a manual correction', () => {
    const s = scorer().setup('a1', 'a2', 'b1').add('swap_strike');
    assert.equal(s.inn.striker, 'a2');
    assert.equal(s.inn.legalBalls, 0);
  });
});

describe('common player and replay safety', () => {
  it('a common player bats once in EACH innings and can bowl for both sides', () => {
    const match = config({
      overs: 1,
      teamSizes: { A: 3, B: 3 },
      rosters: { A: ['a1', 'a2', 'c'], B: ['b1', 'b2', 'c'] },
    });
    // a1 hits 3 (c now on strike), then a1 is run out at the other end.
    const s = scorer(match).setup('a1', 'c', 'b1').runs(3).out('a1', 'Run out').batter('a2');
    assert.equal(line(s.state, 'a1').runs, 3);
    assert.equal(s.inn.striker, 'c');
    s.add('end_innings', { reason: 'declared' });
    s.setup('b1', 'c', 'a1').runs(2).out('b1');
    assert.equal(line(s.state, 'c').balls, 0, 'fresh innings line for the common player');
    s.batter('b2');
    // The common player can bowl for B in the 1st innings too.
    const t = scorer(match).setup('a1', 'a2', 'c');
    assert.equal(t.inn.bowler, 'c');
  });

  it('a batter at the crease cannot bowl', () => {
    const match = config({ teamSizes: { A: 3, B: 3 }, rosters: { A: ['a1', 'c', 'a3'], B: ['b1', 'b2', 'c'] } });
    const s = scorer(match).setup('a1', 'c', 'b1').runs(0, 0, 0, 0, 0, 0);
    s.reject('new_bowler', { user_id: 'c' }, 'bowler_is_batting');
  });

  it('the common player bowling this over cannot come in to bat mid-over', () => {
    const match = config({ teamSizes: { A: 4, B: 3 }, rosters: { A: ['a1', 'a2', 'a3', 'c'], B: ['b1', 'b2', 'c'] } });
    const s = scorer(match).setup('a1', 'a2', 'c').runs(1).out('a2');
    assert.equal(s.inn.bowlerBusy, 'c');
    assert.deepEqual(battersAvailable(s.inn, match.rosters!.A).map((b) => b.id), ['a3']);
    s.reject('new_batter', { user_id: 'c' }, 'bowling_this_over');
    s.batter('a3');
  });

  it('the common player can bat once their over is done, or when nobody else is left', () => {
    const match = config({ teamSizes: { A: 4, B: 3 }, rosters: { A: ['a1', 'a2', 'a3', 'c'], B: ['b1', 'b2', 'c'] } });
    // Wicket on the over's last ball: c has finished bowling.
    const s = scorer(match).setup('a1', 'a2', 'c').runs(0, 0, 0, 0, 0).out('a1');
    assert.equal(s.inn.bowlerBusy, null);
    s.batter('c');
    // Mid-over, c is the only one left: they come in rather than the match getting stuck.
    const t = scorer(match).setup('a1', 'a2', 'c').out('a1').batter('a3').out('a3');
    assert.deepEqual(battersAvailable(t.inn, match.rosters!.A).map((b) => b.id), ['c']);
    t.batter('c');
  });

  it('gives the same score whatever order the events arrive in', () => {
    const s = scorer().setup('a1', 'a2', 'b1').runs(1, 2, 0, 4).out('a2', 'Run out').batter('a3').runs(6).bowler('b2').runs(1);
    const shuffled = [...s.events].reverse();
    assert.deepEqual(replay(shuffled, config()), s.state);
  });

  it('skips broken or duplicate events and reports them', () => {
    const events: CricketEvent[] = [
      { innings: 1, seq: 1, kind: 'setup', payload: { striker: 'a1', non_striker: 'a2', bowler: 'b1' } },
      { innings: 1, seq: 2, kind: 'ball', payload: { runs: 4 } },
      { innings: 1, seq: 2, kind: 'ball', payload: { runs: 6 } },
      { innings: 1, seq: 3, kind: 'ball', payload: 'garbage' },
      { innings: 1, seq: 4, kind: 'ball', payload: { runs: 1 } },
    ];
    const state = replay(events, config());
    assert.equal(state.current.runs, 5);
    assert.deepEqual(
      state.rejected.map((r) => [r.seq, r.reason]),
      [
        [2, 'duplicate_seq'],
        [3, 'invalid_runs'],
      ],
    );
    assert.deepEqual(state.nextEvent, { innings: 1, seq: 5 });
  });

  it('works without rosters (team sizes only)', () => {
    const match: MatchConfig = { overs: 1, lastManStands: false, teamSizes: { A: 2, B: 2 }, battingFirst: 'B' };
    const s = scorer(match).setup('x', 'y', 'z').out('x');
    assert.equal(s.inn.battingSide, 'B');
    assert.equal(s.inn.done, true);
  });
});
