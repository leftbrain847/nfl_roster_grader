/**
 * Raw nflverse files -> the compact inputs the model needs. One function per source. Each returns its data plus
 * what it covers (game ids or latest week), which decides fresh / lagging / kept.
 */
import { gunzipSync } from 'node:zlib';
import { BIG_PLAYS, DEPTH, GAME_LOG, LINE_TARGETS, PERSONNEL, PLAY_FILTER, RED_ZONE, type DepthConfig, type LogKind } from '../src/package/model/config.ts';
import { NFLVERSE_DEPTH_GROUPS, NFLVERSE_GAME_LOG, PFR_TEAM_CODES } from '../src/sources/nflverse/conventions.ts';
import type {
  Contract, ContractSeason, DepthRow, DepthSnapshot, DraftPick, Game, InjuryRow, Participation, PlayEpa, NgsPassing, NgsReceiving, NgsRushing, PfrDefRow, PfrPassRow, PfrRecRow, PfrRushRow, PlayerGame,
  PlayerWeek, RosterHistory, RosterPlayer, SnapRow, TeamGame, TradeRow,
} from '../src/package/model/types.ts';
import { parseCsv, reader, type Table } from './csv.ts';
import type { SourceId } from './sources.ts';

export interface Extracted<T = unknown> {
  data: T;
  /** Game ids present (coverage 'games'). */
  games?: string[];
  /** Latest week present (coverage 'weeks'). */
  maxWeek?: number;
}

export function decode(buf: Uint8Array, name: string): string {
  const bytes = name.endsWith('.gz') ? gunzipSync(buf) : buf;
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('utf8');
}

const table = (buf: Uint8Array, name: string): Table => parseCsv(decode(buf, name));
const isReg = (v: string): boolean => v === 'REG';

export function extractSchedules(t: Table, season: number): Extracted<Game[]> {
  const r = reader(t);
  r.require('season', 'game_type', 'game_id', 'week', 'gameday', 'home_team', 'away_team', 'home_score', 'away_score', 'location');
  const games: Game[] = [];
  for (const row of t.rows) {
    if (r.num(row, 'season') !== season || !isReg(r.str(row, 'game_type'))) continue;
    const hs = r.opt(row, 'home_score');
    const as = r.opt(row, 'away_score');
    const done = hs !== null && as !== null;
    games.push({
      id: r.str(row, 'game_id'),
      week: r.num(row, 'week'),
      gameday: r.str(row, 'gameday'),
      home: r.str(row, 'home_team'),
      away: r.str(row, 'away_team'),
      homeScore: done ? hs : null,
      awayScore: done ? as : null,
      neutral: r.str(row, 'location') === 'Neutral',
    });
  }
  return { data: games, games: games.filter((g) => g.homeScore !== null).map((g) => g.id) };
}

export interface PbpData { teamGames: TeamGame[]; playerGames: PlayerGame[]; plays?: PlayEpa }

