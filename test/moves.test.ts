import { describe, expect, it } from 'vitest';
import { NFL_LEAGUE } from '../src/sources/nflverse/league.ts';
import { MOVES } from '../src/package/model/config.ts';
import { buildMoves, classifyTeamChanges, positionGroup, rosterMove } from '../src/package/model/moves.ts';
import type { Game, ModelInputs, Move } from '../src/package/model/types.ts';

const empty: ModelInputs = {
  season: 2026, league: NFL_LEAGUE, games: [], teamGames: [], playerGames: [], pfrPass: [], pfrRush: [], pfrRec: [], pfrDef: [], snaps: [],
  ngsPassing: [], ngsReceiving: [], ngsRushing: [], roster: [], contracts: [], playerWeeks: [],
};
const game = (week: number, gameday: string): Game => ({ id: `g${week}`, week, gameday, home: 'AAA', away: 'BBB', homeScore: null, awayScore: null, neutral: false });

describe('roster moves (week to week)', () => {
  it('names each change: released, signed, re-signed, reserve, activated, practice squad, promoted, changed teams', () => {
    const at = (team: string, status: string): [number, string, string] => [2, team, status];
    expect(rosterMove(at('AAA', 'ACT'), at('AAA', 'CUT'))?.kind).toBe('released');
    expect(rosterMove(at('AAA', 'CUT'), at('BBB', 'ACT'))).toEqual({ kind: 'signed', from: 'AAA', detail: 'Signed by BBB (released by AAA)' });
    expect(rosterMove(at('AAA', 'DEV'), at('BBB', 'ACT'))?.detail).toBe("Signed by BBB, off AAA's practice squad");
    expect(rosterMove(at('AAA', 'CUT'), at('AAA', 'DEV'))?.detail).toBe("Re-signed to AAA's practice squad");
    expect(rosterMove(at('AAA', 'ACT'), at('AAA', 'RES'))?.kind).toBe('reserve');
    expect(rosterMove(at('AAA', 'RES'), at('AAA', 'ACT'))?.kind).toBe('activated');
    expect(rosterMove(at('AAA', 'ACT'), at('AAA', 'DEV'))?.kind).toBe('practice');
    expect(rosterMove(at('AAA', 'DEV'), at('AAA', 'ACT'))?.kind).toBe('promoted');
    expect(rosterMove(at('AAA', 'ACT'), at('BBB', 'ACT'))?.kind).toBe('moved');
    expect(rosterMove(at('AAA', 'TRC'), at('BBB', 'DEV'))).toEqual({ kind: 'signed', from: 'AAA', detail: "Signed to BBB's practice squad, from AAA" });
    expect(rosterMove(null, at('BBB', 'DEV'))?.detail).toBe("Signed to BBB's practice squad");
  });

  it('a game-day inactive and back is not a move', () => {
    expect(rosterMove([1, 'AAA', 'ACT'], [2, 'AAA', 'INA'])).toBeNull();
    expect(rosterMove([1, 'AAA', 'INA'], [2, 'AAA', 'ACT'])).toBeNull();
  });

  it('players on a roster from week 1 are not listed as signed; a move is dated by its week\'s first game', () => {
    const moves = buildMoves({
      ...empty, games: [game(1, '2026-09-10'), game(2, '2026-09-17'), game(3, '2026-09-24')],
      rosterHistory: [
        { p: 'x', f: null, n: 'Starter', pos: 'WR', h: [[1, 'AAA', 'ACT'], [3, 'AAA', 'RES']] },
        { p: 'y', f: null, n: 'Newcomer', pos: 'OT', h: [[2, 'BBB', 'ACT']] },
      ],
    });
    expect(moves.map((m) => [m.name, m.kind, m.date, m.when, m.group])).toEqual([
      ['Starter', 'reserve', '2026-09-24', 'Week 3', 'WR'],
      ['Newcomer', 'signed', '2026-09-17', 'Week 2', 'OL'],
    ]);
  });
});

