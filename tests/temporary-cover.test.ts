import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeasonEnd, must, playMatch, playSeason } from './helpers';
import type { Bid, GameState, Person } from '../src/sim/types';
import { advanceTo, nextFixture } from '../src/sim/season';
import { dealError, promote, promoteError, queueTrialError, registered, renewError, seniorPlaces, sellError, valuation } from '../src/sim/market';
import { aiWindow } from '../src/sim/recruit';
import { autoLineup, lineupProblems, members } from '../src/sim/squad';
import { MONEY, SENIOR_MAX, YEAR } from '../src/sim/rules';
import { fundedOutlay, payroll, spendable } from '../src/sim/money';
import { roundWage, wageDemand } from '../src/sim/market';
import { age } from '../src/sim/ratings';
import { SCHEMA } from '../src/sim/generate';
import { parseSave, serialize } from '../src/sim/save';

// Seed 1 starts with Westbridge (the user club), 22 senior players and 11 academy members.
const SEED = 1;
const byNumber = (a: Person, b: Person) => Number(a.id.slice(1)) - Number(b.id.slice(1));
const temps = (s: GameState, club: string): Person[] => Object.values(s.people).filter((p) => p.temporary && p.clubId === club);
const gks = (s: GameState, club: string): Person[] => members(s, club, 'senior').filter((p) => p.role === 'GK');
const xiFull = (s: GameState, club: string): boolean => autoLineup(s, club).every((id) => id !== null);
const seasonLine = (p: Person, season: number, club: string) => p.seasons.find((l) => l.season === season && l.clubId === club);

/** Promote the first n academy members of a club, by id order, through the command the manager uses. */
function promoteUser(s0: GameState, n: number): GameState {
  let s = s0;
  const club = s.userClub;
  for (const p of members(s, club, 'academy').sort(byNumber).slice(0, n)) s = must(s, { type: 'promote', personId: p.id });
  return s;
}

/**
 * Computer clubs have no promote command, so the same rule is checked before the direct promotion.
 * The day-14 window can sell from a computer squad, so call this after it and before the first match.
 */
function promoteComputer(s: GameState, club: string): void {
  for (const p of members(s, club, 'academy').sort(byNumber)) {
    if (seniorPlaces(s, club) >= SENIOR_MAX) break;
    const err = promoteError(s, p);
    if (err) throw new Error(`computer promotion: ${err}`);
    promote(s, p.id);
  }
  if (seniorPlaces(s, club) !== SENIOR_MAX) throw new Error('computer club could not reach 26 senior places');
}

/** The reviewer's fixture: seed 1, four academy members promoted (26 seniors), contracts to season 2, ages 24, every keeper out until day 30. */
function reviewerFixture(): GameState {
  const s = promoteUser(createCareer(SEED), 4);
  const u = s.userClub;
  for (const p of members(s, u, 'senior')) {
    p.contract = { wage: p.contract!.wage, until: 2 };
    p.born = s.day - 24 * YEAR;
  }
  for (const p of gks(s, u)) p.injuredUntil = 30;
  return s;
}

/** A computer club that plays in the next round, so its keepers are used the first time the squad is short. */
function computerInNextRound(s: GameState): string {
  const next = nextFixture(s)!;
  const f = s.fixtures.find((x) => x.season === s.season && x.round === next.round && x.home !== s.userClub && x.away !== s.userClub)!;
  return f.home;
}

/** Days of the first and second league matches for the user club (round 0 and round 1). */
const FIRST_MATCH = 21;
const SECOND_MATCH = 45;

