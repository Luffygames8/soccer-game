// Ordinary career through the real UI at phone widths. No debug hooks. Needs `npm run build` first.
// The browser comes from the pinned `playwright` dev dependency: run `npx playwright install chromium` once.
// `--figures` runs only the hidden-rating pairs, and `--webkit` uses WebKit; the other steps are written for Chromium.
import { mkdirSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
import { createServer, preview } from 'vite';
import { patient } from './patient.mjs';
import { listed, rowOf, shownPlayer } from './players.mjs';

// Each browser suite has its own port, and E2E_PORT moves it, so suites can run side by side.
const port = Number(process.env.E2E_PORT ?? 4173);
const server = await preview({ preview: { port, strictPort: true } });
const url = `http://localhost:${port}/`;
const out = 'test-output';
mkdirSync(out, { recursive: true });
const shots = process.env.SHOTS_DIR ?? out;
mkdirSync(shots, { recursive: true });
// The simulation's own selling rule, so the offer test picks a player whose club will hear one.
const sim = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' });
const { sellError } = await sim.ssrLoadModule('/src/sim/market.ts');
const browser = await (process.argv.includes('--webkit') ? webkit : chromium).launch();
const failures = [];
const check = (ok, what) => { if (!ok) failures.push(what); };

async function run(width, height, recruit) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'allow' });
  // Clubs bid on their own days, so the career is pinned to one where one offer is due before round 1
  // and no second club bids before kick-off. (A second bid rightly pauses Play again.)
  await context.addInitScript(() => { crypto.getRandomValues = (a) => { a[0] = 5 * 2; return a; }; });
  const page = patient(await context.newPage());
  let asked = '';
  page.on('dialog', (d) => { asked = d.message(); d.accept(); });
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
    if (shot) await page.screenshot({ path: `${shots}/${tag}-${name}.png` });
  };
  const tab = (name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
  const button = (name) => page.getByRole('button', { name }).first();
  const paused = page.locator('.screen .card.urgent[role="status"]');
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
      // A talk or an interview: take its first answer, which for a talk is the promise.
      if (await interview.count()) { await interview.first().locator('.options button').first().click(); counts.interviews++; }
      else { await button('Decline all offers').click(); counts.declinedAll++; }
      // A second answer straight after the first is ignored too.
      await page.waitForTimeout(520);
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
  /** A player's illustrated timeline, then an academy release followed on the Alumni tab, both kept through a reload. */
  const careerStories = async () => {
    const sized = async (locator, what) => check(await locator.evaluateAll((els) => els.every((e) => e.getBoundingClientRect().height >= 44)), `${tag}: ${what} under 44px`);
    const rows = page.locator('.screen button.row:has(.portrait)');
    const called = (p) => `${p.first[0]}. ${p.last}`;
    const storyOf = async (from, p) => {
      await tab(from);
      if (from === 'Academy') await page.getByRole('tab', { name: 'Prospects' }).click();
      await rows.filter({ hasText: called(p) }).first().click();
      // A starter's row opens the swap list first.
      if (await button('Open profile').count()) await button('Open profile').click();
      await page.getByRole('tab', { name: 'Career' }).click();
      return page.locator('.screen section', { hasText: 'Career story' });
    };
    let s = await saved();
    const debutant = Object.values(s.people).find((p) => p.clubId === s.userClub && p.squad === 'senior' && s.milestones.some((m) => m.personId === p.id && m.type === 'debut'));
    if (debutant) {
      const part = await storyOf('Squad', debutant);
      check(await part.locator('li.key', { hasText: 'First-team debut' }).count() === 1, `${tag}: debut not marked as a key moment`);
      check(await part.locator('h3').count() > 0 && await page.locator('.screen section', { hasText: 'Career totals' }).count() === 1, `${tag}: seasons or totals missing`);
      const before = await part.textContent();
      await part.locator('li.key').first().scrollIntoViewIfNeeded();
      await layout('career-story');
      await page.reload();
      await page.locator('.clubbar').waitFor();
      check(await (await storyOf('Squad', debutant)).textContent() === before, `${tag}: career story changed on reload`);
    } else note('no debut recorded for a current senior, timeline key moment not checked');

    s = await saved();
    const kids = Object.values(s.people).filter((p) => p.clubId === s.userClub && p.squad === 'academy');
    let gone;
    for (const kid of kids) {
      await tab('Academy');
      await page.getByRole('tab', { name: 'Prospects' }).click();
      await rows.filter({ hasText: called(kid) }).first().click();
      await page.getByRole('tab', { name: 'Overview' }).click();
      if (await button('Release').isDisabled()) continue;
      await button('Release').click();
      await page.waitForTimeout(400);
      if ((await saved()).people[kid.id].clubId !== s.userClub) { gone = kid; break; }
    }
    if (!gone) { failures.push(`${tag}: no academy player could be released for the alumni check`); return; }
    const alumniTab = async () => {
      await tab('Academy');
      await page.getByRole('tab', { name: 'Alumni' }).click();
      return page.locator('.screen section', { hasText: 'Alumni' }).last();
    };
    let list = await alumniTab();
    const panel = page.locator('.screen .recognition');
    check(await panel.count() === 1 && (await panel.textContent()).includes('no gameplay bonus'), `${tag}: recognition panel missing`);
    check(await list.locator('button.row', { hasText: called(gone) }).count() === 1 || await list.getByText(/And \d+ more/).count() === 1, `${tag}: released player not among alumni`);
    check(await list.locator('button.row').count() <= 30, `${tag}: alumni list not capped`);
    await sized(list.locator('button.row'), 'alumni rows');
    const text = await list.textContent();
    await layout('alumni');
    await page.reload();
    await page.locator('.clubbar').waitFor();
    list = await alumniTab();
    check(await list.textContent() === text, `${tag}: alumni changed on reload`);
    await list.locator('button.row').first().click();
    await page.getByRole('tab', { name: 'Career' }).click();
    check(await page.locator('.screen ol.story li').count() > 0, `${tag}: alumnus has no career story`);
    await layout('alumnus-story');
    await tab('Club');
    await page.getByRole('tab', { name: 'Legacy' }).click();
    const link = button('Follow your academy graduates');
    await sized(link, 'alumni link');
    await link.click();
    check(await page.locator('.screen .recognition').count() === 1, `${tag}: Club link did not open Alumni`);
    await page.getByRole('tab', { name: 'Prospects' }).click();
  };
  const reloadTwiceUnchanged = async (when) => {
    await page.settled();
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
    // A region with no unseen names keeps its button disabled, so only open ones count.
    const free = page.locator('.screen button:enabled', { hasText: /^Send ·/ });
    const regions = await page.locator('.controls select option').allTextContents();
    for (let i = 0; i < 2; i++) {
      await page.locator('.controls select').selectOption(regions[(round + i) % regions.length]);
      if (await free.count()) await free.first().click();
    }
    const trialists = page.locator('.screen .row', { hasText: 'trial £' });
    const total = await trialists.count();
    for (let i = 0; i < total; i++) {
      await tab('Scout');
      await trialists.nth(i).click();
      const agree = page.getByRole('button', { name: /^(Agree now, joins next window|Agree senior contract for next window)/ });
      if (!await agree.count()) continue;
      const wageField = page.getByLabel('Weekly wage (£ per week)');
      check(await wageField.inputValue() === '' && await agree.first().isDisabled(), `${tag}: signing not blank and disabled before a wage is typed`);
      await wageField.fill('8000');
      if (await agree.first().isDisabled()) continue;
      const who = await page.locator('.identity h2').textContent();
      await agree.first().scrollIntoViewIfNeeded();
      await layout('queue-offer');
      asked = '';
      await agree.first().click();
      check(/You commit £[\d,]+ fee and £8,000 a week\. Contract: the season they join, then 2 more\./.test(asked), `${tag}: agreeing did not state the terms first (${asked})`);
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

  /** The Academy competition tab: results, table, your players, leaders and past seasons, read against the stored career. */
  const competition = async (label) => {
    await tab('Academy');
    await page.getByRole('tab', { name: 'Competition' }).click();
    const s = await saved();
    const mine = Object.values(s.people).filter((p) => p.youth?.some((l) => l.season === s.season && l.clubId === s.userClub));
    const part = (title) => page.locator('.screen section', { has: page.getByRole('heading', { name: title }) });
    check(await part('Academy table').locator('tbody tr').count() === s.fixtureClubs.length && await part('Academy table').locator('tr.active').count() === 1, `${tag} ${label}: academy table wrong`);
    check(await part('Your players this season').locator('button.row').count() === mine.length, `${tag} ${label}: academy players missing`);
    for (const el of await page.locator('.screen button').all()) check((await el.boundingBox()).height >= 44, `${tag} ${label}: competition target under 44px`);
    check(!/undefined|NaN/.test(await page.locator('.screen').textContent()), `${tag} ${label}: competition text broken`);
    await layout(`competition-${label}`);
    await part('Your players this season').scrollIntoViewIfNeeded();
    await layout(`competition-${label}-players`);
    await part('Past seasons').scrollIntoViewIfNeeded();
    await layout(`competition-${label}-past`);
    return { s, mine, part };
  };

  /** The Academy screen remembers its tab; later steps expect the first one. */
  const leaveCompetition = async () => {
    await tab('Academy');
    await page.getByRole('tab', { name: 'Prospects' }).click();
    await tab('Home');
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
  let droppedId = null;
  /** What is stored about the places and who chooses them. */
  const places = async () => { const s = await saved(); return JSON.stringify([(s.coaching ?? []).map((x) => [x.personId, x.from]), s.delegation.coaching ?? null]); };
  const asking = page.locator('.screen [role="group"][aria-label^="Confirm change to place"]');
  const answer = (name) => asking.getByRole('button', { name, exact: true });
  const confirmFits = async (name) => {
    for (const el of await asking.getByRole('button').all()) check((await el.boundingBox()).height >= 44, `${tag}: confirm button under 44px`);
    for (const [w, h] of [[375, 812], [430, 932]]) {
      await page.setViewportSize({ width: w, height: h });
      await asking.scrollIntoViewIfNeeded();
      await layout(`${name}-${w}`);
    }
    await page.setViewportSize({ width, height });
  };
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
    droppedId = held[0];
    const untouched = await places();
    // Ask first; cancelling writes nothing and leaves the staff in charge.
    await slots().nth(0).selectOption(coachedId);
    await asking.waitFor();
    const out = (await saved()).people[held[0]];
    check((await asking.textContent()).includes(`${out.first[0]}. ${out.last} loses their place`), `${tag}: confirmation does not name who loses the place`);
    check(await asking.evaluate((el) => el === document.activeElement), `${tag}: confirmation did not take focus`);
    check(await places() === untouched && await staffSwitch().isChecked(), `${tag}: a preview was saved`);
    for (const name of ['Cancel', 'Confirm']) {
      check(await answer(name).evaluate((el) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el; }), `${tag}: ${name} is covered when the question opens`);
    }
    await confirmFits('coaching-confirm');
    await answer('Cancel').click();
    check(await asking.count() === 0 && await slots().nth(0).inputValue() === held[0], `${tag}: cancel did not restore the place`);
    check(await slots().nth(0).evaluate((el) => el === document.activeElement), `${tag}: cancel did not return focus`);
    check(await places() === untouched && await staffSwitch().isChecked(), `${tag}: cancel changed the places or delegation`);
    await page.reload();
    await page.locator('.clubbar').waitFor();
    await tab('Academy');
    check(await places() === untouched && await staffSwitch().isChecked(), `${tag}: cancel changed the career after reload`);
    // "No one" asks too, and leaving the screen drops the question.
    await slots().nth(1).selectOption('');
    await asking.waitFor();
    await tab('Home');
    await tab('Academy');
    check(await asking.count() === 0 && await slots().nth(1).inputValue() === held[1] && await places() === untouched, `${tag}: leaving did not discard the preview`);
    const kept = (await myPlaces()).find((x) => x.personId === held[1]).from;
    await slots().nth(0).selectOption(coachedId);
    await answer('Confirm').click();
    check(!await staffSwitch().isChecked(), `${tag}: choosing did not take over from the staff`);
    check((await myPlaces()).find((x) => x.personId === held[1])?.from === kept, `${tag}: a swap changed the other player's date`);
    await page.reload();
    await page.locator('.clubbar').waitFor();
    await tab('Academy');
    check(await slots().nth(0).inputValue() === coachedId && !await staffSwitch().isChecked(), `${tag}: chosen place lost on reload`);
    // Handing the choice back asks first when it would drop a name; cancelling saves nothing.
    const mine = JSON.stringify(await myPlaces());
    await staffSwitch().click();
    const handing = page.getByRole('group', { name: 'Confirm handing the choice to the staff' });
    await handing.waitFor();
    await handing.getByRole('button', { name: 'Cancel' }).click();
    check(JSON.stringify(await myPlaces()) === mine && !await staffSwitch().isChecked(), `${tag}: cancelling the hand-back changed the career`);
    check((await myPlaces()).some((x) => x.personId === coachedId && !x.started), `${tag}: chosen place not saved as open`);
    check(await places() !== untouched && (await myPlaces()).find((x) => x.personId === held[1])?.from === kept, `${tag}: the other player's date was lost on reload`);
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
    const signing = button(/^Sign to/);
    if ((await signing.textContent()).startsWith('Sign to senior')) await page.getByLabel('Weekly wage (£ per week)').fill('8000');
    await signing.click();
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

  if (recruit) {
    // Later in the season the dates differ: naming a dropped player again is new, the other keeps theirs.
    await tab('Academy');
    const other = (await slots().nth(0).inputValue()) === coachedId ? 1 : 0;
    const from = async (id) => (await myPlaces()).find((x) => x.personId === id)?.from;
    const first = await from(coachedId);
    await slots().nth(other).selectOption(droppedId);
    await answer('Confirm').click();
    const day = (await saved()).day;
    check(day > first, `${tag}: no later day to test a fresh start (day ${day}, from ${first})`);
    await page.reload();
    await page.locator('.clubbar').waitFor();
    check(await from(coachedId) === first && await from(droppedId) === day, `${tag}: dates wrong after a later swap (${await from(coachedId)}, ${await from(droppedId)}, day ${day})`);
    await tab('Home');
  }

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
  {
    const { s, mine, part } = await competition('round1');
    check(mine.length > 0 && Object.keys(s.youth?.results ?? {}).length === s.fixtureClubs.length / 2, `${tag}: the academies did not play one round`);
    check(await part('Results and fixtures').locator('.row', { hasText: /(Won|Drew|Lost) \d/ }).count() === 1, `${tag}: academy result not shown`);
    check((await part('League leaders').textContent()).includes('No one has played 7 matches yet'), `${tag}: leaders named after one match`);
    const before = await part('Academy table').textContent();
    await page.reload();
    await page.locator('.clubbar').waitFor();
    const again = await competition('reloaded');
    check(await again.part('Academy table').textContent() === before, `${tag}: academy table changed on reload`);
    await again.part('Your players this season').locator('button.row').first().click();
    check((await page.locator('.screen').textContent()).includes('Too few matches to judge') === ((await page.getByRole('button', { name: 'Promote to senior squad' }).count()) > 0), `${tag}: promotion note wrong after one match`);
    await page.getByRole('tab', { name: 'Career' }).click();
    check(await page.locator('.screen section', { hasText: 'Academy record' }).locator('tbody tr').count() === 1, `${tag}: academy record missing on the player page`);
    await layout('academy-record');
    await leaveCompetition();
  }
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
    if (round === 9) {
      const { part } = await competition('leaders');
      check(await part('League leaders').locator('button.row').count() > 0, `${tag}: no academy leaders after nine rounds`);
      await part('League leaders').scrollIntoViewIfNeeded();
      await layout('competition-leaders-list');
      await leaveCompetition();
    }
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
  {
    const { s, part } = await competition('season-two');
    const best = s.youthHistory?.[0]?.best;
    check(!!best && (await part('Past seasons').textContent()).includes('Season 1'), `${tag}: past academy season not shown`);
    if (best) {
      await part('Past seasons').locator('button.row').first().click();
      await page.getByRole('tab', { name: 'Career' }).click();
      const honour = page.locator('.screen .timeline li', { hasText: 'Academy Player of the Season' });
      check(await honour.count() === 1, `${tag}: academy honour not listed in milestones`);
      await honour.scrollIntoViewIfNeeded();
      await layout('academy-honour');
    }
    await leaveCompetition();
  }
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

  await careerStories();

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

/** Regional trial with a desk: search, pause, results, follow-up, and an offer due the same day. */
async function scoutingTrial(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'allow' });
  // A career where no computer club bids before the first match, so the report is what stops Play.
  await context.addInitScript(() => { crypto.getRandomValues = (a) => { a[0] = 2 * 2; return a; }; });
  const page = patient(await context.newPage());
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => failures.push(`${width} scouting: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') failures.push(`${width} scouting: console ${m.text()}`); });
  const tag = `${width}-scouting`;
  const tab = (name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
  const button = (name) => page.getByRole('button', { name }).first();
  const saved = () => page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('football-annual', 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('career');
      const current = tx.objectStore('career').get('current');
      tx.oncomplete = () => { db.close(); resolve(JSON.parse(current.result)); };
    };
  }));
  const layout = async (name) => {
    const bad = await page.evaluate(() => {
      const main = document.querySelector('.screen');
      return {
        overflow: main.scrollWidth > main.clientWidth,
        clipped: [...main.querySelectorAll('button, .col, h1, h2, b, small')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent.slice(0, 30)),
        small: [...main.querySelectorAll('.search-back button, .follow button, .send button, label.check, .card.urgent button, .found .row')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).map((e) => e.textContent.slice(0, 20)),
      };
    });
    check(!bad.overflow, `${tag} ${name}: horizontal overflow`);
    check(!bad.clipped.length, `${tag} ${name}: clipped ${bad.clipped.slice(0, 4).join(' | ')}`);
    check(!bad.small.length, `${tag} ${name}: targets under 44px ${bad.small.slice(0, 4).join(' | ')}`);
    await page.screenshot({ path: `${shots}/${tag}-${name}.png` });
  };
  const reload = async () => { await page.reload(); await page.locator('.clubbar').or(page.locator('nav')).first().waitFor(); };
  const results = page.locator('.screen section', { has: page.getByRole('heading', { name: 'Search results' }) });
  const card = page.locator('.screen .search-back');
  const pauseBox = () => page.getByRole('checkbox', { name: 'Pause Play when a search returns names' });

  await page.goto(url);
  await button('Play match').waitFor();
  await tab('Club');
  await page.getByRole('tab', { name: 'Projects' }).click();
  await page.locator('.screen select').selectOption('Home counties');
  await button('Review regional scouting desk').click();
  await page.waitForTimeout(520);
  await button(/^Spend £/).click();
  await page.getByText('✓ Built').waitFor();

  await tab('Scout');
  await page.locator('.controls select').selectOption('Home counties');
  check(!await pauseBox().isChecked(), `${tag}: report pause not off by default`);
  check((await page.locator('.send small').allTextContents()).every((t) => t === 'Report due S1 · W1 · 6 days'), `${tag}: due date beside Send is wrong`);
  await pauseBox().check();
  await layout('booking');
  await button(/^Send ·/).click();
  await button(/^Send ·/).click();
  const booked = await saved();
  check(booked.pauseReports === true && booked.assignments.length === 2, `${tag}: pause choice or two searches not saved`);

  await tab('Home');
  await page.waitForTimeout(520);
  await button('Play match').click();
  await card.waitFor();
  const stopped = await saved();
  check(stopped.day === 6 && !stopped.fixtures.some((f) => f.result), `${tag}: Play did not pause on the report day before the match (day ${stopped.day})`);
  check(stopped.finds?.length === 2 && await card.count() === 1, `${tag}: two searches not combined into one card`);
  const names = stopped.finds.flatMap((f) => f.personIds).map((id) => `${stopped.people[id].first} ${stopped.people[id].last}`);
  const told = await card.textContent();
  check(names.every((n) => told.includes(n)), `${tag}: card does not name everyone found: ${told}`);
  await layout('search-back');
  await reload();
  await card.waitFor();

  // Saved-state injection: an offer due today, and one found name that has since become unavailable.
  const edited = await saved();
  const mine = Object.values(edited.people).find((p) => p.clubId === edited.userClub && p.squad === 'senior');
  const bidId = `b${++edited.serial}`;
  // Clubs bid on their own days, so a real offer may also be open. This step is about the injected one alone.
  edited.bids = edited.bids.filter((b) => b.status !== 'open');
  edited.bids.push({ id: bidId, day: edited.day, deadline: edited.day, personId: mine.id, buyer: edited.fixtureClubs.find((c) => c !== edited.userClub), seller: edited.userClub,
    fee: 10_000_000, wage: 100_000, countered: false, status: 'open', reason: 'e2e offer', dossier: { estimate: 60, appeal: 50, standing: 50, market: 10_000_000 } });
  const gone = edited.finds[1].personIds[0];
  edited.people[gone].squad = 'free';
  await tab('Club');
  await button('Settings').click();
  await page.locator('input[type=file]').setInputFiles({ name: 'same-day.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(edited)) });
  const refused = page.locator('.screen [role="alert"]');
  await card.or(refused).first().waitFor();
  if (await refused.count()) throw new Error(`${tag}: injected save refused: ${await refused.textContent()}`);
  await card.waitFor({ timeout: 5000 });
  const offer = page.locator('.screen .card.urgent', { hasText: ' offer £' });
  check((await offer.textContent()).includes('0 days left'), `${tag}: same-day offer not shown beside the results`);
  check(await button('Play match').isDisabled(), `${tag}: Play enabled with an offer due today`);
  await layout('same-day-offer');
  await offer.getByRole('button', { name: 'Decline', exact: true }).click();
  check((await saved()).bids.find((b) => b.id === bidId).status === 'rejected', `${tag}: same-day offer could not be answered`);
  check(await card.count() === 1 && await button('Play match').isEnabled(), `${tag}: answering the offer lost the results card or left Play blocked`);

  await card.getByRole('button', { name: 'Open Scout' }).click();
  const follow = results.getByRole('button', { name: /^Follow up/ });
  check(await follow.count() === 4, `${tag}: expected four follow-ups, found ${await follow.count()}`);
  check(await follow.nth(2).isDisabled() && (await results.textContent()).includes('No longer available to follow'), `${tag}: unavailable follow-up lacks a visible reason`);
  check(/£\S+ · report due S\d+ · W\d+/.test(await follow.first().textContent()), `${tag}: follow-up lacks fee or due date`);
  await layout('results');
  await results.locator('.found .row').last().click();
  await page.getByRole('heading', { name: 'Scout report' }).waitFor();
  await page.getByRole('button', { name: 'Back' }).click();
  check(await follow.count() === 4, `${tag}: Back did not return to the results`);
  await reload();
  await tab('Scout');
  check(await follow.count() === 4, `${tag}: results lost on reload`);

  const before = await saved();
  const chosen = before.finds[0].personIds[0];
  await follow.first().dblclick();
  const after = await saved();
  check(after.assignments.length === 1 && after.assignments[0].personId === chosen, `${tag}: follow-up not booked exactly once`);
  check(after.txns.length === before.txns.length + 1, `${tag}: follow-up charged ${after.txns.length - before.txns.length} times`);
  check(await follow.count() === 2, `${tag}: the sent scout's list did not close`);
  await reload();
  await tab('Scout');
  check(await follow.count() === 2 && (await saved()).assignments[0]?.personId === chosen && await pauseBox().isChecked(), `${tag}: follow-up state lost on reload`);
  await layout('followed');

  await tab('Home');
  for (let i = 0; i < 5 && !await page.getByRole('heading', { name: 'Full time' }).count(); i++) {
    await tab('Home');
    // Answers within half a second of Play are ignored as part of the same double tap.
    await page.waitForTimeout(520);
    if (await button('Decline all offers').count()) await button('Decline all offers').click();
    await page.waitForTimeout(520);
    await button('Play match').click();
  }
  await page.getByRole('heading', { name: 'Full time' }).waitFor({ timeout: 5000 });
  await tab('Home');
  check(await card.count() === 0, `${tag}: search card still up after the match`);
  await context.close();
}

/**
 * Scouting must be the only route to a price or wage. Two copies of one ordinary save differ only in the
 * hidden skills and salary of an unscouted senior (and the skills of an unscouted trialist); their screens must
 * be the same. A second pair share one scouting report and differ only in salary.
 */
async function hiddenFigures(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'allow' });
  const page = patient(await context.newPage());
  const asked = [];
  let answer = true;
  page.on('dialog', (d) => { asked.push(d.message()); if (answer) d.accept(); else d.dismiss(); });
  page.on('pageerror', (e) => failures.push(`${width} figures: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') failures.push(`${width} figures: console ${m.text()}`); });
  const tag = `${width}-figures`;
  const tab = (name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
  const button = (name) => page.getByRole('button', { name }).first();
  const screen = page.locator('.screen');
  const toast = page.locator('.toast');
  const stored = () => page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('football-annual', 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction('career');
      const current = tx.objectStore('career').get('current');
      tx.oncomplete = () => { req.result.close(); resolve(current.result); };
    };
  }));
  const saved = async () => JSON.parse(await stored());
  const loaded = async () => { await page.locator('.clubbar').waitFor(); await page.waitForTimeout(300); };
  const load = async (state) => {
    if (await toast.count()) await toast.click();
    await tab('Club');
    await button('Settings').click();
    await page.locator('input[type=file]').setInputFiles({ name: 'copy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(state)) });
    await loaded();
    check((await saved()).people[senior].skills[0] === state.people[senior].skills[0], `${tag}: copy not loaded`);
  };
  const shoot = async (name) => {
    const bad = await page.evaluate(() => {
      const main = document.querySelector('.screen');
      return {
        overflow: main.scrollWidth > main.clientWidth,
        clipped: [...main.querySelectorAll('button, .col, dd, dd .est, h1, h2, b, label')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent.slice(0, 30)),
        small: [...main.querySelectorAll('button, input')].filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent.slice(0, 20)),
      };
    });
    check(!bad.overflow, `${tag} ${name}: horizontal overflow`);
    check(!bad.clipped.length, `${tag} ${name}: clipped ${bad.clipped.slice(0, 4).join(' | ')}`);
    check(!bad.small.length, `${tag} ${name}: targets under 44px ${bad.small.slice(0, 4).join(' | ')}`);
    await page.screenshot({ path: `${shots}/${tag}-${name}.png` });
  };

  await page.goto(url);
  await button('Play match').waitFor();
  const base = await saved();
  const age = (p) => Math.floor((base.day - p.born) / 364);
  const people = Object.values(base.people).filter((p) => !p.league && !base.dossiers[p.id]).sort((a, b) => a.id.localeCompare(b.id));
  const shortlisted = (id) => ({ personId: id, knowledge: 0.15, lastObserved: base.day, observations: [], attrs: null, estimate: null, strength: 'Unknown', risk: 'Unknown', shortlisted: true });
  // Each is given a namesake who is listed first, so a check that goes by name opens the wrong player.
  const others = people.filter((p) => p.squad === 'senior' && p.clubId !== base.userClub && !p.temporary);
  const firstClub = others.map((p) => p.clubId).sort((a, b) => a.localeCompare(b))[0];
  const senior = others.find((p) => p.clubId !== firstClub && !sellError(base, p)).id;
  const pool = people.filter((p) => p.squad === 'pool');
  const trial = (pool.slice(1).find((p) => age(p) >= 19) ?? pool.slice(1).find((p) => age(p) >= 17)).id;
  const twins = { [senior]: others.find((p) => p.clubId === firstClub).id, [trial]: pool[0].id };
  for (const [id, twin] of Object.entries(twins)) Object.assign(base.people[twin], { first: base.people[id].first, last: base.people[id].last });
  // Shortlisting is what lists an unwatched trialist: a file with no estimate.
  for (const id of [trial, twins[trial]]) base.dossiers[id] = shortlisted(id);
  const copy = (level) => {
    const s = structuredClone(base);
    for (const id of [senior, trial]) s.people[id].skills = s.people[id].skills.map(() => level);
    s.people[senior].contract.wage = level * 100_000;
    return s;
  };
  const open = async (id) => {
    await tab('Scout');
    await page.getByRole('tab', { name: id === senior ? 'League' : base.dossiers[id].shortlisted ? 'Shortlist' : 'Prospects' }).click();
    const row = await rowOf(page, id);
    const ids = await listed(page);
    // Until a report lands, which moves its player up the list.
    if (!base.dossiers[id] || !(await saved()).dossiers[id]?.estimate) check(ids.indexOf(twins[id]) >= 0 && ids.indexOf(twins[id]) < ids.indexOf(id), `${tag}: the namesake is not listed first, so this proves nothing`);
    await row.click();
    check(await shownPlayer(page) === id, `${tag}: opened the wrong player`);
  };
  /** Everything the three views render, with each control's state. */
  const snapshot = async () => {
    const views = {};
    for (const view of ['Attributes', 'Career', 'Overview']) {
      await page.getByRole('tab', { name: view }).click();
      views[view] = await page.evaluate(() => {
        const main = document.querySelector('.screen');
        return {
          text: main.innerText, markup: main.innerHTML,
          controls: [...main.querySelectorAll('button, input, select')].map((e) => [e.textContent, e.getAttribute('aria-label'), e.disabled, e.value]),
        };
      });
    }
    return views;
  };

  const seen = [];
  for (const level of [60, 75]) {
    await load(copy(level));
    const one = {};
    for (const [label, id] of [['senior', senior], ['trial', trial]]) {
      await open(id);
      one[label] = await snapshot();
      await page.reload();
      await loaded();
      await open(id);
      check(JSON.stringify(await snapshot()) === JSON.stringify(one[label]), `${tag} ${label} ${level}: reload changed the screen`);
      await shoot(`${label}-unscouted-${level}`);
    }
    seen.push(one);
  }
  for (const label of ['senior', 'trial']) {
    for (const view of ['Overview', 'Attributes', 'Career']) {
      check(JSON.stringify(seen[0][label][view]) === JSON.stringify(seen[1][label][view]), `${tag}: hidden skills change the unscouted ${label} ${view}`);
    }
    check(seen[0][label].Overview.text.includes('Scout for an estimate'), `${tag}: no prompt to scout on the ${label}`);
    check(!seen[0][label].Overview.text.includes('/wk'), `${tag}: a wage shown for an unscouted ${label}`);
  }

  // One report, two salaries: the profile, the comparison and the confirmation must not differ.
  const scouted = [];
  for (const wage of [600_000, 7_700_000]) {
    const state = copy(65);
    state.people[senior].contract.wage = wage;
    state.dossiers[senior] = { personId: senior, knowledge: 0.5, lastObserved: state.day, observations: [], attrs: state.people[senior].skills.map(() => 64), estimate: { current: 64, low: 60, high: 68, potLow: 62, potHigh: 74 }, strength: 'Passing', risk: 'Pace', shortlisted: true };
    await load(state);
    await tab('Scout');
    await page.getByRole('tab', { name: 'Shortlist' }).click();
    await (await rowOf(page, senior)).click();
    const profile = (await snapshot()).Overview;
    await button('Compare').click();
    const compare = await screen.innerText();
    await shoot(`compare-salary-${wage}`);
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByLabel('Fee (£m)').fill('1');
    await page.getByLabel('Weekly wage (£ per week)').fill('5000');
    answer = false;
    await page.locator('.screen button.primary', { hasText: 'Offer' }).click();
    answer = true;
    scouted.push({ profile, compare, confirm: asked.at(-1) });
    await shoot(`senior-scouted-${wage}`);
  }
  for (const part of ['profile', 'compare', 'confirm']) {
    check(JSON.stringify(scouted[0][part]) === JSON.stringify(scouted[1][part]), `${tag}: salary changes the scouted ${part}`);
  }
  const printed = JSON.stringify(scouted).match(/.{0,60}(£6,000|£77,000).{0,30}/i);
  check(/wage est\./i.test(scouted[0].profile.text) && !printed, `${tag}: another club's salary is printed (${printed?.[0] ?? 'no estimate label'})`);

  // Offers made blind, on both profiles: cancelled, over the cap, sent with too low a wage, tapped twice.
  // The club is made rich enough to fund any fee, and its own players in that role weak enough that the
  // answer cannot turn on who the target would have to displace.
  const rich = (level) => {
    const s = copy(level);
    s.clubs[s.userClub].cash = 100_000_000_000;
    s.clubs[s.userClub].board = 100_000_000_000;
    for (const p of Object.values(s.people)) if (p.clubId === s.userClub && p.role === s.people[senior].role) p.skills = p.skills.map(() => 40);
    return s;
  };
  const wageField = () => page.getByLabel('Weekly wage (£ per week)');
  const feeField = () => page.getByLabel('Fee (£m)');
  const offer = () => page.locator('.screen button.primary', { hasText: /offer/i });
  const sign = () => page.getByRole('button', { name: /^(Sign to senior squad|Sign straight to senior squad)/ });
  const pausedCard = page.locator('.screen .refusal[role="status"]');
  const bidsFor = async (id) => (await saved()).bids.filter((b) => b.personId === id);
  const told = [];
  for (const level of [60, 75]) {
    const log = {};
    await load(rich(level));
    await open(senior);
    check(await feeField().inputValue() === '' && await wageField().inputValue() === '' && await offer().isDisabled(), `${tag}: offer not blank at first`);
    await feeField().fill('200');
    check(await offer().isDisabled(), `${tag}: offer enabled without a wage`);
    await wageField().fill('100000');
    let before = await stored();
    answer = false;
    await offer().click();
    log.cancelled = asked.at(-1);
    check(log.cancelled.endsWith('If accepted you commit a £200,000,000 fee and £100,000 a week. Contract: the season they join, then 3 more.'), `${tag}: offer terms not stated (${log.cancelled})`);
    check(await stored() === before, `${tag}: a cancelled offer changed the career`);
    check(!(await screen.textContent()).includes('£100,000 a week'), `${tag}: binding wage left on the page`);
    answer = true;
    await offer().click();
    await toast.waitFor();
    log.overCap = await toast.textContent();
    check(log.overCap.includes('would break the wage cap') && await stored() === before, `${tag}: wage-cap refusal not explained (${log.overCap})`);
    await shoot(`offer-over-cap-${level}`);
    await toast.click();
    await wageField().fill('50');
    const shownBefore = asked.length;
    await offer().click();
    await pausedCard.waitFor();
    check(await pausedCard.evaluate((el) => el === document.activeElement), `${tag}: refusal did not take focus`);
    // The second tap of a double tap, landing where the button still is.
    await offer().click({ force: true });
    check(asked.length === shownBefore + 1 && (await bidsFor(senior)).length === 1 && (await bidsFor(senior))[0].status === 'rejected', `${tag}: a double tap did not send exactly one offer`);
    check(await offer().isDisabled(), `${tag}: offer enabled while talks are paused`);
    log.paused = await pausedCard.textContent();
    check(/turned down your terms\. They will talk again from S1 · W2 \(7 days\)/.test(log.paused), `${tag}: pause not stated (${log.paused})`);
    await page.reload();
    await loaded();
    await open(senior);
    await feeField().fill('200');
    await wageField().fill('50000');
    check(await pausedCard.textContent() === log.paused && await offer().isDisabled(), `${tag}: pause lost on reload`);
    check(await page.getByRole('button', { name: /^Scout( again)? ·/ }).isEnabled() && await button(/shortlist/i).isEnabled(), `${tag}: pause blocked scouting or shortlisting`);
    await page.reload();
    await loaded();
    await open(senior);
    log.senior = await snapshot();
    await pausedCard.scrollIntoViewIfNeeded();
    await shoot(`offer-paused-${level}`);

    await load(rich(level));
    await open(trial);
    check(await wageField().inputValue() === '' && await sign().isDisabled(), `${tag}: signing not blank at first`);
    before = await stored();
    await wageField().fill('100000');
    log.trialOverCap = await screen.innerText();
    check(await sign().isDisabled() && log.trialOverCap.includes('No room under the weekly wage cap'), `${tag}: trial wage-cap refusal not shown`);
    await shoot(`sign-over-cap-${level}`);
    await wageField().fill('50');
    answer = false;
    await sign().click();
    log.trialCancelled = asked.at(-1);
    check(/You commit £[\d,]+ fee and £50 a week\. Contract: the season they join, then 2 more\./.test(log.trialCancelled) && await stored() === before, `${tag}: signing terms not asked first (${log.trialCancelled})`);
    answer = true;
    const count = asked.length;
    await sign().dblclick();
    await pausedCard.waitFor();
    const after = await saved();
    check(asked.length === count + 1 && after.people[trial].squad === 'pool' && after.cooldowns[`wage:${trial}`] === after.day, `${tag}: refused signing wrong or repeated`);
    check(await toast.count() === 0 && await sign().isDisabled(), `${tag}: signing enabled while talks are paused`);
    await page.reload();
    await loaded();
    await open(trial);
    await wageField().fill('8000');
    check(await pausedCard.count() === 1 && await sign().isDisabled(), `${tag}: trial pause lost on reload`);
    await page.reload();
    await loaded();
    await open(trial);
    log.trial = await snapshot();
    await pausedCard.scrollIntoViewIfNeeded();
    await shoot(`sign-paused-${level}`);
    told.push(log);
  }
  for (const key of Object.keys(told[0])) check(JSON.stringify(told[0][key]) === JSON.stringify(told[1][key]), `${tag}: hidden skills change what follows a blind offer (${key})`);

  // Accepted offers, tapped twice: one fee, one contract, at exactly the typed wage.
  await load(rich(75));
  await open(senior);
  await feeField().fill('200');
  await wageField().fill('20000');
  await offer().dblclick();
  let done = await saved();
  check(done.bids.filter((b) => b.personId === senior).length === 1 && done.transfers.filter((t) => t.personId === senior).length === 1 && done.people[senior].contract.wage === 2_000_000, `${tag}: accepted offer not applied exactly once at the typed wage`);
  await load(rich(75));
  await open(trial);
  await wageField().fill('8000');
  await sign().dblclick();
  done = await saved();
  check(done.transfers.filter((t) => t.personId === trial).length === 1 && done.people[trial].contract.wage === 800_000, `${tag}: signing not applied exactly once at the typed wage`);

  // Under eighteen: a pause stops the senior contract only; the academy place stays open.
  const young = people.find((p) => p.squad === 'pool' && age(p) === 17 || p.squad === 'pool' && age(p) === 18)?.id;
  if (young) {
    const s = rich(75);
    s.dossiers[young] = shortlisted(young);
    await load(s);
    await tab('Scout');
    await page.getByRole('tab', { name: 'Shortlist' }).click();
    await (await rowOf(page, young)).click();
    const academy = button(/^Sign to academy/);
    if (await academy.count()) {
      await wageField().fill('50');
      await sign().click();
      await pausedCard.waitFor();
      check(await academy.isEnabled() && await sign().isDisabled(), `${tag}: pause wrong for an academy-age player`);
      await pausedCard.scrollIntoViewIfNeeded();
      await shoot('academy-paused');
    } else console.log(`${tag}: the young pool player is not offered the academy`);
  } else console.log(`${tag}: no academy-age pool player to check`);

  // Scouted: rounded ranges, from the report, that survive a reload.
  for (const [label, id] of [['senior', senior], ['trial', trial]]) {
    await load(copy(75));
    await open(id);
    await button(/^Scout( again)? ·/).click();
    // A trialist already listed without an estimate gets one only when the report lands.
    for (let i = 0; i < 4 && (await saved()).assignments.some((a) => a.personId === id) && !(await saved()).dossiers[id].estimate; i++) {
      await tab('Home');
      await page.waitForTimeout(520);
      const decline = page.getByRole('button', { name: 'Decline all offers' });
      if (await decline.count()) { await decline.click(); await page.waitForTimeout(520); }
      await button('Wait for scout report first').click();
      await open(id);
    }
    const figures = () => page.locator('.screen .stats dd .est').allTextContents();
    const shown = await figures();
    const range = /^£[\d.]+[km]?(–£[\d.]+[km]?)?(\/wk)?$/;
    check(shown.length === (label === 'senior' ? 2 : 1) && shown.every((v) => range.test(v)), `${tag}: no range for the scouted ${label} (${shown})`);
    const blanks = await page.locator('.screen input[type=number]').evaluateAll((els) => els.map((e) => e.value));
    check(blanks.length === (label === 'senior' ? 2 : 1) && blanks.every((v) => v === ''), `${tag}: scouting filled in an offer (${blanks})`);
    check(/Your scout's report suggests £\S+ a week\./.test(await screen.innerText()), `${tag}: no wage hint for the scouted ${label}`);
    await page.reload();
    await loaded();
    await tab('Scout');
    await page.getByRole('tab', { name: label === 'senior' ? 'League' : 'Shortlist' }).click();
    await (await rowOf(page, id)).click();
    check(JSON.stringify(await figures()) === JSON.stringify(shown), `${tag}: ${label} range changed on reload`);
    await shoot(`${label}-scouted`);
  }
  await context.close();
}

/** A development plan set, followed through a match, handed back to the staff and kept through a reload. */
async function developmentPlans(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'allow' });
  const page = patient(await context.newPage());
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => failures.push(`${width} plans: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') failures.push(`${width} plans: console ${m.text()}`); });
  const tag = `${width}-plans`;
  const tab = (name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
  const button = (name) => page.getByRole('button', { name }).first();
  const saved = () => page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('football-annual', 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction('career');
      const current = tx.objectStore('career').get('current');
      tx.oncomplete = () => { req.result.close(); resolve(JSON.parse(current.result)); };
    };
  }));
  const plan = page.locator('.screen section', { has: page.getByRole('heading', { name: 'Development plan' }) });
  const layout = async (name, at = plan) => {
    const bad = await page.evaluate(() => {
      const main = document.querySelector('.screen');
      return {
        overflow: main.scrollWidth > main.clientWidth,
        clipped: [...main.querySelectorAll('button, .col, h2, h3, b, small, .growth span')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent.slice(0, 30)),
        small: [...main.querySelectorAll('button, select, label.check')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 44 || r.width < 44); }).map((e) => e.textContent.slice(0, 20)),
      };
    });
    check(!bad.overflow, `${tag} ${name}: horizontal overflow`);
    check(!bad.clipped.length, `${tag} ${name}: clipped ${bad.clipped.slice(0, 4).join(' | ')}`);
    check(!bad.small.length, `${tag} ${name}: targets under 44px ${bad.small.slice(0, 4).join(' | ')}`);
    if (await at.count()) await at.first().evaluate((el) => el.scrollIntoView());
    await page.screenshot({ path: `${shots}/${tag}-${name}.png` });
  };

  await page.goto(url);
  await button('Play match').waitFor();
  const start = await saved();
  const kid = Object.values(start.people).find((p) => p.clubId === start.userClub && p.squad === 'academy' && p.role !== 'GK' && p.injuredUntil <= start.day);
  const stored = async () => (await saved()).people[kid.id];
  /** A change is written after the screen shows it, so wait for the stored career before going on or reloading. */
  const persisted = async (what, holds) => {
    for (let i = 0; i < 250; i++) {
      if (holds(await saved())) return;
      await page.waitForTimeout(20);
    }
    failures.push(`${tag}: ${what} never saved`);
  };
  const planOf = (s) => s.people[kid.id];
  const open = async () => {
    await tab('Academy');
    await page.getByRole('tab', { name: 'Prospects' }).click();
    await (await rowOf(page, kid.id)).click();
  };
  await open();
  await plan.waitFor();
  const focus = plan.getByRole('group', { name: 'Training focus' }).getByRole('button');
  await focus.nth(1).click();
  await persisted('own focus', (s) => planOf(s).planOwn === true && !!planOf(s).focus);
  const first = (await stored()).focus;
  check(await focus.nth(1).getAttribute('aria-pressed') === 'true', `${tag}: focus not set as your own`);
  await layout('focus');
  const select = plan.getByLabel('New position');
  await select.selectOption({ index: 1 });
  await plan.getByRole('button', { name: 'Start position training' }).press('Enter');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Second position', null, { timeout: 2000 }).catch(() => failures.push(`${tag}: focus lost on starting position training`));
  const bar = plan.getByRole('progressbar');
  await persisted('position training', (s) => !!planOf(s).retrain);
  check(await bar.getAttribute('aria-valuenow') === '0' && !!(await stored()).retrain, `${tag}: position training not started`);
  const text = await page.locator('.screen').textContent();
  check(!/ceiling|curve|early bloomer|late bloomer/i.test(text), `${tag}: hidden development detail on screen`);
  await layout('learning');
  for (let i = 0; i < 5 && !await page.getByRole('heading', { name: 'Full time' }).count(); i++) {
    await tab('Home');
    // Answers within half a second of Play are ignored as part of the same double tap.
    await page.waitForTimeout(520);
    if (await button('Decline all offers').count()) await button('Decline all offers').click();
    await page.waitForTimeout(520);
    await button('Play match').click();
  }
  await page.getByRole('heading', { name: 'Full time' }).waitFor({ timeout: 5000 });
  await open();
  const done = (await stored()).retrain?.done;
  check(done > 0 && Number(await bar.getAttribute('aria-valuenow')) === Math.floor(done * 100), `${tag}: progress not shown after a round (${done})`);
  check(await plan.locator('.growth').count() === 1, `${tag}: no progress history after a round`);
  await layout('history', plan.getByRole('heading', { name: 'Progress' }));
  const compare = plan.getByRole('group', { name: 'Focus before and after' });
  const compared = async () => (await compare.count()) ? compare.textContent() : '';
  const shown = await compared();
  check((shown.match(/\d+ → \d+/g) ?? []).length === 2 && !/\d\.\d/.test(shown) && shown.includes('your focus') && shown.includes('trained less'), `${tag}: focus comparison not shown in whole levels (${shown})`);
  await layout('focus-compare', compare);
  // A change of focus starts a new comparison, so the old training is not put under the new label.
  await focus.nth(2).click();
  check(!await compare.count() && (await plan.textContent()).includes('appears after their next training'), `${tag}: old comparison kept after a focus change`);
  await persisted('focus change', (s) => planOf(s).planOwn === true && !!planOf(s).focus && planOf(s).focus !== first);
  const second = (await stored()).focus;
  await page.reload();
  await page.locator('.clubbar').waitFor();
  await open();
  check((await stored()).focus === second, `${tag}: stored focus changed on reload`);
  check(!await compare.count() && await focus.nth(2).getAttribute('aria-pressed') === 'true', `${tag}: focus change lost on reload`);
  await focus.nth(1).click();
  await persisted('focus restored', (s) => planOf(s).focus === first);
  check((await compared()) === shown, `${tag}: comparison not restored with its focus`);
  await tab('Academy');
  await page.getByRole('tab', { name: 'Training' }).click();
  check((await page.locator('.screen').textContent()).includes('Learning '), `${tag}: academy list lacks position training`);
  const delegate = page.getByRole('checkbox', { name: 'Staff set plans each season' });
  check(await delegate.isChecked(), `${tag}: plan delegation not on at first`);
  await delegate.click();
  await persisted('plan delegation off', (s) => s.delegation.training === false);
  await delegate.click();
  await persisted('plan delegation on', (s) => s.delegation.training === true);
  await layout('academy', page.getByRole('tablist'));
  await open();
  await plan.getByRole('button', { name: 'Use staff plan' }).click();
  await persisted('staff plan', (s) => !planOf(s).planOwn);
  const after = await stored();
  check(!after.planOwn && after.retrain?.done === done, `${tag}: staff plan not applied, or it lost progress`);
  check((await plan.textContent()).includes('Following the staff plan'), `${tag}: staff plan not shown as followed`);
  await layout('staff', plan.locator('.card'));
  await page.reload();
  await page.locator('.clubbar').waitFor();
  await open();
  if (after.focus === (await stored()).skillStart?.focus && after.focus) check((await compared()) === shown, `${tag}: focus comparison changed on reload`);
  const kept = await stored();
  check(!kept.planOwn && kept.retrain?.done === done && kept.focus === after.focus && Number(await bar.getAttribute('aria-valuenow')) === Math.floor(done * 100), `${tag}: plan lost on reload`);
  await plan.getByRole('button', { name: 'Stop position training' }).click();
  await persisted('position training stopped', (s) => !planOf(s).retrain);
  check(!(await stored()).retrain && await select.count() === 1, `${tag}: position training not stopped`);
  await tab('Squad');
  check(!(await page.locator('.screen').textContent()).includes('undefined'), `${tag}: squad text broken`);
  await context.close();
}

/** A career still on rules 6, made by importing a re-stamped save: the competition waits for the next season. */
async function beforeCompetition(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true });
  const page = patient(await context.newPage());
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => failures.push(`${width} rules6: ${e.message}`));
  const tag = `${width}-rules6`;
  const tab = (name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
  await page.goto(url);
  await page.getByRole('button', { name: 'Play match' }).waitFor();
  await page.waitForTimeout(300);
  const old = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('football-annual', 1);
    req.onsuccess = () => {
      const tx = req.result.transaction('career');
      const current = tx.objectStore('career').get('current');
      tx.oncomplete = () => { req.result.close(); resolve(JSON.parse(current.result)); };
    };
  }));
  old.rules = 6;
  await tab('Club');
  await page.getByRole('button', { name: 'Settings' }).first().click();
  await page.locator('input[type=file]').setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });
  await page.waitForTimeout(500);
  await tab('Academy');
  await page.getByRole('tab', { name: 'Competition' }).click();
  check((await page.locator('.screen').textContent()).includes('starts next season') && await page.locator('.screen table').count() === 0, `${tag}: competition not held back`);
  await page.screenshot({ path: `${shots}/${tag}-competition.png` });
  await page.getByRole('tab', { name: 'Prospects' }).click();
  await page.locator('.screen button.row:has(.portrait)').first().click();
  check((await page.locator('.screen').textContent()).includes('starts next season'), `${tag}: player page lacks the next-season line`);
  check(!(await page.locator('.screen').textContent()).includes('What they want'), `${tag}: wishes shown before rules 8`);
  await context.close();
}

/** Play until a player asks for a word, make the promise, follow it on their page and keep it through a reload. */
async function playerTalk(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true });
  // A repeatable career, so the talk turns up in the same place every run.
  await context.addInitScript(() => { crypto.getRandomValues = (a) => { a[0] = 2026 * 2; return a; }; });
  const page = patient(await context.newPage());
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => failures.push(`${width} talk: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') failures.push(`${width} talk: console ${m.text()}`); });
  const tag = `${width}-talk`;
  const tab = (name) => page.locator('nav').getByRole('button', { name, exact: true }).click();
  const button = (name) => page.getByRole('button', { name }).first();
  const screen = page.locator('.screen');
  const saved = () => page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('football-annual', 1);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction('career');
      const current = tx.objectStore('career').get('current');
      tx.oncomplete = () => { req.result.close(); resolve(JSON.parse(current.result)); };
    };
  }));
  const layout = async (name) => {
    const bad = await page.evaluate(() => {
      const main = document.querySelector('.screen');
      return {
        overflow: main.scrollWidth > main.clientWidth,
        clipped: [...main.querySelectorAll('button, .col, h1, h2, b, small')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent.slice(0, 30)),
        small: [...main.querySelectorAll('.card button, .row')].filter((e) => { const r = e.getBoundingClientRect(); return e.tagName === 'BUTTON' && (r.height < 44 || r.width < 44); }).map((e) => e.textContent.slice(0, 20)),
      };
    });
    check(!bad.overflow, `${tag} ${name}: horizontal overflow`);
    check(!bad.clipped.length, `${tag} ${name}: clipped ${bad.clipped.slice(0, 4).join(' | ')}`);
    check(!bad.small.length, `${tag} ${name}: targets under 44px ${bad.small.slice(0, 4).join(' | ')}`);
    await page.screenshot({ path: `${shots}/${tag}-${name}.png` });
  };
  const hidden = async (when) => check(!/ambition|professionalism|resilience|outspoken|loyalty|temperament|ceiling|undefined|NaN/i.test(await screen.innerText()), `${tag} ${when}: hidden detail or broken text`);
  const play = async () => {
    await tab('Home');
    // Answers within half a second of Play are ignored as part of the same double tap.
    await page.waitForTimeout(520);
    if (await button('Decline all offers').count()) await button('Decline all offers').click();
    await page.waitForTimeout(520);
    await button('Play match').click();
    await page.waitForTimeout(100);
    await tab('Home');
  };
  const card = page.locator('.screen .card.talk');
  const pledgeCard = page.locator('.screen .card.pledge');

  await page.goto(url);
  await button('Play match').waitFor();
  for (let i = 0; i < 12 && !await card.count(); i++) await play();
  if (!await card.count()) { failures.push(`${tag}: no talk appeared`); await context.close(); return; }
  const story = (await saved()).stories.find((x) => x.type === 'talk' && !x.decision.chosen);
  const person = (await saved()).people[story.personId];
  const text = await card.innerText();
  check(text.includes(story.body) && /Answer by S1 · W\d+: \d+ days left/.test(text), `${tag}: card lacks their words or deadline`);
  check(await card.locator('.option').count() === 3 && (await card.locator('.option small').allTextContents()).every((t) => t.length > 10), `${tag}: options lack consequences`);
  check(await button('Play match').isDisabled(), `${tag}: Play open with a talk about to lapse`);
  await hidden('home');
  await card.evaluate((el) => el.scrollIntoView());
  await layout('card');

  await card.locator('button.row').click();
  await page.locator('.identity h2').waitFor();
  check((await screen.innerText()).includes('What they want:') && await button('Answer on Home').count() === 1, `${tag}: player page lacks the wish or the waiting talk`);
  await page.getByRole('button', { name: 'Back' }).click();

  const promise = card.locator('.option').first();
  await promise.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  check(await promise.evaluate((e) => e === document.activeElement && getComputedStyle(e).outlineStyle !== 'none'), `${tag}: answer has no visible focus`);
  await page.waitForTimeout(520);
  await promise.press('Enter');
  const after = await saved();
  const pledge = after.pledges?.find((x) => x.personId === person.id);
  check(after.pledges?.length === 1 && pledge.status === 'open', `${tag}: promise not saved once`);
  check(await card.count() === 0 && await button('Play match').isEnabled(), `${tag}: talk still holding the calendar`);
  await layout('answered');
  const open = async () => {
    await tab('Home');
    // The row lands where the answered card was: straight after an answer it is ignored as a second tap.
    await page.waitForTimeout(520);
    await page.locator('.screen button.row[role="status"]').click();
    await pledgeCard.waitFor();
  };
  await open();
  const minutes = pledge.kind === 'minutes';
  check((await pledgeCard.innerText()).includes(minutes ? '0 of 240 minutes · 4 matches left' : '4 matches left'), `${tag}: new promise reads wrong`);
  await pledgeCard.scrollIntoViewIfNeeded();
  await layout('promise-new');
  await page.getByRole('button', { name: 'Back' }).click();

  await play();
  const now = (await saved()).pledges.find((x) => x.id === pledge.id);
  const show = async () => {
    await tab(person.squad === 'academy' ? 'Academy' : 'Squad');
    if (person.squad === 'academy') await page.getByRole('tab', { name: 'Prospects' }).click();
    await (await rowOf(page, person.id)).click();
    // A starter's row opens the swap list first.
    if (await button('Open profile').count()) await button('Open profile').click();
  };
  await show();
  const progress = async (when) => {
    if (now.status === 'open') {
      const t = await pledgeCard.innerText();
      check(t.includes(`${now.roundsLeft} match`) && (!minutes || (t.includes(`${now.minutes} of 240 minutes`) && await pledgeCard.getByRole('progressbar').getAttribute('aria-valuenow') === String(now.minutes))), `${tag} ${when}: progress differs from the save (${t})`);
      await pledgeCard.scrollIntoViewIfNeeded();
    } else check((await screen.innerText()).includes(now.status === 'kept' ? 'Kept' : 'Broken'), `${tag} ${when}: closed promise not listed`);
    await hidden(when);
  };
  await progress('after a match');
  await layout('promise-progress');
  await page.reload();
  await page.locator('.clubbar').waitFor();
  check(JSON.stringify((await saved()).pledges.find((x) => x.id === pledge.id)) === JSON.stringify(now), `${tag}: reload changed the promise`);
  await show();
  await progress('after reload');

  for (let i = 0; i < 6 && (await saved()).pledges.find((x) => x.id === pledge.id).status === 'open'; i++) await play();
  const closed = (await saved()).pledges.find((x) => x.id === pledge.id);
  check(closed.status === 'kept' || closed.status === 'broken', `${tag}: promise never closed (${closed.status})`);
  await show();
  const line = screen.locator('.timeline li', { hasText: closed.status === 'kept' ? '✓ Kept' : '✕ Broken' });
  check(await line.count() === 1 && await pledgeCard.count() === 0, `${tag}: past promise not listed`);
  await line.scrollIntoViewIfNeeded();
  await layout(`promise-${closed.status}`);
  console.log(`${tag}: ${pledge.kind} promise ${closed.status}`);
  await context.close();
}

await hiddenFigures(375, 812);
await hiddenFigures(430, 932);
if (!process.argv.includes('--figures')) {
  await beforeCompetition(375, 812);
  await playerTalk(375, 812);
  await playerTalk(430, 932);
  await run(375, 812, true);
  await run(430, 932, false);
  await scoutingTrial(375, 812);
  await scoutingTrial(430, 932);
  await developmentPlans(375, 812);
  await developmentPlans(430, 932);
}
await browser.close();
await sim.close();
server.httpServer.close();
console.log(failures.length ? `FAIL\n${failures.join('\n')}` : process.argv.includes('--figures') ? 'PASS: hidden-figure pairs' : 'PASS: 375x812 recruit/counter path (scout out) and 430x932 decline-all path (no scout), plus the desk scouting trial and the hidden-figure pairs at both widths');
process.exit(failures.length ? 1 : 0);
