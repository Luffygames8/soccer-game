// Regression tests for the rules 11 recruitment fixes: what a computer club may judge, pay and sign, and what the
// manager is told. Seeds are fixed per test (1 unless a test lists several). Computer clubs are every club but
// the manager's. Each test works on a fresh career; nothing is shared between tests.
import { expect, test } from 'vitest';
import { createCareer, fullSeasonEnd, must, playMatch, playSeason, dispatch } from './helpers';
import { judge } from '../src/sim/evidence';
import { emptyLine } from '../src/sim/generate';
import { needs, publicInterest, recruit, rivalSignings, shortlist, trialDay } from '../src/sim/recruit';
import { answerBid, buyerLimit, move, registered, roundWage, seniorPlaces, valuation, wageDemand } from '../src/sim/market';
import { stretched } from '../src/sim/planning';
import { allClubs, sameMarket } from '../src/sim/leagues';
import { members } from '../src/sim/squad';
import { lineCounts } from '../src/sim/generate';
import { age } from '../src/sim/ratings';
import { ACADEMY_PLACES, COVERAGE, RULES_VERSION, SENIOR_MAX, YEAR } from '../src/sim/rules';
import type { Bid, GameState, Person } from '../src/sim/types';

const computers = (s: GameState): string[] => allClubs(s).filter((c) => c !== s.userClub);
const byId = (a: Person, b: Person) => a.id.localeCompare(b.id);

/** A senior player of a computer club, and that club's observer (a different computer club). */
function rivalPlayer(s: GameState): { club: string; observer: string; p: Person } {
  const club = computers(s)[0];
  const observer = computers(s)[1];
  const p = members(s, club, 'senior').sort(byId)[0];
  return { club, observer, p };
}

// ---- 1. Evidence: one appearance moves the judgement only a little ----

test('1. one 90-minute appearance moves a debutant\'s judged level by at most 3 points', () => {
  for (const seed of [1, 2, 3]) {
    const s = playMatch(createCareer(seed));
    const { club, observer, p } = rivalPlayer(s);
    expect(s.fixtures.some((f) => f.season === s.season && f.result && (f.home === club || f.away === club))).toBe(true);
    // Debutant: no seasons on record. The club has played this season, but he has not appeared.
    const before = structuredClone(s);
    before.people[p.id].seasons = [];
    const after = structuredClone(before);
    const line = emptyLine(after.season, club);
    line.apps = 1; line.starts = 1; line.minutes = 90; line.ratingSum = 6.8;
    after.people[p.id].seasons = [line];
    const a = judge(before, observer, before.people[p.id]).level;
    const b = judge(after, observer, after.people[p.id]).level;
    expect(Math.abs(b - a), `seed ${seed} debutant ${p.id}: ${a} -> ${b}`).toBeLessThanOrEqual(3);
  }
});

test('1. one 90-minute appearance moves a regular\'s judged level by at most 3 points after he misses the first match', () => {
  for (const seed of [1, 2, 3]) {
    const s = playMatch(createCareer(seed));
    const { club, observer, p } = rivalPlayer(s);
    // Non-vacuous: the club has a played match this season that he missed.
    expect(s.fixtures.some((f) => f.season === s.season && f.result && (f.home === club || f.away === club))).toBe(true);
    // Regular: full minutes last season for this club, none yet this season, though the club has played a match.
    const last = emptyLine(s.season - 1, club);
    last.apps = 14; last.starts = 14; last.minutes = 14 * 90; last.ratingSum = 14 * 6.8;
    const before = structuredClone(s);
    before.people[p.id].seasons = [last];
    const after = structuredClone(before);
    const line = emptyLine(after.season, club);
    line.apps = 1; line.starts = 1; line.minutes = 90; line.ratingSum = 6.8;
    after.people[p.id].seasons = [last, line];
    const a = judge(before, observer, before.people[p.id]).level;
    const b = judge(after, observer, after.people[p.id]).level;
    expect(Math.abs(b - a), `seed ${seed} regular ${p.id}: ${a} -> ${b}`).toBeLessThanOrEqual(3);
  }
});

// ---- 2. Market: a computer buyer's offer to the manager never exceeds its buyer limit ----