test('reviewer fixture: the emergency keeper is temporary, cannot be renewed or registered while full, and the squad stays at 26', () => {
  const s0 = reviewerFixture();
  const u = s0.userClub;
  expect(members(s0, u, 'senior')).toHaveLength(26);
  const s = playMatch(s0);
  expect(s.day).toBe(FIRST_MATCH);
  const cover = temps(s, u);
  expect(cover).toHaveLength(1);
  const [temp] = cover;
  expect(temp.role).toBe('GK');
  expect(temp.squad).toBe('senior');
  expect(temp.clubId).toBe(u);
  expect(temp.temporary).toBe(true);
  expect(registered(s, u)).toHaveLength(26);
  expect(seniorPlaces(s, u)).toBe(26);
  expect(members(s, u, 'senior')).toHaveLength(27);
  // Fieldable XI throughout: the cover is in the side, and nothing in the lineup is broken.
  expect(s.lineup).toContain(temp.id);
  expect(xiFull(s, u)).toBe(true);
  expect(lineupProblems(s, u, s.lineup)).toEqual([]);
  // The cover's appearance is recorded this season for the club.
  expect(seasonLine(s.people[temp.id], 0, u)).toMatchObject({ apps: 1, starts: 1 });
  // Emergency cover cannot be renewed, and no permanent place can be given while the squad is full.
  expect(dispatch(s, { type: 'renew', personId: temp.id }).error).toBe('Temporary cover: register them permanently first');
  expect(dispatch(s, { type: 'register', personId: temp.id }).error).toBe('No permanent place: the squad is full');
  // Discretionary additions are blocked while over capacity.
  const academy = members(s, u, 'academy').sort(byNumber)[0];
  expect(dispatch(s, { type: 'promote', personId: academy.id }).error).toBe('Senior squad is full');
  const pool = Object.values(s.people).filter((p) => p.squad === 'pool' && age(p, s.day) >= 17).sort(byNumber)[0];
  expect(dispatch(s, { type: 'signTrial', personId: pool.id, to: 'senior' }).error).toBe('Senior squad is full');
});

test('the cover leaves once the keepers return, keeping wages, appearances, debut and the inbox note', () => {
  const s1 = playMatch(reviewerFixture());
  const u = s1.userClub;
  const [temp] = temps(s1, u);
  const payrollWithCover = payroll(s1, u);
  const s2 = playMatch(s1);
  expect(s2.day).toBe(SECOND_MATCH);
  expect(temps(s2, u)).toEqual([]);
  const gone = s2.people[temp.id];
  expect(gone.temporary).toBeUndefined();
  expect(gone.clubId).toBeNull();
  expect(gone.squad).toBe('departed');
  expect(members(s2, u, 'senior')).toHaveLength(26);
  expect(registered(s2, u)).toHaveLength(26);
  expect(s2.lineup).not.toContain(temp.id);
  expect(xiFull(s2, u)).toBe(true);
  expect(lineupProblems(s2, u, s2.lineup)).toEqual([]);
  // Wages were paid on the first week's settlement while they were on the books (day 27, a settlement day).
  const wage = s2.txns.find((t) => t.clubId === u && t.kind === 'wages' && t.day === 27);
  expect(wage).toBeDefined();
  expect(wage!.amount).toBe(-payrollWithCover);
  expect(temp.contract!.wage).toBeGreaterThan(0);
  // Appearance and milestones stay on record.
  expect(seasonLine(gone, 0, u)).toMatchObject({ apps: 1, starts: 1 });
  expect(seasonLine(gone, 0, u)!.minutes).toBeGreaterThan(0);
  expect(s2.milestones.some((m) => m.personId === temp.id && m.type === 'debut' && m.clubId === u)).toBe(true);
  expect(s2.inbox.some((m) => m.id.startsWith(`in-cover-${temp.id}-`))).toBe(true);
});

