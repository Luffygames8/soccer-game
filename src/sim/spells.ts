/**
 * Dynamic development (rules 6). Each half season a young player may break through or stall, more often
 * with the habits, ambition and playing time that suit it. The draw is made once and kept, so nothing done
 * later rerolls it. It changes how fast a player grows, never how far: the ceiling still applies.
 */
import { SPELL, YEAR, ROUND_DAYS } from './rules';
import type { GameState, Person } from './types';
import { Rng, clamp } from './rng';
import { age, fullName, ovr } from './ratings';
import { addMilestone } from './milestones';

export const dynamic = (s: GameState): boolean => s.rules >= 6;

/** How much a player wants to get on. Fixed for life, never shown, and it moves no other draw. */
export const ambitionOf = (seed: number, personId: string): number => new Rng(seed, 'ambition', personId).int(10, 90);

/** Some players bloom a year before or after their curve suggests. */
export const timingShift = (seed: number, personId: string): number => new Rng(seed, 'peak', personId).int(-1, 1);

export function spellOdds(q: number, professionalism: number, ambition: number, frustration: number): { up: number; down: number } {
  const prof = professionalism / 100 - 0.5;
  return {
    up: clamp(SPELL.up + 0.1 * (q - 0.5) + 0.08 * prof + 0.04 * (ambition / 100 - 0.5), 0.02, 0.16),
    down: clamp(SPELL.down - 0.1 * (q - 0.5) - 0.08 * prof + 0.06 * (frustration / 100), 0.03, 0.22),
  };
}

export const spellRate = (p: Person): number => (!p.spell ? 1 : p.spell.k > 0 ? SPELL.fast : SPELL.slow);

/** The user hears of a breakthrough only once it has happened and shows in the player's ability. */
function announce(s: GameState, p: Person): void {
  const spell = p.spell!;
  if (spell.k < 0 || p.clubId !== s.userClub || ovr(p) - spell.start / 10 < SPELL.visible) return;
  if (!addMilestone(s, p.id, s.userClub, 'breakthrough', 'Broke through: a spell of rapid improvement', `breakthrough:${p.id}:${spell.season}:${spell.half}`)) return;
  s.inbox.push({ id: `in-break-${p.id}-${spell.season}-${spell.half}`, day: s.day, rank: 2, link: `player:${p.id}`, title: `${fullName(p)} has come on in leaps`, body: 'The staff say the last few months have been a breakthrough.' });
}

/** At the first and eighth rounds, settle the last spell and draw the next. */
export function startSpell(s: GameState, p: Person, q: number): void {
  const round = ROUND_DAYS.indexOf(s.day - s.season * YEAR);
  if (round !== 0 && round !== 7) return;
  const half = round === 0 ? 0 : 1;
  if (p.spell) {
    if (p.spell.season === s.season && p.spell.half === half) return;
    announce(s, p);
    delete p.spell;
  }
  const years = age(p, s.day) - (p.role === 'GK' ? 2 : 0);
  if (years > SPELL.stallAge) return;
  const odds = spellOdds(q, p.traits.professionalism, ambitionOf(s.seed, p.id), p.frustration);
  const u = new Rng(s.seed, 'spell', p.id, s.season, half).next();
  const k = u < odds.up && years <= SPELL.breakAge ? 1 : u > 1 - odds.down ? -1 : 0;
  if (k) p.spell = { k, season: s.season, half, start: Math.round(ovr(p) * 10) };
}

/**
 * A long lay-off costs a little pace and strength, less for the resilient. It can be trained back, since the
 * ceiling is unchanged.
 */
export function setback(s: GameState, p: Person, days: number, skills: number[]): void {
  if (!dynamic(s) || days < SPELL.longInjury) return;
  const loss = 0.5 + (1 - p.traits.resilience / 100);
  for (const i of skills) p.skills[i] = Math.max(1, p.skills[i] - loss);
  if (p.clubId !== s.userClub) return;
  s.inbox.push({ id: `in-setback-${p.id}-${s.day}`, day: s.day, rank: 2, link: `player:${p.id}`, title: `${fullName(p)} faces a long lay-off`, body: 'An injury this long usually costs some pace and strength. Training can win it back.' });
}

/** At season's end, a plain note on the manager's youngsters who barely moved, whatever the reason. */
export function quietSeasons(s: GameState): void {
  if (!dynamic(s)) return;
  const quiet = Object.values(s.people).filter((p) => {
    const row = p.growthLog?.at(-1);
    return p.clubId === s.userClub && row?.[0] === s.season && age(p, s.day) <= 21 && row[2] - row[1] < SPELL.quiet * 10;
  });
  if (!quiet.length) return;
  const names = quiet.slice(0, 3).map(fullName).join(', ') + (quiet.length > 3 ? ` and ${quiet.length - 3} more` : '');
  s.inbox.push({ id: `in-quiet-${s.season}`, day: s.day, rank: 3, link: 'academy', title: 'Little visible progress', body: `${names}: not much to show this season.` });
}
