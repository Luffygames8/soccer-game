import { ACADEMY_PLACES, COVERAGE, ROLE_LINE, SENIOR_MAX, WAGE_PAUSE, SENIOR_MIN, WINDOWS, type Role, YEAR } from './rules';
import { joinedAcademy } from './careers';
import { fairTalks, moveRefusal, refusedKey, renewalRefusal, walkedOut } from './personality';
import type { Bid, GameState, Person, Signing } from './types';
import { Rng, clamp } from './rng';
import { age, fullName, ovr } from './ratings';
import { members } from './squad';
import { commitments, dealOrder, fundedOutlay, fundingError, gbp, isPrice, post, spend, spendable, dayOfSeason } from './money';
import { wageFor, lineCounts } from './generate';
import { marketFactor, pleaKey, transferPlea } from './media';
import { addMilestone } from './milestones';
import { DOMESTIC, canBuy, clubsIn, keyTail, leagueIds, leagueOf, sameMarket } from './leagues';

export const windowOpen = (s: GameState): boolean => WINDOWS.some(([a, b]) => dayOfSeason(s) >= a && dayOfSeason(s) <= b);

/** Senior players holding a permanent place: temporary cover does not. */
export const registered = (s: GameState, clubId: string): Person[] => members(s, clubId, 'senior').filter((p) => !p.temporary);
/** Senior places taken, counting players who have agreed to arrive. */
export const seniorPlaces = (s: GameState, clubId: string, except?: string): number =>
  registered(s, clubId).length + commitments(s, clubId, except).places;
/** Has this player already agreed to a move that has not happened yet? */
export const agreedDeal = (s: GameState, personId: string, except?: string): boolean =>
  s.bids.some((b) => b.status === 'agreed' && b.personId === personId && b.id !== except)
  || (s.signings ?? []).some((x) => x.status === 'queued' && x.personId === personId && x.id !== except);
/**
 * Senior squad without those who have agreed to leave it. Revalidating a deal counts only the
 * departures agreed before it, the same order in which money is claimed.
 */
function staying(s: GameState, clubId: string, except?: string): Person[] {
  const leaving = s.bids.filter((b) => b.status === 'agreed' && b.seller === clubId);
  const own = leaving.find((b) => b.id === except);
  const gone = new Set(leaving.filter((b) => !own || dealOrder(b) < dealOrder(own)).map((b) => b.personId));
  return registered(s, clubId).filter((p) => !gone.has(p.id));
}

const ageFactor = (years: number) => (years <= 21 ? 1.1 : years <= 27 ? 1 : years <= 31 ? 0.75 : 0.45);

/** The level a club believes a player is at. The hidden ceiling is never read here. */
export function perceived(s: GameState, clubId: string, p: Person): number {
  return ovr(p) + (p.clubId === clubId ? 0 : new Rng(s.seed, 'view', clubId, p.id, s.season).uniform(-3, 3));
}

const anchor = (r: number) => 1_200_000 * 100 * 1.115 ** (r - 64);

export function valuation(s: GameState, buyer: string, p: Person): { value: number; estimate: number; appeal: number; market: number; standing: number } {
  const r = perceived(s, buyer, p);
  const years = age(p, s.day);
  const same = members(s, buyer, 'senior').filter((x) => x.role === p.role && x.id !== p.id).map(ovr);
  const best = same.length ? Math.max(...same) : 0;
  const need = r - best >= 3 ? 1.15 : r - best <= -5 ? 0.85 : 1;
  // Upside comes from age and visible minutes, not from any hidden peak.
  const upside = years <= 21 ? 1.2 : years <= 24 ? 1.1 : 1;
  const m = marketFactor(s, buyer, p);
  return { value: Math.round((anchor(r) * ageFactor(years) * upside * need * m.market) / 100_000) * 100_000, estimate: Math.round(r), ...m };
}

export const sellerFloor = (s: GameState, p: Person): number => priceAt(s, p, ovr(p));

