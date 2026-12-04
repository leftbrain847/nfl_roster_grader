import { describe, expect, it } from 'vitest';
import { PICK_VALUE } from '../src/package/model/config.ts';
import { PICK_SURPLUS_PCT_OF_CAP } from '../src/sources/nflverse/pickChart.ts';
import { BALDWIN_DRAFT_VALUE, NFL_LEAGUE } from '../src/sources/nflverse/index.ts';
import { NO_DRAFT_VALUE, nextDraft, pickPrice, playerSurplus, priceAsset, tradeValues } from '../src/package/model/tradeValue.ts';
import type { Contract, Move, PlayerValue } from '../src/package/model/types.ts';

const T = { table: BALDWIN_DRAFT_VALUE, draft: NFL_LEAGUE.calendar.draft };

const dollars = (pick: number): number => Math.round((PICK_SURPLUS_PCT_OF_CAP[pick - 1] as number) / 100 * BALDWIN_DRAFT_VALUE.capMillions * BALDWIN_DRAFT_VALUE.seasons * 10) / 10;

describe('pick values (Baldwin chart)', () => {
  it('is the published chart: 256 picks, peak at 12', () => {
    expect(PICK_SURPLUS_PCT_OF_CAP).toHaveLength(256);
    expect([PICK_SURPLUS_PCT_OF_CAP[0], PICK_SURPLUS_PCT_OF_CAP[11], PICK_SURPLUS_PCT_OF_CAP[31], PICK_SURPLUS_PCT_OF_CAP[255]]).toEqual([2.33, 3.68, 2.98, 0.03]);
  });

  it('next draft: this year until its draft is over, then next year', () => {
    expect(nextDraft('2026-03-01', T.draft)).toBe(2026);
    expect(nextDraft('2026-04-24', T.draft)).toBe(2026);   // during the draft (starts Apr 23)
    expect(nextDraft('2026-04-26', T.draft)).toBe(2027);
    expect(nextDraft('2026-11-01', T.draft)).toBe(2027);
    // a 2026 pick traded during the 2025 draft is one draft away
    expect(pickPrice({ season: 2026, round: 2, number: null }, '2025-04-25', T).draftsAway).toBe(1);
  });

  it('labels conditional picks and the rate rule', () => {
    expect(pickPrice({ season: 2027, round: 3, number: null, conditional: true }, '2026-11-09', T).note).toBe('2027 3rd (valued as pick 80, the middle of the round; conditional, valued in full)');
    expect(pickPrice({ season: 2028, round: 1, number: null }, '2026-11-09', T, { ...PICK_VALUE, future: { rule: 'rate', rate: 0.1 } }).note).toBe('2028 1st (valued as pick 16, less 10% per draft away)');
  });

  it('a known slot uses it; an unknown one the middle of its round; a future pick one round later per draft', () => {
    expect(pickPrice({ season: 2026, round: 1, number: 12 }, '2026-03-01', T)).toMatchObject({ slot: 12, draftsAway: 0, millions: dollars(12) });
    expect(pickPrice({ season: 2027, round: 1, number: null }, '2026-11-09', T)).toMatchObject({ slot: 16, draftsAway: 0 });
    expect(pickPrice({ season: 2028, round: 1, number: null }, '2026-11-09', T)).toMatchObject({ slot: 48, draftsAway: 1, millions: dollars(48) });
    expect(pickPrice({ season: 2029, round: 7, number: null }, '2026-11-09', T).slot).toBe(256);   // past round 7: the last pick
    const rate = pickPrice({ season: 2028, round: 1, number: null }, '2026-11-09', T, { ...PICK_VALUE, future: { rule: 'rate', rate: 0.1 } });
    expect(rate.slot).toBe(16);
    expect(rate.millions).toBeCloseTo(dollars(16) * 0.9, 0);
  });
});

