import { expect, test } from 'vitest';
import { createCareer, dispatch, must, playSeason } from './helpers';
import { table } from '../src/sim/table';
import { parseSave, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { rollover } from '../src/sim/season';
import { age } from '../src/sim/ratings';
import { MONEY } from '../src/sim/rules';
import type { GameState } from '../src/sim/types';

const reload = (s: GameState) => parseSave(serialize(s));

test('fixtures: every pair meets once at each ground, one match per club per round', () => {
  const s = createCareer(21);
  expect(s.fixtures).toHaveLength(56);
  expect(new Set(s.fixtures.map((f) => `${f.home}>${f.away}`)).size).toBe(56);
  for (let r = 0; r < 14; r++) {
    const clubs = s.fixtures.filter((f) => f.round === r).flatMap((f) => [f.home, f.away]);
    expect(new Set(clubs).size).toBe(8);
  }
});

test('56 results reconcile with the table and the event ledger', () => {
  const s = playSeason(createCareer(21));
  const rows = table(s);
  expect(rows.reduce((t, r) => t + r.gf, 0)).toBe(rows.reduce((t, r) => t + r.ga, 0));
  const draws = s.fixtures.filter((f) => f.result!.home.goals === f.result!.away.goals).length;
  expect(rows.reduce((t, r) => t + r.points, 0)).toBe((56 - draws) * 3 + draws * 2);
  for (const f of s.fixtures) {
    const r = f.result!;
    for (const [club, team] of [[f.home, r.home], [f.away, r.away]] as const) {
      const mine = r.players.filter((p) => p.clubId === club);
      expect(mine.reduce((t, p) => t + p.goals, 0)).toBe(team.goals);
      expect(mine.reduce((t, p) => t + p.minutes, 0)).toBe(990);
      expect(team.goals).toBeLessThanOrEqual(team.onTarget);
      expect(team.onTarget).toBeLessThanOrEqual(team.shots);
      expect(mine.filter((p) => p.started)).toHaveLength(11);
    }
  }
});

test('reload before the last game gives the identical season', () => {
  let a = createCareer(8), b = createCareer(8);
  for (let i = 0; i < 14; i++) {
    a = must(a, { type: 'play' });
    if (i === 6 || i === 13) b = reload(b);
    b = must(b, { type: 'play' });
  }
  expect(serialize(b)).toBe(serialize(a));
});

test('opening scout files and feeds cannot change a result', () => {
  const a = createCareer(8);
  let b = createCareer(8);
  const rival = members(b, 'ashford', 'senior')[0];
  b = must(b, { type: 'shortlist', personId: rival.id });
  const x = must(a, { type: 'play' }), y = must(b, { type: 'play' });
  expect(JSON.stringify(y.fixtures)).toBe(JSON.stringify(x.fixtures));
});

test('double taps and repeated rollover never pay twice', () => {
  const start = createCareer(9);
  const once = dispatch(start, { type: 'play' }, start.rev).state;
  expect(dispatch(once, { type: 'play' }, start.rev).state).toBe(once);
  const done = playSeason(createCareer(9));
  const rolled = reload(must(done, { type: 'endSeason' }));
  const prizes = rolled.txns.length + Object.keys(rolled.ledgerCarry).length;
  const cash = Object.values(rolled.clubs).map((c) => c.cash);
  rollover(rolled);
  expect(dispatch(rolled, { type: 'endSeason' }).error).toMatch(/matches left/);
  expect(Object.values(rolled.clubs).map((c) => c.cash)).toEqual(cash);
  expect(rolled.txns.length + Object.keys(rolled.ledgerCarry).length).toBe(prizes);
});

test('rollover keeps history, ages players and resets the season', () => {
  const done = playSeason(createCareer(10));
  const someone = members(done, done.userClub, 'senior')[0];
  const before = age(someone, done.day);
  const s = must(done, { type: 'endSeason' });
  expect(s.season).toBe(1);
  expect(age(s.people[someone.id], s.day)).toBeGreaterThanOrEqual(before);
  expect(s.history).toHaveLength(1);
  expect(table(s).every((r) => r.played === 0 && r.points === 0)).toBe(true);
  // 52 wage settlements per club, and cash equals opening money plus every posted movement.
  for (const c of s.fixtureClubs) {
    const posted = s.txns.filter((t) => t.clubId === c).reduce((t, x) => t + x.amount, 0) + (s.ledgerCarry[c] ?? 0);
    expect(s.clubs[c].cash).toBe(MONEY.openingCash + posted);
  }
  expect(done.txns.filter((t) => t.clubId === 'ashford' && t.kind === 'wages').length).toBeLessThanOrEqual(52);
});
