/**
 * Every weight, threshold and label the model uses. Logic files import from here; they hold no magic numbers.
 * Change a value here, run `npm test`, and the nightly refresh picks it up.
 */

// ---------------------------------------------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------------------------------------------

export type UnitKey = 'passOffense' | 'rushOffense' | 'passDefense' | 'rushDefense';
export const UNIT_KEYS: readonly UnitKey[] = ['passOffense', 'rushOffense', 'passDefense', 'rushDefense'];

export interface UnitLabel {
  /** Column header in the league table. */
  short: string;
  /** Used in the one-line reason ("pass D 27th"). */
  reason: string;
  /** Full name on the team sheet. */
  long: string;
  /** Offense units: high EPA is good. Defense units: low EPA allowed is good. */
  side: 'offense' | 'defense';
  play: 'pass' | 'rush';
}

export const UNITS: Record<UnitKey, UnitLabel> = {
  passOffense: { short: 'Pass O', reason: 'pass O', long: 'Pass offense', side: 'offense', play: 'pass' },
  rushOffense: { short: 'Rush O', reason: 'rush O', long: 'Rush offense', side: 'offense', play: 'rush' },
  passDefense: { short: 'Pass D', reason: 'pass D', long: 'Pass defense', side: 'defense', play: 'pass' },
  rushDefense: { short: 'Rush D', reason: 'rush D', long: 'Rush defense', side: 'defense', play: 'rush' },
};

/** The two measures a unit can be shown on (Front office board and team sheets). Verdicts and odds use EPA. */
export const UNIT_METRICS: Record<'epa' | 'series', { label: string; short: string; offense: string; defense: string; decimals: number; percent: boolean }> = {
  epa: { label: 'EPA/play', short: 'EPA', offense: 'EPA/play', defense: 'EPA/play allowed', decimals: 3, percent: false },
  series: { label: 'Series success', short: 'Series', offense: 'series success', defense: 'series success allowed', decimals: 1, percent: true },
};

// ---------------------------------------------------------------------------------------------------------------
// Opponent adjustment (ridge regression; see src/package/model/adjust.ts for why ridge)
// ---------------------------------------------------------------------------------------------------------------

export interface AdjustConfig {
  /**
   * Ridge penalty, in plays. Each team's offense and defense effect is shrunk toward league average as if it had
   * this many extra league-average plays. Half a season is ~250 dropbacks and ~200 runs per team, so 120 pulls a
   * small, noisy sample noticeably toward the mean and barely moves a full season.
   */
  lambdaPlays: { pass: number; rush: number };
  /** Fit a single home-field term (offense at home vs away). Neutral-site games count as neither. */
  homeField: boolean;
  /** Gauss-Seidel stops when no coefficient moves more than this (EPA/play)... */
  tolerance: number;
  /** ...or after this many sweeps. */
  maxIterations: number;
}

export const ADJUST: AdjustConfig = {
  lambdaPlays: { pass: 120, rush: 120 },
  homeField: true,
  tolerance: 1e-9,
  maxIterations: 500,
};

/** Which plays count toward team unit grades. */
export interface PlayFilterConfig {
  /** Drop garbage time: plays where the offense's win probability is outside [min, max]. */
  winProbability: { min: number; max: number };
  /** Regular season only. */
  seasonType: 'REG';
}

export const PLAY_FILTER: PlayFilterConfig = {
  winProbability: { min: 0.05, max: 0.95 },
  seasonType: 'REG',
};

// ---------------------------------------------------------------------------------------------------------------
// Grades
// ---------------------------------------------------------------------------------------------------------------

export interface GradeConfig {
  /**
   * 0-100 grade = 100 x normal CDF of the team's z-score among all teams (sign flipped for defense), so 50 is
   * league average and each 10 points is roughly a quarter of a standard deviation near the middle.
   */
  scale: 'normal-cdf';
  /** Round grades to this many decimals. */
  decimals: number;
}

export const GRADE: GradeConfig = { scale: 'normal-cdf', decimals: 0 };

// ---------------------------------------------------------------------------------------------------------------
// Team strength and the playoff-odds estimate
// ---------------------------------------------------------------------------------------------------------------

export interface StrengthConfig {
  /** Plays per team per game, to turn net adjusted EPA/play into points per game (EPA is in points). */
  playsPerGame: number;
  /** Blend of the two strength signals (sums to 1): opponent-adjusted EPA vs actual point differential. */
  weights: { adjustedEpa: number; pointDifferential: number };
  /** Multiply the blend by this to regress toward average (a half season is a small sample). */
  regression: number;
}

export const STRENGTH: StrengthConfig = {
  playsPerGame: 62,
  weights: { adjustedEpa: 0.6, pointDifferential: 0.4 },
  regression: 0.7,
};

export interface PlayoffSimConfig {
  /** Label shown next to every odds number: it is a rough model, not a betting line. */
  label: string;
  simulations: number;
  /** Seed for the deterministic random stream (same data, same odds). */
  seed: number;
  /** Home-field advantage, points. */
  homeFieldPoints: number;
  /** Standard deviation of a game's margin around the expected margin, points. */
  marginSd: number;
  /** Probability a simulated game ends tied. */
  tieProbability: number;
}

export const PLAYOFF_SIM: PlayoffSimConfig = {
  label: 'Playoff odds (rough sim)',
  simulations: 10000,
  seed: 20261109,
  homeFieldPoints: 1.5,
  marginSd: 13.5,
  tieProbability: 0.003,
};

// ---------------------------------------------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------------------------------------------

export type Verdict = 'buy' | 'sell' | 'stand pat';

export interface VerdictConfig {
  /** At or above: a contender. It buys if it has a hole, else stands pat. */
  contenderOdds: number;
  /** At or below: a seller. */
  sellerOdds: number;
  /** In between (the bubble), the remaining schedule decides. */
  bubble: {
    /** Buy if odds are at least this AND the schedule left is among the easiest `easyThird` teams' schedules. */
    buyOdds: number;
    /** Sell if odds are at most this AND the schedule left is among the hardest `hardThird` teams' schedules. */
    sellOdds: number;
  };
  /** Schedule-left rank cutoffs (1 = hardest remaining schedule). */
  schedule: { hardRankMax: number; easyRankMin: number };
  /** A unit graded below this is a hole worth buying for. */
  holeGrade: number;
  labels: Record<Verdict, string>;
}

export const VERDICT: VerdictConfig = {
  contenderOdds: 0.55,
  sellerOdds: 0.15,
  bubble: { buyOdds: 0.35, sellOdds: 0.3 },
  schedule: { hardRankMax: 11, easyRankMin: 22 },
  holeGrade: 45,
  labels: { buy: 'Buy', sell: 'Sell', 'stand pat': 'Stand pat' },
};

// ---------------------------------------------------------------------------------------------------------------
// Positions, the stats behind each position's production score, and qualifying minimums
// ---------------------------------------------------------------------------------------------------------------

export type PositionGroup = 'QB' | 'RB' | 'WR' | 'TE' | 'EDGE' | 'IDL' | 'LB' | 'CB' | 'S';
export const POSITION_GROUPS: readonly PositionGroup[] = ['QB', 'RB', 'WR', 'TE', 'EDGE', 'IDL', 'LB', 'CB', 'S'];

/**
 * Roster depth-chart position -> position group. OL, K, P and LS have no open per-player production stat good
 * enough to rank, so they are left out (documented in the README). OLB counts as EDGE: in most fronts it rushes.
 */
export const DEPTH_TO_GROUP: Record<string, PositionGroup> = {
  QB: 'QB',
  RB: 'RB', FB: 'RB', HB: 'RB',
  WR: 'WR',
  TE: 'TE',
  DE: 'EDGE', OLB: 'EDGE',
  DT: 'IDL', NT: 'IDL',
  ILB: 'LB', MLB: 'LB', LB: 'LB',
  CB: 'CB',
  FS: 'S', SS: 'S', S: 'S', SAF: 'S',
};

