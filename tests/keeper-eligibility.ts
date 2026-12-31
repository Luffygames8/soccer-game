// Would a computer club take this academy player at the rollover, and if not, why? The same test `rollover` in
// src/sim/season.ts applies, taken apart so it can be asked again of a copy without the spare keepers.
// tests/keeper-trace.longrun.ts checks it against what the game really did for every player judged.
import { gapPlaces } from '../src/sim/planning';
import { fundingError, spendable } from '../src/sim/money';
import { needsCover, promoteError, seniorPlaces, wageDemand, roundWage } from '../src/sim/market';
import { lineCounts } from '../src/sim/generate';
import { members } from '../src/sim/squad';
import { ovr } from '../src/sim/ratings';
import { COVERAGE, ROLE_LINE, SENIOR_MAX } from '../src/sim/rules';
import type { GameState, Person } from '../src/sim/types';

/** threshold: below the bar. capacity: squad full, or the place is held. wages: the weekly cap. funding: agreed deals need the money. */
export type Refusal = 'threshold' | 'capacity' | 'wages' | 'funding';

/** Seniors a stretched club has set aside undecided. The rollover handles one club at a time, so they are that club's. */
const setAside = (s: GameState): Person[] => Object.values(s.people).filter((p) => p.squad === 'senior' && !p.clubId);

/** Every reason that stands in the way, not only the first. None means promoted. */
export function refusals(s: GameState, p: Person, nudge: number, bar: number): Refusal[] {
  const c = p.clubId!, out: Refusal[] = [];
  if (ovr(p) + nudge < bar) out.push('threshold');
  const aside = setAside(s);
  const after = [...members(s, c, 'senior').filter((x) => !s.bids.some((b) => b.status === 'agreed' && b.personId === x.id)), p];
  const better = aside.filter((x) => ovr(x) > ovr(p)), line = ROLE_LINE[p.role];
  const keep = lineCounts([...after.slice(0, -1), ...better])[line] < COVERAGE[line] ? gapPlaces(after) : better.length + gapPlaces([...after, ...better]);
  if (seniorPlaces(s, c) + 1 + keep > SENIOR_MAX) out.push('capacity');
  const wage = roundWage(wageDemand(s, p));
  if (spendable(s, c, wage).wageRoom < 0) out.push('wages');
  if (!needsCover(s, c, p) && fundingError(s, c, wage)) out.push('funding');
  // The game's own refusal must be among them, whatever else is.
  if (promoteError(s, p) && !out.some((x) => x !== 'threshold')) throw new Error(`unexplained refusal: ${promoteError(s, p)}`);
  return out;
}

/** The club's permanent keepers from the third best down, those set aside included. */
export function spareKeepers(s: GameState, club: string): Person[] {
  return [...members(s, club, 'senior').filter((p) => !p.temporary), ...setAside(s)].filter((p) => p.role === 'GK')
    .sort((a, b) => ovr(b) - ovr(a) || a.id.localeCompare(b.id)).slice(2);
}

/**
 * The same world with those keepers gone, and their places and wages with them. `also` are players of this rollover
 * already found to have been turned away: they take their places first. The original is not touched.
 */
export function withoutSpares(s: GameState, club: string, also: string[] = []): GameState {
  const people = { ...s.people };
  for (const p of spareKeepers(s, club)) people[p.id] = { ...p, clubId: null, squad: 'free', contract: null };
  for (const id of also) people[id] = { ...s.people[id], clubId: club, squad: 'senior', contract: { wage: roundWage(wageDemand(s, { ...s.people[id], clubId: club, squad: 'academy' })), until: s.season + 2 } };
  return { ...s, people };
}

/**
 * `before` is why he was refused; `after` is what would still stand in his way without the spare keepers, and `together`
 * the same once the others turned away before him have come in too.
 */
export const replay = (s: GameState, p: Person, nudge: number, bar: number, barWithout: number, also: string[] = []): { before: Refusal[]; after: Refusal[]; together: Refusal[] } =>
  ({ before: refusals(s, p, nudge, bar), after: refusals(withoutSpares(s, p.clubId!), p, nudge, barWithout),
    together: refusals(withoutSpares(s, p.clubId!, also), p, nudge, barWithout) });
