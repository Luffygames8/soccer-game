// What a manager may learn about someone else's player: nothing from hidden ability before scouting, and
// only the saved report and public facts after it.
import { expect, test } from 'vitest';
import { createCareer } from './helpers';
import { publicSignError, sellerFloor, wageDemand } from '../src/sim/market';
import { moneyEstimate } from '../src/ui/view';
import { discover } from '../src/sim/scout';
import { advanceTo } from '../src/sim/season';
import type { GameState, Person } from '../src/sim/types';

const rated = (p: Person, v: number) => { p.skills = p.skills.map(() => v); p.ceiling = Math.max(p.ceiling, v); };
/** Two copies of one world in which only this player's hidden skills differ. */
function pair(pick: (s: GameState) => Person, day = 0): [GameState, GameState, string] {
  const a = createCareer(1);
  if (day) advanceTo(a, day);
  const id = pick(a).id;
  const b = structuredClone(a);
  rated(a.people[id], 60);
  rated(b.people[id], 75);
  return [a, b, id];
}
const rival = (s: GameState) => Object.values(s.people).find((p) => p.squad === 'senior' && p.clubId !== s.userClub)!;
const trialist = (s: GameState) => Object.values(s.people).find((p) => p.squad === 'pool')!;

test('before scouting there is no estimate, though the true terms differ', () => {
  for (const pick of [rival, trialist]) {
    const [a, b, id] = pair(pick);
    expect(wageDemand(a, a.people[id])).not.toBe(wageDemand(b, b.people[id]));
    if (pick === rival) expect(sellerFloor(a, a.people[id])).not.toBe(sellerFloor(b, b.people[id]));
    expect(moneyEstimate(a, a.people[id])).toBeNull();
    expect(moneyEstimate(b, b.people[id])).toBeNull();
  }
});

test('whether a signing is ruled out never depends on the wage asked, in or out of a window', () => {
  for (const day of [0, 60]) {
    const [a, b, id] = pair(trialist, day);
    for (const s of [a, b]) s.clubs[s.userClub].cash = 30_000_000;
    for (const to of ['senior', 'academy'] as const) {
      expect(publicSignError(a, a.userClub, a.people[id], to)).toBe(publicSignError(b, b.userClub, b.people[id], to));
    }
  }
});

test('a fee that cannot be funded until the window is refused before terms are asked', () => {
  const [a, , id] = pair(trialist, 60);
  a.people[id].cost = 100_000;
  a.clubs[a.userClub].cash = 100_000;
  expect(publicSignError(a, a.userClub, a.people[id], 'senior')).not.toBeNull();
});

test('after scouting the ranges come from the report, not from the skills behind it', () => {
  const [a, , id] = pair(rival);
  discover(a, id, a.scouts[0].id);
  a.people[id].skills = a.people[id].skills.map(() => 60);
  const d = a.dossiers[id];
  d.estimate = { current: 66, low: 60, high: 72, potLow: 62, potHigh: 80 };
  const first = moneyEstimate(a, a.people[id])!;
  rated(a.people[id], 90);
  expect(moneyEstimate(a, a.people[id])).toEqual(first);
  expect(first.price[0]).toBeLessThan(first.price[1]);
});
