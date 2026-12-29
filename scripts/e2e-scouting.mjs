// Watching a player on a phone: watch, double taps, second opinion, reports, pass, reopen, staff scouting, reload.
// Needs `npm run build` first. Screenshots go to test-output/scouting, or to $SHOTS_DIR.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4176, strictPort: true } });
const url = 'http://localhost:4176/';
const out = process.env.SHOTS_DIR ?? 'test-output/scouting';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };

async function run(width, height) {
  const tag = `${width}`;
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true });
  // A pinned career in which no other club bids in the first weeks.
  await context.addInitScript(() => { crypto.getRandomValues = (a) => { a[0] = 2 * 2; return a; }; });
  const page = await context.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => failures.push(`${tag}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') failures.push(`${tag}: console ${m.text()}`); });
  const tab = (name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
  const button = (name) => page.getByRole('button', { name }).first();
  const pause = () => page.waitForTimeout(520);
  const saved = async () => {
    await page.waitForTimeout(80);
    return page.evaluate(() => new Promise((resolve, reject) => {
      const req = indexedDB.open('football-annual', 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result, tx = db.transaction('career'), current = tx.objectStore('career').get('current');
        tx.oncomplete = () => { db.close(); resolve(JSON.parse(current.result)); };
      };
    }));
  };
  const layout = async (name) => {
    const bad = await page.evaluate(() => {
      const main = document.querySelector('.screen');
      return {
        overflow: main.scrollWidth > main.clientWidth,
        clipped: [...main.querySelectorAll('button, .col, h1, h2, b, small')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent.slice(0, 30)),
        small: [...main.querySelectorAll('.scouts button, .track button, .tabs button, .actions button')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).map((e) => e.textContent.slice(0, 20)),
      };
    });
    check(!bad.overflow, `${tag} ${name}: horizontal overflow`);
    check(!bad.clipped.length, `${tag} ${name}: clipped ${bad.clipped.slice(0, 4).join(' | ')}`);
    check(!bad.small.length, `${tag} ${name}: targets under 44px ${bad.small.slice(0, 4).join(' | ')}`);
    const tall = await page.evaluate(() => document.querySelector('.screen').scrollHeight + 160);
    await page.setViewportSize({ width, height: Math.max(height, tall) });
    await page.screenshot({ path: `${out}/${tag}-${name}.png` });
    await page.setViewportSize({ width, height });
  };
  /** Two taps on the same spot, as an impatient thumb does. */
  const twice = async (locator) => {
    await locator.scrollIntoViewIfNeeded();
    const b = await locator.boundingBox();
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(120);
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  };
  const reports = (s, id) => s.dossiers[id].observations.filter((o) => o.call).length;

  await page.goto(url);
  await button('Play match').waitFor();
  await tab('Scout');
  await layout('scout-new');
  await page.locator('.screen .row:has(.portrait)').first().click();
  await page.getByRole('heading', { name: 'Scout report' }).waitFor();
  const before = await saved();
  await twice(button(/^Watch ·/));
  let s = await saved();
  check(s.assignments.length === 1 && s.assignments[0].visit === 1 && s.txns.length === before.txns.length + 1, `${tag}: a double tap on Watch did not leave one paid watch`);
  const id = s.assignments[0].personId;
  await pause();
  await button(/^Watch ·/).click();
  check((await saved()).assignments.length === 2, `${tag}: the other scout could not be sent for a second opinion`);
  await layout('watching');
  await pause();
  await button(/^Recall Bram/).click();
  check((await saved()).assignments.length === 1, `${tag}: recall did not bring one scout home`);
  await pause();
  await button(/^Watch ·/).click();

  await tab('Home');
  for (let i = 0; i < 12 && (s = await saved()).assignments.length; i++) {
    await pause();
    const wait = page.getByRole('button', { name: /^(Wait for scout report first|Play match)/ }).last();
    await wait.click();
    await pause();
    if (await button('Decline all offers').count()) await button('Decline all offers').click();
    await tab('Home');
  }
  s = await saved();
  check(reports(s, id) >= 4 && new Set(s.dossiers[id].observations.filter((o) => o.call).map((o) => o.scout)).size === 2, `${tag}: both scouts did not report (${reports(s, id)})`);
  await tab('Scout');
  await layout('scout-after');
  if (s.people[id].squad === 'pool') {
    await page.locator('.screen .row:has(.portrait)', { hasText: s.people[id].last }).first().click();
    check(/Your scouts (agree|disagree)|undecided/.test(await page.locator('.advice').textContent()), `${tag}: no word on whether the scouts agree`);
    await layout('advice');
    await twice(button('Pass on them'));
    check((await saved()).dossiers[id].passed === s.day, `${tag}: a double tap on Pass did not stand`);
    await page.reload();
    await tab('Scout');
    await page.getByRole('tab', { name: 'Passed' }).click();
    await layout('passed');
    await page.locator('.screen .row:has(.portrait)', { hasText: s.people[id].last }).first().click();
    await button('Reopen').click();
    check((await saved()).dossiers[id].passed === undefined, `${tag}: Reopen did not`);
  } else check(false, `${tag}: the pinned prospect was signed elsewhere, so pass was not tested`);

  // A rival senior, from the League list: the report beside the public record.
  // Only once a match has been played is there a public record to compare with.
  for (let i = 0; i < 6 && !(await saved()).fixtures.some((f) => f.result); i++) { await tab('Home'); await pause(); if (await button('Decline all offers').count()) { await button('Decline all offers').click(); await pause(); } await button('Play match').click(); await pause(); }
  await tab('Scout');
  await page.getByRole('tab', { name: 'League' }).click();
  s = await saved();
  const played = Object.values(s.people).filter((p) => p.squad === 'senior' && p.clubId !== s.userClub && !s.dossiers[p.id] && p.seasons.some((l) => l.season === s.season && l.apps > 0)).map((p) => `${p.first[0]}. ${p.last}`);
  const names = await page.locator('.screen .row:has(.portrait) .who b').allTextContents();
  await page.locator('.screen .row:has(.portrait)').nth(names.findIndex((n) => played.filter((x) => x === n).length === 1 && names.filter((x) => x === n).length === 1)).click();
  await pause();
  await button(/^Scout ·/).click();
  await tab('Home');
  for (let i = 0; i < 6 && (await saved()).assignments.length; i++) { await pause(); await page.getByRole('button', { name: /^(Wait for scout report first|Play match)/ }).last().click(); await pause(); if (await button('Decline all offers').count()) await button('Decline all offers').click(); await tab('Home'); }
  await tab('Scout');
  await page.getByRole('tab', { name: 'League' }).click();
  await page.locator('.screen .row:has(.portrait)').first().click();
  check(await page.getByRole('heading', { name: 'Your view and theirs' }).count() === 1, `${tag}: no comparison with the public record`);
  check(await page.getByText(/^The public side goes by \d+ league appearances?/).count() === 1, `${tag}: the public side does not say what it rests on`);
  check(await page.getByText(/recent minutes counting more.*Match marks are left out\./).count() === 1, `${tag}: the public side does not say that marks are left out`);
  await layout('senior');

  // Past calls open and lead to the player.
  await tab('Scout');
  const past = page.locator('.track button[aria-expanded]:enabled').first();
  await past.click();
  await layout('past-calls');
  check(/Said (sign|pass) \d+:/.test(await page.locator('.track').textContent()), `${tag}: past calls lack counts`);

  // Handed to the staff, both scouts are busy the next day.
  await tab('Club');
  await button('Settings').click();
  await page.getByRole('checkbox', { name: 'Scouting trips' }).check();
  await layout('settings');
  await tab('Home');
  await pause();
  await button('Play match').click();
  await pause();
  s = await saved();
  check(s.delegation.scouting === true && s.assignments.length === 2, `${tag}: staff did not send both scouts (day ${s.day}, ${s.assignments.length} out, ${s.delegation.scouting})`);

  // The money page keeps their future trips apart from the forecast, as a figure or as too early to say.
  await tab('Club');
  await page.getByRole('tab', { name: 'Finances' }).click();
  check(await page.getByRole('heading', { name: 'If staff scouting goes on' }).count() === 1 && await page.getByText(/^Too early to say|^A guess, not a commitment/).count() === 1, `${tag}: no word on what staff scouting may cost`);
  await layout('staff-cost');

  // Once there is enough to go by it is a figure, the same after a reload, and no money has moved for it.
  for (let i = 0; i < 30 && (s.day < 110 || await button('Decline all offers').count()); i++) {
    await tab('Home');
    await pause();
    if (await button('Decline all offers').count()) await button('Decline all offers').click();
    else if (await button('Leave it to the staff').count()) await button('Leave it to the staff').click();
    else await page.getByRole('button', { name: /^(Wait for scout report first|Play match)/ }).last().click();
    await pause();
    s = await saved();
  }
  const money = (x) => JSON.stringify([x.day, x.clubs[x.userClub].cash, x.clubs[x.userClub].board, x.txns, x.bids, x.signings]);
  const guess = async () => {
    await tab('Club');
    await page.getByRole('tab', { name: 'Finances' }).click();
    return page.locator('.screen').innerText();
  };
  const shown = await guess();
  check(/Cash if that pace continues/i.test(shown), `${tag}: no staff scouting figure by day ${s.day}`);
  await layout('staff-figure');
  await page.reload();
  await page.locator('nav').waitFor();
  check(await guess() === shown, `${tag}: the money page changed on reload`);
  check(money(await saved()) === money(s), `${tag}: showing the guess moved money`);
  await context.close();
}

try { await run(375, 812); await run(430, 932); } catch (e) { failures.push(e.stack); }
await browser.close();
await server.close();
if (failures.length) { console.error(`FAIL\n${failures.join('\n')}`); process.exit(1); }
console.log('PASS: watching, second opinions, pass and reopen, past calls and staff scouting at 375x812 and 430x932');
process.exit(0);