test('with the lineup set by hand, the cover ends by filling only its own place and the other picks stay', () => {
  const s0 = must(reviewerFixture(), { type: 'delegate', key: 'lineup', value: false });
  const u = s0.userClub;
  const s1 = playMatch(s0);
  const [temp] = temps(s1, u);
  expect(s1.lineup).toContain(temp.id);
  // The manager now hand-picks the side, keeping the cover in goal, and swaps two defenders.
  const manual = [...s1.lineup];
  [manual[1], manual[2]] = [manual[2], manual[1]];
  const s1b = must(s1, { type: 'lineup', xi: manual });
  expect(s1b.delegation.lineup).toBe(false);
  expect(lineupProblems(s1b, u, s1b.lineup)).toEqual([]);
  const s2 = playMatch(s1b);
  expect(temps(s2, u)).toEqual([]);
  expect(s2.delegation.lineup).toBe(false);
  expect(s2.lineup).not.toContain(temp.id);
  expect(s2.lineup[0]).not.toBeNull();
  expect(gks(s2, u).map((p) => p.id)).toContain(s2.lineup[0]);
  expect(s2.lineup.slice(1)).toEqual(manual.slice(1));
  expect(lineupProblems(s2, u, s2.lineup)).toEqual([]);
});

test('a computer club gets the same temporary cover, which cannot be renewed or sold and ends when its keepers return', () => {
  const s0 = createCareer(SEED);
  const ai = computerInNextRound(s0);
  expect(ai).not.toBe(s0.userClub);
  advanceTo(s0, 15);
  promoteComputer(s0, ai);
  expect(members(s0, ai, 'senior')).toHaveLength(26);
  for (const p of gks(s0, ai)) p.injuredUntil = 30;
  const s1 = playMatch(s0);
  const cover = temps(s1, ai);
  expect(cover).toHaveLength(1);
  const [temp] = cover;
  expect(temp.role).toBe('GK');
  expect(registered(s1, ai)).toHaveLength(26);
  expect(seniorPlaces(s1, ai)).toBe(26);
  expect(xiFull(s1, ai)).toBe(true);
  expect(seasonLine(s1.people[temp.id], 0, ai)).toMatchObject({ apps: 1 });
  expect(renewError(s1, temp)).toBe('Temporary cover: register them permanently first');
  expect(sellError(s1, temp)).toBe('Temporary cover cannot be sold');
  const s2 = playMatch(s1);
  expect(temps(s2, ai)).toEqual([]);
  expect(s2.people[temp.id].squad).toBe('departed');
  expect(registered(s2, ai)).toHaveLength(26);
  expect(seasonLine(s2.people[temp.id], 0, ai)).toMatchObject({ apps: 1 });
});

test('a release opens a place, so the cover can be registered; the registered keeper then survives the keepers returning', () => {
  const s1 = playMatch(reviewerFixture());
  const u = s1.userClub;
  const [temp] = temps(s1, u);
  const fullback = members(s1, u, 'senior').filter((p) => p.role === 'FB').sort(byNumber)[0];
  const released = dispatch(s1, { type: 'release', personId: fullback.id });
  expect(released.error).toBeNull();
  const s1b = released.state;
  expect(registered(s1b, u)).toHaveLength(25);
  expect(seniorPlaces(s1b, u)).toBe(25);
  const reg = dispatch(s1b, { type: 'register', personId: temp.id });
  expect(reg.error).toBeNull();
  const s1c = reg.state;
  expect(s1c.people[temp.id].temporary).toBeUndefined();
  expect(s1c.people[temp.id].squad).toBe('senior');
  expect(s1c.people[temp.id].clubId).toBe(u);
  expect(s1c.people[temp.id].contract!.until).toBe(1);
  expect(registered(s1c, u)).toHaveLength(26);
  const s2 = playMatch(s1c);
  expect(s2.day).toBe(SECOND_MATCH);
  expect(s2.people[temp.id].temporary).toBeUndefined();
  expect(s2.people[temp.id].squad).toBe('senior');
  expect(s2.people[temp.id].clubId).toBe(u);
  expect(members(s2, u, 'senior')).toHaveLength(26);
  expect(s2.inbox.some((m) => m.id.startsWith(`in-cover-${temp.id}-`))).toBe(false);
  expect(s2.people[fullback.id].clubId).toBeNull();
});

