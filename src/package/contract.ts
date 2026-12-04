/**
 * The input contract: what any data source hands the package. The nflverse pipeline (pipeline/ with
 * src/sources/nflverse/) is one adapter that produces it; a host with other data writes its own.
 *
 * Two parts:
 * - `ModelInputs` (the tables below, typed in model/types.ts), passed to `buildModel`.
 * - `SourceLabels`, passed to `mountNflData`: the source's own wording, so the views never name a provider.
 *
 * Shared conventions
 * - Ids are plain strings and only need to agree across tables: a player id (`p`, `gsis`, `id`), a team id (`t`,
 *   `team`, `off`, `def`, `home`, `away`: the keys of `league.teams`) and a game id (`g`, `game`, `Game.id`).
 * - Dates are ISO strings (`YYYY-MM-DD`, or a full ISO time for depth snapshots). Money is millions of dollars;
 *   shares of the cap are percent (0-100). EPA is expected points added per play (or summed, where it says sum).
 * - Counts are whole plays, snaps or games. A missing optional table switches its section off; it never errors.
 *
 * `validateInputs` checks every row of every table against FIELDS and returns one sentence per problem
 * (an empty list when the input is usable). It names a missing field and, when a row has a key that is not in
 * the contract, suggests it as the likely misnamed one.
 */
import type { ModelInputs } from './model/types.ts';

export type {
  ModelInputs, Game, TeamGame, PlayerGame, PfrPassRow, PfrRushRow, PfrRecRow, PfrDefRow, SnapRow, PlayEpa, Participation,
  PersonnelCounts, NgsPassing, NgsReceiving, NgsRushing, RosterPlayer, PlayerWeek, Contract, ContractSeason, RosterHistory,
  TradeRow, DepthRow, DepthSnapshot, InjuryRow, DraftPick, LeagueTeam, LeagueDivision, LeagueConference, LeagueStructure,
  DraftValueTable,
} from './model/types.ts';

/** The data source's wording, shown in the views' notes and credits. Every field is plain text (rendered as text). */
export interface SourceLabels {
  /** The league's short name, as in "NFL record" or "the NFL's tiebreakers". */
  league: string;
  /** Article plus league name for rule notes: "an NFL" in "under an NFL rule". */
  ruleOwner: string;
  /** Who charts pressure, broken tackles, drops and coverage ("PFR"). */
  advancedStats: string;
  /** Where depth charts come from ("ESPN via nflverse"). */
  depthCharts: string;
  /** How depth charts are taken, one clause ("ESPN's depth charts as nflverse snapshots them (about twice a day)"). */
  depthMethod: string;
  /** Where the per-game stat lines come from, with article ("the nflverse weekly player stats"). */
  weeklyStats: string;
  /** Same, short, for the game log note ("the nflverse weekly stats"). */
  gameLogs: string;
  /** Where contracts come from ("OverTheCap via nflverse"). */
  contracts: string;
  /** Where injury reports come from, with article ("the NFL's injury reports via nflverse"). */
  injuries: string;
  /** The injury file's short name ("nflverse injuries"). */
  injuryFile: string;
  /** The note under practice participation (what one value per week means in this source). */
  practiceNote: string;
  /** The name of the series-success measure's source ("nflfastR's series_success"). */
  seriesSuccess: string;
  /** Credit paragraphs, in order, shown in About. */
  credits: string[];
}

type Kind = 'string' | 'number' | 'boolean' | 'array' | 'object' | 'string?' | 'number?' | 'boolean?' | 'array?' | 'object?';

