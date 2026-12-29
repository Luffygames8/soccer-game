// Every main screen at narrow, ordinary, enlarged-text and landscape sizes, then the paths those screens exist for.
// Needs `npm run build` first. Chromium by default; `--both` adds WebKit and `--webkit` runs it alone.
// Careers are generated from fixed seeds and placed in the browser's own store.
import { mkdirSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
import { createServer, preview } from 'vite';

const out = process.env.SHOTS_DIR ?? 'test-output';
mkdirSync(out, { recursive: true });
const server = await preview({ preview: { port: 4175, strictPort: true } });
const url = 'http://localhost:4175/';
const sim = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' });
const { createCareer, dispatch } = await sim.ssrLoadModule('/src/sim/commands.ts');
const { pendingDecisions } = await sim.ssrLoadModule('/src/sim/decisions.ts');
const { publicInterest } = await sim.ssrLoadModule('/src/sim/recruit.ts');
const { serialize } = await sim.ssrLoadModule('/src/sim/save.ts');
const { settle, fullSeasonEnd, playSeason } = await sim.ssrLoadModule('/tests/helpers.ts');

const isOffer = (d) => d.kind === 'offer';
/** The first career, by seed, that reaches a state the check needs. */
function reach(what, wanted) {
  for (let seed = 1; seed < 20; seed++) {
    let s = createCareer(seed);
    for (let i = 0; i < 28; i++) {
      const next = dispatch(settle(s), { type: 'play' });
      if (next.error) break;
      s = next.state;
      if (wanted(s, pendingDecisions(s))) return s;
      if (s.fixtures.every((f) => f.season !== s.season || f.result)) s = fullSeasonEnd(s);
    }
  }
  throw new Error(`no seed produced ${what}`);
}
const busy = reach('an offer and a request together', (s, asks) => s.season > 0 && asks.some(isOffer) && asks.some((d) => d.kind === 'interview'));
// Two offers at once are rare, so the second is a copy of the first for another of the manager's players.
const twoOffers = structuredClone(reach('an offer alone', (s, asks) => asks.length === 1 && isOffer(asks[0])));
{
  const first = twoOffers.bids.find((b) => b.status === 'open' && b.seller === twoOffers.userClub);
  const other = Object.values(twoOffers.people).find((p) => p.clubId === twoOffers.userClub && p.squad === 'senior' && p.id !== first.personId);
  twoOffers.bids.push({ ...first, id: `${first.id}-second`, personId: other.id });
}
// Named news from the manager's own league, which is where the way to the club was missing.
const local = (s) => publicInterest(s).slice(0, 3).find((x) => x.clubId !== s.userClub);
const newsy = reach('news of a rival club', (s) => !!local(s));
// The game links every message it writes today, so one without a link is added to test that case.
busy.inbox.push({ id: 'in-plain', day: busy.day, rank: 9, title: 'A plain note', body: 'It leads nowhere.' });
// The manager handles contracts and has played the season out, with some about to lapse.
const ending = playSeason(dispatch(createCareer(3), { type: 'delegate', key: 'contracts', value: false }).state);

const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };
const engines = process.argv.includes('--both') ? [chromium, webkit] : process.argv.includes('--webkit') ? [webkit] : [chromium];
let browser, engine;