/**
 * What a club would want for a player of this ability, given what anyone can see: age, contract, cover and
 * news. Screens pass only a scout's estimate; the seller's real threshold passes the true ability.
 */
export function priceAt(s: GameState, p: Person, ability: number): number {
  if (!p.clubId || !p.contract) return 0;
  const left = p.contract.until - s.season;
  const contract = left < 1 ? 0.7 : left <= 2 ? 1 : 1.15;
  const counts = lineCounts(members(s, p.clubId, 'senior'));
  const cover = counts[ROLE_LINE[p.role]] <= COVERAGE[ROLE_LINE[p.role]] ? 1.6 : 1;
  const plea = s.done[pleaKey(s, p.id)] ? 0.9 : 1;
  return Math.round((anchor(ability) * ageFactor(age(p, s.day)) * contract * cover * plea) / 100_000) * 100_000;
}

export const wageDemand = (s: GameState, p: Person): number => wageAt(s, p, ovr(p));
export const wageAt = (s: GameState, p: Person, ability: number): number =>
  Math.max(wageFor(ability) * (age(p, s.day) <= 19 ? 0.5 : age(p, s.day) <= 21 ? 0.7 : 0.95), 300 * 100);
export const roundWage = (w: number): number => Math.round(w / 5000) * 5000;

function cancelled(s: GameState, p: Person, dealId: string): void {
  s.inbox.push({ id: `in-off-${dealId}`, day: s.day, rank: 1, link: `player:${p.id}`, title: `${fullName(p)}: agreed deal off`, body: 'The player is no longer available. The money and wage set aside are released.' });
}

/** Every registration change goes through here, so it happens once and is traceable. */
export function move(s: GameState, p: Person, to: string | null, squad: Person['squad'], fee: number): void {
  const from = p.clubId;
  if (from !== to) {
    // The opening squad's youngsters have no arrival on record: note their membership as they leave.
    if (p.squad === 'academy' && !s.milestones.some((m) => m.personId === p.id && m.clubId === from && (m.type === 'signed' || m.type === 'academy' || m.type === 'professional'))) joinedAcademy(s, p, 'Was in');
    s.transfers.push({ day: s.day, personId: p.id, from, to, fee });
    delete p.chances;
    delete p.skillStart;
    for (const pr of s.promises) if (pr.personId === p.id && pr.status === 'open') { pr.status = 'broken'; }
    // Any other deal for this player ends here, which releases whatever it was holding.
    for (const b of s.bids) if (b.personId === p.id && (b.status === 'open' || b.status === 'agreed')) {
      if (b.status === 'agreed' && (b.buyer === s.userClub || b.seller === s.userClub)) cancelled(s, p, b.id);
      b.status = 'withdrawn'; b.reason = 'Player moved';
    }
    for (const x of s.signings ?? []) if (x.personId === p.id && x.status === 'queued') {
      if (x.clubId === s.userClub) cancelled(s, p, x.id);
      x.status = 'cancelled'; x.reason = 'Player moved';
    }
    // Temporary status belongs to one spell at one club.
    delete p.temporary;
    s.lineup = s.lineup.map((id) => (id === p.id ? null : id));
    for (const c of Object.values(s.clubs)) if (c.captainId === p.id) c.captainId = null;
    p.recent = { form: [], minutes: [] };
    p.trust = 50;
    p.focus = null;
    // A plan belongs to one spell at one club.
    delete p.planOwn;
    delete p.retrain;
  }
  p.clubId = to;
  p.squad = squad;
  if (to) {
    // Registration follows the club. An unattached player stays in the market they left.
    const league = leagueOf(s, to);
    if (league === DOMESTIC) delete p.league; else p.league = league;
  }
  if (!to) p.contract = null;
  p.unattachedSeasons = 0;
  delete p.poolDeadline;
  delete p.cost;
}

const ABROAD = 'They play in another league';

