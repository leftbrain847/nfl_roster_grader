/**
 * The nflverse adapter's pieces that aren't tables: the NFL's league structure, its wording, and the draft value
 * table (Baldwin's chart, CC BY-NC 4.0: it lives here, outside the vendorable package, and is passed in as an input).
 * The tables themselves are built by pipeline/ (refresh.ts) from the nflverse-data releases.
 */
import type { DraftValueTable } from '../../package/contract.ts';
import { PICK_SURPLUS_PCT_OF_CAP } from './pickChart.ts';

export { NFL_LEAGUE } from './league.ts';
export { NFLVERSE_LABELS } from './labels.ts';

/** Baldwin's draft value chart as the package's optional draft-value input. The label reads "Baldwin chart surplus ...". */
export const BALDWIN_DRAFT_VALUE: DraftValueTable = { label: 'Baldwin chart', pctOfCap: PICK_SURPLUS_PCT_OF_CAP };
