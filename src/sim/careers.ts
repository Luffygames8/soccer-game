/**
 * Career stories (rules 9): the moments worth remembering, a single timeline per player, and the club's
 * former academy players. Nearly all of it is read from what is already recorded. It carries no sporting
 * or money effect.
 */
import { CAREER } from './rules';
import type { GameState, Person } from './types';
import { age, fullName } from './ratings';
import { addMilestone } from './milestones';

export const storied = (s: GameState): boolean => s.rules >= 9;

const GRADUATION = new Set(['academy', 'professional']);

/** Everyone who came through this club's academy, whether or not they are still here. */
export function graduates(s: GameState, clubId = s.userClub): Person[] {
  const ids = new Set(s.milestones.filter((m) => m.clubId === clubId && (GRADUATION.has(m.type) || (m.type === 'signed' && m.text.endsWith(' academy')))).map((m) => m.personId));
  // Careers from before these moments were written down: trained here and since sold or released.
  // Someone bought in and sold on trained here too, but did not come through: leave them out.
  // Nor did anyone signed straight to the first team, or brought in as emergency cover.
  const bought = new Set([
    ...s.transfers.filter((t) => t.to === clubId && t.fee > 0).map((t) => t.personId),
    ...s.milestones.filter((m) => m.clubId === clubId && m.type === 'signed' && !m.text.endsWith(' academy')).map((m) => m.personId),
    ...s.emergencies.filter((e) => e.clubId === clubId).map((e) => e.personId),
  ]);
  for (const t of s.transfers) {
    const p = s.people[t.personId];
    if (t.from === clubId && !bought.has(p.id) && (p.trainingDays[clubId] ?? 0) > 0 && age(p, t.day) <= 21) ids.add(p.id);
  }
  return [...ids].map((id) => s.people[id]);
}

export const appearances = (p: Person, clubId?: string): number => p.seasons.reduce((t, l) => t + (!clubId || l.clubId === clubId ? l.apps : 0), 0);
export const goalsScored = (p: Person, clubId?: string): number => p.seasons.reduce((t, l) => t + (!clubId || l.clubId === clubId ? l.goals : 0), 0);

export const alumni = (s: GameState): Person[] => graduates(s).filter((p) => p.clubId !== s.userClub)
  .sort((a, b) => appearances(b) - appearances(a) || a.id.localeCompare(b.id));

/** Moments are kept for the manager's own players and those who trained here, so a long career stays small. */
const followed = (s: GameState, p: Person): boolean => p.clubId === s.userClub || (p.trainingDays[s.userClub] ?? 0) > 0;

/** After a match is added to the player's season lines. */
export function matchMoments(s: GameState, p: Person, clubId: string, played: { goals: number }): void {
  if (!storied(s) || !followed(s, p)) return;
  // A career that began before the game did has no known first goal.
  if (played.goals && goalsScored(p) === played.goals && !Object.values(p.debut).includes(-1)) addMilestone(s, p.id, clubId, 'firstgoal', 'First senior goal', `firstgoal:${p.id}`);
  const apps = appearances(p, clubId), goals = goalsScored(p, clubId);
  for (const n of CAREER.apps) if (apps === n) addMilestone(s, p.id, clubId, 'apps', `${n} appearances for ${s.clubs[clubId].short}`, `apps:${p.id}:${clubId}:${n}`);
  for (const n of CAREER.goals) if (goals >= n && goals - played.goals < n) addMilestone(s, p.id, clubId, 'goals', `${n} goals for ${s.clubs[clubId].short}`, `goals:${p.id}:${clubId}:${n}`);
}

export function joinedAcademy(s: GameState, p: Person, text = 'Joined'): void {
  if (storied(s) && p.clubId === s.userClub) addMilestone(s, p.id, p.clubId, 'academy', `${text} the ${s.clubs[p.clubId].short} academy`, `academy:${p.id}`);
}

export interface Moment { day: number; text: string; type: string }

/** One player's story in order: what was recorded, when your scouts first looked, and moves with no record of their own. */
export function timeline(s: GameState, p: Person): Moment[] {
  const out: Moment[] = s.milestones.filter((m) => m.personId === p.id).map((m) => ({ day: m.day, text: m.text, type: m.type }));
  const seen = s.dossiers[p.id]?.observations[0];
  if (seen) out.push({ day: seen.day, text: 'First watched by your scouts', type: 'discovery' });
  const recorded = new Set(out.filter((m) => m.type === 'signed' || m.type === 'transfer').map((m) => m.day));
  for (const t of s.transfers) {
    if (t.personId !== p.id || recorded.has(t.day)) continue;
    if (t.to) out.push({ day: t.day, text: `Joined ${s.clubs[t.to].short}`, type: 'move' });
    else if (t.from) out.push({ day: t.day, text: `Left ${s.clubs[t.from].short}`, type: 'move' });
  }
  return out.sort((a, b) => a.day - b.day);
}

export interface Recognition { graduates: number; debuts: number; regulars: number; honoured: number; tier: string }

/** How the club's academy is regarded. A description of what happened: it changes nothing. */
export function academyRecognition(s: GameState, clubId = s.userClub): Recognition {
  const all = graduates(s, clubId);
  const debuts = all.filter((p) => appearances(p) > 0).length;
  const regulars = all.filter((p) => appearances(p) >= CAREER.regular).length;
  const won = new Set(s.milestones.filter((m) => m.type === 'award' || m.type === 'award-youth').map((m) => m.personId));
  const honoured = all.filter((p) => won.has(p.id)).length;
  const points = regulars + honoured * 2;
  const tier = points >= CAREER.renowned ? 'Renowned' : points >= CAREER.respected ? 'Respected' : debuts ? 'Producing players' : 'Yet to make its name';
  return { graduates: all.length, debuts, regulars, honoured, tier };
}

/** At season's end, how those who left are getting on. */
export function graduateReport(s: GameState): void {
  if (!storied(s)) return;
  const playing = alumni(s).flatMap((p) => {
    const lines = p.seasons.filter((l) => l.season === s.season && l.clubId !== s.userClub);
    const apps = lines.reduce((t, l) => t + l.apps, 0);
    return apps ? [{ p, apps, goals: lines.reduce((t, l) => t + l.goals, 0) }] : [];
  }).sort((a, b) => b.apps - a.apps || b.goals - a.goals);
  if (!playing.length) return;
  const best = playing[0];
  s.inbox.push({ id: `in-graduates-${s.season}`, day: s.day, rank: 3, link: `player:${best.p.id}`, title: `${playing.length} former academy ${playing.length === 1 ? 'player' : 'players'} played elsewhere`, body: `Most used: ${fullName(best.p)}, ${best.apps} appearances and ${best.goals} goals.` });
}
