import { expect, test } from 'vitest';
import { createCareer, dispatch, must, playMatch } from './helpers';
import { pendingDecisions } from '../src/sim/decisions';
import { commitments, spendable } from '../src/sim/money';
import { members } from '../src/sim/squad';
import { serialize, parseSave } from '../src/sim/save';
import { discover, openingTrialists, dossier } from '../src/sim/scout';
import { opportunity } from '../src/sim/develop';
import { matchStories, pleaKey, transferPlea } from '../src/sim/media';
import { move, sellerFloor, valuation } from '../src/sim/market';
import { age, ovr } from '../src/sim/ratings';
import type { Fixture, GameState, PlayerMatch } from '../src/sim/types';

const played = (s: GameState): number =>
  s.fixtures.filter((f) => f.result && (f.home === s.userClub || f.away === s.userClub)).length;
const clone = (s: GameState): GameState => structuredClone(s);
const FEE_3M = 3_000_000_00;
const feeTxns = (s: GameState, bidId: string) => s.txns.filter((t) => t.key === `fee:${bidId}`);

/** Press Play through matches, without any manager input, until the calendar reaches `day`. */
function playUntil(s: GameState, day: number): GameState {
  let g = s;
  for (let guard = 0; guard < 40 && g.day < day; guard++) g = playMatch(g);
  if (g.day < day) throw new Error(`calendar stopped at day ${g.day} before ${day}`);
  return g;
}

/** CONTROLLED FIXTURE: the defeat from m4-world. One striker scores twice in a 2-3 loss. */
function defeat(s: GameState, id: string, n: number): Fixture {
  const f = s.fixtures.filter((x) => x.home === s.userClub)[n];
  f.day = s.day = 100 + n * 30;
  const m = (personId: string): PlayerMatch => ({ personId, clubId: s.userClub, goals: 2, shots: 4, conceded: 0, minutes: 90, role: 'ST' }) as PlayerMatch;
  const team = (goals: number) => ({ goals, shots: 5, onTarget: 4, xg: 1, possession: 50 });
  f.result = { home: team(2), away: team(3), players: [m(id)], goals: [], stints: [], shots: [], duels: [], notes: [] };
  return f;
}

/** Rules 10, where every computer club approaches on day 8: these pin what a pause does on a known day. */
const fixedOffers = (seed: number): GameState => ({ ...createCareer(seed), rules: 10 });

test('offers made on a computer club\'s own day still pause Play until answered', () => {
  let paused = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    const r = dispatch(createCareer(seed), { type: 'play' });
    expect(r.error, `seed ${seed}`).toBeNull();
    const open = r.state.bids.filter((b) => b.status === 'open' && b.seller === r.state.userClub);
    if (!open.length) continue;
    paused++;
    expect(open.every((b) => b.deadline >= r.state.day), `seed ${seed}: no deadline passed`).toBe(true);
    expect(dispatch(r.state, { type: 'play' }).error).toMatch(/Answer what is waiting/);
    expect(played(must(must(r.state, { type: 'declineOffers' }), { type: 'play' }))).toBeLessThanOrEqual(1);
  }
  expect(paused).toBeGreaterThan(0);
});

// 1. Offers do not lapse during Play.
test('play pauses on live offers for seeds 1-5 and resumes only after they are answered', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const r = dispatch(fixedOffers(seed), { type: 'play' });
    expect(r.error, `seed ${seed}`).toBeNull();
    const s = r.state;
    const open = s.bids.filter((b) => b.status === 'open' && b.seller === s.userClub);
    expect(open.length, `seed ${seed}: offers exist`).toBeGreaterThan(0);
    expect(open.every((b) => b.deadline >= s.day), `seed ${seed}: no deadline passed`).toBe(true);
    expect(s.day, `seed ${seed}: calendar stopped on the offers`).toBe(8);
    expect(played(s)).toBe(0);

    const again = dispatch(s, { type: 'play' });
    expect(again.error, `seed ${seed}`).toMatch(/Answer what is waiting/);
    expect(again.state).toBe(s);
    expect(serialize(again.state)).toBe(serialize(s));

    const cleared = must(s, { type: 'declineOffers' });
    expect(cleared.bids.filter((b) => b.status === 'open' && b.seller === s.userClub)).toHaveLength(0);
    const next = must(cleared, { type: 'play' });
    expect(played(next), `seed ${seed}: the match happened`).toBe(1);
    expect(next.day).toBe(21);
  }
});