export function extractPbp(t: Table, season: number): Extracted<PbpData> {
  const r = reader(t);
  r.require('season', 'season_type', 'game_id', 'pass', 'rush', 'epa', 'qb_epa', 'wp', 'success', 'sack', 'qb_hit', 'pass_attempt', 'cpoe',
    'posteam', 'defteam', 'posteam_type', 'location', 'passer_player_id', 'receiver_player_id', 'rusher_player_id',
    'solo_tackle_1_player_id', 'tackle_for_loss_1_player_id', 'sack_player_id', 'qb_hit_1_player_id', 'pass_defense_1_player_id', 'interception_player_id',
    'yardline_100', 'series_success', 'play_id');
  const plays: PlayEpa = {};
  const zones = RED_ZONE.zones;
  /** Red zone counts: slot 2i = targets in zone i, 2i + 1 = carries. */
  const rz = (x: PlayerGame, yard: number | null, slot: 0 | 1): void => {
    if (yard === null) return;
    zones.forEach((z, i) => {
      if (yard > z.maxYardline) return;
      const a = (x.rz ??= Array<number>(2 * zones.length).fill(0));
      a[2 * i + slot] = (a[2 * i + slot] ?? 0) + 1;
    });
  };
  const cells = new Map<string, TeamGame>();
  const players = new Map<string, PlayerGame>();
  const gameIds = new Set<string>();
  const pg = (p: string, g: string, team: string): PlayerGame => {
    const k = `${p}|${g}`;
    let x = players.get(k);
    if (!x) players.set(k, (x = { p, g, t: team }));
    return x;
  };
  const add = (x: PlayerGame, key: keyof PlayerGame, v: number): void => {
    (x as unknown as Record<string, number>)[key] = ((x as unknown as Record<string, number>)[key] ?? 0) + v;
  };
  for (const row of t.rows) {
    if (r.num(row, 'season') !== season || r.str(row, 'season_type') !== PLAY_FILTER.seasonType) continue;
    const g = r.str(row, 'game_id');
    gameIds.add(g);
    const pass = r.num(row, 'pass') === 1;
    const rush = r.num(row, 'rush') === 1;
    if (!pass && !rush) continue;
    if (r.num(row, 'qb_kneel') === 1 || r.num(row, 'qb_spike') === 1 || r.num(row, 'two_point_attempt') === 1) continue;
    const epa = r.opt(row, 'epa');
    const off = r.str(row, 'posteam');
    const def = r.str(row, 'defteam');
    if (epa === null || !off || !def) continue;
    const success = r.num(row, 'success');
    const sack = r.num(row, 'sack') === 1;
    const attempt = r.num(row, 'pass_attempt') === 1;
    const yard = r.opt(row, 'yardline_100');
    (plays[g] ??= []).push([r.num(row, 'play_id'), Math.round(epa * 1000) / 1000]);

    // team cells (garbage time filtered)
    const wp = r.opt(row, 'wp');
    if (wp !== null && wp >= PLAY_FILTER.winProbability.min && wp <= PLAY_FILTER.winProbability.max) {
      const k = `${g}|${off}`;
      let c = cells.get(k);
      if (!c) {
        const home = r.str(row, 'posteam_type') === 'home' && r.str(row, 'location') !== 'Neutral' ? 1 : 0;
        cells.set(k, (c = { game: g, off, def, offHome: home, passN: 0, passEpa: 0, rushN: 0, rushEpa: 0, rushHits: 0, covN: 0, covEpa: 0, passSs: 0, rushSs: 0 }));
      }
      const ss = r.num(row, 'series_success');
      if (pass) {
        c.passN++;
        c.passEpa += epa;
        c.passSs = (c.passSs ?? 0) + ss;
        if (sack || r.num(row, 'qb_hit') === 1) c.rushHits++;
        if (attempt && !sack) {
          c.covN++;
          c.covEpa += epa;
        }
      } else {
        c.rushN++;
        c.rushEpa += epa;
        c.rushSs = (c.rushSs ?? 0) + ss;
      }
    }

    // players (every play)
    if (pass) {
      const qb = r.str(row, 'passer_id') || r.str(row, 'passer_player_id');
      if (qb) {
        const x = pg(qb, g, off);
        add(x, 'db', 1);
        add(x, 'dbEpa', r.opt(row, 'qb_epa') ?? epa);
        add(x, 'dbSucc', success);
        if (sack) add(x, 'sk', 1);
        const cpoe = r.opt(row, 'cpoe');
        if (cpoe !== null) {
          add(x, 'cpoeSum', cpoe);
          add(x, 'cpoeN', 1);
        }
      }
      const rec = r.str(row, 'receiver_player_id');
      if (rec && attempt && !sack) {
        const x = pg(rec, g, off);
        add(x, 'tgt', 1);
        add(x, 'tgtEpa', epa);
        rz(x, yard, 0);
      }
    } else {
      const rb = r.str(row, 'rusher_player_id');
      if (rb) {
        const x = pg(rb, g, off);
        add(x, 'car', 1);
        add(x, 'carEpa', epa);
        add(x, 'carSucc', success);
        rz(x, yard, 1);
      }
    }
    const credit = (col: string, key: keyof PlayerGame, v: number): void => {
      const id = r.str(row, col);
      if (id) add(pg(id, g, def), key, v);
    };
    for (const c of ['solo_tackle_1_player_id', 'solo_tackle_2_player_id', 'assist_tackle_1_player_id', 'assist_tackle_2_player_id',
      'assist_tackle_3_player_id', 'assist_tackle_4_player_id', 'tackle_with_assist_1_player_id', 'tackle_with_assist_2_player_id']) credit(c, 'tkl', 1);
    credit('tackle_for_loss_1_player_id', 'tfl', 1);
    credit('tackle_for_loss_2_player_id', 'tfl', 1);
    credit('sack_player_id', 'sck', 1);
    credit('half_sack_1_player_id', 'sck', 0.5);
    credit('half_sack_2_player_id', 'sck', 0.5);
    credit('qb_hit_1_player_id', 'qbh', 1);
    credit('qb_hit_2_player_id', 'qbh', 1);
    credit('pass_defense_1_player_id', 'pd', 1);
    credit('pass_defense_2_player_id', 'pd', 1);
    credit('interception_player_id', 'int', 1);
    // forced fumbles: optional columns (an older file without them just has none)
    credit('forced_fumble_player_1_player_id', 'ff', 1);
    credit('forced_fumble_player_2_player_id', 'ff', 1);
    // big plays: the EPA the play took from the offense, split evenly among the defenders who made one on it
    const makers = new Set(BIG_PLAYS.columns.map((c) => r.str(row, c)).filter(Boolean));
    if (makers.size && epa < 0) for (const id of makers) add(pg(id, g, def), 'big', -epa / makers.size);
  }
  const round4 = (x: number): number => Math.round(x * 1e4) / 1e4;
  const teamGames = [...cells.values()].map((c) => ({ ...c, passEpa: round4(c.passEpa), rushEpa: round4(c.rushEpa), covEpa: round4(c.covEpa) }));
  const playerGames = [...players.values()].map((x) => {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(x)) o[k] = typeof v === 'number' ? round4(v) : v;
    if (x.rz?.every((n) => n === 0)) delete o.rz;
    return o as unknown as PlayerGame;
  });
  return { data: { teamGames, playerGames, plays }, games: [...gameIds] };
}