async function open(career, { width, height, text = 100 }) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  // Set before the page draws, so that enlarged text also survives a reload.
  if (text !== 100) await context.addInitScript((size) => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${size}%`; }), text);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const tag = `${engine} ${width}x${height}${text === 100 ? '' : ` text ${text}%`}`;
  page.on('pageerror', (e) => failures.push(`${tag}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') failures.push(`${tag}: console ${m.text()}`); });
  await page.goto(url);
  await page.locator('.clubbar').waitFor();
  await page.waitForTimeout(300);
  await page.evaluate((save) => new Promise((resolve, reject) => {
    const req = indexedDB.open('football-annual', 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction('career', 'readwrite');
      tx.objectStore('career').put(save, 'current');
      tx.oncomplete = () => { req.result.close(); resolve(); };
    };
  }), serialize(career));
  await page.reload();
  await page.locator('.clubbar').waitFor();
  const saved = async () => JSON.parse(await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('football-annual', 1);
    req.onsuccess = () => {
      const get = req.result.transaction('career').objectStore('career').get('current');
      get.onsuccess = () => { req.result.close(); resolve(get.result); };
    };
  })));
  const nav = (name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
  const tab = (name) => page.getByRole('tab', { name, exact: true }).click();
  const layout = async (name) => {
    const bad = await page.evaluate(() => {
      const main = document.querySelector('.screen');
      const outside = (e) => !e.closest('svg, .sr');
      return {
        wide: main.scrollWidth > main.clientWidth,
        clipped: [...document.querySelectorAll('.app *')].filter((e) => outside(e) && e !== main && e.scrollWidth > e.clientWidth + 1 && !['inline', 'contents'].includes(getComputedStyle(e).display)).map((e) => e.textContent.slice(0, 24)),
        // A tick box counts with its label, which is what a thumb hits.
        small: [...document.querySelectorAll('button, select, input')].map((e) => (e.type === 'checkbox' ? e.closest('label') : e)).filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5); }).map((e) => e.textContent.slice(0, 24)),
        // A name squeezed to a sliver is unreadable even though nothing overflows.
        squeezed: [...main.querySelectorAll('button.row > .who')].filter((e) => e.getBoundingClientRect().width < 72).map((e) => e.textContent.slice(0, 24)),
        broken: /undefined|NaN|\[object/.test(main.textContent),
      };
    });
    check(!bad.wide, `${tag} ${name}: scrolls sideways`);
    for (const key of ['clipped', 'small', 'squeezed']) check(!bad[key].length, `${tag} ${name}: ${key} ${bad[key].slice(0, 3).join(' | ')}`);
    check(!bad.broken, `${tag} ${name}: broken text`);
  };
  return { context, page, tag, saved, nav, tab, layout, button: (name) => page.getByRole('button', { name }).first() };
}

/** Walk the screens this check covers. Scouting screens have their own steps in e2e.mjs. */
async function walk(size) {
  const { context, page, nav, tab, layout, button } = await open(busy, size);
  await layout('home');
  await nav('Squad');
  for (const view of ['Fitness', 'Stats', 'Contracts', 'Lineup']) { await tab(view); await layout(`squad ${view}`); }
  await page.locator('.screen button.row').nth(3).click();
  await layout('replacements');
  await button('Open profile').click();
  for (const view of ['Overview', 'Attributes', 'Career']) { await tab(view); await layout(`player ${view}`); }
  await nav('Academy');
  for (const view of ['Prospects', 'Training', 'Competition', 'Alumni']) { await tab(view); await layout(`academy ${view}`); }
  await nav('Club');
  for (const view of ['Legacy', 'Records', 'Finances', 'Projects', 'History']) { await tab(view); await layout(`club ${view}`); }
  await button(/award vote/).click();
  await layout('award');
  await nav('Club');
  await button('Settings').click();
  await layout('settings');
  await nav('Home');
  await button('Full table').click();
  await layout('table');
  // Browsers differ by a pixel or two in text width, and a long career has two-digit figures: keep room to spare.
  const spare = await page.evaluate(() => {
    const table = document.querySelector('.screen table.data');
    for (const row of table.tBodies[0].rows) for (const i of [2, 3, 4, 5]) row.cells[i].textContent = '14';
    for (const row of table.tBodies[0].rows) row.cells[6].textContent = '-28';
    table.style.width = 'min-content';
    return table.parentElement.clientWidth - table.getBoundingClientRect().width;
  });
  check(spare >= 8, `${size.width} wide: the league table has only ${spare}px to spare`);
  await nav('Home');
  await button('Results and fixtures').click();
  await layout('own results');
  await page.locator('.screen button.row').first().click();
  await layout('match');
  await nav('Home');
  await button('Social feed').click();
  await layout('feed');
  await context.close();
}

