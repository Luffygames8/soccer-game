/**
 * The football world's memory: honours, records and how clubs have fared, for every club in the manager's
 * league. All of it is worked out from what a career already keeps, so it has no effect and costs no space.
 */
import type { GameState, Induction, Person } from './types';
import { DOMESTIC, leagueOf } from './leagues';

export interface ClubHonours {
  clubId: string;
  /** Seasons won, oldest first. */
  titles: number[];
  runnerUp: number;
  best: number | null; worst: number | null; average: number | null;
  /** League position each season, oldest first. */
  finishes: { season: number; rank: number; points: number }[];
  awards: number; youthAwards: number; plaques: number;
}

const seasonsOf = (s: GameState, clubId: string) => {
  const league = leagueOf(s, clubId);
  return league === DOMESTIC ? s.history : s.leagues!.find((l) => l.id === league)!.history;
};

export function honours(s: GameState, clubId: string): ClubHonours {
  const finishes = seasonsOf(s, clubId).flatMap((h) => {
    const r = h.table.find((x) => x.clubId === clubId);
    return r ? [{ season: h.season, rank: r.rank, points: r.points }] : [];
  });
  const ranks = finishes.map((x) => x.rank);
  // An award belongs to the club the season was played for, whoever has the player now.
  const won = (kind: 'player' | 'youth') => s.awards.filter((a) => a.kind === kind).reduce((t, a) => t + a.winners.filter((w) => a.candidates.find((c) => c.personId === w)?.clubId === clubId).length, 0);
  return {
    clubId, finishes, titles: finishes.filter((x) => x.rank === 1).map((x) => x.season), runnerUp: ranks.filter((r) => r === 2).length,
    best: ranks.length ? Math.min(...ranks) : null, worst: ranks.length ? Math.max(...ranks) : null,
    average: ranks.length ? ranks.reduce((a, b) => a + b, 0) / ranks.length : null,
    awards: won('player'), youthAwards: won('youth'), plaques: s.inductions.filter((i) => i.clubId === clubId).length,
  };
}

/** Every club in the manager's league, most decorated first. */
export const rollOfHonour = (s: GameState): ClubHonours[] => s.fixtureClubs.map((c) => honours(s, c))
  .sort((a, b) => b.titles.length - a.titles.length || b.runnerUp - a.runnerUp || (a.average ?? 99) - (b.average ?? 99) || a.clubId.localeCompare(b.clubId));

export type Stat = 'goals' | 'assists' | 'apps' | 'cleanSheets';
export interface Leader { person: Person; total: number; clubs: string[]; active: boolean }

/** Totals in the manager's league, or for one club, over the whole career. */
export function leaders(s: GameState, stat: Stat, clubId?: string, limit = 10): Leader[] {
  const league = new Set(clubId ? [clubId] : s.fixtureClubs);
  const out: Leader[] = [];
  for (const person of Object.values(s.people)) {
    // Outfield players are credited with a clean sheet too, but the record is a goalkeeper's.
    if (stat === 'cleanSheets' && person.role !== 'GK') continue;
    let total = 0;
    const clubs: string[] = [];
    for (const l of person.seasons) if (league.has(l.clubId) && l[stat]) { total += l[stat]; if (!clubs.includes(l.clubId)) clubs.push(l.clubId); }
    if (total) out.push({ person, total, clubs, active: person.clubId !== null });
  }
  return out.sort((a, b) => b.total - a.total || a.person.id.localeCompare(b.person.id)).slice(0, limit);
}

/** The most one player has managed in one league season. The earliest keeps a tied record. */
export function seasonBest(s: GameState, stat: 'goals' | 'assists'): { person: Person; total: number; season: number; clubs: string[] } | null {
  let best: { person: Person; total: number; season: number; clubs: string[] } | null = null;
  const league = new Set(s.fixtureClubs);
  for (const person of Object.values(s.people)) {
    const by = new Map<number, { total: number; clubs: string[] }>();
    for (const l of person.seasons) {
      if (!league.has(l.clubId) || !l[stat]) continue;
      const x = by.get(l.season) ?? { total: 0, clubs: [] };
      x.total += l[stat]; x.clubs.push(l.clubId);
      by.set(l.season, x);
    }
    for (const [season, x] of by) {
      if (!best || x.total > best.total || (x.total === best.total && (season < best.season || (season === best.season && person.id.localeCompare(best.person.id) < 0)))) best = { person, season, ...x };
    }
  }
  return best;
}

