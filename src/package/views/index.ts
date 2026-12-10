/**
 * NFL Data views as a component: `mountNflData(root, data, host)` draws the model's output into `root` and returns a
 * teardown. Screens (SCREENS): This week (each player against the unit he faces, with projected sacks for pass
 * rushers; game cards, red zone, personnel, practice, points allowed), Stats (players or teams in one sortable table,
 * basic or advanced, plus fantasy for players: PLAYER_TABLE, TEAM_TABLE) and Front office (cap value by team, contract
 * value, the trade board, moves). Every player name opens his page and every team name its sheet. Everything it touches is inside `root` (plus one keydown listener on root's document for Escape, removed by
 * the teardown); where the data came from is worded by `host.source`. Text goes in as text, never HTML.
 */
import {
  ADJUST, GAME_LOG, MOVES, LINE, LINE_KEYS, LINE_TARGETS, PLAYOFF_SIM, TRADE_COST, POSITION_GROUPS, POSITIONS, STATS, UNIT_KEYS, UNITS, VALUE, VERDICT,
  type LineKey, type MoveKind, type PositionGroup, type RankingMode, type UnitKey, type Verdict,
  TEAM_SCHEDULE, FANTASY_ALLOWED, RED_ZONE, UNIT_METRICS, DEPTH, PERSONNEL, MATCHUP, COMPARE, type FantasyPos,
  SCREENS, BRAND, PLAYER_TABLE, TEAM_TABLE, LOG_KIND_BY_GROUP, SACK_PROJECTION, STATUS_MARK, TRADE_BOARD, PLAYER_BASIC, STAT_PROJECTION, type TeamColumnKey, type Screen, type PlayerColumnKey, type StatKey,
} from '../model/config.ts';
import { buildComparison, comparable } from '../model/compare.ts';
import { ordinal } from '../model/stats.ts';
import { logTotals } from '../model/profiles.ts';
import { share } from '../model/redZone.ts';
import type { ModelOutput, MatchupPlayer, SackProjection, TeamSchedule, PlayerStatus, MatchupSide, UnitClash, PracticeRow, PersonnelExact, DepthChartView, DepthEntry, UnitResult, ContractDetail, FrontOffice, LineTarget, Lineup, MoveGrade, TradeCard, TradeSide, PlayerContract, PlayerProfile, PlayerResult, PlayerValue, TeamResult } from '../model/types.ts';
import { elFor } from './ui';
import type { SourceLabels } from '../contract.ts';

/** What the host gives the views besides the data. */
export interface NflDataHost {
  /** Where the data came from, in the views' fine print and credits. */
  source: SourceLabels;
  /** The route to open on (the page's location hash without '#': "team-buf", "player-<id>", "compare-<id>,<id>"). */
  route?: string;
  /** Called with the new route when the views change it ('' = the front page). */
  onRoute?: (route: string) => void;
  /** The header's title (default BRAND.title). */
  title?: string;
}

/** Draw the views into `root`; returns a teardown that removes them and their listener. */
export function mountNflData(root: HTMLElement, data: ModelOutput, host: NflDataHost): () => void {
const src = host.source;
const render = (node: Node): void => root.replaceChildren(node);
const el = elFor(root.ownerDocument);
root.classList.add('nfl-data');

/** Moves listed at first; "Show more" adds this many again. */
const MOVES_PAGE = 60;

type View = Screen;

const state = {
  /** Opens on This week (the current week's matchups) when the data has it. */
  view: (data.thisWeek ? 'week' : 'stats') as View,
  /** Stats: players or teams, and the column set (PLAYER_TABLE.stats for players; TEAM_TABLE.sets for teams). */
  statsSide: 'players' as 'players' | 'teams',
  colSet: PLAYER_TABLE.stats[0] ?? 'basic',
  teamSet: Object.keys(TEAM_TABLE.sets)[0] ?? 'basic',
  /** Front office: cap value by team, contract value, the trade board, moves. */
  officeView: 'cap' as 'cap' | 'contracts' | 'trades' | 'moves',
  contractsKind: 'production' as 'production' | 'fantasy',
  /** Table sorts: a column key (or stat:/log: key) and direction; '' = the set's default. */
  tSort: '' as string,
  tDesc: true,
  teamSort: '' as string,
  teamDesc: true,
  /** Trade board: which calls to list. */
  tradeFilter: 'all' as Verdict | 'all',
  group: 'QB' as PositionGroup,
  /** Players screen: one team's players, or every team's. */
  prodTeam: 'all',
  mode: 'production' as RankingMode,
  team: null as string | null,
  /** The open player page, on top of the team sheet if both are open. */
  player: null as string | null,
  query: '',
  rosterBudget: VALUE.roster.budgetsMillions[0] ?? 0,
  moveTeam: 'all',
  moveGroup: 'all',
  moveKind: 'all',
  moveGraded: 'all',
  moveShown: MOVES_PAGE,
  fantasyPos: 'All',
  budget: VALUE.fantasy.budgetsMillions[0] ?? 0,
  lineupScope: 'season' as Lineup['scope'],
  office: null as string | null,
  open: new Set<string>(),
  faPos: 'WR' as FantasyPos,
  faWindow: 'season' as 'season' | 'recent',
  faAdjusted: true,
  weekView: 'matchups' as 'matchups' | 'fantasy' | 'redzone' | 'personnel' | 'practice',
  /** Matchups: game cards, or players against the unit they face (filtered by position and game, sorted). */
  mView: 'players' as 'games' | 'players',
  mGroup: (SACK_PROJECTION.groups[0] ?? 'QB') as PositionGroup,
  mGame: 'all',
  mSort: 'sacks' as 'score' | 'edge' | 'sacks',
  /** Projection table (QB, RB, WR, TE): sort column ('' = the first projected stat) and direction. */
  lSort: '' as string,
  /** The projection explainer stays open across redraws once opened. */
  blurbOpen: false,
  gamesHelpOpen: false,
  lDesc: true,
  prTeam: 'all',
  pTeam: '',
  rzTeam: '',
  rzWeek: 'season',
  metric: 'epa' as keyof typeof UNIT_METRICS,
  /** Players picked to compare (ids), and whether the side-by-side sheet is open. */
  compare: [] as string[],
  comparing: false,
  compareQuery: '',
};

const players = new Map(data.players.map((p) => [p.id, p]));
const teams = new Map(data.teams.map((t) => [t.team, t]));
const moves = data.moves ?? [];
const profiles = new Map((data.profiles ?? []).map((p) => [p.id, p]));
const depth = new Map((data.depthCharts ?? []).map((d) => [d.team, d]));
const schedules = new Map((data.schedules ?? []).map((x) => [x.team, x]));
// a data file from before line grades existed still opens its team sheets
for (const t of data.teams) {
  t.line ??= { passPro: null, runBlock: null };
  t.lineTargets ??= [];
}
// a data file from before the Money screen's values (or part of them) still loads
data.value = Object.assign({ players: [], rosters: [], fantasy: [], lineups: [], frontOffices: [] }, data.value as Partial<typeof data.value> | undefined);
const VERDICT_ORDER: Record<Verdict, number> = { buy: 0, 'stand pat': 1, sell: 2 };
const pct = (x: number): string => {
  const p = Math.round(100 * x);
  return p === 0 && x > 0 ? '<1%' : p === 100 && x < 1 ? '>99%' : `${p}%`;
};
const band = (g: number): string => (g >= 75 ? 'g5' : g >= 58 ? 'g4' : g >= 42 ? 'g3' : g >= 25 ? 'g2' : 'g1');
const signed = (x: number, d = 2): string => `${x >= 0 ? '+' : ''}${x.toFixed(d)}`;
const fmtDate = (iso: string | null): string => {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
};
const score = (p: PlayerResult): number => p.scores[state.mode] ?? p.scores.production;

function verdictPill(v: Verdict): HTMLElement {
  return el('span', { className: `pill v-${v.replace(' ', '-')}`, text: VERDICT.labels[v] });
}

/** After a redraw: put keyboard focus back on the control that caused it (the page is rebuilt each time). */
function focusOn(selector: string): void {
  root.querySelector<HTMLElement>(selector)?.focus();
}

/** Tell the host the route changed (the page keeps it in its location hash). */
function setHash(h: string): void {
  host.onRoute?.(h);
}

// ------------------------------------------------------------------ league table

const hasSeries = data.teams.some((t) => UNIT_KEYS.some((k) => t.units[k].series));
/** A unit on the chosen measure (EPA/play, or series success when the data has it). */
const unitOf = (t: TeamResult, k: UnitKey): Omit<UnitResult, 'series'> => (state.metric === 'series' && t.units[k].series) || t.units[k];
const metricValue = (x: number, signedEpa = true): string => {
  const m = UNIT_METRICS[state.metric];
  return m.percent ? `${(100 * x).toFixed(m.decimals)}%` : signedEpa ? signed(x, m.decimals) : x.toFixed(m.decimals);
};

function metricChips(): HTMLElement | null {
  if (!hasSeries) return null;
  return el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Grade units on' } }, (Object.keys(UNIT_METRICS) as (keyof typeof UNIT_METRICS)[]).map((m) =>
    chip(UNIT_METRICS[m].label, state.metric === m, () => { state.metric = m; draw(); }, `metric-${m}`)));
}

// ------------------------------------------------------------------ team sheet

function unitBar(t: TeamResult, k: UnitKey): HTMLElement {
  const u = unitOf(t, k);
  const m = UNIT_METRICS[state.metric];
  const side = UNITS[k].side === 'offense' ? m.offense : m.defense;
  const avg = data.teams.reduce((sum, x) => sum + unitOf(x, k).adjusted, 0) / Math.max(1, data.teams.length);
  return el('div', { className: `unit${k === t.weakest ? ' weakest' : ''}` }, [
    el('div', { className: 'unit-head' }, [
      el('span', { className: 'unit-name', text: UNITS[k].long }),
      el('span', { className: 'unit-rank num', text: `${ordinal(u.rank)} · ${u.grade}` }),
    ]),
    el('div', { className: 'bar', attrs: { role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(u.grade), 'aria-label': `${UNITS[k].long} grade` } }, [
      el('span', { className: `fill ${band(u.grade)}`, vars: { '--w': `${Math.max(2, u.grade)}%` } }),
      el('span', { className: 'mid' }),
    ]),
    el('div', { className: 'unit-sub num', text: `${metricValue(u.adjusted)} ${side} adjusted (avg ${metricValue(avg)}) · ${metricValue(u.raw)} raw · ${u.plays} plays` }),
  ]);
}

function statLine(p: PlayerResult): HTMLElement {
  return el('ul', { className: 'stats' }, p.stats.map((s) => {
    const d = STATS[s.key];
    return el('li', {}, [
      el('span', { className: 'st-label', text: d.label }),
      el('span', { className: 'st-val num', text: `${s.value.toFixed(d.decimals)}${d.suffix ?? ''}` }),
      el('span', { className: 'st-pct num', text: `${Math.round(s.pct)}` }),
      el('span', { className: 'st-bar' }, [el('span', { className: `fill ${band(s.pct)}`, vars: { '--w': `${Math.max(2, s.pct)}%` } })]),
    ]);
  }));
}

function contractText(c: PlayerContract | null): string {
  if (!c) return 'No contract on file';
  const terms = `$${c.apyMillions.toFixed(1)}M/yr · ${(100 * c.capPct).toFixed(1)}% of cap at signing · thru ${c.lastYear}`;
  return c.baseSalaryLeftMillions == null ? terms : `${terms} · base salary left ≈ $${c.baseSalaryLeftMillions.toFixed(2)}M`;
}

function playerCard(p: PlayerResult, opts: { showTeam: boolean; rank?: number }): HTMLElement {
  const open = state.open.has(p.id);
  const contract = contractText(p.contract);
  const s = score(p);
  return el('li', { className: `player${open ? ' open' : ''}` }, [
    el('button', {
      className: 'player-head target',
      attrs: { 'aria-expanded': String(open) },
      onClick: () => {
        if (open) state.open.delete(p.id);
        else state.open.add(p.id);
        draw();
      },
    }, [
      opts.rank !== undefined ? el('span', { className: 'p-rank num', text: String(opts.rank) }) : null,
      el('span', { className: 'p-main' }, [
        el('span', { className: 'p-name' }, [el('span', { text: p.name }), badges(p.id)]),
        el('span', { className: 'p-meta', text: `${opts.showTeam ? `${p.team} · ` : ''}${p.group} · ${p.volume} · #${p.rank} of ${p.qualifiedAtPosition}` }),
      ]),
      el('span', { className: `p-score num ${band(s)}`, text: String(Math.round(s)) }),
    ]),
    open ? el('div', { className: 'player-body' }, [
      statLine(p),
      el('p', { className: 'p-contract', text: contract }),
      profiles.has(p.id) ? el('button', { className: 'more', text: 'Game log and contract', attrs: { 'data-player': p.id }, onClick: () => openPlayer(p.id, `.more[data-player="${p.id}"]`) }) : null,
      el('p', { className: 'fine', text: 'Each stat: value, then percentile among qualified players at the position. Score = percentile of the weighted stat percentiles.' }),
    ]) : null,
  ]);
}

function lineBar(t: TeamResult, k: LineKey): HTMLElement {
  const r = t.line[k];
  const d = LINE[k];
  return el('div', { className: 'unit' }, [
    el('div', { className: 'unit-head' }, [
      el('span', { className: 'unit-name', text: d.label }),
      el('span', { className: 'unit-rank num', text: r ? `${ordinal(r.rank)} · ${r.grade}` : 'no data' }),
    ]),
    el('div', { className: 'bar', attrs: { role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(r?.grade ?? 0), 'aria-label': `${d.label} grade` } }, [
      el('span', { className: `fill ${band(r?.grade ?? 0)}`, vars: { '--w': `${Math.max(2, r?.grade ?? 0)}%` } }),
      el('span', { className: 'mid' }),
    ]),
    el('div', { className: 'unit-sub num', text: r ? `${r.value.toFixed(d.decimals)}${d.suffix ?? ''} ${d.stat}` : `${src.advancedStats} data missing` }),
  ]);
}

function lineCard(x: LineTarget): HTMLElement {
  return el('li', { className: 'player' }, [
    el('div', { className: 'player-head' }, [
      el('span', { className: 'p-main' }, [
        el('span', { className: 'p-name', text: x.name }),
        el('span', { className: 'p-meta', text: `${x.team} · ${x.depth} · ${Math.round(100 * x.snapShare)}% of snaps · ${contractText(x.contract)}` }),
      ]),
      el('span', { className: `p-score num ${band(x.lineGrade)}`, text: String(Math.round(x.lineGrade)) }),
    ]),
  ]);
}

function depthEntry(e: DepthEntry, key: string): HTMLElement {
  const bits = [
    el('span', { className: 'd-name', text: e.name }),
    e.score !== null ? el('span', { className: `d-score num ${band(e.score)}`, text: String(e.score), attrs: { title: `Production score (${e.group})` } }) : null,
    e.designation ? el('span', { className: 'd-tag d-inj', text: e.designation }) : null,
    e.change ? el('span', { className: `d-tag d-${e.change}`, text: e.change === 'new' ? DEPTH.labels.new : `${e.change === 'up' ? DEPTH.labels.up : DEPTH.labels.down} from ${e.prevRank}` }) : null,
  ];
  return el('li', { className: 'd-entry' }, [
    profiles.has(e.id) ? el('button', { className: 'd-link', attrs: { 'data-depth': key }, onClick: () => openPlayer(e.id, `[data-depth="${key}"]`) }, bits) : el('span', { className: 'd-link' }, bits),
  ]);
}

function depthSection(d: DepthChartView | undefined): HTMLElement {
  if (!d) return el('section', { className: 'shop' }, [el('h3', { text: 'Depth chart' }), el('p', { className: 'fine', text: 'No depth chart on file.' })]);
  const open = state.open.has(`depth-${d.team}`);
  return el('section', { className: 'shop depth' }, [
    el('h3', { text: 'Depth chart' }),
    el('p', { className: 'fine', text: `As of ${fmtDate(d.asOf)} (${src.depthCharts})${d.comparedWith ? ` · ${d.changes} ${d.changes === 1 ? 'change' : 'changes'} since ${fmtDate(d.comparedWith)}` : ' · no earlier snapshot to compare'}. Number = production score (ranked players). Tags: this week's injury designation, and moves since the earlier chart.` }),
    ...d.groups.map((g) => el('div', { className: 'd-group' }, [
      el('h4', { text: `${g.side === 'offense' ? 'Offense' : 'Defense'} (${g.name})` }),
      el('ul', { className: 'd-slots' }, g.slots.map((sl, i) => el('li', { className: 'd-slot' }, [
        el('span', { className: 'd-pos', text: sl.pos }),
        el('ol', { className: 'd-list' }, [
          ...(open ? sl.players : sl.players.slice(0, DEPTH.shownPerSlot)).map((e, k) => depthEntry(e, `${d.team}-${g.name}-${i}-${k}`)),
          ...sl.gone.map((x) => el('li', { className: 'd-entry d-gone', text: `${x.name} · ${DEPTH.labels.gone} (was ${x.prevRank})` })),
        ]),
      ]))),
    ])),
    d.groups.some((g) => g.slots.some((sl) => sl.players.length > DEPTH.shownPerSlot))
      ? el('button', { className: 'more', text: open ? 'Show fewer' : 'Show every player', attrs: { 'aria-expanded': String(open) }, onClick: () => { if (open) state.open.delete(`depth-${d.team}`); else state.open.add(`depth-${d.team}`); draw(); } })
      : null,
  ]);
}

