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

/** A pick or purchase counts for a training interval only if it was made by the day the interval began. */
export const counts = (s: GameState, madeOn: number, since: number): boolean => madeOn <= since || madeOn <= s.season * YEAR;

/** The match after which this place is first trained, or null if too little of the season is left. */
export function firstTraining(s: GameState, place: CoachingPlace): number | null {
  const bought = project(s, place.clubId, 'coaching')!.day;
  const days = [...new Set(s.fixtures.filter((f) => f.season === s.season).map((f) => f.day))].sort((a, b) => a - b);
  // An injured player's place waits for the first period they are fit for part of.
  const fitFrom = s.people[place.personId].injuredUntil;
  const found = days.find((day, i) => day >= s.day && day > fitFrom && s.fixtures.some((f) => f.day === day && !f.result)
    && counts(s, Math.max(place.from, bought), i ? days[i - 1] : s.season * YEAR));
  return found ?? null;
}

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
    s.coaching.push({ clubId, season: s.season, personId: p.id, bonus: 0, started: false, from: s.day });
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
  const before = placesOf(s, me);
  keepOnly(s, []);
  // In the order chosen; a name that was already there keeps the day it was made.
  for (const personId of chosen) {
    (s.coaching ??= []).push(before.find((x) => x.personId === personId && !x.started) ?? { clubId: me, season: s.season, personId, bonus: 0, started: false, from: s.day });
  }
  s.delegation.coaching = false;
  return null;
}

/** Remove your unstarted picks that are not wanted. The rest keep the day they were made. */
function keepOnly(s: GameState, wanted: string[]): void {
  s.coaching = (s.coaching ?? []).filter((x) => x.clubId !== s.userClub || x.season !== s.season || x.started || wanted.includes(x.personId));
}

/** Hand the choice back: the staff's own picks replace yours, and a player they agree on keeps their start. */
export function handToStaff(s: GameState): void {
  if (!hasPlaces(s, s.userClub)) return;
  const started = new Set(placesOf(s, s.userClub).filter((x) => x.started).map((x) => x.personId));
  keepOnly(s, candidates(s, s.userClub).filter((p) => !started.has(p.id)).slice(0, COACHING.places - started.size).map((p) => p.id));
  fillPlaces(s, s.userClub);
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
