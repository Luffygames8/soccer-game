/** Where the manager's money is heading, from income and costs already fixed. A forecast: nothing is posted or reserved. */
import { MONEY, YEAR, type Line, ROLE_LINE } from './rules';
import type { GameState, Person } from './types';
import { certainGate, certainWeekly, commitments, dayOfSeason, homeGamesBefore, payroll, settlementDay } from './money';
import { registered } from './market';
import { table } from './table';
import { watching } from './scout';

/** What staff scouting may cost by season's end, at the pace lately. `cost` is null while there is too little to go by. */
export interface ScoutingPace { weeks: number; trips: number; cost: number | null }
/** The weeks looked back over, and the fewest weeks and paid trips that say anything. */
const PACE = { weeks: 12, least: 8, trips: 3 };

/**
 * A guess kept apart from every other figure: future trips are the staff's choice, so nothing is owed or set aside.
 * The ledger does not say who sent a scout, so trips the manager paid for in those weeks count too. A trip whose fee
 * came back counts for nothing, and return visits are free. Null unless the staff run the scouting.
 */
export function scoutingPace(s: GameState): ScoutingPace | null {
  if (!watching(s) || !s.delegation.scouting) return null;
  // Each season is read on its own: last season's shortlist says little about this one.
  const weeks = Math.min(PACE.weeks, Math.floor((dayOfSeason(s) + 1) / 7));
  const back = new Set(s.txns.filter((t) => t.key.startsWith('scoutrefund:')).map((t) => t.key.slice('scoutrefund:'.length)));
  const paid = s.txns.filter((t) => t.clubId === s.userClub && t.kind === 'scouting' && t.key.startsWith('scout:') && t.day >= s.season * YEAR
    && t.day > s.day - 7 * weeks && !back.has(t.key.slice('scout:'.length)));
  const enough = weeks >= PACE.least && paid.length >= PACE.trips;
  return { weeks, trips: paid.length, cost: enough ? Math.round((-paid.reduce((t, x) => t + x.amount, 0) / weeks) * weeksLeft(s)) : null };
}

export interface Outlook {
  weeksLeft: number;
  weekly: { income: number; wages: number; overhead: number; net: number };
  homeGames: number;
  /** An ordinary home crowd this season, or the usual gate before one has been played. */
  gate: number;
  /** Prize money if the table finished as it stands. Zero for last place, and before a match has been played. */
  prize: number;
  /** Fees owed, and fees due to the club, on agreed deals that settle this season. */
  owed: number; coming: number;
  /** Wages saved by those sales less wages for those arrivals, from the day the deals settle to season's end. */
  wageChange: number;
  /** The same balance on deals waiting for next season's window. Not in the forecast. */
  later: number;
  /** Cash at season's end with the smallest crowds, no prize and no agreed sale going through, and as things are going. */
  low: number; likely: number;
}

/** The weekly settlements still to be paid this season. */
export const weeksLeft = (s: GameState): number => 52 - Math.floor((dayOfSeason(s) + 1) / 7);

export function outlook(s: GameState): Outlook {
  const id = s.userClub;
  const weeks = weeksLeft(s);
  const income = certainWeekly(s, id), wages = payroll(s, id), overhead = MONEY.weeklyOverhead;
  const homeGames = homeGamesBefore(s, id, YEAR);
  const gates = s.txns.filter((t) => t.clubId === id && t.kind === 'gate' && t.day >= s.season * YEAR).map((t) => t.amount);
  const gate = gates.length ? Math.round(gates.reduce((a, b) => a + b, 0) / gates.length) : MONEY.baseGate;
  const held = commitments(s, id);
  const rows = table(s);
  const at = rows.findIndex((r) => r.clubId === id);
  const paid = s.txns.some((t) => t.key === `prize:${s.season}:${id}`);
  const prize = rows[at].played && !paid ? MONEY.prizePerPlace * (rows.length - 1 - at) : 0;
  const net = income - wages - overhead;
  const leaving = s.bids.filter((b) => b.status === 'agreed' && b.seller === id);
  const sales = leaving.reduce((t, b) => t + b.fee, 0);
  const settles = settlementDay(dayOfSeason(s));
  const now = settles < YEAR;
  // Deals settle before that day's wages are paid.
  const after = now ? 52 - Math.floor(settles / 7) : 0;
  const arriving = after * held.wages, saved = after * leaving.reduce((t, b) => t + (s.people[b.personId].contract?.wage ?? 0), 0);
  const owed = now ? held.fees : 0, coming = now ? sales : 0;
  const base = s.clubs[id].cash + weeks * net - owed - arriving;
  return {
    weeksLeft: weeks, weekly: { income, wages, overhead, net }, homeGames, gate, prize, owed, coming, wageChange: saved - arriving, later: now ? 0 : sales - held.fees,
    low: base + homeGames * certainGate(s, id), likely: base + homeGames * gate + prize + coming + saved,
  };
}

export interface Contracts {
  /** Highest paid first, with each one's share of the wage bill. */
  earners: { person: Person; wage: number; share: number }[];
  lines: Record<Line, { players: number; wages: number }>;
  /** Players and weekly wages by the last season of the contract, soonest first. */
  ends: { season: number; people: Person[]; wages: number }[];
}

export function contracts(s: GameState): Contracts {
  const squad = registered(s, s.userClub);
  const bill = squad.reduce((t, p) => t + p.contract!.wage, 0);
  const lines: Contracts['lines'] = { GK: { players: 0, wages: 0 }, DEF: { players: 0, wages: 0 }, MID: { players: 0, wages: 0 }, FWD: { players: 0, wages: 0 } };
  const ends = new Map<number, Person[]>();
  for (const p of squad) {
    const l = lines[ROLE_LINE[p.role]];
    l.players++; l.wages += p.contract!.wage;
    ends.set(p.contract!.until, [...(ends.get(p.contract!.until) ?? []), p]);
  }
  const byWage = (a: Person, b: Person) => b.contract!.wage - a.contract!.wage || a.id.localeCompare(b.id);
  return {
    earners: [...squad].sort(byWage).map((person) => ({ person, wage: person.contract!.wage, share: bill ? person.contract!.wage / bill : 0 })),
    lines,
    ends: [...ends].sort((a, b) => a[0] - b[0]).map(([season, people]) => ({ season, people: people.sort(byWage), wages: people.reduce((t, p) => t + p.contract!.wage, 0) })),
  };
}
