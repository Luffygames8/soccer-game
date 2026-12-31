import { members } from '../src/sim/squad';
import { age, ovr } from '../src/sim/ratings';
import type { GameState, Person } from '../src/sim/types';

/** One keeper better than the prospect today, as the club can see him. `until` counts seasons left after this summer. */
export interface Rival { id: string; gap: number; age: number; until: number }

/** The club's permanent keepers who are better than him and are staying, best first. */
export function rivals(s: GameState, club: string, p: Person): Rival[] {
  const leaving = new Set(s.bids.filter((b) => b.status === 'agreed' && b.seller === club).map((b) => b.personId));
  return members(s, club, 'senior').filter((x) => x.role === 'GK' && x.id !== p.id && !x.temporary && !leaving.has(x.id) && ovr(x) >= ovr(p))
    .sort((a, b) => ovr(b) - ovr(a) || a.id.localeCompare(b.id))
    .map((x) => ({ id: x.id, gap: ovr(x) - ovr(p), age: age(x, s.day), until: x.contract!.until - s.season }));
}

/**
 * The promotion trial's rule (issue #1, 8245109956). It is asked only of a computer club's 19-year-old keeper who has
 * passed every test the game sets, and who would be third choice or lower behind two fit permanent keepers. Any other
 * prospect, and any club without that cover, is judged exactly as in the game.
 *
 * He has a route to minutes if every better keeper could be out of his way within about five seasons:
 * - he can catch him: the gap is within CATCH_UP, the usual growth of a promoted keeper over five seasons;
 * - or the better keeper's contract ends next summer and the gap is within SUCCEED, what the best tenth grow by;
 * - or the better keeper is VETERAN or older, so past his best and near retiring before those seasons are out.
 * An EXCEPTIONAL prospect is always promoted. Only what the club can see of its own player is used, never his ceiling.
 *
 * The four numbers were fixed on seeds 11-18, before the trial was run on seeds 1-8. One without a route leaves as any
 * other graduate who is not promoted does in the game: a free agent whom any club, or the manager, may sign.
 */
export const CATCH_UP = 6, SUCCEED = 8, VETERAN = 32, EXCEPTIONAL = 69;

export const inTheWay = (r: Rival): boolean => r.age < VETERAN && r.gap > (r.until <= 1 ? SUCCEED : CATCH_UP);

export function noRoute(s: GameState, club: string, p: Person): boolean {
  if (p.role !== 'GK' || club === s.userClub || ovr(p) >= EXCEPTIONAL) return false;
  const ahead = rivals(s, club, p);
  if (ahead.filter((r) => s.people[r.id].injuredUntil <= s.day).length < 2) return false;
  return ahead.some(inTheWay);
}