/** Every stat a position score can use. Each is computed in src/package/model/players.ts from the sources named here. */
export type StatKey =
  | 'epaPerDropback' | 'successRate' | 'cpoe' | 'sackRate' | 'pressureToSack'
  | 'rushEpaPerCarry' | 'rushSuccessRate' | 'ryoePerCarry' | 'yacPerCarry' | 'brokenTacklesPerCarry'
  | 'epaPerTarget' | 'targetShare' | 'separation' | 'yacOverExpected' | 'dropRate'
  | 'pressuresPer100' | 'sacksPer100' | 'tflPer100' | 'bigPlaysPer100' | 'tacklesPer100' | 'missedTackleRate'
  | 'yardsPerTargetAllowed' | 'ratingAllowed' | 'completionAllowed' | 'ballsPlayedPerTarget';

export interface StatDef {
  label: string;
  /** How it's shown: decimals and an optional unit suffix. */
  decimals: number;
  suffix?: string;
  /** Lower is better (sack rate, drops, yards allowed). */
  lowerIsBetter?: boolean;
  /** Which input tables (src/package/contract.ts) it comes from. Documentation only: not shown. */
  source: string;
}

export const STATS: Record<StatKey, StatDef> = {
  epaPerDropback: { label: 'EPA/dropback', decimals: 2, source: 'playerGames' },
  successRate: { label: 'Success rate', decimals: 0, suffix: '%', source: 'playerGames' },
  cpoe: { label: 'CPOE', decimals: 1, source: 'ngs tables' },
  sackRate: { label: 'Sack rate', decimals: 1, suffix: '%', lowerIsBetter: true, source: 'playerGames' },
  pressureToSack: { label: 'Pressure-to-sack', decimals: 0, suffix: '%', lowerIsBetter: true, source: 'pfr tables' },
  rushEpaPerCarry: { label: 'EPA/carry', decimals: 2, source: 'playerGames' },
  rushSuccessRate: { label: 'Success rate', decimals: 0, suffix: '%', source: 'playerGames' },
  ryoePerCarry: { label: 'RYOE/carry', decimals: 2, source: 'ngs tables' },
  yacPerCarry: { label: 'Yds after contact/carry', decimals: 2, source: 'pfr tables' },
  brokenTacklesPerCarry: { label: 'Broken tackles/carry', decimals: 2, source: 'pfr tables' },
  epaPerTarget: { label: 'EPA/target', decimals: 2, source: 'playerGames' },
  targetShare: { label: 'Target share', decimals: 0, suffix: '%', source: 'playerGames' },
  separation: { label: 'Separation (yds)', decimals: 1, source: 'ngs tables' },
  yacOverExpected: { label: 'YAC over expected', decimals: 1, source: 'ngs tables' },
  dropRate: { label: 'Drop rate', decimals: 1, suffix: '%', lowerIsBetter: true, source: 'pfr tables' },
  pressuresPer100: { label: 'Pressures/100 snaps', decimals: 1, source: 'pfr tables' },
  sacksPer100: { label: 'Sacks/100 snaps', decimals: 1, source: 'playerGames' },
  tflPer100: { label: 'TFL/100 snaps', decimals: 1, source: 'playerGames' },
  bigPlaysPer100: { label: 'Big-play EPA/100 snaps', decimals: 1, source: 'playerGames' },
  tacklesPer100: { label: 'Tackles/100 snaps', decimals: 1, source: 'playerGames' },
  missedTackleRate: { label: 'Missed tackle rate', decimals: 0, suffix: '%', lowerIsBetter: true, source: 'pfr tables' },
  yardsPerTargetAllowed: { label: 'Yds/target allowed', decimals: 1, lowerIsBetter: true, source: 'pfr tables' },
  ratingAllowed: { label: 'Rating allowed', decimals: 0, lowerIsBetter: true, source: 'pfr tables' },
  completionAllowed: { label: 'Comp % allowed', decimals: 0, suffix: '%', lowerIsBetter: true, source: 'pfr tables' },
  ballsPlayedPerTarget: { label: 'INT+PD/target', decimals: 2, source: 'playerGames + pfrDef' },
};

/**
 * Big plays: the defensive plays worth more than a tackle (a sack, interception, forced fumble, tackle for loss, pass
 * defensed or QB hit). Each is worth the EPA it took from the offense on that play (minus the play's EPA, never below
 * 0), so a takeaway counts more than a sack, a third-down sack more than a first-down one, and a forced fumble the
 * offense recovers little. When several defenders made a big play on one play, they split it evenly; a player
 * credited with several things on one play (a sack is nearly always also a QB hit) is counted once. Every defender
 * is credited the same way, whatever his position, and every defensive group weighs them the same.
 */
export interface BigPlaysConfig {
  /** Play-by-play columns that credit a defender with a big play. */
  columns: string[];
  /** Its weight in every defensive group's production score. */
  weight: number;
}

export const BIG_PLAYS: BigPlaysConfig = {
  columns: [
    'sack_player_id', 'half_sack_1_player_id', 'half_sack_2_player_id', 'interception_player_id',
    'forced_fumble_player_1_player_id', 'forced_fumble_player_2_player_id', 'tackle_for_loss_1_player_id', 'tackle_for_loss_2_player_id',
    'pass_defense_1_player_id', 'pass_defense_2_player_id', 'qb_hit_1_player_id', 'qb_hit_2_player_id',
  ],
  weight: 0.35,
};

export interface PositionConfig {
  label: string;
  /** Stats and their weights in the production score (weights are normalized over the stats a player has). */
  weights: Partial<Record<StatKey, number>>;
  /**
   * Qualifying minimum, per team game played, so it scales through the season: `per` is the volume measure.
   * dropbacks/carries/targets come from play-by-play; snaps from the snap counts (defense snaps).
   */
  minimum: { per: 'dropbacks' | 'carries' | 'targets' | 'defenseSnaps'; perTeamGame: number };
}

export const POSITIONS: Record<PositionGroup, PositionConfig> = {
  QB: {
    label: 'Quarterback',
    weights: { epaPerDropback: 0.4, successRate: 0.2, cpoe: 0.2, sackRate: 0.1, pressureToSack: 0.1 },
    minimum: { per: 'dropbacks', perTeamGame: 14 },
  },
  RB: {
    label: 'Running back',
    weights: { rushEpaPerCarry: 0.3, rushSuccessRate: 0.2, ryoePerCarry: 0.25, yacPerCarry: 0.15, brokenTacklesPerCarry: 0.1 },
    minimum: { per: 'carries', perTeamGame: 6 },
  },
  WR: {
    label: 'Wide receiver',
    weights: { epaPerTarget: 0.35, targetShare: 0.25, separation: 0.15, yacOverExpected: 0.1, dropRate: 0.15 },
    minimum: { per: 'targets', perTeamGame: 3.5 },
  },
  TE: {
    label: 'Tight end',
    weights: { epaPerTarget: 0.4, targetShare: 0.2, separation: 0.15, yacOverExpected: 0.1, dropRate: 0.15 },
    minimum: { per: 'targets', perTeamGame: 2.5 },
  },
  EDGE: {
    label: 'Edge rusher',
    weights: { pressuresPer100: 0.5, bigPlaysPer100: BIG_PLAYS.weight, missedTackleRate: 0.15 },
    minimum: { per: 'defenseSnaps', perTeamGame: 20 },
  },
  IDL: {
    label: 'Interior D-line',
    weights: { pressuresPer100: 0.35, bigPlaysPer100: BIG_PLAYS.weight, tacklesPer100: 0.15, missedTackleRate: 0.15 },
    minimum: { per: 'defenseSnaps', perTeamGame: 20 },
  },
  LB: {
    label: 'Linebacker',
    weights: { bigPlaysPer100: BIG_PLAYS.weight, tacklesPer100: 0.2, missedTackleRate: 0.15, yardsPerTargetAllowed: 0.15, pressuresPer100: 0.15 },
    minimum: { per: 'defenseSnaps', perTeamGame: 25 },
  },
  CB: {
    label: 'Cornerback',
    weights: { bigPlaysPer100: BIG_PLAYS.weight, yardsPerTargetAllowed: 0.25, ratingAllowed: 0.2, completionAllowed: 0.1, missedTackleRate: 0.1 },
    minimum: { per: 'defenseSnaps', perTeamGame: 30 },
  },
  S: {
    label: 'Safety',
    weights: { bigPlaysPer100: BIG_PLAYS.weight, yardsPerTargetAllowed: 0.2, ratingAllowed: 0.15, tacklesPer100: 0.15, missedTackleRate: 0.15 },
    minimum: { per: 'defenseSnaps', perTeamGame: 30 },
  },
};

