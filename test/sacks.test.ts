import { describe, expect, it } from 'vitest';
import { SACK_PROJECTION } from '../src/package/model/config.ts';
import { projectSacks, sackContext } from '../src/package/model/sacks.ts';
import type { ModelInputs, PlayerResult, PracticeReport } from '../src/package/model/types.ts';

// Two offenses (AAA leaky line + sack-prone QB, BBB tight line + escape artist), one rusher on CCC.
const inp = {
  pfrPass: [
    { p: 'qa', g: 'g1', t: 'AAA', pressured: 40, sacked: 16 },
    { p: 'qb', g: 'g2', t: 'BBB', pressured: 20, sacked: 2 },
  ],
  playerGames: [
    { p: 'QA', g: 'g1', t: 'AAA', db: 100 },
    { p: 'QB', g: 'g2', t: 'BBB', db: 100 },
    { p: 'QA2', g: 'g9', t: 'AAA', db: 5 },
    { p: 'R', g: 'g3', t: 'CCC', sck: 1 },
    { p: 'R', g: 'g4', t: 'CCC', sck: 0 },
  ],
  pfrDef: [
    { p: 'r', g: 'g3', t: 'CCC', pressures: 4, targets: 0, completions: 0, yards: 0, ratingSum: 0, ints: 0, tackles: 0, missed: 0 },
    { p: 'r', g: 'g4', t: 'CCC', pressures: 2, targets: 0, completions: 0, yards: 0, ratingSum: 0, ints: 0, tackles: 0, missed: 0 },
  ],
  snaps: [
    { p: 'l1', g: 'g1', t: 'AAA', off: 60, def: 0, n: 'Tackle' },
    { p: 'l2', g: 'g1', t: 'AAA', off: 60, def: 0, n: 'Guard' },
    { p: 'r', g: 'g3', t: 'CCC', off: 0, def: 50 },
    { p: 'r', g: 'g4', t: 'CCC', off: 0, def: 50 },
  ],
  roster: [
    { gsis: 'QA', pfr: 'qa', name: 'Qa', team: 'AAA', depth: 'QB', week: 5, status: 'ACT' },
    { gsis: 'QA2', pfr: 'qa2', name: 'Qa backup', team: 'AAA', depth: 'QB', week: 5, status: 'ACT' },
    { gsis: 'L1', pfr: 'l1', name: 'Tackle', team: 'AAA', depth: 'T', week: 5, status: 'RES' },
    { gsis: 'L2', pfr: 'l2', name: 'Guard', team: 'AAA', depth: 'G', week: 5, status: 'ACT' },
    { gsis: 'QB', pfr: 'qb', name: 'Qb', team: 'BBB', depth: 'QB', week: 5, status: 'ACT' },
    { gsis: 'R', pfr: 'r', name: 'Rusher', team: 'CCC', depth: 'OLB', week: 5, status: 'ACT' },
  ],
} as unknown as ModelInputs;
const rusher = { id: 'R', name: 'Rusher', team: 'CCC', group: 'EDGE' } as PlayerResult;
// the fixture has one defender row per game, so count a game as covered from one row
const cfg = { ...SACK_PROJECTION, minDefRows: 1 };

describe('projected sacks', () => {
  const ctx = sackContext(inp, undefined, cfg);

  it('builds the league rates from the pieces', () => {
    expect(ctx.league.pressureRate).toBeCloseTo(60 / 200);
    expect(ctx.league.qbP2S).toBeCloseTo(18 / 60);
    expect(ctx.league.defenderConversion).toBeCloseTo(1 / 6);
    expect(ctx.rushers.get('R')).toEqual({ pressuresPerGame: 3, sacksPerGame: 0.5 });
  });

  it('= pressures per game x line factor x league conversion x QB factor (QB shrunk toward the league)', () => {
    const a = projectSacks(rusher, 'AAA', ctx, cfg)!;
    const k = cfg.qbPriorPressures;
    const p2s = (16 + k * 0.3) / (40 + k);
    expect(a.lineFactor).toBeCloseTo(0.4 / 0.3, 2);
    expect(a.qbFactor).toBeCloseTo(p2s / 0.3, 2);
    expect(a.proj).toBeCloseTo(3 * (0.4 / 0.3) * (1 / 6) * (p2s / 0.3), 2);
    expect(a.sackRateAllowed).toBe(16);
    expect(a.qb?.name).toBe('Qa');
  });

  it('a tight line and a QB who escapes pressure both lower it', () => {
    const a = projectSacks(rusher, 'AAA', ctx, cfg)!;
    const b = projectSacks(rusher, 'BBB', ctx, cfg)!;
    expect(b.lineFactor).toBeLessThan(1);
    expect(b.qbFactor).toBeLessThan(1);
    expect(b.proj).toBeLessThan(a.proj);
  });

  it('only for pass rushers, and null without data', () => {
    expect(projectSacks({ ...rusher, group: 'CB' }, 'AAA', ctx)).toBeNull();
    expect(projectSacks(rusher, 'ZZZ', ctx)).toBeNull();
  });

  it('a QB ruled out is not the expected starter', () => {
    const practice: PracticeReport = { week: 5, published: true, latestWeek: 5, teams: { AAA: [{ id: 'QA', name: 'Qa', pos: 'QB', practice: 'DNP', game: 'Out', injury: 'Ankle' }] } };
    expect(sackContext(inp, practice, cfg).qbs.get('AAA')?.name).toBe('Qa backup');
  });

  it('the expected QB is the one with the most dropbacks for the team', () => {
    expect(ctx.qbs.get('AAA')?.name).toBe('Qa');
  });

  it('a line starter on a reserve list is flagged, an active one is not', () => {
    expect(ctx.olOut.get('AAA')).toEqual([{ id: 'L1', name: 'Tackle', status: 'RES' }]);
    expect(projectSacks(rusher, 'AAA', ctx, cfg)?.olOut.map((o) => o.name)).toEqual(['Tackle']);
  });

  it('a partly filled defense game is left out of both pressures and the league conversion', () => {
    // with the real threshold, each one-row game counts as not covered: no pressures, so no projection
    const strict = sackContext(inp, undefined);
    expect(strict.rushers.has('R')).toBe(false);
    expect(strict.league.defenderConversion).toBe(0);
    // cover g3 only: g4's sack and zero pressures stay out
    const partial = sackContext({ ...inp, pfrDef: [...inp.pfrDef, ...Array.from({ length: 7 }, (_, i) => ({ ...inp.pfrDef[0]!, p: `x${i}`, pressures: 0 }))] } as ModelInputs, undefined);
    expect(partial.rushers.get('R')).toEqual({ pressuresPerGame: 4, sacksPerGame: 0.5 });
    expect(partial.league.defenderConversion).toBeCloseTo(1 / 4);
  });
});
