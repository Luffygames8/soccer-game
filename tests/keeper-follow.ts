// What becomes of a keeper a club did not keep: does any computer club with a vacancy see him, and why does it pass?
// Read-only. It asks the game's own functions (needs, shortlist, judge) the questions `recruit` and `coverSquad` ask,
// at the moment they ask them. tests/keeper-trace.longrun.ts drives it.
import { needs, shortlist, type Need } from '../src/sim/recruit';
import { judge, leftForManager, sight, type Marks, yardstick } from '../src/sim/evidence';
import { beyondLimit, agreedDeal, seniorPlaces, signTrialError, roundWage, wageDemand } from '../src/sim/market';
import { marketFactor } from '../src/sim/media';
import { sameMarket } from '../src/sim/leagues';
import { age, ovr } from '../src/sim/ratings';
import { dayOfSeason } from '../src/sim/money';
import { RECRUIT, SENIOR_MAX, WINDOWS, YEAR } from '../src/sim/rules';
import type { GameState, Person } from '../src/sim/types';

/** How far he got with one club on one day of business, the furthest first reason that stopped him. */
export type Stop =
  | 'squad full' | 'no keeper wanted' | 'keeper already dealt with' | 'filled another place first'
  | 'let go by this club' | 'too old for a prospect' | 'club out of his reach' | 'not free to sign'
  | 'rated below 50' | 'rated no better than the first keeper' | 'rated over 4 below the first keeper' | 'not younger than the first keeper'
  | 'outside the top five' | 'on the shortlist, not approached' | 'approached';
export const SHORTLISTED: Stop[] = ['on the shortlist, not approached', 'approached'];

export interface View { stop: Stop; reason: Need['reason'] | null; judged: number | null; rank: number | null; of: number | null; /** Would his real ability pass the filter his estimate is put to? */ truly: boolean }

/** Everyone a club rates for a need, not only its first five. The list length is put back before anything else runs. */
function everyone(s: GameState, club: string, need: Need, skip: ReadonlySet<string>, y: ReturnType<typeof yardstick>) {
  const was = RECRUIT.shortlist;
  RECRUIT.shortlist = Infinity;
  try { return shortlist(s, club, need, skip, y); } finally { RECRUIT.shortlist = was; }
}

/**
 * Whether the manager had a file on a player when his club decided on him, and at each season start after that. Asked at
 * the time, so a file opened years later is never taken for one he already had.
 */
export class FileLog {
  private log = new Map<string, { id: string; then: boolean; later: boolean[] }>();
  decided(s: GameState, season: number, id: string): void { this.log.set(`${season}:${id}`, { id, then: !!s.dossiers[id], later: [] }); }
  seasonStart(s: GameState): void { for (const x of this.log.values()) if (x.later.length < 5) x.later.push(!!s.dossiers[x.id]); }
  of(season: number, id: string): { file: boolean; fileLater: boolean[] } { const x = this.log.get(`${season}:${id}`)!; return { file: x.then, fileLater: x.later }; }
}

const rowOf = (s: GameState, club: string, window: 0 | 1) => (s.interest ?? []).find((x) => x.season === s.season && x.window === window && x.clubId === club && x.role === 'GK');