export function extractRosters(t: Table, season: number): Extracted<RosterPlayer[]> {
  const r = reader(t);
  r.require('season', 'game_type', 'gsis_id', 'week', 'team', 'pfr_id', 'full_name', 'depth_chart_position', 'status');
  const latest = new Map<string, RosterPlayer>();
  const teamWeek = new Map<string, number>();
  let maxWeek = 0;
  for (const row of t.rows) {
    if (r.num(row, 'season') !== season || !isReg(r.str(row, 'game_type'))) continue;
    const gsis = r.str(row, 'gsis_id');
    const week = r.num(row, 'week');
    const team = r.str(row, 'team');
    if (!gsis || !team) continue;
    maxWeek = Math.max(maxWeek, week);
    teamWeek.set(team, Math.max(teamWeek.get(team) ?? 0, week));
    const prev = latest.get(gsis);
    if (prev && prev.week >= week) continue;
    latest.set(gsis, {
      gsis,
      pfr: r.str(row, 'pfr_id') || null,
      name: r.str(row, 'full_name') || r.str(row, 'football_name'),
      team,
      depth: r.str(row, 'depth_chart_position') || r.str(row, 'position'),
      week,
      status: r.str(row, 'status'),
    });
  }
  // keep a player only if his latest row is his team's latest week (otherwise he has since left that roster)
  const data = [...latest.values()].filter((p) => p.week === teamWeek.get(p.team));
  return { data, maxWeek };
}

/** Weekly rosters -> each player's team and status by week, keeping only the weeks where one of them changed. */
export function extractRosterHistory(t: Table, season: number): Extracted<RosterHistory[]> {
  const r = reader(t);
  r.require('season', 'game_type', 'gsis_id', 'week', 'team', 'pfr_id', 'full_name', 'position', 'status');
  const by = new Map<string, { f: string | null; n: string; pos: string; weeks: Map<number, [string, string]> }>();
  let maxWeek = 0;
  for (const row of t.rows) {
    if (r.num(row, 'season') !== season || !isReg(r.str(row, 'game_type'))) continue;
    const p = r.str(row, 'gsis_id');
    const team = r.str(row, 'team');
    if (!p || !team) continue;
    const week = r.num(row, 'week');
    maxWeek = Math.max(maxWeek, week);
    let x = by.get(p);
    if (!x) by.set(p, (x = { f: null, n: '', pos: '', weeks: new Map() }));
    x.f = r.str(row, 'pfr_id') || x.f;
    x.n = r.str(row, 'full_name') || x.n;
    x.pos = r.str(row, 'position') || x.pos;
    x.weeks.set(week, [team, r.str(row, 'status')]);
  }
  const data: RosterHistory[] = [];
  for (const [p, x] of by) {
    const h: [number, string, string][] = [];
    for (const w of [...x.weeks.keys()].sort((a, b) => a - b)) {
      const [team, status] = x.weeks.get(w) as [string, string];
      const last = h[h.length - 1];
      if (!last || last[1] !== team || last[2] !== status) h.push([w, team, status]);
    }
    data.push({ p, f: x.f, n: x.n, pos: x.pos, h });
  }
  return { data, maxWeek };
}

