/**
 * Players without a club whom the manager's staff could know about, for the Scout screen. It decides nothing and is
 * the same in every career. Each name is there for a reason the manager can already see for himself: a place at his
 * club, a file or a place on the shortlist, a published list, senior matches or his desk's region. Ability, marks and other clubs' views are never
 * read beyond the published list's ten names, and the order says nothing about quality.
 */
import { NAMES } from './data';
import { leagueOf, sameMarket } from './leagues';
import { deskCovers } from './projects';
import { age } from './ratings';
import type { GameState, Person } from './types';
import { youthLeaders, youthOn } from './youth';

export type Known = 'yours' | 'report' | 'shortlist' | 'leader' | 'senior' | 'desk';
export interface Released {
  p: Person; why: Known;
  /** The last club he is on record for, and what he did in academy and senior football. */
  club: string | null;
  academy: { apps: number; goals: number }; senior: { apps: number; goals: number };
}

/** How many names the Academy screen publishes. */
export const LEADERS = 10;

const sum = (lines: { apps: number; goals: number }[]) => ({ apps: lines.reduce((t, l) => t + l.apps, 0), goals: lines.reduce((t, l) => t + l.goals, 0) });

export function releasedPlayers(s: GameState): Released[] {
  const published = new Set(youthOn(s) ? youthLeaders(s, leagueOf(s, s.userClub), undefined, s.season - 1).slice(0, LEADERS).map((x) => x.p.id) : []);
  /** Who let him go last, played or not: on his page under Moves. */
  const left = new Map<string, string>(), ours = new Set<string>();
  for (const t of s.transfers) if (t.from) { left.set(t.personId, t.from); if (t.from === s.userClub) ours.add(t.personId); }
  const out: Released[] = [];
  for (const p of Object.values(s.people)) {
    const file = s.dossiers[p.id];
    if (p.squad !== 'free' || !sameMarket(s, s.userClub, p) || file?.passed !== undefined) continue;
    const youth = p.youth ?? [], seasons = p.seasons.filter((l) => l.apps > 0);
    const was = [...youth, ...seasons].sort((a, b) => a.season - b.season);
    const why: Known | null = ours.has(p.id) || was.some((l) => l.clubId === s.userClub) ? 'yours' : file?.estimate ? 'report' : file?.shortlisted ? 'shortlist' : published.has(p.id) ? 'leader'
      : seasons.some((l) => l.season >= s.season - 2) ? 'senior' : deskCovers(s, s.userClub, NAMES[p.nat].region) ? 'desk' : null;
    if (why) out.push({ p, why, club: left.get(p.id) ?? was.at(-1)?.clubId ?? null, academy: sum(youth), senior: sum(seasons) });
  }
  return out.sort((a, b) => age(a.p, s.day) - age(b.p, s.day) || a.p.last.localeCompare(b.p.last) || a.p.id.localeCompare(b.p.id));
}
