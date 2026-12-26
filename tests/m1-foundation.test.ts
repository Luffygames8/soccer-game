import { expect, test } from 'vitest';
import { createCareer, must } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import { coverageGaps, newGame, SCHEMA } from '../src/sim/generate';
import { MONEY, FAMILY_SKILLS, type Family } from '../src/sim/rules';
import { ovr, roleScore } from '../src/sim/ratings';
import { payroll } from '../src/sim/money';
import { ability } from '../src/ui/view';

test('the same seed gives the same world; a different seed does not', () => {
  expect(serialize(createCareer(11))).toBe(serialize(createCareer(11)));
  expect(serialize(createCareer(11))).not.toBe(serialize(createCareer(12)));
});

test('rosters are legal, affordable and uniquely identified', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const s = newGame(seed);
    const ids = Object.keys(s.people);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of s.fixtureClubs) {
      expect(members(s, c, 'senior')).toHaveLength(22);
      expect(members(s, c, 'academy')).toHaveLength(11);
      expect(coverageGaps(members(s, c, 'senior'))).toEqual([]);
      expect(payroll(s, c)).toBeLessThanOrEqual(MONEY.wageCap);
    }
    expect(Object.values(s.people).filter((p) => p.squad === 'pool')).toHaveLength(12 + 6 * 5);
    for (const p of Object.values(s.people)) expect(ovr(p)).toBeLessThanOrEqual(p.ceiling + 0.1);
  }
});

test('the specification CM scores 64.05', () => {
  const skills = new Array<number>(30).fill(10);
  const set = (f: Family, v: number) => FAMILY_SKILLS[f].forEach((i) => (skills[i] = v));
  set('A', 55); set('C', 78); set('T', 70); set('D', 45); set('M', 64); set('P', 48);
  expect(roleScore(skills, 'CM')).toBeCloseTo(64.05, 10);
});

test('a long accented name survives a save round trip', () => {
  const s = createCareer(3);
  const p = members(s, s.userClub, 'senior')[0];
  p.first = 'Maximiliáno-Ștefan'; p.last = 'Ó Súilleabháin Magalhães-Bjørnstad';
  expect(parseSave(serialize(s)).people[p.id].last).toBe(p.last);
});

test('corrupt and newer saves are rejected', () => {
  const s = createCareer(3);
  expect(() => parseSave('{nope')).toThrow(/not a career save/);
  expect(() => parseSave('{"a":1}')).toThrow(/not a career save/);
  expect(() => parseSave(JSON.stringify({ ...s, schema: SCHEMA + 1 }))).toThrow(/newer version/);
  const broken = structuredClone(s);
  Object.values(broken.people)[0].clubId = 'nowhere';
  expect(() => parseSave(JSON.stringify(broken))).toThrow(/registration/);
});

test('screens never receive an unscouted rating or a hidden ceiling', () => {
  const s = createCareer(5);
  const rival = members(s, 'kingsport', 'senior')[0];
  expect(ability(s, rival)).toMatchObject({ current: null, potentialLabel: '—', attrs: null });
  // Raising a hidden ceiling must not change prices, ordering or anything a buyer sees.
  const trial = Object.values(s.people).find((p) => p.squad === 'pool' && s.dossiers[p.id])!;
  const before = JSON.stringify(ability(s, trial));
  trial.ceiling = 99;
  expect(JSON.stringify(ability(s, trial))).toBe(before);
});

test('a stale revision does nothing', () => {
  const s = createCareer(2);
  const after = must(s, { type: 'play' });
  expect(after.rev).toBe(s.rev + 1);
});
