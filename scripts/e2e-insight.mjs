// The match story, preview, league history, dressing room, match plan and finance outlook at phone widths, in the
// real UI. Needs `npm run build` first. CAREER may name an exported save to open instead of a new career.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4176, strictPort: true } });
const shots = process.env.SHOTS_DIR ?? 'test-output/insight';
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch();
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };

async function run(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true });
  await context.addInitScript(() => { crypto.getRandomValues = (a) => { a[0] = 5 * 2; return a; }; });
  const page = await context.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => failures.push(`${width}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) failures.push(`${width}: console ${m.text()}`); });
  const button = (name) => page.getByRole('button', { name }).first();
  const tab = (name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
  const saved = () => page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('football-annual', 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const get = req.result.transaction('career').objectStore('career').get('current');
      get.onsuccess = () => { req.result.close(); resolve(JSON.parse(get.result)); };
    };
  }));
  const layout = async (name) => {
    const bad = await page.evaluate(() => {
      const main = document.querySelector('.screen');
      const clipped = [...main.querySelectorAll('button, .col, dd, dt, h1, h2, b, td, select')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => `${e.tagName}:${e.textContent.slice(0, 30)}`);
      const small = [...document.querySelectorAll('button, select')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 35 || r.width < 40); }).map((e) => e.textContent.slice(0, 20));
      return { overflow: main.scrollWidth > main.clientWidth, clipped, small };
    });
    check(!bad.overflow, `${width} ${name}: sideways overflow`);
    check(!bad.clipped.length, `${width} ${name}: clipped ${bad.clipped.slice(0, 4).join(' | ')}`);
    check(!bad.small.length, `${width} ${name}: small targets ${bad.small.slice(0, 4).join(' | ')}`);
    await page.locator('.app').evaluate((e) => { e.style.height = `${document.querySelector('.screen').scrollHeight + 90}px`; });
    await page.screenshot({ path: `${shots}/${width}-${name}.png`, fullPage: true });
    await page.locator('.app').evaluate((e) => { e.style.height = ''; });
  };
  const has = async (text, what) => check(await page.getByText(text).count() > 0, `${width}: ${what}`);

  await page.goto('http://localhost:4176/');
  await button('Play match').waitFor();
  if (process.env.CAREER) {
    await tab('Club'); await button('Settings').click();
    await page.locator('input[type=file]').setInputFiles(process.env.CAREER);
    await button('Play match').waitFor();
  }

  // Orders for the last half hour, stored and still there after a reload.
  await tab('Squad');
  await page.getByLabel("Behind at 60'").selectOption('attack');
  await page.getByLabel("Ahead at 60'").selectOption('defend');
  await layout('squad');
  await page.waitForTimeout(300);
  await page.reload();
  await button('Play match').waitFor();
  const mine = await saved();
  check(JSON.stringify(mine.clubs[mine.userClub].plan) === '{"behind":"attack","ahead":"defend"}', `${width}: plan stored`);
  await tab('Squad');
  check(await page.getByLabel("Behind at 60'").inputValue() === 'attack', `${width}: plan shown after reload`);

  // The second tap of a double tap must not open the player now under the thumb.
  const link = button(/^Dressing room/);
  await link.scrollIntoViewIfNeeded();
  const spot = await link.boundingBox();
  for (const wait of [150, 700]) { await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2); await page.waitForTimeout(wait); }
  check(await page.getByRole('heading', { name: 'Dressing room', level: 1 }).isVisible(), `${width}: a double tap stays in the dressing room`);
  await layout('dressing');
  const change = button(/Change captain|Name a captain/);
  // Only an opened career can be past the point where the captain is settled.
  check(process.env.CAREER || await change.isEnabled(), `${width}: a new career can change captain`);
  if (await change.isEnabled()) {
    await change.click();
    await layout('captain-choice');
    await page.locator('.sheet .row').first().click();
    await page.waitForTimeout(300);
    const now = await saved();
    check(now.clubs[now.userClub].captainId !== mine.clubs[mine.userClub].captainId, `${width}: captain changed`);
    await has(/already changed captain/, 'the armband is settled for the season');
  }

  await tab('Home');
  await button(/^Match preview/).click();
  await has(/How they play/, 'preview opens');
  await layout('preview');
  await button('Honours and records').click();
  await has(/Honours and history/, 'club history shows');
  await layout('club');

  // Play until the result is on screen, turning offers down on the way.
  for (let i = 0; i < 8 && !await page.getByRole('heading', { name: 'Full time' }).count(); i++) {
    await tab('Home');
    await page.waitForTimeout(550);
    const decline = page.getByRole('button', { name: 'Decline all offers' });
    if (await decline.count()) await decline.click();
    const talk = page.locator('.card.urgent .options button');
    while (await talk.count()) { await talk.last().click(); await page.waitForTimeout(550); }
    await button('Play match').click();
  }
  await has(/Why it finished this way/, 'match story shows');
  await layout('match');

  await tab('Home');
  await button('Full table').click();
  await layout('table');
  await button(/^League history/).click();
  for (const view of ['Honours', 'Records', 'Legends']) { await page.getByRole('tab', { name: view }).click(); await layout(`world-${view.toLowerCase()}`); }
  await tab('Club');
  await page.getByRole('tab', { name: 'Finances' }).click();
  await has(/Likely cash/, 'forecast shows');
  if (!process.env.CAREER) check(await page.getByText('If staff scouting goes on').count() === 0, `${width}: a staff scouting guess without staff scouting`);
  await layout('finances');
  await context.close();
}

await run(375, 812);
await run(430, 932);
await browser.close();
await server.httpServer.close();
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log('insight screens ok');
