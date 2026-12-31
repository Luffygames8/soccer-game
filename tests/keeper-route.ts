import { members } from '../src/sim/squad';
import { age, ovr } from '../src/sim/ratings';
import type { GameState, Person } from '../src/sim/types';

/** One keeper better than him today, as the club can see. `until` counts seasons left after this summer. */
export interface Rival { id: string; gap: number; age: number; until: number; fit: boolean }

/** The club's permanent keepers who are strictly better than him and are staying, best first, injured ones marked. `turned`: the new season has begun. */
export function rivals(s: GameState, club: string, p: Person, turned = false): Rival[] {
  const leaving = new Set(s.bids.filter((b) => b.status === 'agreed' && b.seller === club).map((b) => b.personId));
  return members(s, club, 'senior').filter((x) => x.role === 'GK' && x.id !== p.id && !x.temporary && !leaving.has(x.id) && ovr(x) > ovr(p))
    .sort((a, b) => ovr(b) - ovr(a) || a.id.localeCompare(b.id))
    .map((x) => ({ id: x.id, gap: ovr(x) - ovr(p), age: age(x, s.day), until: x.contract!.until - s.season + (turned ? 1 : 0), fit: x.injuredUntil <= s.day }));
}

/**
 * The promotion trial's rule (issue #1, 8245109956). It is asked only of a computer club's 19-year-old keeper who has
 * passed every test the game sets, and who would be third choice or lower behind two strictly better, fit, permanent keepers. Any other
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
  // Only a fit rival counts, both as cover and as a man in his way.
  const ahead = rivals(s, club, p).filter((r) => r.fit);
  return ahead.length >= 2 && ahead.some(inTheWay);
}

/**
 * The rule as first run (0b98aa6), kept only to count what the review of it changed (issue #1, 8256400202): a keeper of
 * equal ability counted as better, and an injured one could stand in the way though he did not count as cover.
 */
export function noRouteAtFirst(s: GameState, club: string, p: Person): boolean {
  if (p.role !== 'GK' || club === s.userClub || ovr(p) >= EXCEPTIONAL) return false;
  const level = members(s, club, 'senior').filter((x) => x.role === 'GK' && x.id !== p.id && !x.temporary && ovr(x) === ovr(p)
    && !s.bids.some((b) => b.status === 'agreed' && b.seller === club && b.personId === x.id));
  const ahead = [...rivals(s, club, p), ...level.map((x) => ({ id: x.id, gap: 0, age: age(x, s.day), until: x.contract!.until - s.season, fit: x.injuredUntil <= s.day }))];
  return ahead.filter((r) => r.fit).length >= 2 && ahead.some(inTheWay);
}

/**
 * The renewal trial's rule (issue #1, 8256401827). It is asked only where a computer club would renew a keeper by choice:
 * his contract is up, he passes the game's own tests, and the club has cover without him. His contract lapses if he would
 * be third choice or lower and has no way to be even the second: two or more better, fit, permanent keepers are in his
 * way. A way to backup minutes is enough. The numbers are the promotion trial's, unchanged and still only assumptions.
 *
 * Only a keeper of YOUNG or under still grows enough to catch one ahead. One who is not at least YOUNGER years younger
 * than a VETERAN gains nothing by waiting for him. A keeper of YOUNG or under rated EXCEPTIONAL or more always stays.
 * One who leaves is a free agent, as any player the game does not renew.
 */
export const YOUNG = 23, YOUNGER = 3;

export function lapses(s: GameState, club: string, p: Person, turned = false): boolean {
  if (p.role !== 'GK' || p.temporary || club === s.userClub) return false;
  const years = age(p, s.day);
  if (years <= YOUNG && ovr(p) >= EXCEPTIONAL) return false;
  const blocks = (r: Rival) => !(r.age >= VETERAN && r.age - years >= YOUNGER) && !(years <= YOUNG && r.gap <= (r.until <= 1 ? SUCCEED : CATCH_UP));
  return rivals(s, club, p, turned).filter((r) => r.fit && blocks(r)).length >= 2;
}
