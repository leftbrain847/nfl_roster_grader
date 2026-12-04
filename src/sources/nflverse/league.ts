/**
 * The NFL as a league structure for the package (src/package): the nflverse source supplies it with its data.
 * Order matters to nothing but display; the playoff sim draws its random numbers by team, not by division.
 */
import type { LeagueStructure } from '../../package/model/types.ts';

export const NFL_LEAGUE: LeagueStructure = {
  conferences: [
    {
      id: 'AFC',
      divisions: [
        { name: 'AFC East', teams: ['BUF', 'MIA', 'NE', 'NYJ'] },
        { name: 'AFC North', teams: ['BAL', 'CIN', 'CLE', 'PIT'] },
        { name: 'AFC South', teams: ['HOU', 'IND', 'JAX', 'TEN'] },
        { name: 'AFC West', teams: ['DEN', 'KC', 'LAC', 'LV'] },
      ],
    },
    {
      id: 'NFC',
      divisions: [
        { name: 'NFC East', teams: ['DAL', 'NYG', 'PHI', 'WAS'] },
        { name: 'NFC North', teams: ['CHI', 'DET', 'GB', 'MIN'] },
        { name: 'NFC South', teams: ['ATL', 'CAR', 'NO', 'TB'] },
        { name: 'NFC West', teams: ['ARI', 'LA', 'SEA', 'SF'] },
      ],
    },
  ],
  teams: { ARI: { name: 'Cardinals' }, ATL: { name: 'Falcons' }, BAL: { name: 'Ravens' }, BUF: { name: 'Bills' }, CAR: { name: 'Panthers' }, CHI: { name: 'Bears' }, CIN: { name: 'Bengals' }, CLE: { name: 'Browns' }, DAL: { name: 'Cowboys' }, DEN: { name: 'Broncos' }, DET: { name: 'Lions' }, GB: { name: 'Packers' }, HOU: { name: 'Texans' }, IND: { name: 'Colts' }, JAX: { name: 'Jaguars' }, KC: { name: 'Chiefs' }, LA: { name: 'Rams' }, LAC: { name: 'Chargers' }, LV: { name: 'Raiders' }, MIA: { name: 'Dolphins' }, MIN: { name: 'Vikings' }, NE: { name: 'Patriots' }, NO: { name: 'Saints' }, NYG: { name: 'Giants' }, NYJ: { name: 'Jets' }, PHI: { name: 'Eagles' }, PIT: { name: 'Steelers' }, SEA: { name: 'Seahawks' }, SF: { name: '49ers' }, TB: { name: 'Buccaneers' }, TEN: { name: 'Titans' }, WAS: { name: 'Commanders' } },
  playoffSpotsPerConference: 7,
  calendar: {
    payWeeks: 18,
    // the draft file has no dates: each season's draft's first day (a season not listed uses late April)
    draft: { firstDay: { 2025: '2025-04-24', 2026: '2026-04-23' }, fallbackMonthDay: '04-30', days: 3, picksPerRound: 32 },
  },
};