// 2. A scout out does not let offers lapse, and the report still arrives.
test('a scout out does not let offers lapse, and the scout report still arrives', () => {
  for (const seed of [1, 2, 3]) {
    let s = fixedOffers(seed);
    const target = Object.values(s.people).find((p) => p.squad === 'pool' && s.dossiers[p.id])!;
    expect(target, `seed ${seed}: a trialist is on the desk`).toBeDefined();
    const before = dossier(s, target.id).observations.length;
    s = must(s, { type: 'scout', scoutId: 'scout-a', personId: target.id, region: null });
    expect(s.assignments).toHaveLength(1);

    const r = dispatch(s, { type: 'play' });
    expect(r.error, `seed ${seed}`).toBeNull();
    s = r.state;
    expect(s.day).toBe(8);
    expect(s.assignments, 'the assignment has completed').toHaveLength(0);
    expect(dossier(s, target.id).observations.length, `seed ${seed}: report filed`).toBe(before + 1);
    expect(s.inbox.some((m) => m.title === `Scout report: ${target.first} ${target.last}`)).toBe(true);

    const open = s.bids.filter((b) => b.status === 'open' && b.seller === s.userClub);
    expect(open.length, `seed ${seed}: offers still open`).toBeGreaterThan(0);
    expect(dispatch(s, { type: 'play' }).error).toMatch(/Answer what is waiting/);
    const next = must(must(s, { type: 'declineOffers' }), { type: 'play' });
    expect(played(next)).toBe(1);
  }
});

// 3. Pause, save, reload and continue is byte-identical to continuing without reload.
test('a paused career reloads and continues byte-identically', () => {
  for (const seed of [1, 2, 3]) {
    const paused = must(fixedOffers(seed), { type: 'play' });
    expect(pendingDecisions(paused).length, `seed ${seed}: paused on a decision`).toBeGreaterThan(0);
    const reloaded = parseSave(serialize(paused));
    expect(serialize(reloaded)).toBe(serialize(paused));
    const cont = (x: GameState) => must(must(x, { type: 'declineOffers' }), { type: 'play' });
    const direct = cont(paused);
    expect(played(direct)).toBe(1);
    expect(serialize(cont(reloaded)), `seed ${seed}`).toBe(serialize(direct));
  }
});

// 4. Delegated offers: Play goes straight to the match.
test('with offers delegated, Play goes straight to the match', () => {
  for (const seed of [1, 2, 3]) {
    const s = must(fixedOffers(seed), { type: 'delegate', key: 'offers', value: true });
    const r = dispatch(s, { type: 'play' });
    expect(r.error, `seed ${seed}`).toBeNull();
    expect(played(r.state), `seed ${seed}`).toBe(1);
    expect(r.state.day).toBe(21);
    // The offers were really made; the delegate, not the manager, answered them.
    expect(r.state.bids.filter((b) => b.seller === s.userClub && b.status !== 'open').length, `seed ${seed}: offers existed`).toBeGreaterThan(0);
    expect(pendingDecisions(r.state).filter((d) => d.kind === 'offer')).toHaveLength(0);
  }
});

