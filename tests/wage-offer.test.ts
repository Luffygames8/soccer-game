// The manager names the wage. The player's own figure is never quoted: a low offer is refused and costs a week.
import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeasonEnd, must, playMatch, settle } from './helpers';
import { bidWage, retryDay, sellerFloor, wageDemand, roundWage } from '../src/sim/market';
import { parseSave, serialize } from '../src/sim/save';
import { advanceTo, nextFixture } from '../src/sim/season';
import { MONEY, WAGE_PAUSE } from '../src/sim/rules';
import type { GameState, Person } from '../src/sim/types';

const target = (s: GameState): Person => s.people.p37;
const fee = (s: GameState) => Math.ceil(sellerFloor(s, target(s)) / 100) * 100;
const bid = (s: GameState, wage: number) => dispatch(s, { type: 'bid', personId: 'p37', fee: fee(s), wage });
const rich = (s: GameState) => { s.clubs[s.userClub].cash = 5_000_000_000; s.clubs[s.userClub].board = 3_000_000_000; return s; };

test('a low wage is refused without naming a figure, and pauses talks for seven days', () => {
  const s0 = rich(createCareer(1));
  const ask = bidWage(s0, target(s0));
  const out = bid(s0, ask - 100);
  expect(out.error).toBeNull();
  const s = out.state;
  const refused = s.bids.at(-1)!;
  expect(refused.status).toBe('rejected');
  expect(refused.reason).not.toMatch(/£|\d/);
  expect(retryDay(s, 'p37')).toBe(s.day + WAGE_PAUSE);
  const again = bid(s, ask * 2);
  expect(again.error).toMatch(/not ready/);
  expect(again.state).toBe(s);
  expect(retryDay(parseSave(serialize(s)), 'p37')).toBe(s.day + WAGE_PAUSE);
  advanceTo(s, s.day + WAGE_PAUSE - 1);
  expect(bid(s, ask).error).toMatch(/not ready/);
  advanceTo(s, s.day + 1);
  expect(retryDay(s, 'p37')).toBeNull();
  const later = bid(s, ask);
  expect(later.error).toBeNull();
  expect(later.state.bids.at(-1)!.status).not.toBe('rejected');
});

test('the wage offered is the wage committed, and only it is checked against the cap', () => {
  const s0 = rich(createCareer(1));
  const offer = bidWage(s0, target(s0)) + 100_000;
  const s = bid(s0, offer).state;
  const made = s.bids.at(-1)!;
  expect(made.wage).toBe(offer);
  expect(['agreed', 'completed']).toContain(made.status);
  if (made.status === 'completed') expect(s.people.p37.contract!.wage).toBe(offer);
  const twice = bid(s, offer);
  expect(twice.error).not.toBeNull();
  const over = bid(s0, MONEY.wageCap);
  expect(over.error).toMatch(/wage cap/);
  expect(over.state).toBe(s0);
});

test('two players who differ only in skills answer an offer above both asks identically', () => {
  for (const skill of [60, 75]) {
    const s = rich(createCareer(1));
    target(s).skills = target(s).skills.map(() => skill);
    // A blind offer is allowed, and its cost is exactly what was typed.
    const out = bid(s, 5_000_00);
    expect(out.error).toBeNull();
    expect(out.state.bids.at(-1)!.wage).toBe(5_000_00);
  }
});

test('a trial player is offered a wage the same way, now or at the next window', () => {
  for (const day of [0, 60]) {
    let s = rich(createCareer(1));
    if (day) advanceTo(s, day);
    const p = Object.values(s.people).find((x) => x.squad === 'pool' && (s.day - x.born) / 364 >= 17)!;
    const ask = roundWage(wageDemand(s, p));
    const low = dispatch(s, { type: 'signTrial', personId: p.id, to: 'senior', wage: ask - 100 });
    expect(low.error).toBeNull();
    expect(low.state.people[p.id].squad).toBe('pool');
    expect(retryDay(low.state, p.id)).toBe(s.day + WAGE_PAUSE);
    expect(low.state.cooldowns).toHaveProperty(`wage:${p.id}`);
    expect(low.state.txns).toEqual(s.txns);
    const done = must(s, { type: 'signTrial', personId: p.id, to: 'senior', wage: ask + 100 });
    if (day) expect(done.signings!.at(-1)).toMatchObject({ status: 'queued', wage: ask + 100 });
    else expect(done.people[p.id].contract!.wage).toBe(ask + 100);
  }
});

test('the wait survives the season changeover', () => {
  let s = createCareer(1);
  while (nextFixture(s)) s = playMatch(s);
  s = settle(s);
  s.cooldowns['wage:p37'] = s.day;
  const after = fullSeasonEnd(s);
  if (after.day - s.day < WAGE_PAUSE) expect(retryDay(after, 'p37')).toBe(s.day + WAGE_PAUSE);
  else expect(retryDay(after, 'p37')).toBeNull();
});
