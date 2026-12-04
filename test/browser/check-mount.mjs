/**
 * Mount check: mountNflData in a real browser. Builds test/browser/ (the harness page), serves it on localhost and,
 * with Playwright's Chromium, checks for the sample data and the fictional league:
 *   - it mounts (root gets .nfl-data and the views),
 *   - each route opens its sheet (team-, player-, compare-),
 *   - Escape closes the top sheet when the event comes from inside the views or the page body, and is left alone
 *     when focus is in the host's own field outside root,
 *   - the teardown empties root, drops the class and removes the keydown listener it added.
 * Also: the fictional league's page says nothing about the NFL or its data sources.
 *
 * No new dependency: Playwright is used if it can be found (the project's node_modules, then the global install);
 * otherwise the check says so and exits 0, or 1 with MOUNT_CHECK_REQUIRED=1.
 *   npm run check:mount
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { extname, join, normalize, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const OUT = join(ROOT, 'dist/mount-check');
const LEAKS = ['NFL', 'nflverse', 'nflfastR', 'FTN', 'PFR', 'Baldwin', 'Next Gen'];

function findPlaywright() {
  const places = [ROOT];
  try { places.push(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()); } catch { /* no global npm */ }
  for (const at of places) {
    try { return createRequire(join(at, 'noop.js'))('playwright'); } catch { /* try the next */ }
  }
  return null;
}

const pw = findPlaywright();
if (!pw) {
  const msg = 'mount check: Playwright not found (not a dependency of this repo); skipped';
  if (process.env.MOUNT_CHECK_REQUIRED === '1') { console.error(msg); process.exit(1); }
  console.log(msg);
  process.exit(0);
}

execFileSync('npx', ['vite', 'build', '-c', 'test/browser/vite.config.ts'], { cwd: ROOT, stdio: 'inherit' });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  const path = normalize(join(OUT, decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/\/$/, '/index.html')));
  if (!path.startsWith(OUT)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`;

const failures = [];
const check = (ok, what) => { console.log(`${ok ? '  ok ' : '  FAIL'} ${what}`); if (!ok) failures.push(what); };

const browser = await pw.chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  await page.waitForFunction(() => 'harness' in window);

  const sheet = () => page.evaluate(() => [...document.querySelectorAll('#app [role="dialog"]')].filter((d) => d.getAttribute('aria-hidden') !== 'true').map((d) => d.getAttribute('aria-label')));
  const mount = (which, route) => page.evaluate(([w, r]) => { window.harness.routes.length = 0; window.harness.mount(w, r); }, [which, route]);

  for (const which of ['sample', 'fictional']) {
    console.log(`${which}:`);
    const { team, players: [pa, pb] } = await page.evaluate((w) => window.harness.ids(w), which);
    const before = await page.evaluate(() => window.harness.keyListeners());
    await mount(which, '');
    check(await page.evaluate(() => document.getElementById('app').classList.contains('nfl-data') && document.getElementById('app').childElementCount > 0), 'mounts: root has .nfl-data and the views');
    const mounted = await page.evaluate(() => window.harness.keyListeners());
    check(mounted === before + 1, `one keydown listener per mount (${before} -> ${mounted})`);

    // a team route
    const tr = `team-${team.toLowerCase()}`;
    await mount(which, tr);
    const ts = await sheet();
    check(ts.length === 1 && / roster grade$/.test(ts[0] ?? ''), `route ${tr} opens the team sheet (${ts.join(' | ')})`);
    // Escape from the host's own field outside root: left alone
    await page.focus('#host-field');
    await page.keyboard.press('Escape');
    check((await sheet()).length === 1, 'Escape with focus outside root leaves the sheet open');
    // Escape from the page body (nothing focused): closes it
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.keyboard.press('Escape');
    check((await sheet()).length === 0, 'Escape from the page body closes the sheet');
    check((await page.evaluate(() => window.harness.routes)).at(-1) === '', "closing reports the front page route ('')");

    // a player route, closed by Escape from inside root
    await mount(which, `player-${pa}`);
    const ps = await sheet();
    check(ps.length === 1 && / game log and contract$/.test(ps[0] ?? ''), `route player-${pa} opens the player sheet (${ps.join(' | ')})`);
    await page.locator('#app .player-sheet button').first().focus();
    await page.keyboard.press('Escape');
    check((await sheet()).length === 0, 'Escape with focus inside root closes the player sheet');

    // a compare route
    await mount(which, `compare-${pa},${pb}`);
    const cs = await sheet();
    check(cs.length === 1 && cs[0] === 'Compare players', `route compare-${pa},${pb} opens the comparison (${cs.join(' | ')})`);

    // every tab's text: the fictional page never names the NFL or its sources (the sample's does, so the check bites)
    {
      await mount(which, '');
      const tabs = await page.locator('#app [data-view]').count();
      let text = '';
      for (let i = 0; i < tabs; i++) {
        await page.locator('#app [data-view]').nth(i).click();
        text += await page.evaluate(() => document.getElementById('app').innerText);
        // and each sub-view chip on that tab (e.g. Games / Players)
        // (a chip can redraw the tab with a different set, so count again each time)
        for (let j = 0; j < await page.locator('#app [data-sub]').count(); j++) {
          await page.locator('#app [data-sub]').nth(j).click();
          text += await page.evaluate(() => document.getElementById('app').innerText);
        }
      }
      const leaked = LEAKS.filter((w) => text.includes(w));
      if (which === 'fictional') check(tabs > 0 && leaked.length === 0, `its ${tabs} tabs never name the NFL or its sources${leaked.length ? ` (found: ${leaked.join(', ')})` : ''}`);
      else check(leaked.length > 0, `its ${tabs} tabs do name its sources (${leaked.join(', ')}): the word check works`);
    }

    // teardown
    const withMount = await page.evaluate(() => window.harness.keyListeners());
    await page.evaluate(() => window.harness.teardown());
    const after = await page.evaluate(() => {
      const app = document.getElementById('app');
      return { children: app.childNodes.length, cls: app.classList.contains('nfl-data'), listeners: window.harness.keyListeners() };
    });
    check(after.children === 0, 'teardown empties root');
    check(!after.cls, 'teardown removes .nfl-data');
    check(after.listeners === withMount - 1, `teardown removes its keydown listener (${withMount} -> ${after.listeners})`);
    // after teardown Escape does nothing and throws nothing
    await page.keyboard.press('Escape');
  }
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
} finally {
  await browser.close();
  server.close();
}

if (failures.length) { console.error(`mount check: ${failures.length} failed`); process.exit(1); }
console.log('mount check: all passed');