// 5. Holds: fee and place reserved on agreement, released on completion, debited once.
test('an agreed bid holds fee and place, then completes once at the window with no double debit', () => {
  const s = playUntil(createCareer(1), 45);
  expect(s.day).toBe(45);
  expect(played(s)).toBe(2);
  expect(s.people['p37'].clubId).not.toBe(s.userClub);
  expect(s.people['p37'].squad).toBe('senior');

  const cash0 = s.clubs[s.userClub].cash;
  const fee0 = spendable(s, s.userClub).fee;
  const bidded = dispatch(s, { type: 'bid', personId: 'p37', fee: FEE_3M });
  expect(bidded.error).toBeNull();
  const bid = bidded.state.bids.at(-1)!;
  expect(bid.personId).toBe('p37');
  expect(bid.status).toBe('agreed');
  expect(bid.reason).toBe('Agreed; completes when the window opens');
  const held = bidded.state;
  expect(fee0 - spendable(held, s.userClub).fee).toBe(FEE_3M);
  expect(held.clubs[s.userClub].cash).toBe(cash0);
  expect(commitments(held, s.userClub).fees).toBe(FEE_3M);
  expect(commitments(held, s.userClub).places).toBe(1);

  // A second 3m bid, on p38, exceeds what is left to commit: refused, nothing changes.
  expect(s.people['p38'].clubId).not.toBe(s.userClub);
  expect(s.people['p38'].squad).toBe('senior');
  const refused = dispatch(held, { type: 'bid', personId: 'p38', fee: FEE_3M });
  expect(refused.error).toMatch(/You can commit at most/);
  expect(refused.state).toBe(held);

  // Play on to the window: the deal completes and is debited exactly once.
  const done = playUntil(held, 168);
  expect(done.bids.find((b) => b.id === bid.id)!.status).toBe('completed');
  expect(done.people['p37'].clubId).toBe(s.userClub);
  expect(feeTxns(done, bid.id)).toHaveLength(1);
  expect(feeTxns(done, bid.id)[0].amount).toBe(-FEE_3M);
  expect(commitments(done, s.userClub)).toEqual({ fees: 0, wages: 0, places: 0 });

  // The same with a save and reload between agreement and window.
  const reloadDone = playUntil(parseSave(serialize(held)), 168);
  expect(feeTxns(reloadDone, bid.id)).toHaveLength(1);
  expect(serialize(reloadDone)).toBe(serialize(done));
});

// 6. Release on failure. CONTROLLED FIXTURE: the buyer's cash is set to 0 before the window.
test('a deal that fails at settlement is withdrawn and releases every hold', () => {
  const held = dispatch(playUntil(createCareer(1), 45), { type: 'bid', personId: 'p37', fee: FEE_3M }).state;
  const bid = held.bids.at(-1)!;
  expect(bid.status).toBe('agreed');
  const broke = clone(held);
  broke.clubs[broke.userClub].cash = 0;
  expect(commitments(broke, broke.userClub).fees).toBe(FEE_3M);
  const done = playUntil(broke, 168);
  const b = done.bids.find((x) => x.id === bid.id)!;
  expect(b.status).toBe('withdrawn');
  expect(b.reason).toBe('Buyer can no longer fund the fee');
  expect(feeTxns(done, bid.id)).toHaveLength(0);
  // He stays where he was or is bought by someone who can pay; he does not come here.
  expect(done.people['p37'].clubId).not.toBe(done.userClub);
  expect(commitments(done, done.userClub)).toEqual({ fees: 0, wages: 0, places: 0 });
});

// 7. A senior trial agreed outside a window is queued, held, protected, then paid once.
test('a queued senior trial holds its fee and place, stays unclaimed, and joins once when the window opens', () => {
  const s = clone(playUntil(createCareer(1), 45));
  expect(s.day).toBe(45);
  const p = Object.values(s.people).find((x) => x.squad === 'pool' && (x.cost ?? 0) > 0 && (x.cost ?? 0) <= spendable(s, s.userClub).fee)!;
  expect(p, 'an affordable pool player exists').toBeDefined();
  discover(s, p.id);
  const cost = p.cost!;
  const cash0 = s.clubs[s.userClub].cash;
  const fee0 = spendable(s, s.userClub).fee;

  const q = dispatch(s, { type: 'signTrial', personId: p.id, to: 'senior' });
  expect(q.error).toBeNull();
  const queued = q.state;
  expect(queued.signings).toHaveLength(1);
  expect(queued.signings![0]).toMatchObject({ personId: p.id, clubId: 'westbridge', fee: cost, status: 'queued' });
  expect(queued.people[p.id].clubId).toBeNull();
  expect(queued.clubs[s.userClub].cash, 'not paid yet').toBe(cash0);
  expect(fee0 - spendable(queued, s.userClub).fee, 'fee held').toBe(cost);
  expect(commitments(queued, s.userClub).places).toBe(1);

  // Before the window: still queued and still unclaimed by any club.
  const before = playUntil(queued, 150);
  expect(before.signings![0].status).toBe('queued');
  expect(before.people[p.id].clubId).toBeNull();
  expect(before.txns.some((t) => t.key === `queued:${before.signings![0].id}`), 'no fee paid before the window').toBe(false);
  expect(commitments(before, s.userClub).fees).toBe(cost);

  // Window opens at day 168: they join the senior squad and the fee is paid once.
  const joined = playUntil(before, 168);
  expect(joined.people[p.id]).toMatchObject({ clubId: 'westbridge', squad: 'senior' });
  expect(joined.signings![0].status).toBe('completed');
  const feeRows = joined.txns.filter((t) => t.key === `queued:${joined.signings![0].id}`);
  expect(feeRows).toHaveLength(1);
  expect(feeRows[0].amount).toBe(-cost);
  expect(commitments(joined, s.userClub).fees).toBe(0);
});