/** Rate stats need a floor on their own denominator, or one target or one tackle attempt decides them. */
export const RATE_MINIMUMS = {
  /** Coverage stats (yards/rating/comp % allowed, INT+PD per target): targets in coverage. */
  coverageTargets: 10,
  /** Missed tackle rate: tackles + missed tackles. */
  tackleAttempts: 10,
  /** Pressure-to-sack: times pressured. */
  qbPressures: 15,
  /** Drop rate: targets in the games PFR covers. */
  dropTargets: 15,
};

/**
 * A player is scored only if the stats they have carry at least this share of the position's total weight
 * (e.g. a QB with no NGS row still has 80% of the weight from play-by-play and PFR).
 */
export const MIN_WEIGHT_SHARE = 0.6;

/** Players shown per position in the rankings view (all qualified players are scored). */
export const RANKING_LIST_LENGTH = 40;

// ---------------------------------------------------------------------------------------------------------------
// Where to buy: the unit -> need -> positions mapping
// ---------------------------------------------------------------------------------------------------------------

export interface NeedConfig {
  /** Shown in the reason: "Buy pass rush". */
  label: string;
  /** Ranked positions whose producers are listed as targets. Empty for an offensive-line need. */
  positions: PositionGroup[];
  /** Offensive-line needs: which team line grade picks the targets (OL starters on the best such lines). */
  line?: LineKey;
}

/**
 * Each unit maps to a primary need and, for three units, an alternate chosen when that half of the unit ranks worse:
 * - pass O: a pass catcher (rank: EPA per non-sack attempt) vs pass protection (rank: pressure rate allowed)
 * - rush O: a running back (rank: yards after contact per carry) vs run blocking (rank: yards before contact per carry)
 * - pass D: pass rush (rank: sacks + QB hits per dropback) vs coverage (rank: EPA per non-sack attempt allowed)
 * Rush D has one need. If either half's data is missing, the primary need is used.
 */
export interface UnitNeeds {
  primary: NeedConfig;
  /** Chosen when the alternate half ranks worse (a larger rank number) than the primary half. */
  alternate?: NeedConfig;
}

export const UNIT_NEEDS: Record<UnitKey, UnitNeeds> = {
  passOffense: {
    primary: { label: 'a pass catcher', positions: ['WR', 'TE'] },
    alternate: { label: 'pass protection', positions: [], line: 'passPro' },
  },
  rushOffense: {
    primary: { label: 'a running back', positions: ['RB'] },
    alternate: { label: 'run blocking', positions: [], line: 'runBlock' },
  },
  passDefense: {
    primary: { label: 'pass rush', positions: ['EDGE', 'IDL'] },
    alternate: { label: 'coverage', positions: ['CB', 'S'] },
  },
  rushDefense: { primary: { label: 'run defense', positions: ['IDL', 'LB'] } },
};

// ---------------------------------------------------------------------------------------------------------------
// Offensive line: team-level grades (open data has no per-lineman production stat)
// ---------------------------------------------------------------------------------------------------------------

export type LineKey = 'passPro' | 'runBlock';
export const LINE_KEYS: readonly LineKey[] = ['passPro', 'runBlock'];

export interface LineDef {
  label: string;
  stat: string;
  decimals: number;
  suffix?: string;
  lowerIsBetter?: boolean;
  source: string;
}

export const LINE: Record<LineKey, LineDef> = {
  /** QB pressures (PFR) per dropback (play-by-play), in the games PFR covers. */
  passPro: { label: 'Pass protection', stat: 'pressure rate allowed', decimals: 1, suffix: '%', lowerIsBetter: true, source: 'pfrPass + playerGames' },
  /** Rushing yards before contact per carry (PFR), all ball carriers. Scheme and backs affect it too. */
  runBlock: { label: 'Run blocking', stat: 'yds before contact/carry', decimals: 2, source: 'pfrRush' },
};

export interface LineTargetConfig {
  /** Depth-chart positions that count as offensive line. */
  depth: string[];
  /** A starter played at least this share of his team's offense snaps (over the games he played). */
  starterShare: number;
  /** Line targets listed per buyer. */
  perTeam: number;
  /** At most this many from one selling team, so the list shows more than one line. */
  perSeller: number;
}

export const LINE_TARGETS: LineTargetConfig = { depth: ['T', 'G', 'C', 'OT', 'OG', 'OL'], starterShare: 0.6, perTeam: 5, perSeller: 2 };

// ---------------------------------------------------------------------------------------------------------------
// Contracts: base salary a buyer takes on
// ---------------------------------------------------------------------------------------------------------------

export interface TradeCostConfig {
  /**
   * Base salary is paid in this many weekly checks over the regular season; a team acquiring a player owes the
   * checks left. Base salary left = this season's base salary x (payWeeks - weeks played) / payWeeks. Signing bonus
   * proration stays with the old team, so it isn't counted.
   */
  payWeeks: number;
}

export const TRADE_COST: TradeCostConfig = { payWeeks: 18 };

// ---------------------------------------------------------------------------------------------------------------
// Player pages: the game log
// ---------------------------------------------------------------------------------------------------------------

export type LogKind = 'QB' | 'SKILL' | 'DEF';

export interface LogColumn {
  label: string;
  /** Spoken name, for the column's tooltip and screen readers. */
  title: string;
  decimals: number;
  /** A stable name for a column other views read (the Players table finds PPR by it; keyed columns stay out of basic stats). */
  key?: 'ppr' | 'epa';
}

export interface GameLogConfig {
  /** The columns of PlayerWeek.v for each kind, in order (a source fills them; the nflverse adapter's spelling of
   * each is in src/sources/nflverse/conventions.ts, NFLVERSE_GAME_LOG). */
  columns: Record<LogKind, LogColumn[]>;
  /** Which snap count is the player's share: offense or defense. */
  snapSide: Record<LogKind, 'off' | 'def'>;
  /** Player search: characters typed before results show, and how many show. */
  searchMinChars: number;
  searchResults: number;
}

export const GAME_LOG: GameLogConfig = {
  columns: {
    QB: [
      { label: 'Cmp', title: 'Completions', decimals: 0 },
      { label: 'Att', title: 'Pass attempts', decimals: 0 },
      { label: 'Yds', title: 'Passing yards', decimals: 0 },
      { label: 'TD', title: 'Passing touchdowns', decimals: 0 },
      { label: 'Int', title: 'Interceptions thrown', decimals: 0 },
      { label: 'Sk', title: 'Sacks taken', decimals: 0 },
      { label: 'Car', title: 'Carries', decimals: 0 },
      { label: 'RuYd', title: 'Rushing yards', decimals: 0 },
      { label: 'RuTD', title: 'Rushing touchdowns', decimals: 0 },
      { label: 'EPA', title: 'Expected points added, passing plus rushing', decimals: 1, key: 'epa' },
      { label: 'PPR', title: 'Fantasy points (PPR scoring)', decimals: 1, key: 'ppr' },
    ],
    SKILL: [
      { label: 'Car', title: 'Carries', decimals: 0 },
      { label: 'RuYd', title: 'Rushing yards', decimals: 0 },
      { label: 'RuTD', title: 'Rushing touchdowns', decimals: 0 },
      { label: 'Tgt', title: 'Targets', decimals: 0 },
      { label: 'Rec', title: 'Receptions', decimals: 0 },
      { label: 'ReYd', title: 'Receiving yards', decimals: 0 },
      { label: 'ReTD', title: 'Receiving touchdowns', decimals: 0 },
      { label: 'EPA', title: 'Expected points added, rushing plus receiving', decimals: 1, key: 'epa' },
      { label: 'PPR', title: 'Fantasy points (PPR scoring)', decimals: 1, key: 'ppr' },
    ],
    DEF: [
      { label: 'Tkl', title: 'Tackles, solo and assisted', decimals: 0 },
      { label: 'TFL', title: 'Tackles for loss', decimals: 0 },
      { label: 'Sck', title: 'Sacks', decimals: 1 },
      { label: 'QBH', title: 'Quarterback hits', decimals: 0 },
      { label: 'Int', title: 'Interceptions', decimals: 0 },
      { label: 'PD', title: 'Passes defended', decimals: 0 },
      { label: 'FF', title: 'Forced fumbles', decimals: 0 },
    ],
  },
  snapSide: { QB: 'off', SKILL: 'off', DEF: 'def' },
  searchMinChars: 2,
  searchResults: 12,
};