const team = (code: string): string => PFR_TEAM_CODES[code] ?? code;

/** Trades file -> this season's trade assets (players and picks). */
export function extractTrades(t: Table, season: number): Extracted<TradeRow[]> {
  const r = reader(t);
  r.require('trade_id', 'season', 'trade_date', 'gave', 'received', 'pick_season', 'pick_round', 'pfr_id', 'pfr_name');
  const data: TradeRow[] = [];
  for (const row of t.rows) {
    if (r.num(row, 'season') !== season) continue;
    data.push({
      id: r.str(row, 'trade_id'),
      date: r.str(row, 'trade_date'),
      gave: team(r.str(row, 'gave')),
      received: team(r.str(row, 'received')),
      pfr: r.str(row, 'pfr_id') || null,
      name: r.str(row, 'pfr_name'),
      pickSeason: r.opt(row, 'pick_season'),
      pickRound: r.opt(row, 'pick_round'),
      pickNumber: t.col('pick_number') >= 0 ? r.opt(row, 'pick_number') : null,
      conditional: t.col('conditional') >= 0 && r.opt(row, 'conditional') === 1,
    });
  }
  return { data };
}

/** Draft picks file -> this season's draft. */
export function extractDraft(t: Table, season: number): Extracted<DraftPick[]> {
  const r = reader(t);
  r.require('season', 'round', 'pick', 'team', 'gsis_id', 'pfr_player_name', 'position');
  const data: DraftPick[] = [];
  for (const row of t.rows) {
    if (r.num(row, 'season') !== season) continue;
    data.push({
      season, round: r.num(row, 'round'), pick: r.num(row, 'pick'), team: team(r.str(row, 'team')),
      gsis: r.str(row, 'gsis_id') || null, name: r.str(row, 'pfr_player_name'), pos: r.str(row, 'position'),
    });
  }
  return { data };
}

function ngsRows(t: Table, season: number, cols: string[]): { rows: string[][]; maxWeek: number; r: ReturnType<typeof reader> } {
  const r = reader(t);
  r.require('season', 'season_type', 'week', 'player_gsis_id', ...cols);
  let maxWeek = 0;
  const rows: string[][] = [];
  for (const row of t.rows) {
    if (r.num(row, 'season') !== season || !isReg(r.str(row, 'season_type'))) continue;
    const w = r.num(row, 'week');
    if (w === 0) rows.push(row);
    else maxWeek = Math.max(maxWeek, w);
  }
  return { rows, maxWeek, r };
}

export function extractNgsPassing(t: Table, season: number): Extracted<NgsPassing[]> {
  const { rows, maxWeek, r } = ngsRows(t, season, ['attempts', 'completion_percentage_above_expectation']);
  return { data: rows.map((x) => ({ p: r.str(x, 'player_gsis_id'), att: r.num(x, 'attempts'), cpoe: r.num(x, 'completion_percentage_above_expectation') })).filter((x) => x.p), maxWeek };
}

export function extractNgsReceiving(t: Table, season: number): Extracted<NgsReceiving[]> {
  const { rows, maxWeek, r } = ngsRows(t, season, ['targets', 'avg_separation', 'avg_yac_above_expectation']);
  return {
    data: rows.map((x) => ({ p: r.str(x, 'player_gsis_id'), tgt: r.num(x, 'targets'), separation: r.num(x, 'avg_separation'), yacOverExpected: r.num(x, 'avg_yac_above_expectation') })).filter((x) => x.p),
    maxWeek,
  };
}

export function extractNgsRushing(t: Table, season: number): Extracted<NgsRushing[]> {
  const { rows, maxWeek, r } = ngsRows(t, season, ['rush_attempts', 'rush_yards_over_expected_per_att']);
  return { data: rows.map((x) => ({ p: r.str(x, 'player_gsis_id'), att: r.num(x, 'rush_attempts'), ryoePerAtt: r.num(x, 'rush_yards_over_expected_per_att') })).filter((x) => x.p), maxWeek };
}