/** Checks shared by signing now and agreeing to sign later. */
function trialChecks(s: GameState, clubId: string, p: Person, to: 'senior' | 'academy', except?: string, asked?: number): string | null {
  if (!p || (p.squad !== 'pool' && p.squad !== 'free')) return 'No longer available';
  if (!sameMarket(s, clubId, p)) return ABROAD;
  if (agreedDeal(s, p.id, except)) return 'Already agreed to join a club';
  if (!isPrice(p.cost ?? 0)) return 'The terms are not valid';
  const fee = p.cost ?? 0;
  const years = age(p, s.day);
  if (to === 'academy') {
    if (years > 18) return 'Too old for the academy';
    if (members(s, clubId, 'academy').length >= ACADEMY_PLACES) return 'Academy is full: promote or release a prospect first';
    if (spendable(s, clubId, 0, except).fee < fee) return `Not enough transfer money for the ${gbp(fee)} development cost`;
    return fundingError(s, clubId, 0, fee, except);
  }
  if (years < 17) return 'Too young for a senior contract';
  if (seniorPlaces(s, clubId, except) >= SENIOR_MAX) return 'Senior squad is full';
  const wage = asked ?? roundWage(wageDemand(s, p));
  const m = spendable(s, clubId, wage, except);
  if (m.wageRoom < 0) return 'No room under the weekly wage cap';
  if (m.fee < fee) return `Not enough transfer money for the ${gbp(fee)} development cost`;
  return fundingError(s, clubId, wage, fee, except);
}

/** A player who walked out does not come straight back to that club, whoever runs it. */
const noReturn = (s: GameState, clubId: string, p: Person): string | null => {
  if (!p || !walkedOut(s, clubId, p.id)) return null;
  const until = s.done[refusedKey(s.season, clubId, p.id)] ? 'this season or next' : 'this season';
  return `They would not sign again, and will not come back ${until}`;
};

/** `lastResort` is squad cover's exception, for a side that would not otherwise be legal. */
export function signTrialError(s: GameState, clubId: string, p: Person, to: 'senior' | 'academy', lastResort = false): string | null {
  const why = trialChecks(s, clubId, p, to) ?? (lastResort ? null : noReturn(s, clubId, p));
  if (why) return why;
  if (to === 'senior' && !windowOpen(s)) return 'Senior registration is closed until the next transfer window';
  return null;
}

/**
 * What rules a signing out before terms are discussed. It ignores the wage asked, which follows hidden
 * ability, so a screen can grey out a button without giving that away.
 */
export const publicSignError = (s: GameState, clubId: string, p: Person, to: 'senior' | 'academy', wage = 0): string | null =>
  trialChecks(s, clubId, p, to, undefined, wage)
    ?? noReturn(s, clubId, p)
    // Agreed outside a window, the fee must also survive the wait.
    ?? (to === 'senior' && !windowOpen(s) ? fundingError(s, clubId, wage, p.cost ?? 0, undefined, true) : null);

export function signTrial(s: GameState, clubId: string, personId: string, to: 'senior' | 'academy', offered?: number): void {
  const p = s.people[personId];
  const fee = p.cost ?? 0;
  const wage = offered ?? trialAsk(s, p);
  if (fee) {
    spend(s, clubId, fee, `trial:${p.id}:${s.day}`, 'transfer', `Development cost for ${fullName(p)}`);
    s.clubs[clubId].board -= fee;
  }
  move(s, p, clubId, to, fee);
  p.contract = to === 'senior' ? { wage, until: s.season + 2 } : null;
  p.discoveredBy ??= clubId;
  addMilestone(s, p.id, clubId, 'signed', `Joined ${s.clubs[clubId].name}${to === 'academy' ? ' academy' : ''}`);
}

/** Why a senior trial signing cannot be agreed now for the next window, or null. */
export function queueTrialError(s: GameState, clubId: string, p: Person): string | null {
  if (windowOpen(s)) return 'The window is open: sign them now';
  return trialChecks(s, clubId, p, 'senior') ?? noReturn(s, clubId, p) ?? fundingError(s, clubId, roundWage(wageDemand(s, p)), p.cost ?? 0, undefined, true);
}