/** Every game on the team's schedule with its core stats; games not played yet show the date. */
function scheduleSection(sc: TeamSchedule | undefined): HTMLElement | null {
  if (!sc?.games.length) return null;
  const S = TEAM_SCHEDULE.stats;
  const epaText = (x: number | null): string => (x === null ? '-' : signed(x, TEAM_SCHEDULE.epaDecimals));
  const head: [string, string][] = [
    ['Wk', 'Week'], ['Opp', 'Opponent (@ = away)'], ['Result', 'Result, or game day'],
    ['EPA O', 'Offense EPA per play (garbage time removed)'], ['EPA D', 'EPA per play allowed by the defense (lower is better)'],
    ...S.map((c): [string, string] => [c.label, c.title]),
  ];
  const statCells = (v: (number | null)[] | null, extra = 0): HTMLElement[] => S.map((c, i) => {
    const x = v?.[i];
    return el('td', { className: 'num', text: x === null || x === undefined ? '-' : x.toFixed(c.decimals + extra) });
  });
  const played = sc.games.filter((g) => g.result).length;
  return el('section', { className: 'shop' }, [
    el('h3', { text: 'Schedule' }),
    el('div', { className: 'table-wrap' }, [
      el('table', { className: 'log' }, [
        el('thead', {}, [el('tr', {}, head.map(([h, title], i) => el('th', { text: h, className: i < 2 ? 'left' : '', attrs: { scope: 'col', title } })))]),
        el('tbody', {}, sc.games.map((g) => el('tr', { className: g.result ? '' : 'upcoming' }, [
          el('th', { className: 'num left', attrs: { scope: 'row' }, text: String(g.wk) }),
          el('td', { className: 'left' }, [
            teams.has(g.opp) ? el('button', { className: 'link', text: `${g.home ? '' : '@'}${g.opp}`, attrs: { 'data-sched': `${sc.team}-${g.wk}` }, onClick: () => openTeam(g.opp) }) : el('span', { text: `${g.home ? '' : '@'}${g.opp}` }),
          ]),
          el('td', { className: 'num', text: g.result || fmtDate(g.gameday) }),
          el('td', { className: 'num', text: epaText(g.offEpa) }),
          el('td', { className: 'num', text: epaText(g.defEpa) }),
          ...statCells(g.v),
        ]))),
        played ? el('tfoot', {}, [el('tr', {}, [
          el('th', { className: 'left', attrs: { scope: 'row' }, text: 'Avg' }),
          el('td', { className: 'left', attrs: { colspan: '2' }, text: `${played} played` }),
          el('td', { className: 'num', text: epaText(sc.season.offEpa) }),
          el('td', { className: 'num', text: epaText(sc.season.defEpa) }),
          ...statCells(sc.season.v, TEAM_SCHEDULE.avgExtraDecimals),
        ])]) : null,
      ]),
    ]),
    el('p', { className: 'fine', text: `EPA O / EPA D = expected points added per play on offense, and allowed on defense, with garbage time removed (the plays behind the unit grades; not opponent-adjusted). Avg = per game; EPA over all plays. ${S.map((c) => `${c.label} = ${c.title}`).join(' · ')}. Yards and sacks from ${src.weeklyStats}, summed by team. Tap an opponent for its sheet.` }),
  ]);
}

function teamSheet(t: TeamResult): HTMLElement {
  const list = (ids: string[]) => el('ol', { className: 'players' }, ids.map((id) => players.get(id)).filter((p): p is PlayerResult => !!p).map((p) => playerCard(p, { showTeam: true })));
  let shop: HTMLElement;
  if (t.verdict === 'buy' && t.need?.line) {
    const d = LINE[t.need.line];
    shop = el('section', { className: 'shop' }, [
      el('h3', { text: `Where to buy: ${t.need.label}` }),
      el('p', { className: 'fine', text: `Starting linemen from the selling teams with the best ${d.label.toLowerCase()} (${d.stat}), up to ${LINE_TARGETS.perSeller} per team. The score is their line's grade, not an individual one: open data has no per-lineman stat.` }),
      t.lineTargets.length ? el('ol', { className: 'players' }, t.lineTargets.map(lineCard)) : el('p', { className: 'fine', text: 'No starters found on selling teams.' }),
    ]);
  } else if (t.verdict === 'buy' && t.need) {
    shop = el('section', { className: 'shop' }, [
      el('h3', { text: `Where to buy: ${t.need.label}` }),
      el('p', { className: 'fine', text: `Top producers at ${t.need.positions.join(' / ')} on teams that should sell.` }),
      t.buyTargets.length ? list(t.buyTargets) : el('p', { className: 'fine', text: 'No qualified seller players at these positions yet.' }),
    ]);
  } else if (t.verdict === 'sell') {
    shop = el('section', { className: 'shop' }, [
      el('h3', { text: 'Trade chips' }),
      el('p', { className: 'fine', text: 'Their best producers on the active roster.' }),
      t.chips.length ? list(t.chips) : el('p', { className: 'fine', text: 'No qualified players.' }),
    ]);
  } else {
    shop = el('section', { className: 'shop' }, [el('p', { className: 'fine', text: 'Standing pat: no shopping list.' })]);
  }
  return el('div', { className: 'sheet-backdrop', onClick: (e) => { if (e.target === e.currentTarget) closeTeam(); } }, [
    el('article', { className: 'sheet', attrs: { role: 'dialog', 'aria-modal': String(!state.player), ...(state.player ? { 'aria-hidden': 'true' } : {}), 'aria-label': `${t.name} roster grade` } }, [
      el('header', { className: 'sheet-head' }, [
        el('div', {}, [
          el('p', { className: 'eyebrow', text: `${t.division} · ${t.record}` }),
          el('h2', { text: `${t.team} ${t.name}` }),
        ]),
        el('button', { className: 'close', text: 'Close', onClick: closeTeam }),
      ]),
      el('div', { className: 'verdict-box' }, [
        el('dl', { className: 'facts' }, [
          el('div', {}, [el('dt', { text: PLAYOFF_SIM.label }), el('dd', { className: 'num', text: pct(t.playoffOdds) })]),
          el('div', {}, [el('dt', { text: 'Schedule left' }), el('dd', { className: 'num', text: `${ordinal(t.scheduleLeftRank)} hardest · ${t.gamesLeft} games` })]),
          el('div', {}, [el('dt', { text: 'Strength' }), el('dd', { className: 'num', text: `${signed(t.strength, 1)} pts/game` })]),
        ]),
      ]),
      el('section', { className: 'units' }, [metricChips(), ...UNIT_KEYS.map((k) => unitBar(t, k))]),
      el('section', { className: 'units' }, [
        el('h3', { text: 'Offensive line' }),
        el('p', { className: 'fine', text: 'Team level, not opponent-adjusted. Also reflects the QB, backs and scheme.' }),
        ...LINE_KEYS.map((k) => lineBar(t, k)),
      ]),
      scheduleSection(schedules.get(t.team)),
      depthSection(depth.get(t.team)),
      el('section', { className: 'shop' }, [
        el('h3', { text: 'Trade view' }),
        el('p', { className: 'st-tags' }, [verdictPill(t.verdict), el('span', { className: 'reason', text: ` ${t.reason}` })]),
      ]),
      shop,
    ]),
  ]);
}

function openTeam(team: string): void {
  if (!teams.has(team)) return;
  state.team = team;
  setHash(`team-${team.toLowerCase()}`);
  draw();
  root.querySelector<HTMLElement>('.sheet .close')?.focus();
}

function closeTeam(): void {
  const last = state.team;
  state.team = null;
  setHash('');
  draw();
  if (last) focusOn(`tr[data-team="${last}"], [data-team-open="${last}"]`);
}

// ------------------------------------------------------------------ player page

const money = (m: number | null, d = 1): string => (m === null ? '-' : `$${m.toFixed(d)}M`);

function gameLog(p: PlayerProfile): HTMLElement {
  const cols = GAME_LOG.columns[p.kind];
  const head = ['Wk', 'Opp', 'Result', 'Snap%', ...cols.map((c) => c.label)];
  const titles = ['Week', 'Opponent (@ = away)', 'Result', 'Share of the team\'s snaps on his side of the ball', ...cols.map((c) => c.title)];
  const cells = (v: number[]): HTMLElement[] => cols.map((c, i) => el('td', { className: 'num', text: (v[i] ?? 0).toFixed(c.decimals) }));
  const traded = new Set(p.log.map((r) => r.team)).size > 1;
  const rows = p.log.map((r) => el('tr', {}, [
    el('th', { className: 'num left', attrs: { scope: 'row' }, text: String(r.wk) }),
    el('td', { className: 'left', text: `${traded ? `${r.team} ` : ''}${r.home ? '' : '@'}${r.opp}` }),
    el('td', { className: 'num', text: r.result || '-' }),
    el('td', { className: 'num', text: r.snapPct === null ? '-' : String(r.snapPct) }),
    ...cells(r.v),
  ]));
  return el('div', { className: 'table-wrap' }, [
    el('table', { className: 'log' }, [
      el('thead', {}, [el('tr', {}, head.map((h, i) => el('th', { text: h, className: i < 2 ? 'left' : '', attrs: { scope: 'col', title: titles[i] ?? h } })))]),
      el('tbody', {}, rows),
      el('tfoot', {}, [el('tr', {}, [
        // only the first column is pinned (sticky): a pinned cell spanning several columns would cover the totals
        el('th', { className: 'left', attrs: { scope: 'row' }, text: 'Total' }),
        el('td', { className: 'left', attrs: { colspan: '3' }, text: `${p.log.length} games` }),
        ...cells(logTotals(p.log, cols.map((c) => c.decimals))),
      ])]),
    ]),
  ]);
}

function contractBox(c: ContractDetail | null): HTMLElement {
  if (!c) return el('p', { className: 'fine', text: 'No contract on file.' });
  const terms = [
    c.years !== null && c.valueMillions !== null ? `${c.years} ${c.years === 1 ? 'year' : 'years'}, ${money(c.valueMillions)}` : null,
    `${money(c.apyMillions)} per year`,
    c.guaranteedMillions !== null ? `${money(c.guaranteedMillions)} guaranteed` : null,
    c.yearSigned !== null ? `signed ${c.yearSigned}` : null,
    `through ${c.lastYear}`,
  ].filter((x): x is string => !!x).join(' · ');
  return el('div', { className: 'contract' }, [
    el('p', { className: 'terms', text: terms }),
    c.seasons.length ? el('div', { className: 'table-wrap' }, [
      el('table', { className: 'log' }, [
        el('thead', {}, [el('tr', {}, ['Year', 'Base salary', 'Cap hit', 'Cash paid'].map((h, i) => el('th', { text: h, className: i ? '' : 'left', attrs: { scope: 'col' } })))]),
        el('tbody', {}, c.seasons.map((s) => el('tr', {}, [
          el('th', { className: 'num left', attrs: { scope: 'row' }, text: String(s.year) }),
          el('td', { className: 'num', text: money(s.base, 2) }),
          el('td', { className: 'num', text: money(s.cap, 2) }),
          el('td', { className: 'num', text: money(s.cash, 2) }),
        ]))),
      ]),
    ]) : null,
    c.baseSalaryLeftMillions !== null ? el('p', { className: 'fine', text: `Base salary left this season ≈ ${money(c.baseSalaryLeftMillions, 2)}: what a team trading for him now takes on.` }) : null,
    el('p', { className: 'fine', text: `Cap hit = what he counts against his team's cap that year. Contract figures from ${src.contracts}.` }),
  ]);
}

/** His latest practice status and game designation (and a reserve list), at the top of his page. */
function statusBox(st: PlayerStatus | undefined, team: string): HTMLElement | null {
  // a data file from before player statuses: say nothing rather than "not listed"
  if (!st) return null;
  const r = st.report;
  const current = !!r && r.wk === st.reportWeek;
  const tags = [
    st.reserve ? el('span', { className: 'd-tag d-inj', text: st.reserve }) : null,
    current && r.practice ? el('span', { className: `d-tag ${tagClass(r.practice)}`, text: `${r.practice} practice` }) : null,
    current && r.game ? el('span', { className: `d-tag ${tagClass(r.game)}`, text: r.game }) : null,
  ].filter((x): x is HTMLElement => !!x);
  const lineOf = (x: NonNullable<PlayerStatus['report']>): string => [x.practice ? `${x.practice} practice` : null, x.game, x.injury || null].filter(Boolean).join(' · ');
  const text = !st.reportWeek
    ? `No ${team} injury report on file yet.`
    : !r
      ? `Not on any injury report this season (${team}'s newest is week ${st.reportWeek}).`
      : current
        ? `Week ${r.wk} report: ${lineOf(r) || 'listed, no detail'}.`
        : `Not on ${team}'s week ${st.reportWeek} injury report (last listed week ${r.wk}: ${lineOf(r) || 'no detail'}).`;
  return el('section', { className: 'shop' }, [
    el('h3', { text: 'Practice status' }),
    tags.length ? el('p', { className: 'st-tags' }, tags) : null,
    el('p', { className: 'p-contract', text }),
    el('p', { className: 'fine', text: `${src.practiceNote} Week = the newest report his team has filed (teams file on different days, none on a bye). From ${src.injuries}.` }),
  ]);
}

/** His game this week, at the top of his page: the unit he faces, the edge, projected sacks for a pass rusher. */
function weekMatchup(id: string): HTMLElement | null {
  const m = data.thisWeek?.matchupPlayers?.find((x) => x.id === id);
  if (!m) return null;
  return el('section', { className: 'shop' }, [
    el('h3', { text: `Week ${data.thisWeek?.week ?? ''} matchup` }),
    el('p', { className: 'p-contract' }, [
      el('span', { text: 'vs ' }), teamLink(m.opp, `wm-${id}`),
      el('span', { text: m.vs ? ` · his ${Math.round(m.score)} against their ${m.vs.label} ${m.vs.grade} (${ordinal(m.vs.rank)})${m.word && m.edge !== null ? ` · ${m.word} ${m.edge >= 0 ? '+' : ''}${m.edge}` : ''}` : ' · no grade for the unit he faces' }),
    ]),
    m.sacks ? el('p', { className: 'p-contract', text: `Projected sacks ${m.sacks.proj.toFixed(2)}` }) : null,
    m.sacks ? sackLine(m.sacks) : null,
    m.line ? el('p', { className: 'p-contract', text: `Projected: ${m.line.stats.map((x) => `${x.proj.toFixed(STAT_PROJECTION.decimals)} ${x.label}`).join(' · ')}` }) : null,
    m.line ? el('p', { className: 'fine', text: `His per-game average over ${m.line.games} games × what ${m.opp} gives up per game to his position group against the league: ${m.line.stats.map((x) => `${x.label} ${x.avg.toFixed(STAT_PROJECTION.decimals)} ×${x.factor.toFixed(STAT_PROJECTION.factorDecimals)}`).join(' · ')}.` }) : null,
    el('button', { className: 'more', text: 'All matchups at his position', onClick: () => { state.view = 'week'; state.weekView = 'matchups'; state.mView = 'players'; state.mGroup = m.group; state.mGame = 'all'; state.team = null; closePlayer(); } }),
  ]);
}

