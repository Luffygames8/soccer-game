// Measured, not asserted: award funnel by role and club money by source. `npm run longrun -- balance`.
// Seeds 1-3 are the review seeds; 11-15 are held out from any tuning.
import { test } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCareer, fullSeasonEnd, playMatch } from './helpers';
import { groupOf, performances, shortlist, type Group } from '../src/sim/awards';
import { spendable } from '../src/sim/money';
import { age } from '../src/sim/ratings';

const SEEDS = [1, 2, 3, 11, 12, 13, 14, 15];
const HORIZON = 25;
type Tally = Record<Group, number>;
const zero = (): Tally => ({ keeper: 0, defender: 0, midfielder: 0, forward: 0 });

test('award funnel and money by source', () => {
  const report = SEEDS.map((seed) => {
    let s = createCareer(seed);
    const eligible = zero(), qualified = zero(), listed = zero(), won = zero(), meritSum = zero();
    const money = Object.fromEntries(s.fixtureClubs.map((c) => [c, { recurring: 0, prizes: 0, transfers: 0, deficits: 0 }]));
    for (let season = 0; season < HORIZON; season++) {
      for (let i = 0; i < 14; i++) s = playMatch(s);
      const all = performances(s);
      for (const x of all.filter((x) => x.minutes >= 504)) {
        eligible[x.group]++; meritSum[x.group] += x.merit;
        if (x.merit >= 55) qualified[x.group]++;
      }
      for (const x of shortlist(all)) listed[x.group]++;
      s = fullSeasonEnd(s);
      for (const w of s.awards.find((a) => a.id === `player:${season}`)!.winners) won[groupOf(s.people[w])]++;
      for (const c of s.fixtureClubs) {
        const mine = s.txns.filter((t) => t.clubId === c && t.day >= season * 364 && t.day < (season + 1) * 364);
        const sum = (f: (k: string) => boolean) => mine.filter((t) => f(t.kind)).reduce((n, t) => n + t.amount, 0);
        const recurring = sum((k) => k !== 'transfer' && k !== 'prize');
        money[c].recurring += recurring;
        money[c].prizes += sum((k) => k === 'prize');
        money[c].transfers += sum((k) => k === 'transfer');
        if (recurring < 0) money[c].deficits++;
      }
    }
    const m = (v: number) => Math.round(v / 1e7) / 10;
    return {
      seed, eligible, qualified, listed, won,
      meanMerit: Object.fromEntries(Object.entries(meritSum).map(([k, v]) => [k, Math.round((v / eligible[k as Group]) * 10) / 10])),
      clubs: s.fixtureClubs.map((c) => {
        const avail = spendable(s, c);
        const committed = (avail as { committed?: number }).committed ?? 0;
        return { club: c, recurringPerSeason: m(money[c].recurring / HORIZON), deficitSeasons: money[c].deficits, prizes: m(money[c].prizes),
          netTransfers: m(money[c].transfers), cash: m(s.clubs[c].cash), committed: m(committed), spendable: m(avail.fee),
          academy: Object.values(s.people).filter((p) => p.clubId === c && p.squad === 'academy' && age(p, s.day) <= 19).length };
      }),
    };
  });
  mkdirSync('test-output', { recursive: true });
  writeFileSync('test-output/balance.json', JSON.stringify(report, null, 1));
});