export function queueTrial(s: GameState, clubId: string, personId: string, offered?: number): void {
  const p = s.people[personId];
  const seq = ++s.serial;
  (s.signings ??= []).push({ id: `q${seq}`, seq, day: s.day, personId, clubId, fee: p.cost ?? 0, wage: offered ?? trialAsk(s, p), status: 'queued', reason: 'Joins when the window opens' });
  delete p.poolDeadline;
}

/** The agreed fee and wage were fixed when the deal was struck; everything else is checked again. */
function completeSigning(s: GameState, x: Signing): void {
  const p = s.people[x.personId];
  const m = spendable(s, x.clubId, x.wage, x.id);
  const why = !isPrice(x.fee) || !isPrice(x.wage) ? 'The terms are not valid'
    : p.squad !== 'pool' && p.squad !== 'free' ? 'No longer available'
    : !sameMarket(s, x.clubId, p) ? ABROAD
    : seniorPlaces(s, x.clubId, x.id) >= SENIOR_MAX ? 'Senior squad is full'
      : m.wageRoom < 0 ? 'No room under the weekly wage cap' : m.fee < x.fee ? 'The fee can no longer be funded' : null;
  if (why) {
    x.status = 'cancelled'; x.reason = why;
    if (x.clubId === s.userClub) cancelled(s, p, x.id);
    return;
  }
  x.status = 'completed'; x.reason = 'Signed';
  if (x.fee) {
    if (!spend(s, x.clubId, x.fee, `queued:${x.id}`, 'transfer', `Development cost for ${fullName(p)}`)) {
      x.status = 'cancelled'; x.reason = 'The fee was already paid';
      return;
    }
    s.clubs[x.clubId].board -= x.fee;
  }
  move(s, p, x.clubId, 'senior', x.fee);
  p.contract = { wage: x.wage, until: s.season + 2 };
  p.discoveredBy ??= x.clubId;
  addMilestone(s, p.id, x.clubId, 'signed', `Joined ${s.clubs[x.clubId].name}`);
  if (x.clubId === s.userClub) s.inbox.push({ id: `in-${x.id}`, day: s.day, rank: 2, link: `player:${p.id}`, title: `${fullName(p)} has signed`, body: 'The window is open and the agreed deal is done.' });
}

/** Without this player the club could not field a legal squad, so money does not stand in the way. */
export function needsCover(s: GameState, clubId: string, p: Person): boolean {
  const squad = registered(s, clubId).filter((x) => x.id !== p.id);
  const line = ROLE_LINE[p.role];
  return squad.length < SENIOR_MIN || lineCounts(squad)[line] < COVERAGE[line];
}

export function promoteError(s: GameState, p: Person): string | null {
  if (!p?.clubId || p.squad !== 'academy') return 'Not an academy player';
  if (seniorPlaces(s, p.clubId) >= SENIOR_MAX) return 'Senior squad is full';
  const wage = roundWage(wageDemand(s, p));
  if (spendable(s, p.clubId, wage).wageRoom < 0) return 'No room under the weekly wage cap';
  return needsCover(s, p.clubId, p) ? null : fundingError(s, p.clubId, wage);
}
export function promote(s: GameState, personId: string): void {
  const p = s.people[personId];
  p.squad = 'senior';
  p.contract = { wage: roundWage(wageDemand(s, p)), until: s.season + 2 };
  addMilestone(s, p.id, p.clubId!, 'professional', 'First professional contract');
}

