/**
 * A fictional league, generated in code: a second source for the package, so CI proves it runs on something that
 * isn't the NFL or nflverse. 12 teams in 2 conferences of 2 divisions, an 8-week season (5 played), its own draft
 * calendar and pick table, its own wording. Every name is generated ("Team 03", "Player T03 QB1"); nothing real.
 * Deterministic: a seeded generator, no clock.
 */
import type { SourceLabels } from '../../src/package/contract.ts';
import { GAME_LOG, type LogKind } from '../../src/package/model/config.ts';
import type {
  Contract, DepthSnapshot, DraftPick, DraftValueTable, Game, InjuryRow, LeagueStructure, ModelInputs, NgsPassing, NgsReceiving, NgsRushing,
  PfrDefRow, PfrPassRow, PfrRecRow, PfrRushRow, PlayerGame, PlayerWeek, RosterHistory, RosterPlayer, SnapRow, TeamGame, TradeRow,
} from '../../src/package/model/types.ts';

export const FICTIONAL_SEASON = 2030;
const WEEKS = 8;
const PLAYED = 5;
const TEAMS = Array.from({ length: 12 }, (_, i) => `T${String(i + 1).padStart(2, '0')}`);

export const FICTIONAL_LEAGUE: LeagueStructure = {
  conferences: [
    { id: 'East', divisions: [{ name: 'East A', teams: TEAMS.slice(0, 3) }, { name: 'East B', teams: TEAMS.slice(3, 6) }] },
    { id: 'West', divisions: [{ name: 'West A', teams: TEAMS.slice(6, 9) }, { name: 'West B', teams: TEAMS.slice(9, 12) }] },
  ],
  teams: Object.fromEntries(TEAMS.map((t, i) => [t, { name: `Team ${String(i + 1).padStart(2, '0')}` }])),
  playoffSpotsPerConference: 3,
  calendar: { payWeeks: WEEKS, draft: { firstDay: { [FICTIONAL_SEASON]: `${FICTIONAL_SEASON}-03-10` }, fallbackMonthDay: '03-15', days: 2, picksPerRound: 12 } },
};

export const FICTIONAL_DRAFT_VALUE: DraftValueTable = {
  label: 'Fictional chart',
  pctOfCap: Array.from({ length: 36 }, (_, i) => Math.round((3 - i * 0.07) * 100) / 100),
  seasons: 3,
  capMillions: 120,
};

export const FICTIONAL_LABELS: SourceLabels = {
  league: 'Fictional League',
  ruleOwner: 'a Fictional League',
  advancedStats: 'the charting table',
  depthCharts: 'the fixture',
  depthMethod: 'the fixture\'s one depth chart per team',
  weeklyStats: 'the fixture\'s weekly lines',
  gameLogs: 'the fixture\'s weekly lines',
  contracts: 'the fixture',
  injuries: 'the fixture\'s injury report',
  injuryFile: 'fixture injuries',
  practiceNote: 'Practice = the fixture\'s one status per week.',
  seriesSuccess: 'the fixture\'s series success',
  draftValue: 'its surplus on the fixture\'s pick table × the cap × 3 seasons',
  personnel: {
    accuracy: 'Unfitted: no exact data to check it against.',
    method: 'unfitted factors (1): heavy = (TE − 1) + (RB − 1), 12 = TE − 1, 11 = 1 − heavy − (WR − 3), each clamped to 0-1.',
    link: { label: 'none', url: 'example.invalid' },
    exactCredit: 'No exact personnel in this fixture.',
  },
  credits: ['Fixture data, generated in code for the package\'s tests.'],
};

