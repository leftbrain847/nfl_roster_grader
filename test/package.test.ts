import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PACKAGE_VERSION, validateInputs } from '../src/package/index.ts';
import { FIELDS, REQUIRED_TABLES } from '../src/package/contract.ts';
import { BALDWIN_DRAFT_VALUE, NFL_LEAGUE, NFLVERSE_DEPTH_GROUPS, NFLVERSE_GAME_LOG, NFLVERSE_LABELS } from '../src/sources/nflverse/index.ts';
import { GAME_LOG, type LogKind } from '../src/package/model/config.ts';

const PKG = resolve(__dirname, '../src/package');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(join(dir, d.name)) : [join(dir, d.name)]));
}
const sources = files(PKG).filter((f) => /\.(ts|css)$/.test(f));
const code = (f: string): string => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

/** Things the package must never do: reach the network, read the clock, roll dice, or touch page globals. */
const FORBIDDEN: [RegExp, string][] = [
  [/\bfetch\s*\(/, 'network (fetch)'],
  [/\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b/, 'network'],
  [/\bimport\s*\(/, 'dynamic import'],
  [/\bDate\.now\b|\bnew Date\(\s*\)|\bperformance\.now\b/, 'the clock'],
  [/\bMath\.random\b/, 'Math.random'],
  [/\bdocument\.|\bwindow\.|\bglobalThis\b|\blocation\.|\bhistory\.(push|replace)State\b|\blocalStorage\b|\bsessionStorage\b/, 'a page global'],
  [/\bprocess\.|\brequire\s*\(/, 'node'],
];

describe('the vendorable package (src/package/)', () => {
  it('has a version', () => {
    expect(PACKAGE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('imports nothing outside itself (no pipeline, no sources, no node, no packages)', () => {
    const bad: string[] = [];
    for (const f of sources) {
      const text = code(f);
      const specs = [...text.matchAll(/(?:^|[;\s])(?:import|export)\s[^'";]*?from\s*['"]([^'"]+)['"]|(?:^|[;\s])import\s*['"]([^'"]+)['"]|@import\s+(?:url\()?['"]?([^'")\s;]+)/g)]
        .map((m) => m[1] ?? m[2] ?? m[3] ?? '');
      for (const s of specs) {
        const inside = s.startsWith('.') && !relative(PKG, resolve(dirname(f), s)).startsWith('..');
        if (!inside) bad.push(`${relative(PKG, f)}: ${s}`);
      }
    }
    expect(sources.length).toBeGreaterThan(20);
    expect(bad).toEqual([]);
  });

  it('never touches the network, the clock, Math.random, node or page globals', () => {
    const bad: string[] = [];
    for (const f of sources.filter((x) => x.endsWith('.ts'))) {
      code(f).split('\n').forEach((line, i) => {
        for (const [re, what] of FORBIDDEN) if (re.test(line)) bad.push(`${relative(PKG, f)}:${i + 1} ${what}: ${line.trim().slice(0, 80)}`);
      });
    }
    expect(bad).toEqual([]);
  });

  it('styles only inside .nfl-data (every rule is scoped; keyframes are prefixed)', () => {
    const css = readFileSync(join(PKG, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const keyframes = [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]);
    const rules = css.replace(/@[a-z-]+[^{]*\{/g, '{');
    const selectors = [...rules.matchAll(/(?:^|[{}\s])([^{}]+)\{/g)].map((m) => (m[1] ?? '').trim())
      .filter((s) => s && !/^(from|to|\d+%)/.test(s));
    const unscoped = selectors.flatMap((s) => s.split(',').map((x) => x.trim())).filter((x) => !/(^|\s)\.nfl-data\b/.test(x));
    expect(selectors.length).toBeGreaterThan(150);
    expect(unscoped).toEqual([]);
    expect(keyframes.length).toBeGreaterThan(0);
    for (const k of keyframes) expect(k).toMatch(/^nfl-data-/);
  });

  it('sources live outside it: the CC BY-NC pick chart is not in the package', () => {
    expect(sources.map((f) => f.split(sep).pop())).not.toContain('pickChart.ts');
  });
});

/** A valid input with one row per table (values are arbitrary but well typed). */
function validInput(): Record<string, unknown> {
  const sample: Record<string, unknown> = { string: 'x', number: 1, boolean: false, array: [], object: {} };
  const row = (fields: Record<string, string>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(fields).filter(([, k]) => !k.endsWith('?')).map(([n, k]) => [n, sample[k]]));
  return { season: 2026, league: NFL_LEAGUE, ...Object.fromEntries(Object.entries(FIELDS).map(([t, f]) => [t, [row(f)]])) };
}

describe('the input contract', () => {
  it('a well-formed input passes', () => {
    expect(validateInputs(validInput())).toEqual([]);
  });

  it('names a missing table, a missing field and the likely misnamed key', () => {
    const inp = validInput();
    delete inp.snaps;
    const g = (inp.games as Record<string, unknown>[])[0] as Record<string, unknown>;
    g.game_day = g.gameday;
    delete g.gameday;
    const p = (inp.roster as Record<string, unknown>[])[0] as Record<string, unknown>;
    delete p.team;
    p.club = 'X';
    const problems = validateInputs(inp);
    expect(problems).toContain("missing table 'snaps'");
    expect(problems).toContain("games[0]: missing field 'gameday' (string) (unrecognised: 'game_day')");
    expect(problems).toContain("roster[0]: missing field 'team' (string) (unrecognised: 'club')");
    expect(problems.some((x) => x.includes('homeScore'))).toBe(false); // optional: null or absent is fine
  });

  it('checks types and the league structure', () => {
    const inp = validInput();
    ((inp.games as Record<string, unknown>[])[0] as Record<string, unknown>).week = '1';
    ((inp.teamGames as Record<string, unknown>[])[0] as Record<string, unknown>).passEpa = Number.NaN;
    inp.league = { conferences: [], teams: {}, playoffSpotsPerConference: 0, calendar: { payWeeks: 17.5 } };
    inp.ngs = [];
    const problems = validateInputs(inp);
    expect(problems).toEqual(expect.arrayContaining([
      'games[0].week: expected number, got string',
      'teamGames[0].passEpa: expected number, got a non-finite number',
      'league.conferences: expected a non-empty array',
      'league.playoffSpotsPerConference: expected a whole number >= 1',
      'league.calendar.payWeeks: expected a whole number >= 1',
      "league.calendar: missing field 'draft' (firstDay, fallbackMonthDay, days, picksPerRound)",
      "unrecognised table 'ngs' (not in the contract; misnamed?)",
    ]));
  });

  it('a team in two divisions, an empty division, and more playoff spots than teams are refused', () => {
    const inp = validInput();
    inp.league = {
      ...NFL_LEAGUE,
      conferences: [{ id: 'A', divisions: [{ name: 'A1', teams: ['X', 'Y'] }, { name: 'A2', teams: ['Y'] }, { name: 'A3', teams: [] }] }],
      playoffSpotsPerConference: 7,
    };
    expect(validateInputs(inp)).toEqual(expect.arrayContaining([
      "league.conferences[0].divisions[1]: team 'Y' is already in league.conferences[0].divisions[0]",
      "league.conferences[0].divisions[2]: 'teams' must be a non-empty array of team ids",
      'league.playoffSpotsPerConference: more than the 3 teams in a conference',
    ]));
  });

  it('checks inside nested arrays and keyed inputs', () => {
    const inp = validInput();
    const first = (t: string): Record<string, unknown> => (inp[t] as Record<string, unknown>[])[0] as Record<string, unknown>;
    first('playerWeeks').v = [1, 'x'];
    first('rosterHistory').h = [[1, 'AAA', 'ACT'], [2, 'AAA']];
    first('contracts').seasons = [{ year: 2026, base: null, cap: 4, cash: 1 }, { year: '2027' }];
    first('depthCharts').rows = [{ grp: 'O', pos: 'QB', slot: 1, rank: 1, id: 'a' }];
    inp.plays = { g1: [[1, 0.5]], g2: [[1, 'x']] };
    inp.participation = { g1: [[1, 'AAA']] };
    inp.personnelCounts = { AAA: { 1: { 11: 'many' } } };
    inp.ratings = { a: 'great' };
    inp.depthGroups = { O: 'offence' };
    inp.personnelFit = { heavyScale: 1 };
    expect([...validateInputs(inp)].sort()).toEqual([
      'playerWeeks[0].v[1]: expected a finite number',
      'contracts[0].seasons[1]: expected { year, base, cap, cash } (numbers; base, cap, cash may be null)',
      'rosterHistory[0].h[1]: expected [week, team, status]',
      'depthCharts[0].rows[0]: expected a DepthRow { grp, pos, slot, rank, id, name }',
      'plays.g2: expected game -> [play_id, EPA][]',
      'participation.g1: expected game -> [play_id, offense, grouping][]',
      'personnelCounts.AAA: expected team -> week -> grouping -> plays',
      'ratings.a: expected player id -> 0-100',
      "depthGroups.O: expected group -> 'offense' | 'defense'",
      'personnelFit: expected { heavyScale, twoTeScale } (numbers)',
    ].sort());
  });

  it('every required table is in FIELDS', () => {
    for (const t of REQUIRED_TABLES) expect(FIELDS[t]).toBeDefined();
  });
});

describe('the nflverse adapter', () => {
  it('supplies the NFL: 2 conferences (AFC first), 8 divisions of 4, 32 named teams, 7 playoff spots, 18 pay weeks', () => {
    expect(NFL_LEAGUE.conferences.map((c) => c.id)).toEqual(['AFC', 'NFC']);
    const teams = NFL_LEAGUE.conferences.flatMap((c) => c.divisions.flatMap((d) => d.teams));
    expect(teams).toHaveLength(32);
    expect(new Set(teams).size).toBe(32);
    for (const t of teams) expect(NFL_LEAGUE.teams[t]?.name).toBeTruthy();
    expect(NFL_LEAGUE.playoffSpotsPerConference).toBe(7);
    expect(NFL_LEAGUE.calendar.payWeeks).toBe(18);
  });

  it('labels every SourceLabels field, credits included', () => {
    for (const [k, v] of Object.entries(NFLVERSE_LABELS)) expect(v, k).toBeTruthy();
    for (const [k, v] of Object.entries(NFLVERSE_LABELS.personnel)) expect(v, k).toBeTruthy();
    expect(NFLVERSE_LABELS.credits).toHaveLength(2);
  });

  it('spells every game log column, and its draft calendar and pick table are well formed', () => {
    for (const [kind, cols] of Object.entries(GAME_LOG.columns) as [LogKind, { title: string }[]][]) {
      for (const c of cols) expect(NFLVERSE_GAME_LOG.columns[kind][c.title], `${kind} ${c.title}`).toBeTruthy();
    }
    const inp = { ...validInput(), draftValue: BALDWIN_DRAFT_VALUE, depthGroups: NFLVERSE_DEPTH_GROUPS };
    expect(validateInputs(inp)).toEqual([]);
  });
});