export function renewError(s: GameState, p: Person): string | null {
  if (!p?.clubId || p.squad !== 'senior' || !p.contract) return 'No senior contract to renew';
  if (p.temporary) return 'Temporary cover: register them permanently first';
  // A squad over the maximum comes down by departures, so match-day extras are not kept on.
  if (seniorPlaces(s, p.clubId) > SENIOR_MAX && s.emergencies.some((e) => e.personId === p.id)) return 'The squad is over its maximum';
  if (p.contract.until > s.season) return 'Their contract is not expiring this season';
  // A refusal never leaves a club short of cover.
  const refused = needsCover(s, p.clubId, p) ? null : renewalRefusal(s, p);
  if (refused) return refused;
  const rise = roundWage(wageDemand(s, p)) - p.contract.wage;
  if (spendable(s, p.clubId, rise).wageRoom < 0) return 'No room under the weekly wage cap';
  return needsCover(s, p.clubId, p) ? null : fundingError(s, p.clubId, rise);
}
/** Why temporary cover cannot be given a normal contract, or null. */
export function registerError(s: GameState, p: Person): string | null {
  if (!p?.clubId || !p.temporary || !p.contract) return 'Not temporary cover';
  if (seniorPlaces(s, p.clubId) >= SENIOR_MAX) return 'No permanent place: the squad is full';
  // Cover is left out of the standing wage bill, so registering adds the whole new wage, not the difference.
  const wage = roundWage(wageDemand(s, p));
  if (spendable(s, p.clubId, wage).wageRoom < 0) return 'No room under the weekly wage cap';
  return fundingError(s, p.clubId, wage);
}
export function register(s: GameState, personId: string): void {
  const p = s.people[personId];
  delete p.temporary;
  p.contract = { wage: roundWage(wageDemand(s, p)), until: s.season + 1 };
}
/** End temporary service. What was earned and played stays on record. */
export function endCover(s: GameState, p: Person): void {
  move(s, p, null, 'departed', 0);
}

export function renew(s: GameState, personId: string): void {
  const p = s.people[personId];
  p.contract = { wage: roundWage(wageDemand(s, p)), until: s.season + 2 };
}

/** Would this expiring player turn down the renew button today? Cover the club cannot do without never does. */
export const wouldRefuse = (s: GameState, p: Person): boolean =>
  p.squad === 'senior' && !p.temporary && !!p.contract && p.contract.until <= s.season
  && !needsCover(s, p.clubId!, p) && renewalRefusal(s, p) !== null;

/** The manager lets a player go. Releasing one who would not renew anyway is the same walkout. */
export function release(s: GameState, personId: string): void {
  const p = s.people[personId];
  // Judged while still registered: leaving clears the trust and minutes the refusal rests on.
  if (fairTalks(s) && wouldRefuse(s, p)) s.done[refusedKey(s.season, p.clubId!, p.id)] = true;
  move(s, p, null, 'free', 0);
}

export function releaseError(s: GameState, p: Person, except?: string): string | null {
  if (!p?.clubId) return 'Not registered';
  if (agreedDeal(s, p.id, except)) return 'A deal for them is already agreed';
  // Temporary cover holds nobody else's place, so letting one go early leaves nothing short.
  if (p.squad === 'senior' && !p.temporary) {
    const squad = staying(s, p.clubId, except);
    if (lineCounts(squad)[ROLE_LINE[p.role]] <= COVERAGE[ROLE_LINE[p.role]]) return 'That would leave the squad short of cover';
    if (squad.length <= 18) return 'Senior squad cannot drop below 18';
  }
  return null;
}

/** Why a club cannot let this player go, or null. */
export const sellError = (s: GameState, p: Person): string | null => (p?.temporary ? 'Temporary cover cannot be sold' : releaseError(s, p));

