// A hundred seasons in one career: does the world stay playable, in balance and small enough to save?
// Measured and written to test-output/soak-<seed>.json. The assertions are invariants, never balance targets.
// SEEDS (comma separated) and YEARS shorten or widen a run:
//   npx vitest run --config vitest.longrun.config.ts tests/soak.longrun.ts --disableConsoleIntercept
import { expect, test } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fullSeasonEnd, createCareer, playMatch } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { coverageGaps } from '../src/sim/generate';
import { members } from '../src/sim/squad';
import { age, ovr } from '../src/sim/ratings';
import { isRecurring } from '../src/sim/money';
import { SENIOR_MAX, YEAR } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';

const SEEDS = (process.env.SEEDS ?? '31,32').split(',').map(Number);
const YEARS = Number(process.env.YEARS ?? 100);
const BLOCK = Math.min(25, YEARS);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const round = (x: number, places = 1) => Math.round(x * 10 ** places) / 10 ** places;

/** What a club opened with. Nothing a career does may change it: cash is the ledger and nothing else. */
const opening = (s: GameState) => Object.fromEntries(Object.values(s.clubs).map((c) => [c.id,
  c.cash - (s.ledgerCarry[c.id] ?? 0) - sum(s.txns.filter((t) => t.clubId === c.id).map((t) => t.amount))]));

interface Season {
  champion: string; topPoints: number; medianAbility: number; best: number; age: number; wages: number; cash: number;
  /** Lowest cash among computer clubs, and the cash of the manager's club, whose offers are always declined here. */
  lowestComputer: number; own: number;
  recurring: number; fees: number; paidMoves: number; under22: number; youngGain: number; promoted: number; debuts: number;
  trust: number; stories: number; nominees: number; retired: number; retireAge: number; keepers: number; gaps: number; emergencies: number;
  bytes: number; people: number; seasonMs: number; rolloverMs: number;
}