function playerSheet(p: PlayerProfile): HTMLElement {
  const ranked = players.get(p.id);
  return el('div', { className: 'sheet-backdrop', onClick: (e) => { if (e.target === e.currentTarget) closePlayer(); } }, [
    el('article', { className: 'sheet player-sheet', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': `${p.name} game log and contract` } }, [
      el('header', { className: 'sheet-head' }, [
        el('div', {}, [
          el('p', { className: 'eyebrow' }, [teamLink(p.team, `ps-${p.id}`, `${p.team} ${teams.get(p.team)?.name ?? ''}`.trim()), el('span', { text: ` · ${p.pos}` })]),
          el('h2', { text: p.name }),
        ]),
        el('button', { className: 'close', text: 'Close', onClick: closePlayer }),
      ]),
      weekMatchup(p.id),
      compareButton(p.id),
      statusBox(p.status, p.team),
      ranked ? el('section', { className: 'shop' }, [
        el('h3', { text: `#${ranked.rank} of ${ranked.qualifiedAtPosition} ${POSITIONS[ranked.group].label}s` }),
        statLine(ranked),
        el('p', { className: 'fine', text: 'Each stat: value, then percentile among qualified players at the position.' }),
      ]) : null,
      el('section', { className: 'shop' }, [
        el('h3', { text: 'Game log' }),
        gameLog(p),
        el('p', { className: 'fine', text: `Snap% = share of the team's ${GAME_LOG.snapSide[p.kind] === 'off' ? 'offense' : 'defense'} snaps. ${GAME_LOG.columns[p.kind].map((c) => `${c.label} = ${c.title}`).join(' · ')}.` }),
      ]),
      el('section', { className: 'shop' }, [el('h3', { text: 'Contract' }), contractBox(p.contract)]),
    ]),
  ]);
}

// ------------------------------------------------------------------ compare players

const compareHash = (): string => (state.compare.length ? `compare-${state.compare.join(',')}` : '');

function toggleCompare(id: string): void {
  if (state.compare.includes(id)) state.compare = state.compare.filter((x) => x !== id);
  else if (state.compare.length < COMPARE.max && comparable(data, id)) state.compare = [...state.compare, id];
  if (!state.compare.length) state.comparing = false;
  if (state.comparing) setHash(compareHash());
  draw();
}

/** On a player page: add him to (or take him out of) the comparison. */
function compareButton(id: string): HTMLElement {
  const inIt = state.compare.includes(id);
  const full = !inIt && state.compare.length >= COMPARE.max;
  const b = el('button', {
    className: 'more',
    text: inIt ? `In compare (${state.compare.length}/${COMPARE.max}): remove` : full ? `Compare is full (${COMPARE.max})` : `Add to compare (${state.compare.length}/${COMPARE.max})`,
    attrs: { 'data-compare': id, 'aria-pressed': String(inIt) },
    onClick: () => { toggleCompare(id); root.querySelector<HTMLElement>(`[data-compare="${id}"]`)?.focus(); },
  });
  if (full) b.disabled = true;
  return b;
}

function openCompare(): void {
  if (!state.compare.length) return;
  state.comparing = true;
  setHash(compareHash());
  draw();
  root.querySelector<HTMLElement>('.compare-sheet .close')?.focus();
}

function closeCompare(): void {
  state.comparing = false;
  setHash(state.player ? `player-${state.player}` : state.team ? `team-${state.team.toLowerCase()}` : '');
  draw();
  root.querySelector<HTMLElement>('.compare-bar .more, .player-sheet .close')?.focus();
}

/** Fixed at the bottom while players are picked and the comparison isn't open. */
function compareBar(): HTMLElement | null {
  if (!state.compare.length || state.comparing) return null;
  const names = state.compare.map((id) => profiles.get(id)?.name ?? players.get(id)?.name ?? id).join(', ');
  return el('div', { className: 'compare-bar', attrs: { role: 'region', 'aria-label': 'Compare players' } }, [
    el('span', { className: 'compare-names', text: `Compare ${state.compare.length}/${COMPARE.max}: ${names}` }),
    el('button', { className: 'more', text: 'Open', onClick: openCompare }),
    el('button', { className: 'close', text: 'Clear', onClick: () => { state.compare = []; draw(); } }),
  ]);
}

/** Add a player from inside the comparison: any player with a page or a score (no linemen). */
function compareSearch(): HTMLElement | null {
  if (state.compare.length >= COMPARE.max) return null;
  const results = el('ul', { className: 'players', attrs: { 'aria-live': 'polite' } });
  const fill = (): void => {
    const q = fold(state.compareQuery);
    const hits = q.length < GAME_LOG.searchMinChars ? [] : (data.profiles ?? []).filter((p) => !state.compare.includes(p.id) && folded.get(p.id)?.includes(q)).slice(0, GAME_LOG.searchResults);
    results.replaceChildren(...hits.map((p) => el('li', { className: 'player' }, [
      el('button', { className: 'player-head', onClick: () => { state.compareQuery = ''; toggleCompare(p.id); root.querySelector<HTMLElement>('.compare-sheet .search')?.focus(); } }, [
        el('span', { className: 'p-main' }, [el('span', { className: 'p-name', text: p.name }), el('span', { className: 'p-meta', text: `${p.team} · ${p.pos}` })]),
      ]),
    ])));
  };
  const input = el('input', { className: 'search', attrs: { type: 'search', placeholder: `Add a player (${state.compare.length}/${COMPARE.max})`, 'aria-label': 'Add a player to compare', autocomplete: 'off', enterkeyhint: 'search' } });
  input.value = state.compareQuery;
  input.addEventListener('input', () => { state.compareQuery = input.value; fill(); });
  fill();
  return el('div', { className: 'finder' }, [input, results]);
}

function compareSheet(): HTMLElement {
  const c = buildComparison(state.compare, data);
  const n = c.players.length;
  let section = '';
  const body: HTMLElement[] = [];
  for (const r of c.rows) {
    if (r.section !== section) {
      section = r.section;
      // a plain cell, not the pinned first column: a pinned cell spanning every column would cover the others
      body.push(el('tr', { className: 'cmp-sec' }, [el('td', { attrs: { colspan: String(n + 1) }, text: section })]));
    }
    body.push(el('tr', {}, [
      el('th', { className: 'left', attrs: { scope: 'row', ...(r.title ? { title: r.title } : {}) }, text: r.label }),
      ...r.cells.map((cell) => el('td', { className: `num${cell.best ? ' cmp-best' : ''}` }, [
        el('span', { className: 'cmp-val', text: cell.text }),
        cell.sub ? el('span', { className: 'cmp-sub', text: cell.sub }) : null,
      ])),
    ]));
  }
  return el('div', { className: 'sheet-backdrop', onClick: (e) => { if (e.target === e.currentTarget) closeCompare(); } }, [
    el('article', { className: 'sheet compare-sheet', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Compare players' } }, [
      el('header', { className: 'sheet-head' }, [
        el('div', {}, [el('p', { className: 'eyebrow', text: `${n} of ${COMPARE.max} players` }), el('h2', { text: 'Compare' })]),
        el('button', { className: 'close', text: 'Close', onClick: closeCompare }),
      ]),
      el('div', { className: 'table-wrap' }, [
        el('table', { className: 'log cmp' }, [
          el('thead', {}, [el('tr', {}, [
            el('th', { className: 'left', attrs: { scope: 'col' }, text: '' }),
            ...c.players.map((p) => el('th', { attrs: { scope: 'col' } }, [
              el('span', { className: 'cmp-name', text: p.name }),
              el('span', { className: 'cmp-sub', text: `${p.team} · ${p.pos}` }),
              el('button', { className: 'cmp-remove', text: 'Remove', attrs: { 'aria-label': `Remove ${p.name}` }, onClick: () => toggleCompare(p.id) }),
            ])),
          ])]),
          el('tbody', {}, body),
        ]),
      ]),
      compareSearch(),
      el('p', { className: 'fine', text: 'Box score from the game log, with per-game figures underneath; only the sections that apply to the players picked. Advanced stats show the real value, with the percentile among qualified players at his position underneath. Green = best in the row, where it means the same for each (ranks only within one position; contract costs and games played never). Surplus = what his production is worth (the cap hit paid at that production percentile at his position) minus his cap hit. Linemen and specialists can\'t be compared: open data has no individual score for them. Share this view with the page\'s link.' }),
    ]),
  ]);
}

/** What to focus when the player page closes: a selector for the control that opened it. */
let playerOpener = '';

function openPlayer(id: string, opener: string): void {
  if (!profiles.has(id)) return;
  playerOpener = opener;
  state.player = id;
  setHash(`player-${id}`);
  draw();
  root.querySelector<HTMLElement>('.player-sheet .close')?.focus();
}

function closePlayer(): void {
  state.player = null;
  setHash(state.team ? `team-${state.team.toLowerCase()}` : '');
  draw();
  const back = playerOpener ? root.querySelector<HTMLElement>(playerOpener) : null;
  (back ?? root.querySelector<HTMLElement>(state.team ? '.sheet .close' : '.search'))?.focus();
}

/** For matching names as typed: no accents, no apostrophes or periods, lowercase ("D’Andre" == "dandre"). */
const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’‘`.]/g, '').toLowerCase().trim();
const folded = new Map((data.profiles ?? []).map((p) => [p.id, fold(p.name)]));

/** Find any player with a page, ranked or not. Typing redraws only the result list, so the box keeps focus. */
function playerSearch(): HTMLElement {
  const results = el('ul', { className: 'players', attrs: { 'aria-live': 'polite' } });
  const fill = (): void => {
    const q = fold(state.query);
    const all = q.length < GAME_LOG.searchMinChars ? [] : (data.profiles ?? []).filter((p) => folded.get(p.id)?.includes(q));
    const hits = all.slice(0, GAME_LOG.searchResults);
    results.replaceChildren(...hits.map((p) => el('li', { className: 'player' }, [
      el('button', { className: 'player-head', onClick: () => openPlayer(p.id, '.search') }, [
        el('span', { className: 'p-main' }, [
          el('span', { className: 'p-name', text: p.name }),
          el('span', { className: 'p-meta', text: `${p.team} · ${p.pos} · ${p.log.length} games` }),
        ]),
      ]),
    ])));
    if (all.length > hits.length) results.appendChild(el('li', { className: 'fine', text: `${all.length - hits.length} more: keep typing to narrow it down.` }));
    if (q.length >= GAME_LOG.searchMinChars && !hits.length) results.replaceChildren(el('li', { className: 'fine', text: 'No player found.' }));
  };
  const input = el('input', { className: 'search', attrs: { type: 'search', placeholder: 'Find a player: game log and contract', 'aria-label': 'Find a player', autocomplete: 'off', enterkeyhint: 'search' } });
  input.value = state.query;
  input.addEventListener('input', () => { state.query = input.value; fill(); });
  fill();
  return el('div', { className: 'finder' }, [input, results]);
}

// ------------------------------------------------------------------ player rankings

/** Position chips (no line: linemen are graded by team, on the Teams side). */
function positionChips(): HTMLElement {
  return el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Position' } }, POSITION_GROUPS.map((g) =>
    chip(g, state.group === g, () => { state.group = g; state.tSort = ''; draw(); }, `pos-${g}`)));
}

function teamPick(): HTMLElement {
  const teamCodes = [...teams.keys()].sort();
  return el('div', { className: 'picks' }, [
    selectBox('Team', state.prodTeam, [['all', 'All teams'], ...teamCodes.map((t): [string, string] => [t, `${t} ${teams.get(t)?.name ?? ''}`.trim()])], (v) => { state.prodTeam = v; draw(); }),
    state.prodTeam !== 'all' ? el('button', { className: 'more', text: `${state.prodTeam} team page`, attrs: { 'data-team-open': state.prodTeam }, onClick: () => openTeam(state.prodTeam) }) : null,
  ]);
}

/** Stats: players or teams, basic or advanced (or fantasy, for players), in one sortable table. */
function statsView(): HTMLElement {
  const side = el('div', { className: 'chips seg', attrs: { role: 'group', 'aria-label': 'Players or teams' } }, [
    chip('Players', state.statsSide === 'players', () => { state.statsSide = 'players'; draw(); }, 'side-players'),
    chip('Teams', state.statsSide === 'teams', () => { state.statsSide = 'teams'; draw(); }, 'side-teams'),
  ]);
  if (state.statsSide === 'teams') return el('section', { className: 'rankings' }, [
    side,
    el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Team columns' } }, Object.entries(TEAM_TABLE.sets).map(([k, x]) =>
      chip(x.label, state.teamSet === k, () => { state.teamSet = k; state.teamSort = ''; draw(); }, `tcols-${k}`))),
    state.teamSet === 'advanced' ? metricChips() : null,
    teamTable(),
    el('p', { className: 'fine', text: state.teamSet === 'advanced'
      ? `Unit grades 0-100 (50 = average) from opponent-adjusted ${state.metric === 'series' ? 'series success' : 'EPA per play'}, garbage time removed. Line grades are team level: ${LINE.passPro.label.toLowerCase()} from ${LINE.passPro.stat}, ${LINE.runBlock.label.toLowerCase()} from ${LINE.runBlock.stat}. ${PLAYOFF_SIM.label}. Tap a column to sort, a team for its page.`
      : `Per game: ${TEAM_SCHEDULE.stats.map((c) => `${c.label} = ${c.title.toLowerCase()}`).join(' · ')}. ${PLAYOFF_SIM.label}. Tap a column to sort, a team for its page.` }),
  ]);
  const group = state.group;
  const atPosition = data.players.filter((p) => p.group === group);
  const pos = POSITIONS[group];
  const weights = Object.entries(pos.weights).map(([k, w]) => `${STATS[k as keyof typeof STATS].label} ${Math.round(100 * (w ?? 0))}%`).join(' · ');
  const minWord = { dropbacks: 'dropbacks', carries: 'carries', targets: 'targets', defenseSnaps: 'defense snaps' }[pos.minimum.per];
  const shown = atPosition.filter((p) => state.prodTeam === 'all' || p.team === state.prodTeam).length;
  if (!PLAYER_TABLE.stats.includes(state.colSet)) state.colSet = PLAYER_TABLE.stats[0] ?? 'basic';
  const modes = data.rankingModes.length > 1
    ? el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Ranking' } }, data.rankingModes.map((m) => chip(m[0]!.toUpperCase() + m.slice(1), state.mode === m, () => { state.mode = m; draw(); })))
    : null;
  return el('section', { className: 'rankings' }, [
    side,
    profiles.size ? playerSearch() : null,
    positionChips(),
    el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Columns' } }, PLAYER_TABLE.stats.map((k) =>
      chip(PLAYER_TABLE.sets[k]?.label ?? k, state.colSet === k, () => { state.colSet = k; state.tSort = ''; draw(); }, `cols-${k}`))),
    state.colSet === 'advanced' ? modes : null,
    teamPick(),
    el('h2', { className: 'pos-title', text: `${state.prodTeam === 'all' ? '' : `${state.prodTeam} `}${pos.label}s` }),
    shown ? playerTable(group, atPosition, state.colSet) : el('p', { className: 'fine', text: `No qualified ${pos.label.toLowerCase()}s on ${state.prodTeam} yet.` }),
    el('p', { className: 'fine', text: `${state.colSet === 'basic' ? `Season totals from ${src.gameLogs}. ` : ''}Score = production, 0-100 percentile at the position (${weights}). Listed: players over ${pos.minimum.perTeamGame} ${minWord} per team game; ${atPosition.length} qualified${state.prodTeam === 'all' ? '' : `, ${shown} on ${state.prodTeam}: scores and ranks are still league-wide`}. Offensive linemen are graded by team: Teams, Advanced. Tap a column to sort, a name for his page, a team for its page.` }),
  ]);
}

// ------------------------------------------------------------------ teams table

function teamTable(): HTMLElement {
  const set = TEAM_TABLE.sets[state.teamSet] ?? Object.values(TEAM_TABLE.sets)[0]!;
  type Col = { key: string; label: string; title: string; decimals: number; lowerIsBetter: boolean; get: (t: TeamResult) => number | null; band?: boolean; pct?: boolean };
  const sched = (t: TeamResult) => schedules.get(t.team);
  const cols: Col[] = set.columns.flatMap((c: TeamColumnKey): Col[] => {
    if (c === 'game') return TEAM_SCHEDULE.stats.map((x, i) => ({ key: `game:${i}`, label: x.label, title: `${x.title} per game`, decimals: x.decimals + TEAM_SCHEDULE.avgExtraDecimals, lowerIsBetter: TEAM_TABLE.lowerIsBetterGame.includes(x.title), get: (t) => sched(t)?.season.v[i] ?? null }));
    if (c === 'units') return UNIT_KEYS.map((k) => ({ key: `unit:${k}`, label: UNITS[k].short, title: `${UNITS[k].long} grade`, decimals: 0, lowerIsBetter: false, get: (t) => unitOf(t, k).grade, band: true }));
    if (c === 'line') return LINE_KEYS.map((k) => ({ key: `line:${k}`, label: LINE[k].label, title: `${LINE[k].label} grade (${LINE[k].stat})`, decimals: 0, lowerIsBetter: false, get: (t) => t.line[k]?.grade ?? null, band: true }));
    const d = TEAM_TABLE.columns[c];
    const get: Record<typeof c, (t: TeamResult) => number | null> = {
      record: (t) => t.wins + t.ties / 2,
      odds: (t) => t.playoffOdds,
      pointDiff: (t) => t.pointDiff / Math.max(1, t.wins + t.losses + t.ties),
      epaO: (t) => sched(t)?.season.offEpa ?? null,
      epaD: (t) => sched(t)?.season.defEpa ?? null,
      strength: (t) => t.strength,
      schedLeft: (t) => t.scheduleLeftRank,
    };
    return [{ key: c, ...d, lowerIsBetter: !!d.lowerIsBetter, get: get[c], pct: c === 'odds' }];
  });
  const applied = !!state.teamSort && cols.some((c) => c.key === state.teamSort);
  const sortKey = applied ? state.teamSort : set.sort === 'units' || set.sort === 'line' || set.sort === 'game' ? cols[0]?.key ?? 'odds' : set.sort;
  const sortCol = cols.find((c) => c.key === sortKey);
  const desc = applied ? state.teamDesc : !(sortCol?.lowerIsBetter ?? false);
  const rows = [...data.teams].sort((a, b) => {
    const x = sortCol?.get(a) ?? null;
    const y = sortCol?.get(b) ?? null;
    if (x === null || y === null) return x === y ? a.team.localeCompare(b.team) : x === null ? 1 : -1;
    return (desc ? y - x : x - y) || a.team.localeCompare(b.team);
  });
  const head = (c: Col): HTMLElement => {
    const on = c.key === sortKey;
    return el('th', { attrs: { scope: 'col', title: c.title, 'aria-sort': on ? (desc ? 'descending' : 'ascending') : 'none' } }, [
      el('button', { className: 'th-btn', text: `${c.label}${on ? (desc ? ' ↓' : ' ↑') : ''}`, attrs: { 'data-sort': c.key }, onClick: () => {
        if (on) state.teamDesc = !desc; else state.teamDesc = !c.lowerIsBetter;
        state.teamSort = c.key; draw(); focusOn(`[data-sort="${c.key}"]`);
      } }),
    ]);
  };
  const cell = (t: TeamResult, c: Col): HTMLElement => {
    const x = c.get(t);
    if (x === null) return el('td', { className: 'num', text: '-' });
    if (c.band) return el('td', { className: 'num' }, [el('span', { className: `num grade ${band(x)}`, text: x.toFixed(0) })]);
    if (c.pct) return el('td', { className: 'num', text: pct(x) });
    if (c.key === 'record') return el('td', { className: 'num', text: t.record });
    return el('td', { className: 'num', text: c.key === 'pointDiff' || c.key === 'epaO' || c.key === 'epaD' || c.key === 'strength' ? signed(x, c.decimals) : x.toFixed(c.decimals) });
  };
  return el('div', { className: 'table-wrap' }, [
    el('table', { className: 'log ptable' }, [
      el('thead', {}, [el('tr', {}, [el('th', { className: 'left', attrs: { scope: 'col' }, text: 'Team' }), ...cols.map(head)])]),
      el('tbody', {}, rows.map((t, i) => el('tr', { attrs: { 'data-team': t.team } }, [
        el('th', { className: 'left', attrs: { scope: 'row' } }, [el('div', { className: 'pt-name' }, [
          el('span', { className: 'pt-rank num', text: String(i + 1) }),
          el('span', { className: 'pt-who' }, [teamLink(t.team, `tt-${t.team}`, `${t.team} ${t.name}`)]),
        ])]),
        ...cols.map((c) => cell(t, c)),
      ]))),
    ]),
  ]);
}

// ------------------------------------------------------------------ trade board

/** Front office, Trades: the model's buy / sell call per team, with what buyers need and what sellers have. */
function tradeBoard(): HTMLElement {
  const order: Verdict[] = ['buy', 'sell', 'stand pat'];
  const list = [...data.teams]
    .filter((t) => state.tradeFilter === 'all' || t.verdict === state.tradeFilter)
    .sort((a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict) || b.playoffOdds - a.playoffOdds || a.team.localeCompare(b.team));
  const names = (ids: string[], key: string): HTMLElement[] => ids.slice(0, TRADE_BOARD.names).flatMap((id, i) => {
    const p = players.get(id);
    return p ? [el('span', { text: i ? ', ' : '' }), playerLink(id, `${p.name} (${p.team} ${p.group})`, `${key}-${i}`)] : [];
  });
  return el('div', { className: 'rankings' }, [
    el('h2', { className: 'pos-title', text: 'Trade board' }),
    el('div', { className: 'picks' }, [
      selectBox('Calls', state.tradeFilter, [['all', 'All teams'], ...order.map((v): [string, string] => [v, `${VERDICT.labels[v]} (${data.teams.filter((t) => t.verdict === v).length})`])], (v) => { state.tradeFilter = v as Verdict | 'all'; draw(); }),
    ]),
    el('ul', { className: 'players' }, list.map((t) => el('li', { className: 'player' }, [
      el('div', { className: 'player-head' }, [
        el('span', { className: 'p-main' }, [
          el('span', { className: 'p-name' }, [teamLink(t.team, `tb-${t.team}`, `${t.team} ${t.name}`), el('span', { className: 'tb-pill' }, [verdictPill(t.verdict)])]),
          el('span', { className: 'p-meta', text: `${t.record} · playoff odds ${pct(t.playoffOdds)} · ${t.reason}` }),
          t.verdict === 'buy' && t.need ? el('span', { className: 'p-meta' }, [el('span', { text: `Shop for ${t.need.label.toLowerCase()}: ` }), ...(t.need.line ? t.lineTargets.slice(0, TRADE_BOARD.names).flatMap((x, i) => [el('span', { text: i ? ', ' : '' }), el('span', { text: `${x.name} (${x.team})` })]) : names(t.buyTargets, `tbb-${t.team}`))]) : null,
          t.verdict === 'sell' && t.chips.length ? el('span', { className: 'p-meta' }, [el('span', { text: 'Trade chips: ' }), ...names(t.chips, `tbs-${t.team}`)]) : null,
        ]),
      ]),
    ]))),
    el('p', { className: 'fine', text: `The model's call per team: ${PLAYOFF_SIM.label.toLowerCase()} of ${pct(VERDICT.contenderOdds)} or more buys for its weakest unit when that unit grades under ${VERDICT.holeGrade}; ${pct(VERDICT.sellerOdds)} or less sells; in between, the schedule left decides. Buyers shop the best producers at their need on selling teams. Most useful before the trade deadline. Tap a team for its page, a player for his.` }),
  ]);
}