function pfrRows<T>(t: Table, season: number, cols: string[], map: (row: string[], r: ReturnType<typeof reader>) => T): Extracted<T[]> {
  const r = reader(t);
  r.require('season', 'game_type', 'game_id', 'pfr_player_id', 'team', ...cols);
  const data: T[] = [];
  const games = new Set<string>();
  for (const row of t.rows) {
    if (r.num(row, 'season') !== season || !isReg(r.str(row, 'game_type'))) continue;
    const g = r.str(row, 'game_id');
    if (!g || !r.str(row, 'pfr_player_id')) continue;
    games.add(g);
    data.push(map(row, r));
  }
  return { data, games: [...games] };
}

const base = (row: string[], r: ReturnType<typeof reader>) => ({ p: r.str(row, 'pfr_player_id'), g: r.str(row, 'game_id'), t: r.str(row, 'team') });

export const extractPfrPass = (t: Table, s: number): Extracted<PfrPassRow[]> =>
  pfrRows(t, s, ['times_pressured', 'times_sacked'], (row, r) => ({ ...base(row, r), pressured: r.num(row, 'times_pressured'), sacked: r.num(row, 'times_sacked') }));

export const extractPfrRush = (t: Table, s: number): Extracted<PfrRushRow[]> =>
  pfrRows(t, s, ['carries', 'rushing_yards_before_contact', 'rushing_yards_after_contact', 'rushing_broken_tackles', 'receiving_broken_tackles'], (row, r) => ({
    ...base(row, r),
    carries: r.num(row, 'carries'),
    ybc: r.num(row, 'rushing_yards_before_contact'),
    yac: r.num(row, 'rushing_yards_after_contact'),
    btRush: r.num(row, 'rushing_broken_tackles'),
    btRec: r.num(row, 'receiving_broken_tackles'),
  }));

export const extractPfrRec = (t: Table, s: number): Extracted<PfrRecRow[]> =>
  pfrRows(t, s, ['receiving_drop', 'receiving_broken_tackles'], (row, r) => ({ ...base(row, r), drops: r.num(row, 'receiving_drop'), btRec: r.num(row, 'receiving_broken_tackles') }));

export const extractPfrDef = (t: Table, s: number): Extracted<PfrDefRow[]> =>
  pfrRows(t, s, ['def_targets', 'def_completions_allowed', 'def_yards_allowed', 'def_passer_rating_allowed', 'def_ints', 'def_pressures', 'def_tackles_combined', 'def_missed_tackles'], (row, r) => {
    const targets = r.num(row, 'def_targets');
    return {
      ...base(row, r),
      targets,
      completions: r.num(row, 'def_completions_allowed'),
      yards: r.num(row, 'def_yards_allowed'),
      ratingSum: Math.round(r.num(row, 'def_passer_rating_allowed') * targets * 10) / 10,
      ints: r.num(row, 'def_ints'),
      pressures: r.num(row, 'def_pressures'),
      tackles: r.num(row, 'def_tackles_combined'),
      missed: r.num(row, 'def_missed_tackles'),
    };
  });

export const extractSnaps = (t: Table, s: number): Extracted<SnapRow[]> =>
  pfrRows(t, s, ['offense_snaps', 'defense_snaps', 'player', 'position'], (row, r) => ({
    ...base(row, r),
    off: r.num(row, 'offense_snaps'),
    def: r.num(row, 'defense_snaps'),
    ...(LINE_TARGETS.depth.includes(r.str(row, 'position')) ? { n: r.str(row, 'player') } : {}),
    ...(PERSONNEL.positions[r.str(row, 'position')] ? { pos: r.str(row, 'position') } : {}),
  }));

/** Last season's play-by-play, reduced to what the personnel join needs: EPA by game and play_id. */
export function extractPbpPlays(t: Table, season: number): Extracted<PlayEpa> {
  const r = reader(t);
  r.require('season', 'season_type', 'game_id', 'play_id', 'pass', 'rush', 'epa');
  const plays: PlayEpa = {};
  for (const row of t.rows) {
    if (r.num(row, 'season') !== season || r.str(row, 'season_type') !== PLAY_FILTER.seasonType) continue;
    if (r.num(row, 'pass') !== 1 && r.num(row, 'rush') !== 1) continue;
    if (r.num(row, 'qb_kneel') === 1 || r.num(row, 'qb_spike') === 1 || r.num(row, 'two_point_attempt') === 1) continue;
    const epa = r.opt(row, 'epa');
    if (epa === null) continue;
    (plays[r.str(row, 'game_id')] ??= []).push([r.num(row, 'play_id'), Math.round(epa * 1000) / 1000]);
  }
  return { data: plays, games: Object.keys(plays) };
}