/** Bump when GAME_LOG.columns changes order or meaning: a saved copy of the weekly stats from before is then dropped
 * instead of being shown under the new labels. */
export const GAME_LOG_VERSION = 1;

// ---------------------------------------------------------------------------------------------------------------
// Value: production per cap dollar
// ---------------------------------------------------------------------------------------------------------------

/** A best-lineup search: who starts, and the budgets to fit. */
export interface LineupRules {
  lineup: {
    /** Starters per position. */
    slots: Record<string, number>;
    /** One more starter from any of these (none = no flex spot). */
    flexFrom: string[];
    flexLabel: string;
  };
  /** Total cap hit the lineup must fit under, millions (rounded down to the step). A game rule, not an NFL number. */
  budgetsMillions: number[];
  /** Cap hits are rounded up to this for the search, millions. */
  budgetStepMillions: number;
}

export interface ValueConfig {
  /** Players listed per position in the value lists. */
  listSize: number;
  /** The best roster by production score: spots by position group (no linemen or specialists: they aren't ranked). */
  roster: LineupRules;
  fantasy: LineupRules & {
    /** The game-log column that holds fantasy points. */
    pointsColumn: string;
    /** To be listed: this many points per game, by position. Positions not listed aren't fantasy positions. */
    minPerGame: Record<string, number>;
    /** ...in at least this share of his team's games. */
    minGameShare: number;
  };
  frontOffice: {
    /** Bargains, overpays and idle players listed per team. */
    listSize: number;
    /** "Paid but not ranked": a cap hit at least this big, millions, on a player without the volume to be ranked. */
    idleCapMillions: number;
    /** A team needs this many ranked players with a known cap hit to get a grade. */
    minPlayers: number;
  };
}

export const VALUE: ValueConfig = {
  listSize: 25,
  roster: {
    lineup: { slots: { QB: 1, RB: 1, WR: 3, TE: 1, EDGE: 2, IDL: 2, LB: 2, CB: 3, S: 2 }, flexFrom: [], flexLabel: '' },
    budgetsMillions: [30, 75, 150],
    budgetStepMillions: 0.1,
  },
  fantasy: {
    pointsColumn: 'PPR',
    minPerGame: { QB: 12, RB: 8, WR: 8, TE: 6 },
    minGameShare: 0.5,
    lineup: { slots: { QB: 1, RB: 2, WR: 3, TE: 1 }, flexFrom: ['RB', 'WR', 'TE'], flexLabel: 'FLEX' },
    budgetsMillions: [15, 30, 60],
    budgetStepMillions: 0.1,
  },
  frontOffice: { listSize: 3, idleCapMillions: 8, minPlayers: 8 },
};

// ---------------------------------------------------------------------------------------------------------------
// Move tracker: trades, the draft, signings, releases, reserve and practice-squad moves
// ---------------------------------------------------------------------------------------------------------------

export type MoveKind = 'trade' | 'draft' | 'signed' | 'released' | 'reserve' | 'activated' | 'promoted' | 'practice' | 'retired' | 'moved';

export interface MovesConfig {
  /** A roster position (any file's spelling) -> the position filter's group. Unlisted positions go to `other`. */
  positionGroup: Record<string, string>;
  /** The filter's groups, in order. */
  positionGroups: string[];
  other: string;
  /**
   * Weekly roster status codes (the contract's vocabulary, src/package/contract.ts): ACT active, INA game-day
   * inactive, RES reserve (injured reserve and similar), DEV practice squad, CUT released, RET retired. `traded`
   * lists codes that mean the player was traded. Codes not listed here produce no move.
   */
  status: { active: string[]; reserve: string; practice: string; released: string; retired: string; traded: string[] };
  labels: Record<MoveKind, string>;
  /** A roster change is the trades file's trade (and dropped as a repeat) when that trade is dated this many days before it, or fewer. */
  tradeMatchDays: number;
}

export const MOVES: MovesConfig = {
  positionGroup: {
    QB: 'QB', RB: 'RB', FB: 'RB', HB: 'RB', WR: 'WR', TE: 'TE',
    T: 'OL', OT: 'OL', G: 'OL', OG: 'OL', C: 'OL', OL: 'OL', IOL: 'OL',
    DE: 'DL', DT: 'DL', NT: 'DL', DL: 'DL', EDGE: 'DL',
    LB: 'LB', ILB: 'LB', MLB: 'LB', OLB: 'LB',
    CB: 'DB', S: 'DB', SS: 'DB', FS: 'DB', SAF: 'DB', DB: 'DB',
    K: 'ST', P: 'ST', LS: 'ST',
  },
  positionGroups: ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'DB', 'ST'],
  other: 'Other',
  status: { active: ['ACT', 'INA'], reserve: 'RES', practice: 'DEV', released: 'CUT', retired: 'RET', traded: [] },
  labels: {
    trade: 'Trade', moved: 'Trade or claim', draft: 'Drafted', signed: 'Signed', released: 'Released', reserve: 'Reserve',
    activated: 'Activated', promoted: 'Promoted', practice: 'Practice squad', retired: 'Retired',
  },
  tradeMatchDays: 14,
};

// ---------------------------------------------------------------------------------------------------------------
// Move grades: each move judged from the team's side, against its needs before the move and the player's pay
// ---------------------------------------------------------------------------------------------------------------

export interface MoveGradeConfig {
  /**
   * Score (0-100) = weighted mean of the parts available:
   * - need: 100 - the team's grade, before the move, in the unit the player's position feeds (the worse one if two)
   * - production: the player's production percentile at his position, this season to date
   * - cost: his production's worth (Value tab, in cap-hit terms) minus his cap hit, summed over the seasons left
   * - window: the team's playoff odds before the move (x100): contenders should add, teams out of it should sell
   * A move that sends a player away scores each part from the other side (100 - part).
   */
  weights: { need: number; production: number; cost: number; window: number };
  /** Ranked position -> the units it feeds. */
  units: Record<PositionGroup, UnitKey[]>;
  /** Need comes from games before the move; with fewer than this many, from the season so far (and it says so). */
  minGamesBefore: number;
  /** Surplus summed over the seasons left, millions, that moves the cost part halfway from 50 to 100 (tanh scale). */
  costScaleMillions: number;
  /** Seasons of the contract counted, this season included. */
  maxYears: number;
  /** Lowest score for each word, best first; below the last is the fallback. */
  words: [number, string][];
  fallbackWord: string;
  /** Kinds graded as an addition / as a departure; others (reserve, activated, practice, retired) aren't decisions to grade. */
  adds: MoveKind[];
  departs: MoveKind[];
}

export const MOVE_GRADE: MoveGradeConfig = {
  weights: { need: 0.25, production: 0.25, cost: 0.25, window: 0.25 },
  units: {
    QB: ['passOffense'], WR: ['passOffense'], TE: ['passOffense'], RB: ['rushOffense'],
    EDGE: ['passDefense'], IDL: ['passDefense', 'rushDefense'], LB: ['rushDefense', 'passDefense'], CB: ['passDefense'], S: ['passDefense'],
  },
  minGamesBefore: 2,
  costScaleMillions: 10,
  maxYears: 4,
  words: [[80, 'Great'], [65, 'Good'], [45, 'Fair'], [30, 'Poor']],
  fallbackWord: 'Bad',
  adds: ['trade', 'moved', 'signed', 'draft', 'promoted'],
  departs: ['released'],
};

