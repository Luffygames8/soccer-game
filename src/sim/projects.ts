/** Optional club projects: the other thing to do with money, or the reason to keep it. */
import { MONEY, PROJECTS, ROUND_DAYS, YEAR, ASSIGNMENT_DAYS, type ProjectKind } from './rules';
import { REGIONS } from './data';
import type { GameState } from './types';
import { makeFixtures } from './table';
import { clubsIn, leagueOf } from './leagues';
import { certainGate, certainWeekly, commitments, dayOfSeason, homeGamesBefore, payroll, post, settlementDay, shortfallBefore } from './money';

export const project = (s: GameState, clubId: string, kind: ProjectKind) =>
  s.projects?.find((x) => x.clubId === clubId && x.kind === kind);

/** The fewest home games any club has in the first `rounds` rounds of a schedule: its shape does not vary. */
function fewestHomeGames(s: GameState, clubId: string, rounds: number): number {
  const league = leagueOf(s, clubId), clubs = clubsIn(s, league);
  const opening = makeFixtures(s.seed, s.season + 1, clubs, league).filter((f) => f.round < rounds);
  return Math.min(...clubs.map((c) => opening.filter((f) => f.home === c).length));
}

/**
 * Home gates certain to arrive in the next 52 weeks: those still scheduled this season, plus the
 * fewest home games next season's fixtures can contain in the part of it that falls inside the year.
 */
function gatesInAYear(s: GameState, clubId: string): number {
  const next = ROUND_DAYS.filter((d) => d < dayOfSeason(s)).length;
  return (homeGamesBefore(s, clubId, YEAR) + fewestHomeGames(s, clubId, next)) * certainGate(s, clubId);
}

/**
 * Money that must stay in the bank: eight weeks of payroll and overhead, or the projected shortfall
 * of the next 52 weeks if that is larger. It looks across the season boundary, so the answer does not
 * change merely because the calendar turns. Only certain income counts. While deals are agreed but
 * unpaid, their fees and the eight weeks are kept as well as the shortfall, which is also measured to
 * the day the deals are paid.
 */
export function projectReserve(s: GameState, clubId: string): number {
  const held = commitments(s, clubId);
  const weekly = payroll(s, clubId) + held.wages + MONEY.weeklyOverhead;
  const year = Math.max(0, 52 * (weekly - certainWeekly(s, clubId)) - gatesInAYear(s, clubId));
  const buffer = 8 * weekly;
  return held.places
    ? held.fees + buffer + Math.max(year, shortfallBefore(s, clubId, weekly, settlementDay(dayOfSeason(s))))
    : Math.max(buffer, year);
}

export interface Quote { price: number; reserve: number; remaining: number; error: string | null }

/** What a purchase would cost and leave. `remaining` is the cash left above the reserve. */
export function projectQuote(s: GameState, clubId: string, kind: ProjectKind, region: string | null = null): Quote {
  const price = PROJECTS[kind].price;
  const reserve = projectReserve(s, clubId);
  const remaining = s.clubs[clubId].cash - reserve - price;
  const error = project(s, clubId, kind) ? 'Already built'
    : s.projects?.some((x) => x.clubId === clubId && x.season === s.season) ? 'One project a season'
      : kind === 'desk' && !(REGIONS as readonly string[]).includes(region ?? '') ? 'Choose a region'
        : remaining < 0 ? 'Not enough spare money' : null;
  return { price, reserve, remaining, error };
}

export function buyProject(s: GameState, clubId: string, kind: ProjectKind, region: string | null = null): string | null {
  const { price, error } = projectQuote(s, clubId, kind, region);
  if (error) return error;
  if (!post(s, clubId, -price, `project:${clubId}:${kind}`, 'project', PROJECTS[kind].name)) return 'Already built';
  (s.projects ??= []).push({ clubId, kind, ...(kind === 'desk' ? { region: region! } : {}), season: s.season, day: s.day });
  return null;
}

/** Whether the club's desk was in place for this region on that day. */
export function deskCovers(s: GameState, clubId: string, region: string, day = s.day): boolean {
  const desk = project(s, clubId, 'desk');
  return !!desk && desk.region === region && desk.day <= day;
}

/** Days a scouting assignment takes: the desk saves one in its own region. */
export function tripDays(s: GameState, clubId: string, region: string | null): number {
  const desk = project(s, clubId, 'desk');
  return desk && desk.region === region ? Math.max(1, ASSIGNMENT_DAYS - PROJECTS.desk.daysSaved) : ASSIGNMENT_DAYS;
}

/**
 * The coaching input behind an academy player's growth for the round interval starting on `since`.
 * A project bought part way through an interval counts from the next one.
 */
export function youthCoaching(s: GameState, clubId: string, since: number): number {
  const bought = project(s, clubId, 'coaching');
  const base = s.clubs[clubId].coaching;
  // From rules 3 the project buys individual places instead (coaching.ts).
  if (s.rules >= 3) return base;
  return bought && (bought.day <= since || bought.day <= s.season * YEAR) ? Math.min(100, base + PROJECTS.coaching.boost) : base;
}