/** Just before a club does its business: how each of these free agents stands with it. `settle` finishes it afterwards. */
export function beforeBusiness(s: GameState, club: string, window: 0 | 1, league: Marks, who: Person[]): { views: Map<string, View>; wanted: boolean; reason: Need['reason'] | null; settle: (after: GameState) => void; got: () => { id: string; status: string } | null } {
  const views = new Map<string, View>(), all = (stop: Stop, reason: Need['reason'] | null = null) => { for (const p of who) views.set(p.id, { stop, reason, judged: null, rank: null, of: null, truly: false }); };
  const none = { views, wanted: false, reason: null, settle: () => {}, got: () => null };
  if (seniorPlaces(s, club) >= SENIOR_MAX) { all('squad full'); return none; }
  const need = needs(s, club).find((n) => n.role === 'GK');
  if (!need) { all('no keeper wanted'); return none; }
  const row = rowOf(s, club, window);
  const mine = (s.interest ?? []).filter((x) => x.season === s.season && x.window === window && x.clubId === club);
  if (row?.status === 'signed' || row?.status === 'bid' || (!row && mine.length >= RECRUIT.needs)) { all('keeper already dealt with', need.reason); return none; }
  const y = yardstick(s, club, league), tried = new Set(mine.flatMap((x) => x.tried));
  const list = everyone(s, club, need, tried, y);
  const own = ovr(need.incumbent ?? who[0]), released = new Set(dayOfSeason(s) <= WINDOWS[0][1] ? s.transfers.filter((t) => t.from === club && !t.to && t.day >= s.season * YEAR - 1).map((t) => t.personId) : []);
  for (const p of who) {
    const i = list.findIndex((t) => t.person.id === p.id), j = judge(s, club, p, y);
    let stop: Stop;
    if (i >= 0) stop = i < RECRUIT.shortlist ? 'on the shortlist, not approached' : 'outside the top five';
    else if (tried.has(p.id)) stop = 'approached';
    else if (released.has(p.id)) stop = 'let go by this club';
    else if (leftForManager(s, club, p, false) || !sameMarket(s, club, p) || agreedDeal(s, p.id)) stop = 'not free to sign';
    else if (need.reason === 'prospect' && age(p, s.day) > 21) stop = 'too old for a prospect';
    else if (marketFactor(s, club, p).standing < s.clubs[club].minStanding) stop = 'club out of his reach';
    else if (need.reason === 'gap' && j.level < 50) stop = 'rated below 50';
    else if (need.reason === 'upgrade') stop = 'rated no better than the first keeper';
    else if ((need.reason === 'age' || need.reason === 'expiry') && j.level < own - 4) stop = 'rated over 4 below the first keeper';
    else if (need.reason === 'age' || need.reason === 'expiry') stop = 'not younger than the first keeper';
    else throw new Error(`${p.id} left ${club}'s list for ${need.reason} and nothing says why`);
    const real = ovr(p), young = need.incumbent ? age(p, s.day) <= age(need.incumbent, s.day) - 3 : true;
    const truly = need.reason === 'gap' ? real >= 50 : need.reason === 'upgrade' ? real >= own + 1 : need.reason === 'prospect' ? age(p, s.day) <= 21 : real >= own - 4 && young;
    views.set(p.id, { stop, reason: need.reason, judged: j.level, rank: i < 0 ? null : i + 1, of: list.length, truly });
  }
  const triedBefore = new Set(row?.tried ?? []);
  let got: { id: string; status: string } | null = null;
  return {
    views, wanted: true, reason: need.reason, got: () => got,
    settle: (after) => {
      const now = rowOf(after, club, window), fresh = (now?.tried ?? []).filter((id) => !triedBefore.has(id));
      if (now?.status === 'signed' && now.personId) got = { id: now.personId, status: now.status };
      const reached = fresh.length > 0 || (!!now && list.length === 0);
      for (const [id, v] of views) if (fresh.includes(id)) v.stop = 'approached'; else if (!reached && list.length) v.stop = 'filled another place first';
    },
  };
}

/** At the turn of the season a squad is filled from free agents and names by `sight`, best first. Where did each stand? */
export function beforeCover(s: GameState, club: string, chosen: string, who: Person[]): { id: string; judged: number; rank: number | null; of: number }[] {
  const level = sight(s, club);
  const list = Object.values(s.people).filter((p) => (p.squad === 'free' || p.squad === 'pool') && p.role === 'GK' && age(p, s.day) >= 18 && !leftForManager(s, club, p, false)
    && !beyondLimit(s, club, p, roundWage(wageDemand(s, p))) && !signTrialError(s, club, p, 'senior'))
    .sort((a, b) => level(b) - level(a) || a.id.localeCompare(b.id));
  if (list.length && s.people[chosen].squad !== 'academy' && list[0].id !== chosen) throw new Error(`${club} chose ${chosen}, not ${list[0].id}`);
  return who.map((p) => { const i = list.indexOf(p); return { id: p.id, judged: level(p), rank: i < 0 ? null : i + 1, of: list.length }; });
}