describe('trades and the draft', () => {
  it('a trade lists each asset, what came back, and links a player by his PFR id', () => {
    const moves = buildMoves({
      ...empty,
      rosterHistory: [{ p: '00-1', f: 'SweaTV01', n: "T'Vondre Sweat", pos: 'DT', h: [[1, 'NYJ', 'ACT']] }],
      trades: [
        { id: '1', date: '2026-02-26', gave: 'TEN', received: 'NYJ', pfr: 'SweaTV01', name: "T'Vondre Sweat", pickSeason: null, pickRound: null },
        { id: '1', date: '2026-02-26', gave: 'NYJ', received: 'TEN', pfr: null, name: '', pickSeason: 2026, pickRound: 5 },
      ],
    });
    const p = moves.find((m) => m.name === "T'Vondre Sweat");
    expect(p).toMatchObject({ kind: 'trade', id: '00-1', team: 'NYJ', from: 'TEN', group: 'DL', when: 'Feb 26', detail: 'Traded from TEN to NYJ for 2026 round 5 pick' });
    expect(moves.find((m) => m.name === '2026 round 5 pick')).toMatchObject({ team: 'TEN', from: 'NYJ', id: null, group: MOVES.other });
  });

  it('draft picks sort by pick on draft day, after trades on the same day; newest first overall', () => {
    const moves = buildMoves({
      ...empty,
      draft: [
        { season: 2026, round: 1, pick: 2, team: 'NYJ', gsis: 'b', name: 'Second', pos: 'DE' },
        { season: 2026, round: 1, pick: 1, team: 'LV', gsis: 'a', name: 'First', pos: 'QB' },
      ],
      trades: [{ id: '9', date: '2026-10-30', gave: 'AAA', received: 'BBB', pfr: null, name: 'Late Deal', pickSeason: null, pickRound: null }],
    });
    expect(moves.map((m) => m.name)).toEqual(['Late Deal', 'First', 'Second']);
    expect(moves[1]).toMatchObject({ when: '2026 draft', date: NFL_LEAGUE.calendar.draft.firstDay[2026], detail: 'Round 1, pick 1 overall' });
  });

  it('positions from any file map to one filter group', () => {
    expect(['OT', 'G', 'C', 'T'].map((p) => positionGroup(p))).toEqual(['OL', 'OL', 'OL', 'OL']);
    expect(['DE', 'NT', 'OLB', 'SAF', 'LS', 'xx'].map((p) => positionGroup(p))).toEqual(['DL', 'DL', 'LB', 'DB', 'ST', MOVES.other]);
  });
});

describe('trade or waiver claim (roster to roster, no trade row)', () => {
  const change = (id: string, team: string, from: string): Move => ({ date: '2026-10-01', when: 'Week 5', kind: 'moved', id, name: id, pos: 'WR', group: 'WR', team, from, detail: 'Joined' });
  it('players going both ways between two teams that week: a trade; otherwise it stays trade or claim', () => {
    const out = classifyTeamChanges([change('a', 'AAA', 'BBB'), change('b', 'BBB', 'AAA'), change('c', 'CCC', 'DDD')], new Map());
    expect(out.map((m) => m.kind)).toEqual(['trade', 'trade', 'moved']);
    expect(out[0]?.detail).toBe('Traded from BBB to AAA (players went both ways that week)');
  });
  it('drops a roster change the trades file already has (dated just before it), keeps a later one', () => {
    expect(classifyTeamChanges([change('a', 'AAA', 'BBB')], new Map([['a|AAA', ['2026-09-28']]]))).toEqual([]);
    expect(classifyTeamChanges([change('a', 'AAA', 'BBB')], new Map([['a|AAA', ['2026-03-01']]]))).toHaveLength(1);
  });

  it('end to end: an in-season trade in the trades file replaces the roster change (PFR id -> gsis, PFR team codes)', () => {
    const moves = buildMoves({
      ...empty,
      games: [game(1, '2026-09-10'), game(5, '2026-10-08')],
      rosterHistory: [{ p: '00-9', f: 'DaviJo01', n: 'Jordan Davis', pos: 'DT', h: [[1, 'PHI', 'ACT'], [5, 'JAX', 'ACT']] }],
      trades: [{ id: '7', date: '2026-10-03', gave: 'PHI', received: 'JAX', pfr: 'DaviJo01', name: 'Jordan Davis', pickSeason: null, pickRound: null }],
    });
    expect(moves.filter((m) => m.name === 'Jordan Davis').map((m) => [m.kind, m.when])).toEqual([['trade', 'Oct 3']]);
  });
});
