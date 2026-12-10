/**
 * Projected stat lines this week for QBs, backs, receivers and tight ends (settings and method: STAT_PROJECTION in
 * config.ts). His per-game average x the opposing defense's factor for that stat at his position: what it allows per
 * game over the league's, shrunk toward 1.
 */
import { FANTASY_ALLOWED, GAME_LOG, LOG_KIND_BY_GROUP, STAT_PROJECTION, type StatProjectionConfig } from './config.ts';
import { round } from './stats.ts';
import type { PlayerResult, PlayerWeek, StatLine } from './types.ts';

export interface PropContext {
  /** gsis -> per-game sums over the games he played: { games, sums by log column }. */
  players: Map<string, { games: number; sums: number[] }>;
  /** defense|position -> what it allowed to that position: { games, sums by log column }. */
  allowed: Map<string, { games: number; sums: number[] }>;
  /** position -> the league's per team-game allowed, by log column. */
  league: Map<string, number[]>;
}

const addTo = (into: number[], v: number[]): void => { v.forEach((x, i) => { into[i] = (into[i] ?? 0) + x; }); };

export function propContext(weeks: PlayerWeek[]): PropContext {
  const players = new Map<string, { games: number; sums: number[] }>();
  const allowedSums = new Map<string, number[]>();
  const defGames = new Map<string, Set<string>>();
  for (const r of weeks) {
    if (r.kind === 'DEF') continue;
    const me = players.get(r.p) ?? { games: 0, sums: [] };
    me.games += 1; addTo(me.sums, r.v); players.set(r.p, me);
    const pos = FANTASY_ALLOWED.positionMap[r.pos];
    if (!pos) continue;
    const k = `${r.opp}|${pos}|${r.kind}`;
    const a = allowedSums.get(k) ?? []; addTo(a, r.v); allowedSums.set(k, a);
  }
  // a defense's games: every game it played (any offensive player's row against it)
  for (const r of weeks) if (r.kind !== 'DEF') defGames.set(r.opp, (defGames.get(r.opp) ?? new Set()).add(r.g));
  const allowed = new Map<string, { games: number; sums: number[] }>();
  const leagueSums = new Map<string, number[]>();
  let teamGames = 0;
  for (const s of defGames.values()) teamGames += s.size;
  for (const [k, sums] of allowedSums) {
    const [opp, pos, kind] = k.split('|') as [string, string, string];
    allowed.set(k, { games: defGames.get(opp)?.size ?? 0, sums });
    const lk = `${pos}|${kind}`;
    const l = leagueSums.get(lk) ?? []; addTo(l, sums); leagueSums.set(lk, l);
  }
  const league = new Map([...leagueSums].map(([k, v]) => [k, v.map((x) => (teamGames > 0 ? x / teamGames : 0))]));
  return { players, allowed, league };
}

/** One player's projected line against one defense; null for other positions or without data. */
export function projectLine(p: PlayerResult, opp: string, ctx: PropContext, cfg: StatProjectionConfig = STAT_PROJECTION): StatLine | null {
  const titles = cfg.columns[p.group];
  const me = ctx.players.get(p.id);
  if (!titles || !me || me.games <= 0) return null;
  const kind = LOG_KIND_BY_GROUP[p.group];
  const cols = GAME_LOG.columns[kind];
  const key = `${p.group}|${kind}`;
  const lg = ctx.league.get(key);
  const def = ctx.allowed.get(`${opp}|${key}`);
  const stats = titles.flatMap((title) => {
    const i = cols.findIndex((c) => c.title === title);
    if (i < 0) return [];
    const avg = (me.sums[i] ?? 0) / me.games;
    const l = lg?.[i] ?? 0;
    const k = l > 0 ? Math.max(cfg.priorGames, cfg.priorEvents / l) : cfg.priorGames;
    const factor = l > 0 && def ? ((def.sums[i] ?? 0) + k * l) / ((def.games + k) * l) : 1;
    return [{ label: cols[i]!.label, title, proj: round(avg * factor, cfg.decimals), avg: round(avg, cfg.decimals), factor: round(factor, cfg.factorDecimals) }];
  });
  return stats.length ? { games: me.games, stats } : null;
}