/** "1 C, 2 G, 1 QB, 1 RB, 2 T, 1 TE, 3 WR" -> "11" (backs incl. fullbacks, then tight ends); null without a QB. */
export function grouping(personnel: string): string | null {
  const n: Record<string, number> = {};
  for (const part of personnel.split(',')) {
    const m = /^\s*(\d+)\s+([A-Z]+)\s*$/.exec(part);
    if (m) n[m[2] as string] = (n[m[2] as string] ?? 0) + Number(m[1]);
  }
  if (!n.QB) return null;
  const backs = Object.entries(PERSONNEL.positions).filter(([, g]) => g === 'RB').reduce((s, [p]) => s + (n[p] ?? 0), 0);
  return `${backs}${n.TE ?? 0}`;
}

/** FTN participation (via nflverse) -> each regular-season offensive play's grouping. */
export function extractParticipation(t: Table, season: number): Extracted<Participation> {
  const r = reader(t);
  r.require('nflverse_game_id', 'play_id', 'possession_team', 'offense_personnel');
  const data: Participation = {};
  for (const row of t.rows) {
    const g = r.str(row, 'nflverse_game_id');
    const m = /^(\d{4})_(\d{2})_/.exec(g);
    if (!m || Number(m[1]) !== season || Number(m[2]) > 18) continue;
    const code = grouping(r.str(row, 'offense_personnel'));
    const team = r.str(row, 'possession_team');
    if (!code || !team) continue;
    (data[g] ??= []).push([r.num(row, 'play_id'), team, code]);
  }
  return { data, games: Object.keys(data) };
}

/** The nflverse columns summed into one GAME_LOG column (by its title); a column with none is a bug. */
export function logColumnSources(kind: LogKind, title: string): string[] {
  const from = NFLVERSE_GAME_LOG.columns[kind][title];
  if (!from?.length) throw new Error(`no nflverse columns for the ${kind} game log column "${title}" (src/sources/nflverse/conventions.ts)`);
  return from;
}

/** Weekly player stats -> one game-log line per skill player and defender (columns set in GAME_LOG, spelled for
 * nflverse in NFLVERSE_GAME_LOG). */
export function extractPlayerWeeks(t: Table, season: number): Extracted<PlayerWeek[]> {
  const r = reader(t);
  const sources = Object.fromEntries((Object.keys(GAME_LOG.columns) as LogKind[]).map((k) => [k, GAME_LOG.columns[k].map((c) => logColumnSources(k, c.title))])) as Record<LogKind, string[][]>;
  const stats = [...new Set(Object.values(sources).flat(2))];
  r.require('player_id', 'player_display_name', 'position', 'position_group', 'season', 'week', 'season_type', 'game_id', 'team', 'opponent_team', ...stats);
  const games = new Set<string>();
  const data: PlayerWeek[] = [];
  for (const row of t.rows) {
    if (r.num(row, 'season') !== season || !isReg(r.str(row, 'season_type'))) continue;
    const g = r.str(row, 'game_id');
    if (g) games.add(g);
    const kind = NFLVERSE_GAME_LOG.groupKind[r.str(row, 'position_group')];
    const p = r.str(row, 'player_id');
    if (!kind || !p || !g) continue;
    data.push({
      p,
      name: r.str(row, 'player_display_name'),
      pos: r.str(row, 'position'),
      kind,
      t: r.str(row, 'team'),
      opp: r.str(row, 'opponent_team'),
      g,
      wk: r.num(row, 'week'),
      v: GAME_LOG.columns[kind].map((c, i) => {
        const k = 10 ** c.decimals;
        return Math.round((sources[kind][i] as string[]).reduce((s, col) => s + r.num(row, col), 0) * k) / k;
      }),
    });
  }
  return { data, games: [...games] };
}

const millions = (v: unknown): number | null => {
  const x = typeof v === 'bigint' ? Number(v) : typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN;
  return Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null;
};

/**
 * A contract's year-by-year rows, this season onward. The file's "Total" row and earlier years are dropped, and so
 * are void years: placeholder years after the deal really ends, listed with a made-up base salary and no cash. They
 * are the trailing rows with $0 cash paid.
 */