// ------------------------------------------------------------------ players table

/** A position's basic columns: the game log's unkeyed columns, PLAYER_BASIC.lead first. */
function basicColumns(group: PositionGroup): { x: (typeof GAME_LOG.columns.QB)[number]; i: number }[] {
  const all = GAME_LOG.columns[LOG_KIND_BY_GROUP[group]].map((x, i) => ({ x, i })).filter(({ x }) => !x.key);
  const lead = PLAYER_BASIC.lead[group] ?? [];
  const rank = (t: string): number => (lead.includes(t) ? lead.indexOf(t) : lead.length);
  return [...all].sort((a, b) => rank(a.x.title) - rank(b.x.title) || a.i - b.i);
}
const pprCol = (kind: PlayerProfile['kind']): number => GAME_LOG.columns[kind].findIndex((c) => c.key === 'ppr');
const valueById = new Map(data.value.players.map((v) => [v.id, v]));

interface TableRow { p: PlayerResult; cells: Map<string, number | null> }

/** Every number the table can show for a player, keyed by column (stats as `stat:<key>`). */
function tableRow(p: PlayerResult): TableRow {
  const prof = profiles.get(p.id);
  const v = valueById.get(p.id);
  const log = prof?.log ?? [];
  const k = prof ? pprCol(prof.kind) : -1;
  const ppr = k >= 0 && log.length ? log.reduce((sum, r) => sum + (r.v[k] ?? 0), 0) : null;
  const snaps = log.map((r) => r.snapPct).filter((x): x is number => x !== null);
  const cells = new Map<string, number | null>([
    ['score', score(p)],
    ['games', log.length || null],
    ['snapPct', snaps.length ? snaps.reduce((a, b) => a + b, 0) / snaps.length : null],
    ['ppr', ppr],
    ['pprPerGame', ppr !== null && log.length ? ppr / log.length : null],
    ['pprRank', null],
    ['capHit', v?.capMillions ?? null],
    ['worth', v?.worthMillions ?? null],
    ['surplus', v?.surplus ?? null],
    ['apy', p.contract?.apyMillions ?? null],
    ['lastYear', p.contract?.lastYear ?? null],
  ]);
  for (const st of p.stats) cells.set(`stat:${st.key}`, st.value);
  if (prof && log.length) GAME_LOG.columns[prof.kind].forEach((_, i) => cells.set(`log:${i}`, log.reduce((sum, r) => sum + (r.v[i] ?? 0), 0)));
  return { p, cells };
}

/** Colour of a status word: red (Out, DNP, a reserve list), orange (Doubtful, Questionable, Limited), green (Full). */
const markClass = (x: string): string => (STATUS_MARK.red.includes(x) ? 'st-red' : STATUS_MARK.orange.includes(x) ? 'st-orange' : STATUS_MARK.green.includes(x) ? 'st-green' : 'st-red');

/**
 * This week's status as coloured words right after a name (reserve list, practice, game designation), so it shows
 * before the player is opened. `game` is a fallback designation for data without player statuses.
 */
function badges(id: string, game: string | null = null): HTMLElement | null {
  const st = profiles.get(id)?.status;
  const r = st?.report;
  const current = !!st && !!r && r.wk === st.reportWeek;
  const words = [st?.reserve ?? null, current ? r.practice : null, current ? r.game : st ? null : game].filter((x): x is string => !!x);
  if (!words.length) return null;
  return el('span', { className: 'st-mark', attrs: { title: 'This week\'s status: practice, then game designation' } },
    words.map((w) => el('span', { className: markClass(w), text: w })));
}

/** A player's name that opens his page (plain text when he has none). */
function playerLink(id: string, name: string, key: string): HTMLElement {
  return profiles.has(id)
    ? el('button', { className: 'link', text: name, attrs: { 'data-pl': key }, onClick: (e) => { e.stopPropagation(); openPlayer(id, `[data-pl="${key}"]`); } })
    : el('span', { text: name });
}

/** A team code that opens its page. */
function teamLink(team: string, key: string, text = team): HTMLElement {
  return teams.has(team)
    ? el('button', { className: 'link', text, attrs: { 'data-tl': key, 'data-team-open': team }, onClick: (e) => { e.stopPropagation(); state.player = null; state.comparing = false; openTeam(team); } })
    : el('span', { text });
}

function playerTable(group: PositionGroup, atPosition: PlayerResult[], setKey: string): HTMLElement {
  const set = PLAYER_TABLE.sets[setKey] ?? PLAYER_TABLE.sets[PLAYER_TABLE.stats[0] ?? 'basic']!;
  const statKeys = Object.keys(POSITIONS[group].weights) as StatKey[];
  const kind = LOG_KIND_BY_GROUP[group];
  type Col = { key: string; label: string; title: string; decimals: number; lowerIsBetter: boolean; suffix: string };
  const cols: Col[] = set.columns.flatMap((c: PlayerColumnKey): Col[] => c === 'stats'
    ? statKeys.map((k) => ({ key: `stat:${k}`, label: STATS[k].label, title: STATS[k].label, decimals: STATS[k].decimals, lowerIsBetter: !!STATS[k].lowerIsBetter, suffix: STATS[k].suffix ?? '' }))
    : c === 'log'
      ? basicColumns(group).map(({ x, i }) => ({ key: `log:${i}`, label: x.label, title: x.title, decimals: x.decimals, lowerIsBetter: PLAYER_BASIC.lowerIsBetter.includes(x.title), suffix: '' }))
      : [{ key: c, ...PLAYER_TABLE.columns[c], lowerIsBetter: !!PLAYER_TABLE.columns[c].lowerIsBetter, suffix: '' }]);
  // PPR rank is league-wide at the position, whatever the team filter
  const all = atPosition.map(tableRow);
  [...all].filter((r) => r.cells.get('pprPerGame') != null)
    .sort((a, b) => (b.cells.get('pprPerGame') as number) - (a.cells.get('pprPerGame') as number))
    .forEach((r, i) => r.cells.set('pprRank', i + 1));
  const rows = all.filter((r) => state.prodTeam === 'all' || r.p.team === state.prodTeam);
  const applied = !!state.tSort && cols.some((c) => c.key === state.tSort);
  const firstOf = (prefix: string): string | undefined => cols.find((c) => c.key.startsWith(prefix))?.key;
  const logSort = GAME_LOG.columns[kind].findIndex((c) => c.title === PLAYER_BASIC.sort[group]);
  const sortKey = applied ? state.tSort : set.sort === 'stats' ? firstOf('stat:') ?? 'score' : set.sort === 'log' ? (logSort >= 0 ? `log:${logSort}` : firstOf('log:') ?? 'games') : set.sort;
  const sortCol = cols.find((c) => c.key === sortKey);
  const desc = applied ? state.tDesc : !(sortCol?.lowerIsBetter ?? false);
  rows.sort((a, b) => {
    const x = a.cells.get(sortKey) ?? null;
    const y = b.cells.get(sortKey) ?? null;
    if (x === null || y === null) return x === y ? a.p.name.localeCompare(b.p.name) : x === null ? 1 : -1;
    return (desc ? y - x : x - y) || a.p.name.localeCompare(b.p.name);
  });
  const head = (c: Col): HTMLElement => {
    const on = c.key === sortKey;
    return el('th', { attrs: { scope: 'col', title: c.title, 'aria-sort': on ? (desc ? 'descending' : 'ascending') : 'none' } }, [
      el('button', { className: 'th-btn', text: `${c.label}${on ? (desc ? ' ↓' : ' ↑') : ''}`, attrs: { 'data-sort': c.key }, onClick: () => {
        if (on) { state.tSort = c.key; state.tDesc = !desc; } else { state.tSort = c.key; state.tDesc = !c.lowerIsBetter; }
        draw(); focusOn(`[data-sort="${c.key}"]`);
      } }),
    ]);
  };
  const cell = (r: TableRow, c: Col): HTMLElement => {
    const x = r.cells.get(c.key) ?? null;
    const cls = c.key === 'score' && x !== null ? `num grade ${band(x)}` : 'num';
    const txt = x === null ? '-' : c.key === 'surplus' ? `${x >= 0 ? '+' : ''}${x.toFixed(c.decimals)}` : `${x.toFixed(c.decimals)}${c.suffix}`;
    return el('td', { className: c.key === 'score' ? 'num' : cls }, c.key === 'score' && x !== null ? [el('span', { className: cls, text: txt })] : [el('span', { text: txt })]);
  };
  return el('div', { className: 'table-wrap' }, [
    el('table', { className: 'log ptable' }, [
      el('thead', {}, [el('tr', {}, [
        el('th', { className: 'left', attrs: { scope: 'col' }, text: 'Player' }),
        el('th', { className: 'left', attrs: { scope: 'col' }, text: 'Team' }),
        ...cols.map(head),
      ])]),
      el('tbody', {}, rows.map((r, i) => el('tr', {}, [
        el('th', { className: 'left', attrs: { scope: 'row' } }, [el('div', { className: 'pt-name' }, [
          el('span', { className: 'pt-rank num', text: String(i + 1) }),
          el('span', { className: 'pt-who' }, [el('span', {}, [playerLink(r.p.id, r.p.name, `pt-${r.p.id}`), badges(r.p.id)])]),
        ])]),
        el('td', { className: 'left' }, [teamLink(r.p.team, `pt-${r.p.id}-t`)]),
        ...cols.map((c) => cell(r, c)),
      ]))),
    ]),
  ]);
}

// ------------------------------------------------------------------ value

const chip = (text: string, on: boolean, onClick: () => void, key?: string): HTMLElement =>
  el('button', { className: `chip${on ? ' on' : ''}`, text, attrs: { 'aria-pressed': String(on), ...(key ? { 'data-sub': key } : {}) }, onClick });
// a data file without This week opens on Stats
if (!data.thisWeek) state.view = 'stats';
const dollars = (m: number): string => `${m >= 0 ? '+' : '-'}$${Math.abs(m).toFixed(1)}M`;
const valueMeta = (p: PlayerValue, team: boolean): string =>
  `${team ? `${p.team} · ` : ''}${p.group} · ${ordinal(Math.min(99, Math.round(p.production)))} percentile · worth ${money(p.worthMillions)}, cap hit ${money(p.capMillions)}`;

