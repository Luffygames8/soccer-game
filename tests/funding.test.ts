// Third review on issue #1 (of 531f912): wages that break agreed deals, and a reserve that fell at season end.
import { expect, test } from 'vitest';
import { createCareer, dispatch, firstRulesCareer, fullSeasonEnd, must, playMatch, settle } from './helpers';
import { certainGate, commitments, fundingError, payroll, settlementDay, spendable } from '../src/sim/money';
import { completeQueued, offerLimit, promoteError, renewError, roundWage, wageDemand } from '../src/sim/market';
import { projectQuote, projectReserve } from '../src/sim/projects';
import { members } from '../src/sim/squad';
import { rollover } from '../src/sim/season';
import { ovr } from '../src/sim/ratings';
import { MONEY, PROJECTS, ROUND_DAYS } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';

/** The review's probe: £3m for p37 agreed, then exactly the fee and eight weeks of committed costs in the bank. */
function exactlyFunded(): GameState {
  const s = must(playMatch(playMatch(firstRulesCareer(1))), { type: 'bid', personId: 'p37', fee: 3_000_000_00 });
  const me = s.userClub;
  s.people.p9.contract!.until = s.season;
  s.people.p9.contract!.wage = roundWage(wageDemand(s, s.people.p9)) - 100_00;
  const held = commitments(s, me);
  s.clubs[me].cash = held.fees + 8 * (payroll(s, me) + held.wages + MONEY.weeklyOverhead);
  return s;
}
const settleAtWindow = (s: GameState) => {
  const t = structuredClone(s);
  t.day = 168;
  completeQueued(t);
  return t.people.p37.clubId === t.userClub;
};

test('a promotion or a rise that would break an agreed deal is refused, and the deal completes', () => {
  const s = exactlyFunded();
  for (const [type, personId] of [['promote', 'p23'], ['renew', 'p9']] as const) {
    const out = dispatch(s, { type, personId });
    expect(out.error).toBe('That money is needed for the deals already agreed');
    expect(settleAtWindow(out.state)).toBe(true);
  }
  expect(settleAtWindow(s)).toBe(true);
});

test('exact affordability is enough, and a pay cut is always allowed', () => {
  const s = exactlyFunded(), me = s.userClub;
  const wage = roundWage(wageDemand(s, s.people.p23));
  s.clubs[me].cash += 8 * wage + 2_000_000_00;
  expect(promoteError(s, s.people.p23)).toBeNull();
  const t = exactlyFunded();
  t.people.p9.contract!.wage += 200_00;
  expect(renewError(t, t.people.p9)).toBeNull();
  expect(fundingError(t, me, -1_000_00)).toBeNull();
});

test('a legal squad can always be put together', () => {
  const s = exactlyFunded(), me = s.userClub;
  const line = members(s, me, 'senior').filter((p) => p.role === 'GK');
  for (const p of line) p.squad = 'free';
  const keeper = members(s, me, 'academy').find((p) => p.role === 'GK')!;
  expect(promoteError(s, keeper)).toBeNull();
});

test('the same finances give the same answer on both sides of a season end', () => {
  const s = createCareer(1), me = s.userClub;
  s.clubs[me].cash = 1_800_000_00;
  const [first] = members(s, me, 'senior');
  first.contract!.wage += MONEY.wageCap - payroll(s, me);
  const end = structuredClone(s);
  end.day = 363;
  end.fixtures.forEach((f) => (f.result = { players: [] } as never));
  expect(projectReserve(end, me)).toBe(projectReserve(s, me));
  expect(projectQuote(end, me, 'coaching')).toEqual(projectQuote(s, me, 'coaching'));
});

/** £3m for p37 agreed after the last window shut, so it waits for the new season; all matches then played. */
function carriedOver(): GameState {
  let s = createCareer(1);
  while (s.day < 197) s = playMatch(s);
  s = must(settle(s), { type: 'bid', personId: 'p37', fee: 3_000_000_00 });
  while (s.fixtures.some((f) => f.season === s.season && !f.result)) s = playMatch(s);
  expect(s.bids.some((b) => b.status === 'agreed' && b.buyer === s.userClub)).toBe(true);
  return s;
}