export function contractSeasons(history: unknown, season: number): ContractSeason[] {
  if (!Array.isArray(history)) return [];
  const out: ContractSeason[] = [];
  for (const h of history as Record<string, unknown>[]) {
    const year = Number(h?.year);
    if (!Number.isInteger(year) || year < season) continue;
    out.push({ year, base: millions(h.base_salary), cap: millions(h.cap_number), cash: millions(h.cash_paid) });
  }
  out.sort((a, b) => a.year - b.year);
  while (out.length && out[out.length - 1]?.cash === 0) out.pop();
  return out;
}

/**
 * Contracts parquet -> the current contract per player (active, latest signed), with this season's base salary from
 * its year-by-year `season_history`. hyparquet is loaded only here. Reading `season_history` takes ~1.3 GB of memory
 * (it holds every contract's every year), which is why the refresh runs Node with a larger heap. A file without that
 * column still gives the contract terms, with base salary unknown.
 */
export async function extractContracts(buf: Uint8Array, season: number): Promise<Extracted<Contract[]>> {
  const { parquetMetadataAsync, parquetReadObjects } = await import('hyparquet');
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  const meta = await parquetMetadataAsync(ab);
  const names = new Set(meta.schema.map((x) => x.name));
  const flat = ['is_active', 'year_signed', 'years', 'apy', 'apy_cap_pct', 'gsis_id'];
  const missing = flat.filter((c) => !names.has(c));
  if (missing.length) throw new Error(`missing columns: ${missing.join(', ')}`);
  // total value, guarantee and the yearly rows are extras: a file without them still gives the core terms
  const extra = ['value', 'guaranteed', 'season_history'].filter((c) => names.has(c));
  const rows = (await parquetReadObjects({ file: ab, columns: [...flat, ...extra] })) as Record<string, unknown>[];
  const best = new Map<string, { signed: number; c: Contract }>();
  const n = (v: unknown): number => (typeof v === 'bigint' ? Number(v) : typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN);
  for (const row of rows) {
    const gsis = typeof row.gsis_id === 'string' ? row.gsis_id : '';
    const signed = n(row.year_signed);
    const years = n(row.years);
    const apy = n(row.apy);
    if (!gsis || row.is_active !== true || !Number.isFinite(signed) || !Number.isFinite(apy)) continue;
    const prev = best.get(gsis);
    if (prev && prev.signed >= signed) continue;
    const capPct = n(row.apy_cap_pct);
    const year = Array.isArray(row.season_history)
      ? (row.season_history as Record<string, unknown>[]).find((h) => n(h?.year) === season)
      : undefined;
    const base = year ? n(year.base_salary) : NaN;
    const seasons = contractSeasons(row.season_history, season);
    // an extension keeps its old years, so the deal runs to the last real year listed; without yearly rows, to
    // signed + years
    const lastYear = seasons[seasons.length - 1]?.year ?? signed + (Number.isFinite(years) ? years : 1) - 1;
    best.set(gsis, {
      signed,
      c: {
        gsis,
        apyMillions: Math.round(apy * 100) / 100,
        capPct: Number.isFinite(capPct) ? Math.round(capPct * 1000) / 1000 : 0,
        lastYear,
        baseSalaryMillions: Number.isFinite(base) ? Math.round(base * 1000) / 1000 : null,
        yearSigned: signed,
        years: Number.isFinite(years) ? years : null,
        valueMillions: millions(row.value),
        guaranteedMillions: millions(row.guaranteed),
        seasons,
      },
    });
  }
  return { data: [...best.values()].map((b) => b.c) };
}

const dayOf = (dt: string): string => dt.slice(0, 10);
const daysApart = (a: string, b: string): number => (Date.parse(`${dayOf(b)}T00:00:00Z`) - Date.parse(`${dayOf(a)}T00:00:00Z`)) / 86_400_000;

/**
 * Depth charts (one file per season of dated snapshots, from 2025 on) -> per team, the newest snapshot and the one
 * to compare it with: the newest taken at least `minDaysBefore` days earlier. A snapshot much smaller than the
 * team's usual (a partial pull) is skipped for both. Only the groups in NFLVERSE_DEPTH_GROUPS are kept.
 */