function productionView(): HTMLElement {
  const value = data.value;
  const roster = value.rosters.find((l) => l.budgetMillions === state.rosterBudget);
  const R = VALUE.roster;
  const spots = Object.entries(R.lineup.slots).map(([p, n]) => `${n} ${p}`).join(', ');
  const group = state.group;
  const atPosition = data.players.filter((p) => p.group === group);
  const shown = atPosition.filter((p) => state.prodTeam === 'all' || p.team === state.prodTeam).length;
  return el('div', { className: 'rankings' }, [
    positionChips(),
    teamPick(),
    el('h2', { className: 'pos-title', text: `${state.prodTeam === 'all' ? '' : `${state.prodTeam} `}${POSITIONS[group].label}s: production per cap dollar` }),
    !value.players.length ? el('p', { className: 'fine', text: 'No cap hits yet: this needs contracts with this season\'s cap hits.' })
      : shown ? playerTable(group, atPosition, PLAYER_TABLE.office) : el('p', { className: 'fine', text: `No qualified ${POSITIONS[group].label.toLowerCase()}s on ${state.prodTeam} yet.` }),
    el('p', { className: 'fine', text: 'Worth = what his production is worth: the cap hit at the same percentile of pay at his position (the 90th-percentile producer is worth what the 90th-percentile-paid player costs). Surplus = worth minus his cap hit. Tap a column to sort, a name for his page.' }),
    el('h2', { className: 'pos-title', text: 'Best roster under a budget' }),
    el('p', { className: 'fine', text: `The ${Object.values(R.lineup.slots).reduce((a, b) => a + b, 0)} starters (${spots}) with the highest total production score whose cap hits fit the budget. The budgets are this page's game, not ${src.ruleOwner} rule; linemen and specialists aren't ranked, so they have no spot.` }),
    el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Budget' } }, R.budgetsMillions.map((b) => chip(`$${b}M`, state.rosterBudget === b, () => { state.rosterBudget = b; draw(); }))),
    roster ? el('ol', { className: 'players' }, [
      ...roster.players.map((p, i) => valueRow(p.id, `r-${i}`, p.name, `${p.team} · cap hit ${money(p.capMillions, 2)}`, String(Math.round(p.points)), p.slot)),
      el('li', { className: 'total' }, [
        el('span', { text: `Total: cap ${money(roster.capMillions, 2)} of $${roster.budgetMillions}M` }),
        el('span', { className: 'num', text: `avg ${(roster.points / Math.max(1, roster.players.length)).toFixed(0)}` }),
      ]),
    ]) : el('p', { className: 'fine', text: 'No roster fits yet.' }),
  ]);
}

/** A row that opens the player's page when he has one. */
function valueRow(id: string, key: string, name: string, meta: string, figure: string, lead?: string): HTMLElement {
  const inner = [
    lead !== undefined ? el('span', { className: 'p-rank num', text: lead }) : null,
    el('span', { className: 'p-main' }, [el('span', { className: 'p-name' }, [el('span', { text: name }), badges(id)]), el('span', { className: 'p-meta', text: meta })]),
    el('span', { className: 'v-figure num', text: figure }),
  ];
  return el('li', { className: 'player' }, [
    profiles.has(id)
      ? el('button', { className: 'player-head', attrs: { 'data-open': key }, onClick: () => openPlayer(id, `[data-open="${key}"]`) }, inner)
      : el('div', { className: 'player-head' }, inner),
  ]);
}

function fantasyView(): HTMLElement {
  const F = VALUE.fantasy;
  const value = data.value;
  const positions = ['All', ...Object.keys(F.minPerGame)];
  const list = value.fantasy.filter((f) => state.fantasyPos === 'All' || f.pos === state.fantasyPos).slice(0, VALUE.listSize);
  const lineup = value.lineups.find((l) => l.scope === state.lineupScope && l.budgetMillions === state.budget);
  const week = value.lineups.find((l) => l.scope === 'week')?.week;
  const slots = `${Object.entries(F.lineup.slots).map(([p, n]) => `${n} ${p}`).join(', ')}, 1 ${F.lineup.flexLabel}`;
  return el('div', { className: 'rankings' }, [
    el('h2', { className: 'pos-title', text: 'Fantasy points per cap dollar' }),
    el('p', { className: 'fine', text: `PPR points for each $1M of this season's cap hit. Listed: ${Object.entries(F.minPerGame).map(([p, n]) => `${p} ${n}+`).join(', ')} points a game, in at least ${Math.round(100 * F.minGameShare)}% of the team's games. Tap a player.` }),
    el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Position' } }, positions.map((p) => chip(p, state.fantasyPos === p, () => { state.fantasyPos = p; draw(); }))),
    list.length
      ? el('ol', { className: 'players' }, list.map((f, i) => valueRow(f.id, `f-${f.id}`, f.name, `${f.team} · ${f.pos} · ${f.perGame.toFixed(1)} a game · cap hit ${money(f.capMillions, 2)}`, f.perMillion.toFixed(1), String(i + 1))))
      : el('p', { className: 'fine', text: 'No players yet: this needs the weekly stats and contracts.' }),
    el('h2', { className: 'pos-title', text: 'Best lineup under a budget' }),
    el('p', { className: 'fine', text: `The highest-scoring lineup (${slots}) whose cap hits add up to no more than the budget. The budgets are this page's game, not ${src.ruleOwner} rule.` }),
    el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Budget' } }, F.budgetsMillions.map((b) => chip(`$${b}M`, state.budget === b, () => { state.budget = b; draw(); }))),
    el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Period' } }, [
      chip('Season', state.lineupScope === 'season', () => { state.lineupScope = 'season'; draw(); }),
      chip(week ? `Week ${week}` : 'Latest week', state.lineupScope === 'week', () => { state.lineupScope = 'week'; draw(); }),
    ]),
    lineup ? el('ol', { className: 'players' }, [
      ...lineup.players.map((p, i) => valueRow(p.id, `l-${i}`, p.name, `${p.team} · ${p.pos} · cap hit ${money(p.capMillions, 2)}`, p.points.toFixed(1), p.slot)),
      el('li', { className: 'total' }, [
        el('span', { text: `Total: cap ${money(lineup.capMillions, 2)} of $${lineup.budgetMillions}M` }),
        el('span', { className: 'num', text: `${lineup.points.toFixed(1)} pts` }),
      ]),
    ]) : el('p', { className: 'fine', text: 'No lineup fits yet.' }),
  ]);
}

function officePlayers(title: string, note: string, list: PlayerValue[], key: string): HTMLElement | null {
  if (!list.length) return null;
  return el('div', { className: 'shop' }, [
    el('h4', { text: title }),
    el('p', { className: 'fine', text: note }),
    el('ul', { className: 'players' }, list.map((p, i) => valueRow(p.id, `${key}-${i}`, p.name, valueMeta(p, false), dollars(p.surplus)))),
  ]);
}

function officeCard(f: FrontOffice): HTMLElement {
  const open = state.office === f.team;
  return el('li', { className: `player${open ? ' open' : ''}` }, [
    el('button', { className: 'player-head', attrs: { 'aria-expanded': String(open), 'data-office': f.team }, onClick: () => { state.office = open ? null : f.team; draw(); root.querySelector<HTMLElement>(`[data-office="${f.team}"]`)?.focus(); } }, [
      el('span', { className: 'p-rank num', text: f.rank === null ? '-' : String(f.rank) }),
      el('span', { className: 'p-main' }, [
        el('span', { className: 'p-name', text: `${f.team} ${teams.get(f.team)?.name ?? ''}` }),
        el('span', { className: 'p-meta', text: `${dollars(f.surplus)} surplus · ${f.players} ranked players costing ${money(f.capMillions)}` }),
      ]),
      el('span', { className: `p-score num ${band(f.grade ?? 50)}`, text: f.grade === null ? '-' : String(f.grade) }),
    ]),
    open ? el('div', { className: 'player-body' }, [
      officePlayers('Bargains', 'Production worth the most over their cap hit.', f.bargains, `b-${f.team}`),
      officePlayers('Overpays', 'Cap hit the most over what their production is worth.', f.overpays, `o-${f.team}`),
      f.idle.length ? el('div', { className: 'shop' }, [
        el('h4', { text: 'Paid, not ranked' }),
        el('p', { className: 'fine', text: `Cap hits of ${money(VALUE.frontOffice.idleCapMillions, 0)} or more on players without enough play to be ranked (hurt, benched or new). Listed, not graded.` }),
        el('ul', { className: 'players' }, f.idle.map((p, k) => valueRow(p.id, `i-${f.team}-${k}`, p.name, p.pos, money(p.capMillions, 2)))),
      ]) : null,
      !f.bargains.length && !f.overpays.length && !f.idle.length ? el('p', { className: 'fine', text: 'Nothing stands out either way.' }) : null,
    ]) : null,
  ]);
}

function officesView(): HTMLElement {
  const list = data.value.frontOffices;
  return el('div', { className: 'rankings' }, [
    el('h2', { className: 'pos-title', text: 'Cap value by team' }),
    el('p', { className: 'fine', text: 'Which teams get the most production for their cap dollars: each ranked player\'s surplus (what his production is worth minus his cap hit, as in Production per $) added up by team. Grade 50 = league average. Tap a team.' }),
    list.length ? el('ol', { className: 'players' }, list.map((f) => officeCard(f))) : el('p', { className: 'fine', text: 'No grades yet: this needs contracts with this season\'s cap hits.' }),
    el('p', { className: 'fine', text: 'Left out: offensive linemen and specialists (not ranked individually), players without enough play to rank, and dead money (cap charges for players no longer on the team), which the open data doesn\'t have. A traded player counts for his current team.' }),
  ]);
}

function officeView(): HTMLElement {
  return el('section', { className: 'rankings' }, [
    el('div', { className: 'chips seg', attrs: { role: 'group', 'aria-label': 'Front office view' } }, [
      chip('Cap value', state.officeView === 'cap', () => { state.officeView = 'cap'; draw(); }, 'cap'),
      chip('Contracts', state.officeView === 'contracts', () => { state.officeView = 'contracts'; draw(); }, 'contracts'),
      chip('Trades', state.officeView === 'trades', () => { state.officeView = 'trades'; draw(); }, 'trades'),
      chip('Moves', state.officeView === 'moves', () => { state.officeView = 'moves'; draw(); }, 'moves'),
    ]),
    state.officeView === 'contracts' ? el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Contract value' } }, [
      chip('Production per $', state.contractsKind === 'production', () => { state.contractsKind = 'production'; draw(); }, 'k-production'),
      chip('Fantasy per $', state.contractsKind === 'fantasy', () => { state.contractsKind = 'fantasy'; draw(); }, 'k-fantasy'),
    ]) : null,
    state.officeView === 'cap' ? officesView()
      : state.officeView === 'contracts' ? (state.contractsKind === 'production' ? productionView() : fantasyView())
        : state.officeView === 'trades' ? tradeBoard() : movesView(),
  ]);
}

// ------------------------------------------------------------------ moves

function selectBox(label: string, value: string, options: [string, string][], onChange: (v: string) => void): HTMLElement {
  const s = el('select', { className: 'pick', attrs: { 'aria-label': label } }, options.map(([v, t]) => {
    const o = el('option', { text: t, attrs: { value: v } });
    if (v === value) o.selected = true;
    return o;
  }));
  s.addEventListener('change', () => { onChange(s.value); focusOn(`select[aria-label="${label}"]`); });
  return el('label', { className: 'pick-wrap' }, [el('span', { className: 'pick-label', text: label }), s]);
}

const tradeMoney = (m: number): string => `${m < 0 ? '-' : ''}$${Math.abs(m)}M`;

/** One trade: each team's grade from value in minus value out, then what it received and how each value was reached. */
function tradeCard(t: TradeCard, i: number): HTMLElement {
  const side = (s: TradeSide, j: number): HTMLElement => el('div', { className: 'trade-side' }, [
    el('div', { className: 'trade-head' }, [
      el('span', { className: 'trade-team', text: `${s.team} receives` }),
      el('span', { className: `grade-word ${s.word ? `w-${s.word.toLowerCase()}` : 'w-none'}`, text: s.word ? `${s.word} ${s.score}` : 'Not graded' }),
    ]),
    el('p', { className: 'trade-sum num', text: `Value in ${tradeMoney(s.valueIn)} · out ${tradeMoney(s.valueOut)} · net ${s.net >= 0 ? '+' : ''}${tradeMoney(s.net)}` }),
    el('ul', { className: 'trade-assets' }, s.received.map((a, k) => el('li', {}, [
      el('div', { className: 'asset-line' }, [
        a.id && profiles.has(a.id)
          ? el('button', { className: 'asset-name link', text: a.name, attrs: { 'data-asset': `${i}-${j}-${k}` }, onClick: () => openPlayer(a.id as string, `[data-asset="${i}-${j}-${k}"]`) })
          : el('span', { className: 'asset-name', text: a.name }),
        el('span', { className: 'asset-value num', text: a.millions === null ? 'no value' : tradeMoney(a.millions) }),
      ]),
      el('p', { className: 'p-meta', text: a.how }),
    ]))),
  ]);
  return el('li', { className: 'player trade-card' }, [
    el('div', { className: 'trade-title' }, [
      el('span', { className: 'move-kind k-trade', text: MOVES.labels.trade }),
      el('span', { className: 'p-name', text: t.sides.map((s) => s.team).join(' ⇄ ') }),
    ]),
    tradeVerdict(t),
    ...t.sides.map(side),
  ]);
}

/** The headline: who came out ahead, by how much (or why there's no grade). */
function tradeVerdict(t: TradeCard): HTMLElement {
  if (t.note) return el('p', { className: 'trade-verdict w-none', text: t.note });
  // each team's net, best first: two teams read "JAX +$2.8M · ATL -$2.8M"; ties and three-team trades stay accurate
  const sides = [...t.sides].sort((a, b) => b.net - a.net || a.team.localeCompare(b.team));
  if (sides.every((s) => s.net === 0)) return el('p', { className: 'trade-verdict', text: 'Even trade: net value $0 for each team' });
  return el('p', { className: 'trade-verdict', text: `Net value: ${sides.map((s) => `${s.team} ${s.net >= 0 ? '+' : ''}${tradeMoney(s.net)}`).join(' · ')}` });
}

/** How a pick is valued, for the Moves note: the source's own words, else the table's label; none = unpriced. */
function pickRuleText(): string {
  if (data.draftValueLabel === null) return 'a pick is not priced (this source has no draft value table), so a trade with a pick isn’t graded.';
  const how = src.draftValue ?? `its surplus on the ${data.draftValueLabel ?? 'draft value'} table × today’s cap × its rookie seasons`;
  return `a pick is ${how}, a pick with no slot yet at the middle of its round, a future pick one round later per draft away.`;
}

