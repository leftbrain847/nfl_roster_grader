/**
 * Projected stat lines this week for every position (settings and method: STAT_PROJECTION in config.ts). His per-game
 * average x the opponent's factor for that stat at his position group: what it gives up per game to that group over
 * the league's, shrunk toward 1. Offense: what a defense allows to QBs, backs, receivers, tight ends. Defense: what an
 * offense gives up to edge rushers, interior linemen, linebackers, corners, safeties.
 */
import { DEPTH_TO_GROUP, FANTASY_ALLOWED, GAME_LOG, LOG_KIND_BY_GROUP, STAT_PROJECTION, type PositionGroup, type StatProjectionConfig } from './config.ts';
import { round } from './stats.ts';
import type { PlayerResult, PlayerWeek, StatLine } from './types.ts';

export interface PropContext {
  /** gsis -> his sums over the games he played. */
  players: Map<string, { games: number; sums: number[] }>;
  /** opponent|group|kind -> what that team gave up to the group: games it played, sums by log column. */
  allowed: Map<string, { games: number; sums: number[] }>;
  /** group|kind -> the league's per team-game, by log column. */
  league: Map<string, number[]>;
}

const addTo = (into: number[], v: number[]): void => { v.forEach((x, i) => { into[i] = (into[i] ?? 0) + x; }); };

/**
 * `groupOf`: a ranked player's position group by id (defenders' weekly labels lump edge rushers in with linebackers,
 * so a ranked player's own group wins; others go by their weekly label).
 */
export function propContext(weeks: PlayerWeek[], groupOf: Map<string, PositionGroup> = new Map(), cfg: StatProjectionConfig = STAT_PROJECTION): PropContext {
  const bucket = (r: PlayerWeek): string | undefined => r.kind === 'DEF'
    ? groupOf.get(r.p) ?? DEPTH_TO_GROUP[r.pos] ?? cfg.extraPositions[r.pos]
    : FANTASY_ALLOWED.positionMap[r.pos];
  const players = new Map<string, { games: number; sums: number[] }>();
  const sums = new Map<string, number[]>();
  // each team's games as an opponent, on each side: offense rows count a defense's games, defense rows an offense's
  const games = new Map<string, Set<string>>();
  for (const r of weeks) {
    const side = r.kind === 'DEF' ? 'def' : 'off';
    games.set(`${r.opp}|${side}`, (games.get(`${r.opp}|${side}`) ?? new Set()).add(r.g));
    const me = players.get(r.p) ?? { games: 0, sums: [] };
    me.games += 1; addTo(me.sums, r.v); players.set(r.p, me);
    const g = bucket(r);
    if (!g) continue;
    const k = `${r.opp}|${g}|${r.kind}`;
    const a = sums.get(k) ?? []; addTo(a, r.v); sums.set(k, a);
  }
  const teamGames = (side: string): number => [...games].filter(([k]) => k.endsWith(`|${side}`)).reduce((n, [, s]) => n + s.size, 0);
  const total = { off: teamGames('off'), def: teamGames('def') };
  const allowed = new Map<string, { games: number; sums: number[] }>();
  const leagueSums = new Map<string, number[]>();
  for (const [k, v] of sums) {
    const [opp, g, kind] = k.split('|') as [string, string, string];
    const side = kind === 'DEF' ? 'def' : 'off';
    allowed.set(k, { games: games.get(`${opp}|${side}`)?.size ?? 0, sums: v });
    const l = leagueSums.get(`${g}|${kind}`) ?? []; addTo(l, v); leagueSums.set(`${g}|${kind}`, l);
  }
  const league = new Map([...leagueSums].map(([k, v]) => {
    const n = k.endsWith('|DEF') ? total.def : total.off;
    return [k, v.map((x) => (n > 0 ? x / n : 0))];
  }));
  return { players, allowed, league };
}

/** One player's projected line against one opponent; null for a position with no columns, or without data. */
export function projectLine(p: PlayerResult, opp: string, ctx: PropContext, cfg: StatProjectionConfig = STAT_PROJECTION): StatLine | null {
  const titles = cfg.columns[p.group];
  const me = ctx.players.get(p.id);
  if (!titles || !me || me.games <= 0) return null;
  const kind = LOG_KIND_BY_GROUP[p.group];
  const cols = GAME_LOG.columns[kind];
  const key = `${p.group}|${kind}`;
  const lg = ctx.league.get(key);
  const opponent = ctx.allowed.get(`${opp}|${key}`);
  const stats = titles.flatMap((title) => {
    const i = cols.findIndex((c) => c.title === title);
    if (i < 0) return [];
    const avg = (me.sums[i] ?? 0) / me.games;
    const l = lg?.[i] ?? 0;
    const k = l > 0 ? Math.max(cfg.priorGames, cfg.priorEvents / l) : cfg.priorGames;
    const factor = l > 0 && opponent ? ((opponent.sums[i] ?? 0) + k * l) / ((opponent.games + k) * l) : 1;
    return [{ label: cols[i]!.label, title, proj: round(avg * factor, cfg.decimals), avg: round(avg, cfg.decimals), factor: round(factor, cfg.factorDecimals) }];
  });
  return stats.length ? { games: me.games, stats } : null;
}
