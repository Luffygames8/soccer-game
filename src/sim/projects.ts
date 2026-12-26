/** Optional club projects: the other thing to do with money, or the reason to keep it. */
import { MONEY, PROJECTS, WINDOWS, YEAR, ASSIGNMENT_DAYS, type ProjectKind } from './rules';
import { REGIONS } from './data';
import type { GameState } from './types';
import { commitments, dayOfSeason, payroll, post } from './money';

export const project = (s: GameState, clubId: string, kind: ProjectKind) =>
  s.projects?.find((x) => x.clubId === clubId && x.kind === kind);

/** The next day, counted from the start of this season, on which an agreed deal can be paid. */
const settlementDay = (day: number): number => WINDOWS.find(([open]) => open > day)?.[0] ?? YEAR;

/**
 * Money that must stay in the bank. Eight weeks of payroll and overhead, or the rest of the
 * season's projected shortfall if that is larger. The projection counts only income that is certain:
 * weekly distribution, sponsorship and the smallest possible gates. While deals are agreed but unpaid,
 * their fees, the eight weeks and the shortfall are all kept. The shortfall is then also measured to
 * the day the deals are paid, because gates that arrive later cannot help pay them.
 */
export function projectReserve(s: GameState, clubId: string): number {
  const c = s.clubs[clubId];
  const held = commitments(s, clubId);
  const weekly = payroll(s, clubId) + held.wages + MONEY.weeklyOverhead;
  const income = MONEY.weeklyDistribution + Math.round(MONEY.weeklySponsorBase * c.sponsor);
  const gate = Math.round(MONEY.baseGate * Math.min(0.6, c.capacity / 10000));
  const today = dayOfSeason(s);
  const shortfallBefore = (end: number): number => {
    const weeks = Math.floor(end / 7) - Math.floor(today / 7);
    const homeGames = s.fixtures.filter((f) => f.season === s.season && f.home === clubId && !f.result && f.day < s.season * YEAR + end).length;
    return Math.max(0, weeks * (weekly - income) - homeGames * gate);
  };
  const season = shortfallBefore(YEAR);
  const buffer = 8 * weekly;
  return held.places
    ? held.fees + buffer + Math.max(season, shortfallBefore(settlementDay(today)))
    : Math.max(buffer, season);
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
  return bought && (bought.day <= since || bought.day <= s.season * YEAR) ? Math.min(100, base + PROJECTS.coaching.boost) : base;
}
