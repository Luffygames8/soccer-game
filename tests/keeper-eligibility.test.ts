// Controls for the count of academy players that spare goalkeepers turned away (issue #1, 8241642465): being refused at a
// club with a third keeper is not enough. He counts only if he would have been taken with the spare keepers gone.
import { beforeEach, expect, test } from 'vitest';
import { createCareer } from './helpers';
import { replay, spareKeepers } from './keeper-eligibility';
import { members } from '../src/sim/squad';
import { ovr } from '../src/sim/ratings';
import { payroll } from '../src/sim/money';
import { promoteError, seniorPlaces } from '../src/sim/market';
import { MONEY, SENIOR_MAX } from '../src/sim/rules';
import type { Bid, GameState, Person } from '../src/sim/types';

let s: GameState, club: string, p: Person;
const seniors = () => members(s, club, 'senior');
/** Bring seniors in from other clubs, keepers or outfielders, until the squad looks as asked. */
function build(size: number, keepers: number): void {
  const add = (gk: boolean) => {
    const x = Object.values(s.people).find((y) => y.squad === 'senior' && y.clubId !== club && y.clubId !== s.userClub && (y.role === 'GK') === gk)!;
    x.clubId = club; x.contract = { wage: 100_000, until: s.season + 2 };
  };
  while (seniors().filter((x) => x.role === 'GK').length < keepers) add(true);
  while (seniors().length < size) add(false);
  expect([seniors().length, seniors().filter((x) => x.role === 'GK').length]).toEqual([size, keepers]);
}
beforeEach(() => {
  s = createCareer(1);
  club = s.fixtureClubs.find((c) => c !== s.userClub)!;
  p = members(s, club, 'academy').find((x) => x.role !== 'GK')!;
  s.clubs[club].cash = 5_000_000_000;
});
const bar = () => ovr(p) - 5;

test('control: with an open place, money and a third keeper he is simply promoted', () => {
  build(24, 3);
  expect(replay(s, p, 0, bar(), bar())).toEqual({ before: [], after: [], together: [] });
});

test('negative control: refused for agreed deals alone, he is not put down to the spare keeper', () => {
  build(24, 3);
  // A deal agreed to arrive claims the last of the money. The place itself is still open.
  const arriving = Object.values(s.people).find((x) => x.squad === 'senior' && x.clubId !== club && x.clubId !== s.userClub)!;
  s.bids.push({ id: 'held', personId: arriving.id, buyer: club, seller: arriving.clubId!, fee: 1_000_000, wage: 100_000, status: 'agreed', day: s.day } as Bid);
  s.clubs[club].cash = 1_000_000;
  expect(seniorPlaces(s, club)).toBe(SENIOR_MAX - 1);
  expect(promoteError(s, p)).toBe('That money is needed for the deals already agreed');
  // Above the bar, at a club with a third keeper and refused: the first version of the count took this as enough.
  expect(spareKeepers(s, club)).toHaveLength(1);
  expect(replay(s, p, 0, bar(), bar())).toEqual({ before: ['funding'], after: ['funding'], together: ['funding'] });
});

test('negative control: over the wage cap even without the spare keeper', () => {
  build(24, 3);
  seniors().find((x) => x.role !== 'GK')!.contract!.wage += MONEY.wageCap;
  expect(replay(s, p, 0, bar(), bar())).toMatchObject({ before: ['wages'], after: ['wages'] });
});

test('positive control: the spare keeper holds the last place, or the last of the wages', () => {
  build(SENIOR_MAX, 3);
  const before = JSON.stringify(s);
  expect(promoteError(s, p)).toBe('Senior squad is full');
  expect(replay(s, p, 0, bar(), bar())).toMatchObject({ before: ['capacity'], after: [] });
  // Asking changes nothing, and two players cannot both have the one place.
  const other = members(s, club, 'academy').find((x) => x.role !== 'GK' && x.id !== p.id)!;
  expect(replay(s, p, 0, bar(), bar(), [other.id])).toMatchObject({ after: [], together: ['capacity'] });
  expect(JSON.stringify(s)).toBe(before);

  s = createCareer(1); p = s.people[p.id];
  build(24, 3);
  const spare = spareKeepers(s, club)[0];
  spare.contract!.wage += MONEY.wageCap - payroll(s, club);
  expect(payroll(s, club)).toBe(MONEY.wageCap);
  expect(replay(s, p, 0, bar(), bar())).toMatchObject({ before: ['wages'], after: [] });
});

test('below the bar both ways is a refusal on ability; below it only because of the spares is not', () => {
  build(24, 3);
  const high = ovr(p) + 1;
  expect(replay(s, p, 0, high, high)).toMatchObject({ before: ['threshold'], after: ['threshold'] });
  expect(replay(s, p, 0, high, ovr(p))).toMatchObject({ before: ['threshold'], after: [] });
});
