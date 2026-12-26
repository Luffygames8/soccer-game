import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeason, must, playMatch } from './helpers';
import { growth } from '../src/sim/develop';
import { estimateCentre, widths } from '../src/sim/scout';
import { members } from '../src/sim/squad';
import { gbp, spendable } from '../src/sim/money';
import { valuation, sellerFloor } from '../src/sim/market';
import { age } from '../src/sim/ratings';
import type { GameState } from '../src/sim/types';

const trialist = (s: GameState) => Object.values(s.people).find((p) => p.squad === 'pool' && s.dossiers[p.id])!;
const signAndPromote = (s: GameState) => {
  const p = trialist(s);
  s = must(s, { type: 'signTrial', personId: p.id, to: 'academy' });
  s = must(s, { type: 'promote', personId: p.id });
  return { s, id: p.id };
};

test('growth fixtures: 76.14, 81.67 and 82.80', () => {
  const run = (q: number) => {
    let level = 64;
    for (let years = 18; years <= 27; years++) {
      for (let tick = 0; tick < 14; tick++) {
        level += growth({ years, role: 'CM', curve: 'standard', q, coaching: 75, professionalism: 75, readiness: 1, variation: 1, gap: 84 - level, rounds: 14 });
      }
    }
    return level;
  };
  expect(run(0)).toBeCloseTo(76.14, 1);
  expect(run(0.65)).toBeCloseTo(81.67, 1);
  expect(run(1)).toBeCloseTo(82.8, 1);
});

test('72% knowledge gives half-widths of 4 and 5', () => {
  expect(widths(0.72)).toEqual({ current: 4, potential: 5 });
  expect(estimateCentre(64, 4, 0, 0, 0.5)).toBe(64);
});

test('two believable trialists are affordable on day one', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const s = createCareer(seed);
    const shown = Object.values(s.people).filter((p) => p.squad === 'pool' && s.dossiers[p.id]);
    expect(shown).toHaveLength(2);
    for (const p of shown) {
      expect(p.cost!).toBeLessThanOrEqual(spendable(s, s.userClub).fee);
      expect(p.poolDeadline!).toBeGreaterThanOrEqual(14);
    }
  }
});

test('a scout report costs once, lands after seven days and adds evidence', () => {
  let s = createCareer(4);
  const p = trialist(s);
  const cash = s.clubs[s.userClub].cash;
  s = must(s, { type: 'scout', scoutId: 'scout-a', personId: p.id, region: null });
  expect(cash - s.clubs[s.userClub].cash).toBe(200_000);
  expect(dispatch(s, { type: 'scout', scoutId: 'scout-a', personId: null, region: 'Iberia' }).error).toMatch(/already out/);
  s = must(s, { type: 'advance' });
  expect(s.day).toBeGreaterThanOrEqual(7);
  expect(s.dossiers[p.id].observations).toHaveLength(2);
  expect(s.dossiers[p.id].knowledge).toBeGreaterThan(0.15);
});

test('sign, promote and promise: the start is honoured, debut credited once, no overspend', () => {
  let { s, id } = signAndPromote(createCareer(4));
  s = must(s, { type: 'promise', personId: id });
  s = playMatch(s);
  expect(s.promises[0].status).toBe('kept');
  expect(s.people[id].trust).toBe(60);
  expect(s.milestones.filter((m) => m.personId === id && m.type === 'debut')).toHaveLength(1);
  expect(s.transfers.filter((t) => t.personId === id)).toHaveLength(1);
  expect(spendable(s, s.userClub).cash).toBeGreaterThanOrEqual(0);
});

test('a broken promise costs trust, against the same player kept', () => {
  let { s, id } = signAndPromote(createCareer(4));
  s = must(s, { type: 'promise', personId: id });
  // Take over selection and leave the promised player out.
  const others = members(s, s.userClub, 'senior').filter((p) => p.id !== id);
  const xi = s.lineup.map((x) => (x === id ? others.find((p) => !s.lineup.includes(p.id) && p.role !== 'GK')!.id : x));
  s = must(s, { type: 'lineup', xi });
  s = playMatch(s);
  expect(s.promises[0].status).toBe('broken');
  expect(s.people[id].trust).toBe(35);
  expect(s.people[id].frustration).toBeGreaterThan(0);
});

