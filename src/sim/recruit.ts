/** Computer clubs' own market business: approaches for the manager's players, deals among themselves and trialists. */
import { SENIOR_MAX, WINDOWS, type Role, YEAR } from './rules';
import type { GameState } from './types';
import { Rng, clamp } from './rng';
import { age, fullName, ovr } from './ratings';
import { members } from './squad';
import { gbp, spendable, dayOfSeason } from './money';
import { clubsIn, keyTail, leagueIds, sameMarket } from './leagues';
import {
  agreedDeal, completeSale, declines, move, newBid, roundWage, sellError, sellerFloor, seniorPlaces, signTrial,
  signTrialError, valuation, wageDemand,
} from './market';

function weakestRole(s: GameState, clubId: string): { role: Role; level: number } {
  const squad = members(s, clubId, 'senior');
  const roles: Role[] = ['GK', 'CB', 'FB', 'DM', 'CM', 'AM', 'W', 'ST'];
  return roles.map((role) => ({ role, level: Math.max(0, ...squad.filter((p) => p.role === role).map(ovr)) }))
    .sort((a, b) => a.level - b.level)[0];
}

/** AI clubs approach for the user's players. One approach per club per window. */
export function approachUser(s: GameState): void {
  const windowIndex = dayOfSeason(s) < 100 ? 0 : 1;
  const mine = members(s, s.userClub, 'senior').filter((p) => !sellError(s, p));
  const buyers = new Rng(s.seed, 'buyers', s.season, windowIndex).shuffle(s.fixtureClubs.filter((c) => c !== s.userClub));
  let made = 0;
  for (const buyer of buyers) {
    if (made >= 2) break;
    const club = s.clubs[buyer];
    const squad = members(s, buyer, 'senior');
    if (seniorPlaces(s, buyer) >= SENIOR_MAX) continue;
    const options = mine.map((p) => {
      const v = valuation(s, buyer, p);
      const incumbent = Math.max(0, ...squad.filter((x) => x.role === p.role).map(ovr));
      const growth = age(p, s.day) <= 21 ? 8 : age(p, s.day) >= 30 ? -6 : 0;
      const weight = club.policy === 'academy' ? 2 : club.policy === 'challenger' ? 0.5 : 1;
      return { p, v, fit: v.estimate - incumbent + growth * weight };
    }).filter((x) => x.fit > 2 && x.v.standing >= club.minStanding && !declines(s, x.p, buyer) && !s.bids.some((b) => b.personId === x.p.id && b.status === 'open'))
      .sort((a, b) => b.fit - a.fit);
    const pick = options[0];
    if (!pick) continue;
    const wage = roundWage(wageDemand(s, pick.p) * 1.2);
    const m = spendable(s, buyer, wage);
    const fee = Math.min(pick.v.value, m.fee);
    if (m.wageRoom < 0 || fee < sellerFloor(s, pick.p) * 0.75) continue;
    newBid(s, buyer, pick.p, fee, wage, `${club.short} see them improving their ${pick.p.role} options`);
    s.inbox.push({ id: `in-bid-${s.serial}`, day: s.day, title: `${club.short} bid ${gbp(fee)}`, body: `For ${fullName(pick.p)}. You have 10 days to answer before it lapses.`, rank: 1, link: `player:${pick.p.id}` });
    made++;
  }
}

/** AI-to-AI business: fill the weakest role from unattached players or another AI club. */
export function aiWindow(s: GameState): void {
  for (const league of leagueIds(s)) leagueWindow(s, league);
}

function leagueWindow(s: GameState, league: string): void {
  for (const buyer of new Rng(s.seed, 'aiwindow', s.day, ...keyTail(league)).shuffle(clubsIn(s, league).filter((c) => c !== s.userClub))) {
    const club = s.clubs[buyer];
    if (seniorPlaces(s, buyer) >= SENIOR_MAX) continue;
    const need = weakestRole(s, buyer);
    // A club that rebuilt short of money does not take back, this window, a player it let go then. Only
    // those releases are dated the first day of the season; ordinary expiries are dated the day before.
    const released = new Set(dayOfSeason(s) <= WINDOWS[0][1]
      ? s.transfers.filter((t) => t.from === buyer && !t.to && t.day === s.season * YEAR).map((t) => t.personId) : []);
    const candidates = Object.values(s.people)
      .filter((p) => p.role === need.role && p.clubId !== buyer && p.clubId !== s.userClub && (p.squad === 'senior' || p.squad === 'free') && !p.temporary && !agreedDeal(s, p.id) && !released.has(p.id) && sameMarket(s, buyer, p) && !declines(s, p, buyer))
      .map((p) => ({ p, v: valuation(s, buyer, p) }))
      .filter((x) => x.v.estimate >= need.level + 3 && x.v.standing >= club.minStanding)
      .sort((a, b) => b.v.estimate - a.v.estimate || a.p.id.localeCompare(b.p.id))
      .slice(0, 5);
    for (const { p, v } of candidates) {
      const wage = roundWage(wageDemand(s, p) * 1.1);
      const m = spendable(s, buyer, wage);
      if (m.wageRoom < 0) continue;
      if (p.squad === 'free') {
        move(s, p, buyer, 'senior', 0);
        p.contract = { wage, until: s.season + 2 };
        break;
      }
      const floor = sellerFloor(s, p);
      const fee = clamp(floor, 0, v.value);
      if (v.value < floor || m.fee < fee || sellError(s, p)) continue;
      completeSale(s, newBid(s, buyer, p, fee, wage, `${club.short} strengthened at ${need.role}`));
      break;
    }
  }
}

/** A rival may take a trialist whose deadline has passed. */
export function rivalSignings(s: GameState): void {
  for (const p of Object.values(s.people)) {
    if (p.squad !== 'pool' || !p.poolDeadline || s.day <= p.poolDeadline) continue;
    const rng = new Rng(s.seed, 'rival', p.id, p.poolDeadline);
    delete p.poolDeadline;
    if (!rng.chance(0.6)) continue;
    const clubs = rng.shuffle(s.fixtureClubs.filter((c) => c !== s.userClub));
    const to = age(p, s.day) <= 18 ? 'academy' : 'senior';
    const taker = clubs.find((c) => !signTrialError(s, c, p, to));
    if (!taker) continue;
    signTrial(s, taker, p.id, to);
    if (s.dossiers[p.id]) s.inbox.push({ id: `in-rival-${p.id}`, day: s.day, title: `${fullName(p)} signed elsewhere`, body: `${s.clubs[taker].name} moved first. Your report stays on file.`, rank: 2, link: `scout:${p.id}` });
  }
}