/** The notable runs in the league's story so far, most striking first. Nothing before three seasons are played. */
export function eras(s: GameState): string[] {
  const wins = s.history.map((h) => h.champion);
  if (wins.length < 3) return [];
  const name = (c: string) => s.clubs[c].short;
  const out: string[] = [];
  let run = { club: wins[0], from: 0, length: 1 }, longest = run;
  for (let i = 1; i < wins.length; i++) {
    run = wins[i] === run.club ? { ...run, length: run.length + 1 } : { club: wins[i], from: i, length: 1 };
    if (run.length > longest.length) longest = run;
  }
  let ties = 0;
  for (let i = 0, n = 0; i < wins.length; i++) { n = wins[i] === wins[i - 1] ? n + 1 : 1; if (n === longest.length && wins[i + 1] !== wins[i]) ties++; }
  const seasonNo = (i: number) => s.history[i].season + 1;
  if (longest.length >= 2) out.push(`${name(longest.club)} won ${longest.length} titles in a row, seasons ${seasonNo(longest.from)} to ${seasonNo(longest.from + longest.length - 1)}: ${ties > 1 ? 'the joint longest run' : 'the longest run'} on record.`);
  // Only a run still going, and not the one just described.
  if (run.length >= 2 && run !== longest) out.push(`${name(run.club)} have won the last ${run.length}.`);
  const waiting = s.fixtureClubs.map((c) => ({ c, last: wins.lastIndexOf(c) }));
  const drought = waiting.filter((x) => x.last >= 0 && wins.length - 1 - x.last >= 5).sort((a, b) => a.last - b.last)[0];
  if (drought) out.push(`${name(drought.c)} have waited ${wins.length - 1 - drought.last} seasons since their last title.`);
  const never = waiting.filter((x) => x.last < 0).map((x) => name(x.c));
  if (never.length && never.length <= 4) out.push(`Never champions: ${never.join(', ')}.`);
  // The biggest rise and fall between one season and the next.
  let leap: { c: string; i: number; by: number; to: number } | null = null;
  for (let i = 1; i < s.history.length; i++) for (const r of s.history[i].table) {
    const was = s.history[i - 1].table.find((x) => x.clubId === r.clubId);
    if (was && r.rank === 1 && was.rank - r.rank > (leap?.by ?? 3)) leap = { c: r.clubId, i, by: was.rank - r.rank, to: r.rank };
  }
  if (leap) out.push(`${name(leap.c)} went from ${leap.by + leap.to}th to champions in season ${seasonNo(leap.i)}.`);
  return out;
}

/** The club that has most often finished next to this one, with at least three seasons to judge by. */
export function closestRival(s: GameState, clubId: string): { clubId: string; adjacent: number; above: number; seasons: number } | null {
  const seasons = seasonsOf(s, clubId);
  if (seasons.length < 3) return null;
  const tally = new Map<string, { adjacent: number; above: number; seasons: number }>();
  for (const h of seasons) {
    const me = h.table.find((x) => x.clubId === clubId);
    if (!me) continue;
    for (const r of h.table) {
      if (r.clubId === clubId) continue;
      const t = tally.get(r.clubId) ?? { adjacent: 0, above: 0, seasons: 0 };
      t.seasons++;
      if (Math.abs(r.rank - me.rank) === 1) t.adjacent++;
      if (me.rank < r.rank) t.above++;
      tally.set(r.clubId, t);
    }
  }
  const [top] = [...tally].sort((a, b) => b[1].adjacent - a[1].adjacent || Math.abs(a[1].above * 2 - a[1].seasons) - Math.abs(b[1].above * 2 - b[1].seasons) || a[0].localeCompare(b[0]));
  return top && top[1].adjacent >= 2 ? { clubId: top[0], ...top[1] } : null;
}

export const plaques = (s: GameState, clubId?: string): Induction[] => s.inductions.filter((i) => (clubId ? i.clubId === clubId : s.fixtureClubs.includes(i.clubId))).sort((a, b) => b.day - a.day || a.id.localeCompare(b.id));