test('registering cover needs wage room under the cap as well as a free place', () => {
  const s1 = playMatch(reviewerFixture());
  const u = s1.userClub;
  const [temp] = temps(s1, u);
  const fullback = members(s1, u, 'senior').filter((p) => p.role === 'FB').sort(byNumber)[0];
  const released = dispatch(s1, { type: 'release', personId: fullback.id });
  expect(released.error).toBeNull();
  const s1b = released.state;
  // 25 registered players at the wage cap leaves no room for one more wage.
  const saved = new Map<string, number>();
  for (const p of registered(s1b, u)) {
    saved.set(p.id, p.contract!.wage);
    p.contract!.wage = MONEY.wageCap / 25;
  }
  expect(dispatch(s1b, { type: 'register', personId: temp.id }).error).toBe('No room under the weekly wage cap');
  expect(s1b.people[temp.id].temporary).toBe(true);
  // With the original wages back, the same registration goes through.
  for (const p of registered(s1b, u)) p.contract!.wage = saved.get(p.id)!;
  expect(dispatch(s1b, { type: 'register', personId: temp.id }).error).toBeNull();
});

test('a non-overflow emergency (squad under 26) is a normal permanent signing', () => {
  const s0 = createCareer(SEED);
  const u = s0.userClub;
  expect(members(s0, u, 'senior')).toHaveLength(22);
  for (const p of gks(s0, u)) p.injuredUntil = 30;
  const s1 = playMatch(s0);
  const cover = s1.emergencies.filter((e) => e.clubId === u);
  expect(cover).toHaveLength(1);
  const p = s1.people[cover[0].personId];
  expect(p.temporary).toBeUndefined();
  expect(p.squad).toBe('senior');
  expect(p.clubId).toBe(u);
  expect(registered(s1, u)).toHaveLength(23);
  expect(seniorPlaces(s1, u)).toBe(23);
  const s2 = playMatch(s1);
  expect(s2.people[p.id].squad).toBe('senior');
  expect(s2.people[p.id].clubId).toBe(u);
  expect(registered(s2, u)).toHaveLength(23);
});

test('an agreed arrival holds its place: cover taken on a full squad is temporary until the arrival joins', () => {
  // Three promotions leave 25 seniors. A pool trialist agreed to join when the window next opens.
  let s = playMatch(promoteUser(createCareer(SEED), 3));
  const u = s.userClub;
  expect(registered(s, u)).toHaveLength(25);
  advanceTo(s, 40);
  expect(registered(s, u)).toHaveLength(25);
  const pool = Object.values(s.people).filter((p) => p.squad === 'pool' && p.role !== 'GK' && age(p, s.day) >= 17 && !queueTrialError(s, u, p))
    .sort(byNumber)[0];
  expect(pool).toBeDefined();
  const queued = dispatch(s, { type: 'signTrial', personId: pool.id, to: 'senior' });
  expect(queued.error).toBeNull();
  s = queued.state;
  expect(s.signings!.find((x) => x.personId === pool.id)?.status).toBe('queued');
  for (const p of gks(s, u)) p.injuredUntil = 200;
  s = playMatch(s);
  expect(s.day).toBe(SECOND_MATCH);
  const [temp] = temps(s, u);
  expect(temp).toBeDefined();
  expect(s.signings!.find((x) => x.personId === pool.id)?.status).toBe('queued');
  expect(seniorPlaces(s, u)).toBe(26);
  expect(dispatch(s, { type: 'register', personId: temp.id }).error).toBe('No permanent place: the squad is full');
  // When the window opens the arrival joins, since the place was held for them.
  advanceTo(s, 169);
  expect(s.signings!.find((x) => x.personId === pool.id)?.status).toBe('completed');
  expect(s.people[pool.id].clubId).toBe(u);
  expect(s.people[pool.id].squad).toBe('senior');
  expect(temps(s, u)).toHaveLength(1);
  expect(registered(s, u)).toHaveLength(26);
  expect(seniorPlaces(s, u)).toBe(26);
});

