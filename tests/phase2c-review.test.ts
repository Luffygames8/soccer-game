// Regressions from the independent Phase 2C review on issue #1.
import { expect, test } from 'vitest';
import { createCareer, dispatch, must, playMatch, settle } from './helpers';
import { parseSave, serialize } from '../src/sim/save';
import { members } from '../src/sim/squad';
import type { GameState } from '../src/sim/types';

const learner = (s: GameState) => members(s, s.userClub, 'academy').find((p) => p.role !== 'GK' && !p.secondary.length)!;
const start = (s: GameState, id: string) => {
  const p = s.people[id];
  for (const role of ['DM', 'CM', 'FB', 'CB', 'W'] as const) {
    const out = dispatch(s, { type: 'retrain', personId: id, role });
    if (!out.error && p.role !== role) return out.state;
  }
  throw new Error('no position to learn');
};
/** Stop at the first interruption on or after day 8, before the first match. */
const atDayEight = (s: GameState) => {
  for (let i = 0; i < 20 && s.day < 8; i++) s = must(settle(s), { type: 'play' });
  return s;
};

test('a position chosen part way through an interval earns only the days it was trained', () => {
  let s = createCareer(1);
  const id = learner(s).id;
  const early = playMatch(start(s, id));
  s = atDayEight(s);
  expect(s.day).toBeGreaterThan(0);
  expect(s.day).toBeLessThan(21);
  const chosen = s.day;
  const late = playMatch(parseSave(serialize(start(s, id))));
  expect(early.people[id].retrain!.done).toBeGreaterThan(0);
  expect(late.people[id].retrain!.done / early.people[id].retrain!.done).toBeCloseTo((21 - chosen) / 21, 5);
});

test('the growth given up matches the days trained, and stopping before the match costs nothing', () => {
  const fresh = createCareer(1);
  const id = learner(fresh).id;
  // The same balanced plan in every case, so only the position training differs.
  const s = must(fresh, { type: 'focus', personId: id, focus: null });
  const skills = (x: GameState) => x.people[id].skills.reduce((a, b) => a + b, 0);
  const none = skills(playMatch(s));
  const whole = skills(playMatch(start(s, id)));
  const late = skills(playMatch(start(atDayEight(s), id)));
  const stopped = skills(playMatch(must(start(s, id), { type: 'retrain', personId: id, role: null })));
  expect(whole).toBeLessThan(late);
  expect(late).toBeLessThan(none);
  expect(stopped).toBeCloseTo(none, 4);
});

test('a plan the staff set at the opening counts for the whole first interval', () => {
  const s = createCareer(1);
  const after = playMatch(s);
  for (const p of Object.values(after.people)) if (p.retrain) expect(p.retrain.from).toBe(0);
});