// ---------------------------------------------------------------------------------------------------------------
// Trade value: players and draft picks in the same dollars (the pick table comes from the source: ModelInputs.draftValue)
// ---------------------------------------------------------------------------------------------------------------

export interface PickValueConfig {
  /** A pick whose slot isn't known yet is valued at this share of the way through its round (0.5 = the middle:
   * pick 16 of 32). The cap, the rookie seasons and the picks per round come from the source (DraftValueTable,
   * LeagueStructure.calendar.draft). */
  unknownSlotShare: number;
  /**
   * Future picks. 'round': a pick N drafts away is valued one round later per draft (the trade-market convention:
   * a future 1st is priced like a 2nd), and past round 7 it keeps the last pick's value. 'rate': its value falls by
   * `rate` per draft away (Baldwin's worked example uses 10%).
   */
  future: { rule: 'round' | 'rate'; rate: number };
  /** A team's net trade value (millions, over the horizon) that moves its trade grade halfway from 50 to 100 (tanh). */
  scaleMillions: number;
}

export const PICK_VALUE: PickValueConfig = {
  unknownSlotShare: 0.5,
  future: { rule: 'round', rate: 0.1 },
  scaleMillions: 25,
};

export interface BuyConfig {
  /** Targets listed per buyer. */
  targetsPerTeam: number;
  /** Teams whose players can be bought: sellers, and optionally stand-pat teams too. */
  fromVerdicts: Verdict[];
  /** Trade chips listed on a seller's sheet. */
  chipsPerSeller: number;
  /** Roster statuses that can be traded for (ACT = active roster; injured reserve and the like are left out). */
  statuses: string[];
}

export const BUY: BuyConfig = { targetsPerTeam: 5, fromVerdicts: ['sell'], chipsPerSeller: 5, statuses: ['ACT'] };

// ---------------------------------------------------------------------------------------------------------------
// This week tab: the current week, and fantasy points allowed by each defense
// ---------------------------------------------------------------------------------------------------------------

export interface ThisWeekConfig {
  /** Tab label. */
  label: string;
}

export const THIS_WEEK: ThisWeekConfig = { label: 'This week' };

/**
 * The screens, in tab order. Each player and each team opens its own page from any screen.
 * - week: this week's matchups (player against the unit he faces first), red zone, personnel, practice, points allowed
 * - stats: players or teams in one sortable table, basic or advanced (and fantasy for players): PLAYER_TABLE, TEAM_TABLE
 * - office: the front office: cap value by team, contract value, the trade board, moves
 */
export type Screen = 'week' | 'stats' | 'office';
export const SCREENS: { key: Screen; label: string }[] = [
  { key: 'week', label: 'This week' },
  { key: 'stats', label: 'Stats' },
  { key: 'office', label: 'Front office' },
];

/** Which game log a position's basic stats come from. */
export const LOG_KIND_BY_GROUP: Record<PositionGroup, LogKind> = {
  QB: 'QB', RB: 'SKILL', WR: 'SKILL', TE: 'SKILL', EDGE: 'DEF', IDL: 'DEF', LB: 'DEF', CB: 'DEF', S: 'DEF',
};

/**
 * Basic stats per position, by game-log column title: which columns lead (the rest follow in log order) and which one
 * the table opens sorted on (highest first; a lower-is-better column opens lowest first).
 */
export const PLAYER_BASIC: { lead: Partial<Record<PositionGroup, string[]>>; sort: Record<PositionGroup, string>; lowerIsBetter: string[] } = {
  lowerIsBetter: ['Interceptions thrown', 'Sacks taken'],
  lead: {
    WR: ['Targets', 'Receptions', 'Receiving yards', 'Receiving touchdowns'],
    TE: ['Targets', 'Receptions', 'Receiving yards', 'Receiving touchdowns'],
    EDGE: ['Sacks', 'Quarterback hits', 'Tackles for loss'],
    IDL: ['Sacks', 'Quarterback hits', 'Tackles for loss'],
    CB: ['Passes defended', 'Interceptions'],
    S: ['Tackles, solo and assisted', 'Passes defended', 'Interceptions'],
  },
  sort: {
    QB: 'Passing yards', RB: 'Rushing yards', WR: 'Receiving yards', TE: 'Receiving yards',
    EDGE: 'Sacks', IDL: 'Sacks', LB: 'Tackles, solo and assisted', CB: 'Passes defended', S: 'Tackles, solo and assisted',
  },
};

/**
 * Players table: every ranked player at a position in one table, sortable on any column. A column set picks which
 * columns show; a host (a game, say) can add its own set (attributes) without touching the views. Tokens:
 * `log` = the position's game-log totals (GAME_LOG columns without a key: yards, touchdowns, sacks, tackles...),
 * `stats` = the position's production stats (POSITIONS[group].weights). Columns with no number show "-".
 * `stats` lists the sets on the Stats screen (the first is the default); `office` the one Front office uses.
 */
export type PlayerColumnKey =
  | 'score' | 'stats' | 'log' | 'games' | 'snapPct'
  | 'ppr' | 'pprPerGame' | 'pprRank'
  | 'capHit' | 'worth' | 'surplus' | 'apy' | 'lastYear';

export interface PlayerColumnDef { label: string; title: string; decimals: number; lowerIsBetter?: boolean }

export interface PlayerTableConfig {
  sets: Record<string, { label: string; columns: PlayerColumnKey[]; sort: PlayerColumnKey | 'stats' | 'log' }>;
  stats: string[];
  office: string;
  columns: Record<Exclude<PlayerColumnKey, 'stats' | 'log'>, PlayerColumnDef>;
}

export const PLAYER_TABLE: PlayerTableConfig = {
  sets: {
    basic: { label: 'Basic', columns: ['games', 'log', 'snapPct'], sort: 'log' },
    advanced: { label: 'Advanced', columns: ['score', 'stats', 'games'], sort: 'score' },
    fantasy: { label: 'Fantasy (PPR)', columns: ['pprPerGame', 'pprRank', 'ppr', 'games', 'score'], sort: 'pprPerGame' },
    value: { label: 'Contract value', columns: ['surplus', 'worth', 'capHit', 'apy', 'lastYear', 'score'], sort: 'surplus' },
  },
  stats: ['basic', 'advanced', 'fantasy'],
  office: 'value',
  columns: {
    score: { label: 'Score', title: 'Production score, 0-100 percentile at the position', decimals: 0 },
    games: { label: 'G', title: 'Games played', decimals: 0 },
    snapPct: { label: 'Snap%', title: 'Average share of his side\'s snaps in games played', decimals: 0 },
    ppr: { label: 'PPR', title: 'Fantasy points this season (PPR)', decimals: 1 },
    pprPerGame: { label: 'PPR/G', title: 'Fantasy points per game played (PPR)', decimals: 1 },
    pprRank: { label: 'PPR rank', title: 'Rank at the position by PPR points per game, among the players listed league-wide', decimals: 0, lowerIsBetter: true },
    capHit: { label: 'Cap hit', title: 'This season\'s cap hit, $M', decimals: 1, lowerIsBetter: true },
    worth: { label: 'Worth', title: 'What his production is worth: the cap hit at the same percentile of pay at his position, $M', decimals: 1 },
    surplus: { label: 'Surplus', title: 'Worth minus cap hit, $M', decimals: 1 },
    apy: { label: 'APY', title: 'Average per year of his contract, $M', decimals: 1, lowerIsBetter: true },
    lastYear: { label: 'Thru', title: 'Last season of his contract', decimals: 0 },
  },
};

/**
 * Teams table on the Stats screen. Tokens: `game` = the per-game team stats (TEAM_SCHEDULE.stats averages),
 * `units` = the four unit grades, `line` = the offensive line grades. The first set is the default.
 */
