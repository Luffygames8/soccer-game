// The only route from career state to what a screen may show about a player's ability.
import type { GameState, Person } from '../sim/types';
import { age, fullName, ovr } from '../sim/ratings';
import { ownPotential, widths } from '../sim/scout';
import { publicView } from '../sim/evidence';
import { dayOfSeason } from '../sim/money';
import { MOVE_PREMIUM, priceAt, wageAt } from '../sim/market';
import { YEAR } from '../sim/rules';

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

/**
 * Price and wage guesses for someone else's player, from the saved scouting report and public facts only.
 * A thinner report gives a wider range. Null until there is a report.
 */
export function moneyEstimate(s: GameState, p: Person): { price: [number, number]; wage: [number, number] } | null {
  const e = s.dossiers[p.id]?.estimate;
  if (!e) return null;
  const range = (at: (ability: number) => number, step: number): [number, number] =>
    [Math.floor(at(e.low) / step) * step, Math.ceil(at(e.high) / step) * step];
  // Leaving a club costs more than joining one, and the suggestion has to say so.
  const premium = p.clubId ? MOVE_PREMIUM : 1;
  return { price: range((x) => priceAt(s, p, x), 100_000 * 100), wage: range((x) => wageAt(s, p, x) * premium, 100 * 100) };
}

/**
 * A scouted senior set beside what anyone can see of them: league minutes, marks, age and level. `edge` says whether
 * your report puts them above or below that whole range. Null without a report or a senior record to compare it with.
 */
export function marketView(s: GameState, p: Person): { low: number; high: number; mine: [number, number]; edge: -1 | 0 | 1; price: [number, number] | null } | null {
  const e = s.dossiers[p.id]?.estimate;
  if (!e || !s.dossiers[p.id].observations.some((o) => !o.source.startsWith('first:')) || p.clubId === s.userClub || p.squad !== 'senior' || !p.seasons.some((l) => l.season >= s.season - 2 && l.apps > 0)) return null;
  const v = publicView(s, p);
  const low = Math.max(1, Math.round(v.level - v.spread)), high = Math.min(99, Math.round(v.level + v.spread));
  const step = 100_000 * 100;
  const price: [number, number] | null = p.contract ? [Math.floor(priceAt(s, p, low) / step) * step, Math.ceil(priceAt(s, p, high) / step) * step] : null;
  return { low, high, mine: [e.low, e.high], edge: e.current > high ? 1 : e.current < low ? -1 : 0, price };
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

/**
 * Everyone who was at a club this season and is not now, once each. Season lines outlast a move; the transfer
 * record finds those who left before playing.
 */
export function leftThisSeason(s: GameState, clubId: string): Person[] {
  const departed = new Set(s.transfers.filter((t) => t.from === clubId && t.day >= s.season * YEAR).map((t) => t.personId));
  return Object.values(s.people).filter((p) => p.clubId !== clubId
    && (departed.has(p.id) || p.seasons.some((l) => l.season === s.season && l.clubId === clubId)));
}