// 8. Promises. Seed 14: p9 is injured by the match and the promise is still kept.
test('a promised start is kept even if the player is injured afterwards', () => {
  let s = must(createCareer(14), { type: 'promise', personId: 'p9' });
  const promise = s.promises.find((x) => x.personId === 'p9')!;
  expect(promise.status).toBe('open');
  s = playMatch(s);
  const fx = s.fixtures.find((f) => f.id === promise.fixtureId)!;
  expect(fx.result).not.toBeNull();
  expect(fx.result!.players.find((m) => m.personId === 'p9')?.started).toBe(true);
  expect(s.people['p9'].injuredUntil, 'injured after the match').toBeGreaterThan(fx.day);
  expect(s.promises.find((x) => x.id === promise.id)).toMatchObject({ status: 'kept', fixtureId: promise.fixtureId });
  expect(s.people['p9'].trust).toBe(60);
});

test('a player injured before the match leaves the promise open for the next fixture', () => {
  let s = createCareer(14);
  s.people['p9'].injuredUntil = s.day + 30;
  s = must(s, { type: 'promise', personId: 'p9' });
  const original = s.promises.find((x) => x.personId === 'p9')!.fixtureId;
  const trust0 = s.people['p9'].trust;
  s = playMatch(s);
  const fx = s.fixtures.find((f) => f.id === original)!;
  expect(fx.result).not.toBeNull();
  expect(fx.result!.players.some((m) => m.personId === 'p9')).toBe(false);
  expect(s.promises.find((x) => x.personId === 'p9')).toMatchObject({ status: 'open', fixtureId: 'next' });
  expect(s.people['p9'].trust).toBe(trust0);
});

// 9. Training interval.
test('training credit counts the days elapsed, and an injured player is credited fewer', () => {
  const s = createCareer(3);
  const young = Object.values(s.people).find((p) => p.clubId === s.userClub && p.squad === 'academy' && age(p, s.day) <= 18)!;
  expect(young, 'a healthy young academy player').toBeDefined();
  const after = playMatch(s);
  expect(after.day).toBe(21);
  expect(after.people[young.id].trainingDays[s.userClub]).toBe(21);

  const hurt = createCareer(3);
  const hurtYoung = Object.values(hurt.people).find((p) => p.clubId === hurt.userClub && p.squad === 'academy')!;
  hurtYoung.injuredUntil = 10;
  const afterHurt = playMatch(hurt);
  // Days 0-9 are injured and uncredited; days 10-20 are credited: 11 in all.
  expect(afterHurt.people[hurtYoung.id].trainingDays[hurt.userClub]).toBe(11);
});

// 10. Youth opportunity.
test('youth opportunity: no sessions give none; full sessions give 0.65 under 19 and 0.35 after', () => {
  expect(opportunity([0, 0, 0, 0], [0, 0, 0, 0], 18)).toBe(0);
  expect(opportunity([0, 0, 0, 0], [1, 1, 1, 1], 18)).toBeCloseTo(0.65, 10);
  expect(opportunity([0, 0, 0, 0], [1, 1, 1, 1], 24)).toBeCloseTo(0.35, 10);
});