test('a save taken mid-cover reloads with the flag and continues exactly as an unbroken career', () => {
  const s1 = playMatch(reviewerFixture());
  const u = s1.userClub;
  const [temp] = temps(s1, u);
  const text = serialize(s1);
  expect(JSON.parse(text).schema).toBe(SCHEMA);
  expect(SCHEMA).toBe(18);
  expect(JSON.parse(text).people[temp.id].temporary).toBe(true);
  const reloaded = parseSave(text);
  expect(temps(reloaded, u).map((p) => p.id)).toEqual([temp.id]);
  expect(registered(reloaded, u)).toHaveLength(26);
  expect(serialize(playMatch(reloaded))).toBe(serialize(playMatch(s1)));
  expect(temps(playMatch(reloaded), u)).toEqual([]);
});

test('the same seed and the same commands replay to the same career, with cover', () => {
  const run = () => playMatch(playMatch(reviewerFixture()));
  expect(serialize(run())).toBe(serialize(run()));
});

test('the season end ends any temporary cover and keeps its season line', () => {
  const s0 = reviewerFixture();
  const u = s0.userClub;
  // Keepers stay out all season, so the cover is still on the books at the end.
  for (const p of gks(s0, u)) p.injuredUntil = 100000;
  let s = s0;
  for (let i = 0; i < 14; i++) s = playMatch(s);
  const [temp] = temps(s, u);
  expect(temp).toBeDefined();
  const before = seasonLine(s.people[temp.id], 0, u)!;
  expect(before.apps).toBeGreaterThan(0);
  expect(s.season).toBe(0);
  s = fullSeasonEnd(s);
  expect(s.season).toBe(1);
  expect(temps(s, u)).toEqual([]);
  expect(s.people[temp.id].squad).toBe('departed');
  expect(seasonLine(s.people[temp.id], 0, u)).toMatchObject({ apps: before.apps, minutes: before.minutes });
});

test('an old-save extra that is already renewed is kept; an expiring one over the maximum cannot be renewed and leaves at rollover', () => {
  let s = promoteUser(createCareer(SEED), 4);
  const u = s.userClub;
  const [kept, expiring] = members(s, u, 'academy').sort(byNumber).slice(0, 2);
  // Unflagged extras as an older save stores them: recorded as emergencies and on contracts.
  for (const [p, until] of [[kept, 2], [expiring, 0]] as const) {
    p.squad = 'senior';
    p.contract = { wage: 100000, until };
    s.emergencies.push({ day: s.day, clubId: u, personId: p.id });
  }
  expect(members(s, u, 'senior')).toHaveLength(28);
  expect(s.people[kept.id].temporary).toBeUndefined();
  expect(s.people[expiring.id].temporary).toBeUndefined();
  // Over the maximum, the expiring extra cannot be renewed.
  expect(dispatch(s, { type: 'renew', personId: expiring.id }).error).toBe('The squad is over its maximum');
  // Round-trip through a save: the old-style record is accepted and preserved.
  s = parseSave(serialize(s));
  expect(s.people[kept.id].temporary).toBeUndefined();
  for (let i = 0; i < 14; i++) s = playMatch(s);
  s = fullSeasonEnd(s);
  expect(s.season).toBe(1);
  // The already-renewed extra is respected and stays on the same terms.
  expect(s.people[kept.id].clubId).toBe(u);
  expect(s.people[kept.id].squad).toBe('senior');
  expect(s.people[kept.id].contract).toEqual({ wage: 100000, until: 2 });
  // The expiring extra leaves at the season end, since the squad is over its maximum.
  expect(s.people[expiring.id].clubId).toBeNull();
  expect(s.people[expiring.id].squad).toBe('free');
  expect(seniorPlaces(s, u)).toBeLessThanOrEqual(SENIOR_MAX);
});

test('an ordinary renewal at 26 players stays legal', () => {
  const s = promoteUser(createCareer(SEED), 4);
  const u = s.userClub;
  const player = members(s, u, 'senior').sort(byNumber)[5];
  player.contract = { wage: player.contract!.wage, until: s.season };
  expect(members(s, u, 'senior')).toHaveLength(26);
  const out = dispatch(s, { type: 'renew', personId: player.id });
  expect(out.error).toBeNull();
  expect(out.state.people[player.id].contract).toEqual({ wage: expect.any(Number), until: 2 });
  expect(members(out.state, u, 'senior')).toHaveLength(26);
});

