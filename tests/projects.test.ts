// Club projects: paid once, from money that is genuinely spare, under the same rules for every club.
import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeasonEnd, must, playMatch, playSeason, settle } from './helpers';
import { projectQuote, projectReserve, tripDays, youthCoaching } from '../src/sim/projects';
import { commitments, isRecurring, payroll, spendable } from '../src/sim/money';
import { parseSave, SaveError, serialize } from '../src/sim/save';
import { NAMES } from '../src/sim/data';
import { members } from '../src/sim/squad';
import { MONEY, PROJECTS } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';

const cashBooks = (s: GameState, c: string) => (s.ledgerCarry[c] ?? 0) + s.txns.filter((t) => t.clubId === c).reduce((n, t) => n + t.amount, 0);

test('a project is paid once, leaves the allowance alone, and limits the club to one a season', () => {
  const start = createCareer(1), me = start.userClub;
  const quote = projectQuote(start, me, 'coaching');
  expect(quote.error).toBeNull();
  expect(quote.remaining).toBe(start.clubs[me].cash - quote.reserve - PROJECTS.coaching.price);
  const s = must(start, { type: 'project', kind: 'coaching' });
  expect(s.clubs[me].cash).toBe(start.clubs[me].cash - PROJECTS.coaching.price);
  expect(s.clubs[me].board).toBe(start.clubs[me].board);
  expect(s.txns.filter((t) => t.kind === 'project')).toHaveLength(1);
  expect(dispatch(s, { type: 'project', kind: 'coaching' }).error).toBe('Already built');
  expect(dispatch(s, { type: 'project', kind: 'desk', region: 'Iberia' }).error).toBe('One project a season');
  expect(dispatch(parseSave(serialize(s)), { type: 'project', kind: 'coaching' }).error).toBe('Already built');
});

test('it cannot be bought again after rollovers, and never counts against the recurring surplus', () => {
  expect(isRecurring('project')).toBe(false);
  const plain = settle(playSeason(createCareer(1))), me = plain.userClub;
  const built = must(plain, { type: 'project', kind: 'coaching' });
  let a = fullSeasonEnd(plain), b = fullSeasonEnd(built);
  expect(b.clubs[me].priorSurplus).toBe(a.clubs[me].priorSurplus);
  b = fullSeasonEnd(playSeason(fullSeasonEnd(playSeason(b))));
  expect(dispatch(b, { type: 'project', kind: 'coaching' }).error).toBe('Already built');
});

test('the books still reconcile after compaction', () => {
  const opening = createCareer(1), me = opening.userClub;
  let s = must(opening, { type: 'project', kind: 'desk', region: 'Iberia' });
  s = fullSeasonEnd(playSeason(fullSeasonEnd(playSeason(s))));
  expect(s.txns.some((t) => t.clubId === me && t.kind === 'project')).toBe(false);
  expect(s.clubs[me].cash).toBe(MONEY.openingCash + cashBooks(s, me));
  expect(() => parseSave(serialize(s))).not.toThrow();
});

test('agreed deals stay funded after the largest affordable purchase', () => {
  let s = playMatch(playMatch(createCareer(1)));
  s = must(s, { type: 'bid', personId: 'p37', fee: 3_000_000_00 });
  const me = s.userClub;
  expect(projectReserve(s, me)).toBeGreaterThanOrEqual(commitments(s, me).fees + 8 * MONEY.weeklyOverhead);
  // Leave exactly enough above the reserve, and not a penny more.
  s.clubs[me].cash = projectReserve(s, me) + PROJECTS.coaching.price;
  expect(projectQuote({ ...s, clubs: { ...s.clubs, [me]: { ...s.clubs[me], cash: s.clubs[me].cash - 1 } } }, me, 'coaching').error).toBe('Not enough spare money');
  s = must(s, { type: 'project', kind: 'coaching' });
  expect(spendable(s, me, 0, s.bids.find((b) => b.status === 'agreed' && b.buyer === me)!.id).cash).toBeGreaterThan(0);
  while (s.day < 168) s = playMatch(s);
  expect(s.people.p37.clubId).toBe(me);
});

test('the desk saves a day in its own region only, and needs one', () => {
  const start = createCareer(1), me = start.userClub;
  expect(dispatch(start, { type: 'project', kind: 'desk' }).error).toBe('Choose a region');
  const s = must(start, { type: 'project', kind: 'desk', region: 'Iberia' });
  expect([tripDays(s, me, 'Iberia'), tripDays(s, me, 'East Asia'), tripDays(start, me, 'Iberia')]).toEqual([6, 7, 7]);
  const sent = must(s, { type: 'scout', scoutId: s.scouts[0].id, personId: null, region: 'Iberia' });
  expect(sent.assignments[0].due - sent.day).toBe(6);
});

test('coaching lifts academy input by five, caps at 100, and waits for the next interval', () => {
  // The second match rules, before coaching became individual.
  const s = must({ ...createCareer(1), rules: 2 }, { type: 'project', kind: 'coaching' }), me = s.userClub;
  const base = s.clubs[me].coaching;
  expect(youthCoaching(s, me, s.day)).toBe(base + 5);
  s.clubs[me].coaching = 98;
  expect(youthCoaching(s, me, s.day)).toBe(100);
  const later = structuredClone(s);
  later.projects![0].day = 50;
  later.clubs[me].coaching = base;
  expect([youthCoaching(later, me, 45), youthCoaching(later, me, 69)]).toEqual([base, base + 5]);
});