describe('whole-trade value', () => {
  const values = new Map<string, PlayerValue>([['p1', { id: 'p1', name: 'Star', team: 'JAX', group: 'IDL', production: 90, capMillions: 10, worthMillions: 18, surplus: 8 }]]);
  const contracts = new Map<string, Contract>([['p1', {
    gsis: 'p1', apyMillions: 0, capPct: 0, lastYear: 2027, baseSalaryMillions: null,
    seasons: [{ year: 2026, base: null, cap: 10, cash: null }, { year: 2027, base: null, cap: 12, cash: null }],
  }]]);
  const row = (over: Partial<Move>): Move => ({ date: '2026-11-09', when: 'Nov 9', kind: 'trade', id: null, name: '', pos: '', group: 'Other', team: '', from: null, detail: '', tradeId: 't1', ...over });

  it('player surplus sums worth minus cap hit over the seasons left', () => {
    expect(playerSurplus('p1', 2026, values, contracts)).toBe(14);
    expect(playerSurplus('nobody', 2026, values, contracts)).toBeNull();
  });

  const pick1 = row({ name: '2027 round 1 pick', team: 'PHI', from: 'JAX', pick: true, pickOf: { season: 2027, round: 1, number: null } });

  it('each team: value in minus value out, both sides mirror, every row of the trade carries the same card', () => {
    const out = tradeValues([row({ id: 'p1', name: 'Star', team: 'JAX', from: 'PHI' }), pick1], 2026, values, contracts, T);
    const card = out[0]?.trade;
    const [jax, phi] = card?.sides ?? [];
    expect(jax).toMatchObject({ team: 'JAX', valueIn: 14, valueOut: dollars(16), net: Math.round((14 - dollars(16)) * 10) / 10 });
    expect((jax?.score ?? 0) + (phi?.score ?? 0)).toBe(100);
    expect(card?.note).toBeNull();
    expect(out[1]?.trade).toEqual(card);
  });

  it('says how each value was reached', () => {
    const [jax, phi] = tradeValues([row({ id: 'p1', name: 'Star', team: 'JAX', from: 'PHI' }), pick1], 2026, values, contracts, T)[0]?.trade?.sides ?? [];
    expect(jax?.received).toEqual([{ name: 'Star', id: 'p1', pos: '', millions: 14, how: '90th pct IDL producer, worth $18M/yr (what the 90th pct IDL is paid) − cap hits $10M + $12M, over 2 seasons' }]);
    expect(phi?.received[0]?.how).toBe(`2027 1st (valued as pick 16, the middle of the round): Baldwin chart surplus ${PICK_SURPLUS_PCT_OF_CAP[15]}% of the cap per season × $301.2M cap × 4 rookie seasons`);
  });

  it('rate rule: the text shows the discount it applies', () => {
    const a = priceAsset(row({ name: 'p', pick: true, pickOf: { season: 2028, round: 1, number: null } }), 2026, values, contracts, T, { ...PICK_VALUE, future: { rule: 'rate', rate: 0.1 } });
    expect(a.how).toMatch(/× 4 rookie seasons × 0\.9$/);
    expect(a.millions).toBe(Math.round(dollars(16) * 0.9 * 10) / 10);
  });

  it('no draft value table from the source: picks named, not priced, so the trade gets no grade', () => {
    expect(priceAsset(pick1, 2026, values, contracts).how).toBe(NO_DRAFT_VALUE);
    const card = tradeValues([row({ id: 'p1', name: 'Star', team: 'JAX', from: 'PHI' }), pick1], 2026, values, contracts)[0]?.trade;
    for (const s of card?.sides ?? []) expect(s).toMatchObject({ score: null, word: null });
  });

  it('unpriced branches say why', () => {
    expect(priceAsset(row({ name: 'p', pick: true }), 2026, values, contracts, T).how).toBe('Pick not identified in the trades file');
    expect(priceAsset(row({ id: 'x', name: 'Backup', group: 'QB' }), 2026, values, contracts, T).how).toBe('No value: not enough snaps this season to be ranked');
  });

  it('an asset with no value (a lineman, an unranked backup): no grade for anyone in the trade, and it says why', () => {
    const card = tradeValues([row({ id: 'ol', name: 'Tackle', team: 'JAX', from: 'PHI', group: 'OL' }), pick1], 2026, values, contracts, T)[0]?.trade;
    expect(card?.note).toBe('Not graded: no value for Tackle');
    for (const s of card?.sides ?? []) expect(s).toMatchObject({ score: null, word: null });
    expect(card?.sides[0]?.received[0]).toMatchObject({ millions: null, how: 'No value: no individual production stat for his position' });
  });

  it('three teams: each gets its own in and out', () => {
    const out = tradeValues([
      row({ id: 'p1', name: 'Star', team: 'JAX', from: 'PHI' }),
      row({ name: 'pick A', team: 'PHI', from: 'NYG', pick: true, pickOf: { season: 2027, round: 1, number: null } }),
      row({ name: 'pick B', team: 'NYG', from: 'JAX', pick: true, pickOf: { season: 2027, round: 1, number: null } }),
    ], 2026, values, contracts, T);
    const by = Object.fromEntries((out[0]?.trade?.sides ?? []).map((s) => [s.team, s]));
    expect(Object.keys(by).sort()).toEqual(['JAX', 'NYG', 'PHI']);
    expect(by.NYG).toMatchObject({ valueIn: dollars(16), valueOut: dollars(16), net: 0 });
  });
});