test('temporary cover cannot be sold by agreement, and a computer club does not buy it in its window', () => {
  // The user's cover cannot be the subject of an agreed sale.
  const s1 = playMatch(reviewerFixture());
  const u = s1.userClub;
  const [temp] = temps(s1, u);
  expect(sellError(s1, temp)).toBe('Temporary cover cannot be sold');
  const bid = {
    id: 'bx1', day: s1.day, deadline: s1.day + 10, personId: temp.id, buyer: 'stonewell', seller: u,
    fee: 100000, wage: 50000, countered: false, status: 'agreed', reason: 'test',
    dossier: { estimate: 0, appeal: 0, standing: 0, market: 0 },
  } as unknown as Bid;
  expect(dealError(s1, bid)).toBe('Temporary cover cannot be sold');

  // A computer club's cover, with every other senior or free player taken off the market.
  const s0 = createCareer(SEED);
  const ai = computerInNextRound(s0);
  advanceTo(s0, 15);
  promoteComputer(s0, ai);
  for (const p of gks(s0, ai)) p.injuredUntil = 30;
  let s = playMatch(s0);
  const [aiTemp] = temps(s, ai);
  expect(aiTemp).toBeDefined();
  for (const p of Object.values(s.people)) {
    if (p.id !== aiTemp.id && (p.squad === 'senior' || p.squad === 'free')) {
      p.squad = 'departed';
      p.clubId = null;
    }
  }
  // Without the temporary flag this player would be a candidate: a buyer with no goalkeeper qualifies on estimate.
  const buyer = s.fixtureClubs.find((c) => c !== ai && c !== u)!;
  const v = valuation(s, buyer, aiTemp);
  expect(v.estimate).toBeGreaterThanOrEqual(3);
  expect(v.standing).toBeGreaterThanOrEqual(s.clubs[buyer].minStanding);
  aiWindow(s);
  expect(s.bids.some((b) => b.personId === aiTemp.id)).toBe(false);
  expect(s.transfers.some((t) => t.personId === aiTemp.id)).toBe(false);
  expect(s.people[aiTemp.id].temporary).toBe(true);
  expect(s.people[aiTemp.id].clubId).toBe(ai);
});

test('cover ends on the day the keepers are fit, not at the next match', () => {
  const s = createCareer(SEED);
  const u = s.userClub;
  const setup = promoteUser(s, 4);
  for (const p of gks(setup, u)) p.injuredUntil = 30;
  const covered = playMatch(setup);
  expect(covered.day).toBe(FIRST_MATCH);
  expect(temps(covered, u)).toHaveLength(1);
  advanceTo(covered, 30);
  expect(temps(covered, u)).toHaveLength(0);
});

test('releasing the cover by hand ends it cleanly and the career still saves', () => {
  const setup = promoteUser(createCareer(SEED), 4);
  const u = setup.userClub;
  for (const p of gks(setup, u)) p.injuredUntil = 200;
  let s = playMatch(setup);
  const [temp] = temps(s, u);
  expect(dispatch(s, { type: 'promise', personId: temp.id }).error).toBe('Temporary cover cannot be promised a start');
  s = must(s, { type: 'release', personId: temp.id });
  expect(s.people[temp.id]).toMatchObject({ squad: 'departed', clubId: null });
  expect(s.people[temp.id].temporary).toBeUndefined();
  expect(serialize(parseSave(serialize(s)))).toBe(serialize(s));
});