function movesView(): HTMLElement {
  const teamCodes = [...new Set(moves.flatMap((m) => [m.team, m.from ?? '']).filter(Boolean))].sort();
  const groups = [...MOVES.positionGroups, ...(moves.some((m) => m.group === MOVES.other) ? [MOVES.other] : [])];
  const list = moves.filter((m) => (state.moveTeam === 'all' || m.team === state.moveTeam || m.from === state.moveTeam)
    && (state.moveGroup === 'all' || m.group === state.moveGroup)
    && (state.moveKind === 'all' || m.kind === state.moveKind)
    && (state.moveGraded === 'all' || (m.grades ?? []).some((g) => g.score !== null) || (m.trade?.sides ?? []).some((t) => t.score !== null)))
    // a trades-file trade is one card: keep its first row only
    .filter((m, i, all) => !m.tradeId || all.findIndex((o) => o.tradeId === m.tradeId) === i);
  const shown = list.slice(0, state.moveShown);
  let lastWhen = '';
  const items: HTMLElement[] = [];
  const gradeLine = (g: MoveGrade): HTMLElement => el('p', { className: 'move-grade' }, [
    el('span', { className: `grade-word ${g.word ? `w-${g.word.toLowerCase()}` : 'w-none'}`, text: g.word ? `${g.team} ${g.word} ${g.score}` : g.team }),
    el('span', { className: 'p-meta', text: g.reason }),
  ]);
  shown.forEach((m, i) => {
    if (m.when !== lastWhen) {
      lastWhen = m.when;
      items.push(el('li', { className: 'move-when', text: m.when }));
    }
    if (m.trade) {
      items.push(tradeCard(m.trade, i));
      return;
    }
    const main = [
      el('span', { className: `move-kind k-${m.kind}`, text: MOVES.labels[m.kind] }),
      el('span', { className: 'p-main' }, [
        el('span', { className: 'p-name', text: m.name }),
        el('span', { className: 'p-meta', text: `${[m.pos, m.team].filter(Boolean).join(' · ')} · ${m.detail}` }),
      ]),
    ];
    items.push(el('li', { className: 'player' }, [
      m.id && profiles.has(m.id)
        ? el('button', { className: 'player-head', attrs: { 'data-move': String(i) }, onClick: () => openPlayer(m.id as string, `[data-move="${i}"]`) }, main)
        : el('div', { className: 'player-head' }, main),
      // ungraded lines only where a grade is expected (trades); elsewhere they'd be noise on every depth move
      m.grades?.some((g) => g.score !== null || m.kind === 'trade' || m.kind === 'moved') ? el('div', { className: 'move-grades' }, m.grades.map(gradeLine)) : null,
    ]));
  });
  return el('section', { className: 'rankings' }, [
    el('h2', { className: 'pos-title', text: 'Moves' }),
    el('p', { className: 'fine', text: 'Every trade, draft pick and roster move this season, newest first. Tap a player for his game log and contract (players with stats this season).' }),
    el('div', { className: 'picks' }, [
      selectBox('Team', state.moveTeam, [['all', 'All teams'], ...teamCodes.map((t): [string, string] => [t, `${t} ${teams.get(t)?.name ?? ''}`.trim()])], (v) => { state.moveTeam = v; state.moveShown = MOVES_PAGE; draw(); }),
      selectBox('Type', state.moveKind, [['all', 'All types'], ...(Object.keys(MOVES.labels) as MoveKind[]).filter((k) => moves.some((m) => m.kind === k)).map((k): [string, string] => [k, MOVES.labels[k]])], (v) => { state.moveKind = v; state.moveShown = MOVES_PAGE; draw(); }),
      selectBox('Position', state.moveGroup, [['all', 'All positions'], ...groups.map((g): [string, string] => [g, g])], (v) => { state.moveGroup = v; state.moveShown = MOVES_PAGE; draw(); }),
      selectBox('Grades', state.moveGraded, [['all', 'All moves'], ['graded', 'Graded only']], (v) => { state.moveGraded = v; state.moveShown = MOVES_PAGE; draw(); }),
    ]),
    el('p', { className: 'fine', text: `${list.length} moves` }),
    list.length ? el('ol', { className: 'players moves' }, items) : el('p', { className: 'fine', text: 'No moves match.' }),
    list.length > shown.length ? el('button', { className: 'more', text: `Show more (${list.length - shown.length} left)`, onClick: () => { state.moveShown += MOVES_PAGE; draw(); } }) : null,
    el('p', { className: 'fine', text: `Grades (0-100) judge each move for the team: how much it needed the position before the move (its unit grades from the games before; offseason and week 1–2 moves use the season so far and say so), its playoff odds before the move (contenders should add talent; teams out of the race should sell it), the player’s production this season to date, and his cap hit in each season left on his deal against what that production is worth. For the team that lets a player go, each part counts the other way. A trade from the trades file is graded as a whole, for each team, from the value it received minus the value it gave, in dollars of surplus: a player is worth what players at his position with his production percentile are paid, minus his cap hits over the seasons left (up to 4); ${pickRuleText()} A trade with an asset that has no value (a lineman, a backup without enough snaps) isn’t graded. Not counted: cap space and dead money. Linemen, specialists and players without enough snaps to be ranked aren’t graded.` }),
    el('p', { className: 'fine', text: 'In-season moves are read from week-to-week changes in the weekly rosters, so they are dated by week, and a player who went straight from one roster to another is listed as a trade or waiver claim (the rosters don’t say which), unless players went both ways between the two teams that week or the trades file has it. The trades file is updated a few times a year; its date is in Sources below.' }),
  ]);
}

// ------------------------------------------------------------------ this week

/** Rank 1 of n -> a 0-100 band value (1st = 100). */
const rankBand = (rank: number, n: number): number => (n > 1 ? (100 * (n - rank)) / (n - 1) : 50);

function fantasyAllowedView(): HTMLElement {
  const fa = data.thisWeek?.fantasyAllowed;
  const head = [
    el('h2', { className: 'pos-title', text: 'Fantasy points allowed' }),
    el('p', { className: 'fine', text: `PPR points each defense gave up per game to each position. Adjusted = after allowing for the offenses it faced (the same ridge regression as the unit grades, each defense shrunk toward average as if it had ${FANTASY_ALLOWED.lambdaGames} extra average games). Rank ${FANTASY_ALLOWED.rankLabel}. Tap a team.` }),
  ];
  if (!fa || !Object.keys(fa.teams).length) return el('div', { className: 'rankings' }, [...head, el('p', { className: 'fine', text: 'No data yet: this needs the weekly player stats.' })]);
  const recentLabel = fa.fromWeek === fa.throughWeek ? `Week ${fa.throughWeek}` : `Weeks ${fa.fromWeek}-${fa.throughWeek}`;
  const rows = Object.entries(fa.teams)
    .map(([team, byPos]) => ({ team, w: byPos[state.faPos]?.[state.faWindow] ?? null }))
    .filter((x): x is { team: string; w: NonNullable<typeof x.w> } => !!x.w);
  const rk = (w: (typeof rows)[number]['w']): number => (state.faAdjusted ? w.adjustedRank : w.rawRank);
  rows.sort((a, b) => rk(a.w) - rk(b.w) || a.team.localeCompare(b.team));
  return el('div', { className: 'rankings' }, [
    ...head,
    el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Position' } }, FANTASY_ALLOWED.positions.map((p) => chip(p, state.faPos === p, () => { state.faPos = p; draw(); }))),
    el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Period' } }, [
      chip('Season', state.faWindow === 'season', () => { state.faWindow = 'season'; draw(); }),
      chip(`Last ${fa.recentWeeks} weeks (${recentLabel})`, state.faWindow === 'recent', () => { state.faWindow = 'recent'; draw(); }),
    ]),
    el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Measure' } }, [
      chip('Adjusted', state.faAdjusted, () => { state.faAdjusted = true; draw(); }),
      chip('Raw', !state.faAdjusted, () => { state.faAdjusted = false; draw(); }),
    ]),
    el('ol', { className: 'players' }, rows.map(({ team, w }) => el('li', { className: 'player' }, [
      el('button', { className: 'player-head', attrs: { 'data-fa': team }, onClick: () => openTeam(team) }, [
        el('span', { className: 'p-rank num', text: String(rk(w)) }),
        el('span', { className: 'p-main' }, [
          el('span', { className: 'p-name', text: `${team} ${teams.get(team)?.name ?? ''}`.trim() }),
          el('span', { className: 'p-meta', text: `Adjusted ${w.adjusted.toFixed(1)} (${ordinal(w.adjustedRank)}) · raw ${w.raw.toFixed(1)} (${ordinal(w.rawRank)}) · ${w.games} ${w.games === 1 ? 'game' : 'games'}` }),
        ]),
        el('span', { className: `p-score num ${band(rankBand(rk(w), rows.length))}`, text: (state.faAdjusted ? w.adjusted : w.raw).toFixed(1) }),
      ]),
    ]))),
  ]);
}

function redZoneView(): HTMLElement {
  const rz = data.thisWeek?.redZone;
  const head = [
    el('h2', { className: 'pos-title', text: 'Red zone usage' }),
    el('p', { className: 'fine', text: `Targets and carries with the ball snapped ${RED_ZONE.zones.map((z) => `at or inside the ${z.maxYardline}`).join(' and ')}, and each player's share of his team's. From play-by-play; every play counts except kneels, spikes and two-point tries.` }),
  ];
  const codes = rz ? Object.keys(rz.teams).sort() : [];
  if (!rz || !codes.length) return el('div', { className: 'rankings' }, [...head, el('p', { className: 'fine', text: 'No data yet: this needs play-by-play.' })]);
  if (!codes.includes(state.rzTeam)) state.rzTeam = codes[0] as string;
  const team = rz.teams[state.rzTeam] as NonNullable<typeof rz>['teams'][string];
  const wk = state.rzWeek === 'season' ? null : Number(state.rzWeek);
  const countsOf = (season: number[], weeks: number[][]): number[] | null => {
    if (wk === null) return season;
    const row = weeks.find((w) => w[0] === wk);
    return row ? row.slice(1) : null;
  };
  const totals = countsOf(team.season, team.weeks) ?? Array(2 * rz.zones.length).fill(0);
  const rows = team.players.map((p) => ({ p, c: countsOf(p.season, p.weeks) })).filter((x): x is { p: typeof x.p; c: number[] } => !!x.c);
  const cell = (n: number, total: number): HTMLElement => el('td', { className: 'num', text: n ? `${n} · ${Math.round(100 * share(n, total))}%` : '-' });
  const kinds = ['Tgt', 'Car'];
  return el('div', { className: 'rankings' }, [
    ...head,
    el('div', { className: 'picks' }, [
      selectBox('Team', state.rzTeam, codes.map((t): [string, string] => [t, `${t} ${teams.get(t)?.name ?? ''}`.trim()]), (v) => { state.rzTeam = v; draw(); }),
      selectBox('Period', state.rzWeek, [['season', 'Season'], ...rz.weeks.slice().reverse().map((w): [string, string] => [String(w), `Week ${w}`])], (v) => { state.rzWeek = v; draw(); }),
    ]),
    rows.length ? el('div', { className: 'table-wrap' }, [
      el('table', { className: 'log' }, [
        el('thead', {}, [el('tr', {}, [
          el('th', { className: 'left', text: 'Player', attrs: { scope: 'col' } }),
          ...rz.zones.flatMap((z) => kinds.map((k) => el('th', { text: `${k} ${z.maxYardline}`, attrs: { scope: 'col', title: `${k === 'Tgt' ? 'Targets' : 'Carries'} ${z.label.toLowerCase()}, and share of the team's` } }))),
        ])]),
        el('tbody', {}, rows.map(({ p, c }) => el('tr', {}, [
          el('th', { className: 'left', attrs: { scope: 'row' }, text: `${p.name}${p.pos ? ` ${p.pos}` : ''}` }),
          ...c.map((n, i) => cell(n, totals[i] ?? 0)),
        ]))),
        el('tfoot', {}, [el('tr', {}, [
          el('th', { className: 'left', attrs: { scope: 'row' }, text: 'Team' }),
          ...totals.map((n) => el('td', { className: 'num', text: String(n) })),
        ])]),
      ]),
    ]) : el('p', { className: 'fine', text: 'No red zone targets or carries in this period.' }),
    el('p', { className: 'fine', text: `Each cell: count · share of the team's. ${rz.zones.map((z) => `${z.maxYardline} = ${z.label.toLowerCase()}`).join(', ')}.` }),
  ]);
}

const pctText = (x: number): string => `${Math.round(100 * x)}%`;

function exactTable(ex: PersonnelExact, team: string): HTMLElement | null {
  const t = ex.teams[team];
  if (!t) return null;
  const league = new Map(ex.league.map((g) => [g.code, g]));
  return el('div', { className: 'shop' }, [
    el('h4', { text: `${ex.season} exact: ${team}` }),
    el('p', { className: 'fine', text: `11 ${pctText(t.p11)} · 12 ${pctText(t.p12)} · heavy ${pctText(t.heavy)} of ${t.plays} plays. ${ex.credit}.` }),
    el('div', { className: 'table-wrap' }, [el('table', { className: 'log' }, [
      el('thead', {}, [el('tr', {}, ['Group', 'Plays', 'Share', 'EPA/play', 'League share', 'League EPA'].map((h, i) => el('th', { className: i ? '' : 'left', text: h, attrs: { scope: 'col' } })))]),
      el('tbody', {}, t.groupings.map((g) => el('tr', {}, [
        el('th', { className: 'left', attrs: { scope: 'row' }, text: g.code }),
        el('td', { className: 'num', text: String(g.plays) }),
        el('td', { className: 'num', text: pctText(g.rate) }),
        el('td', { className: 'num', text: g.epa === null ? '-' : signed(g.epa, 2) }),
        el('td', { className: 'num', text: league.get(g.code) ? pctText(league.get(g.code)!.rate) : '-' }),
        el('td', { className: 'num', text: league.get(g.code)?.epa != null ? signed(league.get(g.code)!.epa as number, 2) : '-' }),
      ]))),
    ])]),
  ]);
}

function personnelView(): HTMLElement {
  const pe = data.thisWeek?.personnel;
  const link = el('span', { className: 'ext', text: `${src.personnel.link.label} (${src.personnel.link.url})` });
  const head = [
    el('h2', { className: 'pos-title', text: 'Personnel' }),
    el('p', { className: 'fine' }, [
      el('span', { text: `${pe?.slot ? `Exact: ${pe.slot.credit}.` : `${PERSONNEL.label}: average backs, tight ends and receivers on the field per offensive snap, and the share of snaps in 11, 12 and heavy sets (2+ TE or 2+ RB) those averages imply. ${src.personnel.accuracy}`} Exact current numbers: ` }),
      link,
      el('span', { text: '.' }),
    ]),
  ];
  const codes = pe ? Object.keys(pe.slot?.teams ?? pe.estimate).sort() : [];
  if (!pe || !codes.length) return el('div', { className: 'rankings' }, [...head, el('p', { className: 'fine', text: 'No data yet: this needs snap counts.' })]);
  if (!codes.includes(state.pTeam)) state.pTeam = codes[0] as string;
  const team = state.pTeam;
  const est = pe.estimate[team];
  const slot = pe.slot?.teams[team];
  const exact = pe.exactCurrent ?? pe.exactPrev;
  const rateCells = (x: { p11: number; p12: number; heavy: number }): HTMLElement[] => [x.p11, x.p12, x.heavy].map((v) => el('td', { className: 'num', text: pctText(v) }));
  const table = slot
    ? el('table', { className: 'log' }, [
      el('thead', {}, [el('tr', {}, ['Wk', 'Plays', '11', '12', 'Heavy'].map((h, i) => el('th', { className: i ? '' : 'left', text: h, attrs: { scope: 'col' } })))]),
      el('tbody', {}, (slot.weeks ?? []).map((w) => el('tr', {}, [el('th', { className: 'num left', attrs: { scope: 'row' }, text: String(w.wk) }), el('td', { className: 'num', text: String(w.plays) }), ...rateCells(w)]))),
      el('tfoot', {}, [el('tr', {}, [el('th', { className: 'left', attrs: { scope: 'row' }, text: 'Season' }), el('td', { className: 'num', text: String(slot.plays) }), ...rateCells(slot)])]),
    ])
    : est ? el('table', { className: 'log' }, [
      el('thead', {}, [el('tr', {}, ['Wk', 'Opp', 'RB', 'TE', 'WR', '11', '12', 'Heavy'].map((h, i) => el('th', { className: i < 2 ? 'left' : '', text: h, attrs: { scope: 'col', title: ['Week', 'Opponent', 'Backs on the field per snap (avg)', 'Tight ends per snap (avg)', 'Receivers per snap (avg)', 'Share of snaps in 11 (est.)', 'Share in 12 (est.)', 'Share with 2+ TE or 2+ RB (est.)'][i] ?? h } })))]),
      el('tbody', {}, est.weeks.map((w) => el('tr', {}, [
        el('th', { className: 'num left', attrs: { scope: 'row' }, text: String(w.wk) }),
        el('td', { className: 'left', text: w.opp }),
        ...[w.rb, w.te, w.wr].map((v) => el('td', { className: 'num', text: v.toFixed(2) })),
        ...rateCells(w),
      ]))),
      el('tfoot', {}, [el('tr', {}, [
        el('th', { className: 'left', attrs: { scope: 'row' }, text: 'Season' }),
        el('td', {}),
        ...[est.season.rb, est.season.te, est.season.wr].map((v) => el('td', { className: 'num', text: v.toFixed(2) })),
        ...rateCells(est.season),
      ])]),
    ]) : null;
  return el('div', { className: 'rankings' }, [
    ...head,
    el('div', { className: 'picks' }, [selectBox('Team', team, codes.map((t): [string, string] => [t, `${t} ${teams.get(t)?.name ?? ''}`.trim()]), (v) => { state.pTeam = v; draw(); })]),
    table ? el('div', { className: 'table-wrap' }, [table]) : el('p', { className: 'fine', text: 'No snap counts for this team yet.' }),
    exact ? exactTable(exact, team) : null,
  ]);
}

const tagClass = (x: string | null): string => (x === 'Out' || x === 'DNP' ? 'd-inj' : x === 'Doubtful' || x === 'Questionable' || x === 'Limited' ? 'd-down' : 'd-up');

function practiceRows(rows: PracticeRow[], key: string): HTMLElement {
  return el('ul', { className: 'players' }, rows.map((r, i) => {
    const inner = [
      el('span', { className: 'p-main' }, [
        el('span', { className: 'p-name', text: `${r.name} ${r.pos}` }),
        el('span', { className: 'p-meta', text: r.injury || 'No injury listed' }),
      ]),
      el('span', { className: 'pr-tags' }, [
        r.practice ? el('span', { className: `d-tag ${tagClass(r.practice)}`, text: r.practice }) : null,
        r.game ? el('span', { className: `d-tag ${tagClass(r.game)}`, text: r.game }) : null,
      ]),
    ];
    return el('li', { className: 'player' }, [
      profiles.has(r.id)
        ? el('button', { className: 'player-head', attrs: { 'data-pr': `${key}-${i}` }, onClick: () => openPlayer(r.id, `[data-pr="${key}-${i}"]`) }, inner)
        : el('div', { className: 'player-head' }, inner),
    ]);
  }));
}

