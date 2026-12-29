// Rules 11 willingness: a player's refusal is his own affair, not a matter of how many teammates the club has
// released, and a player who wanted to leave is not bought straight back after a sale. Rules 10 is the old
// behaviour, kept for saves made before. Seed 1 throughout; each variant runs with contracts delegated and by hand.
import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeasonEnd, must, playMatch, playSeason } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { renewalRefusal, walkedOut, wishOf } from '../src/sim/personality';
import { COVERAGE, ROLE_LINE, SENIOR_MIN, TALK, YEAR } from '../src/sim/rules';
import { lineCounts } from '../src/sim/generate';
import { age } from '../src/sim/ratings';
import { advanceTo } from '../src/sim/season';
import { bidWage, move, needsCover, registered, renewError, sellerFloor, userBid, windowOpen, wouldRefuse } from '../src/sim/market';
import { allClubs } from '../src/sim/leagues';
import type { Bid, GameState, Person } from '../src/sim/types';

const MODES: [string, boolean][] = [['contracts delegated', true], ['contracts by hand', false]];
const computers = (s: GameState): string[] => allClubs(s).filter((c) => c !== s.userClub);
const BOUGHT_BACK = /will not come back/;

/** A senior defender who wants to play for a club he does not get to play for. Age, contract and trust are the refusal's inputs. */
function makeRefuser(s: GameState, p: Person): void {
  p.born = s.day - 24 * YEAR;
  p.skills = p.skills.map(() => 50);
  p.contract!.until = s.season;
  p.trust = 0;
  p.chances = { club: p.clubId!, minutes: Array(TALK.sustained).fill(0) };
  expect(age(p, s.day)).toBe(24);
  expect(renewalRefusal(s, p)).not.toBeNull();
}

/** Seed 1, season complete, window closed, before rollover. Rules 10 is the old behaviour. */
function refuser(delegated: boolean, rules: 10 | 11 = 11): { s: GameState; id: string } {
  const base: GameState = rules === 11 ? createCareer(1) : { ...createCareer(1), rules: 10 };
  let s = must(playSeason(base), { type: 'delegate', key: 'contracts', value: delegated });
  const uc = s.userClub;
  const defenders = members(s, uc, 'senior').filter((p) => ROLE_LINE[p.role] === 'DEF');
  const p = defenders.find((x) => wishOf(s.seed, x) === 'stage' || wishOf(s.seed, x) === 'minutes');
  expect(p, 'a defender who wants to leave').toBeDefined();
  makeRefuser(s, p!);
  expect(defenders.length).toBeGreaterThan(COVERAGE.DEF);
  s = parseSave(serialize(s));
  return { s, id: p!.id };
}

/**
 * The manager releases teammates until the back line is down to cover, the refuser among them. Only
 * players who would not refuse themselves are let go, so no other walkout is recorded.
 */
function releaseToCover(s0: GameState, id: string): GameState {
  let s = s0;
  const uc = s.userClub;
  for (let guard = 0; guard < 10; guard++) {
    const back = registered(s, uc).filter((p) => ROLE_LINE[p.role] === 'DEF');
    if (back.length <= COVERAGE.DEF) break;
    const extra = back.find((p) => p.id !== id && !wouldRefuse(s, p));
    expect(extra, 'a teammate to release').toBeDefined();
    s = must(s, { type: 'release', personId: extra!.id });
  }
  expect(lineCounts(registered(s, uc))['DEF'], 'back line at cover').toBe(COVERAGE.DEF);
  expect(needsCover(s, uc, s.people[id])).toBe(true);
  return s;
}

/** The same squeeze for a computer club: its extra defenders move out of the squad, as a release would take them. */
function squeezeClub(s: GameState, club: string, id: string): void {
  for (let guard = 0; guard < 10; guard++) {
    const back = registered(s, club).filter((p) => ROLE_LINE[p.role] === 'DEF');
    if (back.length <= COVERAGE.DEF) break;
    const extra = back.find((p) => p.id !== id)!;
    move(s, extra, null, 'free', 0);
  }
  expect(lineCounts(registered(s, club))['DEF']).toBe(COVERAGE.DEF);
  expect(needsCover(s, club, s.people[id])).toBe(true);
}

/** A computer club's defender who wants to leave, with the club's back line squeezed to cover. */
function computerRefuser(rules: 10 | 11): { s: GameState; id: string; club: string } {
  const base: GameState = rules === 11 ? createCareer(1) : { ...createCareer(1), rules: 10 };
  const s = playSeason(base);
  const club = computers(s).find((c) => members(s, c, 'senior').some((p) => ROLE_LINE[p.role] === 'DEF' && ['stage', 'minutes'].includes(wishOf(s.seed, p))));
  expect(club, 'a computer club with a defender who wants to leave').toBeDefined();
  const p = members(s, club!, 'senior').find((x) => ROLE_LINE[x.role] === 'DEF' && ['stage', 'minutes'].includes(wishOf(s.seed, x)))!;
  makeRefuser(s, p);
  squeezeClub(s, club!, p.id);
  return { s: parseSave(serialize(s)), id: p.id, club: club! };
}

