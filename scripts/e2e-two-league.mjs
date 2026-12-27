// The two-league test world through the real UI at phone widths, beside a real career that must not change.
// Needs `npm run build` first. Screenshots go to test-output/two-league, or to $SHOTS_DIR.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer, preview } from 'vite';

const server = await preview({ preview: { port: 4174, strictPort: true } });
const url = 'http://localhost:4174/';
const out = process.env.SHOTS_DIR ?? 'test-output/two-league';
mkdirSync(out, { recursive: true });
// The simulation's own team selection, so the script can follow a player who will be on the pitch.
const sim = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' });
const { autoLineup } = await sim.ssrLoadModule('/src/sim/squad.ts');
const browser = await chromium.launch();
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };

async function run(width, height, wholeSeason) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'allow' });
  // Repeatable worlds: each request for a new seed takes the next number, from a fixed start per width.
  await context.addInitScript((base) => {
    crypto.getRandomValues = (a) => {
      const n = Number(localStorage.getItem('e2e-seeds') ?? 0);
      localStorage.setItem('e2e-seeds', String(n + 1));
      a[0] = (base + n) * 2;
      return a;
    };
  }, width);
  const page = await context.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => failures.push(`${width}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') failures.push(`${width}: console ${m.text()}`); });
  const tag = `${width}`;
  const note = (what) => console.log(`${tag}: ${what}`);
  const layout = async (name) => {
    const bad = await page.evaluate(() => {
      const main = document.querySelector('.screen');
      return {
        overflow: main.scrollWidth > main.clientWidth || document.documentElement.scrollWidth > window.innerWidth,
        clipped: [...main.querySelectorAll('button, .col, dd, h1, h2, b, small, td')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => `${e.tagName}:${e.textContent.slice(0, 30)}`),
        small: [...document.querySelectorAll('button, select, input[type=file]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 44 || r.width < 44) && !e.closest('.section-head'); }).map((e) => e.textContent.slice(0, 20)),
      };
    });
    check(!bad.overflow, `${tag} ${name}: horizontal overflow`);
    check(!bad.clipped.length, `${tag} ${name}: clipped ${bad.clipped.slice(0, 4).join(' | ')}`);
    check(!bad.small.length, `${tag} ${name}: targets under 44px ${bad.small.slice(0, 4).join(' | ')}`);
    await page.screenshot({ path: `${out}/${tag}-${name}.png` });
  };
  const tab = (name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
  const button = (name) => page.getByRole('button', { name }).first();
  const screen = page.locator('.screen');
  const records = (db) => page.evaluate((name) => new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const store = req.result.transaction('career').objectStore('career');
      const current = store.get('current'), backup = store.get('backup');
      store.transaction.oncomplete = () => { req.result.close(); resolve({ current: current.result, backup: backup.result }); };
    };
  }), db);
  const real = () => records('football-annual');
  const saved = async () => JSON.parse((await records('football-annual-two-league')).current);
  const loaded = async () => { await page.locator('.clubbar').waitFor(); await page.waitForTimeout(300); };
  const reload = async () => { await page.reload(); await loaded(); };
  /** Answer whatever holds the calendar, then either wait for a report or play. */
  const step = async (waiting) => {
    await tab('Home');
    const paused = page.locator('.screen .card.urgent[role="status"]');
    for (let i = 0; i < 12 && await paused.count(); i++) {
      await page.waitForTimeout(520);
      const interview = page.locator('.screen .card.urgent', { hasText: 'then staff handle it' });
      if (await interview.count()) await interview.first().getByRole('button').first().click();
      else await button('Decline all offers').click();
    }
    await page.waitForTimeout(520);
    const wait = page.getByRole('button', { name: 'Wait for scout report first' });
    if (waiting && await wait.count()) await wait.click();
    else await button(/^(Play match|Finish season|Let \d+ leave)/i).click();
    await page.waitForTimeout(100);
  };
  const awaitReport = async (id) => {
    for (let i = 0; i < 6 && (await saved()).assignments.some((a) => a.personId === id); i++) await step(true);
    check(!(await saved()).assignments.some((a) => a.personId === id), `${tag}: the report never came back`);
  };
  const openSettings = async () => { await tab('Club'); await button('Settings').click(); };
  const openIberia = async () => {
    await tab('Home');
    await button('Full table').click();
    await page.getByRole('tab', { name: 'Liga Ibérica' }).click();
  };
  const playerRow = (p) => page.locator('.screen .row:has(.portrait)', { hasText: `${p.first[0]}. ${p.last}` }).first();
  const importFile = async (text) => {
    await openSettings();
    await page.locator('input[type=file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    const alert = page.locator('.screen [role="alert"]');
    await alert.waitFor();
    await alert.scrollIntoViewIfNeeded();
    return alert.textContent();
  };

  // A real career with both a current save and a backup, and no trace of a second league.
  await page.goto(url);
  await loaded();
  // The first Play may stop on an offer for one of your players.
  for (let i = 0; i < 4 && !await page.getByRole('heading', { name: 'Full time' }).count(); i++) await step(false);
  await page.getByRole('heading', { name: 'Full time' }).waitFor();
  await tab('Home');
  await button('Full table').click();
  check(await page.getByRole('tab').count() === 0, `${tag}: an ordinary table shows a competition selector`);
  await layout('real-table');
  await page.waitForTimeout(300);
  const before = await real();
  check(!!before.current && !!before.backup, `${tag}: real career lacks current or backup`);

  await openSettings();
  await button('Open two-league test world').scrollIntoViewIfNeeded();
  await layout('settings-real');
  await button('Open two-league test world').click();
  await page.waitForURL(/fixture=two-league/);
  await loaded();
  check((await page.locator('.clubbar').textContent()).includes('TEST FIXTURE'), `${tag}: no TEST FIXTURE label`);
  await layout('test-home');

  await openIberia();
  await layout('iberia-table');
  const link = page.locator('.screen .club-link').first();
  // Keyboard focus must be visible on the new club links.
  await link.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  check(await link.evaluate((e) => e === document.activeElement && getComputedStyle(e).outlineStyle !== 'none'), `${tag}: club link has no visible focus`);
  const start = await saved();
  const clubName = (await link.getAttribute('aria-label')).split(':')[0];
  let club = Object.values(start.clubs).find((c) => c.name === clubName);
  // The script may read the save to pick a likely starter. The screen may not show why.
  const target = autoLineup(start, club.id).map((id) => start.people[id]).find((p) => p && p.role !== 'GK');
  await link.click();
  await page.getByRole('heading', { name: club.name }).waitFor();
  await layout('club-view');
  const listed = await screen.textContent();
  check(!/OVR|Potential|Est\.|£/.test(listed), `${tag}: club view shows ability or money`);
  await page.getByLabel('Sort players by').selectOption('minutes');
  await playerRow(target).scrollIntoViewIfNeeded();
  const scrolled = await screen.evaluate((e) => e.scrollTop);
  await playerRow(target).click();
  await page.getByRole('heading', { name: 'Scout report' }).waitFor();
  await button('Back').click();
  await page.getByRole('heading', { name: club.name }).waitFor();
  check(await screen.evaluate((e) => e.scrollTop) === scrolled && await page.getByLabel('Sort players by').inputValue() === 'minutes', `${tag}: Back lost the sort or scroll position`);
  await playerRow(target).click();

  const noBuying = async (when, overview = true) => {
    const text = await screen.textContent();
    if (overview) check(text.includes('Signing abroad is not available'), `${tag} ${when}: no plain statement about signing abroad`);
    check(!/Likely price|Trial fee|\/wk|wage|Offer|Sign to|Agree |Contract to/i.test(text), `${tag} ${when}: price, wage or signing shown abroad`);
    if (!overview) check(!text.includes('£'), `${tag} ${when}: an amount of money shown against a player abroad`);
    check((await screen.locator('.verdict', { hasText: /^Sign$/ }).count()) === 0, `${tag} ${when}: Sign verdict abroad`);
  };
  await noBuying('before scouting');
  check(!(await saved()).dossiers[target.id], `${tag}: opening a player created a file`);
  check((await screen.locator('.stats dd').allTextContents()).every((t) => t === '—'), `${tag}: unscouted player shows figures`);
  check(await screen.locator('.attr').count() === 0, `${tag}: unscouted player shows attributes`);
  await layout('player-unscouted');
  await button(/^Scout ·/).click();
  const booked = (await saved()).assignments.find((a) => a.personId === target.id);
  check(!!booked, `${tag}: scout not booked`);
  check((await screen.textContent()).includes(`${booked.due - booked.start} days`) || (await screen.textContent()).includes('already watching') || (await screen.textContent()).includes('Both scouts'), `${tag}: quoted trip length differs from the booked one`);
  await awaitReport(target.id);

  const openTarget = async () => {
    await openIberia();
    await page.locator('.screen .club-link', { hasText: club.short }).click();
    await playerRow(target).click();
  };
  await openTarget();
  await noBuying('after the report');
  const first = (await saved()).dossiers[target.id];
  check(first.observations.length >= 2, `${tag}: report not filed`);
  check((await screen.locator('.stats dd').first().textContent()) === `~${first.estimate.current}`, `${tag}: shown estimate is not the scout's`);
  await layout('player-scouted');
  await reload();
  check(page.url().includes('fixture=two-league'), `${tag}: reload left the test world`);
  await openTarget();
  check((await screen.locator('.stats dd').first().textContent()) === `~${first.estimate.current}`, `${tag}: report lost on reload`);

  for (let i = 0; i < 5 && !(await saved()).fixtures.some((f) => f.result); i++) await step(false);
  const played = await saved();
  // A computer club may have bought him before the first match: follow him to where he is now.
  club = played.clubs[played.people[target.id].clubId];
  const game = played.fixtures.find((f) => f.result && (f.home === club.id || f.away === club.id));
  const line = game?.result.players.find((m) => m.personId === target.id);
  check(!!line && line.minutes > 0, `${tag}: chosen player did not play; no match to show`);
  const opponent = played.clubs[game.home === club.id ? game.away : game.home].short;
  await openIberia();
  await layout('iberia-table-played');
  await page.locator('.screen .club-link', { hasText: club.short }).click();
  const result = page.locator('.screen .row', { hasText: 'match report' }).first();
  check((await result.textContent()).includes(`${played.clubs[game.home].short} ${game.result.home.goals}–${game.result.away.goals} ${played.clubs[game.away].short}`), `${tag}: club view result differs from the save`);
  await layout('club-view-played');
  await result.click();
  await page.getByRole('heading', { name: 'Full time' }).waitFor();
  check((await screen.textContent()).includes('Liga Ibérica') && await screen.getByRole('button', { name: 'Continue' }).count() === 0, `${tag}: foreign report should name its league and offer Back`);
  await screen.locator('.sticky').getByRole('button', { name: 'Back' }).scrollIntoViewIfNeeded();
  await layout('foreign-match');
  await screen.locator('.sticky').getByRole('button', { name: 'Back' }).click();
  await page.getByRole('heading', { name: club.name }).waitFor();
  await playerRow(target).click();
  await page.getByRole('tab', { name: 'Career' }).click();
  const five = page.locator('.screen section', { has: page.getByRole('heading', { name: 'Last five appearances' }) });
  const shown = await five.locator('.row:not(.head)').first().textContent();
  check(shown.includes(opponent) && (await five.locator('.row:not(.head)').first().locator('.col').allTextContents()).join() === `${line.minutes},${line.goals}`, `${tag}: last appearances do not match the fixture (${shown})`);
  await layout('last-appearances');
  await page.getByRole('tab', { name: 'Overview' }).click();
  await button(/^Scout again/).click();
  await awaitReport(target.id);
  const obs = (await saved()).dossiers[target.id].observations.at(-1);
  check(obs.source && obs.minutes === line.minutes && obs.note.startsWith('League match'), `${tag}: second report has no match evidence (${obs.note})`);
  await reload();
  await openTarget();
  await page.getByRole('tab', { name: 'Career' }).click();
  check((await screen.textContent()).includes(`${line.minutes} minutes seen`), `${tag}: match evidence lost on reload`);
  await noBuying('career tab', false);
  await five.scrollIntoViewIfNeeded();
  await layout('evidence');
  await tab('Scout');
  await page.getByRole('tab', { name: 'League' }).click();
  const abroadRows = await page.locator('.screen .row:has(.portrait)', { hasText: club.short }).count();
  check(abroadRows === 1, `${tag}: Scout league list should hold only the scouted foreign player, found ${abroadRows}`);

  if (wholeSeason) {
    for (let i = 0; i < 30 && (await saved()).season === 0; i++) await step(false);
    check((await saved()).season === 1, `${tag}: season did not finish`);
    await openIberia();
    check((await screen.textContent()).includes('Champions:'), `${tag}: no past champion`);
    await layout('iberia-history');
    const vote = button(/award vote/);
    if (await vote.count()) {
      await vote.click();
      check((await page.locator('.header').textContent()).includes('Liga Ibérica'), `${tag}: foreign award not named`);
      await layout('foreign-award');
    } else note('no foreign award to open');
    await tab('Home');
    check(await page.getByRole('button', { name: /of the season/ }).count() <= 2, `${tag}: foreign awards listed on Home`);
    await tab('Club');
    await page.getByRole('tab', { name: 'History' }).click();
    check(await page.getByRole('button', { name: /award vote/ }).count() <= 2, `${tag}: foreign awards listed in club history`);
    await tab('Home');
    await button('Social feed').click();
    await layout('feed');
  }

  // Each world refuses the other's file.
  const testSave = (await records('football-annual-two-league')).current;
  const ordinary = await importFile(before.current);
  check(ordinary.includes('not a two-league test world'), `${tag}: ordinary file not refused in the test world: ${ordinary}`);
  check((await records('football-annual-two-league')).current === testSave, `${tag}: refused import changed the test world`);
  await layout('import-refused-test');
  check(await page.getByRole('button', { name: 'New career' }).count() === 0, `${tag}: New career offered inside the test world`);
  await button('New test world').scrollIntoViewIfNeeded();
  await button('New test world').click();
  await loaded();
  const fresh = await saved();
  check(fresh.seed !== start.seed && fresh.season === 0 && !fresh.fixtures.some((f) => f.result), `${tag}: no new test world started`);
  await reload();
  check((await saved()).seed === fresh.seed, `${tag}: new test world lost on reload`);

  await openSettings();
  await layout('settings-test');
  await button('Return to my career').click();
  await page.waitForURL((u) => !u.search);
  await loaded();
  let now = await real();
  check(now.current === before.current && now.backup === before.backup, `${tag}: the real career changed`);
  check(!(await page.locator('.clubbar').textContent()).includes('TEST FIXTURE'), `${tag}: fixture label on the real career`);
  const refused = await importFile(testSave);
  check(refused.includes('opens only inside the test world'), `${tag}: test file not refused: ${refused}`);
  await layout('import-refused-real');
  await reload();
  now = await real();
  check(now.current === before.current && now.backup === before.backup, `${tag}: the real career changed after refusing an import`);
  await context.close();
}

try {
  await run(375, 812, false);
  await run(430, 932, true);
} catch (e) {
  failures.push(e.stack);
}
await browser.close();
await sim.close();
server.httpServer.close();
console.log(failures.length ? `FAIL\n${failures.join('\n')}` : 'PASS: two-league test world at 375x812 and 430x932 (full season at 430); real career byte-identical');
process.exit(failures.length ? 1 : 0);