export type TeamColumnKey = 'record' | 'odds' | 'pointDiff' | 'game' | 'units' | 'line' | 'epaO' | 'epaD' | 'strength' | 'schedLeft';

export interface TeamTableConfig {
  /** Per-game team stats (TEAM_SCHEDULE.stats titles) where less is better. */
  lowerIsBetterGame: string[];
  sets: Record<string, { label: string; columns: TeamColumnKey[]; sort: TeamColumnKey }>;
  columns: Record<Exclude<TeamColumnKey, 'game' | 'units' | 'line'>, PlayerColumnDef>;
}

export const TEAM_TABLE: TeamTableConfig = {
  lowerIsBetterGame: ['Sacks allowed', 'Interceptions thrown', 'Passing yards allowed', 'Rushing yards allowed'],
  sets: {
    basic: { label: 'Basic', columns: ['record', 'pointDiff', 'game', 'odds'], sort: 'pointDiff' },
    advanced: { label: 'Advanced', columns: ['odds', 'strength', 'units', 'line', 'epaO', 'epaD', 'schedLeft'], sort: 'strength' },
  },
  columns: {
    record: { label: 'W', title: 'Wins (record beside the team)', decimals: 0 },
    odds: { label: 'Playoff%', title: 'Playoff odds from simulating the rest of the season (rough sim)', decimals: 0 },
    pointDiff: { label: 'Pt diff/G', title: 'Point differential per game', decimals: 1 },
    epaO: { label: 'EPA O', title: 'Offense EPA per play, garbage time removed', decimals: 2 },
    epaD: { label: 'EPA D', title: 'EPA per play allowed by the defense (lower is better)', decimals: 2, lowerIsBetter: true },
    strength: { label: 'Strength', title: 'Points per game better than an average team (adjusted EPA and point differential, regressed)', decimals: 1 },
    schedLeft: { label: 'Sched left', title: 'Rank of the schedule left: 1 = hardest', decimals: 0, lowerIsBetter: true },
  },
};

/** Trade board (Front office): how many target or chip names each team's line lists. */
export const TRADE_BOARD = { names: 3 };

/**
 * Status words beside a player's name, by colour (the contract's own words for practice and game status; any other
 * word, such as a reserve list, shows red).
 */
export const STATUS_MARK = {
  red: ['Out', 'DNP'],
  orange: ['Doubtful', 'Questionable', 'Limited'],
  green: ['Full'],
};

/** The header's title when the host gives none (NflDataHost.title); no league or source named, the host does that. */
export const BRAND = { title: 'Football Data' };


export type FantasyPos = 'QB' | 'RB' | 'WR' | 'TE';

/**
 * Fantasy points allowed: the PPR points each defense gave up to each position, per game, from the weekly
 * player stats (the opponent column says which defense). Opponent-adjusted the same way as the unit grades: a ridge
 * regression, points(game) = mu + offense[team] + defense[opponent] + home, one cell per team-game, each team effect
 * shrunk toward average as if it had `lambdaGames` extra average games.
 */
export interface FantasyAllowedConfig {
  positions: FantasyPos[];
  /** Position -> fantasy position. Positions not listed don't count (a QB catching a pass counts as QB). */
  positionMap: Record<string, FantasyPos>;
  /** The game-log column that holds PPR points (the same column in the QB and skill logs). */
  pointsColumn: string;
  /** "Recent" window: the last N weeks played (by week number, so a bye week counts as one of them). */
  recentWeeks: number;
  /** Ridge penalty, in games. 0 = plain least squares. */
  lambdaGames: number;
  homeField: boolean;
  tolerance: number;
  maxIterations: number;
  /** Rank 1 = the defense that allows the MOST points (the best matchup for a fantasy player). */
  rankLabel: string;
}

export const FANTASY_ALLOWED: FantasyAllowedConfig = {
  positions: ['QB', 'RB', 'WR', 'TE'],
  positionMap: { QB: 'QB', RB: 'RB', FB: 'RB', HB: 'RB', WR: 'WR', TE: 'TE' },
  pointsColumn: 'PPR',
  recentWeeks: 4,
  lambdaGames: 3,
  homeField: true,
  tolerance: 1e-9,
  maxIterations: 500,
  rankLabel: '1st = allows the most',
};

/**
 * Red zone usage: targets and carries with the ball snapped at or inside each zone's yard line (play-by-play
 * `yardline_100`, yards from the opponent's end zone), per player per week, and each player's share of his team's.
 * Every play counts (no garbage-time filter), as for the other player stats; kneels, spikes and two-point tries don't.
 */
export interface RedZoneConfig {
  /** Inside-out order is not required; each zone is counted on its own. Changing these needs PBP_VERSION bumped. */
  zones: { key: string; label: string; maxYardline: number }[];
}

export const RED_ZONE: RedZoneConfig = {
  zones: [
    { key: 'in20', label: 'Inside the 20', maxYardline: 20 },
    { key: 'in10', label: 'Inside the 10', maxYardline: 10 },
  ],
};

/** Layout version of the saved play-by-play extract (2: series success, 3: per-play EPA for the personnel join). Bump when RED_ZONE.zones or the extract's fields change: a last
 * good copy with another version is then not reused (it would hold other cutoffs). */
export const PBP_VERSION = 3;

// ---------------------------------------------------------------------------------------------------------------
// Depth charts (dated snapshots) and injury designations
// ---------------------------------------------------------------------------------------------------------------

export interface DepthConfig {
  /**
   * "Changes since the previous snapshot": the current chart is the team's newest snapshot; it is compared with the
   * newest snapshot taken at least this many calendar days earlier (UTC dates). A source that snapshots often (nflverse:
   * about twice a day) would almost never show a change with 0.
   */
  minDaysBefore: number;
  /** A snapshot with fewer rows than this share of the team's current one is treated as a partial pull and skipped. */
  minRowsShare: number;
  /** Players listed per slot on the page (the rest are behind "all"). */
  shownPerSlot: number;
  labels: { new: string; up: string; down: string; gone: string };
}

export const DEPTH: DepthConfig = {
  minDaysBefore: 1,
  minRowsShare: 0.8,
  shownPerSlot: 3,
  labels: { new: 'New', up: 'Up', down: 'Down', gone: 'Off the chart' },
};

/** Bump when the saved depth chart layout or the DEPTH selection rules change. */
export const DEPTH_VERSION = 1;

export interface InjuryConfig {
  /** Weekly roster statuses shown as a designation when there is no injury report line (RES = a reserve list, e.g. IR). */
  rosterStatus: Record<string, string>;
  /** Practice list order: game designations first in this order, then practice status in this order. */
  gameOrder: string[];
  practiceOrder: string[];
}

export const INJURY: InjuryConfig = {
  rosterStatus: { RES: 'Reserve/IR' },
  gameOrder: ['Out', 'Doubtful', 'Questionable'],
  practiceOrder: ['DNP', 'Limited', 'Full'],
};

// ---------------------------------------------------------------------------------------------------------------
// Personnel: estimated from snap counts, exact from per-play participation when the source has it
// ---------------------------------------------------------------------------------------------------------------

/**
 * Personnel estimate from snap counts (no per-play data needed).
 *
 * 1. Average players on the field per offensive snap, by position: the position's offense snaps (snap counts,
 *    by each player's listed position) over the team's offense snaps (the most any one of its players played).
 * 2. Rates from the averages. If a team only ever used 1 or 2 tight ends, the share of 2-TE snaps would be exactly
 *    (average TEs - 1); likewise for backs, and 4-WR snaps = (average WRs - 3). Real teams spread wider (some 0- and
 *    3-TE snaps), which makes those shares too high, so each is multiplied by a scale fitted on a completed season:
 *      heavy (2+ TE or 2+ RB) = heavyScale x ((TE - 1)+ + (RB - 1)+)
 *      12 personnel           = twoTeScale x (TE - 1)+
 *      11 personnel           = 1 - heavy - (WR - 3)+
 *    each clamped to 0-1, where (x)+ = x clamped to 0-1. Season-to-date rates come from season-to-date averages.
 * The nflverse adapter validates against FTN participation (pipeline/validate-personnel.ts) and refits the scales there.
 */
