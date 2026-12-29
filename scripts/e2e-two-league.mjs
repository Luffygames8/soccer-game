// The two-league test world through the real UI at phone widths, beside a real career that must not change.
// Needs `npm run build` first. Screenshots go to test-output/two-league, or to $SHOTS_DIR.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer, preview } from 'vite';
import { patient } from './patient.mjs';

// 4174 belongs to the phone check.
const port = Number(process.env.E2E_PORT ?? 4177);
const server = await preview({ preview: { port, strictPort: true } });
const url = `http://localhost:${port}/`;
const out = process.env.SHOTS_DIR ?? 'test-output/two-league';
mkdirSync(out, { recursive: true });
// The simulation's own team selection, so the script can follow a player who will be on the pitch.
const sim = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' });
const { autoLineup } = await sim.ssrLoadModule('/src/sim/squad.ts');
// Used only to choose who the script buys and what it types. The screens are never told.
const { dispatch } = await sim.ssrLoadModule('/src/sim/commands.ts');
const market = await sim.ssrLoadModule('/src/sim/market.ts');
const { ovr } = await sim.ssrLoadModule('/src/sim/ratings.ts');
const exact = (pence) => `£${(pence / 100).toLocaleString('en-GB')}`;
// A queued signing who has already played for his club leaves a record there to look for afterwards.
const played = (s, p) => Number(p.seasons.some((l) => l.season === s.season && l.apps > 0));
/** The best foreign senior for whom a fee and wage end the way asked: bought, agreed for later, or wage refused. */
function choose(s, end, skip = []) {
  const found = Object.values(s.people).filter((p) => p.league && p.squad === 'senior' && p.role !== 'GK' && p.injuredUntil <= s.day && !skip.includes(p.id))
    .sort((a, b) => (end === 'later' ? played(s, b) - played(s, a) : 0) || ovr(b) - ovr(a) || a.id.localeCompare(b.id));
  for (const p of found) {
    const fee = Math.ceil(market.sellerFloor(s, p) / 1e7) * 1e7;
    const wage = end === 'refused' ? 10_000 : market.bidWage(s, p);
    const out = dispatch(s, { type: 'bid', personId: p.id, fee, wage }, s.rev);
    const bid = out.state.bids.at(-1);
    if (out.error || bid?.personId !== p.id) continue;
    if (end === 'refused' ? out.state.cooldowns[`wage:${p.id}`] !== undefined : bid.status === (end === 'now' ? 'completed' : 'agreed')) return { p, fee, wage, club: s.clubs[p.clubId] };
  }
  throw new Error(`no foreign senior can be ${end}`);
}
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
  const page = patient(await context.newPage());
  let asked = '';
  page.on('dialog', (d) => { asked = d.message(); void d.accept(); });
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
      if (await interview.count()) await interview.first().locator('.options button').first().click();
      else await button('Decline all offers').click();
    }
    await page.waitForTimeout(520);
    // A team picked by hand can stop being fieldable: do what Home asks.
    const fix = page.getByRole('button', { name: 'Fix lineup' });
    if (await fix.count()) {
      await fix.click();
      await button('Auto-select best XI').click();
      await tab('Home');
    }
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
  await tab('Academy');
  await page.getByRole('tab', { name: 'Competition' }).click();
  check(await page.locator('.screen table.data tbody tr').count() === (await saved()).fixtureClubs.length, `${tag}: academy table is not the manager's league alone`);
  await layout('academy-competition');
  await page.getByRole('tab', { name: 'Prospects' }).click();
  await tab('Home');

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

  const feeBox = page.getByLabel('Fee (£m)'), wageBox = page.getByLabel('Weekly wage (£ per week)');
  /** A foreign senior has the ordinary offer form, with nothing filled in. */
  const canOffer = async (when) => {
    check(!/Cannot be signed|not available/.test(await screen.textContent()), `${tag} ${when}: senior shown as unavailable`);
    check(await feeBox.inputValue() === '' && await wageBox.inputValue() === '', `${tag} ${when}: offer is not blank`);
    check(await button('Make offer').isDisabled(), `${tag} ${when}: blank offer can be sent`);
  };
  await canOffer('before scouting');
  check(!(await saved()).dossiers[target.id], `${tag}: opening a player created a file`);
  check((await screen.locator('.stats').first().locator('dd').allTextContents()).every((t) => t === '—'), `${tag}: unscouted player shows figures`);
  check((await screen.locator('.stats').nth(1).locator('dd').first().textContent()) === 'Scout for an estimate', `${tag}: unscouted player has a price`);
  check(await screen.locator('.verdict').count() === 0, `${tag}: verdict before scouting`);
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
  await canOffer('after the report');
  check(await screen.locator('.verdict').count() === 1, `${tag}: no verdict after the report`);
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
  const career = await screen.textContent();
  check(!career.includes('£') && career.includes('Liga Ibérica'), `${tag}: career tab shows money, or no league against the season`);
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
    check(await page.getByRole('button', { name: /of the season.*see the vote/ }).count() <= 2, `${tag}: foreign awards listed on Home`);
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

  const openPlayer = async (club, p) => {
    await openIberia();
    await page.locator('.screen .club-link', { hasText: club.short }).click();
    await playerRow(p).click();
    await page.getByRole('heading', { name: 'Scout report' }).waitFor();
  };
  const offerFor = async ({ fee, wage }) => {
    await feeBox.fill(String(fee / 1e8));
    await wageBox.fill(String(wage / 100));
    asked = '';
    await page.getByRole('button', { name: /^Offer £/ }).click();
    check(asked.includes(`${exact(fee)} fee`) && asked.includes(`${exact(wage)} a week`), `${tag}: confirm dialog does not repeat the terms (${asked})`);
  };
  const shownName = (p) => `${p.first[0]}. ${p.last}`;
  /** He is ours: say so if he must be picked, pick him on Squad, play, and find the debut on the match page. */
  const debut = async (p, label) => {
    await tab('Home');
    check((await screen.textContent()).includes(`Signed: ${p.first} ${p.last}`), `${tag} ${label}: Home does not say he signed`);
    check((await saved()).inbox.some((m) => m.title === `${p.first} ${p.last}: deal completed`), `${tag} ${label}: no inbox note`);
    await layout(`${label}-home-signed`);
    await tab('Squad');
    check(await playerRow(p).count() === 1, `${tag} ${label}: not in the squad`);
    const manual = !(await saved()).delegation.lineup;
    if (manual && !(await saved()).lineup.includes(p.id)) {
      await playerRow(p).click();
      check((await screen.textContent()).includes('Not in your lineup'), `${tag} ${label}: not told to pick him`);
      await layout(`${label}-must-pick`);
      await button('Open Squad').click();
      const slots = page.locator('.screen > div:has(> .row)');
      for (let i = 0; i < 11 && !(await saved()).lineup.includes(p.id); i++) {
        await slots.nth(i).locator('> .row').click();
        const option = page.locator('.sheet .row', { hasText: shownName(p) });
        if (await option.count()) await option.click();
        else await slots.nth(i).locator('> .row').click();
      }
      check((await saved()).lineup.includes(p.id), `${tag} ${label}: could not be picked on Squad`);
    }
    await layout(`${label}-squad`);
    const played = () => saved().then((s) => s.fixtures.find((f) => f.result?.players.some((m) => m.personId === p.id && m.minutes > 0 && m.clubId === s.userClub)));
    for (let i = 0; i < 8 && !await played(); i++) await step(false);
    const first = await played();
    check(!!first, `${tag} ${label}: never appeared for us`);
    if (!first) return;
    await tab('Home');
    await button(/^Last match:/).click();
    await page.getByRole('heading', { name: 'Full time' }).waitFor();
    check(await screen.locator('.card.honour', { hasText: `${p.first} ${p.last}: First-team debut` }).count() === 1, `${tag} ${label}: no debut on the match page`);
    await layout(`${label}-debut`);
  };

  // Take team selection over, so a signing has to be picked.
  await tab('Squad');
  await button('Confirm lineup').click();
  const world = await saved();
  const now = choose(world, 'now');
  const refusedOne = choose(world, 'refused', [now.p.id]);

  // A foreign academy player stays out of reach.
  await openIberia();
  await page.locator('.screen .club-link', { hasText: now.club.short }).click();
  const youth = Object.values(world.people).find((p) => p.clubId === now.club.id && p.squad === 'academy');
  await playerRow(youth).click();
  const youthText = await screen.textContent();
  check(youthText.includes('Cannot be signed from abroad') && !/Likely price|Trial fee|\/wk|Offer|£\d[^·]*(fee|wage)/.test(youthText), `${tag}: foreign academy player offers a signing`);
  check(await feeBox.count() + await wageBox.count() === 0 && await screen.locator('.verdict', { hasText: /^Sign$/ }).count() === 0, `${tag}: foreign academy player has inputs or a Sign verdict`);
  await layout('academy-abroad');

  await openPlayer(refusedOne.club, refusedOne.p);
  await offerFor(refusedOne);
  const pause = screen.locator('.refusal');
  await pause.waitFor();
  check(await pause.evaluate((e) => e === document.activeElement), `${tag}: refusal did not take focus`);
  check(await button(/^(Make offer|Offer £)/).isDisabled(), `${tag}: offer open during the pause`);
  check((await saved()).people[refusedOne.p.id].clubId === refusedOne.club.id, `${tag}: refused player moved`);
  await pause.scrollIntoViewIfNeeded();
  await layout('offer-refused');

  await openPlayer(now.club, now.p);
  await canOffer('before buying');
  await feeBox.scrollIntoViewIfNeeded();
  await layout('offer-form');
  await offerFor(now);
  await page.getByRole('heading', { name: 'Player', exact: true }).waitFor();
  let s = await saved();
  check(s.people[now.p.id].clubId === s.userClub && s.bids.filter((b) => b.personId === now.p.id).length === 1, `${tag}: immediate purchase not registered once`);
  await layout('bought');
  await debut(now.p, 'immediate');

  for (let i = 0; i < 12 && market.windowOpen(await saved()); i++) await step(false);
  const later = choose(await saved(), 'later', [now.p.id, refusedOne.p.id]);
  await openPlayer(later.club, later.p);
  await offerFor(later);
  const waiting = async (when) => {
    const card = screen.locator('.card[role="status"]', { hasText: 'when the window opens' });
    const text = await card.textContent();
    check(text.includes(exact(later.fee)) && text.includes(`${exact(later.wage)} a week`), `${tag} ${when}: agreed terms not shown (${text})`);
    check(await feeBox.count() + await wageBox.count() === 0, `${tag} ${when}: form still shown for an agreed deal`);
    await card.scrollIntoViewIfNeeded();
  };
  await waiting('after agreeing');
  await layout('agreed');
  await reload();
  await openPlayer(later.club, later.p);
  await waiting('after reload');
  await tab('Home');
  check((await screen.textContent()).includes(`Agreed, joining when the window opens: ${later.p.last}`), `${tag}: Home does not list the agreed deal`);
  await layout('agreed-home');
  const status = async () => (await saved()).bids.find((b) => b.personId === later.p.id).status;
  for (let i = 0; i < 20 && await status() === 'agreed'; i++) await step(false);
  s = await saved();
  check(await status() === 'completed' && s.people[later.p.id].clubId === s.userClub, `${tag}: queued deal did not complete (${s.bids.find((b) => b.personId === later.p.id).reason})`);
  await debut(later.p, 'queued');
  s = await saved();
  if (s.people[later.p.id].seasons.some((l) => l.season === s.season && l.clubId === later.club.id)) {
    await openIberia();
    await page.locator('.screen .club-link', { hasText: later.club.short }).click();
    const left = page.locator('.screen section', { has: page.getByRole('heading', { name: 'Left this season' }) });
    check(await left.locator('.row', { hasText: shownName(later.p) }).count() === 1, `${tag}: old club record not findable`);
    await left.scrollIntoViewIfNeeded();
    await layout('left-this-season');
    await left.locator('.row', { hasText: shownName(later.p) }).click();
    await page.getByRole('tab', { name: 'Career' }).click();
    await layout('bought-career');
  } else note('queued signing completed in a season without a line at the old club');

  await openSettings();
  await layout('settings-test');
  await button('Return to my career').click();
  await page.waitForURL((u) => !u.search);
  await loaded();
  let after = await real();
  check(after.current === before.current && after.backup === before.backup, `${tag}: the real career changed`);
  check(!(await page.locator('.clubbar').textContent()).includes('TEST FIXTURE'), `${tag}: fixture label on the real career`);
  const refused = await importFile(testSave);
  check(refused.includes('opens only inside the test world'), `${tag}: test file not refused: ${refused}`);
  await layout('import-refused-real');
  await reload();
  after = await real();
  check(after.current === before.current && after.backup === before.backup, `${tag}: the real career changed after refusing an import`);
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
