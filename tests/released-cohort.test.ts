// The counting behind tests/free-agents.longrun.ts, on made-up moves.
import { expect, test } from 'vitest';
import { createCareer, fullSeason } from './helpers';
import { academyMatches, after, releases } from './released-cohort';
import { publicFacts } from '../src/sim/evidence';
import { emptyLine } from '../src/sim/generate';
import { YEAR } from '../src/sim/rules';
import type { Person, Transfer } from '../src/sim/types';

const move = (day: number, from: string | null, to: string | null, personId = 'x'): Transfer => ({ day, personId, from, to, fee: 0 });
const player = (minutes: Record<number, number>) => ({ seasons: Object.entries(minutes).map(([season, m]) => ({ ...emptyLine(Number(season), 'b'), apps: 1, minutes: m })) }) as Person;
const lastDay = 5 * YEAR - 1;

test('a man let go and signed in the same summer is counted, and so is one never signed', () => {
  const [a, b] = releases([move(lastDay, 'a', null), move(lastDay, 'a', null, 'y'), move(lastDay + 1, null, 'b')]);
  expect([a.first, a.signed]).toEqual([5, { day: lastDay + 1, to: 'b', season: 5, sameTurn: true }]);
  expect(b.signed).toBeNull();
  // On the last day itself he joins for the season about to start.
  expect(releases([move(lastDay, 'a', null), move(lastDay, null, 'b')])[0].signed).toMatchObject({ season: 5, sameTurn: true });
});

test('let go twice is two releases, each with its own answer', () => {
  const all = releases([move(lastDay, 'a', null), move(lastDay + 9, null, 'b'), move(lastDay + YEAR, 'b', null), move(lastDay + 2 * YEAR, null, 'c')]);
  expect(all.map((r) => r.signed?.to)).toEqual(['b', 'c']);
  expect(all[0].signed!.sameTurn).toBe(false);
  // What he played after the second release is not the first one's.
  expect(after(all[0], player({ 5: 300, 6: 900 }), 9, all[1].first).total).toBe(300);
});

test('450 and 450 is not 900 in a season, and nobody is followed for longer than anyone else', () => {
  const [r] = releases([move(lastDay, 'a', null), move(lastDay + 1, null, 'b')]);
  expect(after(r, player({ 4: 999, 5: 450, 6: 450, 8: 2000 }), 8)).toMatchObject({ complete: true, total: 900, best: 450 });
  expect(after(r, player({ 5: 900 }), 8)).toMatchObject({ total: 900, best: 900 });
  // Released as the career ends: set apart, not counted as a failure.
  expect(after(r, player({}), 7).complete).toBe(false);
  // Signed after the window closes.
  const [late] = releases([move(lastDay, 'a', null), move(lastDay + 4 * YEAR, null, 'b')]);
  expect(after(late, player({ 9: 900 }), 20)).toMatchObject({ within: false, total: 0 });
});

test('the cohort counts three seasons of academy matches, a club\'s evidence one more', () => {
  const s = { ...createCareer(5), season: 10 }, p = structuredClone(Object.values(s.people)[0]);
  const line = (season: number, apps: number) => ({ season, clubId: s.userClub, apps, minutes: 0, goals: 0, assists: 0, ratingSum: 6 * apps });
  p.youth = [line(6, 5), line(7, 1), line(8, 3), line(9, 2), line(10, 2)];
  expect(academyMatches(p, 10)).toBe(7);
  expect(publicFacts(s, p).academy!.apps).toBe(8);
});

test('the game records releases in its moves, academy players included', () => {
  const s = fullSeason(createCareer(5)), all = releases(s.transfers);
  const free = Object.values(s.people).filter((p) => p.squad === 'free' && p.youth?.length);
  expect(free.length).toBeGreaterThan(0);
  for (const p of free) expect(all.some((r) => r.personId === p.id && !r.signed)).toBe(true);
});
