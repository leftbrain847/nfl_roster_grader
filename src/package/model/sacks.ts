/**
 * Projected sacks for each pass rusher in a game this week (settings and the method: SACK_PROJECTION in config.ts).
 * Pressure is the stable signal; the opposing quarterback decides how much of it turns into sacks.
 */
import { LINE_TARGETS, SACK_PROJECTION, type SackProjectionConfig } from './config.ts';
import { lineStarters } from './line.ts';
import { round } from './stats.ts';
import type { ModelInputs, PlayerResult, PracticeReport, SackProjection } from './types.ts';

interface TeamPass { db: number; pressured: number; sacked: number }

export interface SackContext {
  /** Per team, over the team-games the PFR passing file covers. */
  teams: Map<string, TeamPass>;
  league: { pressureRate: number; sackRate: number; qbP2S: number; defenderConversion: number };
  /** Opponent team -> the quarterback expected to start (most dropbacks, on the roster, active, not ruled out). */
  qbs: Map<string, { id: string; name: string; pressured: number; p2s: number }>;
  /** Team -> line starters ruled out or off the active roster. */
  olOut: Map<string, { id: string; name: string; status: string }[]>;
  /** Rusher gsis -> his pressures per covered game and sacks per game played. */
  rushers: Map<string, { pressuresPerGame: number; sacksPerGame: number }>;
}

const add = <K>(m: Map<K, number>, k: K, v: number): void => { m.set(k, (m.get(k) ?? 0) + v); };

export function sackContext(inp: ModelInputs, practice: PracticeReport | undefined, cfg: SackProjectionConfig = SACK_PROJECTION): SackContext {
  const designation = new Map<string, string>();
  for (const rows of Object.values(practice?.teams ?? {})) for (const r of rows) if (r.game) designation.set(r.id, r.game);

  // team pass protection, on the team-games PFR covers (as the line grade does)
  const covered = new Set(inp.pfrPass.map((r) => `${r.t}|${r.g}`));
  const teams = new Map<string, TeamPass>();
  const team = (t: string): TeamPass => teams.get(t) ?? (teams.set(t, { db: 0, pressured: 0, sacked: 0 }), teams.get(t) as TeamPass);
  for (const r of inp.pfrPass) { team(r.t).pressured += r.pressured; team(r.t).sacked += r.sacked; }
  for (const r of inp.playerGames) if (r.db && covered.has(`${r.t}|${r.g}`)) team(r.t).db += r.db;
  let db = 0; let pressured = 0; let sacked = 0;
  for (const v of teams.values()) { db += v.db; pressured += v.pressured; sacked += v.sacked; }
  const qbP2S = pressured > 0 ? sacked / pressured : 0;

  // defenders: pressures (PFR) and sacks (play-by-play) per game; the league's sacks per defender pressure
  const pfrToGsis = new Map(inp.roster.filter((r) => r.pfr).map((r) => [r.pfr as string, r.gsis]));
  // a team-game counts as covered only when the defense file has most of its defenders (a partial game reads as quiet)
  const defRows = new Map<string, number>();
  for (const r of inp.pfrDef) add(defRows, `${r.t}|${r.g}`, 1);
  const defCovered = new Set([...defRows].filter(([, n]) => n >= cfg.minDefRows).map(([k]) => k));
  const pressures = new Map<string, number>();
  for (const r of inp.pfrDef) if (defCovered.has(`${r.t}|${r.g}`)) add(pressures, r.p, r.pressures);
  const sacksByGsisGame = new Map<string, number>();
  for (const r of inp.playerGames) if (r.sck) sacksByGsisGame.set(`${r.p}|${r.g}`, r.sck);
  const rushers = new Map<string, { pressuresPerGame: number; sacksPerGame: number }>();
  const games = new Map<string, number>(); const pfrGames = new Map<string, number>();
  const sacks = new Map<string, number>(); const coveredSacks = new Map<string, number>();
  for (const r of inp.snaps) {
    if (r.def <= 0) continue;
    add(games, r.p, 1);
    const g = pfrToGsis.get(r.p);
    const sk = g ? sacksByGsisGame.get(`${g}|${r.g}`) ?? 0 : 0;
    add(sacks, r.p, sk);
    if (defCovered.has(`${r.t}|${r.g}`)) { add(pfrGames, r.p, 1); add(coveredSacks, r.p, sk); }
  }
  // the league's sacks per defender pressure, both from the same covered games
  let defPressures = 0; let defSacks = 0;
  for (const [pfr, n] of games) {
    const gsis = pfrToGsis.get(pfr);
    const pg = pfrGames.get(pfr) ?? 0;
    const pr = pressures.get(pfr) ?? 0;
    defPressures += pr; defSacks += coveredSacks.get(pfr) ?? 0;
    if (!gsis || n <= 0 || pg <= 0) continue;
    rushers.set(gsis, { pressuresPerGame: pr / pg, sacksPerGame: (sacks.get(pfr) ?? 0) / n });
  }

  // each team's likely starting QB, and his pressure-to-sack shrunk toward the league's
  const qbPass = new Map<string, { pressured: number; sacked: number }>();
  for (const r of inp.pfrPass) {
    const q = qbPass.get(r.p) ?? { pressured: 0, sacked: 0 };
    q.pressured += r.pressured; q.sacked += r.sacked; qbPass.set(r.p, q);
  }
  const qbDb = new Map<string, number>();
  for (const r of inp.playerGames) if (r.db) add(qbDb, `${r.p}|${r.t}`, r.db);
  const qbs = new Map<string, { id: string; name: string; pressured: number; p2s: number }>();
  const best = new Map<string, number>();
  for (const r of inp.roster) {
    if (!cfg.qbDepth.includes(r.depth) || !cfg.activeStatuses.includes(r.status)) continue;
    if (cfg.olOutStatuses.includes(designation.get(r.gsis) ?? '')) continue;
    const n = qbDb.get(`${r.gsis}|${r.team}`) ?? 0;
    if (n <= (best.get(r.team) ?? 0)) continue;
    best.set(r.team, n);
    const q = (r.pfr ? qbPass.get(r.pfr) : undefined) ?? { pressured: 0, sacked: 0 };
    const k = cfg.qbPriorPressures;
    qbs.set(r.team, { id: r.gsis, name: r.name, pressured: q.pressured, p2s: (q.sacked + k * qbP2S) / (q.pressured + k) });
  }

  const olOut = new Map<string, { id: string; name: string; status: string }[]>();
  for (const s of lineStarters(inp, LINE_TARGETS)) {
    const d = designation.get(s.id);
    const status = d && cfg.olOutStatuses.includes(d) ? d : cfg.olMissingStatuses.includes(s.status) ? s.status : null;
    if (status) olOut.set(s.team, [...(olOut.get(s.team) ?? []), { id: s.id, name: s.name, status }]);
  }

  return {
    teams, qbs, olOut, rushers,
    league: {
      pressureRate: db > 0 ? pressured / db : 0,
      sackRate: db > 0 ? sacked / db : 0,
      qbP2S,
      defenderConversion: defPressures > 0 ? defSacks / defPressures : 0,
    },
  };
}

