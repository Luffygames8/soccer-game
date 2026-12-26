import { MONEY, POUND, YEAR } from './rules';
import type { GameState } from './types';
import { members } from './squad';

export const gbp = (pence: number): string => {
  const v = pence / POUND, sign = v < 0 ? '-' : '';
  const a = Math.abs(v);
  if (a >= 1e6) return `${sign}£${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')}m`;
  if (a >= 1e3) return `${sign}£${(a / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
  return `${sign}£${Math.round(a)}`;
};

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

/** What can be spent after reserving eight weeks of payroll and overhead. */
export function spendable(s: GameState, clubId: string, extraWage = 0): { cash: number; fee: number; wageRoom: number } {
  const c = s.clubs[clubId];
  const wages = payroll(s, clubId) + extraWage;
  const free = Math.max(0, c.cash - 8 * (wages + MONEY.weeklyOverhead));
  return { cash: free, fee: Math.min(free, Math.max(0, c.board)), wageRoom: MONEY.wageCap - wages };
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