export function extractDepthCharts(t: Table, cfg: DepthConfig = DEPTH, groups: Record<string, string> = NFLVERSE_DEPTH_GROUPS): Extracted<DepthSnapshot[]> {
  const r = reader(t);
  r.require('dt', 'team', 'player_name', 'gsis_id', 'pos_grp', 'pos_abb', 'pos_slot', 'pos_rank');
  const by = new Map<string, Map<string, DepthRow[]>>();
  for (const row of t.rows) {
    const grp = r.str(row, 'pos_grp');
    const team = r.str(row, 'team');
    const dt = r.str(row, 'dt');
    const id = r.str(row, 'gsis_id');
    if (!groups[grp] || !team || !dt) continue;
    const snaps = by.get(team) ?? new Map<string, DepthRow[]>();
    by.set(team, snaps);
    const rows = snaps.get(dt) ?? [];
    snaps.set(dt, rows);
    rows.push({ grp, pos: r.str(row, 'pos_abb'), slot: r.num(row, 'pos_slot'), rank: r.num(row, 'pos_rank'), id, name: r.str(row, 'player_name') });
  }
  const data: DepthSnapshot[] = [];
  for (const [team, snaps] of [...by].sort((a, b) => a[0].localeCompare(b[0]))) {
    const dts = [...snaps.keys()].sort();
    const full = Math.max(...dts.slice(-10).map((d) => snaps.get(d)?.length ?? 0));
    const ok = dts.filter((d) => (snaps.get(d)?.length ?? 0) >= cfg.minRowsShare * full);
    const dt = ok[ok.length - 1];
    if (!dt) continue;
    const prevDt = [...ok].reverse().find((d) => daysApart(d, dt) >= cfg.minDaysBefore) ?? null;
    const sort = (rows: DepthRow[]): DepthRow[] => [...rows].sort((a, b) => a.grp.localeCompare(b.grp) || a.slot - b.slot || a.rank - b.rank);
    data.push({ team, dt, rows: sort(snaps.get(dt) ?? []), prevDt, prev: prevDt ? sort(snaps.get(prevDt) ?? []) : [] });
  }
  return { data };
}

/** Injury reports -> one line per player per week (game designation and the week's practice status). */
export function extractInjuries(t: Table, season: number): Extracted<InjuryRow[]> {
  const r = reader(t);
  r.require('season', 'season_type', 'team', 'week', 'gsis_id', 'position', 'full_name', 'report_status', 'practice_status', 'report_primary_injury', 'practice_primary_injury');
  const data: InjuryRow[] = [];
  let maxWeek = 0;
  for (const row of t.rows) {
    if (r.num(row, 'season') !== season || !isReg(r.str(row, 'season_type'))) continue;
    const p = r.str(row, 'gsis_id');
    if (!p) continue;
    const wk = r.num(row, 'week');
    maxWeek = Math.max(maxWeek, wk);
    data.push({
      p, t: r.str(row, 'team'), wk, name: r.str(row, 'full_name'), pos: r.str(row, 'position'),
      report: r.str(row, 'report_status'), practice: r.str(row, 'practice_status'),
      injury: r.str(row, 'report_primary_injury') || r.str(row, 'practice_primary_injury'),
    });
  }
  return { data, maxWeek };
}

/** Dispatch: raw bytes of one source -> its compact data. */
export async function extract(id: SourceId, buf: Uint8Array, name: string, season: number): Promise<Extracted> {
  if (id === 'contracts') return extractContracts(buf, season);
  const t = table(buf, name);
  switch (id) {
    case 'schedules': return extractSchedules(t, season);
    case 'pbp': return extractPbp(t, season);
    case 'rosters': return extractRosters(t, season);
    case 'ngs_passing': return extractNgsPassing(t, season);
    case 'ngs_receiving': return extractNgsReceiving(t, season);
    case 'ngs_rushing': return extractNgsRushing(t, season);
    case 'pfr_pass': return extractPfrPass(t, season);
    case 'pfr_rush': return extractPfrRush(t, season);
    case 'pfr_rec': return extractPfrRec(t, season);
    case 'pfr_def': return extractPfrDef(t, season);
    case 'snaps': return extractSnaps(t, season);
    case 'player_weeks': return extractPlayerWeeks(t, season);
    case 'roster_moves': return extractRosterHistory(t, season);
    case 'trades': return extractTrades(t, season);
    case 'draft': return extractDraft(t, season);
    case 'depth_charts': return extractDepthCharts(t);
    case 'injuries': return extractInjuries(t, season);
    case 'pbp_prev': return extractPbpPlays(t, season);
    case 'participation':
    case 'participation_prev': return extractParticipation(t, season);
  }
}
