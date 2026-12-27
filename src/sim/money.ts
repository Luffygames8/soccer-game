import { MONEY, POUND, WINDOWS, YEAR } from './rules';
import type { GameState } from './types';
import { members } from './squad';

export const gbp = (pence: number): string => {
  const v = pence / POUND, sign = v < 0 ? '-' : '';
  const a = Math.abs(v);
  if (a >= 1e6) return `${sign}£${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')}m`;
  if (a >= 1e3) return `${sign}£${(a / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
  return `${sign}£${Math.round(a)}`;
};

/** A fee or wage as a deal may hold it: whole pence, never negative. Ledger amounts are signed and are not this. */
export const isPrice = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
/** Money a club can expect every season. Transfers, prizes and one-off projects are not, so no allowance is built on them. */
export const isRecurring = (kind: string): boolean => kind !== 'transfer' && kind !== 'prize' && kind !== 'project';

/** Wages the club has taken on itself. Match-day cover is left out, so it cannot cancel a signed agreement. */
const standing = (s: GameState, clubId: string): number =>
  members(s, clubId, 'senior').reduce((t, p) => t + (p.temporary ? 0 : p.contract?.wage ?? 0), 0);
export const payroll = (s: GameState, clubId: string): number =>
  members(s, clubId, 'senior').reduce((t, p) => t + (p.contract?.wage ?? 0), 0);

export function post(s: GameState, clubId: string, amount: number, key: string, kind: string, note: string): boolean {
  if (s.done[`txn:${key}`]) return false;
  s.done[`txn:${key}`] = true;
  s.clubs[clubId].cash += amount;
  s.txns.push({ key, day: s.day, clubId, amount, kind, note });
  return true;
}
export const spend = (s: GameState, clubId: string, amount: number, key: string, kind: string, note: string) =>
  post(s, clubId, -amount, key, kind, note);

type Deal = { id: string; seq?: number };
/** Agreement order. Deals from older saves carry no number and count as the earliest. */
export const dealOrder = (x: Deal): number => x.seq ?? Number(x.id.slice(1)) - 1e9;

/**
 * Fees, wages and squad places already promised to agreed deals that have not settled.
 * Derived from the deals themselves, so a hold exists exactly once and ends when its deal does.
 * Revalidating an agreed deal counts only those agreed before it, so two old overcommitted
 * deals cannot block each other.
 */
export function commitments(s: GameState, clubId: string, except?: string): { fees: number; wages: number; places: number } {
  const all = [
    ...s.bids.filter((b) => b.status === 'agreed' && b.buyer === clubId),
    ...(s.signings ?? []).filter((x) => x.status === 'queued' && x.clubId === clubId),
  ];
  const own = all.find((x) => x.id === except);
  const held = own ? all.filter((x) => dealOrder(x) < dealOrder(own)) : all;
  return { fees: held.reduce((t, x) => t + x.fee, 0), wages: held.reduce((t, x) => t + x.wage, 0), places: held.length };
}

/** What can be spent after reserving eight weeks of payroll and overhead, and every agreed deal. */
export function spendable(s: GameState, clubId: string, extraWage = 0, except?: string): { cash: number; fee: number; wageRoom: number } {
  const c = s.clubs[clubId];
  const held = commitments(s, clubId, except);
  const wages = standing(s, clubId) + held.wages + extraWage;
  const free = Math.max(0, c.cash - 8 * (wages + MONEY.weeklyOverhead) - held.fees);
  return { cash: free, fee: Math.min(free, Math.max(0, c.board - held.fees)), wageRoom: MONEY.wageCap - wages };
}

/** The next day, counted from the start of this season, on which a waiting deal can be paid. */
export const settlementDay = (day: number): number =>
  WINDOWS.some(([open, close]) => day + 1 >= open && day + 1 <= close) ? day + 1 : WINDOWS.find(([open]) => open > day)?.[0] ?? YEAR;

/** The smallest a home gate can be: the only gate money worth counting on. */
export const certainGate = (s: GameState, clubId: string): number => Math.round(MONEY.baseGate * Math.min(0.6, s.clubs[clubId].capacity / 10000));

/** Home matches already scheduled and still to play before this day of the season. */
export const homeGamesBefore = (s: GameState, clubId: string, end: number): number =>
  s.fixtures.filter((f) => f.season === s.season && f.home === clubId && !f.result && f.day < s.season * YEAR + end).length;

/** Weekly income that does not depend on matches. */
export const certainWeekly = (s: GameState, clubId: string): number =>
  MONEY.weeklyDistribution + Math.round(MONEY.weeklySponsorBase * s.clubs[clubId].sponsor);

/** How much cash certain income leaves unpaid, at this weekly cost, before this day of the season. */
export function shortfallBefore(s: GameState, clubId: string, weekly: number, end: number): number {
  // Weeks still to be paid: the one ending today, if today ends one, has already been settled.
  const weeks = Math.max(0, Math.floor(end / 7) - Math.floor((dayOfSeason(s) + 1) / 7));
  return Math.max(0, weeks * (weekly - certainWeekly(s, clubId)) - homeGamesBefore(s, clubId, end) * certainGate(s, clubId));
}

/**
 * Why taking on this extra weekly wage, and paying this much now or later, would leave agreed deals
 * unpayable. Nothing to protect means nothing to refuse, and a wage cut is always welcome. Surplus
 * income is not counted in advance; a projected deficit is. `waiting` checks a deal that will itself
 * sit until a window opens, so it applies even when nothing else is agreed.
 */
export function fundingError(s: GameState, clubId: string, extraWage: number, outlay = 0, except?: string, waiting = false): string | null {
  const held = commitments(s, clubId, except);
  if (!waiting && (!held.places || (extraWage <= 0 && outlay <= 0))) return null;
  if (outlay <= fundedOutlay(s, clubId, extraWage, except)) return null;
  return held.places ? 'That money is needed for the deals already agreed' : 'The wages due before the window would leave too little to pay the fee';
}

/** The largest fee or cost that certain income still covers when the next window opens. */
export function fundedOutlay(s: GameState, clubId: string, extraWage: number, except?: string): number {
  const held = commitments(s, clubId, except);
  const weekly = standing(s, clubId) + held.wages + extraWage + MONEY.weeklyOverhead;
  return s.clubs[clubId].cash - held.fees - 8 * weekly - shortfallBefore(s, clubId, weekly, settlementDay(dayOfSeason(s)));
}

export function weeklySettlement(s: GameState, week: number): void {
  for (const c of Object.values(s.clubs)) {
    const key = `${c.id}:${s.season}:${week}`;
    post(s, c.id, MONEY.weeklyDistribution, `dist:${key}`, 'distribution', 'Competition distribution');
    post(s, c.id, Math.round(MONEY.weeklySponsorBase * c.sponsor), `spon:${key}`, 'sponsor', 'Sponsorship');
    spend(s, c.id, payroll(s, c.id), `wage:${key}`, 'wages', 'Senior wages');
    spend(s, c.id, MONEY.weeklyOverhead, `over:${key}`, 'overhead', 'Staff, academy and venue');
  }
}

export const dayOfSeason = (s: GameState): number => s.day - s.season * YEAR;
