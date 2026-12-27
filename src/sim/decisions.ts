import type { GameState } from './types';
import { dayOfSeason } from './money';
import { members } from './squad';

export interface Pending { kind: 'offer' | 'interview'; id: string; deadline: number }

/**
 * Choices that are the manager's and lapse if time passes their deadline.
 * Derived from the career, so a pause survives reload without storing anything.
 */
export function pendingDecisions(s: GameState): Pending[] {
  const offers: Pending[] = s.delegation.offers ? [] : s.bids
    .filter((b) => b.status === 'open' && b.seller === s.userClub)
    .map((b) => ({ kind: 'offer', id: b.id, deadline: b.deadline }));
  const interviews: Pending[] = s.delegation.interviews ? [] : s.stories
    .filter((x) => x.decision && !x.decision.chosen)
    .map((x) => ({ kind: 'interview', id: x.id, deadline: x.decision!.deadline }));
  return [...offers, ...interviews].sort((a, b) => a.deadline - b.deadline || a.id.localeCompare(b.id));
}

/** Decisions that would lapse before the calendar reaches `day`. */
export const blocking = (s: GameState, day: number): Pending[] => pendingDecisions(s).filter((d) => d.deadline < day);

/** Players who will walk at season end unless the manager, who kept renewals, acts first. */
export function expiringContracts(s: GameState) {
  if (s.delegation.contracts || dayOfSeason(s) < 168) return [];
  return members(s, s.userClub, 'senior').filter((p) => !p.temporary && p.contract!.until <= s.season
    && !s.bids.some((b) => b.status === 'agreed' && b.personId === p.id));
}