/**
 * Every row table's fields: name -> kind (`?` = may be null or absent). Units:
 * - Game: id; week (1-based); gameday (YYYY-MM-DD); home, away (team ids); homeScore, awayScore (points, null until
 *   played); neutral (true at a neutral site).
 * - TeamGame: one offense in one game, garbage time out. game; off, def (team ids); offHome (1 home, else 0);
 *   passN, rushN (plays); passEpa, rushEpa (EPA summed); rushHits (sacks + QB hits by def); covN, covEpa
 *   (non-sack attempts and their EPA sum); passSs, rushSs (optional: series-success sums, 0-1 each play).
 * - PlayerGame: p, g, t; optional counts db (dropbacks), sk, car, tgt, tkl, tfl, sck, qbh, pd, int, ff; EPA sums
 *   dbEpa, carEpa, tgtEpa, big; success counts dbSucc, carSucc; cpoeSum/cpoeN (completion % over expected, summed
 *   and counted); rz ([targets, carries] per red-zone band, flattened).
 * - PfrPassRow (pressured, sacked: dropbacks), PfrRushRow (carries; ybc, yac: yards before and after contact;
 *   btRush, btRec: broken tackles), PfrRecRow (drops, btRec), PfrDefRow (coverage targets, completions, yards,
 *   ratingSum = passer rating allowed x targets, ints; pressures, tackles, missed): each keyed p, g, t.
 * - SnapRow: p, g, t; off, def (snaps); n (name, for linemen joined by name); pos (listed position).
 * - NgsPassing (att; cpoe: percentage points), NgsReceiving (tgt; separation: yards at the catch point;
 *   yacOverExpected: yards per catch), NgsRushing (att; ryoePerAtt: yards over expected per carry): season totals by p.
 * - RosterPlayer: gsis (player id); pfr (advanced-stats id or null); name; team; depth (chart position); week; status.
 * - PlayerWeek: p, name, pos, kind (passing | rushing | receiving | defense | kicking), t, opp, g, wk; v (one number
 *   per GAME_LOG column of that kind).
 * - Contract: gsis; apyMillions, baseSalaryMillions ($M); capPct (% of the cap); lastYear (season); optional
 *   yearSigned, years, valueMillions, guaranteedMillions, seasons[{ year, base, cap, cash } in $M].
 * - RosterHistory: p; f (advanced-stats id); n; pos; h ([week, team, status] at each change).
 * - TradeRow: id (trade id); date; gave, received (team ids); pfr, name (player) or pickSeason, pickRound,
 *   pickNumber, conditional (pick).
 * - DepthSnapshot: team; dt (ISO time); rows; prevDt; prev. DepthRow: grp, pos, slot (order on chart), rank
 *   (1 = starter), id, name.
 * - InjuryRow: p, t, wk, name, pos; report (Out | Doubtful | Questionable | ''); practice (the week's participation
 *   or ''); injury (body part).
 * - DraftPick: season, round, pick (overall), team, gsis (or null), name, pos.
 */