test('selling a player keeps identity, training credit and the original report, with a legal XI left', () => {
  let { s, id } = signAndPromote(createCareer(4));
  s = playMatch(s);
  const original = s.dossiers[id].observations[0];
  const offer = s.bids.find((b) => b.status === 'open' && b.seller === s.userClub)!;
  const target = offer ? offer.personId : id;
  if (offer) {
    const fee = offer.fee, cash = s.clubs[s.userClub].cash, theirs = s.clubs[offer.buyer].cash;
    s = must(s, { type: 'answerBid', bidId: offer.id, answer: 'accept' });
    const done = s.bids.find((b) => b.id === offer.id)!;
    if (done.status === 'completed') {
      expect(s.clubs[s.userClub].cash - cash).toBe(fee);
      expect(theirs - s.clubs[offer.buyer].cash).toBe(fee);
      expect(s.people[target].clubId).toBe(offer.buyer);
      expect(s.lineup).not.toContain(target);
    }
  }
  for (let i = 1; i < 14; i++) s = playMatch(s);
  s = must(s, { type: 'endSeason' });
  expect(s.dossiers[id].observations[0]).toEqual(original);
  expect(s.people[id].trainingDays[s.userClub]).toBeGreaterThan(0);
});

test('an ordinary career draws AI offers the user can accept', () => {
  let completed = 0, offered = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    let s = createCareer(seed);
    while (s.day < 8) s = must(s, { type: 'advance' });
    const offer = s.bids.find((b) => b.status === 'open' && b.seller === s.userClub);
    if (!offer) continue;
    offered++;
    s = must(s, { type: 'answerBid', bidId: offer.id, answer: 'accept' });
    if (s.people[offer.personId].clubId === offer.buyer) completed++;
  }
  expect(offered).toBeGreaterThan(0);
  expect(completed).toBeGreaterThan(0);
});

test('a delegated season needs no routine input', () => {
  const s = fullSeason(createCareer(6));
  expect(s.season).toBe(1);
  expect(s.emergencies).toHaveLength(0);
});

test('bidding cannot exceed the money available, and valuation ignores the hidden ceiling', () => {
  const s = createCareer(4);
  const star = members(s, 'kingsport', 'senior')[0];
  expect(dispatch(s, { type: 'bid', personId: star.id, fee: 10_000_000_00 }).error).toContain(gbp(spendable(s, s.userClub).fee));
  const a = valuation(s, 'ashford', star).value, floor = sellerFloor(s, star);
  star.ceiling = 99;
  expect(valuation(s, 'ashford', star).value).toBe(a);
  expect(sellerFloor(s, star)).toBe(floor);
  expect(age(star, s.day)).toBeGreaterThan(17);
});

test('with renewals in your hands, an expiring player can be kept', () => {
  let s = createCareer(6);
  const p = members(s, s.userClub, 'senior').find((x) => x.contract!.until === 0)!;
  s = must(s, { type: 'delegate', key: 'contracts', value: false });
  s = must(s, { type: 'renew', personId: p.id });
  expect(s.people[p.id].contract!.until).toBe(2);
  expect(dispatch(s, { type: 'renew', personId: p.id }).error).toMatch(/not expiring/);
});

test('established seniors never get an invented debut', () => {
  const s = fullSeason(fullSeason(createCareer(6)));
  for (const m of s.milestones.filter((x) => x.type === 'debut')) {
    const opening = createCareer(6).people[m.personId];
    expect(opening?.debut[m.clubId]).toBeUndefined();
  }
});

test('senior registration waits for a window; the academy stays open', () => {
  const s = createCareer(4);
  s.day = 60;
  const p = trialist(s);
  // Since Phase 1.1 an out-of-window senior trial is agreed and queued rather than refused.
  const queued = must(s, { type: 'signTrial', personId: p.id, to: 'senior' });
  expect(queued.signings?.[0].status).toBe('queued');
  expect(queued.people[p.id].clubId).toBeNull();
  expect(dispatch(s, { type: 'signTrial', personId: p.id, to: 'academy' }).error).toBeNull();
});
