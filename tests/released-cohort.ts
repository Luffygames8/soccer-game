// Who was let go and what became of him, read from the game's own record of moves. A man let go and signed again in
// the same summer leaves no trace in any state between two turns, so nothing here looks at who is without a club.
import { YEAR } from '../src/sim/rules';
import type { Person, Transfer } from '../src/sim/types';

export interface Release { personId: string; day: number; from: string; /** His first season afterwards: the one under way, or the next if that one is over. */ first: number; signed: { day: number; to: string; season: number; sameTurn: boolean } | null }

/** Every release in the order it happened, each answered by that man's next move to a club, if he made one. */
export function releases(moves: Transfer[]): Release[] {
  const out: Release[] = [], open = new Map<string, Release>();
  for (const t of moves) {
    if (t.from && !t.to) {
      const last = t.day % YEAR === YEAR - 1;
      const r: Release = { personId: t.personId, day: t.day, from: t.from, first: Math.floor(t.day / YEAR) + (last ? 1 : 0), signed: null };
      out.push(r); open.set(t.personId, r);
    } else if (t.to) {
      const r = open.get(t.personId);
      if (r) { r.signed = { day: t.day, to: t.to, season: Math.floor((t.day + 1) / YEAR), sameTurn: t.day - r.day <= 1 }; open.delete(t.personId); }
    }
  }
  return out;
}

/**
 * Academy matches in the season being played out and the two before it: what makes a man a graduate in the tables. A
 * club's evidence reaches one season further back (`academyRecord` in evidence.ts), because it must still cover three
 * whole seasons once the next has begun. The two are counted apart.
 */
export const academyMatches = (p: Person, season: number): number => (p.youth ?? []).filter((l) => l.season > season - 3).reduce((a, l) => a + l.apps, 0);

/** Seasons each man is followed for, his first included: the two he may spend without a club, and one more. */
export const WINDOW = 3;
export interface After { complete: boolean; within: boolean; total: number; /** Most in any one season: 450 and 450 is not 900. */ best: number; seasons: number[] }

/**
 * League minutes and a new club inside the same number of seasons for everyone. `finished` counts the seasons played out.
 * `until` is when he was next let go, after which minutes belong to that release and not to this one.
 */
export function after(r: Release, p: Person, finished: number, until = Infinity): After {
  const end = r.first + WINDOW, mins = Array.from({ length: WINDOW }, (_, i) => p.seasons
    .filter((l) => l.season === r.first + i && r.signed && l.season >= r.signed.season && l.season < until).reduce((t, l) => t + l.minutes, 0));
  return { complete: end <= finished, within: !!r.signed && r.signed.season < end, total: mins.reduce((a, b) => a + b, 0), best: Math.max(...mins), seasons: mins };
}
