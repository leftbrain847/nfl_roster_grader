/**
 * The nflverse adapter's wording for the views (SourceLabels in src/package/contract.ts): where each table came
 * from, as the public page has always said it.
 */
import type { SourceLabels } from '../../package/contract.ts';
import { INJURY } from '../../package/model/config.ts';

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
  practiceNote: INJURY.practiceNote,
  seriesSuccess: "nflfastR's series_success",
  credits: [
    'Data from nflverse (nflverse-data releases): play-by-play and EPA from nflfastR, schedules, weekly rosters and player stats, trades and draft picks, NFL Next Gen Stats, Pro Football Reference advanced stats and snap counts, and contracts from OverTheCap. Thanks to the nflverse maintainers and their upstream sources. Not affiliated with the NFL or any team.',
    // Baldwin's chart (pickChart.ts, CC BY-NC 4.0): attribution required wherever its values are used.
    'Draft pick values: “NFL Draft Value Chart” by Ben Baldwin, Open Source Football (opensourcefootball.com/posts/2023-02-23-nfl-draft-value-chart), licensed CC BY-NC 4.0 (creativecommons.org/licenses/by-nc/4.0). Changed: its surplus (% of cap per rookie season) is converted to dollars at the 2026 cap over 4 seasons, an unknown slot is valued mid-round, and a future pick one round later per draft away.',
  ],
};