test('an unused senior grows less than the same player in the academy or as a starter', () => {
  const base = createCareer(14);
  base.delegation.lineup = false;
  // The youngest senior starters are the candidates; each gets a high ceiling so growth is not capped.
  const young = base.lineup
    .map((id) => (id ? base.people[id] : null))
    .filter((p): p is NonNullable<typeof p> => !!p && p.squad === 'senior' && age(p, base.day) <= 20)
    .sort((a, b) => a.born - b.born);
  for (const p of young) p.ceiling = 99;

  /** The same career with one lineup and, optionally, the player moved to the academy. */
  const scenario = (lineup: (string | null)[], X: string, academy = false): GameState => {
    const s = clone(base);
    s.lineup = [...lineup];
    if (academy) { s.people[X].squad = 'academy'; s.people[X].contract = null; }
    return s;
  };
  // The match engine can bring a bench player on, so "unused" means: left out of the XI and
  // recording no minutes in the round. The first candidate and bench option meeting that is used.
  let found: { X: string; xi: (string | null)[] } | null = null;
  search: for (const X of young) {
    for (const bench of members(base, base.userClub, 'senior').filter((x) => x.id !== X.id && x.role === X.role && !base.lineup.includes(x.id))) {
      const xi = base.lineup.map((id) => (id === X.id ? bench.id : id));
      if (playMatch(scenario(xi, X.id)).people[X.id].recent.minutes.at(-1) === 0) { found = { X: X.id, xi }; break search; }
    }
  }
  expect(found, 'a young starter with a bench option who did not play').not.toBeNull();
  const { X, xi } = found!;

  const before = ovr(base.people[X]);
  const run = (s: GameState) => {
    const after = playMatch(s);
    return { gain: ovr(after.people[X]) - before, minutes: after.people[X].recent.minutes.at(-1)!, squad: after.people[X].squad };
  };
  const starter = run(scenario(base.lineup, X));
  const unused = run(scenario(xi, X));
  const academy = run(scenario(xi, X, true));
  // Preconditions: the three states really differ in playing time and squad.
  expect(starter.minutes).toBeGreaterThan(0);
  expect(unused.minutes).toBe(0);
  expect(academy.squad).toBe('academy');
  expect(academy.minutes).toBe(0);
  expect(unused.gain).toBeGreaterThan(0);
  expect(unused.gain).toBeLessThan(academy.gain);
  expect(unused.gain).toBeLessThan(starter.gain);
});

// 11. Scouting: the opening trialists do not depend on hidden ceilings.
test('the two opening trialists are the same after every pool ceiling is changed', () => {
  for (const seed of [1, 2, 3, 4]) {
    const s = createCareer(seed);
    const ids = openingTrialists(s).map((p) => p.id);
    expect(ids, `seed ${seed}: two trialists`).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    const budget = spendable(s, s.userClub).fee;
    for (const id of ids) {
      expect(age(s.people[id], s.day)).toBeLessThanOrEqual(18);
      expect(s.people[id].cost!).toBeLessThanOrEqual(budget);
    }
    for (const p of Object.values(s.people)) if (p.squad === 'pool') p.ceiling = 1 + ((p.ceiling * 37) % 98);
    expect(openingTrialists(s).map((p) => p.id), `seed ${seed}`).toEqual(ids);
  }
});