test('2. over five seeds, no computer offer to the manager exceeds buyerLimit, and a stretched club makes no paid offer', () => {
  let offers = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    const s = createCareer(seed);
    for (const club of computers(s)) {
      const before = s.bids.length;
      recruit(s, club, 0);
      for (const b of s.bids.slice(before)) {
        if (b.buyer !== club || b.seller !== s.userClub) continue;
        offers++;
        const limit = buyerLimit(s, club, b.wage);
        expect(b.fee, `seed ${seed} ${club} offer ${b.id}: fee ${b.fee} over limit ${limit}`).toBeLessThanOrEqual(limit);
      }
    }
  }
  // Non-vacuous: computer offers to the manager were actually made.
  expect(offers).toBeGreaterThan(0);
});

test('2. a stretched computer club makes no paid offer to the manager', () => {
  let offersChecked = 0;
  for (const seed of [1, 2, 3]) {
    const s = createCareer(seed);
    const club = computers(s)[0];
    // Stretched: cash is below the project reserve (planning.ts). Forced here, every other input left alone.
    s.clubs[club].cash = 0;
    expect(stretched(s, club), `seed ${seed} ${club} stretched`).toBe(true);
    const before = s.bids.length;
    recruit(s, club, 0);
    const paid = s.bids.slice(before).filter((b) => b.buyer === club && b.seller === s.userClub && b.fee > 0);
    expect(paid, `seed ${seed} paid offers from a stretched club`).toEqual([]);
    expect(buyerLimit(s, club, 100_000)).toBe(0);
    offersChecked++;
  }
  expect(offersChecked).toBe(3);
});

/** The first seed whose computer clubs bid for a player of the manager's, with that open bid. */
function openOffer(): { s: GameState; bid: Bid } {
  for (const seed of [1, 2, 3, 4, 5]) {
    const s = createCareer(seed);
    for (const club of computers(s)) {
      recruit(s, club, 0);
      const bid = s.bids.find((b) => b.buyer !== s.userClub && b.seller === s.userClub && b.status === 'open' && b.buyer === club);
      if (bid) return { s, bid };
    }
  }
  throw new Error('no computer offer to the manager in seeds 1-5');
}

test('2. answering a computer offer with a counter above buyerLimit is refused: the bid is withdrawn and nothing moves', () => {
  const { s, bid } = openOffer();
  const p = s.people[bid.personId];
  const limit = buyerLimit(s, bid.buyer, bid.wage);
  const max = Math.min(valuation(s, bid.buyer, p).value, limit);
  const counter = limit + 1;
  expect(counter).toBeGreaterThan(max);
  expect(counter).toBeGreaterThan(bid.fee);
  const clubBefore = p.clubId;
  const feeBefore = bid.fee;
  const err = answerBid(s, bid.id, 'counter', counter);
  expect(err).toBeNull();
  expect(bid.status).toBe('withdrawn');
  expect(bid.fee).toBe(feeBefore);
  expect(bid.reason).toMatch(/would not pay/);
  expect(p.clubId).toBe(clubBefore);
});

// ---- 3. A shortlisted free agent held back by the manager is never taken by a computer club ----

/** How many computer-club shortlists (every need, every club) hold this player. */
function listings(s: GameState, id: string): number {
  let n = 0;
  for (const club of computers(s)) for (const need of needs(s, club)) {
    if (shortlist(s, club, need, new Set()).some((t) => t.person.id === id)) n++;
  }
  return n;
}

test('3. a shortlisted free agent with unattachedSeasons > 2 is off every computer club\'s shortlist, and the manager can still sign him', () => {
  for (const seed of [1, 3, 4]) {
    let s = createCareer(seed);
    const uc = s.userClub;
    // Pick a pool player the computer shortlists would want if he were not held back. Control first, then the rule.
    const pool = Object.values(s.people).filter((x) => x.squad === 'pool' && age(x, s.day) >= 18 && sameMarket(s, uc, x)).sort(byId);
    let p: Person | undefined;
    for (const x of pool) {
      move(s, x, null, 'free', 0);
      x.unattachedSeasons = 2;
      x.cost = 0;
      if (listings(s, x.id) > 0) { p = x; break; }
      s.people[x.id].squad = 'pool';
    }
    expect(p, `seed ${seed}: a free agent the computer shortlists would take`).toBeDefined();
    p!.unattachedSeasons = 3;
    s = must(s, { type: 'shortlist', personId: p!.id });
    expect(s.dossiers[p!.id].shortlisted).toBe(true);
    expect(listings(s, p!.id), `seed ${seed}: shortlisted free agent on a computer shortlist`).toBe(0);
    // The manager can still sign him (first window, so no queueing).
    const signed = dispatch(s, { type: 'signTrial', personId: p!.id, to: 'senior' });
    expect(signed.error, `seed ${seed} manager signing`).toBeNull();
    expect(signed.state.people[p!.id].clubId).toBe(uc);
  }
});

