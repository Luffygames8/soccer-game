// Where does a manager's money go over a long career, when does the club fall into debt, and can it climb out?
// A measurement, not a balance target: the only assertions are that every penny of the change in cash is explained.
// The manager here is the soak's passive one: every offer declined, everything else left to the staff.
// Written to test-output/debt-<seed>.json; docs/DEBT_INVESTIGATION.md reports the runs.
//   SEEDS=31 YEARS=100 npx vitest run --config vitest.longrun.config.ts tests/debt.longrun.ts --disableConsoleIntercept
import { expect, test } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCareer, must, settle } from './helpers';
import { pendingDecisions } from '../src/sim/decisions';
import { members } from '../src/sim/squad';
import { payroll } from '../src/sim/money';
import { releaseError } from '../src/sim/market';
import { MONEY, YEAR } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';

const SEEDS = (process.env.SEEDS ?? '31,32').split(',').map(Number);
const YEARS = Number(process.env.YEARS ?? 100);
/** Seasons each way out is followed for. */
const AFTER = Number(process.env.AFTER ?? 10);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const m = (pence: number) => Math.round(pence / 1e6) / 100; // £m, two places
const k = (pence: number) => Math.round(pence / 1e4) / 10; // £k

/** What the wage bill can be, a week, before the money that always comes in no longer covers it. No gates, no prizes. */
const SAFE_WAGES = MONEY.weeklyDistribution + MONEY.weeklySponsorBase - MONEY.weeklyOverhead;

interface Way { sell?: boolean; wages?: number }
const played = (s: GameState) => s.fixtures.filter((f) => f.result && (f.home === s.userClub || f.away === s.userClub)).length;

/** Take every offer that can go through; anything still waiting is answered as the passive manager would. */
function answer(s: GameState, way: Way): GameState {
  if (way.sell) for (const d of pendingDecisions(s)) if (d.kind === 'offer') {
    const id = s.bids.find((b) => b.id === d.id)!.personId;
    if (!releaseError(s, s.people[id])) s = must(s, { type: 'answerBid', bidId: d.id, answer: 'accept' });
  }
  return settle(s);
}

/** Let the best-paid players that the rules allow go, for nothing, until the wage bill is no more than this. */
function cut(s: GameState, wages: number): GameState {
  while (payroll(s, s.userClub) > wages) {
    const next = members(s, s.userClub, 'senior').filter((p) => !p.temporary && !releaseError(s, p))
      .sort((a, b) => b.contract!.wage - a.contract!.wage || a.id.localeCompare(b.id))[0];
    if (!next) break;
    s = must(s, { type: 'release', personId: next.id });
  }
  return s;
}

interface Year {
  season: number; cash: number; rank: number; board: number; weeklyWages: number; seniors: number; sales: number;
  flows: { distribution: number; sponsor: number; gate: number; prize: number; transfer: number; overhead: number; wages: number; other: number };
  /** The same season at the other clubs, averaged. */
  rivals: { cash: number; wages: number; gate: number; transfer: number; recurring: number };
}

