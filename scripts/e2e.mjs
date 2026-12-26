// Ordinary career through the real UI at phone widths. No debug hooks. Needs `npm run build` first.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(`${process.env.NODE_PATH ?? '/opt/node22/lib/node_modules'}/playwright`)); }

const server = await preview({ preview: { port: 4173, strictPort: true } });
const url = 'http://localhost:4173/';
const out = 'test-output';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };

async function run(width, height, recruit) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'allow' });
  const page = await context.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => failures.push(`${width}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') failures.push(`${width}: console ${m.text()}`); });
  const tag = `${width}-${recruit ? 'recruit' : 'decline'}`;
  const layout = async (name, shot = true) => {
    const bad = await page.evaluate(() => {
      const main = document.querySelector('.screen');
      const clipped = [...main.querySelectorAll('button, .col, dd, h1, h2, b')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => `${e.tagName}:${e.textContent.slice(0, 30)}`);
      const small = [...document.querySelectorAll('button, select')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 35 || r.width < 40); }).map((e) => e.textContent.slice(0, 20));
      return { overflow: main.scrollWidth > main.clientWidth, clipped, small };
    });
    check(!bad.overflow, `${tag} ${name}: horizontal overflow`);
    check(!bad.clipped.length, `${tag} ${name}: clipped ${bad.clipped.slice(0, 4).join(' | ')}`);
    check(!bad.small.length, `${tag} ${name}: small targets ${bad.small.slice(0, 4).join(' | ')}`);
    if (shot) await page.screenshot({ path: `${out}/${tag}-${name}.png` });
  };
  const tab = (name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
  const button = (name) => page.getByRole('button', { name }).first();

  await page.goto(url);
  await button('Play match').waitFor();
  await layout('home');
  const playBox = await button('Play match').boundingBox();
  check(playBox.y + playBox.height < height - 56, `${tag}: Play match is below the fold`);

  let signed = null;
  if (recruit) {
    await tab('Scout');
    await layout('scout');
    await page.locator('.screen .row:has(.portrait)').first().click();
    await layout('report');
    await button(/^Scout again/).click();
    await tab('Home');
    await button('Wait for scout report first').click();
    await tab('Scout');
    await page.locator('.screen .row:has(.portrait)').first().click();
    signed = await page.locator('.identity h2').textContent();
    await button(/^Sign to/).click();
    if (await page.getByRole('button', { name: 'Promote to senior squad' }).count()) await button('Promote to senior squad').click();
    await button('Promise a start next match').click();
    await layout('signed');
    await tab('Home');
  }
  await tab('Squad');
  await layout('squad');
  const rows = await page.locator('.screen .row:has(.portrait)').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().bottom < window.innerHeight - 56).length);
  check(rows >= 7, `${tag}: only ${rows} squad rows visible before scrolling`);
  if (recruit) check((await page.locator('.screen').textContent()).includes(signed.split(' ').pop()), `${tag}: signing missing from squad`);

  await tab('Home');
  await button('Play match').dblclick();
  await page.getByText('Full time').waitFor();
  await layout('match');
  await tab('Home');
  check((await page.locator('.fixture').textContent()).includes('Round 2 of 14'), `${tag}: a double tap did not play exactly one match`);
  await page.reload();
  await button('Play match').waitFor();
  check((await page.locator('.fixture').textContent()).includes('Round 2 of 14'), `${tag}: reload lost the match`);

  for (let round = 2; round <= 14; round++) {
    await tab('Home');
    await button('Play match').click();
    await page.getByText('Full time').waitFor();
    await page.waitForTimeout(520);
  }
  await tab('Home');
  await layout('season-end');
  await button('Finish season').click();
  await page.getByText('Season 2 · Week 1').waitFor();
  await layout('season-two');
  await page.reload();
  await page.getByText('Season 2 · Week 1').waitFor();
  const award = page.getByRole('button', { name: /Player of the season/ }).first();
  if (await award.count()) { await award.click(); await layout('award'); }
  for (const t of ['Academy', 'Club', 'Scout', 'Squad']) { await tab(t); await layout(t.toLowerCase() + '-s2'); }
  await tab('Home');
  await page.waitForTimeout(520);
  await button('Play match').click();
  await page.getByText('Full time').waitFor();
  if (recruit) {
    await tab('Squad');
    const row = page.locator('.screen .row', { hasText: signed.split(' ').pop() }).first();
    check(await row.count() > 0, `${tag}: signing gone in season two`);
  }

  // Offline reload from cache.
  await page.reload();
  await page.waitForTimeout(800);
  await context.setOffline(true);
  await page.reload().catch((e) => failures.push(`${tag}: offline ${e.message}`));
  await page.locator('nav').waitFor({ timeout: 5000 }).catch(() => failures.push(`${tag}: offline load failed`));
  await context.setOffline(false);

  // Labelled veteran fixture: legacy screen with an earned plaque.
  await tab('Club');
  await button('Settings').click();
  await button('Preview test fixture').click();
  await page.getByText('TEST FIXTURE').first().waitFor();
  for (let round = 1; round <= 14; round++) { await page.waitForTimeout(520); await tab('Home'); await button('Play match').click(); }
  await page.waitForTimeout(520);
  await tab('Home');
  await button('Finish season').click();
  await page.getByText('Season 2 · Week 1').waitFor();
  await tab('Club');
  check(await page.locator('.plaque').count() > 0, `${tag}: veteran was not inducted`);
  await layout('legacy-fixture');
  await page.reload();
  await page.locator('.clubbar').or(page.locator('nav')).first().waitFor();
  await tab('Home');
  const real = await page.locator('.clubbar').textContent();
  check(real.includes('Season 2') && !real.includes('TEST FIXTURE'), `${tag}: fixture overwrote the real career (${real})`);
  await context.close();
}

await run(375, 812, true);
await run(430, 932, false);
await browser.close();
server.httpServer.close();
console.log(failures.length ? `FAIL\n${failures.join('\n')}` : 'PASS: 375 recruit path and 430 decline path');
process.exit(failures.length ? 1 : 0);