test('ceilings are untouched and senior players gain nothing', () => {
  const plain = { ...createCareer(1), rules: 2 }, me = plain.userClub;
  const built = must(plain, { type: 'project', kind: 'coaching' });
  const [a, b] = [playMatch(plain), playMatch(built)];
  for (const p of Object.values(a.people).filter((x) => x.clubId === me)) {
    expect(b.people[p.id].ceiling).toBe(p.ceiling);
    if (p.squad === 'senior') expect(b.people[p.id].skills).toEqual(p.skills);
  }
  const academy = Object.values(a.people).filter((x) => x.clubId === me && x.squad === 'academy');
  const total = (s: GameState) => academy.reduce((n, p) => n + s.people[p.id].skills.reduce((t, x) => t + x, 0), 0);
  expect(total(b)).toBeGreaterThan(total(a));
});

test('computer clubs buy only what affects them, within the same limits, and some save', () => {
  let s = createCareer(1);
  for (let i = 0; i < 3; i++) s = fullSeasonEnd(playSeason(s));
  const theirs = s.projects!.filter((x) => x.clubId !== s.userClub);
  expect(theirs.length).toBeGreaterThan(0);
  expect(theirs.every((x) => x.kind === 'coaching')).toBe(true);
  expect(new Set(theirs.map((x) => x.season)).size).toBeGreaterThan(1);
});

test('damaged project records are refused', () => {
  const good = must(createCareer(1), { type: 'project', kind: 'desk', region: 'Iberia' });
  const me = good.userClub, record = good.projects![0];
  for (const projects of [
    [], [record, record], [record, { clubId: me, kind: 'coaching', season: 0, day: 0 }], [{ ...record, kind: 'stadium' }],
    [{ ...record, region: 'Atlantis' }], [{ ...record, day: 9999 }], [{ ...record, season: 1 }], [{ ...record, clubId: 'nowhere' }],
  ]) expect(() => parseSave(JSON.stringify({ ...good, projects })), JSON.stringify(projects)).toThrow(SaveError);
});

test('gates that arrive after the window do not count towards paying a deal due at it', () => {
  // Find a club with no home match between round 4 and the window, as one club has each season.
  const s = createCareer(1);
  const between = (c: string) => s.fixtures.filter((f) => f.home === c && f.day > 117 && f.day < 168).length;
  const later = (c: string) => s.fixtures.filter((f) => f.home === c && f.day > 168).length;
  const me = s.fixtureClubs.find((c) => between(c) === 0 && later(c) >= 4)!;
  s.userClub = me;
  s.day = 118;
  s.fixtures.filter((f) => f.day < 118).forEach((f) => (f.result = { players: [] } as never));
  s.bids.push({ id: 'b1', status: 'agreed', buyer: me, seller: s.fixtureClubs.find((c) => c !== me)!, fee: 100_000_00, wage: 3_000_00 } as never);
  // Weekly costs £3k above income: over a whole year the four later gates would hide that.
  const income = MONEY.weeklyDistribution + Math.round(MONEY.weeklySponsorBase * s.clubs[me].sponsor);
  const [first] = members(s, me, 'senior');
  first.contract!.wage += income + 3_000_00 - (payroll(s, me) + 3_000_00 + MONEY.weeklyOverhead);
  const held = commitments(s, me);
  const weekly = payroll(s, me) + held.wages + MONEY.weeklyOverhead;
  const weeks = Math.floor(168 / 7) - Math.floor(119 / 7);
  expect(weekly - income).toBe(3_000_00);
  expect(projectReserve(s, me)).toBe(held.fees + 8 * weekly + weeks * 3_000_00);
});

test("a player assignment uses the player's own region, whatever the command says", () => {
  let s = must(createCareer(1), { type: 'project', kind: 'desk', region: 'Iberia' });
  const p = Object.values(s.people).find((x) => x.squad === 'pool' && NAMES[x.nat].region !== 'Iberia')!;
  s = must(s, { type: 'scout', scoutId: s.scouts[0].id, personId: p.id, region: 'Iberia' });
  expect(s.assignments[0].due - s.day).toBe(7);
});

test('a desk bought at the old price is kept, with what was paid still on the books', () => {
  const listed = PROJECTS.desk.price;
  let old;
  try {
    PROJECTS.desk.price = 50_000_000;
    old = must(createCareer(1), { type: 'project', kind: 'desk', region: 'Iberia' });
  } finally { PROJECTS.desk.price = listed; }
  expect(listed).toBe(2_500_000);
  const s = parseSave(serialize(old));
  expect(s.txns.find((t) => t.kind === 'project')!.amount).toBe(-50_000_000);
  expect(s.clubs[s.userClub].cash).toBe(old.clubs[old.userClub].cash);
  expect(dispatch(s, { type: 'project', kind: 'desk', region: 'Iberia' }).error).toBe('Already built');
  const next = parseSave(serialize(fullSeasonEnd(playSeason(s))));
  expect(next.projects!.filter((x) => x.clubId === old.userClub)).toEqual(old.projects);
  expect(dispatch(next, { type: 'project', kind: 'desk', region: 'Iberia' }).error).toBe('Already built');
});