function season(s: GameState, way: Way): { s: GameState; year: Year } {
  const me = s.userClub, year = s.season, from = year * YEAR;
  // Computer clubs spend on their projects during the rollover, on the new season's first day; that money is the new season's.
  const carried = (c: string, day: number) => sum(s.txns.filter((t) => t.clubId === c && t.day >= day).map((t) => t.amount));
  const before = Object.fromEntries(s.fixtureClubs.map((c) => [c, s.clubs[c].cash - carried(c, from)]));
  if (way.wages) s = cut(s, way.wages);
  for (let round = 0; round < 14; round++) {
    const was = played(s);
    for (let guard = 0; guard < 10 && played(s) === was; guard++) s = must(answer(s, way), { type: 'play' });
    expect(played(s)).toBe(was + 1);
  }
  const seen = s.txns.filter((t) => t.day >= from);
  const weeklyWages = payroll(s, me), seniors = members(s, me, 'senior').length;
  const sponsor = Object.fromEntries(s.fixtureClubs.map((c) => [c, Math.round(MONEY.weeklySponsorBase * s.clubs[c].sponsor)]));
  for (let guard = 0; guard < 10 && s.season === year; guard++) s = must(answer(s, way), { type: 'endSeason', letContractsLapse: true });
  expect(s.season).toBe(year + 1);

  // The rollover clears the ledger, so the last weeks are rebuilt from what each club is paid for certain. What is
  // left of the season's recurring money is wages.
  const table = s.history.at(-1)!.table;
  const flows = (c: string) => {
    const of = (kind: string) => sum(seen.filter((t) => t.clubId === c && t.kind === kind).map((t) => t.amount));
    const known = { distribution: 52 * MONEY.weeklyDistribution, sponsor: 52 * sponsor[c], gate: of('gate'), overhead: -52 * MONEY.weeklyOverhead };
    const named = ['distribution', 'sponsor', 'gate', 'overhead', 'wages', 'prize', 'transfer'];
    const other = sum(seen.filter((t) => t.clubId === c && !named.includes(t.kind)).map((t) => t.amount));
    const project = of('project');
    const wages = s.clubs[c].priorSurplus - sum(Object.values(known)) - (other - project);
    const prize = MONEY.prizePerPlace * (table.length - 1 - table.findIndex((r) => r.clubId === c));
    return { ...known, wages, other, transfer: of('transfer'), prize };
  };
  const mine = flows(me);
  for (const c of s.fixtureClubs) expect(sum(Object.values(flows(c))), `season ${year + 1} ${c} cash`).toBe(s.clubs[c].cash - carried(c, from + YEAR) - before[c]);
  // Rebuilt wages must look like fifty-two weekly bills, not like a hole in the sum.
  expect(-mine.wages / 52 / weeklyWages).toBeGreaterThan(0.6);
  expect(-mine.wages / 52 / weeklyWages).toBeLessThan(1.6);
  const others = s.fixtureClubs.filter((c) => c !== me), avg = (of: (c: string) => number) => m(sum(others.map(of)) / others.length);
  return {
    s, year: {
      season: year + 1, cash: m(s.clubs[me].cash), rank: table.findIndex((r) => r.clubId === me) + 1, board: m(s.clubs[me].board), weeklyWages: k(weeklyWages), seniors,
      sales: seen.filter((t) => t.clubId === me && t.kind === 'transfer' && t.amount > 0).length,
      flows: Object.fromEntries(Object.entries(mine).map(([key, v]) => [key, m(v)])) as Year['flows'],
      rivals: { cash: avg((c) => s.clubs[c].cash), wages: avg((c) => flows(c).wages), gate: avg((c) => flows(c).gate), transfer: avg((c) => flows(c).transfer), recurring: avg((c) => s.clubs[c].priorSurplus) },
    },
  };
}
const follow = (s: GameState, way: Way, years: number): Year[] => {
  const out: Year[] = [];
  for (let i = 0; i < years; i++) { const next = season(s, way); s = next.s; out.push(next.year); }
  return out;
};
const WAYS: Record<string, Way> = {
  'take every offer': { sell: true },
  'cut wages once a season': { wages: SAFE_WAGES },
  'both': { sell: true, wages: SAFE_WAGES },
};

test.each(SEEDS)(`seed %i, ${YEARS} seasons`, { timeout: 3_600_000 }, (seed) => {
  let s = createCareer(seed);
  const years: Year[] = [];
  const wayOut: Record<string, { from: number; cash: number; ways: Record<string, Year[]> }> = {};
  let low = { s, cash: 0, season: 0 };
  while (years.length < YEARS) {
    const next = season(s, {});
    s = next.s;
    years.push(next.year);
    if (next.year.cash < 0 && !wayOut.onset) {
      wayOut.onset = { from: next.year.season, cash: next.year.cash, ways: Object.fromEntries(Object.entries(WAYS).map(([name, way]) => [name, follow(s, way, AFTER)])) };
    }
    if (next.year.cash < low.cash) low = { s, cash: next.year.cash, season: next.year.season };
  }
  if (low.season) wayOut.deepest = { from: low.season, cash: low.cash, ways: Object.fromEntries(Object.entries(WAYS).map(([name, way]) => [name, follow(low.s, way, AFTER)])) };
  // The same career with one habit changed from the first day.
  const seller = follow(createCareer(seed), { sell: true }, Math.min(YEARS, 60));
  mkdirSync('test-output', { recursive: true });
  writeFileSync(`test-output/debt-${seed}.json`, JSON.stringify({ seed, rules: s.rules, schema: s.schema, safeWages: k(SAFE_WAGES), years, wayOut, seller }, null, 1));
  console.log(seed, 'onset', wayOut.onset?.from, 'deepest', low.season, low.cash, 'end', years.at(-1)!.cash);
});