test('an old squad over the maximum keeps its best expiring player and loses only the extra', () => {
  const s = promoteUser(createCareer(SEED), 4);
  const u = s.userClub;
  const squad = members(s, u, 'senior');
  for (const p of squad) Object.assign(p, { born: s.day - 24 * YEAR, contract: { wage: 1000, until: s.season + 2 } });
  const extra = Object.values(s.people).find((p) => p.squad === 'senior' && p.clubId !== u && p.role !== 'GK')!;
  Object.assign(extra, { clubId: u, born: s.day - 24 * YEAR, contract: { wage: 1000, until: s.season } });
  s.emergencies.push({ day: 0, clubId: u, personId: extra.id });
  const star = squad.find((p) => p.role === 'CM')!;
  star.skills = star.skills.map(() => 90);
  star.contract!.until = s.season;
  const next = fullSeasonEnd(playSeason(s));
  expect(next.people[star.id].clubId).toBe(u);
  expect(next.people[extra.id].clubId).not.toBe(u);
});

/** The keeper is cover, one permanent place has just been freed, and the other 25 wages are set to the amounts given. */
function placeFreed(): { s: GameState; temp: Person; full: number } {
  const s = playMatch(reviewerFixture());
  const u = s.userClub;
  const [temp] = temps(s, u);
  const out = must(s, { type: 'release', personId: members(s, u, 'senior').filter((p) => p.role === 'FB').sort(byNumber)[0].id });
  expect(registered(out, u)).toHaveLength(25);
  return { s: out, temp: out.people[temp.id], full: roundWage(wageDemand(out, out.people[temp.id])) };
}

/** Leave exactly this much room under the weekly cap for the 25 permanent players, with money no object. */
function leaveRoom(s: GameState, room: number): void {
  const squad = registered(s, s.userClub);
  const total = MONEY.wageCap - room;
  const each = Math.floor(total / squad.length);
  squad.forEach((p, i) => { p.contract!.wage = each + (i < total - each * squad.length ? 1 : 0); });
  s.clubs[s.userClub].cash = 10_000_000_000;
}

test('registering cover needs room for the whole new wage, to the penny', () => {
  const { s, temp, full } = placeFreed();
  expect(full).toBeGreaterThan(temp.contract!.wage);
  for (const room of [full - temp.contract!.wage, 25_000, full - 1]) {
    leaveRoom(s, room);
    const refused = dispatch(s, { type: 'register', personId: temp.id });
    expect(refused.error).toMatch(/wage cap/);
    expect(refused.state.people[temp.id].temporary).toBe(true);
    expect(refused.state.people[temp.id].contract).toEqual(temp.contract);
  }
  leaveRoom(s, full);
  const done = must(s, { type: 'register', personId: temp.id });
  expect(done.people[temp.id].temporary).toBeUndefined();
  expect(spendable(done, done.userClub).wageRoom).toBe(0);
});

test('registering cover cannot use the money an agreed arrival is waiting for', () => {
  const freed = placeFreed();
  const { temp, full } = freed;
  const u = freed.s.userClub;
  // A second place, for the arrival.
  const s = must(freed.s, { type: 'release', personId: members(freed.s, u, 'senior').filter((p) => p.role === 'CB').sort(byNumber)[0].id });
  for (const p of registered(s, u)) p.contract!.wage = 100_000;
  const arrival = Object.values(s.people).filter((p) => p.squad === 'pool').sort(byNumber)[0];
  s.signings = [{ id: `q${++s.serial}`, seq: s.serial, day: s.day, personId: arrival.id, clubId: u, fee: 1_000_000, wage: 100_000, status: 'queued', reason: 'waiting' }];
  // Enough cash for the fee (already held back) if only the difference in the keeper's wage were counted.
  const spare = (wage: number) => fundedOutlay(s, u, wage);
  s.clubs[u].cash = 1_000_000_000;
  s.clubs[u].cash -= spare(full - temp.contract!.wage);
  expect(spare(full)).toBeLessThan(0);
  const refused = dispatch(s, { type: 'register', personId: temp.id });
  expect(refused.error).toMatch(/agreed/);
  expect(refused.state.people[temp.id].temporary).toBe(true);
  expect(refused.state.signings![0].status).toBe('queued');
  s.clubs[u].cash += -spare(full);
  must(s, { type: 'register', personId: temp.id });
});