function practiceView(): HTMLElement {
  const pr = data.thisWeek?.practice;
  const head = [
    el('h2', { className: 'pos-title', text: 'Practice and game status' }),
    el('p', { className: 'fine', text: `${src.practiceNote} Game status = the designation for this week's game (Out, Doubtful, Questionable). From ${src.injuries}.` }),
  ];
  if (!pr) return el('div', { className: 'rankings' }, [...head, el('p', { className: 'fine', text: 'No injury reports on file.' })]);
  if (!pr.published) return el('div', { className: 'rankings' }, [...head, el('p', { className: 'fine', text: `Week ${pr.week}'s first report isn't in yet (reports come out Wednesday to Friday; the file has through week ${pr.latestWeek}).` })]);
  const codes = Object.keys(pr.teams);
  if (state.prTeam !== 'all' && !codes.includes(state.prTeam)) state.prTeam = 'all';
  const shown = state.prTeam === 'all' ? codes : [state.prTeam];
  return el('div', { className: 'rankings' }, [
    ...head,
    el('div', { className: 'picks' }, [selectBox('Team', state.prTeam, [['all', 'All teams'], ...codes.map((t): [string, string] => [t, `${t} ${teams.get(t)?.name ?? ''}`.trim()])], (v) => { state.prTeam = v; draw(); })]),
    ...shown.map((t) => el('div', { className: 'shop' }, [el('h4', { text: `${t} ${teams.get(t)?.name ?? ''}`.trim() }), practiceRows(pr.teams[t] ?? [], t)])),
  ]);
}

/** Green when the offense has an edge, red when the defense does, plain when even (MATCHUP.edgeWords[1] and [2]). */
const edgeClass = (edge: number, words: [number, string][] = MATCHUP.edgeWords): string => (edge >= (words[1]?.[0] ?? 0) ? 'd-up' : edge < (words[2]?.[0] ?? 0) ? 'd-inj' : 'd-even');

function clashRow(label: string, c: UnitClash): HTMLElement {
  return el('div', { className: 'm-clash' }, [
    el('span', { className: 'm-label', text: label }),
    el('span', { className: 'num', text: `O ${c.offGrade} (${ordinal(c.offRank)}) vs D ${c.defGrade} (${ordinal(c.defRank)})` }),
    el('span', { className: `d-tag ${edgeClass(c.edge)}`, text: c.word }),
  ]);
}

function matchupSide(sd: MatchupSide): HTMLElement {
  const fa = FANTASY_ALLOWED.positions.filter((p) => sd.fantasyAllowed[p]).map((p) => `${p} ${sd.fantasyAllowed[p]!.adjusted.toFixed(1)} (${ordinal(sd.fantasyAllowed[p]!.rank)})`).join(' · ');
  const zones = data.thisWeek?.redZone?.zones ?? [];
  return el('div', { className: 'm-side' }, [
    el('h4', { text: `${sd.team} offense vs ${sd.opp} defense` }),
    clashRow('Pass', sd.pass),
    clashRow('Rush', sd.rush),
    fa ? el('p', { className: 'm-line' }, [el('span', { className: 'm-label', text: `${sd.opp} allows` }), el('span', { className: 'num', text: fa })]) : null,
    sd.redZone.length ? el('p', { className: 'm-line' }, [
      el('span', { className: 'm-label', text: 'Red zone' }),
      el('span', { text: sd.redZone.map((r) => `${r.name} ${r.shares.map((x, z) => `${Math.round(100 * x)}%${zones.length > 1 ? `/${zones[z]?.maxYardline}` : ''}`).join(' ')}`).join(' · ') }),
    ]) : null,
    sd.personnel ? el('p', { className: 'm-line' }, [
      el('span', { className: 'm-label', text: 'Personnel' }),
      el('span', { className: 'num', text: `11 ${Math.round(100 * sd.personnel.p11)}% · 12 ${Math.round(100 * sd.personnel.p12)}% · heavy ${Math.round(100 * sd.personnel.heavy)}%${sd.personnel.estimated ? ' (est. from snap counts)' : ''}` }),
    ]) : null,
    el('p', { className: 'm-line' }, [
      el('span', { className: 'm-label', text: 'Status' }),
      sd.status.length
        ? el('span', {}, sd.status.map((r, i) => el('span', { className: 'm-status', text: `${i ? ' · ' : ''}${r.name} ${r.pos} ${r.game}${r.practice ? ` (${r.practice})` : ''}` })))
        : el('span', { className: 'fine', text: data.thisWeek?.practice?.published ? 'No one listed Out, Doubtful or Questionable' : 'Report not out yet' }),
    ]),
  ]);
}

/** Projected sacks for a pass rusher: the number, then how it was built, then the check and any line starters out. */
function sackLine(x: SackProjection): HTMLElement {
  const f = (n: number): string => `×${n.toFixed(2)}`;
  return el('span', { className: 'sk-line' }, [
    el('span', { className: 'p-meta', text: `${x.pressuresPerGame.toFixed(1)} pressures/g · line ${f(x.lineFactor)} (pressured ${x.pressureRateAllowed}%) · QB ${f(x.qbFactor)} (${x.qb ? `${x.qb.name}, ${x.qb.p2s}% pressure-to-sack` : 'unknown, league rate'})` }),
    el('span', { className: 'p-meta', text: `Check: sacked on ${x.sackRateAllowed}% of dropbacks (league ${x.leagueSackRate}%) · his own ${x.actualPerGame.toFixed(2)} sacks/g` }),
    x.olOut.length ? el('span', { className: 'p-meta sk-ol', text: `OL starters out: ${x.olOut.map((o) => `${o.name} (${o.status})`).join(', ')}` }) : null,
  ]);
}

function matchupPlayerRow(p: MatchupPlayer, i: number): HTMLElement {
  const key = `mp-${p.id}`;
  const sk = p.sacks ?? null;
  return el('li', { className: 'player' }, [
    el('div', { className: `player-head${sk ? ' with-sk' : ''}` }, [
      el('span', { className: 'p-rank num', text: String(i + 1) }),
      el('span', { className: 'p-main' }, [
        el('span', { className: 'p-name' }, [playerLink(p.id, p.name, key), badges(p.id, p.status)]),
        el('span', { className: 'p-meta' }, [
          teamLink(p.team, `${key}-t`), el('span', { text: ` ${p.group} · #${p.rank} of ${p.qualified} · vs ` }), teamLink(p.opp, `${key}-o`),
          el('span', { text: ` ${p.vs ? `${p.vs.label} ${ordinal(p.vs.rank)}` : '(no grade)'}` }),
        ]),
        el('span', { className: 'mp-tags' }, [
          p.word !== null && p.edge !== null ? el('span', { className: `d-tag ${edgeClass(p.edge, MATCHUP.playerEdgeWords)}`, text: `${p.word} ${p.edge >= 0 ? '+' : ''}${p.edge}` }) : null,
        ]),
      ]),
      el('span', { className: 'mp-scores' }, [
        sk ? el('span', { className: 'mp-score' }, [el('span', { className: 'p-score num sk-proj', text: sk.proj.toFixed(2) }), el('span', { className: 'mp-cap', text: 'proj sacks' })]) : null,
        el('span', { className: 'mp-score' }, [el('span', { className: `p-score num ${band(p.score)}`, text: String(Math.round(p.score)) }), el('span', { className: 'mp-cap', text: p.group })]),
        el('span', { className: 'mp-score' }, [
          el('span', { className: `p-score num ${p.vs ? band(p.vs.grade) : ''}`, text: p.vs ? String(p.vs.grade) : '-' }),
          el('span', { className: 'mp-cap', text: p.vs ? `${p.opp} ${p.vs.label}` : p.opp }),
        ]),
      ]),
      sk ? sackLine(sk) : null,
    ]),
  ]);
}

/** How the projections and their multipliers are worked out, above the table. */
function multiplierBlurb(): HTMLElement {
  const group = POSITIONS[state.mGroup].label.toLowerCase();
  const d = el('details', { className: 'blurb' }, [
    el('summary', { text: 'How the × numbers work' }),
    el('p', { text: `Each number is his per-game average this season × the multiplier under it. The multiplier is what this week's opponent gives up per game to ${group}s, divided by the league average for ${group}s: ×1.20 means it gives up 20% more than average, ×0.80 20% less (green when it helps him, red when it hurts).` }),
    el('p', { className: 'fine', text: `Small samples are pulled toward ×1.00: each team is counted as if it also had ${STAT_PROJECTION.priorGames} league-average games, or enough of them to hold ${STAT_PROJECTION.priorEvents} average events for rare stats like touchdowns, interceptions and sacks. Per-game averages count only games he played. Not adjusted for injuries this week or for the opponents that team has faced. Players traded mid-season average across both teams. These are averages: for yards and touchdowns the average sits above the typical game, which is closer to where an over/under line is set.${SACK_PROJECTION.groups.includes(state.mGroup) ? ' Two sack numbers: Sck is his sacks per game × this multiplier; P-Sk comes from pressure (his pressures × the line\'s pressure rate allowed × the QB\'s pressure-to-sack). Pressure is steadier than sacks, so when they disagree P-Sk is the better guide; his page has the breakdown and any line starters out.' : ''}` }),
  ]);
  d.open = state.blurbOpen;
  d.addEventListener('toggle', () => { state.blurbOpen = d.open; });
  return d;
}

/** Green when the matchup helps him, red when it hurts (for interceptions thrown and sacks taken, more is worse). */
const factorClass = (f: number, lowerIsBetter: boolean): string => (f === 1 ? '' : (f > 1) !== lowerIsBetter ? ' up' : ' down');

/** Every position: one scrolling row per player with his projected stat line, sortable. */
function projectionTable(list: MatchupPlayer[]): HTMLElement {
  const titles = STAT_PROJECTION.columns[state.mGroup] ?? [];
  const pick = (p: MatchupPlayer, t: string) => p.line?.stats.find((x) => x.title === t) ?? null;
  const labelOf = (t: string): string => list.map((p) => pick(p, t)?.label).find((x) => x) ?? t;
  const lower = (t: string): boolean => PLAYER_BASIC.lowerIsBetter.includes(t);
  const hasPSack = list.some((p) => p.sacks);
  const keys = [...titles, ...(hasPSack ? ['psack'] : []), 'score', 'edge'];
  const sortKey = keys.includes(state.lSort) ? state.lSort : titles[0] ?? 'score';
  const desc = keys.includes(state.lSort) ? state.lDesc : !lower(sortKey);
  const val = (p: MatchupPlayer, k: string): number | null => k === 'score' ? p.score : k === 'edge' ? p.edge : k === 'psack' ? p.sacks?.proj ?? null : pick(p, k)?.proj ?? null;
  const rows = [...list].sort((a, b) => {
    const x = val(a, sortKey); const y = val(b, sortKey);
    if (x === null || y === null) return x === y ? a.name.localeCompare(b.name) : x === null ? 1 : -1;
    return (desc ? y - x : x - y) || a.name.localeCompare(b.name);
  });
  const head = (k: string, label: string, title: string): HTMLElement => {
    const on = k === sortKey;
    return el('th', { attrs: { scope: 'col', title, 'aria-sort': on ? (desc ? 'descending' : 'ascending') : 'none' } }, [
      el('button', { className: 'th-btn', text: `${label}${on ? (desc ? ' ↓' : ' ↑') : ''}`, attrs: { 'data-sort': `l-${k}` }, onClick: () => {
        state.lDesc = on ? !desc : !lower(k); state.lSort = k; draw(); focusOn(`[data-sort="l-${k}"]`);
      } }),
    ]);
  };
  return el('div', { className: 'table-wrap' }, [
    el('table', { className: 'log ptable proj' }, [
      el('thead', {}, [el('tr', {}, [
        el('th', { className: 'left', attrs: { scope: 'col' }, text: 'Player' }),
        el('th', { className: 'left', attrs: { scope: 'col' }, text: 'Vs' }),
        ...titles.map((t) => head(t, labelOf(t), `Projected ${t.toLowerCase()}`)),
        hasPSack ? head('psack', 'P-Sk', 'Projected sacks from the pressure model') : null,
        head('score', 'Score', 'Production score, 0-100 at the position'),
        head('edge', 'Edge', 'His score minus the grade of the unit he faces'),
      ])]),
      el('tbody', {}, rows.map((p, i) => el('tr', {}, [
        el('th', { className: 'left', attrs: { scope: 'row' } }, [el('div', { className: 'pt-name' }, [
          el('span', { className: 'pt-rank num', text: String(i + 1) }),
          el('span', { className: 'pt-who' }, [el('span', {}, [playerLink(p.id, p.name, `lp-${p.id}`), badges(p.id, p.status)])]),
        ])]),
        el('td', { className: 'left' }, [teamLink(p.opp, `lp-${p.id}-o`)]),
        ...titles.map((t) => {
          const x = pick(p, t);
          return el('td', { className: 'num' }, x ? [
            el('span', { className: 'pj-val', text: x.proj.toFixed(STAT_PROJECTION.decimals) }),
            el('span', { className: `pj-f${factorClass(x.factor, lower(t))}`, text: `×${x.factor.toFixed(STAT_PROJECTION.factorDecimals)}` }),
          ] : [el('span', { text: '-' })]);
        }),
        hasPSack ? el('td', { className: 'num' }, [el('span', { className: 'pj-val', text: p.sacks ? p.sacks.proj.toFixed(SACK_PROJECTION.decimals) : '-' })]) : null,
        el('td', { className: 'num' }, [el('span', { className: `num grade ${band(p.score)}`, text: String(Math.round(p.score)) })]),
        el('td', { className: 'num', text: p.edge === null ? '-' : `${p.edge >= 0 ? '+' : ''}${p.edge}` }),
      ]))),
    ]),
  ]);
}

function matchupPlayersView(): HTMLElement {
  const ms = data.thisWeek?.matchups ?? [];
  const all = data.thisWeek?.matchupPlayers ?? [];
  if (state.mGame !== 'all' && !ms.some((m) => m.id === state.mGame)) state.mGame = 'all';
  const list = all.filter((p) => p.group === state.mGroup && (state.mGame === 'all' || p.game === state.mGame));
  const rushers = SACK_PROJECTION.groups.includes(state.mGroup);
  const mSort = state.mSort === 'sacks' && !rushers ? 'score' : state.mSort;
  if (mSort === 'edge') list.sort((a, b) => (b.edge ?? -Infinity) - (a.edge ?? -Infinity) || b.score - a.score);
  if (mSort === 'sacks') list.sort((a, b) => (b.sacks?.proj ?? -Infinity) - (a.sacks?.proj ?? -Infinity) || b.score - a.score);
  const vs = MATCHUP.versus[state.mGroup];
  const against = 'unit' in vs ? `the opponent's ${UNITS[vs.unit].long.toLowerCase()} grade` : `the opponent's ${LINE[vs.line].label.toLowerCase()} grade (${LINE[vs.line].stat})`;
  return el('div', {}, [
    el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Position' } }, POSITION_GROUPS.map((g) => chip(g, state.mGroup === g, () => { state.mGroup = g; state.lSort = ''; draw(); }))),
    el('div', { className: 'picks' }, [
      selectBox('Game', state.mGame, [['all', 'All games'], ...ms.map((m): [string, string] => [m.id, `${m.away} @ ${m.home}`])], (v) => { state.mGame = v; draw(); }),
      list.some((p) => p.line) ? null : selectBox('Sort', mSort, [...(rushers ? [['sacks', 'Projected sacks'] as [string, string]] : []), ['score', 'Player score'], ['edge', 'Matchup edge']], (v) => { state.mSort = v as 'score' | 'edge' | 'sacks'; draw(); }),
    ]),
    !list.length ? el('p', { className: 'fine', text: 'No ranked players at this position in this game.' })
      : list.some((p) => p.line) ? el('div', {}, [multiplierBlurb(), projectionTable(list)]) : el('ol', { className: 'players' }, list.map(matchupPlayerRow)),
    list.some((p) => p.line) ? el('p', { className: 'fine', text: `Score = his production score (0-100, as on Stats). Edge = that score minus the grade of the unit he faces (${against}). Tags: this week's practice and game status. Tap a name for his page (the matchup in detail), a team for its page.` }) : el('p', { className: 'fine', text: `${POSITIONS[state.mGroup].label}s: production score (0-100, as on the Players screen) against ${against}, 0-100 with 50 = average, rank 1st = best. Edge = his score minus that grade (${MATCHUP.playerEdgeWords.map(([n, w]) => `${w} ${n >= 0 ? '+' : ''}${n} or more`).join(', ')}, else ${MATCHUP.playerFallbackWord.toLowerCase()}). Tags: this week's practice and game status.${rushers ? ' Projected sacks = his pressures per game × the opposing line\'s pressure rate allowed against the league\'s × the league\'s sacks per defender pressure × the opposing QB\'s pressure-to-sack against the league\'s (shrunk toward average on few pressures). The check line is the sack rate the offense actually allows; OL tags are its line starters ruled out or on a reserve list (flagged, not in the number).' : ''} Tap a name for the player, a team for its page.` }),
  ]);
}

