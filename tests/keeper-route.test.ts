// The keeper trials' own parts: the promotion rule (tests/keeper-route.ts) and the timing of a club's first fourth keeper
// (scripts/keeper-timing.mjs). Neither is part of the game.
import { expect, test } from 'vitest';
import { createCareer } from './helpers';
import { CATCH_UP, EXCEPTIONAL, SUCCEED, VETERAN, YOUNG, inTheWay, lapses, noRoute, noRouteAtFirst, rivals } from './keeper-route';
import { members } from '../src/sim/squad';
import { ovr } from '../src/sim/ratings';
import { YEAR } from '../src/sim/rules';
import type { GameState, Person } from '../src/sim/types';
// @ts-expect-error a plain script without types
import { matchedTiming } from '../scripts/keeper-timing.mjs';

/** A computer club with two keepers of 25 on long contracts, and a prospect this far behind them. */
function club(gap: number): { s: GameState; c: string; p: Person; first: Person; second: Person } {
  const s = createCareer(1), c = s.fixtureClubs.find((x) => x !== s.userClub)!;
  const all = Object.values(s.people).filter((x) => x.role === 'GK' && x.squad !== 'retired');
  for (const x of all) if (x.clubId === c) { x.clubId = null; x.squad = 'free'; }
  const [p, first, second] = all;
  const rate = (x: Person, level: number) => { x.skills = x.skills.map(() => level); };
  rate(p, 50); rate(first, 50 + gap); rate(second, 50 + gap);
  for (const x of [first, second]) { x.clubId = c; x.squad = 'senior'; x.born = s.day - 25 * YEAR; x.contract = { wage: 100_000, until: s.season + 3 }; x.injuredUntil = 0; delete x.temporary; }
  p.clubId = c; p.squad = 'academy'; p.contract = null;
  expect(members(s, c, 'senior').filter((x) => x.role === 'GK')).toHaveLength(2);
  expect(ovr(first) - ovr(p)).toBeCloseTo(gap);
  return { s, c, p, first, second };
}

test('a prospect well behind two settled keepers has no route; one within reach has', () => {
  const far = club(CATCH_UP + 1), near = club(CATCH_UP - 1);
  expect(noRoute(far.s, far.c, far.p)).toBe(true);
  expect(noRoute(near.s, near.c, near.p)).toBe(false);
});

test('age and an ending contract open the way, but only for every keeper ahead', () => {
  const { s, c, p, first, second } = club(SUCCEED - 0.5);
  expect(noRoute(s, c, p)).toBe(true);
  first.contract!.until = s.season + 1;
  expect(noRoute(s, c, p)).toBe(true);
  second.born = s.day - VETERAN * YEAR;
  expect(noRoute(s, c, p)).toBe(false);
  expect(inTheWay({ id: 'x', gap: SUCCEED + 1, age: 25, until: 1, fit: true })).toBe(true);
});

test('exceptional prospects, emergency cover, outfield players and the manager are never touched', () => {
  const { s, c, p, first, second } = club(20);
  expect(noRoute(s, c, p)).toBe(true);
  expect(noRoute(s, s.userClub, p)).toBe(false);
  expect(noRoute(s, c, { ...p, role: 'CB' })).toBe(false);
  // An injured or temporary keeper is not cover, nor is one with a move agreed.
  first.injuredUntil = s.day + 30;
  expect(noRoute(s, c, p)).toBe(false);
  first.injuredUntil = 0; second.temporary = true;
  expect(rivals(s, c, p)).toHaveLength(1);
  expect(noRoute(s, c, p)).toBe(false);
  delete second.temporary;
  p.skills = p.skills.map(() => EXCEPTIONAL + 0.1);
  for (const x of [first, second]) x.skills = x.skills.map(() => 95);
  expect(noRoute(s, c, p)).toBe(false);
});

test('a keeper of the same ability is not better: the reviewer\'s 60 behind a 70 and a 60', () => {
  const { s, c, p, first, second } = club(0);
  for (const [x, level] of [[p, 60], [first, 70], [second, 60]] as const) x.skills = x.skills.map(() => level);
  expect(rivals(s, c, p).map((r) => r.id)).toEqual([first.id]);
  expect(noRouteAtFirst(s, c, p)).toBe(true);
  expect(noRoute(s, c, p)).toBe(false);
});