/** Why this deal cannot go through, or null. The same test guards agreement and settlement. */
export function dealError(s: GameState, b: Bid): string | null {
  const p = s.people[b.personId];
  if (!isPrice(b.fee) || !isPrice(b.wage)) return 'The terms are not valid';
  if (!canBuy(s, b.buyer, p)) return ABROAD;
  if (p.clubId !== b.seller || p.squad !== 'senior') return 'The player is no longer available';
  const blocked = p.temporary ? 'Temporary cover cannot be sold' : releaseError(s, p, b.id);
  if (blocked) return blocked;
  if (seniorPlaces(s, b.buyer, b.id) >= SENIOR_MAX) return 'Buyer has no squad place';
  const m = spendable(s, b.buyer, b.wage, b.id);
  if (m.fee < b.fee) return 'Buyer can no longer fund the fee';
  if (m.wageRoom < 0) return 'Buyer has no wage room';
  return null;
}

function completeSale(s: GameState, b: Bid): void {
  const p = s.people[b.personId];
  const note = (body: string) => {
    if (b.seller === s.userClub || b.buyer === s.userClub) s.inbox.push({ id: `in-${b.id}-${b.status}`, day: s.day, title: `${fullName(p)}: deal ${b.status}`, body, rank: 3, link: `player:${p.id}` });
  };
  const why = dealError(s, b);
  if (why) { b.status = 'withdrawn'; b.reason = why; note(why); return; }
  if (!post(s, b.buyer, -b.fee, `fee:${b.id}`, 'transfer', `Signed ${fullName(p)}`)) return;
  s.clubs[b.buyer].board -= b.fee;
  post(s, b.seller, b.fee, `sale:${b.id}`, 'transfer', `Sold ${fullName(p)}`);
  const seller = s.clubs[b.seller];
  seller.board = Math.min(seller.board + Math.round(b.fee * 0.7), Math.max(0, seller.cash));
  b.status = 'completed';
  move(s, p, b.buyer, 'senior', b.fee);
  p.contract = { wage: b.wage, until: s.season + 3 };
  // Abroad, the price follows the true rating and would give it away.
  addMilestone(s, p.id, b.buyer, 'transfer', `Moved from ${s.clubs[b.seller].short} to ${s.clubs[b.buyer].short}${p.league ? '' : ` for ${gbp(b.fee)}`}`);
  note(`${s.clubs[b.buyer].name} signed ${fullName(p)} for ${gbp(b.fee)}.`);
}

/** Agreeing reserves the fee, wage and place. Deals wait for an open window and are revalidated there. */
export function agree(s: GameState, b: Bid): string | null {
  // A new agreement must not use up what an earlier one is waiting for.
  const why = dealError(s, b) ?? fundingError(s, b.buyer, b.wage, b.fee, undefined, !windowOpen(s));
  if (why) return why;
  b.status = 'agreed';
  b.seq = ++s.serial;
  b.reason = windowOpen(s) ? 'Agreed' : 'Agreed; completes when the window opens';
  if (windowOpen(s)) completeSale(s, b);
  return null;
}
export function completeQueued(s: GameState): void {
  if (!windowOpen(s)) return;
  const due = [...s.bids.filter((x) => x.status === 'agreed'), ...(s.signings ?? []).filter((y) => y.status === 'queued')]
    .sort((a, b) => dealOrder(a) - dealOrder(b));
  // An earlier settlement in this pass can end a later deal, so read each status again.
  for (const d of due) {
    if (d.status === 'agreed') completeSale(s, d as Bid);
    else if (d.status === 'queued') completeSigning(s, d as Signing);
  }
}

function newBid(s: GameState, buyer: string, p: Person, fee: number, wage: number, reason: string): Bid {
  const v = valuation(s, buyer, p);
  const b: Bid = {
    id: `b${++s.serial}`, day: s.day, deadline: s.day + 10, personId: p.id, buyer, seller: p.clubId!, fee, wage,
    countered: false, status: 'open', reason,
    dossier: { estimate: v.estimate, appeal: Math.round(v.appeal), standing: Math.round(v.standing), market: v.market },
  };
  s.bids.push(b);
  return b;
}