export const FIELDS: Record<string, Record<string, Kind>> = {
  games: { id: 'string', week: 'number', gameday: 'string', home: 'string', away: 'string', homeScore: 'number?', awayScore: 'number?', neutral: 'boolean' },
  teamGames: { game: 'string', off: 'string', def: 'string', offHome: 'number', passN: 'number', passEpa: 'number', rushN: 'number', rushEpa: 'number', rushHits: 'number', covN: 'number', covEpa: 'number', passSs: 'number?', rushSs: 'number?' },
  playerGames: {
    p: 'string', g: 'string', t: 'string', db: 'number?', dbEpa: 'number?', dbSucc: 'number?', sk: 'number?', cpoeSum: 'number?', cpoeN: 'number?',
    car: 'number?', carEpa: 'number?', carSucc: 'number?', tgt: 'number?', tgtEpa: 'number?', tkl: 'number?', tfl: 'number?', sck: 'number?',
    qbh: 'number?', pd: 'number?', int: 'number?', ff: 'number?', big: 'number?', rz: 'array?',
  },
  pfrPass: { p: 'string', g: 'string', t: 'string', pressured: 'number', sacked: 'number' },
  pfrRush: { p: 'string', g: 'string', t: 'string', carries: 'number', ybc: 'number', yac: 'number', btRush: 'number', btRec: 'number' },
  pfrRec: { p: 'string', g: 'string', t: 'string', drops: 'number', btRec: 'number' },
  pfrDef: { p: 'string', g: 'string', t: 'string', targets: 'number', completions: 'number', yards: 'number', ratingSum: 'number', ints: 'number', pressures: 'number', tackles: 'number', missed: 'number' },
  snaps: { p: 'string', g: 'string', t: 'string', off: 'number', def: 'number', n: 'string?', pos: 'string?' },
  ngsPassing: { p: 'string', att: 'number', cpoe: 'number' },
  ngsReceiving: { p: 'string', tgt: 'number', separation: 'number', yacOverExpected: 'number' },
  ngsRushing: { p: 'string', att: 'number', ryoePerAtt: 'number' },
  roster: { gsis: 'string', pfr: 'string?', name: 'string', team: 'string', depth: 'string', week: 'number', status: 'string' },
  contracts: {
    gsis: 'string', apyMillions: 'number', capPct: 'number', lastYear: 'number', baseSalaryMillions: 'number?', yearSigned: 'number?', years: 'number?',
    valueMillions: 'number?', guaranteedMillions: 'number?', seasons: 'array?',
  },
  playerWeeks: { p: 'string', name: 'string', pos: 'string', kind: 'string', t: 'string', opp: 'string', g: 'string', wk: 'number', v: 'array' },
  rosterHistory: { p: 'string', f: 'string?', n: 'string', pos: 'string', h: 'array' },
  trades: {
    id: 'string', date: 'string', gave: 'string', received: 'string', pfr: 'string?', name: 'string', pickSeason: 'number?', pickRound: 'number?',
    pickNumber: 'number?', conditional: 'boolean?',
  },
  draft: { season: 'number', round: 'number', pick: 'number', team: 'string', gsis: 'string?', name: 'string', pos: 'string' },
  depthCharts: { team: 'string', dt: 'string', rows: 'array', prevDt: 'string?', prev: 'array' },
  injuries: { p: 'string', t: 'string', wk: 'number', name: 'string', pos: 'string', report: 'string', practice: 'string', injury: 'string' },
};

/** Tables that must be present (possibly empty); the rest of FIELDS may be absent. */
export const REQUIRED_TABLES = [
  'games', 'teamGames', 'playerGames', 'pfrPass', 'pfrRush', 'pfrRec', 'pfrDef', 'snaps',
  'ngsPassing', 'ngsReceiving', 'ngsRushing', 'roster', 'contracts', 'playerWeeks',
] as const;

/** Most problems reported per table, so a wholesale misnaming gives a short list. */
const MAX_PER_TABLE = 5;

function kindOf(v: unknown): string {
  if (Array.isArray(v)) return 'array';
  if (v === null) return 'null';
  return typeof v;
}

function checkRow(table: string, i: number, row: unknown, fields: Record<string, Kind>): string[] {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return [`${table}[${i}] is not an object`];
  const r = row as Record<string, unknown>;
  const unknown = Object.keys(r).filter((k) => !(k in fields));
  const out: string[] = [];
  for (const [name, kind] of Object.entries(fields)) {
    const optional = kind.endsWith('?');
    const base = optional ? kind.slice(0, -1) : kind;
    const v = r[name];
    if (v === undefined || (v === null && optional)) {
      if (optional) continue;
      const hint = unknown.length ? ` (unrecognised: ${unknown.slice(0, 3).map((k) => `'${k}'`).join(', ')})` : '';
      out.push(`${table}[${i}]: missing field '${name}' (${base})${hint}`);
      continue;
    }
    if (kindOf(v) !== base) out.push(`${table}[${i}].${name}: expected ${base}, got ${kindOf(v)}`);
  }
  return out;
}

