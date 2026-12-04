/**
 * The package on a non-NFL source: the fictional league (test/fixtures/fictional.ts) runs through the whole model,
 * and nothing NFL- or nflverse-specific comes out.
 */
import { describe, expect, it } from 'vitest';
import { buildModel, validateInputs } from '../src/package/index.ts';
import { NO_DRAFT_VALUE } from '../src/package/model/tradeValue.ts';
import { FICTIONAL_LEAGUE, fictionalInputs } from './fixtures/fictional.ts';

const OPTS = { sources: [], dataAsOf: '2030-10-06' };

/** Words that would mean the NFL source leaked into the package's output. */
const LEAKS = ['NFL', 'nflverse', 'nflfastR', 'FTN', 'PFR', 'ESPN', 'OverTheCap', 'Baldwin', 'Next Gen'];

describe('a fictional league through the package', () => {
  const inp = fictionalInputs();
  const out = buildModel(inp, OPTS);

  it('meets the contract', () => {
    expect(validateInputs(inp)).toEqual([]);
    expect(validateInputs(fictionalInputs({ draftValue: false }))).toEqual([]);
  });

  it('grades every team in its own structure, with its own names, conferences and divisions', () => {
    expect(out.teams).toHaveLength(12);
    expect(new Set(out.teams.map((t) => t.conference))).toEqual(new Set(['East', 'West']));
    expect(new Set(out.teams.map((t) => t.division))).toEqual(new Set(['East A', 'East B', 'West A', 'West B']));
    for (const t of out.teams) {
      expect(t.name).toBe(FICTIONAL_LEAGUE.teams[t.team]?.name);
      expect(t.wins + t.losses + t.ties).toBe(5);
      expect(['buy', 'sell', 'stand pat']).toContain(t.verdict);
      expect(t.playoffOdds).toBeGreaterThanOrEqual(0);
    }
    // 3 playoff spots per conference: the odds in each conference add up to 3
    for (const c of ['East', 'West']) {
      const sum = out.teams.filter((t) => t.conference === c).reduce((s, t) => s + t.playoffOdds, 0);
      expect(sum).toBeCloseTo(3, 1);
    }
    expect(out.throughWeek).toBe(5);
    expect(out.payWeeks).toBe(8);
  });

  it('ranks players, keeps game logs, depth charts and the injury report', () => {
    const groups = new Set(out.players.map((p) => p.group));
    for (const g of ['QB', 'RB', 'WR', 'TE', 'EDGE', 'IDL', 'LB', 'CB', 'S']) expect(groups, g).toContain(g);
    expect(out.profiles.length).toBeGreaterThan(100);
    expect(out.depthCharts).toHaveLength(12);
    expect(out.depthCharts?.[0]?.groups.map((g) => [g.name, g.side])).toEqual([['Offense', 'offense'], ['Defense', 'defense']]);
    expect(out.thisWeek?.practice?.teams.T01?.[0]).toMatchObject({ game: 'Out', practice: 'DNP' });
  });

  it('prices a traded pick with its own table and draft calendar', () => {
    expect(out.draftValueLabel).toBe('Fictional chart');
    const pick = out.moves.find((m) => m.tradeId === 'x1' && m.pick);
    const asset = pick?.trade?.sides.flatMap((s) => s.received).find((a) => a.id === null);
    // on Sep 20 2030 the 2031 draft (March) is the next one: no slot yet, so the middle of a 12-pick round = pick 6
    expect(asset?.how).toMatch(/^2031 1st \(valued as pick 6, the middle of the round\): Fictional chart surplus [\d.]+% of the cap per season × \$120M cap × 3 rookie seasons$/);
  });

  it('without a pick table: picks named, not priced', () => {
    const bare = buildModel(fictionalInputs({ draftValue: false }), OPTS);
    expect(bare.draftValueLabel).toBeNull();
    const pick = bare.moves.find((m) => m.tradeId === 'x1' && m.pick);
    expect(pick?.trade?.sides.flatMap((s) => s.received).find((a) => a.id === null)?.how).toBe(NO_DRAFT_VALUE);
  });

  it('says nothing about the NFL or its data sources', () => {
    const text = JSON.stringify(out);
    for (const w of LEAKS) expect(text.includes(w), w).toBe(false);
  });

  it('is deterministic', () => {
    expect(JSON.stringify(buildModel(fictionalInputs(), OPTS))).toBe(JSON.stringify(out));
  });
});