/** The Games explainer, one tap away (open state kept across redraws). */
function gamesHelp(text: string): HTMLElement {
  const d = el('details', { className: 'blurb' }, [
    el('summary', { text: 'How to read the games' }),
    el('p', { text: `Edge = the offense's grade minus the defense's (both 0-100, 50 = average): ${MATCHUP.edgeWords.map(([n, w]) => `${w} ${n >= 0 ? '+' : ''}${n} or more`).join(', ')}, else ${MATCHUP.fallbackWord.toLowerCase()}. Green favours the offense, red the defense; solid colour = a big edge (${MATCHUP.edgeWords[0]?.[0] ?? ''}+), light = an edge, grey = even.` }),
    el('p', { className: 'fine', text }),
  ]);
  d.open = state.gamesHelpOpen;
  d.addEventListener('toggle', () => { state.gamesHelpOpen = d.open; });
  return d;
}

/** One side of a game card: "MIN offense" then its pass and rush edges as coloured words. */
function edgeLine(sd: MatchupSide): HTMLElement {
  const big = MATCHUP.edgeWords[0]?.[0] ?? 0;
  const strength = (e: number): string => (e >= big ? ' e-big-o' : e <= -big ? ' e-big-d' : '');
  const tag = (label: string, c: UnitClash): HTMLElement =>
    el('span', { className: `d-tag ${edgeClass(c.edge)}${strength(c.edge)}`, text: `${label} ${c.edge >= 0 ? '+' : ''}${c.edge}`, attrs: { title: c.word } });
  return el('span', { className: 'm-edges' }, [el('span', { className: 'm-off', text: `${sd.team} O` }), tag('Pass', sd.pass), tag('Rush', sd.rush)]);
}

function matchupsView(): HTMLElement {
  const ms = data.thisWeek?.matchups ?? [];
  const toggle = data.thisWeek?.matchupPlayers ? el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'Matchups view' } }, [
    chip('Games', state.mView === 'games', () => { state.mView = 'games'; draw(); focusOn('[data-sub="m-games"]'); }, 'm-games'),
    chip('Players', state.mView === 'players', () => { state.mView = 'players'; draw(); focusOn('[data-sub="m-players"]'); }, 'm-players'),
  ]) : null;
  if (toggle && state.mView === 'players' && ms.length) return el('div', { className: 'rankings' }, [
    el('h2', { className: 'pos-title', text: `Week ${data.thisWeek?.week ?? ''} matchups: players` }),
    toggle,
    matchupPlayersView(),
  ]);
  const head = [
    el('h2', { className: 'pos-title', text: `Week ${data.thisWeek?.week ?? ''} matchups` }),
    gamesHelp(`Each offense against the other defense: unit grades (0-100 from opponent-adjusted EPA/play, rank in brackets) and the gap between them; what the defense allows per game by position (adjusted, rank 1 = allows the most); the offense's top red zone players (share of the team's targets + carries ${RED_ZONE.zones.map((z) => `inside the ${z.maxYardline}`).join(' / ')}, season); personnel share of snaps; and players listed Out, Doubtful or Questionable. Tap a game for the detail and its players.`),
  ];
  if (!ms.length) return el('div', { className: 'rankings' }, [...head, el('p', { className: 'fine', text: 'No games this week.' })]);
  return el('div', { className: 'rankings' }, [
    ...head,
    toggle,
    el('ul', { className: 'players' }, ms.map((m) => {
      const open = state.open.has(`m-${m.id}`);
      const result = m.homeScore !== null && m.awayScore !== null ? `Final ${m.away} ${m.awayScore}, ${m.home} ${m.homeScore}` : fmtDate(m.gameday);
      return el('li', { className: `player${open ? ' open' : ''}` }, [
        el('button', { className: 'player-head', attrs: { 'aria-expanded': String(open), 'data-game': m.id }, onClick: () => { if (open) state.open.delete(`m-${m.id}`); else state.open.add(`m-${m.id}`); draw(); root.querySelector<HTMLElement>(`[data-game="${m.id}"]`)?.focus(); } }, [
          el('span', { className: 'p-main' }, [
            el('span', { className: 'p-name', text: `${m.away} @ ${m.home}` }),
            el('span', { className: 'p-meta', text: result }),
            ...m.sides.map(edgeLine),
          ]),
        ]),
        open ? el('div', { className: 'player-body' }, [
          ...m.sides.map((sd) => matchupSide(sd)),
          toggle ? el('button', { className: 'more', text: 'Players in this game', onClick: () => { state.mView = 'players'; state.mGame = m.id; draw(); focusOn('[data-sub="m-players"]'); } }) : null,
        ]) : null,
      ]);
    })),
  ]);
}

function weekView(): HTMLElement {
  const wk = data.thisWeek?.week;
  return el('section', { className: 'rankings' }, [
    el('p', { className: 'eyebrow', text: wk ? `Week ${wk}` : '' }),
    el('div', { className: 'chips', attrs: { role: 'group', 'aria-label': 'This week view' } }, [
      chip('Matchups', state.weekView === 'matchups', () => { state.weekView = 'matchups'; draw(); }, 'matchups'),
      chip('Fantasy allowed', state.weekView === 'fantasy', () => { state.weekView = 'fantasy'; draw(); }, 'fantasy'),
      chip('Red zone', state.weekView === 'redzone', () => { state.weekView = 'redzone'; draw(); }, 'redzone'),
      chip('Personnel', state.weekView === 'personnel', () => { state.weekView = 'personnel'; draw(); }, 'personnel'),
      chip('Practice', state.weekView === 'practice', () => { state.weekView = 'practice'; draw(); }, 'practice'),
    ]),
    state.weekView === 'redzone' ? redZoneView() : state.weekView === 'personnel' ? personnelView() : state.weekView === 'practice' ? practiceView() : state.weekView === 'fantasy' ? fantasyAllowedView() : matchupsView(),
  ]);
}

// ------------------------------------------------------------------ footer

function footer(): HTMLElement {
  const state = { fresh: 'Current', lagging: 'Behind', kept: 'Kept last copy', missing: 'Missing' } as const;
  return el('footer', { className: 'foot' }, [
    el('h3', { text: 'Sources' }),
    el('ul', { className: 'sources' }, data.sources.map((s) => el('li', { className: `src-${s.state}` }, [
      el('div', { className: 'src-head' }, [el('span', { className: 'src-name', text: s.label }), el('span', { className: `state s-${s.state}`, text: state[s.state] })]),
      el('span', { className: 'src-cov num', text: `As of ${fmtDate(s.asOf)} · ${s.coverage}` }),
      s.note ? el('span', { className: 'note', text: s.note }) : null,
    ]))),
    el('h3', { text: 'Method' }),
    el('p', { text: `Unit grades: EPA per play for pass and rush, offense and defense, adjusted for opponents with a ridge regression (each team's effect is shrunk toward average as if it had ${ADJUST.lambdaPlays.pass} extra average plays, so a half season of noise doesn't dominate), garbage time removed. Grade = normal percentile of the adjusted value among the ${data.teams.length} teams.` }),
    el('p', { text: `Series success (toggle on the grade board and team sheets): ${src.seriesSuccess}, 1 when the play's series (a set of downs) earned a first down or a touchdown. A unit's value is the share of its plays in such series, on the same plays as EPA and adjusted for opponents the same way. Calls, odds and needs still use EPA.` }),
    el('p', { text: `Verdict: playoff odds from ${PLAYOFF_SIM.simulations.toLocaleString('en-US')} simulated finishes (team strength blends adjusted EPA with point differential; standings ties broken at random, not by ${src.league} tiebreakers). Odds ${pct(VERDICT.contenderOdds)}+ buy for a unit graded under ${VERDICT.holeGrade}; ${pct(VERDICT.sellerOdds)} or less sell; in between, the schedule left decides.` }),
    el('p', { text: 'Player scores: percentile within the position of a weighted mix of stat percentiles, among players over a per-game volume minimum. Offensive linemen are graded by team instead (Players, then OL); specialists are not ranked. Open data has no good per-player stat for either.' }),
    el('p', { text: `Offensive line: pass protection = QB pressures (${src.advancedStats}) per dropback; run blocking = rushing yards before contact per carry (${src.advancedStats}). When a buyer's weakest unit is pass O or rush O, it shops for the weaker half: the line, or the pass catchers (EPA per non-sack attempt) or backs (yards after contact per carry).` }),
    el('p', { text: `Player pages (tap any player name, or search on Players): one line per game from ${src.gameLogs}, for every quarterback, back, receiver, tight end and defender with a stat this season. Snap% is his share of the team's offense or defense snaps. PPR = fantasy points with a point per catch. Contract years show base salary, cap hit and cash paid.` }),
    el('p', { text: `Value: cap hit is what a player counts against his team's cap this season (from the contract's yearly rows). Production per $: a ranked player's production score is worth the cap hit at the same percentile of pay at his position; surplus is that worth minus his own cap hit. Cheap producers (often rookie deals) come out best and expensive players who aren't producing worst. Pay is steep at the top of a position, so its highest-paid players only break even by being its very best producers, and a few percentile points there can move worth by many millions. Cap value by team (Front office) adds the surplus up by team; it ignores dead money, linemen, specialists and players without enough play to rank, teams that spend more on ranked players tend to score lower, and a quarterback's surplus can swing a team's total. Fantasy per $ = PPR points per $1M of cap hit. Best rosters and lineups are found exactly, with cap hits rounded up to the nearest $${Math.max(VALUE.fantasy.budgetStepMillions, VALUE.roster.budgetStepMillions)}M; the weekly lineup uses the latest week with every game played.` }),
    el('p', { text: `Fantasy points allowed (This week): PPR points per game each defense gave up to quarterbacks, backs (fullbacks included), receivers and tight ends, from ${src.weeklyStats}, over the season and the last ${FANTASY_ALLOWED.recentWeeks} weeks played. Adjusted for the offenses faced with the unit grades' ridge regression on game totals (points = average + offense + defense + home), each team shrunk toward average as if it had ${FANTASY_ALLOWED.lambdaGames} extra average games. Rank 1 = allows the most.` }),
    el('p', { text: `Red zone usage (This week): targets and carries from play-by-play with the ball snapped ${RED_ZONE.zones.map((z) => `at or inside the ${z.maxYardline}`).join(' or ')}, by player and week, with each player's share of his team's. A sack or an aborted play is not a target; kneels, spikes and two-point tries are left out.` }),
    el('p', { text: `Depth charts (team sheets): ${src.depthMethod}. The newest snapshot is compared with the newest one from at least ${DEPTH.minDaysBefore} ${DEPTH.minDaysBefore === 1 ? 'day' : 'days'} earlier: New = not on that slot before, Up / Down = moved on it, Off the chart = was on it. Designations are this week's injury report (${src.injuryFile}) or a reserve list on the weekly roster.` }),
    el('p', { text: `Personnel (This week), ${PERSONNEL.label.toLowerCase()}: average backs (fullbacks included), tight ends and receivers on the field per offensive snap = that position's offense snaps over the team's (${src.advancedStats} snap counts). If a team only used 1 or 2 tight ends, its 2-TE share would be the TE average minus 1; real teams spread wider, so that share is scaled down by ${src.personnel.method}` }),
    el('p', { text: `Matchups (This week): for each game this week, each offense's pass and rush grades against the other team's pass and rush defense grades (EPA-based, as on the board), the gap between them (${MATCHUP.edgeWords.map(([n, w]) => `${w} ${n >= 0 ? '+' : ''}${n} or more`).join(', ')}, else ${MATCHUP.fallbackWord.toLowerCase()}), and the other This week views for the two teams. Players view: every ranked player in a game this week, his production score against the grade of the opposing unit his position faces (${POSITION_GROUPS.map((g) => `${g} vs ${MATCHUP.versus[g].label}`).join(', ')}); pass pro is the line's team grade from pressure rate allowed, not a per-lineman stat.` }),
    el('p', { text: `Base salary left: the part of this season's base salary still to be paid (${data.payWeeks ?? TRADE_COST.payWeeks} weekly checks), which a team trading for the player takes on. It leaves out bonuses and incentives; the signing bonus stays with the old team. Team cap room isn't shown: the open contracts data has no dead money, so it can't be computed reliably.` }),
    el('h3', { text: 'Credits' }),
    ...src.credits.map((c) => el('p', { text: c })),
    data.thisWeek?.personnel?.exactCurrent || data.thisWeek?.personnel?.exactPrev ? el('p', { text: src.personnel.exactCredit }) : null,
    data.thisWeek?.personnel?.slot ? el('p', { text: `Exact current personnel: ${data.thisWeek.personnel.slot.credit}` }) : null,
    data.ratingsCredit ? el('p', { text: `Ratings: ${data.ratingsCredit}` }) : null,
  ]);
}

// ------------------------------------------------------------------ page

function draw(): void {
  const team = state.team ? teams.get(state.team) : undefined;
  const profile = state.player ? profiles.get(state.player) : undefined;
  const tabs = SCREENS.filter((x) => x.key !== 'week' || data.thisWeek).map(({ key: v, label }) => el('button', {
    className: `tab${state.view === v ? ' on' : ''}`,
    text: label,
    attrs: { 'aria-pressed': String(state.view === v), 'data-view': v },
    onClick: () => { state.view = v; draw(); },
  }));
  render(el('div', { className: `shell${state.compare.length && !state.comparing ? ' with-bar' : ''}` }, [
    el('header', { className: 'top' }, [
      el('div', { className: 'brand' }, [
        el('h1', { text: host.title ?? BRAND.title }),
        el('p', { className: 'asof', text: `${data.season} season · through week ${data.throughWeek} · data as of ${fmtDate(data.dataAsOf)}` }),
      ]),
      el('nav', { className: 'tabs' }, tabs),
    ]),
    data.sample ? el('p', { className: 'banner', text: 'Sample data (weeks 1-2 of 2026): the nightly refresh has not run yet.' }) : null,
    el('main', {}, [state.view === 'week' ? weekView() : state.view === 'stats' ? statsView() : officeView(), footer()]),
    team ? teamSheet(team) : null,
    profile && !state.comparing ? playerSheet(profile) : null,
    state.comparing ? compareSheet() : null,
    compareBar(),
  ]));
}

const onKey = (e: KeyboardEvent): void => {
  if (e.key !== 'Escape') return;
  // only for this component: focus inside root, or nothing focused (the page body); a host's own field keeps its Escape
  const t = e.target as Node | null;
  if (t && t !== root.ownerDocument.body && t !== root.ownerDocument.documentElement && !root.contains(t)) return;
  if (state.comparing) closeCompare();
  else if (state.player) closePlayer();
  else if (state.team) closeTeam();
};
const doc = root.ownerDocument;
doc.addEventListener('keydown', onKey);
// the opening route: team-<id> (ids lower-cased in routes), player-<id>, or compare-<id>,<id>,<id>
const route = (host.route ?? '').replace(/^#/, '');
const fromRoute = /^team-([\w-]{1,24})$/.exec(route)?.[1];
const routeTeam = fromRoute ? data.teams.find((t) => t.team.toLowerCase() === fromRoute.toLowerCase())?.team : undefined;
if (routeTeam) {
  state.team = routeTeam;
  state.view = 'stats';
  state.statsSide = 'teams';
}
const playerRoute = /^player-([\w-]{1,24})$/.exec(route)?.[1];
if (playerRoute && profiles.has(playerRoute)) {
  state.player = playerRoute;
  state.view = 'stats';
  const g = players.get(playerRoute)?.group;
  if (g) state.group = g;
}
const compareIds = /^compare-([\w,-]{1,200})$/.exec(route)?.[1]?.split(',').filter((id) => comparable(data, id)).slice(0, COMPARE.max);
if (compareIds?.length) {
  state.compare = [...new Set(compareIds)];
  state.comparing = true;
}
draw();
return (): void => {
  doc.removeEventListener('keydown', onKey);
  root.replaceChildren();
  root.classList.remove('nfl-data');
};
}