test('a deal carried over the season end is still payable after the largest purchase', () => {
  let s = carriedOver();
  const me = s.userClub;
  s.clubs[me].cash = projectReserve(s, me) + PROJECTS.coaching.price;
  s = must(s, { type: 'project', kind: 'coaching' });
  s = playMatch(fullSeasonEnd(s));
  expect(s.people.p37.clubId).toBe(me);
});

test('delegated contract decisions at the season end keep the agreed money', () => {
  let s = carriedOver();
  const me = s.userClub, held = commitments(s, me);
  s.delegation.contracts = true;
  s.delegation.squad = true;
  // Every senior is out of contract on cheap terms, with a little over the minimum in the bank.
  // (Emergency cover for retirements is still allowed to spend: a legal squad comes first.)
  for (const p of members(s, me, 'senior')) { p.contract!.until = s.season; p.contract!.wage = 100_00; }
  s.clubs[me].cash = held.fees + 8 * (payroll(s, me) + held.wages + MONEY.weeklyOverhead) + 100_000_00;
  // The rollover step alone, with no prize, so nothing else tops the account up.
  const usual = MONEY.prizePerPlace;
  MONEY.prizePerPlace = 0;
  s.day = 363;
  // Nobody good enough to keep leaves merely because their rise cannot be afforded.
  const squad = members(s, me, 'senior').sort((a, b) => ovr(b) - ovr(a));
  const bar = ovr(squad[17]) - 4;
  const good = squad.filter((p) => ovr(p) >= bar + 6).map((p) => p.id);
  try { rollover(s); } finally { MONEY.prizePerPlace = usual; }
  completeQueued(s);
  expect(s.people.p37.clubId).toBe(me);
  expect(good.filter((id) => s.people[id].clubId !== me && s.people[id].squad !== 'retired')).toEqual([]);
});

test('a renewal needed for a legal squad is allowed even when money is promised', () => {
  const s = exactlyFunded(), me = s.userClub;
  const keepers = members(s, me, 'senior').filter((p) => p.role === 'GK');
  for (const p of keepers) { p.contract!.until = s.season; p.contract!.wage = 100_00; }
  for (const p of keepers) expect(renewError(s, p)).toBeNull();
});

test('a deal that must wait is checked against the wages due before it can be paid', () => {
  let s = createCareer(1);
  while (s.day < 45) s = playMatch(s);
  const me = s.userClub;
  const [first] = members(s, me, 'senior');
  first.contract!.wage += MONEY.wageCap - 5_000_00 - payroll(s, me);
  s.clubs[me].cash = 3_000_000_00;
  s.clubs[me].board = 3_000_000_00;
  const wage = roundWage(wageDemand(s, s.people.p37) * 1.1);
  const limit = offerLimit(s, me, wage);
  expect(limit).toBeLessThan(spendable(s, me, wage).fee);
  expect(dispatch(s, { type: 'bid', personId: 'p37', fee: limit + 100 }).error).toMatch(/at most/);
  expect(fundingError(s, me, wage, limit, undefined, true)).toBeNull();
  expect(fundingError(s, me, wage, limit + 100, undefined, true)).not.toBeNull();
});

test('a deal carried into a new season is paid the next day, so day one is not over-guarded', () => {
  expect([settlementDay(0), settlementDay(45), settlementDay(363)]).toEqual([1, 168, 364]);
});

test('unchanged finances need about the same reserve on every match day', () => {
  let s = createCareer(1);
  const me = s.userClub;
  const [first] = members(s, me, 'senior');
  first.contract!.wage += MONEY.wageCap - payroll(s, me);
  const reserve = [0, ...ROUND_DAYS, 363].map((day) => {
    const t = structuredClone(s);
    t.day = day;
    t.fixtures.filter((f) => f.day <= day).forEach((f) => (f.result = { players: [] } as never));
    return projectReserve(t, me);
  });
  expect(reserve.at(-1)).toBe(reserve[0]);
  const gate = certainGate(s, me);
  expect(Math.max(...reserve) - Math.min(...reserve)).toBeLessThanOrEqual(2 * gate);
});
