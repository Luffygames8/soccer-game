// A report's skill estimates share its overall error, so no weighting of them beats the headline by much.
import { expect, test } from 'vitest';
import { createCareer } from './helpers';
import { discover, observe, widths } from '../src/sim/scout';
import { ovr, roleScore } from '../src/sim/ratings';
import { parseSave, serialize } from '../src/sim/save';
import type { GameState, Person } from '../src/sim/types';

const ROLES = ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST'] as const;
type Errors = Record<string, { headline: number; skills: number; n: number }>;

/** Mean error of the headline and of the role-weighted attributes, over every rival senior. */
function errors(matches: number): Errors {
  const by: Errors = {};
  for (let seed = 1; seed <= 12; seed++) {
    const s = createCareer(seed);
    for (const p of Object.values(s.people).filter((x) => x.squad === 'senior' && x.clubId !== s.userClub)) {
      discover(s, p.id, s.scouts[0].id);
      for (let i = 0; i < matches; i++) observe(s, p.id, s.scouts[0].id, `test:${i}`, 'Seen', 'them', 90, 1);
      const d = s.dossiers[p.id];
      const t = (by[p.role] ??= { headline: 0, skills: 0, n: 0 });
      t.headline += Math.abs(d.estimate!.current - ovr(p));
      t.skills += Math.abs(roleScore(d.attrs!, p.role) - ovr(p));
      t.n++;
    }
  }
  return by;
}

test('averaging the skills of a report is no sharper than its headline, in any position or at any knowledge', () => {
  for (const matches of [0, 1, 3]) {
    const by = errors(matches);
    for (const role of ROLES) {
      const t = by[role];
      expect(t.n, role).toBeGreaterThan(50);
      expect(t.skills / t.headline, `${role} after ${matches} matches`).toBeGreaterThanOrEqual(0.8);
    }
  }
});

test('further watching still narrows the error', () => {
  const total = (by: Errors) => Object.values(by).reduce((a, t) => a + t.skills, 0);
  const [first, third] = [total(errors(0)), total(errors(3))];
  expect(third).toBeLessThan(first * 0.7);
  expect(widths(0.75).current).toBeLessThan(widths(0.15).current);
});

test('strengths and weaknesses stay readable: each skill keeps close to the report error', () => {
  const s = createCareer(1);
  const p = Object.values(s.people).find((x) => x.squad === 'senior' && x.clubId !== s.userClub)!;
  discover(s, p.id, s.scouts[0].id);
  const d = s.dossiers[p.id];
  const off = d.attrs!.map((v, i) => v - p.skills[i]);
  expect(Math.max(...off) - Math.min(...off)).toBeLessThanOrEqual(widths(d.knowledge).current * 0.5 + 1);
});

test('a saved report is kept as it was until that player is watched again', () => {
  const s = createCareer(1);
  const p: Person = Object.values(s.people).find((x) => x.squad === 'senior' && x.clubId !== s.userClub)!;
  discover(s, p.id, s.scouts[0].id);
  s.dossiers[p.id].attrs = s.dossiers[p.id].attrs!.map(() => 50);
  const back: GameState = parseSave(serialize(s));
  expect(back.dossiers[p.id].attrs!.every((v) => v === 50)).toBe(true);
  expect(back.dossiers[p.id].observations).toEqual(s.dossiers[p.id].observations);
});
