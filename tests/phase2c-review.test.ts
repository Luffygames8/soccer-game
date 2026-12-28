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

/** Academy minutes each player of a club gained over one round. */
function academyRound(s: GameState) {
  const lines = (x: GameState) => Object.fromEntries(Object.values(x.people).flatMap((p) => (p.youth ?? []).filter((l) => l.clubId === x.userClub && l.season === x.season).map((l) => [p.id, l])));
  const next = playMatch(s);
  const before = lines(s), after = lines(next);
  const gained = Object.entries(after).map(([id, l]) => ({ p: next.people[id], minutes: l.minutes - (before[id]?.minutes ?? 0), apps: l.apps - (before[id]?.apps ?? 0) })).filter((x) => x.apps);
  return { next, gained };
}

/** A career whose academy holds exactly these: that many keepers and outfield players, taken from anywhere young. */
function academyOf(keepers: number, outfield: number): GameState {
  const s = createCareer(1);
  for (const p of members(s, s.userClub, 'academy')) { p.clubId = null; p.squad = 'free'; }
  const spare = Object.values(s.people).filter((p) => p.squad === 'pool' || p.squad === 'free' || (p.squad === 'academy' && p.clubId !== s.userClub));
  for (const [list, n] of [[spare.filter((p) => p.role === 'GK'), keepers], [spare.filter((p) => p.role !== 'GK'), outfield]] as const) {
    expect(list.length).toBeGreaterThanOrEqual(n);
    for (const p of list.slice(0, n)) { p.clubId = s.userClub; p.squad = 'academy'; p.injuredUntil = 0; }
  }
  return s;
}

test.each([[1, 11], [3, 9], [0, 12], [0, 5], [2, 10], [1, 0]])('an academy with %i keepers and %i others plays exactly its minutes', (keepers, outfield) => {
  let s = academyOf(keepers, outfield);
  const played = new Set<string>();
  for (let round = 0; round < 3; round++) {
    const { next, gained } = academyRound(s);
    s = parseSave(serialize(next));
    const goalMinutes = gained.filter((x) => x.p.role === 'GK').reduce((t, x) => t + x.minutes, 0);
    const outMinutes = gained.filter((x) => x.p.role !== 'GK').reduce((t, x) => t + x.minutes, 0);
    // One goal for ninety minutes and ten outfield places; guests make up what the squad cannot.
    expect(goalMinutes).toBe(keepers ? 90 : 0);
    expect(outMinutes).toBe(Math.min(outfield, 10) * 90);
    for (const x of gained) { expect(x.apps).toBe(1); played.add(x.p.id); }
  }
  // Everyone gets on within three matches, reserve keepers included.
  expect(played.size).toBe(keepers + outfield);
});