/** The squad a club fields after a match is legal: the minimum number, and cover in every line. */
function expectLegal(s: GameState, clubId: string, note: string): void {
  const squad = members(s, clubId, 'senior');
  expect(squad.length, `${note}: squad size`).toBeGreaterThanOrEqual(SENIOR_MIN);
  const lines = lineCounts(squad);
  for (const line of Object.keys(COVERAGE) as (keyof typeof COVERAGE)[]) {
    expect(lines[line], `${note}: ${line} cover`).toBeGreaterThanOrEqual(COVERAGE[line]);
  }
}

// ---- (a) A refuser stays refusing when teammates are released so that he is needed cover ----

test.each(MODES)('(a) %s: renew still returns the refusal once teammates are released, and the refuser leaves at rollover', (_label, delegated) => {
  let { s, id } = refuser(delegated, 11);
  const uc = s.userClub;
  s = releaseToCover(s, id);
  const p = s.people[id];
  const tap = dispatch(s, { type: 'renew', personId: id });
  expect(tap.error).toBe(renewalRefusal(s, p));
  expect(tap.error).not.toBeNull();
  expect(serialize(tap.state)).toBe(serialize(s));

  const departures = s.transfers.length;
  const next = fullSeasonEnd(parseSave(serialize(s)));
  expect(next.people[id].clubId).not.toBe(uc);
  expect(walkedOut(next, uc, id)).toBe(true);
  const first = playMatch(parseSave(serialize(next)));
  expectLegal(first, uc, 'after the first match');
  expect(first.people[id].clubId).not.toBe(uc);
  expect(first.transfers.slice(departures).some((t) => t.personId === id && t.to === uc)).toBe(false);
}, 120_000);

test('(a) a computer club: a refuser who is needed cover still returns the refusal, leaves at rollover, and is not re-signed by his club', () => {
  const { s, id, club } = computerRefuser(11);
  const p = s.people[id];
  expect(renewError(s, p)).toBe(renewalRefusal(s, p));
  expect(renewError(s, p)).not.toBeNull();

  const departures = s.transfers.length;
  const next = fullSeasonEnd(parseSave(serialize(s)));
  expect(next.people[id].clubId).not.toBe(club);
  expect(walkedOut(next, club, id)).toBe(true);
  const first = playMatch(parseSave(serialize(next)));
  expectLegal(first, club, 'after the first match');
  expect(first.people[id].clubId).not.toBe(club);
  expect(first.transfers.slice(departures).some((t) => t.personId === id && t.to === club)).toBe(false);
}, 120_000);

// Rules 10: the old behaviour. A player the club cannot do without does not refuse, so the cover exception holds.
test.each(MODES)('(c) rules 10, %s: a refuser who is needed cover is renewed and stays', (_label, delegated) => {
  let { s, id } = refuser(delegated, 10);
  const uc = s.userClub;
  s = releaseToCover(s, id);
  expect(renewError(s, s.people[id])).toBeNull();
  const tap = dispatch(s, { type: 'renew', personId: id });
  expect(tap.error).toBeNull();
  const next = fullSeasonEnd(parseSave(serialize(tap.state)));
  expect(next.people[id].clubId).toBe(uc);
  expect(walkedOut(next, uc, id)).toBe(false);
  expectLegal(playMatch(parseSave(serialize(next))), uc, 'after the first match');
}, 120_000);

test('(c) rules 10, a computer club: a refuser who is needed cover is renewed and stays', () => {
  const { s, id, club } = computerRefuser(10);
  expect(renewError(s, s.people[id])).toBeNull();
  const next = fullSeasonEnd(parseSave(serialize(s)));
  expect(next.people[id].clubId).toBe(club);
  expectLegal(playMatch(parseSave(serialize(next))), club, 'after the first match');
}, 120_000);

// ---- (b) Selling a player who wanted to leave does not let the buyer's club sell him back at once ----

/** The rivals' accepted offer from the CONTROLLED fixture in international-transfer: pushed onto the bids, then accepted. */
function acceptedSale(s: GameState, id: string): { sold: GameState; buyer: string; bid: Bid } {
  const buyer = computers(s)[0];
  const c = structuredClone(s);
  const bid: Bid = {
    id: `b${++c.serial}`, day: c.day, deadline: c.day + 10, personId: id, buyer, seller: c.userClub, fee: 1_000_00,
    wage: bidWage(c, c.people[id]), countered: false, status: 'open', reason: 'Controlled offer',
    dossier: { estimate: 0, appeal: 0, standing: 0, market: 0 },
  };
  c.bids.push(bid);
  const out = dispatch(c, { type: 'answerBid', bidId: bid.id, answer: 'accept' });
  expect(out.error).toBeNull();
  return { sold: parseSave(serialize(out.state)), buyer, bid };
}

