import { FORMATIONS, type Slot } from './rules';
import type { GameState, Person } from './types';
import { familiarity, fullName, roleScore } from './ratings';
import { clamp } from './rng';

export const members = (s: GameState, clubId: string, squad?: 'senior' | 'academy'): Person[] =>
  Object.values(s.people).filter((p) => p.clubId === clubId && (squad ? p.squad === squad : true));

export const available = (s: GameState, clubId: string): Person[] =>
  members(s, clubId, 'senior').filter((p) => p.injuredUntil <= s.day);

export const confidenceAdj = (p: Person): number => clamp((p.confidence - 50) / 30, -1, 1);

export function slotScore(p: Person, slot: Slot, fitness = p.fitness): number {
  return roleScore(p.skills, slot.role) - familiarity(p, slot.role) - 0.08 * Math.max(0, 90 - fitness) + confidenceAdj(p);
}

/** Players owed a start in the club's next fixture. */
export function promised(s: GameState, clubId: string): string[] {
  return s.promises.filter((x) => x.clubId === clubId && x.status === 'open').map((x) => x.personId);
}

export function autoLineup(s: GameState, clubId: string, pool = available(s, clubId)): (string | null)[] {
  const slots = FORMATIONS[s.clubs[clubId].formation];
  const xi: (string | null)[] = slots.map(() => null);
  const used = new Set<string>();
  // Staff honour a promise of minutes too, while it is still short.
  const owed = new Set([...promised(s, clubId), ...(s.pledges ?? []).filter((x) => x.clubId === clubId && x.kind === 'minutes' && x.status === 'open').map((x) => x.personId)]);
  const pairs: { i: number; p: Person; v: number }[] = [];
  slots.forEach((slot, i) => {
    for (const p of pool) {
      if ((slot.role === 'GK') !== (p.role === 'GK')) continue;
      // Small fatigue cost rotates tired legs; a promise outranks form.
      pairs.push({ i, p, v: slotScore(p, slot) - 0.05 * (100 - p.fitness) + (owed.has(p.id) ? 100 - familiarity(p, slot.role) * 2 : 0) });
    }
  });
  pairs.sort((a, b) => b.v - a.v || a.p.id.localeCompare(b.p.id) || a.i - b.i);
  for (const { i, p } of pairs) {
    if (xi[i] === null && !used.has(p.id)) { xi[i] = p.id; used.add(p.id); }
  }
  return xi;
}

export function lineupProblems(s: GameState, clubId: string, xi: (string | null)[]): string[] {
  const slots = FORMATIONS[s.clubs[clubId].formation];
  const out: string[] = [];
  const seen = new Set<string>();
  slots.forEach((slot, i) => {
    const id = xi[i];
    const p = id ? s.people[id] : null;
    if (!p) { out.push(`No player at ${slot.label}`); return; }
    if (seen.has(p.id)) out.push(`${fullName(p)} is picked twice`);
    seen.add(p.id);
    if (p.clubId !== clubId || p.squad !== 'senior') out.push(`${fullName(p)} is no longer in the senior squad`);
    else if (p.injuredUntil > s.day) out.push(`${fullName(p)} is injured`);
    if ((slot.role === 'GK') !== (p.role === 'GK')) out.push(slot.role === 'GK' ? `${fullName(p)} is not a goalkeeper` : `${fullName(p)} can only play in goal`);
  });
  return out;
}
