/**
 * Career stories (rules 9): the moments worth remembering, a single timeline per player, and the club's
 * former academy players. Nearly all of it is read from what is already recorded. It carries no sporting
 * or money effect.
 */
import { CAREER, YEAR } from './rules';
import type { GameState, Person } from './types';
import { fullName } from './ratings';
import { addMilestone } from './milestones';

export const storied = (s: GameState): boolean => s.rules >= 9;

const GRADUATION = new Set(['academy', 'professional']);

/**
 * Everyone with a record of having been in this club's academy, whether or not they are still here. Training
 * with the first team, or an arrival straight into it, is not membership.
 */
export function graduates(s: GameState, clubId = s.userClub): Person[] {
  const ids = new Set(s.milestones.filter((m) => m.clubId === clubId && (GRADUATION.has(m.type) || (m.type === 'signed' && m.text.endsWith(' academy')))).map((m) => m.personId));
  for (const p of Object.values(s.people)) if (p.schooled?.[clubId] !== undefined || p.youth?.some((l) => l.clubId === clubId)) ids.add(p.id);
  return [...ids].map((id) => s.people[id]);
}

const youthStart = (p: Person, clubId: string): number[] => (p.youth ?? []).filter((l) => l.clubId === clubId).map((l) => l.season * YEAR);

/**
 * The day a player's time here first counted: a training interval completed in the academy or an academy match.
 * Null for a stay with neither.
 */
export function creditDay(s: GameState, p: Person, clubId = s.userClub): number | null {
  // A match line only names the season, so it serves where no day was kept.
  return p.schooled?.[clubId] ?? (youthStart(p, clubId).length ? Math.min(...youthStart(p, clubId)) : null);
}

/** Note the first academy training interval or match a player completes at a club. */
export function attended(s: GameState, p: Person): void {
  if (storied(s) && p.clubId && p.schooled?.[p.clubId] === undefined) (p.schooled ??= {})[p.clubId] = Math.min(s.day, ...youthStart(p, p.clubId));
}

/**
 * Careers moving to this record have no days of academy work kept, so a promotion on file stands for them.
 * From then on a promotion alone proves nothing.
 */
export function honourPromotions(s: GameState): void {
  for (const m of s.milestones) {
    const p = m.type === 'professional' && m.clubId ? s.people[m.personId] : undefined;
    if (p) (p.schooled ??= {})[m.clubId!] = Math.min(m.day, p.schooled[m.clubId!] ?? m.day);
  }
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

/**
 * One player's story in order: what was recorded, when your scouts first looked, and every arrival and exit.
 * A move already told by a record for that day and club is not told twice.
 */
export function timeline(s: GameState, p: Person): Moment[] {
  const mine = s.milestones.filter((m) => m.personId === p.id);
  const told = new Set<string>();
  const moves: Moment[] = [];
  for (const t of s.transfers) {
    if (t.personId !== p.id) continue;
    if (t.to) {
      const record = mine.find((m) => !told.has(m.id) && m.day === t.day && m.clubId === t.to && (m.type === 'signed' || m.type === 'transfer'));
      if (record) told.add(record.id);
      moves.push(record ? { day: t.day, text: record.text, type: record.type } : { day: t.day, text: `Joined ${s.clubs[t.to].short}`, type: 'move' });
    } else if (t.from) moves.push({ day: t.day, text: `Left ${s.clubs[t.from].short}`, type: 'move' });
  }
  const seen = s.dossiers[p.id]?.observations[0];
  const before: Moment[] = seen ? [{ day: seen.day, text: 'First watched by your scouts', type: 'discovery' }] : [];
  const rest = mine.filter((m) => !told.has(m.id)).map((m) => ({ day: m.day, text: m.text, type: m.type }));
  // Stable: on one day, arrivals and exits keep the order they happened in, ahead of what followed.
  return [...before, ...moves, ...rest].sort((a, b) => a.day - b.day);
}

export interface Recognition { graduates: number; debuts: number; regulars: number; honoured: number; tier: string }

/** How the club's academy is regarded. A description of what happened: it changes nothing. */
export function academyRecognition(s: GameState, clubId = s.userClub): Recognition {
  // Only time actually spent in the academy counts, and only what was achieved from then on.
  const all = graduates(s, clubId).flatMap((p) => {
    const day = creditDay(s, p, clubId);
    if (day === null) return [];
    const from = Math.floor(day / YEAR);
    // In the season it started, football for another club counts only if the move there came afterwards.
    const after = (l: Person['seasons'][number]) => l.season > from || (l.season === from && (l.clubId === clubId
      || s.transfers.some((t) => t.personId === p.id && t.to === l.clubId && t.day >= day)));
    return [{ p, day, apps: p.seasons.reduce((t, l) => t + (after(l) ? l.apps : 0), 0) }];
  });
  const debuts = all.filter((x) => x.apps > 0).length;
  const regulars = all.filter((x) => x.apps >= CAREER.regular).length;
  const honoured = all.filter((x) => s.milestones.some((m) => m.personId === x.p.id && m.day >= x.day && (m.type === 'award' || m.type === 'award-youth'))).length;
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
