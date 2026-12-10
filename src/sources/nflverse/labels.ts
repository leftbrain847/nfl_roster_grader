/**
 * The nflverse adapter's wording for the views (SourceLabels in src/package/contract.ts): where each table came
 * from, as the public page has always said it.
 */
import type { SourceLabels } from '../../package/contract.ts';
import { FTN_CREDIT, NFL_PERSONNEL_FIT as FIT, PERSONNEL_EXACT_LINK, ROOKIE_DEAL_SEASONS } from './conventions.ts';

export const NFLVERSE_LABELS: SourceLabels = {
  league: 'NFL',
  ruleOwner: 'an NFL',
  advancedStats: 'PFR',
  depthCharts: 'ESPN via nflverse',
  depthMethod: "ESPN's depth charts as nflverse snapshots them (about twice a day)",
  weeklyStats: 'the nflverse weekly player stats',
  gameLogs: 'the nflverse weekly stats',
  contracts: 'OverTheCap via nflverse',
  injuries: "the NFL's injury reports via nflverse",
  injuryFile: 'nflverse injuries',
  // nflverse's injuries file has ONE practice status per player per week (the latest report), not one per day; checked
  // Nov 15 2026 against 2026 weeks 1-10. The evening refreshes (Wed-Fri) pick up each day's update as nflverse
  // publishes it, but the page only ever has the latest one.
  practiceNote: 'Practice = the latest practice status on this week\'s report as nflverse has it (one per player per week, not one per day).',
  seriesSuccess: "nflfastR's series_success",
  draftValue: `its surplus on Ben Baldwin’s draft value chart (Open Source Football, CC BY-NC 4.0; see Credits) × today’s cap × ${ROOKIE_DEAL_SEASONS} rookie seasons`,
  personnel: {
    accuracy: `Typical error against FTN's exact ${FIT.fittedOn} numbers: a few points over a season, more for one game (see Method).`,
    method: `factors fitted on ${FIT.fittedOn}: heavy (2+ TE or 2+ RB) = ${FIT.heavyScale} × ((TE − 1) + (RB − 1)), 12 = ${FIT.twoTeScale} × (TE − 1), 11 = 1 − heavy − (WR − 3), each part clamped to 0-1. Against FTN's exact ${FIT.fittedOn} participation (fitted leaving each team out): over a season, mean error about 4 points for 11, 5-6 for 12 and 4 for heavy, rank correlation 0.85 / 0.71 / 0.90; for one game about 6 / 8 / 5 points. Exact current numbers: ${PERSONNEL_EXACT_LINK.url}. When FTN participation for a season is on nflverse, the exact shares and EPA per play by grouping are shown for it (${FTN_CREDIT}; tables derived from it are shared under the same license).`,
    link: PERSONNEL_EXACT_LINK,
    exactCredit: `Exact personnel: ${FTN_CREDIT}, creativecommons.org/licenses/by-sa/4.0. Changed: summed by team and grouping and joined to nflfastR EPA; those tables are shared under CC BY-SA 4.0.`,
  },
  credits: [
    'Data from nflverse (nflverse-data releases): play-by-play and EPA from nflfastR, schedules, weekly rosters and player stats, trades and draft picks, NFL Next Gen Stats, Pro Football Reference advanced stats and snap counts, and contracts from OverTheCap. Thanks to the nflverse maintainers and their upstream sources. Not affiliated with the NFL or any team.',
    // Baldwin's chart (pickChart.ts, CC BY-NC 4.0): attribution required wherever its values are used.
    'Draft pick values: “NFL Draft Value Chart” by Ben Baldwin, Open Source Football (opensourcefootball.com/posts/2023-02-23-nfl-draft-value-chart), licensed CC BY-NC 4.0 (creativecommons.org/licenses/by-nc/4.0). Changed: its surplus (% of cap per rookie season) is converted to dollars at the 2026 cap over 4 seasons, an unknown slot is valued mid-round, and a future pick one round later per draft away.',
  ],
};

/** The public page's title. */
export const NFLVERSE_TITLE = 'NFL Data';