/** mulberry32: a small seeded generator (tests only; the package itself never rolls dice). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ROLES = [
  ['QB1', 'QB'], ['RB1', 'RB'], ['RB2', 'RB'], ['WR1', 'WR'], ['WR2', 'WR'], ['WR3', 'WR'], ['TE1', 'TE'],
  ['DE1', 'DE'], ['DE2', 'DE'], ['DT1', 'DT'], ['DT2', 'DT'], ['LB1', 'LB'], ['LB2', 'LB'], ['CB1', 'CB'], ['CB2', 'CB'], ['S1', 'S'], ['S2', 'S'],
] as const;
const KIND: Record<string, LogKind> = { QB: 'QB', RB: 'SKILL', WR: 'SKILL', TE: 'SKILL', DE: 'DEF', DT: 'DEF', LB: 'DEF', CB: 'DEF', S: 'DEF' };
const pid = (t: string, role: string): string => `${t}-${role}`;

/** A circle-method round robin: each week every team plays once. */
function schedule(): [number, string, string][] {
  const out: [number, string, string][] = [];
  const ring = [...TEAMS];
  for (let w = 1; w <= WEEKS; w++) {
    for (let i = 0; i < ring.length / 2; i++) {
      const a = ring[i] as string;
      const b = ring[ring.length - 1 - i] as string;
      out.push(w % 2 ? [w, a, b] : [w, b, a]);
    }
    ring.splice(1, 0, ring.pop() as string);
  }
  return out;
}

const dayOf = (week: number): string => {
  const d = new Date(Date.UTC(FICTIONAL_SEASON, 8, 1 + 7 * (week - 1)));
  return d.toISOString().slice(0, 10);
};