test('3. at rollover, cover and the shortlist never sign a shortlisted free agent with unattachedSeasons > 2 for a computer club', () => {
  for (const seed of [1, 2]) {
    let s = playSeason(createCareer(seed));
    const uc = s.userClub;
    const p = Object.values(s.people).filter((x) => x.squad === 'pool' && age(x, s.day) >= 18 && sameMarket(s, uc, x)).sort(byId)[0];
    move(s, p, null, 'free', 0);
    p.unattachedSeasons = 3;
    p.cost = 0;
    s = must(s, { type: 'shortlist', personId: p.id });
    const transfersBefore = s.transfers.length;
    s = fullSeasonEnd(s);
    const later = s.transfers.slice(transfersBefore).filter((t) => t.personId === p.id);
    // Non-vacuous: he is still on the free list after rollover, so the manager's shortlist is what kept him there.
    expect(s.people[p.id].squad, `seed ${seed} after rollover`).toBe('free');
    const toComputer = later.filter((t) => t.to !== null && t.to !== uc);
    expect(toComputer, `seed ${seed}: computer club signed him`).toEqual([]);
  }
});

// ---- 4. Opening-pool youngsters get a trial day, and some are signed by computer clubs ----

test('4. an opening-pool player (id p..., squad pool) has a trial day between 20 and 45, and some are signed by computer clubs', () => {
  let signedByComputer = 0;
  let checked = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const s = createCareer(seed);
    const pool = Object.values(s.people).filter((p) => p.squad === 'pool' && /^p/.test(p.id));
    const days = new Map<number, string[]>();
    for (const p of pool) {
      const d = trialDay(s, p.id);
      expect(d, `seed ${seed} ${p.id} trial day`).toBeGreaterThanOrEqual(20);
      expect(d, `seed ${seed} ${p.id} trial day`).toBeLessThanOrEqual(45);
      days.set(d, [...(days.get(d) ?? []), p.id]);
      checked++;
    }
    // Each trial day is run on its own clone, the day after it falls due, as the calendar would.
    for (const [d, ids] of days) {
      const run = structuredClone(s);
      run.day = d + 1;
      rivalSignings(run);
      for (const id of ids) {
        const q = run.people[id];
        if (q.clubId !== null && q.clubId !== s.userClub && (q.squad === 'senior' || q.squad === 'academy')) signedByComputer++;
      }
    }
  }
  expect(checked).toBeGreaterThan(0);
  expect(signedByComputer, 'pool youngsters signed by computer clubs over six seeds').toBeGreaterThan(0);
}, 120_000);

// ---- 5. Squad cover at rollover: a computer club at the maximum with a line short makes room for cover ----

/** Brings a computer club to exactly the senior maximum with no goalkeeper on its books, as a mid-season state. */
function shortOfKeepers(s: GameState, club: string): void {
  for (const p of Object.values(s.people)) {
    if (p.clubId === club && p.role === 'GK' && (p.squad === 'senior' || p.squad === 'academy')) move(s, p, null, 'departed', 0);
  }
  // Controlled fixture: no goalkeeper is available on the open market either, so cover is the only route left.
  for (const p of Object.values(s.people)) {
    if (p.role === 'GK' && (p.squad === 'pool' || p.squad === 'free')) p.squad = 'departed';
  }
  for (const p of members(s, club, 'senior').sort(byId).reverse()) {
    if (registered(s, club).length <= SENIOR_MAX) break;
    if (p.role !== 'GK') move(s, p, null, 'departed', 0);
  }
  const fillers = Object.values(s.people).filter((p) => (p.squad === 'pool' || p.squad === 'free') && p.role !== 'GK'
    && age(p, s.day) >= 18 && sameMarket(s, club, p)).sort(byId);
  for (const p of fillers) {
    if (seniorPlaces(s, club) >= SENIOR_MAX) break;
    move(s, p, club, 'senior', 0);
    p.contract = { wage: roundWage(wageDemand(s, p)), until: s.season + 2 };
  }
  // Controlled fixture: the academy is full, so the rollover intake adds no keeper of its own.
  const academyFillers = Object.values(s.people).filter((p) => (p.squad === 'pool' || p.squad === 'free') && p.role !== 'GK'
    && sameMarket(s, club, p)).sort(byId);
  for (const p of academyFillers) {
    if (members(s, club, 'academy').length >= ACADEMY_PLACES) break;
    move(s, p, club, 'academy', 0);
  }
  // Contracts run past the rollover and nobody is old enough to retire, so no one leaves before cover is decided.
  for (const p of members(s, club, 'senior')) {
    p.contract = { wage: p.contract!.wage, until: s.season + 2 };
    p.born = s.day - 24 * YEAR;
  }
  expect(seniorPlaces(s, club), `${club} places`).toBe(SENIOR_MAX);
  expect(lineCounts(registered(s, club)).GK).toBeLessThan(COVERAGE.GK);
}