/** The largest fee a club can offer for someone on this wage. A deal that must wait has to survive the wait. */
export function offerLimit(s: GameState, clubId: string, wage: number): number {
  const now = spendable(s, clubId, wage).fee;
  return windowOpen(s) ? now : Math.max(0, Math.min(now, fundedOutlay(s, clubId, wage)));
}

/** From rules 10 a computer club's approach meets the same refusal as the manager's. */
const declines = (s: GameState, p: Person, buyer: string): boolean => walkedOut(s, buyer, p.id) || (fairTalks(s) && moveRefusal(s, p, buyer) !== null);

/** What a player under contract elsewhere wants over an unattached one. */
export const MOVE_PREMIUM = 1.1;
/** The weekly wage a player asks of the manager's club. Binding if a bid at it is accepted. */
export const bidWage = (s: GameState, p: Person): number => roundWage(wageDemand(s, p) * MOVE_PREMIUM);

/** The day the manager may offer this player terms again, or null if they may now. */
export function retryDay(s: GameState, personId: string): number | null {
  const refused = s.cooldowns[`wage:${personId}`];
  return refused !== undefined && s.day < refused + WAGE_PAUSE ? refused + WAGE_PAUSE : null;
}
const PAUSED = 'They are not ready to talk terms again yet';
/**
 * Why the manager cannot put a senior contract to this player yet. It covers every voluntary route, including
 * promotion after joining the academy; cover needed for a legal squad does not ask.
 */
export function pauseError(s: GameState, personId: string): string | null {
  if (retryDay(s, personId) === null) return null;
  // With no match left, the calendar cannot be moved on: waiting would cost a graduate their place.
  const p = s.people[personId];
  const leaving = p?.squad === 'academy' && age(p, (s.season + 1) * YEAR) >= 19 && !s.fixtures.some((f) => f.season === s.season && !f.result);
  return leaving ? null : PAUSED;
}
const REFUSED = 'Turned down the terms: they want a better wage';

/** A wage too low is answered without saying what would do, and costs a short wait. */
function refuseWage(s: GameState, personId: string): void {
  s.cooldowns[`wage:${personId}`] = s.day;
}

/** The weekly wage a free or trial player asks. Never shown: the manager makes the offer. */
const trialAsk = (s: GameState, p: Person): number => roundWage(wageDemand(s, p));

/**
 * The manager offers a free or trial player a senior contract, to start now or at the next window.
 * Affordability is judged on the wage offered alone.
 */
export function offerTrial(s: GameState, personId: string, wage: number): string | null {
  const p = s.people[personId];
  if (!isPrice(wage)) return 'A wage must be a whole, positive amount';
  if (retryDay(s, personId) !== null) return PAUSED;
  const now = windowOpen(s);
  // A walkout is refused before the offer is compared with what they ask, so it is never cooled off.
  const why = trialChecks(s, s.userClub, p, 'senior', undefined, wage) ?? noReturn(s, s.userClub, p)
    ?? (now ? null : fundingError(s, s.userClub, wage, p.cost ?? 0, undefined, true));
  if (why) return why;
  if (wage < trialAsk(s, p)) {
    refuseWage(s, personId);
    s.inbox.push({ id: `in-wage-${personId}-${s.day}`, day: s.day, rank: 3, link: `player:${personId}`, title: `${fullName(p)} turns your terms down`, body: REFUSED });
  } else if (now) signTrial(s, s.userClub, personId, 'senior', wage);
  else queueTrial(s, s.userClub, personId, wage);
  return null;
}

