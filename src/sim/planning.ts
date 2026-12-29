/**
 * How a computer club short of money rebuilds at rollover: renewals and cover decided together and
 * carried out as they are decided, by what a player costs over a year (development fee plus 52 weeks
 * of wages), never by the weekly wage alone.
 */
import { fairTalks, refusedKey, renewalRefusal, rivalRules } from './personality';
import { COVERAGE, MONEY, ROLE_LINE, SENIOR_MAX, SENIOR_MIN, type Line } from './rules';
import type { GameState, Person } from './types';
import { Rng } from './rng';
import { age, ovr } from './ratings';
import { certainGate, certainWeekly, fundingError, payroll } from './money';
import { projectReserve } from './projects';
import { makeFixtures } from './table';
import { lineCounts } from './generate';
import { clubsIn, leagueOf, sameMarket } from './leagues';
import { beyondLimit, move, promote, promoteError, roundWage, seniorPlaces, signTrial, signTrialError, wageDemand, releaseError } from './market';
import { leftForManager, sight } from './evidence';
import { members } from './squad';

/** The least ability worth signing or keeping: that of a player made up for numbers, allowing for rounding. */
const EMERGENCY_STANDARD = 49.5;
/** How much weaker a replacement can be and still count as the same player for the money. */
const COMPARABLE = 3;

export const stretched = (s: GameState, clubId: string): boolean =>
  clubId !== s.userClub && s.rules >= 4 && s.clubs[clubId].cash < projectReserve(s, clubId);

/** Places this squad still has to fill to have cover in every line and the minimum number of players. */
export function gapPlaces(squad: Person[]): number {
  const counts = lineCounts(squad);
  const lines = (Object.keys(COVERAGE) as Line[]).reduce((t, l) => t + Math.max(0, COVERAGE[l] - counts[l]), 0);
  return Math.max(lines, SENIOR_MIN - squad.length, 0);
}

export const weeklyWage = (s: GameState, p: Person): number => roundWage(wageDemand(s, p));

/** The wage bill certain income can carry through the season being built, week in, week out. */
function sustainableWages(s: GameState, clubId: string): number {
  // At rollover the new fixtures are not stored yet; they are fixed by the seed.
  const league = leagueOf(s, clubId);
  const home = makeFixtures(s.seed, s.season, clubsIn(s, league), league).filter((f) => f.home === clubId).length;
  return certainWeekly(s, clubId) + Math.round(home * certainGate(s, clubId) / 52) - MONEY.weeklyOverhead;
}

/**
 * Decide the expiring players and fill the squad to a legal minimum, no further. Affordable players who
 * would cost as much or more to replace stay; each remaining gap goes to whichever is cheaper over a
 * year, the old player or a new one. Anyone else leaves, however good. `expiring` are still registered.
 */