async function paths() {
  const { context, page, tag, saved, nav, tab, button } = await open(busy, { width: 390, height: 844 });
  let agree = false, asked = '';
  page.on('dialog', (d) => { asked = d.message(); return agree ? d.accept() : d.dismiss(); });

  // An offer: the player is one tap away, and one stray tap does not sell him.
  const offer = busy.bids.find((b) => b.status === 'open' && b.seller === busy.userClub);
  const wanted = busy.people[offer.personId];
  const card = page.locator('.screen .card.urgent', { hasText: ' offer £' }).first();
  await card.locator('button.row').click();
  check((await page.locator('.identity h2').textContent()) === `${wanted.first} ${wanted.last}`, `${tag}: the offer did not open its player`);
  await button('Back').click();
  await page.waitForTimeout(520);
  await card.getByRole('button', { name: 'Accept' }).click();
  await page.waitForTimeout(300);
  check(asked.includes(`Sell ${wanted.first} ${wanted.last}`) && asked.includes('cannot be undone'), `${tag}: selling was not confirmed (${asked})`);
  check((await saved()).bids.find((b) => b.id === offer.id).status === 'open', `${tag}: refusing the confirmation still sold the player`);
  await card.getByRole('button', { name: /^Ask £/ }).click();
  await page.waitForTimeout(300);
  const asking = (await saved()).bids.find((b) => b.id === offer.id);
  check(asked.startsWith('Ask ') && asked.includes('the sale is made') && asking.status === 'open' && !asking.countered, `${tag}: asking for more was not confirmed first (${asked})`);
  agree = true;
  await card.getByRole('button', { name: 'Accept' }).click();
  await page.waitForTimeout(400);
  check(['agreed', 'completed'].includes((await saved()).bids.find((b) => b.id === offer.id).status), `${tag}: a confirmed sale did not go through`);

  // Every message can be reached, and a message that leads nowhere is not a button.
  const inbox = page.locator('.screen section', { has: page.getByRole('heading', { name: /^Inbox/ }) });
  const total = (await saved()).inbox;
  check(total.length > 3, `${tag}: this career no longer has enough messages to test the list`);
  await inbox.getByRole('button', { name: /^Show all/ }).click();
  check(await inbox.locator('.row').count() === total.length, `${tag}: some messages cannot be reached`);
  check(await inbox.locator('button.row').count() === total.filter((m) => m.link).length, `${tag}: a message without a link is a button`);

  // A player's decisions come before the long development plan.
  await nav('Squad');
  await tab('Contracts');
  await page.locator('.screen button.row').first().click();
  check(await page.locator('.identity').count() === 1, `${tag}: the contracts list did not open the player`);
  check(await page.evaluate(() => {
    const top = (text, sel) => [...document.querySelectorAll(sel)].find((e) => e.textContent.startsWith(text)).getBoundingClientRect().top;
    return top('Release', 'button') < top('Development plan', 'h2');
  }), `${tag}: actions are below the development plan`);
  check(await page.evaluate(() => document.activeElement === document.querySelector('main')), `${tag}: focus was lost on opening a player`);

  // A rival's page names no academy player and shows no ability; the manager's own shows results only.
  await nav('Home');
  await button('Full table').click();
  const s = await saved();
  const rival = Object.values(s.clubs).find((c) => c.id !== s.userClub);
  await page.getByRole('button', { name: `${rival.name}: results and squad` }).click();
  await page.getByRole('heading', { name: rival.name }).waitFor();
  const shown = await page.locator('.screen').textContent();
  const kids = Object.values(s.people).filter((p) => p.clubId === rival.id && p.squad === 'academy');
  const between = s.fixtures.filter((f) => f.season === s.season && f.result && [f.home, f.away].includes(rival.id) && ![f.home, f.away].includes(s.userClub)).length;
  const results = page.locator('.screen section', { has: page.getByRole('heading', { name: 'Results' }) });
  check(between > 0 && await results.locator('div.row').count() === between, `${tag}: reports of matches between rivals can be opened`);
  check(kids.length > 0 && !kids.some((p) => shown.includes(`${p.first[0]}. ${p.last}Age`)), `${tag}: a rival's academy is listed`);
  check(await page.getByRole('heading', { name: 'Senior squad' }).count() === 1 && !/OVR|Ability|Potential/.test(shown), `${tag}: rival page wrong or shows ability`);

  // The phone's own back button steps through screens, keeps the place in a list, and never lands on another career.
  await nav('Squad');
  await tab('Lineup');
  const reserve = page.locator('.screen section button.row').last();
  await reserve.scrollIntoViewIfNeeded();
  const place = await page.evaluate(() => document.querySelector('.screen').scrollTop);
  await reserve.click();
  await page.locator('.identity').waitFor();
  await button('Compare players').click();
  await page.getByRole('heading', { name: 'Compare' }).waitFor();
  await page.evaluate(() => history.back());
  await page.locator('.identity').waitFor();
  await page.evaluate(() => history.back());
  await page.getByRole('heading', { name: 'Squad', exact: true }).waitFor();
  check(place > 0 && Math.abs(await page.evaluate(() => document.querySelector('.screen').scrollTop) - place) < 2, `${tag}: going back lost the place in the squad list`);
  await nav('Home');
  await page.evaluate(() => history.back());
  await page.getByRole('heading', { name: 'Squad', exact: true }).waitFor();

  // Arrow keys move between tabs.
  await nav('Club');
  await tab('Legacy');
  await page.keyboard.press('ArrowRight');
  check(await page.getByRole('tab', { name: 'Records', selected: true }).evaluate((e) => e === document.activeElement), `${tag}: arrow keys do not move between tabs`);
  await context.close();
}

