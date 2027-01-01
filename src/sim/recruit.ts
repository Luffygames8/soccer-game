/** Computer clubs' own market business: approaches for the manager's players, deals among themselves and trialists. */
import { COVERAGE, PHILOSOPHY, POOL, RECRUIT, ROLE_LINE, ROLES, SENIOR_MAX, WINDOWS, type Role, YEAR, OPENING } from './rules';
import type { GameState, Interest, Person } from './types';
import { Rng, clamp } from './rng';
import { age, fullName, ovr } from './ratings';
import { members } from './squad';
import { gbp, spend, spendable, dayOfSeason } from './money';
import { judge, leftForManager, marks, yardstick, type Judgement, type Marks, type Yardstick } from './evidence';
import { lineCounts, wageFor } from './generate';
import { marketFactor } from './media';
import { rivalRules } from './personality';
import { stretched } from './planning';
import { clubsIn, keyTail, leagueIds, sameMarket } from './leagues';
import {
  agreedDeal, beyondLimit, buyerLimit, feeRules, completeSale, declines, move, newBid, priceAt, registered, roundWage, sellError, sellerFloor,
  seniorPlaces, signTrial, signTrialError, valuation, wageAt, wageDemand, windowOpen,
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
  if (rivalRules(s)) { trialDays(s); return; }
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



// ---- Rules 11: clubs recruit to their own plans, on their own days, from public evidence ----

/** The day an unattached youngster's future is first settled, fixed by when they appeared. */
export function trialDay(s: GameState, personId: string): number {
  const at = /^y(\d+)\.(\d+)\./.exec(personId);
  // Anyone without an intake date was in the pool when the career began.
  const entered = at ? Number(at[1]) * YEAR + Number(at[2]) * POOL.midSeasonDay : 0;
  return entered + new Rng(s.seed, 'deadline', personId, entered).int(20, 45);
}

function trialDays(s: GameState): void {
  for (const p of Object.values(s.people)) {
    if (p.squad !== 'pool' || trialDay(s, p.id) !== s.day - 1) continue;
    const rng = new Rng(s.seed, 'recruit-trial', p.id);
    if (!rng.chance(RECRUIT.trialChance)) continue;
    const to = age(p, s.day) <= 18 ? 'academy' : 'senior';
    // Clubs that set store by youth are likelier to move, but not certain to.
    const keen = s.fixtureClubs.filter((c) => c !== s.userClub && sameMarket(s, c, p))
      .map((c) => ({ c, pull: PHILOSOPHY[s.clubs[c].policy].youth + rng.uniform(0, 0.4) }))
      .sort((a, b) => b.pull - a.pull || a.c.localeCompare(b.c));
    const asks = to === 'senior' ? roundWage(wageDemand(s, p)) : 0;
    const taker = keen.find((x) => !signTrialError(s, x.c, p, to) && !beyondLimit(s, x.c, p, asks))?.c;
    if (!taker) continue;
    signTrial(s, taker, p.id, to);
    if (s.dossiers[p.id]) s.inbox.push({ id: `in-rival-${p.id}`, day: s.day, title: `${fullName(p)} signed elsewhere`, body: `${s.clubs[taker].name} moved first. Your report stays on file.`, rank: 2, link: `scout:${p.id}` });
  }
}

/** The two days of each window on which a club does its business. */
export function recruitDates(s: GameState, clubId: string, window: 0 | 1): [number, number] {
  const rng = new Rng(s.seed, 'recruit-day', clubId, s.season, window);
  const open = WINDOWS[window][0];
  return [open + rng.int(2, 12), open + rng.int(14, 25)];
}

export function recruitDay(s: GameState): void {
  if (!windowOpen(s)) return;
  const d = dayOfSeason(s);
  const window: 0 | 1 = d < WINDOWS[1][0] ? 0 : 1;
  let league: Marks | undefined;
  for (const l of leagueIds(s)) {
    const due = clubsIn(s, l).filter((c) => c !== s.userClub && recruitDates(s, c, window).includes(d));
    for (const club of new Rng(s.seed, 'recruit-order', s.day, ...keyTail(l)).shuffle(due)) {
      const deals = s.transfers.length + s.bids.length;
      recruit(s, club, window, league ??= marks(s));
      // A backup waits for the club's second day, and for any more pressing business that day.
      if (s.rules >= 14 && d === recruitDates(s, club, window)[1] && s.transfers.length + s.bids.length === deals) signBackup(s, club, window, league);
    }
  }
}

export interface Need { role: Role; reason: Interest['reason']; severity: number; incumbent: Person | null }

/** What a club sees it is missing: its own squad it knows properly. At most three places, most pressing first. */
export function needs(s: GameState, clubId: string): Need[] {
  const squad = registered(s, clubId);
  const counts = lineCounts(squad);
  const eleven = squad.map(ovr).sort((a, b) => b - a)[10] ?? 0;
  const { policy } = s.clubs[clubId];
  const out: Need[] = [];
  const add = (role: Role, reason: Interest['reason'], severity: number, incumbent: Person | null) => out.push({ role, reason, severity, incumbent });
  for (const role of ROLES) {
    const at = squad.filter((p) => p.role === role).sort((a, b) => ovr(b) - ovr(a) || a.id.localeCompare(b.id));
    const best = at[0] ?? null;
    const line = ROLE_LINE[role];
    if (!best || counts[line] < COVERAGE[line]) add(role, 'gap', (counts[line] < COVERAGE[line] ? 1 : 0.8) - at.length / 100, best);
    if (!best) continue;
    if (best.contract!.until <= s.season) add(role, 'expiry', 0.6, best);
    if (age(best, s.day) >= (role === 'GK' ? 33 : 31)) add(role, 'age', policy === 'veteran' ? 0.7 : 0.5, best);
    if (ovr(best) < eleven + 1) add(role, 'upgrade', (policy === 'challenger' ? 0.75 : 0.4) + (eleven - ovr(best)) / 100, best);
    if (policy === 'academy' || policy === 'trader') add(role, 'prospect', (policy === 'academy' ? 0.65 : 0.5) - ovr(best) / 1000, best);
  }
  const taken = new Set<Role>();
  const lines = new Set<string>();
  return out.sort((a, b) => b.severity - a.severity || ROLES.indexOf(a.role) - ROLES.indexOf(b.role))
    // One entry a place, and one gap a line: two names for the same shortage help nobody.
    .filter((n) => {
      if (taken.has(n.role) || (n.reason === 'gap' && lines.has(ROLE_LINE[n.role]))) return false;
      if (n.reason === 'gap') lines.add(ROLE_LINE[n.role]);
      taken.add(n.role);
      return true;
    }).slice(0, RECRUIT.needs);
}

export interface Target { person: Person; judgement: Judgement; score: number }

const unit = (v: number) => clamp(v, -1, 1);

/** The players a club rates for one need, best first. Only public evidence about outsiders goes in. */
export function shortlist(s: GameState, clubId: string, need: Need, skip: ReadonlySet<string>, y: Yardstick = yardstick(s, clubId), want: (p: Person, j: Judgement) => boolean = () => true): Target[] {
  const club = s.clubs[clubId];
  const plan = PHILOSOPHY[club.policy];
  // Two clubs with one policy still do not weigh a player quite alike.
  const style = new Rng(s.seed, 'recruit-style', clubId);
  const w = {
    now: plan.now * style.uniform(0.7, 1.3), youth: plan.youth * style.uniform(0.7, 1.3), experience: plan.experience * style.uniform(0.7, 1.3),
    resale: plan.resale * style.uniform(0.7, 1.3), cost: plan.cost * style.uniform(0.7, 1.3) * (stretched(s, clubId) ? 2 : 1), need: plan.need,
  };
  const money = Math.max(1, spendable(s, clubId).fee);
  const own = need.incumbent ? ovr(need.incumbent) : 0;
  // Nobody a club let go at the turn of the season is taken back in its first window, expired or released.
  const released = new Set(dayOfSeason(s) <= WINDOWS[0][1]
    ? s.transfers.filter((t) => t.from === clubId && !t.to && t.day >= s.season * YEAR - 1).map((t) => t.personId) : []);
  const out: Target[] = [];
  for (const p of Object.values(s.people)) {
    if ((p.squad !== 'senior' && p.squad !== 'free') || p.clubId === clubId || p.temporary || skip.has(p.id) || released.has(p.id)) continue;
    const natural = p.role === need.role;
    if (!natural && !p.secondary.includes(need.role)) continue;
    if (need.reason === 'depth' && (p.clubId || !natural)) continue;
    const years = age(p, s.day);
    if (leftForManager(s, clubId, p, false)) continue;
    if (years < 17 || (need.reason === 'prospect' && years > 21) || !sameMarket(s, clubId, p) || agreedDeal(s, p.id)) continue;
    if (marketFactor(s, clubId, p).standing < club.minStanding) continue;
    const j = judge(s, clubId, p, y);
    if (!want(p, j)) continue;
    const level = j.level - (natural ? 0 : 3);
    const safe = level - plan.doubt * j.spread * 0.25;
    if (need.reason === 'gap' && level < 50) continue;
    if (need.reason === 'upgrade' && safe < own + 1) continue;
    if ((need.reason === 'age' || need.reason === 'expiry') && (level < own - 4 || years > age(need.incumbent!, s.day) - 3)) continue;
    const price = p.clubId ? priceAt(s, p, j.level) : 0;
    const score = 0.6 * unit((level - y.mean + 4) / 10) + w.now * unit((level - own) / 8) + w.youth * unit((24 - years) / 6)
      + w.experience * unit((years - 25) / 5) + w.resale * unit((27 - years) / 7) * (0.5 + j.confidence / 2)
      - w.cost * clamp(price / money, 0, 1.5) + w.need * need.severity - plan.doubt * j.spread / 30;
    out.push({ person: p, judgement: j, score });
  }
  return out.sort((a, b) => b.score - a.score || a.person.id.localeCompare(b.person.id)).slice(0, RECRUIT.shortlist);
}

type Outcome = 'signed' | 'bid' | NonNullable<Interest['walk']>;

/** Put a club's interest to a player and whoever holds him. Their real terms only come out now. */
function approach(s: GameState, clubId: string, { person: p, judgement: j }: Target, need: Need, offersLeft: number): Outcome {
  const club = s.clubs[clubId];
  if (declines(s, p, clubId)) return 'player';
  const wage = roundWage(wageDemand(s, p) * (p.clubId ? 1.1 : 1));
  if (wage > Math.max(wageAt(s, p, j.level + j.spread), wageFor(50)) * 1.25) return 'wages';
  const m = spendable(s, clubId, wage);
  if (m.wageRoom < 0) return 'wages';
  if (!p.clubId) {
    // A youngster who aged out of the pool still carries his development cost. It is paid once, as the manager pays it.
    const cost = p.cost ?? 0;
    if (cost > m.fee || beyondLimit(s, clubId, p, wage)) return 'price';
    if (cost) {
      spend(s, clubId, cost, `trial:${p.id}:${s.day}`, 'transfer', `Development cost for ${fullName(p)}`);
      club.board -= cost;
    }
    move(s, p, clubId, 'senior', cost);
    p.contract = { wage, until: s.season + 2 };
    // From rules 14 the manager hears of it when he had a file on him, as he does for a trialist.
    if (s.rules >= 14 && s.dossiers[p.id]) s.inbox.push({ id: `in-rival-${p.id}-${s.day}`, day: s.day, title: `${fullName(p)} signed elsewhere`, body: `${club.name} moved first. Your report stays on file.`, rank: 2, link: `scout:${p.id}` });
    return 'signed';
  }
  if (sellError(s, p)) return 'unavailable';
  const value = valuation(s, clubId, p).value;
  const limit = buyerLimit(s, clubId, wage);
  const reason = `${club.short} want ${need.reason === 'prospect' ? 'a young' : 'a'} ${need.role}`;
  if (p.clubId === s.userClub) {
    if (offersLeft <= 0 || s.bids.some((b) => b.personId === p.id && b.buyer === clubId && b.status === 'open')) return 'unavailable';
    const ceiling = Math.min(value, limit);
    const token = priceAt(s, p, j.level) * 0.75;
    // The offer is the buyer's own figure. A token one is not made.
    if (ceiling < token) return 'price';
    let fee = ceiling, firm = false;
    if (feeRules(s)) {
      const share = new Rng(s.seed, 'opening', s.season, s.day, clubId, p.id).uniform(...OPENING);
      const open = Math.floor((ceiling * share) / 1000) * 1000;
      const least = Math.min(ceiling, Math.ceil(token));
      fee = Math.max(open, least);
      // Held up by the least a serious offer can be: the buyer has no real room above it.
      firm = least >= open;
    }
    const offer = newBid(s, clubId, p, fee, wage, reason);
    if (firm) offer.firm = true;
    s.inbox.push({ id: `in-bid-${s.serial}`, day: s.day, title: `${club.short} bid ${gbp(fee)}`, body: `For ${fullName(p)}. You have 10 days to answer before it lapses.`, rank: 1, link: `player:${p.id}` });
    return 'bid';
  }
  const floor = sellerFloor(s, p);
  if (floor > Math.min(value, limit)) return 'price';
  const bid = newBid(s, clubId, p, floor, wage, reason);
  completeSale(s, bid);
  return bid.status === 'completed' ? 'signed' : 'unavailable';
}

/** One club's day of business: the most pressing need it can actually fill, and no more than one deal. */
export function recruit(s: GameState, clubId: string, window: 0 | 1, league: Marks = marks(s)): void {
  const here = () => (s.interest ?? []).filter((x) => x.season === s.season && x.window === window);
  const mine = () => here().filter((x) => x.clubId === clubId);
  if (seniorPlaces(s, clubId) >= SENIOR_MAX) return;
  let y: Yardstick | undefined;
  for (const need of needs(s, clubId)) {
    let row = mine().find((x) => x.role === need.role);
    if (row && (row.status === 'signed' || row.status === 'bid')) continue;
    if (!row) {
      if (mine().length >= RECRUIT.needs) continue;
      row = { id: `${s.season}:${window}:${clubId}:${need.role}`, season: s.season, window, day: s.day, clubId, role: need.role, personId: null, tried: [], reason: need.reason, status: 'watching' };
      (s.interest ??= []).push(row);
    }
    const tried = new Set(mine().flatMap((x) => x.tried));
    for (const target of shortlist(s, clubId, need, tried, y ??= yardstick(s, clubId, league)).slice(0, RECRUIT.tries)) {
      const offers = RECRUIT.offers - here().filter((x) => x.status === 'bid').length;
      const outcome = approach(s, clubId, target, need, offers);
      Object.assign(row, { day: s.day, personId: target.person.id, reason: need.reason });
      row.tried.push(target.person.id);
      if (outcome === 'signed' || outcome === 'bid') { row.status = outcome; delete row.walk; return; }
      row.status = 'walked';
      row.walk = outcome;
    }
  }
}

/** The places where a club's second choice is missing or far behind its first, worst first. Keepers only until it has a spare. */
export function backupNeeds(s: GameState, clubId: string): { role: Role; second: number }[] {
  const squad = registered(s, clubId), { behind, keepers } = RECRUIT.backup;
  return ROLES.flatMap((role) => {
    const [first, second] = squad.filter((p) => p.role === role).map(ovr).sort((a, b) => b - a);
    if (first === undefined || (second !== undefined && first - second < behind)) return [];
    if (role === 'GK' && squad.filter((p) => p.role === 'GK').length > keepers) return [];
    return [{ role, second: second ?? 0, short: first - (second ?? 0) }];
  }).sort((a, b) => b.short - a.short || ROLES.indexOf(a.role) - ROLES.indexOf(b.role)).map(({ role, second }) => ({ role, second }));
}

/** Rules 14: a club with room, and money to spare, may add one backup a window from the players without a club. */
function signBackup(s: GameState, clubId: string, window: 0 | 1, league: Marks): void {
  const { level, squad } = RECRUIT.backup;
  const mine = (s.interest ?? []).filter((x) => x.season === s.season && x.window === window && x.clubId === clubId);
  if (seniorPlaces(s, clubId) >= squad || stretched(s, clubId) || mine.some((x) => x.reason === 'depth')) return;
  const y = yardstick(s, clubId, league);
  const skip = new Set(mine.flatMap((x) => x.tried));
  for (const { role, second } of backupNeeds(s, clubId)) {
    // A place already on this window's list has had its answer.
    if (mine.some((x) => x.role === role)) continue;
    const need: Need = { role, reason: 'depth', severity: 0.2, incumbent: null };
    const targets = shortlist(s, clubId, need, skip, y, (_, j) => j.level >= Math.max(level, second + 2));
    if (!targets.length) continue;
    const row: Interest = { id: `${s.season}:${window}:${clubId}:${role}`, season: s.season, window, day: s.day, clubId, role, personId: null, tried: [], reason: 'depth', status: 'watching' };
    (s.interest ??= []).push(row);
    for (const target of targets.slice(0, RECRUIT.tries)) {
      const outcome = approach(s, clubId, target, need, 0);
      row.personId = target.person.id;
      row.tried.push(target.person.id);
      if (outcome === 'signed') { row.status = 'signed'; delete row.walk; return; }
      row.status = 'walked';
      row.walk = outcome as Interest['walk'];
    }
    return;
  }
}

export interface PublicInterest {
  id: string; clubId: string; role: Role; reason: Exclude<Interest['reason'], 'depth'> | 'cover'; day: number;
  status: 'looking' | 'offer' | 'signed' | 'no agreement';
  /** Named only once there is an offer or a signing to see. */
  personId: string | null;
}

/**
 * What anyone can read about other clubs' business this season, newest first. Why talks failed and who was
 * merely considered are not public: both follow a club's private judgement. Nor is a search for a backup, which would say
 * how far a club's second choice is behind its first: only the signing is, as made for cover.
 */
export function publicInterest(s: GameState): PublicInterest[] {
  return (s.interest ?? []).filter((x) => x.season === s.season && (x.reason !== 'depth' || x.status === 'signed')).map((x): PublicInterest => {
    // An offer to the manager is followed to what became of it.
    const bid = x.status === 'bid' ? s.bids.find((b) => b.buyer === x.clubId && b.personId === x.personId && b.day === x.day)?.status : undefined;
    const status = x.status === 'watching' ? 'looking' : x.status === 'signed' || bid === 'completed' ? 'signed'
      : x.status === 'bid' && (bid === 'open' || bid === 'agreed') ? 'offer' : 'no agreement';
    return { id: x.id, clubId: x.clubId, role: x.role, reason: x.reason === 'depth' ? 'cover' : x.reason, day: x.day, status, personId: status === 'offer' || status === 'signed' ? x.personId : null };
  }).sort((a, b) => b.day - a.day || a.id.localeCompare(b.id));
}
