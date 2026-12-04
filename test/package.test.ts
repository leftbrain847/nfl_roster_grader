import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PACKAGE_VERSION, validateInputs } from '../src/package/index.ts';
import { FIELDS, REQUIRED_TABLES } from '../src/package/contract.ts';
import { NFL_LEAGUE, NFLVERSE_LABELS } from '../src/sources/nflverse/index.ts';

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
    inp.league = { conferences: [], teams: {}, playoffSpotsPerConference: 0, calendar: {} };
    inp.ngs = [];
    const problems = validateInputs(inp);
    expect(problems).toEqual(expect.arrayContaining([
      'games[0].week: expected number, got string',
      'league.conferences: expected a non-empty array',
      'league.playoffSpotsPerConference: expected a number >= 1',
      'league.calendar.payWeeks: expected a number >= 1',
      "unrecognised table 'ngs' (not in the contract; misnamed?)",
    ]));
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
    expect(NFLVERSE_LABELS.credits).toHaveLength(2);
  });
});