/** The fixture's inputs. `draftValue: false` leaves out the pick table (picks unpriced). */
export function fictionalInputs(opts: { seed?: number; draftValue?: boolean } = {}): ModelInputs {
  const r = rng(opts.seed ?? 7);
  const n = (lo: number, hi: number): number => Math.round((lo + r() * (hi - lo)) * 100) / 100;
  const k = (lo: number, hi: number): number => Math.floor(lo + r() * (hi - lo + 1));
  const skill = Object.fromEntries(TEAMS.map((t) => [t, n(-0.15, 0.15)]));

  const games: Game[] = [];
  const teamGames: TeamGame[] = [];
  const playerGames: PlayerGame[] = [];
  const pfrPass: PfrPassRow[] = [];
  const pfrRush: PfrRushRow[] = [];
  const pfrRec: PfrRecRow[] = [];
  const pfrDef: PfrDefRow[] = [];
  const snaps: SnapRow[] = [];
  const playerWeeks: PlayerWeek[] = [];

  for (const [week, home, away] of schedule()) {
    const id = `${FICTIONAL_SEASON}_${String(week).padStart(2, '0')}_${away}_${home}`;
    const played = week <= PLAYED;
    const hs = played ? k(10, 35) + Math.round(40 * ((skill[home] as number) - (skill[away] as number))) : null;
    const as = played ? k(10, 35) : null;
    games.push({ id, week, gameday: dayOf(week), home, away, homeScore: hs === null ? null : Math.max(0, hs), awayScore: as, neutral: false });
    if (!played) continue;
    for (const [off, def, isHome] of [[home, away, 1], [away, home, 0]] as const) {
      const passN = k(26, 38);
      const rushN = k(18, 30);
      const e = skill[off] as number;
      teamGames.push({
        game: id, off, def, offHome: isHome, passN, passEpa: n(-6, 10) + 20 * e, rushN, rushEpa: n(-6, 4) + 10 * e, rushHits: k(3, 10),
        covN: passN - 2, covEpa: n(-6, 10), passSs: Math.round(passN * n(0.4, 0.6)), rushSs: Math.round(rushN * n(0.35, 0.55)),
      });
      for (const [role, pos] of ROLES) {
        const p = pid(off, role);
        const f = `c-${p}`;
        const kind = KIND[pos] as LogKind;
        const offense = kind !== 'DEF';
        // offense players are the offense; defenders play for `off` too (their own team's defense game)
        const line: PlayerGame = { p, g: id, t: off };
        if (pos === 'QB') Object.assign(line, { db: passN + 2, dbEpa: n(-4, 10), dbSucc: k(12, 20), sk: k(0, 4), cpoeSum: n(-60, 80), cpoeN: passN - 4, car: k(1, 5), carEpa: n(-2, 2), carSucc: k(0, 3) });
        if (pos === 'RB') Object.assign(line, role === 'RB1' ? { car: k(12, 20), carEpa: n(-5, 4), carSucc: k(4, 9), tgt: k(2, 5), tgtEpa: n(-2, 3) } : { car: k(5, 9), carEpa: n(-3, 2), carSucc: k(1, 4), tgt: k(1, 3), tgtEpa: n(-1, 2) });
        if (pos === 'WR') Object.assign(line, { tgt: role === 'WR1' ? k(7, 11) : role === 'WR2' ? k(5, 8) : k(3, 6), tgtEpa: n(-4, 8) });
        if (pos === 'TE') Object.assign(line, { tgt: k(3, 7), tgtEpa: n(-3, 5) });
        if (!offense) Object.assign(line, { tkl: k(1, 9), tfl: k(0, 2), sck: k(0, 1), qbh: k(0, 3), pd: k(0, 2), int: k(0, 1) && r() < 0.15 ? 1 : 0, ff: 0, big: n(0, 2) });
        playerGames.push(line);
        if (pos === 'QB') pfrPass.push({ p: f, g: id, t: off, pressured: k(6, 16), sacked: line.sk ?? 0 });
        if (pos === 'RB') pfrRush.push({ p: f, g: id, t: off, carries: line.car ?? 0, ybc: n(10, 40), yac: n(10, 40), btRush: k(0, 4), btRec: k(0, 1) });
        if (pos === 'WR' || pos === 'TE') pfrRec.push({ p: f, g: id, t: off, drops: k(0, 1), btRec: k(0, 2) });
        if (!offense) {
          const targets = pos === 'CB' || pos === 'S' || pos === 'LB' ? k(2, 8) : 0;
          pfrDef.push({ p: f, g: id, t: off, targets, completions: Math.round(targets * n(0.4, 0.8)), yards: Math.round(targets * n(5, 11)), ratingSum: targets * n(60, 110), ints: 0, pressures: pos === 'DE' || pos === 'DT' ? k(1, 7) : k(0, 2), tackles: line.tkl ?? 0, missed: k(0, 2) });
        }
        snaps.push({ p: f, g: id, t: off, off: offense ? (pos === 'RB' && role === 'RB2' ? 20 : 60) : 0, def: offense ? 0 : 58, ...(pos === 'RB' || pos === 'WR' || pos === 'TE' ? { pos } : {}) });
        const opp = off === home ? away : home;
        playerWeeks.push({ p, name: `Player ${p}`, pos, kind, t: off, opp, g: id, wk: week, v: GAME_LOG.columns[kind].map(() => k(0, 20)) });
      }
    }
  }

  const ids = TEAMS.flatMap((t) => ROLES.map(([role, pos]) => ({ t, role, pos, p: pid(t, role) })));
  const ngsPassing: NgsPassing[] = ids.filter((x) => x.pos === 'QB').map((x) => ({ p: x.p, att: 150, cpoe: n(-5, 6) }));
  const ngsReceiving: NgsReceiving[] = ids.filter((x) => x.pos === 'WR' || x.pos === 'TE').map((x) => ({ p: x.p, tgt: 30, separation: n(2, 4), yacOverExpected: n(-1, 2) }));
  const ngsRushing: NgsRushing[] = ids.filter((x) => x.pos === 'RB').map((x) => ({ p: x.p, att: 60, ryoePerAtt: n(-1, 1) }));
  const roster: RosterPlayer[] = ids.map((x) => ({ gsis: x.p, pfr: `c-${x.p}`, name: `Player ${x.p}`, team: x.t, depth: x.pos, week: PLAYED, status: x.p === 'T05-S2' ? 'RES' : 'ACT' }));
  const contracts: Contract[] = ids.map((x) => {
    const cap = n(0.8, x.pos === 'QB' ? 30 : 12);
    return {
      gsis: x.p, apyMillions: cap, capPct: Math.round((cap / 120) * 1000) / 10, lastYear: FICTIONAL_SEASON + 1, baseSalaryMillions: Math.round(cap * 0.7 * 100) / 100,
      yearSigned: FICTIONAL_SEASON - 1, years: 3, valueMillions: cap * 3, guaranteedMillions: cap,
      seasons: [{ year: FICTIONAL_SEASON, base: Math.round(cap * 0.7 * 100) / 100, cap, cash: cap }, { year: FICTIONAL_SEASON + 1, base: cap, cap: cap * 1.1, cash: cap }],
    };
  });
  // one trade: T02's WR2 to T07 for T07's next-season 1st; and a roster history that shows the move
  const tradeDate = `${FICTIONAL_SEASON}-09-20`;
  const trades: TradeRow[] = [
    { id: 'x1', date: tradeDate, gave: 'T02', received: 'T07', pfr: 'c-T02-WR2', name: 'Player T02-WR2', pickSeason: null, pickRound: null },
    { id: 'x1', date: tradeDate, gave: 'T07', received: 'T02', pfr: null, name: '', pickSeason: FICTIONAL_SEASON + 1, pickRound: 1 },
  ];
  const rosterHistory: RosterHistory[] = [
    { p: 'T02-WR2', f: 'c-T02-WR2', n: 'Player T02-WR2', pos: 'WR', h: [[1, 'T02', 'ACT'], [4, 'T07', 'ACT']] },
    { p: 'T05-S2', f: 'c-T05-S2', n: 'Player T05-S2', pos: 'S', h: [[1, 'T05', 'ACT'], [3, 'T05', 'RES']] },
  ];
  const draft: DraftPick[] = TEAMS.slice(0, 4).map((t, i) => ({ season: FICTIONAL_SEASON, round: 1, pick: i + 1, team: t, gsis: pid(t, 'WR3'), name: `Player ${pid(t, 'WR3')}`, pos: 'WR' }));
  const depthCharts: DepthSnapshot[] = TEAMS.map((t) => {
    const rows = ROLES.map(([role, pos], i) => ({ grp: KIND[pos] === 'DEF' ? 'Defense' : 'Offense', pos, slot: i + 1, rank: Number(role.slice(-1)) || 1, id: pid(t, role), name: `Player ${pid(t, role)}` }));
    return { team: t, dt: `${FICTIONAL_SEASON}-10-05T12:00:00Z`, rows, prevDt: `${FICTIONAL_SEASON}-09-28T12:00:00Z`, prev: rows.filter((x) => x.pos !== 'TE') };
  });
  const injuries: InjuryRow[] = [
    { p: 'T01-RB1', t: 'T01', wk: PLAYED + 1, name: 'Player T01-RB1', pos: 'RB', report: 'Out', practice: 'DNP', injury: 'Ankle' },
    { p: 'T03-CB1', t: 'T03', wk: PLAYED + 1, name: 'Player T03-CB1', pos: 'CB', report: 'Questionable', practice: 'Limited', injury: 'Hamstring' },
  ];

  return {
    season: FICTIONAL_SEASON,
    league: FICTIONAL_LEAGUE,
    ...(opts.draftValue === false ? {} : { draftValue: FICTIONAL_DRAFT_VALUE }),
    depthGroups: { Offense: 'offense', Defense: 'defense' },
    games, teamGames, playerGames, pfrPass, pfrRush, pfrRec, pfrDef, snaps, ngsPassing, ngsReceiving, ngsRushing, roster, contracts, playerWeeks,
    rosterHistory, trades, draft, depthCharts, injuries,
  };
}
