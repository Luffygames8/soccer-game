import { FAMILIES, FAMILY_SKILLS, ROLE_WEIGHTS, YEAR, type Family, type Role, RETRAIN } from './rules';
import type { Person } from './types';
import { mean } from './rng';

export const familyMean = (skills: number[], f: Family): number => mean(FAMILY_SKILLS[f].map((i) => skills[i]));

export function roleScore(skills: number[], role: Role): number {
  let s = 0;
  for (const f of FAMILIES) if (ROLE_WEIGHTS[role][f]) s += familyMean(skills, f) * ROLE_WEIGHTS[role][f];
  return s / 100;
}

export const ovr = (p: Person): number => Math.max(...[p.role].map((r) => roleScore(p.skills, r)));

export function familiarity(p: Person, role: Role): number {
  if ((p.role === 'GK') !== (role === 'GK')) return 40; // no emergency keepers by toggling position
  // Learning another position unsettles their own a little: the plan is not free, even for someone past growing.
  if (p.role === role) return p.retrain ? RETRAIN.penalty : 0;
  return p.secondary.includes(role) ? 3 : 9;
}

export const age = (p: Person, day: number): number => Math.floor((day - p.born) / YEAR);
export const fullName = (p: Person): string => `${p.first} ${p.last}`;