export interface PersonnelConfig {
  /** Snap count position -> the group counted (FB counts as a back). */
  positions: Record<string, 'RB' | 'TE' | 'WR'>;
  /** The scales. 1 = unfitted; a source fits them to its league (ModelInputs.personnelFit; the nflverse adapter's are
   * fitted on FTN participation, see pipeline/validate-personnel.ts). */
  heavyScale: number;
  twoTeScale: number;
  label: string;
  /** Groupings listed in the exact tables (others are summed as "other"). */
  groupings: string[];
}

export const PERSONNEL: PersonnelConfig = {
  positions: { RB: 'RB', FB: 'RB', HB: 'RB', TE: 'TE', WR: 'WR' },
  heavyScale: 1,
  twoTeScale: 1,
  label: 'Estimated from snap counts',
  groupings: ['11', '12', '21', '13', '22', '10'],
};

/** Bump when the snap count extract's fields change (2: skill-position rows keep their position). */
export const SNAPS_VERSION = 2;

/**
 * Slot for exact current-season personnel from another source. OFF. When on, the refresh reads `file`
 * ({ "<TEAM>": { "<week>": { "<grouping, e.g. 11>": plays } } }) and the page shows those rates instead of the
 * estimate. It may be turned on only for data we may republish: the refresh refuses unless republishAllowed is true.
 */
export interface PersonnelSourceConfig {
  enabled: boolean;
  label: string;
  license: string;
  republishAllowed: boolean;
  file: string;
}

export const PERSONNEL_SOURCE: PersonnelSourceConfig = {
  enabled: false,
  label: '',
  license: '',
  republishAllowed: false,
  file: 'data/personnel.json',
};

// ---------------------------------------------------------------------------------------------------------------
// Team schedule: every game with the team's core stats (team sheets)
// ---------------------------------------------------------------------------------------------------------------

/** One column: a game-log column (GAME_LOG.columns[kind], found by title) summed over the team's own players or the
 * opponent's, in that game. Several sources are added together. */
export interface ScheduleStat {
  label: string;
  title: string;
  rows: 'team' | 'opp';
  from: [LogKind, string][];
  decimals: number;
}

export interface TeamScheduleConfig {
  /** EPA per play (offense, and allowed by the defense) from the same garbage-time-filtered plays as the unit grades. */
  epaDecimals: number;
  /** Season averages per game show this many more decimals than the column. */
  avgExtraDecimals: number;
  stats: ScheduleStat[];
}

export const TEAM_SCHEDULE: TeamScheduleConfig = {
  epaDecimals: 2,
  avgExtraDecimals: 1,
  stats: [
    { label: 'PaYd', title: 'Passing yards', rows: 'team', from: [['QB', 'Passing yards']], decimals: 0 },
    { label: 'RuYd', title: 'Rushing yards', rows: 'team', from: [['QB', 'Rushing yards'], ['SKILL', 'Rushing yards']], decimals: 0 },
    { label: 'SkA', title: 'Sacks allowed', rows: 'team', from: [['QB', 'Sacks taken']], decimals: 0 },
    { label: 'IntT', title: 'Interceptions thrown', rows: 'team', from: [['QB', 'Interceptions thrown']], decimals: 0 },
    { label: 'PaYdA', title: 'Passing yards allowed', rows: 'opp', from: [['QB', 'Passing yards']], decimals: 0 },
    { label: 'RuYdA', title: 'Rushing yards allowed', rows: 'opp', from: [['QB', 'Rushing yards'], ['SKILL', 'Rushing yards']], decimals: 0 },
    { label: 'Sck', title: 'Sacks by the defense', rows: 'team', from: [['DEF', 'Sacks']], decimals: 1 },
    { label: 'Int', title: 'Interceptions by the defense', rows: 'team', from: [['DEF', 'Interceptions']], decimals: 0 },
  ],
};

// ---------------------------------------------------------------------------------------------------------------
// Matchups: each game this week, unit against unit
// ---------------------------------------------------------------------------------------------------------------

export interface MatchupConfig {
  /** Edge = offense unit grade - opposing defense unit grade (both 0-100, 50 = average). Words by edge, best first. */
  edgeWords: [number, string][];
  fallbackWord: string;
  /** Red zone: players listed per offense (most opportunities inside the first RED_ZONE zone, season). */
  redZonePlayers: number;
  /** Game designations listed on a matchup card (others, e.g. a full-practice note, are left to the Practice view). */
  statuses: string[];
  /**
   * Players view: what each position's player is matched against on the other team, a unit grade (UNITS) or an
   * offensive-line grade (LINE). Edge = his production score - that grade (both 0-100, 50 = average).
   */
  versus: Record<PositionGroup, { unit: UnitKey; label: string } | { line: LineKey; label: string }>;
  /** Words for a player's edge, best first (positive = favors the player, on either side of the ball). */
  playerEdgeWords: [number, string][];
  playerFallbackWord: string;
}

/**
 * Projected sacks for a pass rusher this week (sacks.ts). Sacks are rare and noisy, so the projection is built from
 * the steadier parts and multiplied through:
 *   his pressures per game (his pressures over the games the defense file covers for his team, a game counting as
 *   covered when it has at least `minDefRows` defender rows, so a half-filled game doesn't read as a quiet one)
 *   x line factor (the opponent's pressures allowed per dropback / the league's)
 *   x league sacks per defender pressure (calibrates the result to real sack totals)
 *   x QB factor (the opponent QB's pressure-to-sack / the league's; quarterbacks who escape pressure lower it).
 * The QB's rate is shrunk toward the league's as if he had `qbPriorPressures` extra league-average pressures.
 * The opponent's sack rate allowed is shown beside it as a check, and opposing line starters listed with a
 * `olOutStatuses` designation (or with an `olMissingStatuses` roster status) are flagged; they don't change the number.
 */
export interface SackProjectionConfig {
  groups: PositionGroup[];
  qbPriorPressures: number;
  olOutStatuses: string[];
  /** Roster statuses that count as available (a QB must have one to be the expected starter). */
  activeStatuses: string[];
  /** Roster statuses that flag a line starter as missing (reserve lists, inactive); a practice-squad move is not. */
  olMissingStatuses: string[];
  /** Roster depth codes that name a quarterback. */
  qbDepth: string[];
  minDefRows: number;
  decimals: number;
  /** Rates (%) are shown to this many decimals. */
  rateDecimals: number;
}

export const SACK_PROJECTION: SackProjectionConfig = {
  groups: ['EDGE', 'IDL'],
  qbPriorPressures: 40,
  olOutStatuses: ['Out', 'Doubtful'],
  activeStatuses: ['ACT'],
  olMissingStatuses: ['RES', 'INA'],
  qbDepth: ['QB'],
  minDefRows: 8,
  decimals: 2,
  rateDecimals: 1,
};

/**
 * Projected stat lines for every position this week (props.ts): his per-game average x what this week's opponent
 * gives up per game to his position group, against the league's. For an offensive player that's what the defense
 * allows (receivers' yards against it); for a defender, what the offense gives up to defenders at his position
 * (sacks, tackles, interceptions by edge rushers against it). Pass rushers also keep projected sacks (SACK_PROJECTION). The defense's
 * factor is shrunk toward 1 as if it had `priorGames` extra league-average games, or as many as it takes to hold
 * `priorEvents` league-average events if that's more (touchdowns and interceptions are rare: a few would swing them).
 * Columns by position, by game-log column title (GAME_LOG); the first is the default sort. Per-game averages count
 * only the games he played. Not adjusted for the offenses a defense faced (fantasy points allowed is), nor for injuries.
 */
export interface StatProjectionConfig {
  columns: Partial<Record<PositionGroup, string[]>>;
  extraPositions: Record<string, PositionGroup>;
  priorGames: number;
  priorEvents: number;
  decimals: number;
  factorDecimals: number;
}

