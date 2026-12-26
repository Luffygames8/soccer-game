// The only route from career state to what a screen may show about a player's ability.
import type { GameState, Person } from '../sim/types';
import { age, fullName, ovr } from '../sim/ratings';
import { ownPotential, widths } from '../sim/scout';
import { dayOfSeason } from '../sim/money';

export interface Ability {
  own: boolean;
  current: number | null; currentLabel: string; potentialLabel: string; knowledge: number | null;
  attrs: number[] | null; attrWidth: number;
}

export function ability(s: GameState, p: Person): Ability {
  if (p.clubId === s.userClub) {
    const [lo, hi] = ownPotential(s, p);
    return { own: true, current: Math.round(ovr(p)), currentLabel: String(Math.round(ovr(p))), potentialLabel: `${lo}–${hi}`, knowledge: null, attrs: p.skills.map(Math.round), attrWidth: 0 };
  }
  const d = s.dossiers[p.id];
  if (!d?.estimate) return { own: false, current: null, currentLabel: '—', potentialLabel: '—', knowledge: null, attrs: null, attrWidth: 0 };
  return {
    own: false, current: d.estimate.current, currentLabel: `~${d.estimate.current}`,
    potentialLabel: `${d.estimate.potLow}–${d.estimate.potHigh}`, knowledge: d.knowledge, attrs: d.attrs, attrWidth: widths(d.knowledge).current,
  };
}

export const playerAge = (s: GameState, p: Person) => age(p, s.day);
export const name = fullName;
export const shortName = (p: Person) => `${p.first[0]}. ${p.last}`;

export const seasonLabel = (season: number) => (season >= 0 ? `Season ${season + 1}` : `Earlier ${-season}`);
export const dateLabel = (day: number) => {
  const season = Math.floor(day / 364);
  return season >= 0 ? `S${season + 1} · W${Math.floor((day - season * 364) / 7) + 1}` : `Earlier ${-season}`;
};
export const weekLabel = (s: GameState) => `Season ${s.season + 1} · Week ${Math.floor(dayOfSeason(s) / 7) + 1}`;
export const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