/** The manager's bid for the player, with a fee at the seller's floor so only the return rule can stop it. */
const bidBack = (s: GameState, id: string): string | null => {
  const p = s.people[id];
  const out = userBid(parseSave(serialize(s)), id, sellerFloor(s, p));
  return out;
};

test.each(MODES)('(b) %s: a player who wanted to leave cannot be bought back this season or the next, but can after the second rollover', (_label, delegated) => {
  const { s, id } = refuser(delegated, 11);
  const uc = s.userClub;
  const { sold, buyer, bid } = acceptedSale(s, id);
  // Agreed in the closed window: the deal completes when the next window opens.
  const next = fullSeasonEnd(sold);
  advanceTo(next, next.day + 1);
  expect(next.bids.find((x) => x.id === bid.id)!.status).toBe('completed');
  expect(next.people[id].clubId).toBe(buyer);
  expect(walkedOut(next, uc, id)).toBe(true);
  expect(bidBack(next, id) ?? '', 'the sale season').toMatch(BOUGHT_BACK);

  const endOfSeason = playSeason(parseSave(serialize(next)));
  expect(bidBack(endOfSeason, id) ?? '', 'the rest of the season').toMatch(BOUGHT_BACK);

  const nextSeason = fullSeasonEnd(endOfSeason);
  expect(nextSeason.season).toBe(next.season + 1);
  expect(walkedOut(nextSeason, uc, id)).toBe(true);
  expect(bidBack(nextSeason, id) ?? '', 'the following season').toMatch(BOUGHT_BACK);

  const later = fullSeasonEnd(playSeason(parseSave(serialize(nextSeason))));
  expect(later.season).toBe(next.season + 2);
  expect(walkedOut(later, uc, id)).toBe(false);
  expect(bidBack(later, id) ?? '', 'after the second rollover').not.toMatch(BOUGHT_BACK);
}, 300_000);

test.each(MODES)('(b) control, %s: a contented player sold the same way can be bid for again at once', (_label, delegated) => {
  const { s, id } = refuser(delegated, 11);
  const uc = s.userClub;
  const p = s.people[id];
  p.trust = 100;
  p.chances = { club: uc, minutes: Array(TALK.sustained).fill(90) };
  expect(renewalRefusal(s, p)).toBeNull();
  const { sold, buyer, bid } = acceptedSale(s, id);
  const next = fullSeasonEnd(sold);
  advanceTo(next, next.day + 1);
  expect(next.bids.find((x) => x.id === bid.id)!.status).toBe('completed');
  expect(next.people[id].clubId).toBe(buyer);
  expect(walkedOut(next, uc, id)).toBe(false);
  const err = bidBack(next, id);
  expect(err).toBeNull();
}, 120_000);

// A sale agreed in the closed window completes under the rules in force when the window opens. A rules 10 career
// becomes rules 11 at its first rollover, so the rules 10 sale is made in an open window, on day one of the career.
function openWindowSale(rules: 10 | 11): { s: GameState; id: string; sold: GameState; buyer: string; bid: Bid } {
  const base: GameState = rules === 11 ? createCareer(1) : { ...createCareer(1), rules: 10 };
  const uc = base.userClub;
  const p = members(base, uc, 'senior').find((x) => ROLE_LINE[x.role] === 'DEF' && ['stage', 'minutes'].includes(wishOf(base.seed, x)))!;
  makeRefuser(base, p);
  const s = parseSave(serialize(base));
  expect(windowOpen(s)).toBe(true);
  return { s, id: p.id, ...acceptedSale(s, p.id) };
}

test('(c) rules 10: a sale carries no return restriction, so the buyer can bid for him at once', () => {
  const { sold, id, buyer, bid } = openWindowSale(10);
  const uc = sold.userClub;
  expect(sold.rules).toBe(10);
  expect(sold.bids.find((x) => x.id === bid.id)!.status).toBe('completed');
  expect(sold.people[id].clubId).toBe(buyer);
  expect(walkedOut(sold, uc, id)).toBe(false);
  expect(bidBack(sold, id) ?? '').not.toMatch(BOUGHT_BACK);
  // The same sale under rules 11 does leave the restriction in place: the difference is the rules, not the sale.
  const modern = openWindowSale(11);
  expect(walkedOut(modern.sold, uc, id)).toBe(true);
  expect(bidBack(modern.sold, id) ?? '').toMatch(BOUGHT_BACK);
}, 120_000);