test.each(SEEDS)(`seed %i, ${YEARS} seasons`, { timeout: 3_600_000 }, (seed) => {
  let s = createCareer(seed);
  const books = opening(s);
  const seasons: Season[] = [];
  for (let year = 0; year < YEARS; year++) {
    const start = performance.now();
    for (let i = 0; i < 14; i++) s = playMatch(s);
    const seasonMs = performance.now() - start;
    // Sound at the end of the season, and the same season's end from a reloaded copy.
    const text = serialize(s);
    const copy = parseSave(text);
    expect(serialize(copy)).toBe(text);
    const seniors = s.fixtureClubs.flatMap((c) => members(s, c, 'senior'));
    const played = s.fixtures.filter((f) => f.season === s.season && f.result);
    const minutes = played.flatMap((f) => f.result!.players);
    const now = s.txns.filter((t) => t.day >= s.season * YEAR);
    const paid = s.bids.filter((b) => b.status === 'completed' && now.some((t) => t.key === `fee:${b.id}`));
    // Every fee is one club's payment and another's income.
    for (const b of paid) {
      expect(now.filter((t) => t.key === `fee:${b.id}`).map((t) => [t.clubId, t.amount])).toEqual([[b.buyer, -b.fee]]);
      expect(now.filter((t) => t.key === `sale:${b.id}`).map((t) => [t.clubId, t.amount])).toEqual([[b.seller, b.fee]]);
    }
    const young = seniors.concat(s.fixtureClubs.flatMap((c) => members(s, c, 'academy'))).filter((p) => age(p, s.day) <= 21 && p.growthLog?.some((x) => x[0] === s.season));
    const before = { emergencies: s.emergencies.length, gone: new Set(Object.values(s.people).filter((p) => p.squad === 'retired').map((p) => p.id)) };
    const byId = new Map(s.awards.map((a) => [a.id, JSON.stringify(a)]));
    const stories = s.stories.filter((x) => x.day >= s.season * YEAR).length;
    const milestones = s.milestones.filter((m) => m.day >= s.season * YEAR);

    const turn = performance.now();
    s = fullSeasonEnd(s);
    const rolloverMs = performance.now() - turn;
    if (year % 10 === 9) expect(serialize(fullSeasonEnd(copy))).toBe(serialize(s));
    parseSave(serialize(s));

    expect(s.season).toBe(year + 1);
    expect(s.history).toHaveLength(year + 1);
    expect(opening(s), `season ${year + 1} books`).toEqual(books);
    for (const a of s.awards) if (byId.has(a.id)) expect(JSON.stringify(a)).toBe(byId.get(a.id));
    const award = s.awards.find((a) => a.season === year && a.kind === 'player' && !a.competition);
    for (const w of award?.winners ?? []) {
      const c = award!.candidates.find((x) => x.personId === w)!;
      expect(c.minutes).toBeGreaterThanOrEqual(504);
      expect(c.merit).toBeGreaterThanOrEqual(55);
    }
    let gaps = 0;
    for (const c of s.fixtureClubs) {
      const squad = members(s, c, 'senior');
      gaps += coverageGaps(squad).length;
      expect(squad.filter((p) => !p.temporary).length).toBeLessThanOrEqual(SENIOR_MAX);
      expect(members(s, c, 'academy').length).toBeLessThanOrEqual(12);
    }
    const retired = Object.values(s.people).filter((p) => p.squad === 'retired' && !before.gone.has(p.id));
    const last = s.history.at(-1)!;
    const cash = s.fixtureClubs.map((c) => s.clubs[c].cash / 1e8);
    const ages = new Map(Object.values(s.people).map((p) => [p.id, age(p, s.day)]));
    seasons.push({
      champion: last.champion, topPoints: last.table[0].points, medianAbility: median(seniors.map(ovr)), best: Math.max(...seniors.map(ovr)),
      age: mean(seniors.map((p) => ages.get(p.id)!)), wages: sum(seniors.map((p) => p.contract!.wage)) / 1e2 / s.fixtureClubs.length,
      cash: median(cash), lowestComputer: Math.min(...s.fixtureClubs.filter((c) => c !== s.userClub).map((c) => s.clubs[c].cash / 1e8)), own: s.clubs[s.userClub].cash / 1e8,
      recurring: sum(now.filter((t) => isRecurring(t.kind)).map((t) => t.amount)) / 1e8 / s.fixtureClubs.length,
      fees: paid.length ? mean(paid.map((b) => b.fee / 1e8)) : 0, paidMoves: paid.length,
      under22: sum(minutes.filter((m) => ages.get(m.personId)! <= 22).map((m) => m.minutes)) / sum(minutes.map((m) => m.minutes)),
      youngGain: mean(young.map((p) => { const g = p.growthLog!.find((x) => x[0] === year)!; return (g[2] - g[1]) / 10; })),
      promoted: milestones.filter((m) => m.type === 'professional').length, debuts: milestones.filter((m) => m.type === 'debut').length,
      trust: mean(members(s, s.userClub, 'senior').map((p) => p.trust)), stories,
      nominees: award?.candidates.length ?? 0, retired: retired.length, retireAge: mean(retired.map((p) => ages.get(p.id)!)),
      keepers: Math.max(...s.fixtureClubs.map((c) => members(s, c, 'senior').filter((p) => p.role === 'GK').length)),
      gaps, emergencies: s.emergencies.length - before.emergencies,
      bytes: text.length, people: Object.keys(s.people).length, seasonMs, rolloverMs,
    });
  }
  const keys = Object.keys(seasons[0]).filter((k) => k !== 'champion') as Exclude<keyof Season, 'champion'>[];
  const blocks = [];
  for (let from = 0; from < YEARS; from += BLOCK) {
    const part = seasons.slice(from, from + BLOCK);
    blocks.push({ seasons: `${from + 1}-${from + part.length}`, champions: new Set(part.map((x) => x.champion)).size,
      ...Object.fromEntries(keys.map((k) => [k, round(mean(part.map((x) => x[k])), k === 'under22' ? 3 : 2)])) });
  }
  const last = seasons.at(-1)!;
  const report = { seed, years: YEARS, rules: s.rules, inductions: s.inductions.length, finalMB: round(last.bytes / 1e6, 2), finalPeople: last.people, blocks };
  mkdirSync('test-output', { recursive: true });
  writeFileSync(`test-output/soak-${seed}.json`, JSON.stringify({ ...report, seasons }, null, 1));
  console.log(JSON.stringify(report, null, 1));
});