test('5. rules 11: a computer club at the senior maximum with a line below cover lets a spare player go and fills the line', () => {
  for (const seed of [1, 2]) {
    let s = playSeason(createCareer(seed));
    const club = computers(s)[0];
    shortOfKeepers(s, club);
    s = fullSeasonEnd(s);
    // A place is made, so whoever is found (a keeper from the new intake of the pool, or cover) fits within it.
    expect(seniorPlaces(s, club), `seed ${seed} places`).toBeLessThanOrEqual(SENIOR_MAX);
    expect(lineCounts(registered(s, club)).GK, `seed ${seed} keepers`).toBeGreaterThanOrEqual(COVERAGE.GK);
  }
}, 120_000);

// Characterisation, not a fix check. A rules 10 career is moved to the current rules at the start of the new season
// (season.ts, before squad cover runs), so the at-maximum branch is reached at rollover for every save.
test('5. rules before 11 (characterisation): the rollover moves the career to the current rules before squad cover runs', () => {
  for (const seed of [1, 2]) {
    const base = createCareer(seed);
    base.rules = 10;
    let s = playSeason(base);
    const club = computers(s)[0];
    shortOfKeepers(s, club);
    expect(s.rules).toBe(10);
    s = fullSeasonEnd(s);
    expect(s.rules, `seed ${seed}: rules after rollover`).toBe(RULES_VERSION);
  }
}, 120_000);

// ---- 6. Public interest: the row reads what became of the manager's offer, and names no one unless it was signed ----

test('6. after the manager accepts a computer offer the public row reads signed and names the player', () => {
  const { s, bid } = openOffer();
  const row = (s.interest ?? []).find((x) => x.clubId === bid.buyer && x.personId === bid.personId && x.season === s.season);
  expect(row, 'interest row for the offer').toBeDefined();
  expect(publicInterest(s).find((x) => x.id === row!.id)?.status).toBe('offer');
  const err = answerBid(s, bid.id, 'accept');
  expect(err).toBeNull();
  expect(bid.status).toBe('completed');
  const shown = publicInterest(s).find((x) => x.id === row!.id);
  expect(shown?.status).toBe('signed');
  expect(shown?.personId).toBe(bid.personId);
});

test('6. after the manager declines a computer offer the public row reads no agreement and names no one', () => {
  const { s, bid } = openOffer();
  const row = (s.interest ?? []).find((x) => x.clubId === bid.buyer && x.personId === bid.personId && x.season === s.season);
  expect(row, 'interest row for the offer').toBeDefined();
  const err = answerBid(s, bid.id, 'decline');
  expect(err).toBeNull();
  expect(bid.status).toBe('rejected');
  const shown = publicInterest(s).find((x) => x.id === row!.id);
  expect(shown?.status).toBe('no agreement');
  expect(shown?.personId).toBeNull();
});

test('7. a stretched computer club at the maximum still ends rollover with every line covered', () => {
  for (const seed of [1, 2]) {
    let s = playSeason(createCareer(seed));
    const club = computers(s)[0];
    shortOfKeepers(s, club);
    s.clubs[club].cash = -100_000_000;
    expect(stretched(s, club)).toBe(true);
    s = fullSeasonEnd(s);
    expect(seniorPlaces(s, club), `seed ${seed} places`).toBeLessThanOrEqual(SENIOR_MAX);
    expect(lineCounts(registered(s, club)).GK, `seed ${seed} keepers`).toBeGreaterThanOrEqual(COVERAGE.GK);
  }
}, 120_000);

test('8. a second bid by the same club for the same player is read by its own outcome', () => {
  const { s, bid } = openOffer();
  // The club's earlier, declined offer for him, as last window leaves it.
  s.bids.unshift({ ...bid, id: 'b-old', day: bid.day - 100, status: 'rejected' });
  // A club can file several plans on one day, so take the one that made this offer.
  const made = s.interest!.find((x) => x.clubId === bid.buyer && x.personId === bid.personId && x.status === 'bid')!;
  const row = publicInterest(s).find((x) => x.id === made.id)!;
  expect(row.status).toBe('offer');
});
