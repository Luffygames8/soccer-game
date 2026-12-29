// What the Club finance table and the deadline wording say, checked against the stored transactions.
import { expect, test } from 'vitest';
import { createCareer, fullSeason, playMatch } from './helpers';
import { count, daysLeft, seasonMoney } from '../src/ui/view';
import { YEAR } from '../src/sim/rules';

test('the finance table adds up to this season\'s transactions, for this club and season only', () => {
  let s = fullSeason(createCareer(3));
  for (let i = 0; i < 3; i++) s = playMatch(s);
  const own = s.txns.filter((t) => t.clubId === s.userClub && t.day >= s.season * YEAR);
  const { rows, net } = seasonMoney(s);
  expect(own.length).toBeGreaterThan(0);
  expect(s.txns.length).toBeGreaterThan(own.length);
  expect(net).toBe(own.reduce((t, x) => t + x.amount, 0));
  expect(rows.reduce((t, [, v]) => t + v, 0)).toBe(net);
  expect(rows.map(([, v]) => v)).toEqual(rows.map(([, v]) => v).sort((a, b) => b - a));
});

test('sales and signings are separate lines, and an unknown kind still gets a readable name', () => {
  const s = createCareer(3);
  const row = (amount: number, kind: string, i: number) => ({ key: `t${i}`, day: s.day, clubId: s.userClub, amount, kind, note: '' });
  s.txns = [row(500, 'transfer', 1), row(-200, 'transfer', 2), row(-10, 'overhead', 3), row(7, 'windfall', 4)];
  expect(seasonMoney(s)).toEqual({ rows: [['Player sales', 500], ['Windfall', 7], ['Running costs', -10], ['Player signings', -200]], net: 297 });
});

test('every kind of transaction a career produces has its own label', () => {
  const s = fullSeason(createCareer(3));
  s.txns.push({ key: 'p', day: 1, clubId: s.userClub, amount: -5, kind: 'project', note: '' }, { key: 's', day: 1, clubId: s.userClub, amount: -5, kind: 'scouting', note: '' });
  const labels = seasonMoney({ ...s, season: 0 }).rows.map(([l]) => l);
  expect(labels).toEqual(expect.arrayContaining(['League distribution', 'Wages', 'Club projects']));
  for (const raw of ['Project', 'Distribution', 'Sponsor', 'Gate', 'Prize', 'Overhead', 'Transfer']) expect(labels).not.toContain(raw);
});

test('one day and one goal are singular, and a passed deadline reads zero', () => {
  const s = createCareer(3);
  expect([daysLeft(s, s.day + 10), daysLeft(s, s.day + 1), daysLeft(s, s.day), daysLeft(s, s.day - 3)]).toEqual(['10 days left', '1 day left', '0 days left', '0 days left']);
  expect([count(1, 'goal'), count(0, 'goal'), count(2, 'goal')]).toEqual(['1 goal', '0 goals', '2 goals']);
});
