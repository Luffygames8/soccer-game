/**
 * Individual academy coaching (rules 3): a club with the coaching project names two prospects a
 * season, and their earned training growth counts for a little more. No instant points, no higher
 * ceiling, nothing for seniors.
 */
import { COACHING, PROJECTS, YEAR } from './rules';
import type { CoachingPlace, GameState, Person } from './types';
import { age, ovr } from './ratings';
import { members } from './squad';
import { ownPotential } from './scout';
import { buyProject, project, projectQuote } from './projects';

/** Whether this club has places to give at all. */
export const hasPlaces = (s: GameState, clubId: string): boolean => s.rules >= 3 && !!project(s, clubId, 'coaching');
export const coachingDelegated = (s: GameState): boolean => s.delegation.coaching !== false;
export const placesOf = (s: GameState, clubId: string, season = s.season): CoachingPlace[] =>
  (s.coaching ?? []).filter((x) => x.clubId === clubId && x.season === season);
/** Extra ability a player has already had from coaching this season, at any club. */
export const coached = (s: GameState, personId: string, season = s.season): number =>
  (s.coaching ?? []).filter((x) => x.personId === personId && x.season === season).reduce((t, x) => t + x.bonus, 0);

/** Age counts as it stood when the season opened, so a birthday never takes away a place already shown. */
export const eligible = (s: GameState, clubId: string, p: Person | undefined): boolean =>
  !!p && p.clubId === clubId && p.squad === 'academy' && age(p, s.season * YEAR) <= COACHING.maxAge;

/** What staff can see: how far a prospect might still go, on the club's own uncertain view. */
export const headroom = (s: GameState, p: Person): number => ownPotential(s, p)[1] - Math.round(ovr(p));

/** Staff order: fit first, then most to gain on what they can see, then youth. */
export const candidates = (s: GameState, clubId: string): Person[] =>
  members(s, clubId, 'academy').filter((p) => eligible(s, clubId, p))
    .sort((a, b) => +(a.injuredUntil > s.day) - +(b.injuredUntil > s.day) || headroom(s, b) - headroom(s, a) || b.born - a.born || a.id.localeCompare(b.id));

/** Drop choices that can no longer train, and let staff fill what is empty. A started place is never touched. */
export function fillPlaces(s: GameState, clubId: string): void {
  if (!hasPlaces(s, clubId)) return;
  s.coaching = (s.coaching ?? []).filter((x) => x.clubId !== clubId || x.started || (x.season === s.season && eligible(s, clubId, s.people[x.personId])));
  if (clubId === s.userClub && !coachingDelegated(s)) return;
  const held = new Set(placesOf(s, clubId).map((x) => x.personId));
  for (const p of candidates(s, clubId)) {
    if (held.size >= COACHING.places) break;
    if (held.has(p.id)) continue;
    held.add(p.id);
    s.coaching.push({ clubId, season: s.season, personId: p.id, bonus: 0, started: false });
  }
}

/** The manager's own choice for the places not yet in use. Choosing takes it over from the staff. */
export function setPlaces(s: GameState, personIds: string[]): string | null {
  const me = s.userClub;
  if (!hasPlaces(s, me)) return 'No individual coaching places yet';
  const started = placesOf(s, me).filter((x) => x.started);
  const chosen = [...new Set(personIds)].filter((id) => !started.some((x) => x.personId === id));
  if (chosen.length > COACHING.places - started.length) return 'A place is fixed once training begins';
  if (!chosen.every((id) => eligible(s, me, s.people[id]))) return 'Only your own academy players up to 18 can have a place';
  s.coaching = (s.coaching ?? []).filter((x) => x.clubId !== me || x.season !== s.season || x.started);
  for (const personId of chosen) s.coaching.push({ clubId: me, season: s.season, personId, bonus: 0, started: false });
  s.delegation.coaching = false;
  return null;
}

/** Why a computer-run club would not build, or null. It weighs its own youth record and policy, not chance. */
export function aiCoachingError(s: GameState, clubId: string): string | null {
  const quote = projectQuote(s, clubId, 'coaching');
  if (quote.error) return quote.error;
  if (candidates(s, clubId).filter((p) => headroom(s, p) >= COACHING.worthwhile).length < COACHING.places) return 'Too few prospects worth it';
  const promotes = s.milestones.some((m) => m.clubId === clubId && m.type === 'professional' && m.day >= s.day - 2 * 364);
  if (!promotes) return 'The academy is not feeding the first team';
  return quote.remaining < PROJECTS.coaching.price * COACHING.cushion[s.clubs[clubId].policy] ? 'Too little left over for this club' : null;
}

export function aiCoaching(s: GameState, clubId: string): void {
  if (s.rules >= 3 && !aiCoachingError(s, clubId)) buyProject(s, clubId, 'coaching');
}
