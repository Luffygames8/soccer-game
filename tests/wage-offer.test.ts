// The manager names the wage. The player's own figure is never quoted: a low offer is refused and costs a week.
import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeasonEnd, must, playMatch, settle } from './helpers';
import { bidWage, retryDay, sellerFloor, wageDemand, roundWage } from '../src/sim/market';
import { parseSave, serialize } from '../src/sim/save';
import { advanceTo, nextFixture } from '../src/sim/season';
import { MONEY, WAGE_PAUSE } from '../src/sim/rules';
import { moneyEstimate } from '../src/ui/view';
import { discover } from '../src/sim/scout';
import { ovr } from '../src/sim/ratings';
import type { Command } from '../src/sim/commands';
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
  const answers = [60, 75].map((skill) => {
    const s = rich(createCareer(1));
    for (const x of Object.values(s.people)) if (x.clubId === s.userClub) x.skills = x.skills.map(() => 40);
    target(s).skills = target(s).skills.map(() => skill);
    expect(bidWage(s, target(s))).toBeLessThan(20_000_00);
    // Enough for either profile's club, too.
    const out = dispatch(s, { type: 'bid', personId: 'p37', fee: 2_000_000_000, wage: 20_000_00 });
    expect(out.error).toBeNull();
    const made = out.state.bids.at(-1)!;
    return { status: made.status, reason: made.reason, wage: made.wage };
  });
  expect(answers[0]).toEqual(answers[1]);
  expect(['agreed', 'completed']).toContain(answers[0].status);
});

test('the suggested wage for a scouted player includes what leaving a club costs', () => {
  const s = createCareer(1);
  const rival = target(s);
  const free = Object.values(s.people).find((x) => x.squad === 'pool')!;
  for (const p of [rival, free]) {
    discover(s, p.id, s.scouts[0].id);
    const at = Math.round(ovr(p));
    s.dossiers[p.id].estimate = { current: at, low: at, high: at, potLow: at, potHigh: at };
    // Exact skills: the estimate of a whole rating.
    p.skills = p.skills.map(() => at);
  }
  const [low, high] = moneyEstimate(s, rival)!.wage;
  expect(bidWage(s, rival)).toBeGreaterThanOrEqual(low);
  expect(bidWage(s, rival)).toBeLessThanOrEqual(high);
  const [a, b] = moneyEstimate(s, free)!.wage;
  expect(roundWage(wageDemand(s, free))).toBeGreaterThanOrEqual(a - 50_00);
  expect(roundWage(wageDemand(s, free))).toBeLessThanOrEqual(b + 50_00);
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
  advanceTo(s, 360);
  s.cooldowns['wage:p37'] = s.day;
  const after = fullSeasonEnd(s);
  expect(after.day).toBeLessThan(360 + WAGE_PAUSE);
  expect(retryDay(after, 'p37')).toBe(360 + WAGE_PAUSE);
  advanceTo(after, 360 + WAGE_PAUSE);
  expect(retryDay(after, 'p37')).toBeNull();
});

test('the wait cannot be walked round through the academy or a signing without a wage', () => {
  const fresh = () => {
    const s = rich(createCareer(1));
    const out = dispatch(s, { type: 'signTrial', personId: 'p265', to: 'senior', wage: 100_00 });
    expect(out.error).toBeNull();
    expect(retryDay(out.state, 'p265')).toBe(WAGE_PAUSE);
    return out.state;
  };
  const refused = (s: GameState, command: Command) => {
    const before = serialize(s);
    const out = dispatch(s, command);
    expect(out.error).toMatch(/not ready to talk terms/);
    expect(serialize(out.state)).toBe(before);
  };
  const promote: Command = { type: 'promote', personId: 'p265' };
  const unpriced: Command = { type: 'signTrial', personId: 'p265', to: 'senior' };

  refused(fresh(), unpriced);
  // Academy entry stays open and does not reset or extend the wait.
  const joined = dispatch(fresh(), { type: 'signTrial', personId: 'p265', to: 'academy' });
  expect(joined.error).toBeNull();
  let s = joined.state;
  expect(retryDay(s, 'p265')).toBe(WAGE_PAUSE);
  refused(s, promote);
  s = parseSave(serialize(s));
  advanceTo(s, 6);
  refused(s, promote);
  advanceTo(s, WAGE_PAUSE);
  expect(dispatch(s, promote).error).toBeNull();

  // Outside the window the command without a wage queues instead: that waits too.
  const closed = rich(createCareer(1));
  advanceTo(closed, 40);
  closed.cooldowns['wage:p265'] = 40;
  refused(closed, unpriced);
});

test('a graduate who would be lost at the changeover can be promoted once no match is left', () => {
  let s = rich(createCareer(1));
  while (nextFixture(s)) s = playMatch(s);
  s = settle(s);
  const kid = s.people.p265;
  // Eighteen now, nineteen when the next season opens.
  kid.born = 364 - 19 * 364;
  s.cooldowns['wage:p265'] = s.day;
  const joined = dispatch(s, { type: 'signTrial', personId: 'p265', to: 'academy' });
  expect(joined.error).toBeNull();
  expect(retryDay(joined.state, 'p265')).not.toBeNull();
  expect(dispatch(joined.state, { type: 'promote', personId: 'p265' }).error).toBeNull();
  // With a year still to run in the academy there is nothing to lose, so the wait stands.
  const younger = structuredClone(joined.state);
  younger.people.p265.born = younger.day - 17 * 364;
  expect(dispatch(younger, { type: 'promote', personId: 'p265' }).error).toMatch(/not ready/);
});
