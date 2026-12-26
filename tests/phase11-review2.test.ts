// Second independent review on issue #1 (of 5c7d066): deal terms in imported saves, and prizes in budgets.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, expect, test } from 'vitest';
import { createCareer, dispatch, firstRulesCareer, fullSeasonEnd, must, playMatch, playSeason, settle } from './helpers';
import { parseSave, SaveError, serialize } from '../src/sim/save';
import { rawCareer, writeCareer } from '../src/storage/db';
import { completeQueued } from '../src/sim/market';
import { MONEY } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

/** Seed 1, day 45: £3m for p37 agreed and waiting for the window. */
function queuedDeal(): GameState {
  const s = playMatch(playMatch(createCareer(1)));
  return must(s, { type: 'bid', personId: 'p37', fee: 3_000_000_00 });
}
const agreed = (s: any) => s.bids.find((b: any) => b.status === 'agreed');
const BAD = [-300_000_000, -1, 0.5, 2 ** 53, null];

test('terms that are negative, fractional or unsafe are refused, and the stored career is untouched', async () => {
  const good = queuedDeal();
  await writeCareer(createCareer(1));
  await writeCareer(good);
  const before = await rawCareer();
  expect(JSON.parse(before!).backup).toBeTruthy();
  const p = JSON.parse(serialize(good)).bids[0].personId as string;
  for (const value of BAD) {
    for (const damage of [
      (s: any) => (agreed(s).fee = value), (s: any) => (agreed(s).wage = value),
      (s: any) => (s.people[p].contract.wage = value),
      (s: any) => (Object.values<any>(s.people).find((x) => x.squad === 'pool').cost = value),
      (s: any) => (s.signings = [{ id: 'q1', seq: 1, day: 45, personId: p, clubId: s.userClub, fee: value, wage: 5000, status: 'queued', reason: '' }]),
    ]) {
      const s = JSON.parse(serialize(good));
      damage(s);
      expect(() => parseSave(JSON.stringify(s)), String(value)).toThrow(SaveError);
    }
    const bad = structuredClone(good);
    agreed(bad).fee = value;
    await expect(writeCareer(bad)).rejects.toBeInstanceOf(SaveError);
  }
  expect(await rawCareer()).toBe(before);
});

test('settlement itself never pays backwards, even if bad terms reach it', () => {
  const s = queuedDeal();
  const cash = s.clubs[s.userClub].cash;
  agreed(s).fee = -300_000_000;
  s.day = 168;
  completeQueued(s);
  expect(s.bids.find((b) => b.buyer === s.userClub)!.status).toBe('withdrawn');
  expect(s.clubs[s.userClub].cash).toBe(cash);
  expect(s.people.p37.clubId).not.toBe(s.userClub);
});

test('a free deal is legitimate and settles', () => {
  const s = queuedDeal();
  agreed(s).fee = 0;
  const loaded = parseSave(serialize(s));
  const cash = loaded.clubs[loaded.userClub].cash;
  loaded.day = 168;
  completeQueued(loaded);
  expect(loaded.people.p37.clubId).toBe(loaded.userClub);
  expect(loaded.clubs[loaded.userClub].cash).toBe(cash);
});

test('commands refuse offers that are not whole, positive amounts', () => {
  const s = createCareer(1);
  for (const fee of [-1, 10.5, Number.NaN]) expect(dispatch(s, { type: 'bid', personId: 'p37', fee }).error).toMatch(/whole, positive/);
});

test('prize money raises cash but neither the recurring surplus nor the allowance', () => {
  // The exact surplus below is the figure the review measured, on the first match rules.
  const season = settle(playSeason(firstRulesCareer(1)));
  // Ample liquidity, so the allowance ceiling is what decides the budget.
  season.clubs[season.userClub].cash += 100_000_000_00;
  const usual = MONEY.prizePerPlace;
  const run = (prize: number) => {
    MONEY.prizePerPlace = prize;
    try { return fullSeasonEnd(structuredClone(season)); } finally { MONEY.prizePerPlace = usual; }
  };
  const [small, large] = [run(usual), run(usual * 10)];
  const me = season.userClub, champion = small.history[0].champion;
  expect(large.clubs[champion].cash).toBeGreaterThan(small.clubs[champion].cash);
  for (const c of season.fixtureClubs) expect(large.clubs[c].priorSurplus).toBe(small.clubs[c].priorSurplus);
  expect(large.clubs[me].board).toBe(small.clubs[me].board);
  expect(small.clubs[me].priorSurplus).toBe(120_143_542);
});

test('other imported money fields cannot pay backwards, stall saving or settle one side only', () => {
  const good = queuedDeal();
  const me = good.userClub, bid = good.bids.find((b) => b.status === 'agreed')!.id;
  const signing = { id: 'q1', seq: 1, day: 45, personId: 'p37', clubId: me, fee: 100, wage: 5000, status: 'queued', reason: '' };
  for (const [name, damage] of Object.entries<(s: any) => unknown>({
    'sponsor below': (s) => (s.clubs[me].sponsor = -10), 'sponsor above': (s) => (s.clubs[me].sponsor = 1000),
    'capacity': (s) => (s.clubs[me].capacity = -50000),
    'cash': (s) => (s.clubs[me].cash += 0.5), 'board': (s) => (s.clubs[me].board += 0.5),
    'ledger': (s) => (s.ledgerCarry[me] = 0.5), 'amount': (s) => (s.txns[0].amount = 0.5),
    'paid fee': (s) => (s.done[`txn:fee:${bid}`] = true), 'paid sale': (s) => (s.done[`txn:sale:${bid}`] = true),
    'twin signings': (s) => (s.signings = [signing, { ...signing, personId: 'p38' }]),
    'paid signing': (s) => { s.signings = [signing]; s.done['txn:queued:q1'] = true; },
  })) {
    const s = JSON.parse(serialize(good));
    damage(s);
    expect(() => parseSave(JSON.stringify(s)), name).toThrow(SaveError);
  }
  const debt = JSON.parse(serialize(good));
  debt.clubs[me].cash = -5_000_00;
  expect(parseSave(JSON.stringify(debt)).clubs[me].cash).toBe(-5_000_00);
});