test('an injured keeper cannot stand in the way alone: the reviewer\'s fit 61 and 62 with an injured 72', () => {
  const { s, c, p, first, second } = club(0);
  const third = Object.values(s.people).find((x) => x.role === 'GK' && x.clubId !== c && x.squad !== 'retired')!;
  Object.assign(third, { clubId: c, squad: 'senior', born: first.born, contract: { ...first.contract! }, injuredUntil: s.day + 30 });
  for (const [x, level] of [[p, 60], [first, 61], [second, 62], [third, 72]] as const) x.skills = x.skills.map(() => level);
  expect(noRouteAtFirst(s, c, p)).toBe(true);
  expect(noRoute(s, c, p)).toBe(false);
  third.injuredUntil = 0;
  expect(noRoute(s, c, p)).toBe(true);
});

/** The third keeper of a club: this old, this far behind two settled keepers of 25. */
function third(gap: number, years: number) {
  const w = club(gap);
  Object.assign(w.p, { squad: 'senior', born: w.s.day - years * YEAR, contract: { wage: 100_000, until: w.s.season } });
  return w;
}

test('renewal: a third keeper leaves only if he has no way to be even the second', () => {
  const { s, c, p, first, second } = third(3, 27);
  expect(lapses(s, c, p)).toBe(true);
  // One of the two near the end is enough, though the other will start for years.
  second.born = s.day - VETERAN * YEAR;
  expect(lapses(s, c, p)).toBe(false);
  // But not for a man of much the same age.
  p.born = s.day - 30 * YEAR;
  expect(lapses(s, c, p)).toBe(true);
  // An injured or level keeper is not one ahead of him, so the second place is his.
  first.injuredUntil = s.day + 30;
  expect(lapses(s, c, p)).toBe(false);
  first.injuredUntil = 0; first.skills = [...p.skills];
  expect(lapses(s, c, p)).toBe(false);
});

test('renewal: the young may still catch up, the exceptional always stay, and no one else is touched', () => {
  const near = third(CATCH_UP - 1, YOUNG), far = third(CATCH_UP + 1, YOUNG), older = third(CATCH_UP - 1, YOUNG + 1);
  expect(lapses(near.s, near.c, near.p)).toBe(false);
  expect(lapses(far.s, far.c, far.p)).toBe(true);
  expect(lapses(older.s, older.c, older.p)).toBe(true);
  expect(lapses(far.s, far.s.userClub, far.p)).toBe(false);
  expect(lapses(far.s, far.c, { ...far.p, role: 'CB' })).toBe(false);
  // Once the season has turned, a contract with none left ends next summer.
  far.first.contract!.until = far.s.season;
  expect(lapses(far.s, far.c, far.p, true)).toBe(false);
  far.p.skills = far.p.skills.map(() => EXCEPTIONAL + 0.1);
  for (const x of [far.first, far.second]) { x.skills = x.skills.map(() => 95); x.contract!.until = far.s.season + 3; }
  expect(lapses(far.s, far.c, far.p)).toBe(false);
});

test('a club that reaches four in one arm and never in the other still counts', () => {
  const run = (fourth: [string, number][]) => ({ years: 30, rows: ['a', 'b', 'c'].map((club) => ({ club })), fourth: fourth.map(([club, season]) => ({ club, season })) });
  // The reviewer's case: club b reaches four in its 29th season in the game, never in the trial. Averaging only the
  // clubs that got there would call the trial 14 seasons sooner; it is 2 seasons later at b and level elsewhere.
  expect(matchedTiming(run([['a', 0], ['b', 28]]), run([['a', 0]]))).toEqual([
    { club: 'a', game: 0, trial: 0, gap: 0 }, { club: 'b', game: 28, trial: 30, gap: 2 }, { club: 'c', game: 30, trial: 30, gap: 0 },
  ]);
  // Four only at the turn into season 31 is the same as never within 30.
  expect(matchedTiming(run([['a', 30]]), run([]))[0].gap).toBe(0);
  expect(() => matchedTiming(run([]), { ...run([]), rows: [{ club: 'a' }] })).toThrow();
});
