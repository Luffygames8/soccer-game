// Ordinary career through the real UI at phone widths. No debug hooks. Needs `npm run build` first.
// The browser comes from the pinned `playwright` dev dependency: run `npx playwright install chromium` once.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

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
  const paused = page.locator('.screen .card[role="status"]');
  const offerCards = page.locator('.screen .card.urgent', { hasText: ' offer £' });
  const note = (what) => console.log(`${tag}: ${what}`);
  /** The two stored records, exactly as they sit on the device. */
  const records = () => page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('football-annual', 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const store = db.transaction('career').objectStore('career');
      const current = store.get('current'), backup = store.get('backup');
      store.transaction.oncomplete = () => { db.close(); resolve({ current: current.result, backup: backup.result }); };
    };
  }));
  const saved = async () => JSON.parse((await records()).current);
  const played = (s) => s.fixtures.filter((f) => f.season === s.season && f.result && (f.home === s.userClub || f.away === s.userClub)).length;
  /** Answer what blocks the calendar, the way a manager would from Home. */
  const resolvePause = async () => {
    // Answers within half a second of Play are ignored as part of the same double tap.
    await page.waitForTimeout(520);
    for (let i = 0; i < 12 && await paused.count(); i++) {
      const interview = page.locator('.screen .card.urgent', { hasText: 'then staff handle it' });
      if (await interview.count()) { await interview.first().getByRole('button').first().click(); counts.interviews++; }
      else { await button('Decline all offers').click(); counts.declinedAll++; }
    }
  };
  const counts = { pauses: 0, interviews: 0, declinedAll: 0 };
  /** Press Play from Home, answering any pause on the way, until the result is on screen. */
  const playMatch = async () => {
    for (let i = 0; i < 6; i++) {
      await tab('Home');
      if (await paused.count()) { counts.pauses++; await resolvePause(); }
      await page.waitForTimeout(520);
      await button('Play match').click();
      if (await page.getByRole('heading', { name: 'Full time' }).count()) return;
    }
    throw new Error(`${tag}: could not reach Full time`);
  };
  const finishSeason = async () => {
    for (let i = 0; i < 6; i++) {
      await tab('Home');
      if (await paused.count()) { counts.pauses++; await resolvePause(); }
      await page.waitForTimeout(520);
      await button(/finish season$/i).click();
      if (await page.getByText('Season 2 · Week 1').count()) return;
    }
    throw new Error(`${tag}: could not finish the season`);
  };
  const reloadTwiceUnchanged = async (when) => {
    const before = await records();
    check(!!before.current && !!before.backup, `${tag} ${when}: missing current or backup record`);
    for (let i = 1; i <= 2; i++) {
      await page.reload();
      await page.locator('.clubbar').waitFor();
      await page.waitForTimeout(300);
      const after = await records();
      check(after.current === before.current, `${tag} ${when}: reload ${i} changed 'current'`);
      check(after.backup === before.backup, `${tag} ${when}: reload ${i} changed 'backup'`);
    }
  };
  const importDamaged = async () => {
    const before = await records();
    const broken = JSON.parse(before.current);
    broken.lineup = ['nobody'];
    for (const [label, text] of [['bad-reference', JSON.stringify(broken)], ['truncated', before.current.slice(0, 5000)]]) {
      await tab('Club');
      await button('Settings').click();
      await page.locator('input[type=file]').setInputFiles({ name: `${label}.json`, mimeType: 'application/json', buffer: Buffer.from(text) });
      const alert = page.locator('.screen [role="alert"]');
      await alert.waitFor();
      check((await alert.textContent()).includes('Your current career is unchanged'), `${tag} import ${label}: ${await alert.textContent()}`);
      await alert.scrollIntoViewIfNeeded();
      await layout(`import-${label}`);
      const after = await records();
      check(after.current === before.current && after.backup === before.backup, `${tag} import ${label}: stored career changed`);
    }
    await page.reload();
    await page.locator('.clubbar').waitFor();
    check((await records()).current === before.current, `${tag}: damaged import changed the career after reload`);
  };
  /** Out of window: send scouts, then agree terms with any trialist the screen will accept. */
  const agreeQueuedTrial = async (round) => {
    await tab('Scout');
    const free = page.getByRole('button', { name: /^Send ·/ });
    const regions = await page.locator('.controls select option').allTextContents();
    for (let i = 0; i < 2 && await free.count(); i++) {
      await page.locator('.controls select').selectOption(regions[(round + i) % regions.length]);
      await free.first().click();
    }
    const trialists = page.locator('.screen .row', { hasText: 'trial £' });
    const total = await trialists.count();
    for (let i = 0; i < total; i++) {
      await tab('Scout');
      await trialists.nth(i).click();
      const agree = page.getByRole('button', { name: /^(Agree now, joins next window|Agree senior contract for next window)/ });
      if (!await agree.count() || await agree.first().isDisabled()) continue;
      const who = await page.locator('.identity h2').textContent();
      await agree.first().scrollIntoViewIfNeeded();
      await layout('queue-offer');
      await agree.first().click();
      const done = page.getByText('joins when the window opens');
      await done.waitFor();
      await done.scrollIntoViewIfNeeded();
      await layout('queue-agreed');
      await tab('Home');
      const line = page.getByText('Agreed, joining when the window opens');
      check((await line.textContent()).includes(who.split(' ').pop()), `${tag}: queued signing missing from Home`);
      await line.scrollIntoViewIfNeeded();
      await layout('queue-home');
      check((await saved()).signings?.some((x) => x.status === 'queued'), `${tag}: queued signing not saved`);
      return who;
    }
    return null;
  };

  await page.goto(url);
  await button('Play match').waitFor();
  await layout('home');
  const playBox = await button('Play match').boundingBox();
  check(playBox.y + playBox.height < height - 56, `${tag}: Play match is below the fold`);

  // Club projects: review, back out, and on the decline path buy one and reload.
  await tab('Club');
  await page.getByRole('tab', { name: 'Projects' }).click();
  await layout('projects');
  const before = await records();
  await button('Review regional scouting desk').click();
  await page.getByRole('group', { name: /^Confirm Regional scouting desk/ }).waitFor();
  await layout('project-confirm');
  await button('Keep the money').click();
  check((await records()).current === before.current, `${tag}: cancelling a project changed the career`);
  if (!recruit) {
    await page.locator('.screen select').selectOption('Iberia');
    await button('Review regional scouting desk').click();
    await page.waitForTimeout(520);
    await button(/^Spend £/).click();
    await page.getByText('✓ Built').waitFor();
    await page.reload();
    await page.locator('.clubbar').waitFor();
    await tab('Club');
    await page.getByRole('tab', { name: 'Projects' }).click();
    check((await page.locator('.screen').textContent()).includes('✓ Built · Season 1 · Iberia'), `${tag}: project not shown as built after reload`);
    const bought = await saved();
    check(bought.projects?.length === 1 && bought.txns.filter((t) => t.kind === 'project').length === 1, `${tag}: project not saved exactly once`);
    check(await button('Review academy coaching').isDisabled(), `${tag}: second project offered in the same season`);
    await layout('project-built');
  }
  await tab('Home');

  /** Recruit path: buy coaching, take a place over from the staff, and keep it through a reload. */
  const slots = () => page.locator('.screen .place select');
  const myPlaces = async () => { const s = await saved(); return (s.coaching ?? []).filter((x) => x.clubId === s.userClub && x.season === s.season); };
  const staffSwitch = () => page.getByRole('checkbox', { name: 'Staff choose the places' });
  let coachedId = null;
  if (recruit) {
    await tab('Club');
    await page.getByRole('tab', { name: 'Projects' }).click();
    await button('Review academy coaching').click();
    await page.waitForTimeout(520);
    await button(/^Spend £/).click();
    await page.getByText('✓ Built').waitFor();
    await tab('Academy');
    check(await slots().count() === 2 && (await myPlaces()).length === 2, `${tag}: expected two coaching places`);
    check(await staffSwitch().isChecked(), `${tag}: coaching not delegated to staff at first`);
    await layout('coaching-staff');
    const held = [await slots().nth(0).inputValue(), await slots().nth(1).inputValue()];
    const fit = await slots().nth(0).locator('option').evaluateAll((els) => els.filter((o) => o.value && !o.textContent.includes('injured')).map((o) => o.value));
    coachedId = fit.find((id) => !held.includes(id));
    check(!!coachedId, `${tag}: no third prospect to choose`);
    await slots().nth(0).selectOption(coachedId);
    check(!await staffSwitch().isChecked(), `${tag}: choosing did not take over from the staff`);
    await page.reload();
    await page.locator('.clubbar').waitFor();
    await tab('Academy');
    check(await slots().nth(0).inputValue() === coachedId && !await staffSwitch().isChecked(), `${tag}: chosen place lost on reload`);
    check((await myPlaces()).some((x) => x.personId === coachedId && !x.started), `${tag}: chosen place not saved as open`);
    for (const el of [slots().nth(0), slots().nth(1), page.locator('.screen label.check')]) check((await el.boundingBox()).height >= 44, `${tag}: coaching control under 44px`);
    await layout('coaching-chosen');
    await page.locator('.screen .place').last().scrollIntoViewIfNeeded();
    await layout('coaching-places');
    await page.setViewportSize({ width: 430, height: 932 });
    await layout('coaching-430');
    await page.setViewportSize({ width, height });
    await tab('Home');
  } else {
    await tab('Academy');
    check((await page.locator('.screen').textContent()).includes('Club > Projects'), `${tag}: no pointer to the coaching project`);
    await layout('coaching-none');
    await tab('Home');
  }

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

  // First Play: the calendar stops on an offer that would lapse before the match.
  await tab('Home');
  if (recruit) {
    await tab('Scout');
    await button(/^Send ·/).click();
    await tab('Home');
  }
  const scoutsOut = (await saved()).assignments.length;
  check(recruit ? scoutsOut > 0 : scoutsOut === 0, `${tag}: expected ${recruit ? 'a scout out' : 'no scout out'}, found ${scoutsOut}`);
  await page.waitForTimeout(520);
  // A real double tap: the second lands after the offer cards have replaced what was under the thumb.
  const thumb = await button('Play match').boundingBox();
  const x = thumb.x + thumb.width / 2, y = thumb.y + thumb.height / 2;
  const stoppedClub = (await saved()).userClub;
  await page.touchscreen.tap(x, y);
  await paused.waitFor();
  await page.touchscreen.tap(x, y);
  // The same accident on a phone whose layout puts an answer under the thumb.
  await button('Decline all offers').click();
  await page.waitForTimeout(200);
  const made = (await saved()).bids.filter((o) => o.seller === stoppedClub);
  check(made.length > 0 && made.every((o) => o.status === 'open' && !o.countered), `${tag}: a tap right after Play answered an offer (${made.map((o) => o.status)})`);
  check(await page.getByRole('heading', { name: 'Full time' }).count() === 0, `${tag}: paused Play navigated to Full time`);
  check(await offerCards.count() > 0, `${tag}: no offer card on the pause`);
  for (const text of await offerCards.allTextContents()) check(/Answer by S1 · W\d+: \d+ days left/.test(text), `${tag}: offer card lacks a deadline: ${text}`);
  check(await button('Play match').isDisabled(), `${tag}: Play match enabled while paused`);
  check((await page.locator('.fixture').textContent()).includes('Round 1 of 14'), `${tag}: the fixture moved on while paused`);
  const stopped = await saved();
  check(played(stopped) === 0, `${tag}: a match was played while paused`);
  note(`paused on day ${stopped.day} with ${await offerCards.count()} offer(s), ${stopped.assignments.length} scout(s) out`);
  const shown = await offerCards.allTextContents();
  await layout('paused-top');
  const topBox = await offerCards.first().boundingBox();
  check(topBox && topBox.y >= 0 && topBox.y < height - 56, `${tag}: paused Home does not show the offer at once`);
  await paused.scrollIntoViewIfNeeded();
  await layout('paused-card');
  const tiny = await page.locator('.screen .card.urgent button').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).length);
  check(tiny === 0, `${tag}: ${tiny} pause or offer button(s) under 44px`);

  await reloadTwiceUnchanged('paused');
  await paused.waitFor();
  check(JSON.stringify(await offerCards.allTextContents()) === JSON.stringify(shown), `${tag}: reload changed the paused offers`);
  check(await button('Play match').isDisabled() && played(await saved()) === 0, `${tag}: reload released the pause`);
  await importDamaged();

  if (recruit) {
    // Counter the first offer and accept any other; the new signing is kept.
    for (let i = 0; i < 4 && await offerCards.count(); i++) {
      const card = offerCards.first();
      const counter = card.getByRole('button', { name: /^Ask £/ });
      if ((await card.textContent()).includes(signed)) await card.getByRole('button', { name: 'Decline' }).click();
      else if (i === 0 && await counter.count()) { await counter.click(); note('countered an offer'); }
      else { await card.getByRole('button', { name: 'Accept' }).click(); note('accepted an offer'); }
    }
  } else {
    await button('Decline all offers').click();
    note('declined all offers');
  }
  check(await offerCards.count() === 0 && await paused.count() === 0, `${tag}: pause not cleared`);
  await page.waitForTimeout(520);
  await button('Play match').dblclick();
  await page.getByRole('heading', { name: 'Full time' }).waitFor();
  await layout('match');
  await tab('Home');
  check((await page.locator('.fixture').textContent()).includes('Round 2 of 14'), `${tag}: a double tap did not play exactly one match`);
  await page.reload();
  await button('Play match').waitFor();
  check((await page.locator('.fixture').textContent()).includes('Round 2 of 14'), `${tag}: reload lost the match`);
  await reloadTwiceUnchanged('after match');
  if (recruit) {
    await tab('Academy');
    const row = page.locator('.screen .row', { hasText: 'Locked · training has begun' });
    check(await row.count() > 0 && (await myPlaces()).some((x) => x.personId === coachedId && x.started), `${tag}: chosen place not locked after a match`);
    check(await slots().count() === 2 - await row.count(), `${tag}: a locked place can still be changed`);
    await layout('coaching-locked');
    await tab('Home');
  }

  let queued = null;
  for (let round = 2; round <= 14; round++) {
    await playMatch();
    if (!queued && round <= 6) {
      queued = await agreeQueuedTrial(round);
      if (queued) note(`agreed a queued signing (${queued}) after round ${round}`);
    }
  }
  check(!!queued, `${tag}: no trialist was available for a queued signing in rounds 2-6`);
  await tab('Home');
  await layout('season-end');
  await finishSeason();
  await layout('season-two');
  await page.reload();
  await page.getByText('Season 2 · Week 1').waitFor();
  const award = page.getByRole('button', { name: /Player of the season/ }).first();
  if (await award.count()) { await award.click(); await layout('award'); }
  for (const t of ['Academy', 'Club', 'Scout', 'Squad']) { await tab(t); await layout(t.toLowerCase() + '-s2'); }
  if (recruit) {
    await tab('Academy');
    const past = (await saved()).coaching.find((x) => x.personId === coachedId && x.season === 0);
    const who = (await saved()).people[coachedId];
    // The season end may have promoted or released him: look wherever he is now listed.
    const listed = page.locator('.screen .row:has(.portrait)', { hasText: `${who.first[0]}. ${who.last}` }).first();
    if (who.clubId !== (await saved()).userClub) await page.getByRole('tab', { name: 'Alumni' }).click();
    else if (who.squad === 'senior') await tab('Squad');
    else await page.getByRole('tab', { name: 'Prospects' }).click();
    if (past && await listed.count()) {
      await listed.click();
      await page.getByRole('tab', { name: 'Career' }).click();
      const text = await page.locator('.screen section', { hasText: 'Individual coaching' }).textContent();
      check(/Season 1 (under )?\+0\.\d extra overall/.test(text), `${tag}: coaching history reads ${text}`);
      await layout('coaching-history');
    } else failures.push(`${tag}: no coached prospect to show history for (${who.squad})`);
  }
  await playMatch();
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
  for (let round = 1; round <= 14; round++) await playMatch();
  await finishSeason();
  note(`later pauses ${counts.pauses}, interviews answered ${counts.interviews}, decline-all used ${counts.declinedAll}`);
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
console.log(failures.length ? `FAIL\n${failures.join('\n')}` : 'PASS: 375x812 recruit/counter path (scout out) and 430x932 decline-all path (no scout)');
process.exit(failures.length ? 1 : 0);