/** One rusher against one opponent; null when he or the opponent lacks the data. */
export function projectSacks(p: PlayerResult, opp: string, ctx: SackContext, cfg: SackProjectionConfig = SACK_PROJECTION): SackProjection | null {
  if (!cfg.groups.includes(p.group)) return null;
  const r = ctx.rushers.get(p.id);
  const t = ctx.teams.get(opp);
  const lg = ctx.league;
  if (!r || !t || t.db <= 0 || lg.pressureRate <= 0 || lg.qbP2S <= 0) return null;
  const pressureRateAllowed = t.pressured / t.db;
  const lineFactor = pressureRateAllowed / lg.pressureRate;
  const qb = ctx.qbs.get(opp) ?? null;
  const qbFactor = (qb?.p2s ?? lg.qbP2S) / lg.qbP2S;
  const proj = r.pressuresPerGame * lineFactor * lg.defenderConversion * qbFactor;
  const d = cfg.decimals;
  const rd = cfg.rateDecimals;
  return {
    proj: round(proj, d),
    actualPerGame: round(r.sacksPerGame, d),
    pressuresPerGame: round(r.pressuresPerGame, d),
    lineFactor: round(lineFactor, d),
    qbFactor: round(qbFactor, d),
    pressureRateAllowed: round(100 * pressureRateAllowed, rd),
    sackRateAllowed: round((100 * t.sacked) / t.db, rd),
    leagueSackRate: round(100 * lg.sackRate, rd),
    qb: qb ? { id: qb.id, name: qb.name, p2s: round(100 * qb.p2s, rd) } : null,
    olOut: ctx.olOut.get(opp) ?? [],
  };
}