export const STAT_PROJECTION: StatProjectionConfig = {
  columns: {
    QB: ['Passing yards', 'Completions', 'Pass attempts', 'Passing touchdowns', 'Interceptions thrown', 'Carries', 'Rushing yards', 'Rushing touchdowns'],
    RB: ['Rushing yards', 'Carries', 'Rushing touchdowns', 'Receptions', 'Receiving yards', 'Targets', 'Receiving touchdowns'],
    WR: ['Receiving yards', 'Receptions', 'Targets', 'Receiving touchdowns', 'Rushing yards'],
    TE: ['Receiving yards', 'Receptions', 'Targets', 'Receiving touchdowns'],
    EDGE: ['Sacks', 'Quarterback hits', 'Tackles for loss', 'Tackles, solo and assisted', 'Forced fumbles'],
    IDL: ['Sacks', 'Quarterback hits', 'Tackles for loss', 'Tackles, solo and assisted', 'Forced fumbles'],
    LB: ['Tackles, solo and assisted', 'Tackles for loss', 'Sacks', 'Passes defended', 'Interceptions'],
    CB: ['Tackles, solo and assisted', 'Passes defended', 'Interceptions', 'Forced fumbles'],
    S: ['Tackles, solo and assisted', 'Passes defended', 'Interceptions', 'Tackles for loss'],
  },
  /** Weekly position labels the depth chart map lacks, for defenders who aren't ranked (a ranked one uses his group). */
  extraPositions: { DB: 'CB', DL: 'IDL' },
  priorGames: 4,
  priorEvents: 8,
  decimals: 1,
  factorDecimals: 2,
};

export const MATCHUP: MatchupConfig = {
  edgeWords: [[20, 'Big edge offense'], [8, 'Edge offense'], [-8, 'Even'], [-20, 'Edge defense']],
  fallbackWord: 'Big edge defense',
  redZonePlayers: 3,
  statuses: ['Out', 'Doubtful', 'Questionable'],
  versus: {
    QB: { unit: 'passDefense', label: 'pass D' },
    RB: { unit: 'rushDefense', label: 'run D' },
    WR: { unit: 'passDefense', label: 'pass D' },
    TE: { unit: 'passDefense', label: 'pass D' },
    EDGE: { line: 'passPro', label: 'pass pro' },
    IDL: { line: 'passPro', label: 'pass pro' },
    LB: { unit: 'rushOffense', label: 'run O' },
    CB: { unit: 'passOffense', label: 'pass O' },
    S: { unit: 'passOffense', label: 'pass O' },
  },
  playerEdgeWords: [[20, 'Big edge'], [8, 'Edge'], [-8, 'Even'], [-20, 'Tough']],
  playerFallbackWord: 'Very tough',
};

// ---------------------------------------------------------------------------------------------------------------
// Compare players side by side
// ---------------------------------------------------------------------------------------------------------------

/**
 * One box-score row: a season total from the game log, found by column title (GAME_LOG.columns[...].title; the first
 * of `titles` the player's log has), or a rate of two totals (`ratio`: num / den x scale).
 */
export interface CompareStat {
  label: string;
  titles?: string[];
  ratio?: { num: string; den: string; scale: number; decimals: number; suffix?: string };
  /** Show the per-game figure underneath. */
  perGame?: boolean;
  lowerIsBetter?: boolean;
  /** Never mark a best (e.g. games played). */
  noBest?: boolean;
}

export interface CompareConfig {
  /** Players compared at once (3 still fits a phone). */
  max: number;
  /**
   * Box score, in order. A section shows only when a picked player has a number in it, and a row only when a picked
   * player's number is not zero (two QBs: no receiving section).
   */
  boxScore: { section: string; rows: CompareStat[] }[];
  /** The other section headings. */
  sections: { production: string; advanced: string; contract: string; value: string };
}

export const COMPARE: CompareConfig = {
  max: 3,
  boxScore: [
    {
      section: 'Season',
      rows: [
        { label: 'Games', titles: ['Games'], noBest: true },
        { label: 'Fantasy points (PPR)', titles: ['Fantasy points (PPR scoring)'], perGame: true },
        { label: 'EPA', titles: ['Expected points added, passing plus rushing', 'Expected points added, rushing plus receiving'], perGame: true },
      ],
    },
    {
      section: 'Passing',
      rows: [
        { label: 'Completions', titles: ['Completions'] },
        { label: 'Attempts', titles: ['Pass attempts'] },
        { label: 'Completion %', ratio: { num: 'Completions', den: 'Pass attempts', scale: 100, decimals: 1, suffix: '%' } },
        { label: 'Passing yards', titles: ['Passing yards'], perGame: true },
        { label: 'Yards per attempt', ratio: { num: 'Passing yards', den: 'Pass attempts', scale: 1, decimals: 1 } },
        { label: 'Passing TDs', titles: ['Passing touchdowns'] },
        { label: 'Interceptions', titles: ['Interceptions thrown'], lowerIsBetter: true },
        { label: 'Sacks taken', titles: ['Sacks taken'], lowerIsBetter: true },
      ],
    },
    {
      section: 'Rushing',
      rows: [
        { label: 'Carries', titles: ['Carries'] },
        { label: 'Rushing yards', titles: ['Rushing yards'], perGame: true },
        { label: 'Yards per carry', ratio: { num: 'Rushing yards', den: 'Carries', scale: 1, decimals: 1 } },
        { label: 'Rushing TDs', titles: ['Rushing touchdowns'] },
      ],
    },
    {
      section: 'Receiving',
      rows: [
        { label: 'Targets', titles: ['Targets'] },
        { label: 'Receptions', titles: ['Receptions'] },
        { label: 'Catch %', ratio: { num: 'Receptions', den: 'Targets', scale: 100, decimals: 1, suffix: '%' } },
        { label: 'Receiving yards', titles: ['Receiving yards'], perGame: true },
        { label: 'Yards per catch', ratio: { num: 'Receiving yards', den: 'Receptions', scale: 1, decimals: 1 } },
        { label: 'Receiving TDs', titles: ['Receiving touchdowns'] },
      ],
    },
    {
      section: 'Defense',
      rows: [
        { label: 'Tackles', titles: ['Tackles, solo and assisted'], perGame: true },
        { label: 'Tackles for loss', titles: ['Tackles for loss'] },
        { label: 'Sacks', titles: ['Sacks'] },
        { label: 'QB hits', titles: ['Quarterback hits'] },
        { label: 'Interceptions', titles: ['Interceptions'] },
        { label: 'Passes defended', titles: ['Passes defended'] },
        { label: 'Forced fumbles', titles: ['Forced fumbles'] },
      ],
    },
  ],
  sections: { production: 'Production', advanced: 'Advanced (percentile at his position)', contract: 'Contract', value: 'Value' },
};

// ---------------------------------------------------------------------------------------------------------------
// Optional second ranking: a ratings source. OFF in this build.
// ---------------------------------------------------------------------------------------------------------------

export type RankingMode = 'production' | 'ratings' | 'composite';

export interface RatingsSourceConfig {
  /**
   * Off by default. When on, the refresh reads `file` (JSON: { "<gsis_id>": rating 0-100, ... }) and the page shows a
   * Production / Ratings / Composite toggle. Nothing else changes: every player already carries a `scores` map.
   */
  enabled: boolean;
  /** Short name shown on the toggle and in the footer credit. */
  label: string;
  /** Where the ratings come from and under what terms. */
  license: string;
  /**
   * Must be true to enable: only data we are allowed to republish on a public page. The refresh refuses to build
   * with a ratings source whose terms don't allow it (src/package/model/ratings.ts).
   */
  republishAllowed: boolean;
  /** Repo-relative path the refresh reads. */
  file: string;
  /** Composite = production x weight + ratings x (1 - weight). */
  compositeProductionWeight: number;
}

export const RATINGS_SOURCE: RatingsSourceConfig = {
  enabled: false,
  label: '',
  license: '',
  republishAllowed: false,
  file: 'data/ratings.json',
  compositeProductionWeight: 0.5,
};
