import { expect, test } from 'vitest';
import { createCareer, dispatch, fullSeason, must } from './helpers';
import { benefit, boostsFor, vote } from '../src/sim/legacy';
import { veteranCareer } from '../src/sim/fixtures';
import { parseSave, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { applyGrowth } from '../src/sim/develop';
import { ovr } from '../src/sim/ratings';

test('benefit curve: 2%, 3.6%, 6.72%, 8.93%', () => {
  expect([1, 2, 5, 10].map((n) => +(benefit(n) * 100).toFixed(2))).toEqual([2, 3.6, 6.72, 8.93]);
});

test('a boost raises only the eligible skill increment and never breaks the ceiling', () => {
  const s = createCareer(3);
  const p = members(s, s.userClub, 'academy').find((x) => x.role === 'CM' || x.role === 'AM')!;
  p.ceiling = 99;
  const plain = structuredClone(p), boosted = structuredClone(p);
  applyGrowth(plain, 1);
  applyGrowth(boosted, 1, { 4: benefit(1) });
  expect((boosted.skills[4] - p.skills[4]) / (plain.skills[4] - p.skills[4])).toBeCloseTo(1.02, 3);
  expect(boosted.skills[5]).toBe(plain.skills[5]);
  p.ceiling = ovr(p) + 0.1;
  applyGrowth(p, 5, { 4: 0.1 });
  expect(ovr(p)).toBeLessThanOrEqual(p.ceiling + 1e-4);
});

test('panel thresholds relax by at most ten', () => {
  const score = { total: 60, parts: { service: 60, performance: 60, team: 40, moments: 40, awards: 0, attachment: 65, academy: 0, leadership: 0 } };
  expect(vote(score, 0).filter((v) => v.yes)).toHaveLength(0);
  expect(vote(score, 5).filter((v) => v.yes)).toHaveLength(4);
  expect(vote(score, 50)).toEqual(vote(score, 5));
});

test('TEST FIXTURE: a veteran retires through the normal rollover and is inducted once', () => {
  let s = fullSeason(veteranCareer());
  expect(s.inductions).toHaveLength(1);
  const i = s.inductions[0];
  expect(s.people[i.personId].squad).toBe('retired');
  expect(boostsFor(s, s.userClub)[i.skill]).toBeCloseTo(0.02, 10);
  s = fullSeason(parseSave(serialize(s)));
  s = fullSeason(s);
  expect(s.inductions.filter((x) => x.personId === i.personId && x.clubId === i.clubId)).toHaveLength(1);
  expect(boostsFor(s, s.userClub)[i.skill]).toBeCloseTo(benefit(s.inductions.filter((x) => x.skill === i.skill && x.clubId === s.userClub).length), 10);
  expect(dispatch(s, { type: 'nominate', personId: i.personId }).error).toMatch(/Already/);
  expect(must(s, { type: 'advance' }).inductions[0]).toEqual(i);
});
