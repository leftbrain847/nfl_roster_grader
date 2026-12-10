import { describe, expect, it } from 'vitest';
import { GAME_LOG, STAT_PROJECTION } from '../src/package/model/config.ts';
import { projectLine, propContext } from '../src/package/model/props.ts';
import type { PlayerResult, PlayerWeek } from '../src/package/model/types.ts';

// SKILL columns: Car, RuYd, RuTD, Tgt, Rec, ReYd, ReTD, EPA, PPR
const row = (p: string, pos: string, t: string, opp: string, g: string, ruYd: number, reYd: number, reTd = 0): PlayerWeek =>
  ({ p, name: p, pos, kind: 'SKILL', t, opp, g, wk: 1, v: [10, ruYd, 0, 5, 4, reYd, reTd, 0, 0] });
const weeks: PlayerWeek[] = [
  // the receiver: 100 receiving yards a game over two games
  row('W', 'WR', 'AAA', 'XXX', 'g1', 0, 80), row('W', 'WR', 'AAA', 'YYY', 'g2', 0, 120),
  // what XXX and YYY allowed to receivers in other games; ZZZ allows a lot more
  row('o1', 'WR', 'BBB', 'XXX', 'g3', 0, 150), row('o2', 'WR', 'CCC', 'YYY', 'g4', 0, 150),
  row('o3', 'WR', 'DDD', 'ZZZ', 'g5', 0, 400), row('o4', 'WR', 'EEE', 'ZZZ', 'g6', 0, 400),
  // a back, against ZZZ: receiving yards by backs don't count against what ZZZ allows to receivers
  row('R', 'RB', 'FFF', 'ZZZ', 'g5', 90, 30),
];
const wr = { id: 'W', group: 'WR' } as PlayerResult;
const yds = (line: ReturnType<typeof projectLine>) => line?.stats.find((s) => s.title === 'Receiving yards');

describe('projected stat lines', () => {
  const ctx = propContext(weeks);

  it('his per-game average over the games he played', () => {
    expect(yds(projectLine(wr, 'XXX', ctx))?.avg).toBe(100);
    expect(projectLine(wr, 'XXX', ctx)?.games).toBe(2);
  });

  it('a defense that allows more to his position raises the projection, one that allows less lowers it', () => {
    const vsZ = yds(projectLine(wr, 'ZZZ', ctx))!;
    const vsX = yds(projectLine(wr, 'XXX', ctx))!;
    expect(vsZ.factor).toBeGreaterThan(1);
    expect(vsX.factor).toBeLessThan(1);
    expect(vsZ.proj).toBeGreaterThan(vsX.proj);
  });

  it('the factor is shrunk toward 1 by the prior (exact formula)', () => {
    // league: receivers' receiving yards per team-game = (80+120+150+150+400+400) / 6 team-games (XXX 2, YYY 2, ZZZ 2)
    const l = 1300 / 6;
    const k = Math.max(STAT_PROJECTION.priorGames, STAT_PROJECTION.priorEvents / l);
    const f = (800 + k * l) / ((2 + k) * l);
    expect(yds(projectLine(wr, 'ZZZ', ctx))!.factor).toBeCloseTo(f, 2);
    expect(yds(projectLine(wr, 'ZZZ', ctx))!.proj).toBeCloseTo(100 * f, 0);
  });

  it('rare stats are shrunk harder', () => {
    const many = [...weeks, row('o5', 'WR', 'GGG', 'ZZZ', 'g7', 0, 0, 2)];
    const c = propContext(many);
    const td = projectLine(wr, 'ZZZ', c)!.stats.find((s) => s.title === 'Receiving touchdowns')!;
    // ZZZ allowed 2 receiving TDs in 3 games and nobody else allowed any, yet the factor stays modest
    expect(td.factor).toBeLessThan(3);
    // and it is pulled in further than with the game prior alone
    const gamesOnly = projectLine(wr, 'ZZZ', c, { ...STAT_PROJECTION, priorEvents: 0 })!.stats.find((s) => s.title === 'Receiving touchdowns')!;
    expect(gamesOnly.factor).toBeGreaterThan(td.factor);
  });

  it('a position with no configured columns gets no line', () => {
    expect(projectLine(wr, 'XXX', ctx, { ...STAT_PROJECTION, columns: {} })).toBeNull();
  });

  it('columns follow the config for the position; no line without his games', () => {
    expect(projectLine(wr, 'XXX', ctx)!.stats.map((s) => s.title)).toEqual(STAT_PROJECTION.columns.WR);
    expect(projectLine({ id: 'NOBODY', group: 'CB' } as PlayerResult, 'XXX', ctx)).toBeNull();
    expect(GAME_LOG.columns.SKILL.some((c) => c.title === 'Receiving yards')).toBe(true);
  });

  // DEF columns: Tkl, TFL, Sck, QBH, Int, PD, FF
  const def = (p: string, pos: string, t: string, opp: string, g: string, sck: number): PlayerWeek =>
    ({ p, name: p, pos, kind: 'DEF', t, opp, g, wk: 1, v: [4, 0, sck, 1, 0, 0, 0] });
  const dWeeks: PlayerWeek[] = [
    def('E', 'LB', 'DDD', 'AAA', 'h1', 1), def('E', 'LB', 'DDD', 'BBB', 'h2', 0),
    // offense SAC gives up sacks to edge rushers; QUI doesn't
    def('x1', 'DE', 'EEE', 'SAC', 'h3', 3), def('x2', 'DE', 'FFF', 'SAC', 'h4', 3),
    def('x3', 'DE', 'GGG', 'QUI', 'h5', 0), def('x4', 'DE', 'HHH', 'QUI', 'h6', 0),
    // a linebacker against SAC: his sacks count for linebackers, not edge rushers
    def('L', 'LB', 'III', 'SAC', 'h3', 2),
  ];
  const edge = { id: 'E', group: 'EDGE' } as PlayerResult;
  const sacks = (line: ReturnType<typeof projectLine>) => line?.stats.find((s) => s.title === 'Sacks');

  it('defenders: per-game stats x what the offense gives up to his position group', () => {
    // E is listed LB on the weekly file but ranked as an edge rusher: his ranked group decides his bucket
    const c = propContext(dWeeks, new Map([['E', 'EDGE'], ['L', 'LB']]));
    const vsSac = sacks(projectLine(edge, 'SAC', c))!;
    const vsQui = sacks(projectLine(edge, 'QUI', c))!;
    expect(vsSac.avg).toBe(0.5);
    expect(vsSac.factor).toBeGreaterThan(1);
    expect(vsQui.factor).toBeLessThan(1);
    // the linebacker's 2 sacks against SAC stay out of what SAC gives up to edge rushers
    expect(c.allowed.get('SAC|EDGE|DEF')?.sums[2]).toBe(6);
    expect(c.allowed.get('SAC|LB|DEF')?.sums[2]).toBe(2);
  });

  it('a defense with no data leaves his average as is', () => {
    expect(yds(projectLine(wr, 'NONE', ctx))!.factor).toBe(1);
  });
});