/** Asking for more always says what came of it, and a double tap on Back goes back once. */
async function haggling() {
  const { context, page, tag, saved, nav, button } = await open(busy, { width: 390, height: 844 });
  page.on('dialog', (d) => d.accept());
  const offer = busy.bids.find((b) => b.status === 'open' && b.seller === busy.userClub);
  const last = busy.people[offer.personId].last;
  await page.locator('.screen .card.urgent', { hasText: ' offer £' }).first().getByRole('button', { name: /^Ask £/ }).click();
  await page.waitForTimeout(300);
  const status = (await saved()).bids.find((b) => b.id === offer.id).status;
  const said = await page.locator('.screen .note[role="status"]').textContent();
  check(status !== 'open' && said.includes(last) && said.includes(status === 'withdrawn' ? 'stays' : 'agreed to pay'), `${tag}: no word on what came of asking for more (${status}: ${said})`);

  await nav('Squad');
  await page.locator('.screen section button.row').last().click();
  await button('Compare players').click();
  await page.getByRole('heading', { name: 'Compare' }).waitFor();
  await page.evaluate(async () => {
    const tap = () => document.querySelector('[aria-label="Back"]').click();
    tap();
    await new Promise((done) => setTimeout(done, 120));
    tap();
  });
  await page.waitForTimeout(300);
  check(await page.locator('.identity').count() === 1, `${tag}: a double tap on Back went back twice`);

  // An imported career opens on Home, and Forward does not return to the settings it was imported from.
  await nav('Club');
  await button('Settings').click();
  await page.locator('input[type=file]').setInputFiles({ name: 'career.json', mimeType: 'application/json', buffer: Buffer.from(serialize(ending)) });
  await page.locator('.clubbar').waitFor();
  await page.waitForTimeout(500);
  check(await page.evaluate(() => history.state.at) === 0, `${tag}: an import left the old career's screens behind Home`);
  await page.evaluate(() => history.forward());
  await page.waitForTimeout(500);
  check(await page.locator('.clubbar').count() === 1, `${tag}: Forward after an import reached the old career's screens`);
  // The same holds for an earlier copy of the career that is open.
  await nav('Squad');
  await nav('Club');
  await button('Settings').click();
  await page.locator('input[type=file]').setInputFiles({ name: 'career.json', mimeType: 'application/json', buffer: Buffer.from(serialize(ending)) });
  await page.locator('.clubbar').waitFor();
  await page.waitForTimeout(500);
  await page.evaluate(() => history.forward());
  await page.waitForTimeout(500);
  check(await page.locator('.clubbar').count() === 1, `${tag}: Forward after importing a copy of the same career reached its old screens`);
  await context.close();
}

/** Contracts about to lapse are named on Home, and renewing there takes two taps. */
async function renewals() {
  const { context, page, tag, saved, nav, layout, button } = await open(ending, { width: 390, height: 844 });
  let asked = false;
  page.on('dialog', (d) => { asked = true; return d.dismiss(); });
  const rows = page.locator('.fixture button.row');
  const listed = await rows.count();
  check(listed > 0, `${tag}: no lapsing contract listed`);
  await layout('season end');
  let renewed = false;
  for (let i = 0; i < listed && !renewed; i++) {
    await rows.nth(i).click();
    const renew = button(/^Renew two years/);
    if (await renew.isEnabled()) {
      // The second tap falls on whatever moved up into the button's place, and must do nothing.
      await renew.dblclick();
      renewed = true;
      check(await page.locator('.identity').count() === 1 && !asked, `${tag}: a double tap on Renew pressed the next button`);
    }
    await page.waitForTimeout(300);
    await nav('Home');
  }
  check(renewed, `${tag}: nobody would renew, so renewal from Home was not exercised`);
  check(await rows.count() === listed - Number(renewed), `${tag}: a renewed player is still listed as leaving`);
  check((await saved()).season === ending.season, `${tag}: the season moved on`);
  await page.screenshot({ path: `${out}/screens-season-end.png` });
  await context.close();
}