/** The user bids for another club's senior player. An offered wage binds; without one, the player's own figure is used. */
export function userBid(s: GameState, personId: string, fee: number, offered?: number): string | null {
  const p = s.people[personId];
  // Before anything is recorded: a player who cannot be bought can neither refuse nor be unsettled.
  if (p && !canBuy(s, s.userClub, p)) return ABROAD;
  if (!p?.clubId || p.clubId === s.userClub || p.squad !== 'senior') return 'Not available to bid for';
  if (!isPrice(fee)) return 'An offer must be a whole, positive amount';
  if (offered !== undefined && !isPrice(offered)) return 'A wage must be a whole, positive amount';
  const gone = noReturn(s, s.userClub, p);
  if (gone) return gone;
  if (retryDay(s, p.id) !== null) return PAUSED;
  const wage = offered ?? bidWage(s, p);
  const m = spendable(s, s.userClub, wage);
  const limit = offerLimit(s, s.userClub, wage);
  if (fee > limit) return `You can commit at most ${gbp(limit)}`;
  if (m.wageRoom < 0) return `A wage of ${gbp(wage)} a week would break the wage cap`;
  if (seniorPlaces(s, s.userClub) >= SENIOR_MAX) return 'Your senior squad is full';
  if (agreedDeal(s, p.id)) return 'They have already agreed a move';
  const blocked = sellError(s, p);
  if (blocked) return `${s.clubs[p.clubId].short} will not sell: they need the cover`;
  if (s.done[`rejected:${p.id}:${s.season}`]) return `${s.clubs[p.clubId].short} will not reopen talks this season`;
  const floor = sellerFloor(s, p);
  if (fee < floor) {
    s.done[`rejected:${p.id}:${s.season}`] = true;
    newBid(s, s.userClub, p, fee, wage, `Rejected: ${s.clubs[p.clubId].short} value them above ${gbp(fee)}`).status = 'rejected';
    // Only a serious offer unsettles anyone: a token bid is not confirmed interest.
    if (fee >= floor * 0.75) transferPlea(s, p, s.userClub);
    return null;
  }
  const rival = members(s, s.userClub, 'senior').filter((x) => x.role === p.role).map(ovr);
  if (rival.length && Math.max(...rival) >= ovr(p) + 6) {
    newBid(s, s.userClub, p, fee, wage, 'The player declined: too little chance of playing').status = 'rejected';
    return null;
  }
  const stepDown = moveRefusal(s, p, s.userClub);
  if (stepDown) {
    newBid(s, s.userClub, p, fee, wage, stepDown).status = 'rejected';
    return null;
  }
  if (wage < bidWage(s, p)) {
    refuseWage(s, p.id);
    newBid(s, s.userClub, p, fee, wage, REFUSED).status = 'rejected';
    return null;
  }
  return agree(s, newBid(s, s.userClub, p, fee, wage, 'Terms agreed'));
}

export function answerBid(s: GameState, bidId: string, answer: 'accept' | 'decline' | 'counter', counter?: number): string | null {
  const b = s.bids.find((x) => x.id === bidId);
  if (!b || b.status !== 'open' || b.seller !== s.userClub) return 'This offer is no longer open';
  const p = s.people[b.personId];
  // The "new bid" note has done its job once the offer is answered.
  const answered = () => { s.inbox = s.inbox.filter((x) => x.id !== `in-bid-${b.id.slice(1)}`); };
  if (b.countered && answer === 'counter') return 'You have already countered once';
  if (answer === 'counter' && (!isPrice(counter) || counter <= b.fee)) return 'A counter must be higher than the offer';
  answered();
  if (answer === 'decline') { b.status = 'rejected'; b.reason = 'You declined'; transferPlea(s, p, b.buyer); return null; }
  if (answer === 'accept') return agree(s, b);
  b.countered = true;
  const max = Math.min(valuation(s, b.buyer, p).value, spendable(s, b.buyer, b.wage).fee);
  if (counter! <= max) {
    b.fee = counter!;
    const why = agree(s, b);
    if (why) { b.status = 'withdrawn'; b.reason = why; }
  }
  else { b.status = 'withdrawn'; b.reason = `${s.clubs[b.buyer].short} would not pay ${gbp(counter!)} and walked away`; }
  return null;
}

export function expireBids(s: GameState): void {
  for (const b of s.bids) if (b.status === 'open' && s.day > b.deadline) { b.status = 'expired'; b.reason = 'No answer by the deadline: declined by default'; }
}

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