// 12. Media: an outburst lowers what the same buyer will pay, with skills unchanged.
test('an outburst lowers the same buyer valuation, and a counter accepted before is refused after', () => {
  let found: number | null = null;
  for (let seed = 1; seed <= 30 && found === null; seed++) {
    const s = createCareer(seed);
    const p = members(s, s.userClub, 'senior').find((x) => x.role === 'ST')!;
    p.traits = { ...p.traits, impulsiveness: 100, outspokenness: 100, media: 0, professionalism: 0 };
    p.frustration = 100;
    defeat(s, p.id, 0);
    matchStories(s, defeat(s, p.id, 1));
    if (s.stories.some((x) => x.type === 'outburst' && x.personId === p.id)) found = seed;
  }
  expect(found, 'an outburst occurred in the search').not.toBeNull();

  const base = createCareer(found!);
  const striker = members(base, base.userClub, 'senior').find((x) => x.role === 'ST')!;
  striker.traits = { ...striker.traits, impulsiveness: 100, outspokenness: 100, media: 0, professionalism: 0 };
  striker.frustration = 100;
  const buyer = 'ashford';
  const day0 = base.day;
  const skills = JSON.stringify(striker.skills);
  const v0 = valuation(base, buyer, striker).value;

  // CONTROLLED FIXTURE: an open offer from the buyer for the striker. The counter is the value before the outburst.
  const offer = {
    id: 'bctl1', day: day0, deadline: day0 + 10, personId: striker.id, buyer, seller: base.userClub,
    fee: 5_000_000, wage: 30_000, countered: false, status: 'open' as const, reason: 'Controlled fixture',
    dossier: { estimate: 0, appeal: 0, standing: 0, market: 0 },
  };
  base.bids.push(offer);
  expect(v0).toBeGreaterThan(offer.fee);

  const accepted = dispatch(base, { type: 'answerBid', bidId: offer.id, answer: 'counter', counter: v0 });
  expect(accepted.error).toBeNull();
  expect(accepted.state.bids.find((b) => b.id === offer.id)!.status).toBe('completed');

  const hit = clone(base);
  defeat(hit, striker.id, 0);
  matchStories(hit, defeat(hit, striker.id, 1));
  hit.day = day0; // the same date for both valuations; only the story changed
  expect(hit.stories.some((x) => x.type === 'outburst' && x.personId === striker.id)).toBe(true);
  const v1 = valuation(hit, buyer, hit.people[striker.id]).value;
  expect(v1).toBeLessThan(v0);
  expect(JSON.stringify(hit.people[striker.id].skills)).toBe(skills);

  const refused = dispatch(hit, { type: 'answerBid', bidId: offer.id, answer: 'counter', counter: v0 });
  expect(refused.error).toBeNull();
  const walked = refused.state.bids.find((b) => b.id === offer.id)!;
  expect(walked.status).toBe('withdrawn');
  expect(walked.reason).toMatch(/walked away/);
  expect(refused.state.people[striker.id].clubId).toBe(base.userClub);
});

// 13. Transfer plea. The first seed in the search where the plea fires with these traits.
test('a transfer plea lowers the floor by 10%, costs attachment, draws attention, and happens once', () => {
  let fired: { s: GameState; personId: string; buyer: string } | null = null;
  for (let seed = 1; seed <= 12 && !fired; seed++) {
    const base = must(createCareer(seed), { type: 'play' });
    const off = base.bids.find((b) => b.status === 'open' && b.seller === base.userClub);
    if (!off) continue;
    const s = clone(base);
    const p = s.people[off.personId];
    p.traits = { ...p.traits, outspokenness: 100, professionalism: 0 };
    p.frustration = 100;
    p.attachment[s.userClub] = 50;
    p.attention = 0;
    s.clubs[off.buyer].strength = 99;
    const r = dispatch(s, { type: 'answerBid', bidId: off.id, answer: 'decline' });
    if (r.state.stories.some((x) => x.type === 'plea' && x.personId === p.id)) fired = { s: r.state, personId: p.id, buyer: off.buyer };
  }
  expect(fired, 'a plea fired in the search').not.toBeNull();
  const { s, personId, buyer } = fired!;
  const p = s.people[personId];

  // The floor the seller would have asked without the plea, on the same state.
  const without = clone(s);
  delete without.done[pleaKey(without, personId)];
  const floorBefore = sellerFloor(without, without.people[personId]);
  const floorAfter = sellerFloor(s, p);
  expect(floorBefore).toBeGreaterThan(0);
  expect(floorAfter).toBeLessThan(floorBefore);
  expect(Math.abs(floorAfter - floorBefore * 0.9)).toBeLessThanOrEqual(100_000);

  expect(p.attachment[s.userClub]).toBe(42);
  expect(p.attention).toBe(12);
  expect(p.clubId).toBe(s.userClub);
  expect(p.squad).toBe('senior');

  // Calling it again does nothing.
  const again = clone(s);
  transferPlea(again, again.people[personId], buyer);
  expect(serialize(again)).toBe(serialize(s));

  // After the player moves club the plea no longer applies to the new seller.
  const moved = clone(s);
  move(moved, moved.people[personId], buyer, 'senior', 0);
  const key = pleaKey(moved, personId);
  expect(key).not.toBe(pleaKey(s, personId));
  expect(moved.done[key]).toBeUndefined();
  const floorNow = sellerFloor(moved, moved.people[personId]);
  const withOldPlea = clone(moved);
  withOldPlea.done[key] = true;
  expect(floorNow).toBeGreaterThan(sellerFloor(withOldPlea, withOldPlea.people[personId]));
});