/** Reloading, Forward and a new career keep the phone's back button and the Back arrow truthful. */
async function histories(text) {
  const { context, page, tag, saved, nav, button } = await open(busy, { width: 390, height: 844, text });
  page.on('dialog', (d) => d.accept());
  const step = async (by) => { await page.evaluate((n) => history.go(n), by); await page.waitForTimeout(500); };
  const home = () => page.locator('.clubbar').count();
  const compare = page.getByRole('heading', { name: 'Compare' });
  await nav('Squad');
  await page.locator('.screen section button.row').last().click();
  const name = await page.locator('.identity h2').textContent();
  await button('Compare players').click();
  await compare.waitFor();
  await step(-1);
  await page.reload();
  await page.locator('.clubbar').waitFor();
  await step(1);
  check(await compare.count() === 1, `${tag}: Forward after a reload lost the screen`);
  await button('Back').click();
  await page.waitForTimeout(500);
  check(await page.locator('.identity h2', { hasText: name }).count() === 1, `${tag}: after a reload and Forward, the Back arrow did not return to the player`);
  await step(1);
  await step(-1);
  check(await page.locator('.identity').count() === 1, `${tag}: Forward and Back again lost the player`);
  await button('Back').click();
  await page.getByRole('heading', { name: 'Squad', exact: true }).waitFor();
  await step(-1);
  check(await home() === 1, `${tag}: the first screen was not Home`);

  // Reloading a screen and going back reaches the one before it, not another Home.
  await nav('Squad');
  await page.locator('.screen section button.row').last().click();
  await page.locator('.identity').waitFor();
  await page.reload();
  await page.locator('.clubbar').waitFor();
  await step(-1);
  check(await page.getByRole('heading', { name: 'Squad', exact: true }).count() === 1, `${tag}: Back after a reload did not reach the screen before`);

  // A new career starts with nothing behind it, and what lies ahead leads only to its own Home.
  await nav('Club');
  await button('Settings').click();
  await button('New career').click();
  await page.locator('.clubbar').waitFor();
  await page.waitForTimeout(600);
  const { seed } = await saved();
  check(seed !== busy.seed, `${tag}: no new career began`);
  check(await page.evaluate(() => history.state.at) === 0 && await home() === 1, `${tag}: the replaced career's screens are still behind the new Home`);
  for (const by of [1, 2, 1]) {
    await step(by);
    check(await home() === 1, `${tag}: Forward reached a screen of the replaced career`);
  }
  await nav('Squad');
  await page.getByRole('heading', { name: 'Squad', exact: true }).waitFor();
  await step(-1);
  check(await home() === 1 && (await saved()).seed === seed, `${tag}: Back in the new career went wrong`);
  await page.reload();
  await page.locator('.clubbar').waitFor();
  check((await saved()).seed === seed, `${tag}: a reload lost the new career`);
  await context.close();
}

/** Answering an offer moves the next card, then Play, under the thumb. A second tap must press neither. */
async function answersTwice(text) {
  const { context, page, tag, saved, button } = await open(twoOffers, { width: 390, height: 844, text });
  let asked = 0;
  page.on('dialog', (d) => { asked++; return d.accept(); });
  const openOffers = (s) => s.bids.filter((b) => b.status === 'open' && b.seller === s.userClub).length;
  const playedIn = (s) => s.fixtures.filter((f) => f.result).length;
  const decline = page.locator('.screen .card.urgent').getByRole('button', { name: 'Decline', exact: true });
  // The worst case: both taps reach whatever is now first in the list, however the cards moved.
  const twice = () => page.evaluate(async () => {
    const first = () => [...document.querySelectorAll('.card.urgent button')].find((b) => b.textContent === 'Decline') ?? [...document.querySelectorAll('.screen button')].find((b) => b.textContent === 'Play match');
    first().click();
    await new Promise((done) => setTimeout(done, 120));
    first()?.click();
  });
  const start = openOffers(twoOffers);
  await twice();
  await page.waitForTimeout(600);
  check(openOffers(await saved()) === start - 1, `${tag}: a double tap on Decline answered two offers`);
  while (openOffers(await saved()) > 1) { await decline.first().click(); await page.waitForTimeout(600); }
  await twice();
  check(await button('Play match').isEnabled(), `${tag}: the last answer did not free Play, so the second tap tested nothing`);
  await page.waitForTimeout(600);
  const after = await saved();
  check(openOffers(after) === 0 && playedIn(after) === playedIn(twoOffers), `${tag}: a double tap on the last answer also played the match`);
  check(asked === 0, `${tag}: declining asked for a confirmation`);
  check(await button('Decline all offers').count() === 0, `${tag}: still paused by an answered offer`);
  await context.close();

  // A sale confirmed with a hurried double tap is made once and sells nobody else.
  const sale = await open(twoOffers, { width: 390, height: 844, text });
  sale.page.on('dialog', (d) => d.accept());
  await sale.page.locator('.screen .card.urgent').getByRole('button', { name: 'Accept', exact: true }).first().dblclick();
  await sale.page.waitForTimeout(600);
  check(openOffers(await sale.saved()) === start - 1, `${sale.tag}: a double tap on Accept sold two players`);
  await sale.nav('Squad');
  await sale.page.evaluate(() => history.back());
  await sale.page.locator('.clubbar').waitFor();
  check(openOffers(await sale.saved()) === start - 1, `${sale.tag}: leaving and returning changed the sale`);
  await sale.context.close();
}