export function rebuildSquad(s: GameState, clubId: string, expiring: Person[], bar: number, emergency: (line: Line) => void): void {
  // Undecided players are set aside, so wages and places are judged without them.
  const held = new Map([...expiring].sort((a, b) => ovr(b) - ovr(a) || a.id.localeCompare(b.id)).map((p) => [p.id, p]));
  const old = new Map(expiring.map((p) => [p.id, p.contract!.wage]));
  for (const p of held.values()) p.clubId = null;
  const wasSquad = new Map(expiring.map((p) => [p.id, p.squad]));
  for (const p of held.values()) p.squad = 'departed';

  // Anyone with a deal agreed to leave is not part of the squad being built.
  const leaving = new Set(s.bids.filter((b) => b.status === 'agreed' && b.seller === clubId).map((b) => b.personId));
  const squad = () => members(s, clubId, 'senior').filter((p) => !leaving.has(p.id));
  // Their wages end when the deal settles.
  const bill = () => payroll(s, clubId) - members(s, clubId, 'senior').filter((p) => leaving.has(p.id)).reduce((t, p) => t + p.contract!.wage, 0);
  // Nobody this club has just let go comes straight back.
  const gone = new Set(s.transfers.filter((t) => t.day >= s.day - 1 && t.from === clubId && !t.to).map((t) => t.personId));
  const yearCost = (p: Person) => (p.squad === 'academy' ? 0 : p.cost ?? 0) + 52 * weeklyWage(s, p);

  // Cheap filters, then the total order, then the first that passes: `signTrialError` and `promoteError`
  // must stay pure (no writes, no dice), or skipping the rest would change results.
  const cheapest = (line: Line | null, floor: number, voluntary = false): Person | undefined => {
    const level = sight(s, clubId);
    const fits = (p: Person) => age(p, s.day) >= 18 && (!line || ROLE_LINE[p.role] === line) && level(p) >= floor;
    return [
      ...Object.values(s.people).filter((p) => (p.squad === 'free' || p.squad === 'pool') && fits(p)
        && !leftForManager(s, clubId, p, sameMarket(s, s.userClub, p)) && !gone.has(p.id)),
      ...members(s, clubId, 'academy').filter(fits),
    ].sort((a, b) => yearCost(a) - yearCost(b) || level(b) - level(a) || a.id.localeCompare(b.id))
      .find((p) => !(p.squad === 'academy' ? promoteError(s, p) : signTrialError(s, clubId, p, 'senior'))
      // Replacing a player is a choice; filling a gap in the squad is not.
      && !(voluntary && p.squad !== 'academy' && beyondLimit(s, clubId, p, weeklyWage(s, p))));
  };
  const sign = (p: Person) => (p.squad === 'academy' ? promote(s, p.id) : signTrial(s, clubId, p.id, 'senior'));

  const restore = (p: Person) => { held.delete(p.id); p.clubId = clubId; p.squad = wasSquad.get(p.id)!; };
  const release = (p: Person) => {
    const walked = refuses(p);
    restore(p); move(s, p, null, 'free', 0); gone.add(p.id);
    // The season has already turned, and the refusal belongs to the one that ended.
    if (walked) s.done[refusedKey(s.season - 1, clubId, p.id)] = true;
  };
  const renew = (p: Person) => {
    restore(p);
    const wage = weeklyWage(s, p), was = old.get(p.id)!;
    // A rise waits if an agreed deal needs the money.
    const kept = wage <= was || !fundingError(s, clubId, wage - was) ? wage : was;
    p.contract = { wage: kept, until: s.season + new Rng(s.seed, 'renew', p.id, s.season - 1).int(0, 2) };
  };

  // From rules 10 a player who will not sign again is kept only where no one else can make the squad legal.
  const refuses = (p: Person) => fairTalks(s) && renewalRefusal(s, { ...p, clubId, squad: wasSquad.get(p.id)! }) !== null;

  // One count for everyone: those registered and those agreed to arrive, within the maximum.
  const room = () => SENIOR_MAX - seniorPlaces(s, clubId);

  for (const p of [...held.values()]) {
    // Never take a place that a gap in another line will need.
    if (refuses(p) || room() - 1 < gapPlaces([...squad(), p])) continue;
    const wage = weeklyWage(s, p);
    if (ovr(p) < bar || bill() + wage > sustainableWages(s, clubId)) continue;
    const other = cheapest(ROLE_LINE[p.role], Math.max(EMERGENCY_STANDARD, ovr(p) - COMPARABLE), true);
    if (other && yearCost(other) < 52 * wage) { sign(other); release(p); } else renew(p);
  }
  for (let guard = 0; guard < SENIOR_MIN + 4; guard++) {
    const counts = lineCounts(squad());
    const short = (Object.keys(COVERAGE) as Line[]).find((l) => counts[l] < COVERAGE[l]) ?? null;
    if (!short && squad().length >= SENIOR_MIN) break;
    if (room() <= 0) {
      // From rules 11 a full squad with a line short of cover lets its weakest spare player go.
      if (!short || !rivalRules(s)) break;
      const spare = squad().filter((p) => counts[ROLE_LINE[p.role]] > COVERAGE[ROLE_LINE[p.role]] && !releaseError(s, p))
        .sort((a, b) => ovr(a) - ovr(b) || a.id.localeCompare(b.id))[0];
      if (!spare) break;
      move(s, spare, null, 'free', 0);
      gone.add(spare.id);
      continue;
    }
    const fit = [...held.values()].filter((p) => ovr(p) >= EMERGENCY_STANDARD && (!short || ROLE_LINE[p.role] === short) && !(rivalRules(s) && refuses(p)))
      .sort((a, b) => weeklyWage(s, a) - weeklyWage(s, b) || a.id.localeCompare(b.id));
    const own = fit.find((p) => !refuses(p));
    const other = cheapest(short, EMERGENCY_STANDARD);
    if (own && (!other || 52 * weeklyWage(s, own) <= yearCost(other))) renew(own);
    else if (other) sign(other);
    else if (fit.length) renew(fit[0]);
    else emergency(short ?? (Object.keys(COVERAGE) as Line[]).sort((a, b) => counts[a] / COVERAGE[a] - counts[b] / COVERAGE[b])[0]);
  }
  for (const p of [...held.values()]) release(p);
}
