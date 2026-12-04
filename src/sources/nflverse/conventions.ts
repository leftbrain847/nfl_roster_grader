/**
 * How nflverse spells things the package reads, and the NFL-fitted numbers: the adapter's side of the contract
 * (src/package/contract.ts). The pipeline (pipeline/extract.ts, refresh.ts) and the page use these; the package
 * never imports them.
 */
import type { LogKind } from '../../package/model/config.ts';

/** The weekly player stats file: each player's position_group -> which game log he gets, and each GAME_LOG column
 * (by title) -> the file's columns added together. A column missing here fails the refresh (test/package.test.ts). */
export const NFLVERSE_GAME_LOG: { groupKind: Record<string, LogKind>; columns: Record<LogKind, Record<string, string[]>> } = {
  groupKind: { QB: 'QB', RB: 'SKILL', WR: 'SKILL', TE: 'SKILL', DL: 'DEF', LB: 'DEF', DB: 'DEF' },
  columns: {
    QB: {
      'Completions': ['completions'],
      'Pass attempts': ['attempts'],
      'Passing yards': ['passing_yards'],
      'Passing touchdowns': ['passing_tds'],
      'Interceptions thrown': ['passing_interceptions'],
      'Sacks taken': ['sacks_suffered'],
      'Carries': ['carries'],
      'Rushing yards': ['rushing_yards'],
      'Rushing touchdowns': ['rushing_tds'],
      'Expected points added, passing plus rushing': ['passing_epa', 'rushing_epa'],
      'Fantasy points (PPR scoring)': ['fantasy_points_ppr'],
    },
    SKILL: {
      'Carries': ['carries'],
      'Rushing yards': ['rushing_yards'],
      'Rushing touchdowns': ['rushing_tds'],
      'Targets': ['targets'],
      'Receptions': ['receptions'],
      'Receiving yards': ['receiving_yards'],
      'Receiving touchdowns': ['receiving_tds'],
      'Expected points added, rushing plus receiving': ['rushing_epa', 'receiving_epa'],
      'Fantasy points (PPR scoring)': ['fantasy_points_ppr'],
    },
    DEF: {
      'Tackles, solo and assisted': ['def_tackles_solo', 'def_tackles_with_assist', 'def_tackle_assists'],
      'Tackles for loss': ['def_tackles_for_loss'],
      'Sacks': ['def_sacks'],
      'Quarterback hits': ['def_qb_hits'],
      'Interceptions': ['def_interceptions'],
      'Passes defended': ['def_pass_defended'],
      'Forced fumbles': ['def_fumbles_forced'],
    },
  },
};

/** ESPN's depth chart groups (pos_grp) shown, and their side (special teams are left out). ModelInputs.depthGroups. */
export const NFLVERSE_DEPTH_GROUPS: Record<string, 'offense' | 'defense'> = { '3WR 1TE': 'offense', 'Base 4-3 D': 'defense', 'Base 3-4 D': 'defense' };

/** The injuries file's practice_status spellings -> the contract's DNP / Limited / Full (others pass as written). */
export const NFLVERSE_PRACTICE: Record<string, string> = {
  'Did Not Participate In Practice': 'DNP', 'Limited Participation in Practice': 'Limited', 'Full Participation in Practice': 'Full',
};

/** Pro Football Reference team codes (draft file) -> the nflverse codes used everywhere else. */
export const PFR_TEAM_CODES: Record<string, string> = { GNB: 'GB', KAN: 'KC', LAR: 'LA', LVR: 'LV', NOR: 'NO', NWE: 'NE', SFO: 'SF', TAM: 'TB', SDG: 'LAC', STL: 'LA', OAK: 'LV' };

/** The personnel estimate's scales fitted on 2025 (all 32 teams, against FTN participation via nflverse; refit with
 * pipeline/validate-personnel.ts). ModelInputs.personnelFit. */
/** Seasons in a rookie deal: Baldwin's chart surplus is per season over it (BALDWIN_DRAFT_VALUE.seasons, the draft-value label). */
export const ROOKIE_DEAL_SEASONS = 4;

export const NFL_PERSONNEL_FIT = { heavyScale: 0.83, twoTeScale: 0.62, fittedOn: 2025 } as const;

/** FTN participation's credit and license, stored with the exact personnel tables (ModelInputs.participationCredit). */
export const FTN_CREDIT = 'FTN Data via nflverse (CC BY-SA 4.0)';

/** Where exact current personnel numbers are. Shown as text, without a scheme: the Play bundle check (platform)
 * forbids any "http(s)://" string in the client. */
export const PERSONNEL_EXACT_LINK = { label: 'SumerSports personnel tendencies', url: 'sumersports.com/teams/offensive/personnel-tendency' };

/** The injury rows in the contract's spelling (practice as DNP / Limited / Full); others pass as written. */
export function toContractInjuries<T extends { practice: string }>(rows: T[]): T[] {
  return rows.map((i) => ({ ...i, practice: NFLVERSE_PRACTICE[i.practice] ?? i.practice }));
}