/** News of a rival leads to the club's page, which shows no more than the league table's link does. */
async function interest(text) {
  const { context, page, tag, nav, layout } = await open(newsy, { width: 320, height: 568, text });
  const club = newsy.clubs[local(newsy).clubId];
  await nav('Scout');
  const news = page.locator('.screen section', { has: page.getByRole('heading', { name: 'Rival business' }) });
  await layout('rival business');
  await news.getByRole('button', { name: `${club.name}: results and squad` }).first().click();
  await page.getByRole('heading', { name: club.name }).waitFor();
  const shown = await page.locator('.screen').textContent();
  check(!/OVR|Ability|Potential/.test(shown), `${tag}: the rival's page shows ability`);
  const kids = Object.values(newsy.people).filter((p) => p.clubId === club.id && p.squad === 'academy');
  check(kids.length > 0 && !kids.some((p) => shown.includes(`${p.first[0]}. ${p.last}Age`)), `${tag}: a rival's academy is listed`);
  await page.getByRole('button', { name: 'Back' }).click();
  await news.waitFor();
  await context.close();
}

/** The second tap of a double tap on Play lands on the match report, whose rows are buttons. */
async function twiceOnPlay(text) {
  // A career whose first Play is not paused by an offer.
  const mine = (s) => s.fixtures.filter((f) => f.result && [f.home, f.away].includes(s.userClub)).length;
  const play = (s) => dispatch(s, { type: 'play' }).state;
  let seed = 1;
  while (seed < 40 && mine(play(play(createCareer(seed)))) !== 2) seed++;
  const { context, page, tag, saved, nav, button } = await open(createCareer(seed), { width: 390, height: 844, text });
  await button('Play match').click();
  const full = page.getByRole('heading', { name: 'Full time' });
  await full.waitFor();
  const row = page.locator('.screen button.row').first();
  await row.evaluate((b) => b.click());
  await page.waitForTimeout(600);
  check(await full.count() === 1, `${tag}: a double tap on Play went past the match report`);
  await row.click();
  check(await page.locator('.identity').count() === 1, `${tag}: a player could not be opened from the match report`);
  // Hammering the same spot plays one match, and Back from its report is Home.
  await nav('Home');
  await page.waitForTimeout(600);
  const before = mine(await saved());
  const box = await button('Play match').boundingBox();
  if (box.y + box.height > 780) await button('Play match').scrollIntoViewIfNeeded();
  const at = await button('Play match').boundingBox();
  for (let i = 0; i < 4; i++) await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2, { delay: 10 });
  await page.waitForTimeout(700);
  check(mine(await saved()) === before + 1, `${tag}: rapid taps on Play did not play exactly one match`);
  check(await full.count() === 1, `${tag}: rapid taps on Play led away from the match report`);
  await page.evaluate(() => history.back());
  await page.locator('.clubbar').waitFor();
  await context.close();
}

/** One path that breaks must not hide what the others find. */
const together = async (runs) => { for (const r of await Promise.allSettled(runs)) if (r.reason) failures.push(`${engine}: ${r.reason.message}`); };
for (const kind of engines) {
  engine = kind.name();
  try {
    browser = await kind.launch();
    await together([
      walk({ width: 320, height: 568 }), walk({ width: 390, height: 844 }), walk({ width: 390, height: 844, text: 150 }), walk({ width: 844, height: 390 }),
    ]);
    await together([paths(), haggling(), renewals(), interest(100), interest(150)]);
    await together([100, 150].flatMap((text) => [histories(text), answersTwice(text), twiceOnPlay(text)]));
  } catch (e) { failures.push(`${engine}: ${e.message}`); }
  await browser?.close();
  console.log(`${engine}: finished`);
}
await sim.close();
await new Promise((resolve) => server.httpServer.close(resolve));
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log('Screens: all checks passed');
process.exit(0);
