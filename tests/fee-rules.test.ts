// Rules 13: computer offers leave room to counter, and their development spending keeps to the fee limit.
import { expect, test } from 'vitest';
import { createCareer } from './helpers';
import { answerBid, beyondLimit, buyerLimit, valuation, wageDemand, roundWage } from '../src/sim/market';
import { recruit, rivalSignings, trialDay } from '../src/sim/recruit';
import { parseSave, serialize } from '../src/sim/save';
import type { Bid, GameState } from '../src/sim/types';

const computers = (s: GameState) => s.fixtureClubs.filter((c) => c !== s.userClub);

/** Every offer the computer clubs make on the first day of a career, with what each would pay at most. */
function offers(rules: number, seeds = 30): { s: GameState; bid: Bid; ceiling: number }[] {
  const out: { s: GameState; bid: Bid; ceiling: number }[] = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const s = { ...createCareer(seed), rules };
    for (const club of computers(s)) {
      const before = s.bids.length;
      recruit(s, club, 0);
      for (const bid of s.bids.slice(before).filter((b) => b.seller === s.userClub && b.status === 'open')) {
        const ceiling = Math.min(valuation(s, club, s.people[bid.personId]).value, buyerLimit(s, club, bid.wage));
        out.push({ s: structuredClone(s), bid: { ...bid }, ceiling });
      }
    }
  }
  return out;
}

test('an offer opens below the most the club would pay, or says that it is firm', () => {
  const made = offers(13);
  expect(made.length).toBeGreaterThan(5);
  for (const { bid, ceiling } of made) {
    if (bid.firm) expect(bid.fee).toBeLessThanOrEqual(ceiling);
    else {
      expect(bid.fee).toBeLessThan(ceiling);
      expect(bid.fee).toBeGreaterThanOrEqual(Math.floor(ceiling * 0.9 / 1000) * 1000);
    }
  }
  // The earlier rules are untouched: the offer is the ceiling and nothing is marked.
  for (const { bid, ceiling } of offers(12)) expect([bid.fee, bid.firm]).toEqual([ceiling, undefined]);
});

test('a counter can succeed within the room left, and a firm offer takes none', () => {
  const open = offers(13).find((x) => !x.bid.firm)!;
  const won = structuredClone(open.s);
  expect(answerBid(won, open.bid.id, 'counter', open.ceiling)).toBeNull();
  expect(won.bids.find((b) => b.id === open.bid.id)!.status).not.toBe('withdrawn');
  const lost = structuredClone(open.s);
  expect(answerBid(lost, open.bid.id, 'counter', open.ceiling + 1)).toBeNull();
  expect(lost.bids.find((b) => b.id === open.bid.id)!.status).toBe('withdrawn');
  const firm = structuredClone(open.s);
  firm.bids.find((b) => b.id === open.bid.id)!.firm = true;
  expect(answerBid(firm, open.bid.id, 'counter', open.ceiling)).toBe('This offer is firm');
  expect(parseSave(serialize(firm)).bids.find((b) => b.id === open.bid.id)!.firm).toBe(true);
});

test('accepting is refused once the buyer can no longer afford the fee, and moves nothing', () => {
  const { s, bid } = offers(13)[0];
  s.clubs[bid.buyer].board = 0;
  const cash = [s.clubs[bid.buyer].cash, s.clubs[bid.seller].cash];
  expect(answerBid(s, bid.id, 'accept')).toBeNull();
  expect(s.bids.find((b) => b.id === bid.id)!.status).toBe('withdrawn');
  expect(s.people[bid.personId].clubId).toBe(s.userClub);
  expect([s.clubs[bid.buyer].cash, s.clubs[bid.seller].cash]).toEqual(cash);
});

test('a computer club does not choose a development cost above its limit; the manager and earlier rules are not asked', () => {
  const s = createCareer(1);
  const p = Object.values(s.people).find((x) => x.squad === 'pool' && x.cost)!;
  const club = computers(s)[0];
  s.clubs[club].board = 0;
  expect(beyondLimit(s, club, p, 0)).toBe(true);
  expect(beyondLimit(s, s.userClub, p, 0)).toBe(false);
  expect(beyondLimit({ ...s, rules: 12 }, club, p, 0)).toBe(false);
  s.clubs[club].board = s.clubs[club].cash = 100_000_000;
  expect(beyondLimit(s, club, p, roundWage(wageDemand(s, p)))).toBe(false);
});

test('a stretched club takes no pool player with a development cost, and nobody is charged twice', () => {
  const run = (rules: number, poor: boolean) => {
    let signed = 0, charged = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = { ...createCareer(seed), rules };
      if (poor) for (const c of computers(s)) s.clubs[c].board = 0;
      for (const p of Object.values(s.people).filter((x) => x.squad === 'pool' && x.cost)) {
        s.day = trialDay(s, p.id) + 1;
        rivalSignings(s);
        const to = s.people[p.id].clubId;
        if (!to) continue;
        signed++;
        charged += s.txns.filter((t) => t.clubId === to && t.key.startsWith(`trial:${p.id}:`)).length;
      }
    }
    return { signed, charged };
  };
  expect(run(12, true).signed).toBeGreaterThanOrEqual(run(13, true).signed);
  expect(run(13, true).signed).toBe(0);
  const open = run(13, false);
  expect(open.signed).toBeGreaterThan(0);
  expect(open.charged).toBe(open.signed);
});

test('an offer held up by the least a serious one can be is marked firm and takes no counter', () => {
  const firm = offers(13, 120).filter((x) => x.bid.firm);
  expect(firm.length).toBeGreaterThan(0);
  for (const { s, bid, ceiling } of firm) {
    expect(bid.fee).toBeLessThanOrEqual(ceiling);
    expect(answerBid(s, bid.id, 'counter', bid.fee * 2)).toBe('This offer is firm');
  }
});