function checkLeague(x: unknown): string[] {
  if (x === null || typeof x !== 'object') return ['missing field \'league\' (conferences, teams, playoffSpotsPerConference, calendar)'];
  const l = x as Record<string, unknown>;
  const out: string[] = [];
  if (!Array.isArray(l.conferences) || l.conferences.length === 0) out.push('league.conferences: expected a non-empty array');
  else {
    l.conferences.forEach((c: unknown, i: number) => {
      const cc = c as Record<string, unknown> | null;
      if (!cc || typeof cc.id !== 'string') out.push(`league.conferences[${i}]: missing field 'id' (string)`);
      if (!cc || !Array.isArray(cc.divisions)) { out.push(`league.conferences[${i}]: missing field 'divisions' (array)`); return; }
      cc.divisions.forEach((d: unknown, j: number) => {
        const dd = d as Record<string, unknown> | null;
        if (!dd || typeof dd.name !== 'string') out.push(`league.conferences[${i}].divisions[${j}]: missing field 'name' (string)`);
        if (!dd || !Array.isArray(dd.teams) || dd.teams.some((t) => typeof t !== 'string')) {
          out.push(`league.conferences[${i}].divisions[${j}]: 'teams' must be an array of team ids`);
        }
      });
    });
  }
  if (l.teams === null || typeof l.teams !== 'object' || Array.isArray(l.teams)) out.push('league.teams: expected an object of team id -> { name }');
  else {
    for (const [id, t] of Object.entries(l.teams as Record<string, unknown>)) {
      if (!t || typeof (t as Record<string, unknown>).name !== 'string') out.push(`league.teams.${id}: missing field 'name' (string)`);
    }
  }
  if (typeof l.playoffSpotsPerConference !== 'number' || l.playoffSpotsPerConference < 1) out.push('league.playoffSpotsPerConference: expected a number >= 1');
  const cal = l.calendar as Record<string, unknown> | undefined;
  if (!cal || typeof cal.payWeeks !== 'number' || cal.payWeeks < 1) out.push('league.calendar.payWeeks: expected a number >= 1');
  return out;
}

/** Checks an input against the contract. Returns one sentence per problem; an empty list means usable. */
export function validateInputs(x: unknown): string[] {
  if (x === null || typeof x !== 'object') return ['inputs: expected an object'];
  const inp = x as Record<string, unknown>;
  const out: string[] = [];
  if (typeof inp.season !== 'number') out.push("missing field 'season' (number)");
  out.push(...checkLeague(inp.league));
  if (inp.draftValue !== undefined) {
    const d = inp.draftValue as Record<string, unknown> | null;
    if (!d || typeof d.label !== 'string') out.push("draftValue: missing field 'label' (string)");
    if (!d || !Array.isArray(d.pctOfCap) || d.pctOfCap.some((v) => typeof v !== 'number')) out.push("draftValue: 'pctOfCap' must be an array of numbers");
  }
  for (const [table, fields] of Object.entries(FIELDS)) {
    const rows = inp[table];
    if (rows === undefined) {
      if ((REQUIRED_TABLES as readonly string[]).includes(table)) out.push(`missing table '${table}'`);
      continue;
    }
    if (!Array.isArray(rows)) { out.push(`${table}: expected an array`); continue; }
    const found: string[] = [];
    for (let i = 0; i < rows.length && found.length < MAX_PER_TABLE; i++) found.push(...checkRow(table, i, rows[i], fields));
    out.push(...found.slice(0, MAX_PER_TABLE));
  }
  const known = new Set(['season', 'league', 'draftValue', ...Object.keys(FIELDS),
    'plays', 'prevPlays', 'participation', 'prevParticipation', 'personnelCounts', 'ratings']);
  for (const k of Object.keys(inp)) if (!known.has(k)) out.push(`unrecognised table '${k}' (not in the contract; misnamed?)`);
  return out;
}

/** Narrowing helper: the input, typed, when it passes `validateInputs`; throws with the problems otherwise. */
export function assertInputs(x: unknown): ModelInputs {
  const problems = validateInputs(x);
  if (problems.length) throw new Error(`Inputs don't match the contract:\n- ${problems.join('\n- ')}`);
  return x as ModelInputs;
}
